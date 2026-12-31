// @ts-nocheck — legacy JS-style server; new app code lives in typed src/ modules.
const express = require("express");
const cors = require("cors");
const fs = require("fs");
const path = require("path");
require("dotenv").config();

const { validateUnifyNote } = require("./src/schema");
const { requestLogger, logger } = require("./src/middleware/logger");

// Sentry (free tier): crash + 500 visibility. Env-gated — no SENTRY_DSN,
// no-op, zero behavior change. DSN lives in Render env, never in code.
try {
  const Sentry = require("@sentry/node");
  if (process.env.SENTRY_DSN) {
    Sentry.init({ dsn: process.env.SENTRY_DSN, tracesSampleRate: 0.1 });
  }
} catch {
  // sentry not installed/configured — API runs without it
}

const app = express();
const PORT = process.env.PORT || 3000;
// Behind Render's proxy: trust one hop so rate limiters see real client IPs.
app.set("trust proxy", 1);

// The app's own addresses are always allowed (unifylearn.app and the old
// vercel.app address), on top of CORS_ORIGIN, so a domain change can never
// lock the app out of its own server while settings catch up.
const APP_ORIGINS = ["https://unifylearn.app", "https://www.unifylearn.app", "https://unify-virid.vercel.app"];
const CORS_ORIGINS = [...new Set([...(process.env.CORS_ORIGIN || "").split(",").map((s) => s.trim()).filter(Boolean), ...APP_ORIGINS])];
// maxAge: browsers reuse the preflight answer for 2h (Chrome's cap) instead of
// sending an OPTIONS round trip before nearly every authed call.
app.use(cors({ origin: CORS_ORIGINS.length ? CORS_ORIGINS : true, maxAge: 7200 }));
// Gzip JSON and text: notes and lists shrink about 5x, which matters on mobile data.
app.use(require("compression")());
// Big enough for an authored week with figures; far below the old 50mb that one bad request could use to eat memory.
app.use(express.json({ limit: "12mb" }));
// Note writes (publish, edit, delete, seed, admin content) clear the
// assembled-week cache as soon as they succeed, so readers never wait out the TTL.
{
  const { bustWeekCache, NOTE_WRITE } = require("./src/lib/weekCache");
  app.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS" && NOTE_WRITE.test(req.path)) {
      res.on("finish", () => { if (res.statusCode < 400) bustWeekCache(); });
    }
    next();
  });
}
app.use(requestLogger);
const { metricsMiddleware, startSampling } = require("./src/lib/metrics");
const alerts = require("./src/lib/alert");
app.use(metricsMiddleware);

// Load system prompt rules files safely
// dist/ copy first (production), then the repo's docs/ folder (local dev,
// and where the foundation docs live since 2026-11-02).
const firstFound = (...ps: string[]) => ps.find((p) => fs.existsSync(p)) || "";
const rulesPath = firstFound(
  path.join(__dirname, "UNIFY_RULES.md"),
  path.join(__dirname, "..", "docs", "notes-engine-foundation", "UNIFY_RULES.md"),
  path.join(__dirname, "..", "..", "docs", "notes-engine-foundation", "UNIFY_RULES.md"),
  path.join(__dirname, "foundation for Unify notes Engine", "UNIFY_RULES.md"),
);
const mathRulesPath = firstFound(
  path.join(__dirname, "UNIFY_MATHJAX_RULE.md"),
  path.join(__dirname, "..", "docs", "UNIFY_MATHJAX_RULE.md"),
  path.join(__dirname, "..", "..", "docs", "UNIFY_MATHJAX_RULE.md"),
  path.join(__dirname, "foundation for Unify notes Engine", "UNIFY_MATHJAX_RULE.md"),
);

const unifyRules = rulesPath ? fs.readFileSync(rulesPath, "utf-8") : "";
const unifyMathRules = mathRulesPath ? fs.readFileSync(mathRulesPath, "utf-8") : "";
if (!unifyRules || !unifyMathRules) console.error("[ai] WARNING: note rules not found; Studio AI would write without them.");

// The Unify voice for everything the AI writes: Nigerian English, Nigerian
// settings, never Pidgin. It governs only what Unify adds around the
// lecturer's content (analogies, insights, question scenarios, feedback);
// the lecturer's facts, numbers and examples are never changed.
const NIGERIAN_VOICE = `NIGERIAN VOICE (applies to every word you write):
Write the way a sharp, warm Nigerian lecturer or a final-year student who has been through the course explains things to a junior at LASU: clear standard Nigerian English, friendly, direct, never stiff.
- Spelling and usage: British/Nigerian English (colour, metre, programme, analyse, centre, labour, tyre, practise as the verb). Say "lecturer", "course", "level" (200 Level), "semester", "CGPA", "tutorial", "past questions".
- Money is in naira, written ₦ (₦45,000, ₦2.5 million). Never dollars unless the notes say so.
- When YOU add an analogy, insight, worked-example story or question scenario, set it in Nigeria: NEPA/PHCN light going and the generator or inverter coming on, a borehole and overhead tank, Lagos traffic on Third Mainland Bridge, a danfo or BRT, the Lekki toll gate, Dangote refinery, NNPC, a Lagos–Ibadan expressway, market prices at Balogun or Computer Village, a cassava or palm-oil processing mill, a 5 kVA solar setup, a building site in Ikorodu.
- Use Nigerian names for people in examples and questions, mixed across the country: Tunde, Ngozi, Aisha, Emeka, Bisi, Chidi, Fatima, Seun, Halima, Ifeanyi, Kemi, Musa.
- Where a standard or regulator fits, Nigerian ones: NERC, SON, COREN, NESREA, NCC, FRSC. Keep SI units.
- NOT Pidgin. No "abeg", "wahala", "oya", "sabi", "na so", no slang spellings, no forced proverbs, no jokes about tribes or religion, no stereotypes. Warmth comes from familiar settings and plain, encouraging sentences, not from slang.
- Never change the lecturer's facts, numbers, definitions or their own examples. Never replace a technical term with a local one. If the notes already give an example, keep it; add Nigerian colour only in what you create.
- Keep it natural: at most one local reference per subtopic. Not every sentence needs one.`;

const SCHEMA_SPEC = `
{
  "course": "string (e.g. CVE 214)",
  "week": number (e.g. 6),
  "title": "string",
  "subtitle": "string",
  "learningOutcome": "string",
  "metaChips": ["string", "..."],
  "tags": ["string", "..."],
  "topics": [
    {
      "number": 1,
      "lecture": 1,
      "title": "string",
      "abbr": "short-slug",
      "subtopics": [
        {
          "number": "1.1",
          "abbr": "short-slug",
          "title": "string",
          "content": [
            { "type": "paragraph", "text": "string" },
            { "type": "bullets", "items": ["string", "..."], "ordered": false },
            { "type": "formula", "label": "string", "equation": "\\[ LaTeX \\]", "note": "string" },
            { "type": "symbol", "symbol": "string", "name": "string", "desc": "string" },
            { "type": "insight", "text": "string", "kind": "definition | note (optional)", "label": "short uppercase label for a note box (optional)" },
            { "type": "table", "caption": "string", "headers": ["string"], "rows": [["string"]] },
            { "type": "analogy", "text": "string" },
            { "type": "workedExample", "eyebrow": "string", "title": "string", "given": ["string"], "steps": [{ "label": "Step 1", "title": "string", "body": "string", "math": "\\[ LaTeX \\]" }], "result": "string" },
            { "type": "diagram", "caption": "string", "description": "string", "imageRef": "string | null" }
          ],
          "miniCheck": {
            "questions": [
              { "type": "mcq", "question": "string", "options": ["A", "B", "C", "D"], "correctIndex": 0, "mistakes": ["mistake option A tests", "", "...", "..."], "why": "why the right answer is right" },
              { "type": "fitb", "question": "string with ________ blank", "acceptedAnswers": ["string", "..."] },
              { "type": "reveal", "question": "string", "answer": "string with <strong>key terms</strong>" }
            ]
          }
        }
      ],
      "activeRecall": [
        { "badge": "Definition | Mechanism | Comparison | Application", "question": "string", "answer": "string" }
      ],
      "pulseCheck": {
        "number": 1,
        "questions": [
          { "type": "mcq", "question": "string", "options": ["A", "B", "C", "D"], "correctIndex": 0 },
          { "type": "mcq", "question": "string", "options": ["A", "B", "C", "D"], "correctIndex": 0 },
          { "type": "fitb", "question": "string with ________ blank", "acceptedAnswers": ["string", "..."] }
        ]
      }
    }
  ],
  "eoq": {
    "questions": [
      {
        "number": 1,
        "type": "mcq",
        "question": "string",
        "options": ["A", "B", "C", "D"],
        "correct": "A",
        "feedback": { "correct": "string", "wrong": "string" },
        "topicRef": "string (which topic this maps to, for topics to review list)"
      }
    ]
  }
}
`;

