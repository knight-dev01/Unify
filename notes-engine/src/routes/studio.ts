import { Router, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { clientKey } from "../middleware/limits";
import { supabaseAdmin } from "../lib/supabase";
import { pageAll } from "../lib/paging";
import { requireAuth, type AuthedRequest } from "../middleware/requireAuth";
import { requireAuthor } from "../middleware/requireAuthor";
import { requireCourseAccess } from "../middleware/requireCourseAccess";
import { bustHiddenWeeks, courseKey, hiddenSet, weekKey } from "../lib/hiddenWeeks";
import { bustWeekCache } from "../lib/weekCache";

// Studio tabs from the 24 Dec 2026 handoff (migration 0068):
// - S-R Review: drafts saved on the server, one per author, course and week.
// - S-L Live: the course's live weeks with readers, sections and live date.
// - S-L2: unpublish a live week (hidden, progress kept) or publish it again.
// Authors only; contributors are held to their assigned courses by
// requireCourseAccess (course in the path or body).

const router = Router();

const uid = (req: Request) => (req as AuthedRequest).userId as string;
const fail = (res: Response, status: number, message: string, code?: string) => res.status(status).json({ error: message, ...(code ? { code } : {}) });
const dbFail = (res: Response, e: unknown) => res.status(500).json({ error: "Database error", message: e instanceof Error ? e.message : String(e) });
const clean = (s: unknown) => String(s ?? "").trim().toUpperCase().replace(/\s+/g, " ");
const variants = (c: string) => [...new Set([c, c.replace(/\s/g, "")])];

const writeLimit = rateLimit({ windowMs: 60_000, limit: 240, keyGenerator: clientKey, standardHeaders: true, legacyHeaders: false });

/** A build with no word for this long stopped (server restart, lost job). */
const BUILD_STALE_MS = 15 * 60_000;
/** Keeps one draft well inside a request: a full week plus pasted notes is far smaller. */
const MAX_STATE_BYTES = 4_000_000;

type DraftRow = {
  id: string;
  author_id: string;
  course: string;
  week: number;
  title: string;
  status: "building" | "needs_diagrams" | "reviewing" | "ready" | "failed";
  edit_of_live: boolean;
  sections: number;
  diagrams_total: number;
  diagrams_missing: number;
  state?: unknown;
  job_id: string | null;
  build?: unknown;
  created_at: string;
  updated_at: string;
};
const LIST_COLS = "id,course,week,title,status,edit_of_live,sections,diagrams_total,diagrams_missing,job_id,created_at,updated_at";

function weekParam(req: Request): number | null {
  const w = Number(req.params.week);
  return Number.isInteger(w) && w >= 1 && w <= 30 ? w : null;
}

/** "Building" that never finished reads as failed, so it is never stuck. */
function settle<T extends Pick<DraftRow, "status" | "updated_at">>(d: T): T {
  if (d.status === "building" && Date.now() - Date.parse(d.updated_at) > BUILD_STALE_MS) return { ...d, status: "failed" };
  return d;
}

/* ================================ Drafts ================================ */

// My drafts, newest first (S-R). A contributor has at most 2 courses x 30
// weeks of drafts, far under one page; the limit keeps it that way.
router.get("/studio/drafts", requireAuth, requireAuthor, async (req: Request, res: Response) => {
  try {
    const { data, error } = await supabaseAdmin()
      .from("studio_drafts")
      .select(LIST_COLS)
      .eq("author_id", uid(req))
      .order("updated_at", { ascending: false })
      .limit(200);
    if (error) throw error;
    res.json({ drafts: ((data ?? []) as DraftRow[]).map(settle) });
  } catch (e) {
    dbFail(res, e);
  }
});

router.get("/studio/drafts/:code/:week", requireAuth, requireAuthor, requireCourseAccess, async (req: Request, res: Response) => {
  const course = clean(decodeURIComponent(req.params.code));
  const week = weekParam(req);
  if (!course || !week) return fail(res, 400, "Invalid course or week");
  try {
    const { data, error } = await supabaseAdmin()
      .from("studio_drafts")
      .select(`${LIST_COLS},state,build`)
      .eq("author_id", uid(req))
      .in("course", variants(course))
      .eq("week", week)
      .limit(1);
    if (error) throw error;
    const row = ((data ?? [])[0] as DraftRow | undefined) ?? null;
    res.json({ draft: row ? settle(row) : null });
  } catch (e) {
    dbFail(res, e);
  }
});

const draftSchema = z.object({
  title: z.string().max(300).optional(),
  status: z.enum(["building", "needs_diagrams", "reviewing", "ready", "failed"]).optional(),
  editOfLive: z.boolean().optional(),
  sections: z.number().int().min(0).max(50).optional(),
  diagramsTotal: z.number().int().min(0).max(500).optional(),
  diagramsMissing: z.number().int().min(0).max(500).optional(),
  jobId: z.string().max(80).nullable().optional(),
  state: z.unknown().optional(),
  /** true clears an earlier build result once the Studio has taken it in. */
  clearBuild: z.boolean().optional(),
});

// Save (create or replace) my draft for a course and week. Autosave calls
// this every few seconds while the contributor works.
router.put("/studio/drafts/:code/:week", requireAuth, requireAuthor, requireCourseAccess, writeLimit, async (req: Request, res: Response) => {
  const course = clean(decodeURIComponent(req.params.code));
  const week = weekParam(req);
  if (!course || !week) return fail(res, 400, "Invalid course or week");
  const parsed = draftSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
  const b = parsed.data;
  if (b.state !== undefined && JSON.stringify(b.state).length > MAX_STATE_BYTES) {
    return fail(res, 413, "This draft is too large to save. Split the week into two weeks.", "DRAFT_TOO_LARGE");
  }
  try {
    const sb = supabaseAdmin();
    const { data: existing } = await sb.from("studio_drafts").select("id,course").eq("author_id", uid(req)).in("course", variants(course)).eq("week", week).limit(1);
    const row: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (b.title !== undefined) row.title = b.title;
    if (b.status !== undefined) row.status = b.status;
    if (b.editOfLive !== undefined) row.edit_of_live = b.editOfLive;
    if (b.sections !== undefined) row.sections = b.sections;
    if (b.diagramsTotal !== undefined) row.diagrams_total = b.diagramsTotal;
    if (b.diagramsMissing !== undefined) row.diagrams_missing = b.diagramsMissing;
    if (b.jobId !== undefined) row.job_id = b.jobId;
    if (b.state !== undefined) row.state = b.state ?? {};
    if (b.clearBuild) row.build = null;
    const hit = ((existing ?? [])[0] as { id: string } | undefined) ?? null;
    const q = hit
      ? sb.from("studio_drafts").update(row).eq("id", hit.id).select(LIST_COLS).single()
      : sb.from("studio_drafts").insert({ ...row, author_id: uid(req), course, week }).select(LIST_COLS).single();
    const { data, error } = await q;
    if (error) throw error;
    res.json({ ok: true, draft: data });
  } catch (e) {
    dbFail(res, e);
  }
});

router.delete("/studio/drafts/:code/:week", requireAuth, requireAuthor, requireCourseAccess, writeLimit, async (req: Request, res: Response) => {
  const course = clean(decodeURIComponent(req.params.code));
  const week = weekParam(req);
  if (!course || !week) return fail(res, 400, "Invalid course or week");
  try {
    const { error } = await supabaseAdmin().from("studio_drafts").delete().eq("author_id", uid(req)).in("course", variants(course)).eq("week", week);
    if (error) throw error;
    res.json({ ok: true });
  } catch (e) {
    dbFail(res, e);
  }
});

/* ============================== Live weeks ============================== */

type TopicRow = { week: number; topic: number; lecture_no: number | null; created_at: string };

// S-L: every live week of a course with when it went live, its sections and
// how many students are reading it. Unpublished weeks come back separately so
// the Studio can offer to publish them again.
router.get("/studio/live/:code", requireAuth, requireAuthor, requireCourseAccess, async (req: Request, res: Response) => {
  const course = clean(decodeURIComponent(req.params.code));
  if (!course) return fail(res, 400, "Invalid course");
  try {
    const sb = supabaseAdmin();
    const vs = variants(course);
    const [topics, shells, readers, hidden, hiddenRows] = await Promise.all([
      pageAll<TopicRow>((from, to) => sb.from("topic_notes").select("week,topic,lecture_no,created_at").in("course", vs).order("week").order("id").range(from, to)),
      sb.from("weeks").select("week,title").in("course", vs).limit(100),
      sb.rpc("studio_week_readers", { p_courses: vs }),
      hiddenSet(),
      sb.from("unpublished_weeks").select("week,at").eq("course", courseKey(course)).limit(100),
    ]);
    if (shells.error) throw shells.error;
    const titleOf = new Map<number, string>();
    for (const s of (shells.data ?? []) as { week: number; title: string }[]) if (s.title && !titleOf.has(s.week)) titleOf.set(s.week, s.title);
    const readersOf = new Map<number, number>();
    // Reader counts are a nicety: a failed count shows 0, never an error.
    if (!readers.error) for (const r of (readers.data ?? []) as { week: number; readers: number }[]) readersOf.set(Number(r.week), Number(r.readers) || 0);
    const byWeek = new Map<number, { sections: Set<string>; since: number }>();
    for (const t of topics) {
      const w = byWeek.get(t.week) || { sections: new Set<string>(), since: Number.POSITIVE_INFINITY };
      w.sections.add(`${t.lecture_no || 1}:${t.topic}`);
      w.since = Math.min(w.since, Date.parse(t.created_at) || w.since);
      byWeek.set(t.week, w);
    }
    const shape = (week: number) => {
      const w = byWeek.get(week)!;
      return {
        week,
        title: titleOf.get(week) || "",
        sections: w.sections.size,
        liveSince: Number.isFinite(w.since) ? new Date(w.since).toISOString() : null,
        readers: readersOf.get(week) || 0,
      };
    };
    const weeks = [...byWeek.keys()].sort((a, b) => a - b);
    const unpublishedAt = new Map<number, string>();
    for (const u of (hiddenRows.data ?? []) as { week: number; at: string }[]) unpublishedAt.set(u.week, u.at);
    res.json({
      course,
      live: weeks.filter((w) => !hidden.has(weekKey(course, w))).map(shape),
      unpublished: weeks.filter((w) => hidden.has(weekKey(course, w))).map((w) => ({ ...shape(w), unpublishedAt: unpublishedAt.get(w) || null })),
    });
  } catch (e) {
    dbFail(res, e);
  }
});

const weekBody = z.object({ course: z.string().min(2).max(20), week: z.number().int().min(1).max(30) });

// S-L2 "Unpublish": hides the week from students. Notes, versions and every
// student's progress and answers stay; publishing again brings it back.
router.post("/studio/unpublish", requireAuth, requireAuthor, requireCourseAccess, writeLimit, async (req: Request, res: Response) => {
  const parsed = weekBody.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, "Invalid course or week");
  const course = clean(parsed.data.course);
  const { week } = parsed.data;
  try {
    const sb = supabaseAdmin();
    const { data: liveRows } = await sb.from("topic_notes").select("id").in("course", variants(course)).eq("week", week).limit(1);
    if (!liveRows || !liveRows.length) return fail(res, 404, "This week is not live.");
    const { error } = await sb.from("unpublished_weeks").upsert({ course: courseKey(course), week, by_user: uid(req), at: new Date().toISOString() }, { onConflict: "course,week" });
    if (error) throw error;
    bustHiddenWeeks();
    bustWeekCache();
    res.json({ ok: true });
  } catch (e) {
    dbFail(res, e);
  }
});

// Publish an unpublished week again as it was (no new version needed).
router.post("/studio/republish", requireAuth, requireAuthor, requireCourseAccess, writeLimit, async (req: Request, res: Response) => {
  const parsed = weekBody.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, "Invalid course or week");
  const course = clean(parsed.data.course);
  try {
    const { error } = await supabaseAdmin().from("unpublished_weeks").delete().eq("course", courseKey(course)).eq("week", parsed.data.week);
    if (error) throw error;
    bustHiddenWeeks();
    bustWeekCache();
    res.json({ ok: true });
  } catch (e) {
    dbFail(res, e);
  }
});

export default router;
