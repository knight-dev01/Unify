import { Router, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { clientKey } from "../middleware/limits";
import { supabaseAdmin } from "../lib/supabase";
import { requireAuth, type AuthedRequest } from "../middleware/requireAuth";
import { pageAll } from "../lib/paging";

// Course games (mounted at /v1): Keywords and Crossword.
//  - POST /games/score: keep each student's best run per game per week; the
//    first completion of a week's game earns XP (replays never farm XP);
//  - GET /games/mine: key terms mastered, per week and in total.
// There is no leaderboard (removed in v2.60.0): nobody sees anyone else's scores.
const router = Router();
router.use("/games", rateLimit({ windowMs: 15 * 60 * 1000, max: 400, standardHeaders: true, legacyHeaders: false, keyGenerator: clientKey }));

const uid = (req: Request) => (req as AuthedRequest).userId as string;
const fail = (res: Response, status: number, message: string) => res.status(status).json({ error: message });
const dbFail = (res: Response, e: unknown) => res.status(500).json({ error: "Database error", message: e instanceof Error ? e.message : String(e) });
const XP = { keywords: 15, crossword: 20, match: 15, truefalse: 10, gapfill: 15 } as const;
type Row = { user_id: string; game: string; course: string; week: number; score: number; terms: number; hints: number; seconds: number; plays: number };

async function access(req: Request, course: string): Promise<{ ok: boolean; admin: boolean }> {
  const sb = supabaseAdmin();
  const [{ data: p }, { data: e }] = await Promise.all([
    sb.from("profiles").select("is_admin,role").eq("id", uid(req)).maybeSingle(),
    sb.from("enrollments").select("kind").eq("user_id", uid(req)).eq("course", course),
  ]);
  const prof = p as { is_admin: boolean | null; role: string | null } | null;
  const admin = !!prof?.is_admin || prof?.role === "admin";
  return { ok: admin || ((e ?? []) as unknown[]).length > 0, admin };
}

const scoreSchema = z.object({
  game: z.enum(["keywords", "crossword", "match", "truefalse", "gapfill"]),
  course: z.string().trim().min(2).max(20),
  week: z.number().int().min(1).max(30),
  score: z.number().int().min(0).max(5000),
  terms: z.number().int().min(0).max(60),
  hints: z.number().int().min(0).max(200),
  seconds: z.number().int().min(0).max(24 * 3600),
});

router.post("/games/score", requireAuth, async (req: Request, res: Response) => {
  const parsed = scoreSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, "That score doesn't look right.");
  const d = parsed.data;
  try {
    const a = await access(req, d.course);
    if (!a.ok) return fail(res, 403, "Add this course to play its games.");
    const sb = supabaseAdmin();
    const { data: prev } = await sb.from("game_scores").select("*").eq("user_id", uid(req)).eq("game", d.game).eq("course", d.course).eq("week", d.week).maybeSingle();
    const old = prev as (Row & { id: string }) | null;
    const better = !old || d.score > old.score;
    const now = new Date().toISOString();
    if (old) {
      await sb.from("game_scores").update({ plays: (old.plays || 1) + 1, updated_at: now, ...(better ? { score: d.score, terms: d.terms, hints: d.hints, seconds: d.seconds } : {}) }).eq("id", old.id);
    } else {
      await sb.from("game_scores").insert({ user_id: uid(req), game: d.game, course: d.course, week: d.week, score: d.score, terms: d.terms, hints: d.hints, seconds: d.seconds });
    }
    // XP once per game per week, on the first completed run.
    let xp = 0;
    if (!old) {
      xp = XP[d.game];
      await sb.from("xp_events").insert({ user_id: uid(req), amount: xp, reason: `game:${d.game}:${d.course}:w${d.week}` });
    }
    res.json({ ok: true, best: better ? d.score : old!.score, newBest: better, xp });
  } catch (e) {
    dbFail(res, e);
  }
});