const SYSTEM_PROMPT = `${unifyRules}

---

${unifyMathRules}

---

${NIGERIAN_VOICE}

---

OUTPUT FORMAT OVERRIDE:
Everything above describes the Unify note format and how to structure content — follow all of it exactly (Golden Rule, Mini Check density, question-type rotation, Pulse Check structure, EOQ rules, content style, diagram handling).

However, you do NOT output HTML. Output ONLY valid JSON matching the schema below, no preamble, no markdown fences, no commentary:

${SCHEMA_SPEC}

Where the rules describe an HTML structure to copy (Mini Check divs, recall-card, pulse-check, eoq-question), instead populate the corresponding JSON fields — the app's template handles all markup and styling.

Where the raw notes contain a figure/diagram reference, and the admin has NOT tagged it with a [FIGURE: id | caption: ...] placeholder, generate a "diagram" content block with a short caption (6 words or fewer) and, as "description", one plain sentence on what it shows; leave "imageRef" null. Never describe how to draw it. If the admin HAS tagged it, carry the id through as "imageRef" and never invent, describe, or alter the image itself.

LECTURE SPLITTING (BUG-009 — a week is Lecture 1/2/3, never one long topic list):
Every topic carries "lecture" (1, 2 or 3). When the raw notes clearly contain separate taught sessions (headings like Lecture 1 / Lecture 2, Part A/B, Day 1/2, or distinct class dates), group the topics under the matching lecture and number topics from 1 within EACH lecture. When the input is a single session with no such split, put every topic in lecture 1. The week EOQ stays one bank for the whole week (it is shown after the final lecture).

---

NOTE STRUCTURE (Studio handoff, 24 Dec 2026). Where anything above disagrees, THIS wins.
Sections: each "topic" in the JSON is one SECTION of the week.
- Target per section: 600-900 words (about 4-6 phone screens). Never shorter than ~400 words: merge it into the section before it. Never longer than ~1,000 words: split it at the nearest subtopic heading.
- How many sections a week gets is decided by length: under 900 words -> 1; 900-1,800 -> 2; 1,800-2,700 -> 3; more than 2,700 -> 4 (maximum).
- Split only at a subtopic heading. Never split a worked example, a derivation or a diagram from its explanation.
Subtopics: headings 1.1, 1.2, ... with content cards (paragraph/bullets, definition-style insight, diagram, callout, formula, worked example). No "Why it matters" blocks.
Pulse check (one per subtopic, stored as that subtopic's "miniCheck"): EXACTLY 2 questions, in this order:
  1. an "mcq" with 4 options (A-D) testing only what the subtopic has said so far;
  2. a "reveal" recall question ("THINK IT THROUGH": a define-it or explain-it question) with its full "answer".
  It is shown in the middle of the subtopic, so it must only test the first cards of that subtopic.
Section check (stored as the topic's "pulseCheck"): EXACTLY 5 questions covering the whole section, at least 3 "mcq" and the rest "fitb". Each has feedback.
Recall cards ("activeRecall"): not used. Output an empty array.
Week assessment ("eoq"): EXACTLY 10 questions over the whole week. Mix the types: at least 6 "mcq"; the rest "fitb" (short answer), "number" (numeric "answer", "tolerance" and "unit" where the question has a unit) or "maths" (algebraic answer in "acceptedAnswers", written in plain maths such as "R1*R2/(R1+R2)"), or at most 2 "short" (explain-it question answered in a few sentences, with a full "modelAnswer" the student marks themselves against). Every question has "topicRef" and feedback.
Markers in the notes tell you exactly where things go:
- Short marks on their own line: [DIAGRAM: ...] or [DIAGRAM 1: ...], [EQUATION: ...], [QUESTION: ...]. Keep each one, unchanged, as its own paragraph at the same place.
- Long blocks: [DIAGRAM] ... [/DIAGRAM] with id, title, find_it, shows, source. Turn each into a "diagram" content block at that exact place: caption = its title only (6 words or fewer), description = "Find it: " + find_it, a new line, "Shows: " + shows (and a third line "Not in the notes" when source is NOT IN NOTES), imageRef = null, no "mermaid". Older blocks may carry description/labels/purpose instead: use only the title as caption and "Shows: " + purpose as description. Never put drawing instructions, labels lists, image links, image code or SVG anywhere in the note. Never move diagrams to the end and never drop one.
- LaTeX: keep every formula; standalone $$...$$ equations become "formula" blocks.
- "# Diagram Index" and "# Extraction Notes" sections are notes for the contributor, not content: leave them out of the note.
- "# Questions from Material": use them for the Section checks and the Week assessment where they fit.
- Keep EVERY heading and subtopic of the raw notes, in order, with all of its content. Never summarise, shorten or skip a part to save space; if the input is long, keep writing. A Section check or assessment question may only ask about something the note itself explains.
- Key terms: in every paragraph, bullet list and definition, wrap the 1-3 key terms in <strong>...</strong> so students can scan them.
- Labels print once: never start a definition's text with "Definition", and never start a question with "THINK IT THROUGH", "Pulse check" or "Section check" (the app prints those labels). A definition's "label" is the term being defined, never the word "Definition".
- Pulse check and Section check answers must be correct according to the note's own text; check each correctIndex against the subtopic before you output it.
- Markdown tables become "table" blocks. Key definitions become an "insight" block with "kind": "definition". Short warnings, shortcuts or "where X ends" boxes become an "insight" with "kind": "note" and a short "label". Numbered steps become "bullets" with "ordered": true.
`;

// Health check (Render healthCheckPath + client warmup ping)
app.get("/healthz", (req, res) => res.json({ ok: true, service: "unify-api" }));

