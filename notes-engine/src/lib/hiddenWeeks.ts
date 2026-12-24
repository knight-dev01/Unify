import { supabaseAdmin } from "./supabase";

// Weeks a contributor unpublished (Studio S-L2, migration 0068). Students
// never see them: the reader, course week lists, search, feeds and digests
// all skip them. The notes and every student's progress are kept, so
// publishing the week again brings it straight back.
// One small table, read often: cached for 30 s, cleared on every change.

const TTL_MS = 30_000;
let cache: { at: number; value: Promise<Set<string>> } | null = null;

/** "MEE 502" and "MEE502" are the same course. */
export const weekKey = (course: string, week: number): string => `${String(course || "").toUpperCase().replace(/\s+/g, "")}|${Number(week)}`;
export const courseKey = (course: string): string => String(course || "").toUpperCase().replace(/\s+/g, "");

export function hiddenWeeks(): Promise<Set<string>> {
  const now = Date.now();
  if (cache && now - cache.at < TTL_MS) return cache.value;
  const value = (async () => {
    const { data, error } = await supabaseAdmin().from("unpublished_weeks").select("course,week").limit(1000);
    if (error) throw error;
    return new Set(((data ?? []) as { course: string; week: number }[]).map((r) => weekKey(r.course, r.week)));
  })();
  cache = { at: now, value };
  // A failed read is never kept, and never hides anything.
  value.catch(() => { if (cache?.value === value) cache = null; });
  return value;
}

/** Safe for read paths: if the lookup fails, nothing is treated as hidden. */
export async function hiddenSet(): Promise<Set<string>> {
  try {
    return await hiddenWeeks();
  } catch {
    return new Set();
  }
}

export async function isWeekHidden(course: string, week: number): Promise<boolean> {
  return (await hiddenSet()).has(weekKey(course, week));
}

export function bustHiddenWeeks(): void {
  cache = null;
}

/** Publishing a week again makes it visible (S-L2: "you can publish again later"). */
export async function showWeek(course: string, week: number): Promise<void> {
  const { error } = await supabaseAdmin().from("unpublished_weeks").delete().eq("course", courseKey(course)).eq("week", week);
  if (error) throw error;
  bustHiddenWeeks();
}
