import webpush from "web-push";
import { supabaseAdmin } from "./supabase";
import { IN_CHUNK, inChunks, pageAll, takersOf } from "./paging";

// Web Push (browser push notifications) — the third leg next to the
// in-app bell and Brevo email. Needs VAPID keys on Render:
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:…)
// Without keys everything logs and skips — safe until wired.

type PushRow = { endpoint: string; p256dh: string; auth: string };
export type PushPayload = { title: string; body: string; url: string };

let configured: boolean | null = null;

function vapid(): boolean {
  if (configured !== null) return configured;
  const pub = process.env.VAPID_PUBLIC_KEY || "";
  const priv = process.env.VAPID_PRIVATE_KEY || "";
  if (!pub || !priv) {
    configured = false;
    return false;
  }
  try {
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:notes@unify.learn", pub, priv);
    configured = true;
  } catch {
    configured = false;
  }
  return configured;
}

// Every subscription for these users, in chunks (no cut-off at 2,000 users
// or at the API's 1,000-row page).
async function subscriptionsFor(userIds: string[]): Promise<({ user_id: string } & PushRow)[]> {
  return inChunks<{ user_id: string } & PushRow>(userIds, (chunk, from, to) =>
    supabaseAdmin().from("push_subscriptions").select("user_id,endpoint,p256dh,auth").in("user_id", chunk).order("id").range(from, to),
  );
}

async function pruneDead(endpoints: string[]): Promise<void> {
  if (!endpoints.length) return;
  try {
    await supabaseAdmin().from("push_subscriptions").delete().in("endpoint", endpoints.slice(0, 200));
  } catch {
    // pruning is best-effort
  }
}

// Quiet hours (Me → Settings → Notifications): no push between the person's
// quiet_start and quiet_end, Lagos time. The bell still gets everything. Class
// happening now (online class live, attendance open) always comes through.
// Live wires are for emergencies only (Review 3, C4), so they come through quiet hours too.
const ALWAYS = /online class is live|attendance is open|^live wire/i;
function lagosMinutes(now = new Date()): number {
  const t = now.toLocaleTimeString("en-GB", { timeZone: "Africa/Lagos", hour12: false, hour: "2-digit", minute: "2-digit" });
  const [h, m] = t.split(":").map(Number);
  return (h % 24) * 60 + (m || 0);
}
const toMin = (s: string) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
async function outsideQuietHours(userIds: string[], payload: PushPayload): Promise<string[]> {
  if (ALWAYS.test(payload.title)) return userIds;
  const now = lagosMinutes();
  const quiet = new Set<string>();
  const uniq = [...new Set(userIds)];
  for (let i = 0; i < uniq.length; i += IN_CHUNK) {
    const { data } = await supabaseAdmin().from("profiles").select("id,quiet_start,quiet_end").in("id", uniq.slice(i, i + IN_CHUNK)).not("quiet_start", "is", null);
    for (const p of (data ?? []) as { id: string; quiet_start: string | null; quiet_end: string | null }[]) {
      const a = toMin(p.quiet_start || "");
      const b = toMin(p.quiet_end || "");
      if (a == null || b == null || a === b) continue;
      const inside = a < b ? now >= a && now < b : now >= a || now < b; // overnight ranges wrap midnight
      if (inside) quiet.add(p.id);
    }
  }
  return uniq.filter((id) => !quiet.has(id));
}

// Fire-and-forget fan-out to a set of users. Dead subscriptions (410/404
// from the push service) are pruned so the table never rots.
export async function sendPushToUsers(userIds: string[], payload: PushPayload): Promise<{ sent: number; pruned: number }> {
  if (!vapid()) {
    console.info(`[push] VAPID unset — would push "${payload.title}" to ${userIds.length} users`);
    return { sent: 0, pruned: 0 };
  }
  let subs: ({ user_id: string } & PushRow)[];
  try {
    subs = await subscriptionsFor(await outsideQuietHours(userIds, payload));
  } catch (e) {
    console.warn("[push] subscription lookup failed", e instanceof Error ? e.message : e);
    return { sent: 0, pruned: 0 };
  }
  if (!subs.length) return { sent: 0, pruned: 0 };
  const body = JSON.stringify(payload);
  let sent = 0;
  const dead: string[] = [];
  // chunks of 20 concurrent posts (push services rate-limit)
  for (let i = 0; i < subs.length; i += 20) {
    const results = await Promise.allSettled(
      subs.slice(i, i + 20).map((s) =>
        webpush
          .sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body)
          .then(() => {
            sent += 1;
          })
          .catch((err: unknown) => {
            const status = (err as { statusCode?: number })?.statusCode;
            // 404/410: the subscription is gone. 403: it was made with another
            // VAPID key, so it can never work again (the app subscribes afresh
            // and re-registers on its next open, see apps/web/src/lib/push.ts).
            if (status === 404 || status === 410 || status === 403) dead.push(s.endpoint);
            else console.warn("[push] send failed", status || (err instanceof Error ? err.message : err));
          })
      )
    );
    void results;
  }
  if (dead.length) await pruneDead(dead);
  console.info(`[push] "${payload.title}": sent ${sent}, pruned ${dead.length}`);
  return { sent, pruned: dead.length };
}

export function appBaseUrl(): string {
  const fromEnv = (process.env.CORS_ORIGIN || "").split(",")[0].trim();
  return (fromEnv || "https://unifylearn.app").replace(/\/$/, "");
}

// New-note push twin: students taking the course get a lock-screen nudge.
export async function pushNewNote(course: string, week: number, topics: { topic: number; version: number }[]): Promise<void> {
  try {
    const ids = await takersOf([course]);
    if (!ids.length) return;
    const topicLine = topics.map((t) => `Topic ${t.topic} (v${t.version})`).join(" · ") || "fresh content";
    await sendPushToUsers(ids, {
      title: `${course} · Week ${week} is live`,
      body: topicLine,
      url: `${appBaseUrl()}/learn/${encodeURIComponent(course)}/week/${week}`,
    });
  } catch (e) {
    console.warn("[push] new-note fan-out failed", e instanceof Error ? e.message : e);
  }
}

// Broadcast push twin for admin announcements.
export async function pushAnnounce(title: string, body: string, link?: string): Promise<void> {
  try {
    const ids = (await pageAll<{ id: string }>((from, to) => supabaseAdmin().from("profiles").select("id").order("id").range(from, to))).map((r) => r.id);
    if (!ids.length) return;
    await sendPushToUsers(ids, { title, body, url: `${appBaseUrl()}${link || "/home"}` });
  } catch (e) {
    console.warn("[push] announce fan-out failed", e instanceof Error ? e.message : e);
  }
}

// Single-user push (welcome, role changes).
export async function pushToUser(userId: string, payload: PushPayload): Promise<{ sent: number; pruned: number }> {
  return sendPushToUsers([userId], { ...payload, url: payload.url.startsWith("http") ? payload.url : `${appBaseUrl()}${payload.url}` });
}