// v1 app API (Supabase-backed). Compiled to dist/src/routes/v1.js by tsc.
const v1 = require("./src/routes/v1");
app.use("/v1", v1.default || v1);
// Head-of-Class posts + in-person attendance (separate file: v1.ts is already huge).
const classroom = require("./src/routes/classroom");
app.use("/v1", classroom.default || classroom);
// Class lists: HOC uploads, student claims, the HOC's claim inbox.
const classlist = require("./src/routes/classlist");
app.use("/v1", classlist.default || classlist);
// Scoped roles: level admins (class rep approval), HOD and Dean reports (counts only).
const roles = require("./src/routes/roles");
app.use("/v1", roles.default || roles);
// Teaching side: content reports, lecturer posts, course report, attendance per student, lecturer profile.
const teaching = require("./src/routes/teaching");
app.use("/v1", teaching.default || teaching);
// School pages: the student guide (kept by admins) and the class rep's contributors view.
const school = require("./src/routes/school");
app.use("/v1", school.default || school);
// Live wire: urgent messages with a countdown at the top of Home.
const livewire = require("./src/routes/livewire");
app.use("/v1", livewire.default || livewire);
// Course games: best scores, leaderboards, key terms mastered, game XP.
const games = require("./src/routes/games");
app.use("/v1", games.default || games);
// Live performance + browser vitals for the admin panel.
const ops = require("./src/routes/ops");
app.use("/v1", ops.default || ops);
// In-app bug reports (Me › Report a bug) and their admin list.
const bugs = require("./src/routes/bugs");
app.use("/v1", bugs.default || bugs);
// Faculties and departments (admin-managed; every picker reads them).
const structure = require("./src/routes/structure");
app.use("/v1", structure.default || structure);
// Lecturer course claims and the class rep's "Is this your lecturer?".
const lecturers = require("./src/routes/lecturers");
app.use("/v1", lecturers.default || lecturers);
// Lecturer <-> contributor messages per course.
const coursechat = require("./src/routes/coursechat");
app.use("/v1", coursechat.default || coursechat);
// Scheduled reminders: my own times, and the ones admins set for everyone.
const reminders = require("./src/routes/reminders");
app.use("/v1", reminders.default || reminders);
// Course page: lecturers with their weeks and the course intro (Review 3, C1/C10).
const courseLecturers = require("./src/routes/courseLecturers");
app.use("/v1", courseLecturers.default || courseLecturers);
// Class rep: confirm today, class rules (Review 3, C7/C11).
const classRep = require("./src/routes/classRep");
app.use("/v1", classRep.default || classRep);
// Course kit (outline, past papers, practice packs) and step practice levels.
const coursekit = require("./src/routes/coursekit");
app.use("/v1", coursekit.default || coursekit);
// Studio tabs: server drafts (Review), live weeks, unpublish (handoff S-R/S-L).
const studioTabs = require("./src/routes/studio");
app.use("/v1", studioTabs.default || studioTabs);

// Authoring guard: lecturers/contributors only (students get 403).
// convert costs AI money. format/validate stay public (pure functions, no
// secrets, no side effects).
const { requireAuth } = require("./src/middleware/requireAuth");
const { requireAuthor } = require("./src/middleware/requireAuthor");
const convertLimit = require("express-rate-limit")({ windowMs: 60 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false });
app.use("/api/convert", requireAuth, requireAuthor, convertLimit);

// Studio helpers (v2.55): rewrite one question, and read page photos into text.
// Author-only, on the same hourly AI budget as /api/convert. Both return plain
// data for the contributor to check; nothing is saved or published here.
// Studio helpers have their own hourly budgets (handoff 3b reads one photo per
// call, up to 20 pages a week), separate from full-week builds.
const studioAiLimit = require("express-rate-limit")({ windowMs: 60 * 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false });
const pageReadLimit = require("express-rate-limit")({ windowMs: 60 * 60 * 1000, max: 160, standardHeaders: true, legacyHeaders: false });
app.use("/api/studio/ai", requireAuth, requireAuthor, (req, res, next) => (req.path === "/transcribe" ? pageReadLimit : studioAiLimit)(req, res, next));

