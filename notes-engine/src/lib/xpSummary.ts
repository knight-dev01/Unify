import { supabaseAdmin } from "./supabase";
import { pageAll } from "./paging";

// One student's XP: the all-time total and the XP earned on each day (UTC
// YYYY-MM-DD) since `days` ago. Counted in the database by xp_summary
// (migration 0070), so it is right however many xp_events rows there are. A
// request returns at most 1,000 rows, which is why the old row-by-row sums
// came out too low for active students.
//
// The streak walks back at most 800 days (lib/streak.ts), so that is the
// longest window anyone needs.
export const STREAK_WINDOW_DAYS = 800;

export type XpSummary = { total: number; days: { day: string; xp: number }[] };

const sinceIso = (days: number) => new Date(Date.now() - days * 86400000).toISOString();

// userId null: the total across everyone (admin overview), no days.
export async function xpSummary(userId: string | null, days = STREAK_WINDOW_DAYS): Promise<XpSummary> {
  const sb = supabaseAdmin();
  const since = sinceIso(days);
  const { data, error } = await sb.rpc("xp_summary", { p_user: userId, p_since: since });
  if (!error && data && typeof data === "object") {
    const d = data as { total?: number | string | null; days?: { day: string; xp: number | string }[] | null };
    return { total: Number(d.total) || 0, days: (d.days || []).map((r) => ({ day: r.day, xp: Number(r.xp) || 0 })) };
  }
  // Fallback until migration 0070 has run: page through the rows (slower, still complete).
  const all = await pageAll<{ id: string; amount: number; created_at: string }>((from, to) => {
    let q = sb.from("xp_events").select("id,amount,created_at");
    if (userId) q = q.eq("user_id", userId);
    return q.order("id").range(from, to);
  });
  const byDay = new Map<string, number>();
  if (userId) for (const r of all) if (r.created_at > since) byDay.set(r.created_at.slice(0, 10), (byDay.get(r.created_at.slice(0, 10)) || 0) + (r.amount || 0));
  return {
    total: all.reduce((s, r) => s + (r.amount || 0), 0),
    days: [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, xp]) => ({ day, xp })),
  };
}
