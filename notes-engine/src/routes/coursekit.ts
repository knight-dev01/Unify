import { Router, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { clientKey } from "../middleware/limits";
import { supabaseAdmin } from "../lib/supabase";
import { requireAuth, type AuthedRequest } from "../middleware/requireAuth";

// Course kit (Studio G1–G8: outline, past papers, practice packs) and step
// practice (design D: lecturer levels over the practice question pool, with
// per-step results). Tables: migration 0067_course_kit_step_practice.
// Authors are lecturers, contributors on their assigned courses (teaching
// enrollment, as requireCourseAccess) and admins. Students read live items.

const router = Router();

const uid = (req: Request) => (req as AuthedRequest).userId as string;
const fail = (res: Response, status: number, message: string) => res.status(status).json({ error: message });
const dbFail = (res: Response, e: unknown) => res.status(500).json({ error: "Database error", message: e instanceof Error ? e.message : String(e) });
const clean = (s: unknown) => String(s ?? "").trim().toUpperCase().replace(/\s+/g, " ");
const variants = (c: string) => [...new Set([c, c.replace(/\s/g, "")])];

type Me = { id: string; role: string | null; is_admin: boolean | null };
async function me(req: Request): Promise<Me | null> {
  const { data } = await supabaseAdmin().from("profiles").select("id,role,is_admin").eq("id", uid(req)).maybeSingle();
  return (data as Me | null) ?? null;
}
const isAdmin = (m: Me | null) => !!m && (!!m.is_admin || m.role === "admin");
function adminEmail(email: string): boolean {
  const list = (process.env.ADMIN_EMAILS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return !!email && list.includes(email.toLowerCase());
}
async function enrolled(userId: string, course: string, kind: "taking" | "teaching") {
  const { data } = await supabaseAdmin().from("enrollments").select("course").eq("user_id", userId).eq("kind", kind).in("course", variants(course)).limit(1);
  return !!(data && data.length);
}
// Same rule as the Studio: lecturers and admins author broadly, contributors
// only on courses assigned to them.
async function canAuthor(m: Me | null, course: string): Promise<boolean> {
  if (!m || !course) return false;
  if (isAdmin(m)) return true;
  if (m.role === "lecturer") return true;
  if (m.role === "contributor") return enrolled(m.id, course, "teaching");
  try {
    const u = await supabaseAdmin().auth.admin.getUserById(m.id);
    return adminEmail((u.data as { user?: { email?: string } } | null)?.user?.email || "");
  } catch {
    return false;
  }
}
// Course staff for practice levels: the course's lecturer, or an admin.
async function teaches(m: Me | null, course: string) {
  if (!m) return false;
  if (isAdmin(m)) return true;
  return (m.role === "lecturer" || m.role === "contributor") && (await enrolled(m.id, course, "teaching"));
}

const writeLimit = rateLimit({ windowMs: 60_000, limit: 120, keyGenerator: clientKey, standardHeaders: true, legacyHeaders: false });

/* ============================== Course kit ============================== */

type OutlineRow = { id: string; course: string; status: "draft" | "live"; weeks: { week: number; title: string; summary: string; comingSoon: boolean }[] };
type PaperRow = { id: string; course: string; session: string; kind: string; instructions: string; status: string; created_at: string };
type QuestionRow = { id: string; paper_id: string; position: number; text: string; marks: number; week: number | null; diagram_needed: boolean };
type PackRow = { id: string; paper_id: string; course: string; title: string; status: string };
type StepRow = { id: string; pack_id: string; question_id: string; position: number; text: string; checked: boolean };

async function outlineFor(course: string): Promise<OutlineRow | null> {
  const { data } = await supabaseAdmin().from("course_outlines").select("id,course,status,weeks").in("course", variants(course)).limit(1);
  return ((data ?? [])[0] as OutlineRow | undefined) ?? null;
}
async function paperWithCourse(id: string): Promise<PaperRow | null> {
  const { data } = await supabaseAdmin().from("past_papers").select("id,course,session,kind,instructions,status,created_at").eq("id", id).maybeSingle();
  return (data as PaperRow | null) ?? null;
}
async function questionsOf(paperIds: string[]): Promise<QuestionRow[]> {
  if (!paperIds.length) return [];
  const { data, error } = await supabaseAdmin().from("past_paper_questions").select("id,paper_id,position,text,marks,week,diagram_needed").in("paper_id", paperIds).order("position");
  if (error) throw error;
  return (data ?? []) as QuestionRow[];
}
async function stepsOf(packIds: string[]): Promise<StepRow[]> {
  if (!packIds.length) return [];
  const { data, error } = await supabaseAdmin().from("practice_pack_steps").select("id,pack_id,question_id,position,text,checked").in("pack_id", packIds).order("position");
  if (error) throw error;
  return (data ?? []) as StepRow[];
}

router.get("/course-kit", requireAuth, async (req: Request, res: Response) => {
  const course = clean(req.query.course);
  if (!course) return fail(res, 400, "Pass ?course=CODE.");
  try {
    const m = await me(req);
    if (!(await canAuthor(m, course))) return fail(res, 403, "This course is not assigned to you.");
    const outline = await outlineFor(course);
    const { data: papers, error } = await supabaseAdmin().from("past_papers").select("id,course,session,kind,instructions,status,created_at").in("course", variants(course)).order("created_at", { ascending: false }).limit(100);
    if (error) throw error;
    const qs = await questionsOf(((papers ?? []) as PaperRow[]).map((p) => p.id));
    const count = new Map<string, number>();
    for (const q of qs) count.set(q.paper_id, (count.get(q.paper_id) || 0) + 1);
    res.json({
      outline: outline ? { id: outline.id, course: outline.course, status: outline.status, weeks: outline.weeks || [] } : null,
      papers: ((papers ?? []) as PaperRow[]).map((p) => ({ id: p.id, course: p.course, session: p.session, kind: p.kind, instructions: p.instructions, status: p.status, questionCount: count.get(p.id) || 0 })),
    });
  } catch (e) {
    dbFail(res, e);
  }
});

const outlineSchema = z.object({
  course: z.string().min(1).max(20),
  weeks: z.array(z.object({ week: z.number().int().min(1).max(30), title: z.string().trim().min(1).max(200), summary: z.string().trim().max(2000).default("") })).min(1).max(30),
  comingSoonWeeks: z.array(z.number().int().min(1).max(30)).max(30).optional(),
});
router.post("/course-kit/outline", requireAuth, writeLimit, async (req: Request, res: Response) => {
  const parsed = outlineSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, "Give at least one week with a number (1–30) and a title.");
  try {
    const m = await me(req);
    const course = clean(parsed.data.course);
    if (!(await canAuthor(m, course))) return fail(res, 403, "This course is not assigned to you.");
    const byWeek = new Map<number, OutlineRow["weeks"][number]>();
    for (const w of parsed.data.weeks) if (!byWeek.has(w.week)) byWeek.set(w.week, { week: w.week, title: w.title, summary: w.summary, comingSoon: false });
    for (const n of parsed.data.comingSoonWeeks || []) if (!byWeek.has(n)) byWeek.set(n, { week: n, title: "", summary: "", comingSoon: true });
    const weeks = [...byWeek.values()].sort((a, b) => a.week - b.week);
    const sb = supabaseAdmin();
    const existing = await outlineFor(course);
    let id = existing?.id;
    // Editing a live outline keeps it live: the new weeks show at once.
    if (existing) {
      const { error } = await sb.from("course_outlines").update({ weeks, author_id: m!.id, updated_at: new Date().toISOString() }).eq("id", existing.id);
      if (error) throw error;
    } else {
      const { data, error } = await sb.from("course_outlines").insert({ course, weeks, author_id: m!.id }).select("id").single();
      if (error) throw error;
      id = (data as { id: string }).id;
    }
    res.json({ ok: true, outlineId: id });
  } catch (e) {
    dbFail(res, e);
  }
});

router.post("/course-kit/outline/publish", requireAuth, writeLimit, async (req: Request, res: Response) => {
  const course = clean(req.body?.course);
  if (!course) return fail(res, 400, "Pass the course.");
  try {
    const m = await me(req);
    if (!(await canAuthor(m, course))) return fail(res, 403, "This course is not assigned to you.");
    const outline = await outlineFor(course);
    if (!outline) return fail(res, 404, "Save the outline first.");
    if (!(outline.weeks || []).some((w) => !w.comingSoon)) return fail(res, 400, "The outline has no weeks yet.");
    const { error } = await supabaseAdmin().from("course_outlines").update({ status: "live", published_at: new Date().toISOString() }).eq("id", outline.id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (e) {
    dbFail(res, e);
  }
});

const KINDS = ["exam", "mid-semester", "quiz"] as const;
const questionSchema = z.object({
  text: z.string().trim().min(1).max(4000),
  marks: z.number().int().min(0).max(200).default(0),
  week: z.number().int().min(1).max(30).nullable().optional(),
  diagramNeeded: z.boolean().optional(),
});
const paperSchema = z.object({
  course: z.string().min(1).max(20),
  session: z.string().trim().min(1).max(40),
  kind: z.enum(KINDS),
  instructions: z.string().trim().max(2000).optional(),
  questions: z.array(questionSchema).min(1).max(60),
  makePracticePack: z.boolean().optional(),
});
const paperPatchSchema = z.object({
  session: z.string().trim().min(1).max(40).optional(),
  kind: z.enum(KINDS).optional(),
  instructions: z.string().trim().max(2000).optional(),
  questions: z.array(questionSchema).min(1).max(60).optional(),
});

async function writeQuestions(paperId: string, questions: z.infer<typeof questionSchema>[]) {
  const rows = questions.map((q, i) => ({ paper_id: paperId, position: i + 1, text: q.text, marks: q.marks ?? 0, week: q.week ?? null, diagram_needed: !!q.diagramNeeded }));
  const { error } = await supabaseAdmin().from("past_paper_questions").insert(rows);
  if (error) throw error;
}

router.post("/course-kit/papers", requireAuth, writeLimit, async (req: Request, res: Response) => {
  const parsed = paperSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, "Give the session, the kind of paper and at least one question.");
  try {
    const m = await me(req);
    const d = parsed.data;
    const course = clean(d.course);
    if (!(await canAuthor(m, course))) return fail(res, 403, "This course is not assigned to you.");
    const sb = supabaseAdmin();
    const { data, error } = await sb.from("past_papers").insert({ course, session: d.session, kind: d.kind, instructions: d.instructions || "", author_id: m!.id }).select("id").single();
    if (error) throw error;
    const paperId = (data as { id: string }).id;
    try {
      await writeQuestions(paperId, d.questions);
    } catch (e) {
      await sb.from("past_papers").delete().eq("id", paperId);
      throw e;
    }
    let packId: string | null = null;
    if (d.makePracticePack) {
      const { data: pack, error: pErr } = await sb.from("practice_packs").insert({ paper_id: paperId, course, title: `${d.session} ${d.kind}` }).select("id").single();
      if (pErr) throw pErr;
      packId = (pack as { id: string }).id;
    }
    res.json({ ok: true, paperId, packId });
  } catch (e) {
    dbFail(res, e);
  }
});

router.patch("/course-kit/papers/:id", requireAuth, writeLimit, async (req: Request, res: Response) => {
  const parsed = paperPatchSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, "Check the session, kind and questions.");
  try {
    const m = await me(req);
    const paper = await paperWithCourse(req.params.id);
    if (!paper) return fail(res, 404, "That paper is gone.");
    if (!(await canAuthor(m, paper.course))) return fail(res, 403, "This course is not assigned to you.");
    const d = parsed.data;
    const sb = supabaseAdmin();
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (d.session !== undefined) patch.session = d.session;
    if (d.kind !== undefined) patch.kind = d.kind;
    if (d.instructions !== undefined) patch.instructions = d.instructions;
    const { error } = await sb.from("past_papers").update(patch).eq("id", paper.id);
    if (error) throw error;
    if (d.questions) {
      // Replacing the questions drops their pack steps too (cascade).
      const { error: dErr } = await sb.from("past_paper_questions").delete().eq("paper_id", paper.id);
      if (dErr) throw dErr;
      await writeQuestions(paper.id, d.questions);
    }
    if (d.session !== undefined || d.kind !== undefined) {
      const fresh = await paperWithCourse(paper.id);
      if (fresh) await sb.from("practice_packs").update({ title: `${fresh.session} ${fresh.kind}` }).eq("paper_id", paper.id);
    }
    res.json({ ok: true });
  } catch (e) {
    dbFail(res, e);
  }
});

router.post("/course-kit/papers/:id/publish", requireAuth, writeLimit, async (req: Request, res: Response) => {
  try {
    const m = await me(req);
    const paper = await paperWithCourse(req.params.id);
    if (!paper) return fail(res, 404, "That paper is gone.");
    if (!(await canAuthor(m, paper.course))) return fail(res, 403, "This course is not assigned to you.");
    if (!(await questionsOf([paper.id])).length) return fail(res, 400, "Add at least one question first.");
    const { error } = await supabaseAdmin().from("past_papers").update({ status: "live", published_at: new Date().toISOString() }).eq("id", paper.id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (e) {
    dbFail(res, e);
  }
});

router.get("/course-kit/packs", requireAuth, async (req: Request, res: Response) => {
  const course = clean(req.query.course);
  if (!course) return fail(res, 400, "Pass ?course=CODE.");
  try {
    const m = await me(req);
    if (!(await canAuthor(m, course))) return fail(res, 403, "This course is not assigned to you.");
    const sb = supabaseAdmin();
    const { data: packs, error } = await sb.from("practice_packs").select("id,paper_id,course,title,status").in("course", variants(course)).order("created_at", { ascending: false }).limit(100);
    if (error) throw error;
    const list = (packs ?? []) as PackRow[];
    const paperIds = list.map((p) => p.paper_id);
    const { data: papers } = paperIds.length ? await sb.from("past_papers").select("id,session,kind").in("id", paperIds) : { data: [] };
    const paperBy = new Map(((papers ?? []) as { id: string; session: string; kind: string }[]).map((p) => [p.id, p]));
    const qs = await questionsOf(paperIds);
    const steps = await stepsOf(list.map((p) => p.id));
    res.json({
      packs: list.map((p) => ({
        id: p.id,
        paperId: p.paper_id,
        session: paperBy.get(p.paper_id)?.session || "",
        kind: paperBy.get(p.paper_id)?.kind || "",
        title: p.title,
        status: p.status,
        questions: qs.filter((q) => q.paper_id === p.paper_id).map((q) => {
          const own = steps.filter((s) => s.pack_id === p.id && s.question_id === q.id);
          const state = !own.length ? "not_started" : own.every((s) => s.checked) ? "checked" : "to_check";
          return { questionId: q.id, position: q.position, text: q.text, marks: q.marks, state, steps: own.map((s) => ({ id: s.id, position: s.position, text: s.text, checked: s.checked })) };
        }),
      })),
    });
  } catch (e) {
    dbFail(res, e);
  }
});

async function packWithCourse(id: string): Promise<PackRow | null> {
  const { data } = await supabaseAdmin().from("practice_packs").select("id,paper_id,course,title,status").eq("id", id).maybeSingle();
  return (data as PackRow | null) ?? null;
}

const stepsSchema = z.object({
  questionId: z.string().uuid(),
  steps: z.array(z.object({ text: z.string().trim().min(1).max(2000), checked: z.boolean() })).max(30),
});
router.patch("/course-kit/packs/:id/steps", requireAuth, writeLimit, async (req: Request, res: Response) => {
  const parsed = stepsSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, "Each step needs some text (up to 30 steps).");
  try {
    const m = await me(req);
    const pack = await packWithCourse(req.params.id);
    if (!pack) return fail(res, 404, "That pack is gone.");
    if (!(await canAuthor(m, pack.course))) return fail(res, 403, "This course is not assigned to you.");
    const sb = supabaseAdmin();
    const { data: q } = await sb.from("past_paper_questions").select("id").eq("id", parsed.data.questionId).eq("paper_id", pack.paper_id).maybeSingle();
    if (!q) return fail(res, 404, "That question isn't in this pack.");
    const { error: dErr } = await sb.from("practice_pack_steps").delete().eq("pack_id", pack.id).eq("question_id", parsed.data.questionId);
    if (dErr) throw dErr;
    if (parsed.data.steps.length) {
      const { error } = await sb.from("practice_pack_steps").insert(parsed.data.steps.map((s, i) => ({ pack_id: pack.id, question_id: parsed.data.questionId, position: i + 1, text: s.text, checked: s.checked })));
      if (error) throw error;
    }
    res.json({ ok: true });
  } catch (e) {
    dbFail(res, e);
  }
});

router.post("/course-kit/packs/:id/publish", requireAuth, writeLimit, async (req: Request, res: Response) => {
  try {
    const m = await me(req);
    const pack = await packWithCourse(req.params.id);
    if (!pack) return fail(res, 404, "That pack is gone.");
    if (!(await canAuthor(m, pack.course))) return fail(res, 403, "This course is not assigned to you.");
    // Students only ever see checked steps, so at least one must be checked.
    const steps = await stepsOf([pack.id]);
    if (!steps.some((s) => s.checked)) return fail(res, 400, "Check the steps of at least one question first.");
    const { error } = await supabaseAdmin().from("practice_packs").update({ status: "live", published_at: new Date().toISOString() }).eq("id", pack.id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (e) {
    dbFail(res, e);
  }
});

// What students see: the live outline, live papers and live packs (checked steps only).
router.get("/course-kit/live", requireAuth, async (req: Request, res: Response) => {
  const course = clean(req.query.course);
  if (!course) return fail(res, 400, "Pass ?course=CODE.");
  try {
    const sb = supabaseAdmin();
    const outline = await outlineFor(course);
    const { data: papers, error } = await sb.from("past_papers").select("id,course,session,kind,instructions,status,created_at").in("course", variants(course)).eq("status", "live").order("session", { ascending: false }).limit(100);
    if (error) throw error;
    const livePapers = (papers ?? []) as PaperRow[];
    const { data: packs } = await sb.from("practice_packs").select("id,paper_id,course,title,status").in("course", variants(course)).eq("status", "live").limit(100);
    const livePacks = ((packs ?? []) as PackRow[]).filter((p) => livePapers.some((x) => x.id === p.paper_id));
    const qs = await questionsOf(livePapers.map((p) => p.id));
    const steps = (await stepsOf(livePacks.map((p) => p.id))).filter((s) => s.checked);
    const paperBy = new Map(livePapers.map((p) => [p.id, p]));
    res.json({
      outline: outline && outline.status === "live" ? { weeks: outline.weeks || [] } : null,
      papers: livePapers.map((p) => ({
        id: p.id, session: p.session, kind: p.kind, instructions: p.instructions,
        questions: qs.filter((q) => q.paper_id === p.id).map((q) => ({ id: q.id, position: q.position, text: q.text, marks: q.marks, week: q.week, diagramNeeded: q.diagram_needed })),
      })),
      packs: livePacks.map((p) => ({
        id: p.id, paperId: p.paper_id, session: paperBy.get(p.paper_id)?.session || "", kind: paperBy.get(p.paper_id)?.kind || "", title: p.title,
        questions: qs.filter((q) => q.paper_id === p.paper_id).map((q) => ({
          questionId: q.id, position: q.position, text: q.text, marks: q.marks,
          steps: steps.filter((s) => s.pack_id === p.id && s.question_id === q.id).map((s) => ({ id: s.id, position: s.position, text: s.text })),
        })).filter((q) => q.steps.length > 0),
      })),
    });
  } catch (e) {
    dbFail(res, e);
  }
});

/* ============================ Step practice ============================ */

type LevelRow = { id: string; course: string; title: string; subtitle: string; position: number; author_id: string | null };
type PQRow = { id: string; week: number | null; question: string; options: string[]; correct_index: number; explanation: string | null; level_id: string | null; author_id: string | null };

router.get("/practice/levels", requireAuth, async (req: Request, res: Response) => {
  const course = clean(req.query.course);
  if (!course) return fail(res, 400, "Pass ?course=CODE.");
  try {
    const m = await me(req);
    const staff = await teaches(m, course);
    if (!m || !(staff || (await enrolled(m.id, course, "taking")))) return fail(res, 403, "Add this course to practise.");
    const sb = supabaseAdmin();
    const { data: levels, error } = await sb.from("practice_levels").select("id,course,title,subtitle,position,author_id").in("course", variants(course)).order("position").order("created_at").limit(50);
    if (error) throw error;
    const lv = (levels ?? []) as LevelRow[];
    const { data: qs } = lv.length
      ? await sb.from("practice_questions").select("id,week,question,options,correct_index,explanation,level_id,author_id").in("level_id", lv.map((l) => l.id)).order("week", { ascending: true, nullsFirst: false }).order("created_at")
      : { data: [] };
    const pool = (qs ?? []) as PQRow[];
    const out = lv.map((l) => {
      const steps = pool.filter((q) => q.level_id === l.id).map((q) => ({
        key: q.id, questionId: q.id, question: q.question, options: q.options, correctIndex: q.correct_index, explanation: q.explanation || "", week: q.week,
      }));
      return { key: l.id, title: l.title, subtitle: l.subtitle || `${steps.length} step${steps.length === 1 ? "" : "s"}`, steps };
    });
    // My progress per level: best = steps I've got right at least once,
    // done = every current step attempted.
    const progress: Record<string, { done: boolean; best: number; total: number }> = {};
    if (lv.length) {
      const { data: att } = await sb.from("practice_attempts").select("level_key,question_id,correct").eq("user_id", m.id).in("level_key", lv.map((l) => l.id)).limit(5000);
      const rows = (att ?? []) as { level_key: string; question_id: string | null; correct: boolean }[];
      for (const l of out) {
        const ids = new Set(l.steps.map((s) => s.questionId));
        const mine = rows.filter((r) => r.level_key === l.key && r.question_id && ids.has(r.question_id));
        if (!mine.length) continue;
        const tried = new Set(mine.map((r) => r.question_id));
        const right = new Set(mine.filter((r) => r.correct).map((r) => r.question_id));
        progress[l.key] = { done: l.steps.length > 0 && tried.size >= l.steps.length, best: right.size, total: l.steps.length };
      }
    }
    res.json({ levels: out, progress });
  } catch (e) {
    dbFail(res, e);
  }
});

const levelSchema = z.object({ course: z.string().min(1).max(20), title: z.string().trim().min(1).max(80), subtitle: z.string().trim().max(160).optional() });
router.post("/practice/levels", requireAuth, writeLimit, async (req: Request, res: Response) => {
  const parsed = levelSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, "Give the level a title.");
  try {
    const m = await me(req);
    const course = clean(parsed.data.course);
    if (!m || !(m.role === "lecturer" || isAdmin(m)) || !(await teaches(m, course))) return fail(res, 403, "Only the course's lecturer adds practice levels.");
    const sb = supabaseAdmin();
    const { data: last } = await sb.from("practice_levels").select("position").in("course", variants(course)).order("position", { ascending: false }).limit(1);
    const position = (((last ?? [])[0] as { position?: number } | undefined)?.position ?? 0) + 1;
    const { data, error } = await sb.from("practice_levels").insert({ course, title: parsed.data.title, subtitle: parsed.data.subtitle || "", position, author_id: m.id }).select("id,title,subtitle").single();
    if (error) throw error;
    const row = data as { id: string; title: string; subtitle: string };
    res.json({ ok: true, level: { key: row.id, title: row.title, subtitle: row.subtitle } });
  } catch (e) {
    dbFail(res, e);
  }
});

router.delete("/practice/levels/:id", requireAuth, async (req: Request, res: Response) => {
  try {
    const m = await me(req);
    const sb = supabaseAdmin();
    const { data } = await sb.from("practice_levels").select("id,course,author_id").eq("id", req.params.id).maybeSingle();
    const lv = data as { id: string; course: string; author_id: string | null } | null;
    if (!lv) return fail(res, 404, "That level is gone.");
    if (lv.author_id !== m?.id && !isAdmin(m) && !(m?.role === "lecturer" && (await teaches(m, lv.course)))) return fail(res, 403, "Only the course's lecturer removes levels.");
    // Its questions go back to the pool (level_id ON DELETE SET NULL).
    const { error } = await sb.from("practice_levels").delete().eq("id", lv.id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (e) {
    dbFail(res, e);
  }
});

router.patch("/practice/:id", requireAuth, writeLimit, async (req: Request, res: Response) => {
  const levelKey = req.body?.levelKey;
  if (levelKey !== null && typeof levelKey !== "string") return fail(res, 400, "Pick a level, or none.");
  try {
    const m = await me(req);
    const sb = supabaseAdmin();
    const { data } = await sb.from("practice_questions").select("id,course,author_id").eq("id", req.params.id).maybeSingle();
    const q = data as { id: string; course: string; author_id: string | null } | null;
    if (!q) return fail(res, 404, "That question is gone.");
    if (q.author_id !== m?.id && !isAdmin(m)) return fail(res, 403, "Only the author can move this question.");
    let levelId: string | null = null;
    if (levelKey) {
      const { data: lv } = await sb.from("practice_levels").select("id,course").eq("id", levelKey).maybeSingle();
      const l = lv as { id: string; course: string } | null;
      if (!l || clean(l.course).replace(/\s/g, "") !== clean(q.course).replace(/\s/g, "")) return fail(res, 400, "That level isn't in this course.");
      levelId = l.id;
    }
    const { error } = await sb.from("practice_questions").update({ level_id: levelId }).eq("id", q.id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (e) {
    dbFail(res, e);
  }
});

const attemptSchema = z.object({
  course: z.string().min(1).max(20),
  level: z.string().min(1).max(80),
  step: z.number().int().min(0).max(200),
  questionId: z.string().uuid().optional(),
  correct: z.boolean(),
  ms: z.number().int().min(0).max(3_600_000),
  week: z.number().int().min(1).max(30).optional(),
});
router.post("/practice/attempt", requireAuth, writeLimit, async (req: Request, res: Response) => {
  const parsed = attemptSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, "Bad step result.");
  try {
    const d = parsed.data;
    const { error } = await supabaseAdmin().from("practice_attempts").insert({
      user_id: uid(req), course: clean(d.course), level_key: d.level, step: d.step, question_id: d.questionId ?? null, correct: d.correct, ms: d.ms, week: d.week ?? null,
    });
    if (error) throw error;
    res.json({ ok: true });
  } catch (e) {
    dbFail(res, e);
  }
});

// Lecturer view: per level, how many runs, and which steps students miss.
router.get("/lecturer/practice-steps", requireAuth, async (req: Request, res: Response) => {
  const course = clean(req.query.course);
  if (!course) return fail(res, 400, "Pass ?course=CODE.");
  try {
    const m = await me(req);
    if (!(await teaches(m, course))) return fail(res, 403, "Only the course's lecturer sees these.");
    const sb = supabaseAdmin();
    const { data: levels } = await sb.from("practice_levels").select("id,title,position").in("course", variants(course)).order("position").limit(50);
    const lv = (levels ?? []) as { id: string; title: string; position: number }[];
    if (!lv.length) return res.json({ levels: [] });
    const ids = lv.map((l) => l.id);
    const [{ data: qs }, { data: att }] = await Promise.all([
      sb.from("practice_questions").select("id,question,level_id,week,created_at").in("level_id", ids).order("week", { ascending: true, nullsFirst: false }).order("created_at"),
      sb.from("practice_attempts").select("level_key,step,question_id,correct,ms").in("level_key", ids).limit(20000),
    ]);
    const questions = (qs ?? []) as { id: string; question: string; level_id: string }[];
    const attempts = (att ?? []) as { level_key: string; step: number; question_id: string | null; correct: boolean; ms: number | null }[];
    res.json({
      levels: lv.map((l) => {
        const mine = attempts.filter((a) => a.level_key === l.id);
        return {
          key: l.id,
          title: l.title,
          attempts: mine.filter((a) => a.step === 0).length,
          questions: questions.filter((q) => q.level_id === l.id).map((q, i) => {
            const rows = mine.filter((a) => a.question_id === q.id);
            const times = rows.map((r) => r.ms).filter((x): x is number => typeof x === "number");
            return {
              key: q.id,
              position: i + 1,
              question: q.question.slice(0, 160),
              asked: rows.length,
              wrongPct: rows.length ? Math.round((rows.filter((r) => !r.correct).length / rows.length) * 100) : 0,
              avgMs: times.length ? Math.round(times.reduce((s, x) => s + x, 0) / times.length) : null,
            };
          }),
        };
      }),
    });
  } catch (e) {
    dbFail(res, e);
  }
});

export default router;