function parseAiJson(text) {
  const t = String(text || "").replace(/^\s*```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  if (a < 0 || b <= a) throw new Error("The AI did not return JSON.");
  return JSON.parse(t.slice(a, b + 1));
}

const REGEN_SHAPES = {
  mcq: '{"type":"mcq","question":"...","options":["...","...","...","..."],"correctIndex":0,"mistakes":["the mistake option A tests","","...","..."],"why":"why the right answer is right"}',
  fitb: '{"type":"fitb","question":"... ____ ...","acceptedAnswers":["...","..."]}',
  reveal: '{"type":"reveal","question":"...","answer":"..."}',
};

function cleanRegen(kind, q) {
  const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const question = str(q && q.question, 600);
  if (!question) return null;
  if (kind === "mcq") {
    const options = Array.isArray(q.options) ? q.options.map((o) => str(o, 300)).filter(Boolean).slice(0, 4) : [];
    const ci = Number(q.correctIndex);
    if (options.length !== 4 || !Number.isInteger(ci) || ci < 0 || ci > 3) return null;
    // Handoff 6.4: each wrong option says which mistake it tests.
    const mistakes = Array.isArray(q.mistakes) ? options.map((_, i) => (i === ci ? "" : str(q.mistakes[i], 200))) : [];
    const why = str(q.why, 600);
    return { type: "mcq", question, options, correctIndex: ci, ...(mistakes.some(Boolean) ? { mistakes } : {}), ...(why ? { why } : {}) };
  }
  if (kind === "fitb") {
    const acceptedAnswers = Array.isArray(q.acceptedAnswers) ? q.acceptedAnswers.map((o) => str(o, 120)).filter(Boolean).slice(0, 6) : [];
    if (!acceptedAnswers.length) return null;
    return { type: "fitb", question, acceptedAnswers };
  }
  const answer = str(q && q.answer, 1500);
  if (!answer) return null;
  return { type: "reveal", question, answer };
}

app.post("/api/studio/ai/question", async (req, res) => {
  const { course, week, topic, context, question, direction } = req.body || {};
  const DIRECTIONS = {
    again: "Write a NEW question of the same type and difficulty.",
    easier: "Write a NEW, EASIER question of the same type: one step, the most basic idea in the text, plain wording.",
    harder: "Write a NEW, HARDER question of the same type: it should need two steps of reasoning or apply the idea to a new case.",
    angle: "Write a NEW question of the same type that tests the same idea from a DIFFERENT ANGLE (e.g. reverse the question, use a real Nigerian engineering example, or ask why instead of what).",
  };
  const dir = DIRECTIONS[direction] ? direction : "again";
  const kind = question && ["mcq", "fitb", "reveal"].includes(question.type) ? question.type : null;
  if (!kind || typeof question.question !== "string") return res.status(400).json({ error: "Send the question to replace (mcq, fitb or reveal)." });
  const ctx = typeof context === "string" ? context.slice(0, 8000) : "";
  if (!ctx.trim()) return res.status(400).json({ error: "Send the section text the question is about." });
  const system = `You write one study question for Nigerian university engineering students, in Nigerian English (never Pidgin).
${DIRECTIONS[dir]} It must test the section text below. Do not repeat the old question. Use only facts in the text.
For multiple choice, every wrong option must be a believable mistake, and "mistakes" says which mistake each wrong option tests (empty string for the right one).
Maths goes in LaTeX between \\( and \\). Reply with JSON only, exactly this shape:
${REGEN_SHAPES[kind]}`;
  const user = `Course: ${String(course || "").slice(0, 20)} · Week ${Number(week) || 1}${topic ? ` · Topic: ${String(topic).slice(0, 200)}` : ""}
OLD QUESTION (write a different one): ${JSON.stringify(question).slice(0, 2000)}

SECTION TEXT:
${ctx}`;
  try {
    const { generateStructuredNote } = require("./src/lib/ai");
    const out = await generateStructuredNote({ system, user });
    const q = cleanRegen(kind, parseAiJson(out.text));
    if (!q) return res.status(502).json({ error: "The AI's question was incomplete. Try Regenerate again." });
    res.json({ question: q });
  } catch (err) {
    logger.error("studio regenerate failed", { message: err && err.message });
    res.status(502).json({ error: "Could not write a new question right now. Try again in a minute." });
  }
});

// Handoff Add sheet: "Or ask AI" writes ONE block from the contributor's
// instruction and the section text. It returns data only; the contributor
// checks it in the note before anything is saved.
function cleanAiBlock(b) {
  const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const list = (v, max, n) => (Array.isArray(v) ? v.map((x) => str(x, max)).filter(Boolean).slice(0, n) : []);
  if (!b || typeof b !== "object") return null;
  switch (b.type) {
    case "paragraph": { const text = str(b.text, 3000); return text ? { type: "paragraph", text } : null; }
    case "bullets": { const items = list(b.items, 600, 20); return items.length ? { type: "bullets", items, ...(b.ordered ? { ordered: true } : {}) } : null; }
    case "insight": {
      const text = str(b.text, 1500);
      if (!text) return null;
      const kind = b.kind === "definition" || b.kind === "note" ? b.kind : undefined;
      return { type: "insight", text, ...(kind ? { kind } : {}), ...(kind === "note" && str(b.label, 60) ? { label: str(b.label, 60) } : {}) };
    }
    case "formula": { const equation = str(b.equation, 2000); return equation ? { type: "formula", label: str(b.label, 200), equation, note: str(b.note, 1500) } : null; }
    case "table": {
      const headers = list(b.headers, 120, 6);
      const rows = Array.isArray(b.rows) ? b.rows.slice(0, 30).map((r) => (Array.isArray(r) ? r.slice(0, 6).map((c) => str(c, 300)) : [])).filter((r) => r.some(Boolean)) : [];
      if (!rows.length) return null;
      const cols = Math.max(headers.length, ...rows.map((r) => r.length));
      const pad = (r) => [...r, ...Array(Math.max(0, cols - r.length)).fill("")];
      return { type: "table", caption: str(b.caption, 200), headers: pad(headers), rows: rows.map(pad) };
    }
    case "workedExample": {
      const steps = Array.isArray(b.steps) ? b.steps.slice(0, 12).map((st, i) => ({ label: str(st && st.label, 40) || `Step ${i + 1}`, title: str(st && st.title, 300), body: str(st && st.body, 1500), math: str(st && st.math, 1500) })).filter((st) => st.title || st.body || st.math) : [];
      const title = str(b.title, 300);
      if (!title || !steps.length) return null;
      return { type: "workedExample", eyebrow: str(b.eyebrow, 60) || "Worked example", title, given: list(b.given, 300, 12), steps, result: str(b.result, 1500) };
    }
    default: return null;
  }
}

app.post("/api/studio/ai/block", async (req, res) => {
  const { course, week, topic, context, instruction } = req.body || {};
  const ask = typeof instruction === "string" ? instruction.trim().slice(0, 600) : "";
  const ctx = typeof context === "string" ? context.slice(0, 12000) : "";
  if (!ask) return res.status(400).json({ error: "Say what to add, e.g. “Add a worked example for 1.1”." });
  if (!ctx.trim()) return res.status(400).json({ error: "Send the section text the block is about." });
  const system = `You add ONE block to a university engineering study note for Nigerian students, in Nigerian English (never Pidgin).
Use only facts in the section text and the lecturer's notes given. Do not invent values the notes do not support; if a worked example needs numbers, take them from the notes.
Maths goes in LaTeX between \\( and \\) (or \\[ \\] for display). Reply with JSON only: ONE object, one of these shapes:
{"type":"paragraph","text":"... <strong>key term</strong> ..."}
{"type":"bullets","items":["..."],"ordered":false}
{"type":"insight","kind":"definition","text":"..."}
{"type":"insight","kind":"note","label":"SHORT LABEL","text":"..."}
{"type":"formula","label":"...","equation":"\\[ ... \\]","note":"what each symbol means"}
{"type":"table","caption":"...","headers":["..."],"rows":[["..."]]}
{"type":"workedExample","eyebrow":"Worked example","title":"...","given":["..."],"steps":[{"label":"Step 1","title":"...","body":"...","math":"\\[ ... \\]"}],"result":"..."}`;
  const user = `Course: ${String(course || "").slice(0, 20)} · Week ${Number(week) || 1}${topic ? ` · Section: ${String(topic).slice(0, 200)}` : ""}
WHAT TO ADD: ${ask}

SECTION TEXT AND NOTES:
${ctx}`;
  try {
    const { generateStructuredNote } = require("./src/lib/ai");
    const out = await generateStructuredNote({ system, user });
    const block = cleanAiBlock(parseAiJson(out.text));
    if (!block) return res.status(502).json({ error: "The AI's block was incomplete. Try again, or say it another way." });
    res.json({ block });
  } catch (err) {
    logger.error("studio ask-ai block failed", { message: err && err.message });
    res.status(502).json({ error: "Could not write that block right now. Try again in a minute." });
  }
});

app.post("/api/studio/ai/transcribe", async (req, res) => {
  const images = Array.isArray(req.body && req.body.images) ? req.body.images : [];
  const ok = images.filter(
    (im) => im && typeof im.data === "string" && /^image\/(jpeg|png|webp)$/.test(im.mime || "") && im.data.length <= 2_000_000
  );
  if (!ok.length || ok.length !== images.length || ok.length > 8) {
    return res.status(400).json({ error: "Send 1 to 8 page photos (JPEG, PNG or WebP, under 1.5 MB each)." });
  }
  const system = `You read photos of a lecturer's handwritten or printed notes, in page order.
Type out everything on the pages as plain text: keep headings, numbered and bulleted lists, definitions and worked examples in order.
Write equations in LaTeX between \\( and \\). Where a page has a diagram, write [DIAGRAM: what it shows] in its place.
If a word cannot be read, write [unclear]. Do not add, explain or summarise anything.
If a page is too blurry, dark or cut off to read most of it, set "readable" to false and say why in "reason" (one short sentence a contributor can act on, e.g. "The page is blurry; take the photo again in good light.").
Reply with JSON only: {"text":"...","readable":true,"reason":""}`;
  try {
    const { generateStructuredNote } = require("./src/lib/ai");
    const out = await generateStructuredNote({ system, user: `${ok.length} page photo(s), in order.`, images: ok.map((im) => ({ mime: im.mime, data: im.data })) });
    const parsed = parseAiJson(out.text) || {};
    const text = String(parsed.text || "").trim();
    // Handoff 3b / ER1: a page that can't be read comes back as "blurry" with
    // a reason, so the Studio can ask for that one page again.
    const readable = parsed.readable !== false && text.length > 0;
    res.json({ text: text.slice(0, 60000), readable, reason: readable ? "" : String(parsed.reason || "The page could not be read.").slice(0, 200) });
  } catch (err) {
    logger.error("studio transcribe failed", { message: err && err.message });
    res.status(502).json({ error: "Could not read the photos right now. Try again, or paste the text instead." });
  }
});

// Copy-paste prompt pack for EXTERNAL AI (lecturer's own ChatGPT /
// Claude / Gemini app). Same schema + hard rules as the built-in converter,
// so pasted-back JSON imports identically while spending zero server AI
// tokens. Public (no secrets, no side effects).
const FORMAT_PACK = `You turn messy lecture notes into Unify study JSON.

HOW TO USE
1. Paste this whole prompt AND your raw lecture notes into the chat below.
2. The AI replies with JSON only. Copy that JSON (nothing else).
3. In Unify Studio choose "External AI", paste it, Import, Review, Publish.

HARD RULES (the app validates every one of these — break one and import warns):
- Top-level fields, all required: course (string), week (integer), title,
  subtitle, learningOutcome, metaChips (string[]), tags (string[]),
  topics (array, at least 1), eoq (object with questions array).
- Every topic: number (integer), title, abbr (short slug), subtopics
  (at least 1), activeRecall (at least 1 card), pulseCheck (EXACTLY 3
  questions in this order: MCQ, MCQ, FITB).
- Every subtopic: number (string like "1.1"), abbr, title, content
  (array, may be empty), miniCheck.questions (at least 1).
- Mini-check question types: mcq {question, options[2..4], correctIndex},
  fitb {question with ________ blank, acceptedAnswers (at least 1)},
  reveal {question, answer}. Never put the same type twice in a row.
- Active recall card: {badge, question, answer}. Badge is one of:
  Definition | Mechanism | Comparison | Application.
- EOQ (end-of-week quiz): EXACTLY 10 questions — 8 mcq + 2 fitb. Every
  question needs: number, question, feedback {correct, wrong}, topicRef
  (topic number as string, e.g. "2"). MCQ needs options + correct (letter
  "A"/"B"/"C"/"D"); FITB needs acceptedAnswers.
- Math goes in LaTeX inside \\\\[ ... \\\\] (display) or \\\\( ... \\\\) (inline).
- Output ONLY valid JSON matching the schema below. No preamble, no
  markdown fences, no commentary.

SCHEMA:
${SCHEMA_SPEC}

MINI EXAMPLE (shape reference — your note must still satisfy every rule above,
including exactly-3 pulse checks and exactly-10 EOQ):
{
  "course": "CVE 214",
  "week": 6,
  "title": "Averaging Precipitation over an Area",
  "subtitle": "Three methods engineers use",
  "learningOutcome": "Describe the three averaging methods and their limits.",
  "metaChips": ["CVE 214", "Week 6"],
  "tags": ["Thiessen", "Isohyetal"],
  "topics": [
    {
      "number": 1,
      "title": "Three Methods",
      "abbr": "METHODS",
      "subtopics": [
        {
          "number": "1.1",
          "abbr": "METHODS",
          "title": "Arithmetic Average",
          "content": [
            { "type": "paragraph", "text": "Averages every gauge equally." },
            { "type": "bullets", "items": ["Simple", "Fails on hilly terrain"] }
          ],
          "miniCheck": {
            "questions": [
              { "type": "mcq", "question": "Which method averages gauges equally?", "options": ["Arithmetic", "Thiessen"], "correctIndex": 0 },
              { "type": "fitb", "question": "Thiessen weights gauges by ________.", "acceptedAnswers": ["area", "polygon area"] }
            ]
          }
        }
      ],
      "activeRecall": [
        { "badge": "Definition", "question": "What is the arithmetic average method?", "answer": "Mean of all gauge readings." }
      ],
      "pulseCheck": {
        "number": 1,
        "questions": [
          { "type": "mcq", "question": "Q1?", "options": ["A", "B"], "correctIndex": 0 },
          { "type": "mcq", "question": "Q2?", "options": ["A", "B"], "correctIndex": 1 },
          { "type": "fitb", "question": "Q3 ________?", "acceptedAnswers": ["x"] }
        ]
      }
    }
  ],
  "eoq": { "questions": [ { "number": 1, "type": "mcq", "question": "Q?", "options": ["A", "B"], "correct": "A", "feedback": { "correct": "Well done.", "wrong": "Review topic 1." }, "topicRef": "1" } ] }
}
(Reminder: a real note needs all 10 EOQ questions, not the 1 shown here.)
`;

app.get("/api/format", (req, res) => {
  res.json({ prompt: FORMAT_PACK });
});

// Validate JSON note
app.post("/api/validate", (req, res) => {
  const result = validateUnifyNote(req.body);
  res.json(result);
});

// AI conversion endpoint
app.post("/api/convert", async (req, res) => {
  const headerKey = req.headers["x-api-key"];

  const { course, week, segmentationMode, rawNotesText, title, subtitle, learningOutcome, tags, saveToDraft } = req.body;

  if (!rawNotesText || !rawNotesText.trim()) {
    return res.status(400).json({ error: "Raw notes text cannot be empty." });
  }

  let modeInstruction = "";
  if (segmentationMode === "per-topic") {
    modeInstruction = "Segmentation Mode: Per-Topic. Treat the provided text as one single topic and strictly respect all existing section headers.";
  } else if (segmentationMode === "whole-week-headers") {
    modeInstruction = "Segmentation Mode: Whole Week, My Headers. Split topics and subtopics strictly along the admin's existing headings and section titles.";
  } else {
    modeInstruction = "Segmentation Mode: Whole Week, AI Decides. You have authority to identify logical topic and subtopic break points from unstructured text.";
  }

  const userPromptForPart = (chunkText: string) => `Course Code: ${course || "Unspecified"}
Week Number: ${week || 1}
${title ? `Title: ${title}` : ""}
${subtitle ? `Subtitle: ${subtitle}` : ""}
${learningOutcome ? `Learning Outcome: ${learningOutcome}` : ""}
${tags ? `Tags: ${tags.join(", ")}` : ""}
${modeInstruction}

RAW LECTURE NOTES TO STRUCTURE:
${chunkText}
`;

  const { generateStructuredNote, convertPart, splitInput, toConvertError, CONVERT_PART_CHARS, CONVERT_HARD_CHARS } = require("./src/lib/ai");
  try {
    // BUG-004: large inputs split automatically (sequential parts, merged
    // below). Small inputs take the exact same single-shot path as before.
    // Long jobs run ASYNC (see below): this only plans the split.
    const parts = splitInput(rawNotesText);
    if (!parts) {
      return res.status(413).json({
        error: "Notes too large to convert reliably",
        message: `This input is ~${rawNotesText.length.toLocaleString()} characters; the limit is ~${CONVERT_HARD_CHARS.toLocaleString()}.`,
        hint: "Split into 2–3 classes and generate each separately, or use per-topic mode for one class at a time.",
        code: "INPUT_TOO_LARGE",
      });
    }
    const job = createConvertJob(parts.length);
    // Studio S-R: the contributor may leave while it builds ("Save draft and
    // leave"). The finished build is then written into their server draft.
    const draftLink = saveToDraft === true && course && Number(week) >= 1
      ? { userId: (req as unknown as { userId?: string }).userId || "", course: String(course), week: Number(week) }
      : null;
    const linked = draftLink?.userId ? linkDraftToJob(draftLink, job.id) : Promise.resolve();
    // Kick off without awaiting: the client polls GET /api/convert/:jobId.
    // The request returns in ms no matter how many parts follow.
    void runConvertJob(job, {
      system: SYSTEM_PROMPT,
      userPromptForPart,
      parts,
      headerKey: typeof headerKey === "string" ? headerKey : undefined,
      meta: {
        course: course || "Unspecified",
        week: Number(week) || 1,
        title: title || "",
        subtitle: subtitle || "",
        learningOutcome: learningOutcome || "",
        tags: Array.isArray(tags) ? tags : [],
      },
    }).then(() => {
      if (draftLink?.userId) void linked.then(() => finishDraftBuild(draftLink, job));
    }).catch((err) => {
      console.error("Conversion job failed:", job.id, err);
      job.status = "error";
      const mapped = decodeJobError(err);
      job.error = { message: mapped.message, hint: mapped.hint, code: mapped.code };
      job.updatedAt = Date.now();
      if (draftLink?.userId) void linked.then(() => finishDraftBuild(draftLink, job));
    });
    res.status(202).json({ jobId: job.id, parts: parts.length, split: parts.length > 1 });
  } catch (err) {
    console.error("Conversion error:", err);
    const mapped = toConvertError(err);
    res.status(mapped.status).json({ error: mapped.message, message: mapped.message, hint: mapped.hint, code: mapped.code });
  }
});

// Async conversion jobs (BUG-004 speed concern): multi-part generations
// take minutes, far past safe request timeouts. The POST above returns
// instantly; this worker runs detached while the client polls status.
// Single-instance assumption (Render free/starter): jobs live in memory and
// are evicted an hour after finishing. Multi-instance would need a table.
type ConvertJob = {
  id: string;
  status: "working" | "done" | "error";
  partsTotal: number;
  partsDone: number;
  currentModel: string;
  result?: {
    note: unknown;
    validation: unknown;
    provider: string;
    model: string;
    split: boolean;
    parts: { index: number; topics: number; model: string; attempts: number }[];
    warnings: string[];
    /** Handoff rule 3: a part that still failed after retries is kept here (with its text) so the Studio can retry just that part; the rest of the week is never dropped. */
    failedParts: { index: number; total: number; at: number; quiz: boolean; reason: string; text: string }[];
    /** Owner decision (31 Dec): quiz answers a second AI pass thinks are wrong. Flags only; nothing is changed. */
    answerDoubts: import("./src/lib/answerCheck").AnswerDoubt[];
  };
  error?: { message: string; hint: string; code: string };
  updatedAt: number;
};
const convertJobs = new Map<string, ConvertJob>();

function createConvertJob(partsTotal: number): ConvertJob {
  // Evict finished jobs older than an hour; cap the map.
  const now = Date.now();
  for (const [id, j] of convertJobs) {
    if (j.updatedAt < now - 3600000) convertJobs.delete(id);
  }
  while (convertJobs.size > 50) {
    const oldest = [...convertJobs.entries()].sort((a, b) => a[1].updatedAt - b[1].updatedAt)[0];
    if (!oldest) break;
    convertJobs.delete(oldest[0]);
  }
  const { randomUUID } = require("node:crypto");
  const job: ConvertJob = {
    id: randomUUID(),
    status: "working",
    partsTotal,
    partsDone: 0,
    currentModel: "",
    updatedAt: now,
  };
  convertJobs.set(job.id, job);
  return job;
}

async function runConvertJob(
  job: ConvertJob,
  ctx: {
    system: string;
    userPromptForPart: (chunk: string) => string;
    parts: string[];
    headerKey?: string;
    meta: { course: string; week: number; title: string; subtitle: string; learningOutcome: string; tags: unknown[] };
  }
): Promise<void> {
  const { convertPart, toConvertError, halvePart, CONVERT_SPLIT_CAP } = require("./src/lib/ai");
  const { validateUnifyNote } = require("./src/schema");
  // A part whose answer is too long to read is split in two and redone
  // (bug handoff, 26 Dec: long notes came back shortened), so this can grow.
  let multi = ctx.parts.length > 1;
  const merged = {
    course: ctx.meta.course,
    week: ctx.meta.week,
    title: ctx.meta.title,
    subtitle: ctx.meta.subtitle,
    learningOutcome: ctx.meta.learningOutcome,
    metaChips: [],
    tags: ctx.meta.tags,
    topics: [] as unknown[],
    eoq: { questions: [] as unknown[] },
  };
  const partReports: { index: number; topics: number; model: string; attempts: number }[] = [];
  const warnings: string[] = [];
  const failedParts: NonNullable<ConvertJob["result"]>["failedParts"] = [];
  const stripFences = (t: string) => t.replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/\s*```$/i, "").trim();
  let provider = "";
  // Earlier parts' outlines ride into the final part so its 10-question
  // EOQ can reference the whole week, not just the last chunk.
  const outlines: string[] = [];
  for (let pi = 0; pi < ctx.parts.length; pi++) {
    const isLast = pi === ctx.parts.length - 1;
    const offset = merged.topics.length;
    const partSuffix = multi
      ? isLast
        ? `PART ${pi + 1} OF ${ctx.parts.length} (FINAL). Earlier parts covered: ${outlines.join(" | ") || "nothing yet"}. Output topics for THIS part only, continuing numbering after topic ${offset}. Then output the full Week assessment: EXACTLY 10 questions (at least 6 mcq, the rest fitb, number or maths) covering the WHOLE week, with topicRef pointing at the final merged numbering (1..${offset}+yours).`
        : `PART ${pi + 1} OF ${ctx.parts.length}. Output topics for THIS part only, numbered from 1. Set eoq.questions to an EMPTY array (the final part writes the one week quiz).`
      : "";
    let model = "";
    let noteJson: Record<string, unknown> | null = null;
    let reason = "";
    let unreadable = false;
    const splittable = ctx.parts[pi].length > 3000 && ctx.parts.length < CONVERT_SPLIT_CAP;
    // Two tries per part: convertPart already retries transient errors, and an
    // unreadable answer gets one fresh ask. A part that still fails is set
    // aside (multi-part only) instead of throwing the whole week away.
    for (let tryNo = 1; tryNo <= 2 && !noteJson; tryNo++) {
      try {
        const r = await convertPart({
          system: ctx.system,
          user: ctx.userPromptForPart(ctx.parts[pi]),
          apiKeyOverride: ctx.headerKey,
          partSuffix: tryNo === 1 ? partSuffix : `${partSuffix}\n\nReturn ONLY one valid JSON object. No markdown fences, no commentary.`.trim(),
        });
        model = r.model;
        provider = r.provider;
        try {
          noteJson = JSON.parse(stripFences(r.text));
          partReports.push({ index: pi + 1, topics: 0, model, attempts: r.attempts + tryNo - 1 });
        } catch {
          reason = "The AI's answer for this part couldn't be read.";
          unreadable = true;
          // Usually the answer ran past the AI's length limit: halve the part
          // instead of asking for the same too-long answer again.
          if (splittable) break;
        }
      } catch (e) {
        const mapped = toConvertError(e);
        // A bad key or a single-part week can't be saved by carrying on.
        if (!multi || mapped.code === "BAD_KEY") {
          throw Object.assign(new Error(`${mapped.message}${multi ? ` (part ${pi + 1} of ${ctx.parts.length})` : ""}|${mapped.hint}|${mapped.code}|${mapped.status}`), {
            status: mapped.status,
          });
        }
        reason = mapped.message;
        break;
      }
    }
    if (!noteJson && unreadable && splittable) {
      const halves: string[] | null = halvePart(ctx.parts[pi]);
      if (halves) {
        ctx.parts.splice(pi, 1, ...halves);
        multi = true;
        job.partsTotal = ctx.parts.length;
        job.updatedAt = Date.now();
        pi--;
        continue;
      }
    }
    if (!noteJson) {
      if (!multi) {
        throw Object.assign(
          new Error("The AI's answer came back unreadable after automatic retries.|Press Generate again. If it persists, split the input smaller or simplify formatting.|BAD_OUTPUT|502"),
          { status: 502 }
        );
      }
      failedParts.push({ index: pi + 1, total: ctx.parts.length, at: offset, quiz: isLast, reason: reason || "This part failed.", text: ctx.parts[pi] });
      warnings.push(`Part ${pi + 1} of ${ctx.parts.length} failed (${reason || "no answer"}). The rest is kept: retry just that part in Check.`);
      job.partsDone = pi + 1;
      job.updatedAt = Date.now();
      continue;
    }

    // Live test (31 Dec): parts far under the length limit still came back
    // with whole sections dropped. Ask once more, naming the dropped
    // headings, and keep whichever answer lost fewer of them.
    {
      const { missingHeadings } = require("./src/lib/coverage");
      const lost: string[] = missingHeadings(ctx.parts[pi], noteJson);
      if (lost.length) {
        try {
          const again = await convertPart({
            system: ctx.system,
            user: ctx.userPromptForPart(ctx.parts[pi]),
            apiKeyOverride: ctx.headerKey,
            partSuffix: `${partSuffix}\n\nYour last answer for this text left out these sections: ${lost.map((h) => `"${h}"`).join(", ")}. Every heading in the text must become its own topic or subtopic, with ALL of its content: definitions, lists, equations and worked examples. Do not summarise or merge sections. Return ONLY one valid JSON object.`.trim(),
          });
          const retried = JSON.parse(stripFences(again.text)) as Record<string, unknown>;
          const stillLost: string[] = missingHeadings(ctx.parts[pi], retried);
          if (Array.isArray(retried.topics) && retried.topics.length && stillLost.length < lost.length) {
            noteJson = retried;
            model = again.model;
            partReports[partReports.length - 1].attempts += again.attempts;
          }
          const left: string[] = stillLost.length < lost.length ? stillLost : lost;
          if (left.length) warnings.push(`Part ${pi + 1} of ${ctx.parts.length}: the AI still left out ${left.map((h) => `"${h}"`).join(", ")}. Add ${left.length === 1 ? "it" : "them"} back in review before you publish.`);
        } catch {
          warnings.push(`Part ${pi + 1} of ${ctx.parts.length}: the AI left out ${lost.map((h) => `"${h}"`).join(", ")}. Add ${lost.length === 1 ? "it" : "them"} back in review before you publish.`);
        }
      }
    }

    const partTopics = Array.isArray(noteJson.topics) ? (noteJson.topics as unknown[]) : [];
    // Renumber sequentially across parts; clamp out-of-range EOQ refs + warn.
    partTopics.forEach((t, i) => {
      (t as { number?: unknown }).number = offset + i + 1;
    });
    merged.topics.push(...partTopics);
    partReports[partReports.length - 1].topics = partTopics.length;
    outlines.push(
      partTopics
        .map((t) => {
          const tt = t as { number?: unknown; title?: unknown };
          return `T${tt.number}: ${String(tt.title || "").slice(0, 80)}`;
        })
        .join("; ")
    );
    const partEoq = (noteJson.eoq as { questions?: unknown[] } | undefined)?.questions;
    if (isLast && Array.isArray(partEoq)) {
      // Dangling topicRefs are clamped silently now: the beware checklist
      // in review already forces eyes on quiz completeness, and a wall of
      // "Q3 pointed at..." notices was pure noise authors asked to remove.
      merged.eoq.questions = (partEoq as { topicRef?: unknown }[]).map((q) => {
        const ref = Number((q as { topicRef?: unknown }).topicRef);
        if (!Number.isInteger(ref) || ref < 1 || ref > merged.topics.length) {
          const clamped = Math.min(Math.max(Number.isInteger(ref) ? (ref as number) : 1, 1), Math.max(merged.topics.length, 1));
          return { ...(q as object), topicRef: String(clamped) };
        }
        return q;
      });
      // BUG-010: the week quiz must be exactly 10 questions (8 MCQ + 2
      // FITB). Models often return 5–8. One automatic repair pass asks for
      // a fresh full bank instead of shipping a short quiz to review.
      const bank = merged.eoq.questions as { type?: unknown }[];
      const mcq = bank.filter((q) => q.type === "mcq").length;
      const fitb = bank.filter((q) => q.type !== "mcq").length;
      const kindsOk = bank.every((q) => ["mcq", "fitb", "number", "maths", "short"].includes(String(q.type)));
      // Handoff: 10 questions, at least 6 multiple choice, the rest short
      // answer, number or maths. Only a bank outside that gets repaired.
      if (bank.length !== 10 || mcq < 6 || !kindsOk) {
        warnings.push(`Quiz came back with ${bank.length} questions (${mcq} MCQ + ${fitb} FITB) — requesting a full 10-question bank automatically.`);
        try {
          const repair = await convertPart({
            system: ctx.system,
            user: `The week covered these topics:\n${outlines.join("\n")}\n\nThe quiz you just wrote had ${bank.length} questions. FORGET it. Output ONLY a JSON array (no fences, no commentary) of EXACTLY 10 end-of-week quiz questions for the topics above: 8 with "type": "mcq" (options ["A","B","C","D"], "correct" letter, feedback {correct, wrong}) followed by 2 with "type": "fitb" (question with ________ blank, acceptedAnswers, feedback {correct, wrong}). Every item needs "number" (1..10), "question", "feedback" and "topicRef" (the topic number string it tests, 1..${merged.topics.length}).`,
            apiKeyOverride: ctx.headerKey,
          });
          const cleaned = stripFences(repair.text);
          const fresh = JSON.parse(cleaned);
          const arr = Array.isArray(fresh) ? fresh : (fresh as { questions?: unknown }).questions;
          if (Array.isArray(arr) && arr.length === 10) {
            const fmcq = (arr as { type?: unknown }[]).filter((q) => q.type === "mcq").length;
            const ffitb = (arr as { type?: unknown }[]).filter((q) => q.type === "fitb").length;
            if (fmcq === 8 && ffitb === 2) {
              merged.eoq.questions = (arr as { topicRef?: unknown }[]).map((q, qi) => {
                const ref = Number((q as { topicRef?: unknown }).topicRef);
                const clamped = Math.min(Math.max(Number.isInteger(ref) ? (ref as number) : 1, 1), Math.max(merged.topics.length, 1));
                return { ...(q as object), number: qi + 1, topicRef: String(clamped) };
              });
              warnings.push("Quiz repaired automatically to 10 questions (8 MCQ + 2 FITB). Skim it in review.");
            } else {
              warnings.push(`Quiz repair returned the wrong mix (${fmcq} MCQ + ${ffitb} FITB) — kept the original bank. Regenerate or top up in Edit content.`);
            }
          } else {
            warnings.push("Quiz repair did not return 10 questions — kept the original bank. Regenerate or top up in Edit content.");
          }
        } catch {
          warnings.push("Quiz repair call failed — kept the original bank. Regenerate or top up in Edit content.");
        }
      }
    }
    if (isLast) {
      if (typeof noteJson.title === "string" && noteJson.title && !merged.title) merged.title = noteJson.title;
      if (typeof noteJson.subtitle === "string" && noteJson.subtitle && !merged.subtitle) merged.subtitle = noteJson.subtitle;
      if (typeof noteJson.learningOutcome === "string" && noteJson.learningOutcome && !merged.learningOutcome)
        merged.learningOutcome = noteJson.learningOutcome;
    }
    job.partsDone = pi + 1;
    job.currentModel = model;
    job.updatedAt = Date.now();
  }

  if (failedParts.length === ctx.parts.length) {
    const r = failedParts[failedParts.length - 1].reason;
    throw Object.assign(new Error(`Every part failed: ${r}|Press Generate again in a minute, or split the input smaller.|MODEL_FAILED|502`), { status: 502 });
  }

  // Owner decision (31 Dec): one more AI call flags quiz answers that look
  // wrong. Flags only, and a failure never fails the build.
  let answerDoubts: NonNullable<ConvertJob["result"]>["answerDoubts"] = [];
  if (merged.topics.length) {
    job.currentModel = "checking answers";
    job.updatedAt = Date.now();
    try {
      const { checkAnswers } = require("./src/lib/answerCheck");
      answerDoubts = await checkAnswers(merged, ctx.headerKey);
    } catch (e) {
      console.warn("Answer check failed (build continues):", e instanceof Error ? e.message : e);
      warnings.push("The answer double-check couldn't run this time. Check the quiz answers yourself.");
    }
  }

  // Validate quality rules
  const validation = validateUnifyNote(merged);
  if (!validation.valid) {
    console.warn("AI output failed validation warnings:", validation.errors);
  }

  job.result = {
    note: merged,
    validation,
    provider,
    model: partReports.length ? partReports[partReports.length - 1].model : "",
    split: multi,
    parts: partReports,
    warnings,
    failedParts,
    answerDoubts,
  };
  job.status = "done";
  job.updatedAt = Date.now();
}

