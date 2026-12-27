import { Router, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { clientKey } from "../middleware/limits";
import { supabaseAdmin } from "../lib/supabase";
import { pageAll } from "../lib/paging";
import { requireAuth, type AuthedRequest } from "../middleware/requireAuth";
import { generateStructuredNote } from "../lib/ai";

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
type QuestionRow = { id: string; paper_id: string; position: number; text: string; marks: number; week: number | null; diagram_needed: boolean; pack_text?: string | null; diagram_url?: string | null };
type PackRow = { id: string; paper_id: string; course: string; title: string; status: string };
type Choice = { text: string; mistake: string };
type StepRow = { id: string; pack_id: string; question_id: string; position: number; text: string; checked: boolean; title?: string | null; choices?: Choice[] | null };

// Rows written before migration 0069 (or read while it is still applying)
// have no title / choices / pack text / picture: read them as blank.
const choicesOf = (s: StepRow): Choice[] => (Array.isArray(s.choices) ? s.choices.filter((c) => c && typeof c.text === "string" && c.text.trim()).map((c) => ({ text: String(c.text), mistake: String(c.mistake || "") })) : []);
const stepOut = (s: StepRow) => ({ id: s.id, position: s.position, title: s.title || "", text: s.text, checked: s.checked, choices: choicesOf(s) });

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
  const sb = supabaseAdmin();
  const full = await sb.from("past_paper_questions").select("id,paper_id,position,text,marks,week,diagram_needed,pack_text,diagram_url").in("paper_id", paperIds).order("position");
  if (!full.error) return (full.data ?? []) as QuestionRow[];
  const { data, error } = await sb.from("past_paper_questions").select("id,paper_id,position,text,marks,week,diagram_needed").in("paper_id", paperIds).order("position");
  if (error) throw error;
  return (data ?? []) as QuestionRow[];
}
async function stepsOf(packIds: string[]): Promise<StepRow[]> {
  if (!packIds.length) return [];
  const sb = supabaseAdmin();
  const full = await sb.from("practice_pack_steps").select("id,pack_id,question_id,position,text,checked,title,choices").in("pack_id", packIds).order("position");
  if (!full.error) return (full.data ?? []) as StepRow[];
  const { data, error } = await sb.from("practice_pack_steps").select("id,pack_id,question_id,position,text,checked").in("pack_id", packIds).order("position");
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
  diagramUrl: z.string().trim().max(2000).regex(/^https:\/\//, "The picture must be an https link.").or(z.literal("")).optional(),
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
  const rows = questions.map((q, i) => ({ paper_id: paperId, position: i + 1, text: q.text, marks: q.marks ?? 0, week: q.week ?? null, diagram_needed: !!q.diagramNeeded || !!q.diagramUrl, diagram_url: q.diagramUrl || "" }));
  const sb = supabaseAdmin();
  const { error } = await sb.from("past_paper_questions").insert(rows);
  if (!error) return;
  // Before migration 0069 the picture column does not exist yet: save the rest.
  if (!/diagram_url/.test(error.message || "")) throw error;
  const { error: e2 } = await sb.from("past_paper_questions").insert(rows.map(({ diagram_url: _u, ...r }) => r));
  if (e2) throw e2;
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
      // Handoff G8: packs are numbered per course ("Pack 4 · Past-paper style").
      const { count } = await sb.from("practice_packs").select("id", { count: "exact", head: true }).in("course", variants(course));
      const { data: pack, error: pErr } = await sb.from("practice_packs").insert({ paper_id: paperId, course, title: `Pack ${(count || 0) + 1} · Past-paper style` }).select("id").single();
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
          return { questionId: q.id, position: q.position, text: q.text, packText: q.pack_text || "", marks: q.marks, week: q.week, diagramNeeded: q.diagram_needed, diagramUrl: q.diagram_url || "", state, steps: own.map(stepOut) };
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

const choiceSchema = z.object({ text: z.string().trim().min(1).max(600), mistake: z.string().trim().max(300).default("") });
const stepsSchema = z.object({
  questionId: z.string().uuid(),
  steps: z.array(z.object({
    text: z.string().trim().min(1).max(2000),
    checked: z.boolean(),
    title: z.string().trim().max(200).optional(),
    choices: z.array(choiceSchema).max(4).optional(),
  })).max(30),
  // The pack's own wording of the question (figures changed); blank = the paper's.
  packText: z.string().trim().max(4000).optional(),
});

async function writeSteps(packId: string, questionId: string, steps: z.infer<typeof stepsSchema>["steps"]) {
  const sb = supabaseAdmin();
  const { error: dErr } = await sb.from("practice_pack_steps").delete().eq("pack_id", packId).eq("question_id", questionId);
  if (dErr) throw dErr;
  if (!steps.length) return;
  const rows = steps.map((s, i) => ({ pack_id: packId, question_id: questionId, position: i + 1, text: s.text, checked: s.checked, title: s.title || "", choices: s.choices || [] }));
  const { error } = await sb.from("practice_pack_steps").insert(rows);
  if (!error) return;
  // Before migration 0069: keep the steps themselves.
  if (!/title|choices/.test(error.message || "")) throw error;
  const { error: e2 } = await sb.from("practice_pack_steps").insert(rows.map(({ title: _t, choices: _c, ...r }) => r));
  if (e2) throw e2;
}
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
    await writeSteps(pack.id, parsed.data.questionId, parsed.data.steps);
    if (parsed.data.packText !== undefined) {
      const { error } = await sb.from("past_paper_questions").update({ pack_text: parsed.data.packText }).eq("id", parsed.data.questionId);
      if (error && !/pack_text/.test(error.message || "")) throw error;
    }
    res.json({ ok: true });
  } catch (e) {
    dbFail(res, e);
  }
});