router.get("/games/mine", requireAuth, async (req: Request, res: Response) => {
  const course = String(req.query.course || "").trim().slice(0, 20);
  try {
    const rows = await pageAll<Row>((from, to) => {
      let q = supabaseAdmin().from("game_scores").select("user_id,game,course,week,score,terms,hints,seconds,plays").eq("user_id", uid(req));
      if (course) q = q.eq("course", course);
      return q.order("id").range(from, to);
    });
    // Key terms mastered: per week the most terms solved in either game.
    const perWeek = new Map<string, number>();
    for (const r of rows) {
      const k = `${r.course}|${r.week}`;
      perWeek.set(k, Math.max(perWeek.get(k) || 0, r.terms));
    }
    res.json({ termsMastered: [...perWeek.values()].reduce((s, n) => s + n, 0), weeks: rows.map((r) => ({ game: r.game, course: r.course, week: r.week, best: r.score, terms: r.terms, plays: r.plays })) });
  } catch (e) {
    dbFail(res, e);
  }
});

// Term of the Day: a key term from the course's notes, the same for everyone
// in the course on a given day (the app picks it from the notes). The first
// finished attempt is saved; solving it counts as today's study (streak).
const DAILY_XP = 10;
const dayOk = (day: string) => {
  const t = new Date(`${day}T12:00:00Z`).getTime();
  return Number.isFinite(t) && Math.abs(Date.now() - t) < 2 * 86400000;
};
router.get("/games/daily", requireAuth, async (req: Request, res: Response) => {
  const course = String(req.query.course || "").trim();
  const day = String(req.query.day || "");
  if (!course || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return fail(res, 400, "Pick a course and a day.");
  try {
    const sb = supabaseAdmin();
    const [{ count: played }, { count: solved }, { data: mine }] = await Promise.all([
      sb.from("daily_word_results").select("user_id", { count: "exact", head: true }).eq("course", course).eq("day", day),
      sb.from("daily_word_results").select("user_id", { count: "exact", head: true }).eq("course", course).eq("day", day).eq("solved", true),
      sb.from("daily_word_results").select("guesses,solved").eq("course", course).eq("day", day).eq("user_id", uid(req)).maybeSingle(),
    ]);
    res.json({ played: played ?? 0, solved: solved ?? 0, mine: (mine as { guesses: number; solved: boolean } | null) ?? null });
  } catch (e) {
    dbFail(res, e);
  }
});

router.post("/games/daily", requireAuth, async (req: Request, res: Response) => {
  const parsed = z.object({
    course: z.string().trim().min(2).max(20),
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    word: z.string().trim().toUpperCase().regex(/^[A-Z]{4,9}$/),
    guesses: z.number().int().min(1).max(6),
    solved: z.boolean(),
  }).safeParse(req.body);
  if (!parsed.success || !dayOk(parsed.data.day)) return fail(res, 400, "That result doesn't look right.");
  const d = parsed.data;
  try {
    const { ok } = await access(req, d.course);
    if (!ok) return fail(res, 403, "Join the course to play its Term of the Day.");
    const sb = supabaseAdmin();
    const { data: saved } = await sb
      .from("daily_word_results")
      .upsert({ user_id: uid(req), course: d.course, day: d.day, word: d.word, guesses: d.guesses, solved: d.solved }, { onConflict: "user_id,course,day", ignoreDuplicates: true })
      .select("user_id");
    const first = !!(saved && (saved as unknown[]).length);
    let xp = 0;
    if (first && d.solved) {
      xp = DAILY_XP;
      await sb.from("xp_events").insert({ user_id: uid(req), amount: xp, reason: `game:daily:${d.course}:${d.day}` });
    }
    const { count: solvedCount } = await sb.from("daily_word_results").select("user_id", { count: "exact", head: true }).eq("course", d.course).eq("day", d.day).eq("solved", true);
    res.json({ ok: true, first, xp, solved: solvedCount ?? 0 });
  } catch (e) {
    dbFail(res, e);
  }
});

export default router;