// Studio drafts (migration 0068) for builds that outlive the page.
type DraftLink = { userId: string; course: string; week: number };
const draftCourse = (c: string) => c.trim().toUpperCase().replace(/\s+/g, " ");
const draftVariants = (c: string) => [...new Set([draftCourse(c), draftCourse(c).replace(/\s/g, "")])];
async function linkDraftToJob(link: DraftLink, jobId: string): Promise<void> {
  try {
    const { supabaseAdmin } = require("./src/lib/supabase");
    const sb = supabaseAdmin();
    const now = new Date().toISOString();
    const { data } = await sb.from("studio_drafts").select("id").eq("author_id", link.userId).in("course", draftVariants(link.course)).eq("week", link.week).limit(1);
    const hit = (data ?? [])[0];
    if (hit) await sb.from("studio_drafts").update({ status: "building", job_id: jobId, build: null, updated_at: now }).eq("id", hit.id);
    else await sb.from("studio_drafts").insert({ author_id: link.userId, course: draftCourse(link.course), week: link.week, status: "building", job_id: jobId, updated_at: now });
  } catch (e) {
    console.warn("Draft link failed (build continues):", e instanceof Error ? e.message : e);
  }
}
// Count diagrams that still need a picture (same rule as the Studio's hasFigure).
function missingDiagrams(note: unknown): { total: number; missing: number; sections: number } {
  const topics = ((note as { topics?: unknown[] } | null)?.topics ?? []) as { subtopics?: { content?: Record<string, unknown>[] }[] }[];
  let total = 0;
  let missing = 0;
  for (const t of topics) for (const s of t.subtopics ?? []) for (const b of s.content ?? []) {
    if (b.type !== "diagram") continue;
    total++;
    const has = b.mode === "shapes"
      ? (((b.sketch as { shapes?: unknown[] } | undefined)?.shapes?.length) || 0) > 0
      : b.mode === "code" ? !!String(b.mermaid || "").trim() : !!b.imageRef;
    if (!has) missing++;
  }
  return { total, missing, sections: topics.length };
}
async function finishDraftBuild(link: DraftLink, job: ConvertJob): Promise<void> {
  try {
    const { supabaseAdmin } = require("./src/lib/supabase");
    const sb = supabaseAdmin();
    const { data } = await sb.from("studio_drafts").select("id,job_id").eq("author_id", link.userId).in("course", draftVariants(link.course)).eq("week", link.week).limit(1);
    const hit = (data ?? [])[0] as { id: string; job_id: string | null } | undefined;
    // A newer build replaced this one: leave the draft to it.
    if (!hit || hit.job_id !== job.id) return;
    const now = new Date().toISOString();
    if (job.status === "done" && job.result) {
      const d = missingDiagrams(job.result.note);
      const title = String((job.result.note as { title?: unknown }).title || "");
      await sb.from("studio_drafts").update({
        status: d.missing > 0 ? "needs_diagrams" : "reviewing",
        build: { status: "done", result: job.result },
        title,
        sections: d.sections,
        diagrams_total: d.total,
        diagrams_missing: d.missing,
        updated_at: now,
      }).eq("id", hit.id);
    } else {
      await sb.from("studio_drafts").update({ status: "failed", build: { status: "error", error: job.error || null }, updated_at: now }).eq("id", hit.id);
    }
  } catch (e) {
    console.warn("Draft save after build failed:", e instanceof Error ? e.message : e);
  }
}

