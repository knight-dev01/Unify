// Bug handoff (26 Dec): "Never shorten a note without telling the
// contributor." Live test (31 Dec): a 9,951-character paste in two parts came
// back with 4 of its 7 sections gone, though each part was far under the
// length limit. The server now checks each part's answer for the headings in
// that part's text and asks once more, naming the ones that were dropped.
// Same rules as apps/web/src/lib/coverage.ts (keep the two in step).

const STOP = new Set(["the", "and", "for", "with", "from", "into", "that", "this", "what", "when", "which", "their", "your", "about", "between", "versus", "part", "week", "lecture", "topic", "section", "introduction", "overview", "summary"]);
const META_SECTION = /^(diagram index|extraction notes)\b/i;
const SKIP_HEADING = /^(questions from material|course|level|week|topic|source|number of pages|diagrams required)\b/i;

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/<[^>]*>/g, " ")
    .replace(/\\[a-z]+/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w.length >= 4 && !STOP.has(w) && !/^\d+$/.test(w));

function noteWords(note: unknown): { all: Set<string>; each: Set<string>[] } {
  const all = new Set<string>();
  const each: Set<string>[] = [];
  const add = (v: unknown) => {
    if (typeof v === "string") {
      const w = new Set(words(v));
      each.push(w);
      w.forEach((x) => all.add(x));
    } else if (Array.isArray(v)) v.forEach(add);
    else if (v && typeof v === "object") Object.values(v as Record<string, unknown>).forEach(add);
  };
  add((note as { title?: unknown } | null)?.title);
  add((note as { topics?: unknown } | null)?.topics);
  return { all, each };
}

/** A heading line: Markdown (#, ##, ###), a bold line, or a numbered or ALL-CAPS line in plain-text notes. */
export function headingOf(line: string): { top: boolean; title: string } | null {
  const md = /^\s{0,3}(#{1,3})\s+(.+?)\s*#*\s*$/.exec(line);
  if (md) return { top: md[1] === "#", title: md[2].replace(/\*\*/g, "").trim() };
  const t = line.trim();
  const bold = /^\*\*([^*]{3,80})\*\*:?$/.exec(t);
  if (bold) return { top: false, title: bold[1].trim() };
  if (/^[A-Z]{2,4}\s?\d{3}\b/.test(t)) return null;
  const caps = /^(?:\d+(?:\.\d+)*[.)]?\s+)?([A-Z][A-Z0-9'’&,:\-/() ]{5,79})$/.exec(t);
  if (caps && /[A-Z]{3}/.test(caps[1]) && caps[1].trim().split(/\s+/).length >= 2) return { top: true, title: caps[1].trim() };
  return null;
}

/** Headings in `raw` that `note` seems to have lost (at most 8). */
export function missingHeadings(raw: string, note: unknown): string[] {
  const topics = (note as { topics?: unknown } | null)?.topics;
  if (!raw || !Array.isArray(topics) || !topics.length) return [];
  const have = noteWords(note);
  const out: string[] = [];
  let inMeta = false;
  for (const line of raw.split("\n")) {
    const h = headingOf(line);
    if (!h) continue;
    if (h.top) inMeta = META_SECTION.test(h.title);
    if (inMeta || SKIP_HEADING.test(h.title)) continue;
    const w = [...new Set(words(h.title))];
    if (!w.length) continue;
    const enough = w.length <= 3 ? have.each.some((set) => w.every((x) => set.has(x))) : w.filter((x) => have.all.has(x)).length / w.length >= 0.75;
    if (!enough) {
      const t = h.title.replace(/^[\d.]+\s*/, "").slice(0, 80);
      out.push(t === t.toUpperCase() ? t.charAt(0) + t.slice(1).toLowerCase() : t);
    }
    if (out.length >= 8) break;
  }
  return out;
}
