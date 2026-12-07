import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

// Studio "paste an image URL": the picture is fetched here and handed back to
// the Studio, which crops it to 16:9 and saves it in our own diagrams bucket.
// Links from AI image tools (ChatGPT/DALL·E blob links, share pages, Drive)
// expire or refuse other sites, so a note that kept the link showed a broken
// image once it was published. Only public https addresses are fetched.

const MAX_BYTES = 20 * 1024 * 1024;
const TIMEOUT_MS = 15000;
const MAX_REDIRECTS = 3;

function privateV4(ip: string): boolean {
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}
function privateIp(ip: string): boolean {
  if (isIP(ip) === 4) return privateV4(ip);
  const v6 = ip.toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v6);
  if (mapped) return privateV4(mapped[1]);
  return v6 === "::" || v6 === "::1" || v6.startsWith("fc") || v6.startsWith("fd") || v6.startsWith("fe8") || v6.startsWith("fe9") || v6.startsWith("fea") || v6.startsWith("feb") || v6.startsWith("ff");
}

async function assertPublic(u: URL): Promise<void> {
  if (u.protocol !== "https:") throw new ImageFetchError("Use an https:// link to the picture.");
  if (u.username || u.password) throw new ImageFetchError("That link can't be used.");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (!addrs.length) throw new ImageFetchError("That address couldn't be found.");
  if (addrs.some((a) => privateIp(a.address))) throw new ImageFetchError("That link can't be used.");
}

// What the bytes really are (the header can lie). SVG is refused: it can carry script.
function sniff(b: Buffer): string | null {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 6 && b.subarray(0, 4).toString("ascii") === "GIF8") return "image/gif";
  if (b.length >= 12 && b.subarray(0, 4).toString("ascii") === "RIFF" && b.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  if (b.length >= 12 && b.subarray(4, 8).toString("ascii") === "ftyp" && /avif|avis/.test(b.subarray(8, 12).toString("ascii"))) return "image/avif";
  return null;
}

export class ImageFetchError extends Error {}

export async function fetchRemoteImage(raw: string): Promise<{ bytes: Buffer; type: string }> {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new ImageFetchError("That isn't a web address.");
  }
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertPublic(url);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(url, { redirect: "manual", signal: ctrl.signal, headers: { Accept: "image/*", "User-Agent": "UnifyLearn-Studio/1.0" } });
      if (res.status >= 300 && res.status < 400) {
        const next = res.headers.get("location");
        if (!next) throw new ImageFetchError("That link didn't lead to a picture.");
        url = new URL(next, url);
        continue;
      }
      if (res.status === 403 || res.status === 401) throw new ImageFetchError("That link is private or has expired. Save the picture to your phone or computer and upload it instead.");
      if (!res.ok) throw new ImageFetchError(`That link answered ${res.status}. It may have expired. Save the picture and upload it instead.`);
      const len = Number(res.headers.get("content-length") || 0);
      if (len > MAX_BYTES) throw new ImageFetchError("That picture is over 20 MB.");
      const chunks: Buffer[] = [];
      let total = 0;
      const reader = res.body?.getReader();
      if (!reader) throw new ImageFetchError("That link sent nothing back.");
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_BYTES) {
          ctrl.abort();
          throw new ImageFetchError("That picture is over 20 MB.");
        }
        chunks.push(Buffer.from(value));
      }
      const bytes = Buffer.concat(chunks);
      const type = sniff(bytes);
      if (!type) throw new ImageFetchError("That link opens a web page, not a picture. Open the picture itself (or save it) and try again.");
      return { bytes, type };
    } catch (e) {
      if (e instanceof ImageFetchError) throw e;
      if ((e as { name?: string })?.name === "AbortError") throw new ImageFetchError("That link took too long to answer.");
      throw new ImageFetchError("That picture couldn't be fetched. Save it and upload it instead.");
    } finally {
      clearTimeout(timer);
    }
  }
  throw new ImageFetchError("That link redirects too many times.");
}