// Job errors thrown above encode mapped fields after a "|" separator.
function decodeJobError(e: unknown): { message: string; hint: string; code: string; status: number } {
  const { toConvertError } = require("./src/lib/ai");
  if (e instanceof Error && e.message.includes("|")) {
    const [message, hint, code, status] = e.message.split("|");
    const s = Number(status);
    if (message && hint && code && Number.isInteger(s)) return { message, hint, code, status: s };
  }
  const mapped = toConvertError(e);
  return { message: mapped.message, hint: mapped.hint, code: mapped.code, status: mapped.status };
}

app.get("/api/convert/:jobId", async (req, res) => {
  const job = convertJobs.get(String(req.params.jobId || ""));
  if (!job) {
    return res.status(404).json({ error: "Unknown or expired job. Press Generate again." });
  }
  if (job.status === "working") {
    return res.json({
      status: "working",
      partsTotal: job.partsTotal,
      partsDone: job.partsDone,
      currentModel: job.currentModel,
    });
  }
  if (job.status === "error") {
    const err = job.error || { message: "Conversion failed.", hint: "Press Generate again.", code: "CONVERT_FAILED" };
    return res.status(400).json({ error: err.message, message: err.message, hint: err.hint, code: err.code });
  }
  return res.json({ status: "done", ...(job.result || {}) });
});