// Handoff G8b: the AI writes the pack's version of one question (figures
// changed) and breaks the worked solution into steps students pick from.
// Everything comes back unchecked: the contributor checks each step.
const packAiLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 60, keyGenerator: clientKey, standardHeaders: true, legacyHeaders: false });
const PACK_SYSTEM = `You write practice material for Nigerian university engineering students, from one past exam question.
1. Rewrite the question with the figures changed: new numbers that still make physical sense and give a different answer. Keep the method, units, part letters and wording otherwise the same. If the question has no numbers (theory), keep it as it is.
2. Solve your rewritten question and split the full worked solution into 4 to 12 small steps, in order. Each step is one move a student writes down.
3. For each step give a short name (2 to 6 words, e.g. "Put in the values"), the right working for that step, and exactly two wrong versions a student might write, each with the mistake it tests (under 12 words, e.g. "Forgets the starting level").
Use plain text maths: × ÷ − ² ³ √ π, "dh/dt", subscripts as Qin. No LaTeX, no markdown.
Return JSON only, in this shape:
{"question":"...","steps":[{"title":"...","answer":"...","wrong":[{"text":"...","mistake":"..."},{"text":"...","mistake":"..."}]}]}`;

function parsePackJson(text: string): unknown {
  const t = String(text || "").replace(/^\s*```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  if (a < 0 || b <= a) throw new Error("The AI did not return JSON.");
  return JSON.parse(t.slice(a, b + 1));
}
function cleanPack(raw: unknown): { question: string; steps: { title: string; text: string; checked: boolean; choices: Choice[] }[] } | null {
  const r = raw as { question?: unknown; steps?: unknown };
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const question = str(r?.question, 4000);
  const steps = (Array.isArray(r?.steps) ? r.steps : []).slice(0, 30).map((x) => {
    const st = x as { title?: unknown; answer?: unknown; text?: unknown; wrong?: unknown };
    const text = str(st?.answer, 2000) || str(st?.text, 2000);
    const choices = (Array.isArray(st?.wrong) ? st.wrong : []).map((w) => {
      const c = w as { text?: unknown; mistake?: unknown };
      return { text: str(c?.text, 600), mistake: str(c?.mistake, 300) };
    }).filter((c) => c.text && c.text !== text).slice(0, 4);
    return { title: str(st?.title, 200), text, checked: false, choices };
  }).filter((st) => st.text);
  if (!steps.length) return null;
  return { question, steps };
}

router.post("/course-kit/packs/:id/generate", requireAuth, packAiLimit, async (req: Request, res: Response) => {
  const parsed = z.object({ questionId: z.string().uuid() }).safeParse(req.body);
  if (!parsed.success) return fail(res, 400, "Pick a question first.");
  try {
    const m = await me(req);
    const pack = await packWithCourse(req.params.id);
    if (!pack) return fail(res, 404, "That pack is gone.");
    if (!(await canAuthor(m, pack.course))) return fail(res, 403, "This course is not assigned to you.");
    const q = (await questionsOf([pack.paper_id])).find((x) => x.id === parsed.data.questionId);
    if (!q) return fail(res, 404, "That question isn't in this pack.");
    let out: ReturnType<typeof cleanPack> = null;
    try {
      const ai = await generateStructuredNote({ system: PACK_SYSTEM, user: `Course: ${pack.course}\nMarks: ${q.marks}\n\nQuestion:\n${q.text}` });
      out = cleanPack(parsePackJson(ai.text));
    } catch (e) {
      const status = (e as { status?: number })?.status;
      if (status === 429) return fail(res, 429, "The AI is busy. Try again in a minute.");
      return fail(res, 502, "The AI could not write the steps this time. Try again, or type them yourself.");
    }
    if (!out) return fail(res, 502, "The AI could not write the steps this time. Try again, or type them yourself.");
    await writeSteps(pack.id, q.id, out.steps);
    if (out.question) {
      const { error } = await supabaseAdmin().from("past_paper_questions").update({ pack_text: out.question }).eq("id", q.id);
      if (error && !/pack_text/.test(error.message || "")) throw error;
    }
    res.json({ ok: true, packText: out.question, steps: out.steps.length });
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
        questions: qs.filter((q) => q.paper_id === p.id).map((q) => ({ id: q.id, position: q.position, text: q.text, marks: q.marks, week: q.week, diagramNeeded: q.diagram_needed, diagramUrl: q.diagram_url || "" })),
      })),
      packs: livePacks.map((p) => ({
        id: p.id, paperId: p.paper_id, session: paperBy.get(p.paper_id)?.session || "", kind: paperBy.get(p.paper_id)?.kind || "", title: p.title,
        questions: qs.filter((q) => q.paper_id === p.paper_id).map((q) => ({
          questionId: q.id, position: q.position, text: q.pack_text || q.text, marks: q.marks,
          steps: steps.filter((s) => s.pack_id === p.id && s.question_id === q.id).map((s) => ({ id: s.id, position: s.position, title: s.title || "", text: s.text, choices: choicesOf(s) })),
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
      const rows = await pageAll<{ level_key: string; question_id: string | null; correct: boolean }>((from, to) =>
        sb.from("practice_attempts").select("level_key,question_id,correct").eq("user_id", m.id).in("level_key", lv.map((l) => l.id)).order("id").range(from, to));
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
    const [{ data: qs }, attempts] = await Promise.all([
      sb.from("practice_questions").select("id,question,level_id,week,created_at").in("level_id", ids).order("week", { ascending: true, nullsFirst: false }).order("created_at"),
      pageAll<{ level_key: string; step: number; question_id: string | null; correct: boolean; ms: number | null }>((from, to) =>
        sb.from("practice_attempts").select("level_key,step,question_id,correct,ms").in("level_key", ids).order("id").range(from, to)),
    ]);
    const questions = (qs ?? []) as { id: string; question: string; level_id: string }[];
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