// Unknown routes -> JSON (not HTML) so API clients get a clean 404.
app.use((req, res) => res.status(404).json({ error: "Not found" }));

// Anything that throws past a route's own try/catch: tell the admins, answer cleanly.
app.use((err, req, res, next) => {
  alerts.raise("route:" + req.method + " " + String(req.path).slice(0, 60), "Unhandled route error", ((err && err.message) || "unknown") + " on " + req.method + " " + req.path, err && err.stack);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: "Something went wrong on our side. Please try again." });
});

// Sentry express error hook (only active when SENTRY_DSN is set).
try {
  const Sentry = require("@sentry/node");
  if (process.env.SENTRY_DSN && Sentry.setupExpressErrorHandler) {
    Sentry.setupExpressErrorHandler(app);
  }
} catch {
  // ignore
}

app.listen(PORT, () => {
  // Self-sampling (memory, event loop, database round trip) and the admin alert watchdog.
  startSampling();
  alerts.startWatchdog();
  require("./src/lib/reminders").startReminders();
  logger.info("unify-api listening", {
    port: PORT,
    env: {
      supabaseUrl: Boolean(process.env.SUPABASE_URL),
      publishableKey: Boolean(process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY),
      secretKey: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY),
      databaseUrl: Boolean(process.env.DATABASE_URL),
      directUrl: Boolean(process.env.DIRECT_URL),
      cors: process.env.CORS_ORIGIN || "open (dev only)",
      aiProvider: process.env.AI_PROVIDER || "gemini",
      anthropicKey: Boolean(process.env.ANTHROPIC_API_KEY),
      geminiKey: Boolean(process.env.GEMINI_API_KEY),
    },
  });
  console.log(`Unify API running at http://localhost:${PORT}`);
});

// Reference seed + default admin (both idempotent). Retried because the
// first attempt can hit transient faults (e.g. DB clock skew at deploy).
// Never blocks boot; failures land in the logs.
function bootJob(label, fn, delays) {
  const attempt = (left) => {
    Promise.resolve()
      .then(() => fn())
      .then(() => logger.info(label + " done"))
      .catch((e) => {
        if (!left.length) {
          alerts.raise("boot:" + label, "Startup job failed: " + label, (e && e.message) || "gave up after several tries", e && e.stack);
          return logger.warn(label + " skipped", { message: e && e.message });
        }
        setTimeout(() => attempt(left.slice(1)), left[0]);
      });
  };
  try {
    attempt(delays || [5000, 15000]);
  } catch (e) {
    logger.warn(label + " skipped", { message: e && e.message });
  }
}

try {
  const seed = require("./src/lib/seed");
  // Seed carries ~90 files / hundreds of rows on first boot: give slow
  // free-tier boots a long retry tail before giving up for this boot.
  bootJob("seed check", () => seed.ensureSeeded(), [5000, 15000, 60000, 300000]);
  bootJob("default admin check", () => seed.ensureDefaultAdmin());
  // QA accounts, one per role: only when SEED_TEST_USERS=1 is set on the service.
  bootJob("test users", () => seed.ensureTestUsers());
} catch (e) {
  logger.warn("seed skipped", { message: e && e.message });
}

// Model registry sync (idempotent). Never blocks boot.
try {
  require("./src/lib/ai").startModelSync();
} catch (e) {
  logger.warn("model sync skipped", { message: e && e.message });
}
