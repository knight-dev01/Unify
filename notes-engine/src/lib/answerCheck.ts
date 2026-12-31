// Owner decision (31 Dec): after a week is built, one extra AI call reads the
// note and every quiz answer, and flags answers that look wrong or that the
// note doesn't support. It only flags: nothing is changed automatically, and
// the contributor decides in review. If the call fails, the build still
// finishes with no flags (the contributor's "Quiz answers are right" tick
// stays the check).
import { convertPart } from "./ai";

export type AnswerDoubt = {
  /** check = a section check, pulse = a topic's pulse check, eoq = the week assessment. */
  where: "check" | "pulse" | "eoq";
  /** Topic index (0-based) for check and pulse. */
  ti?: number;
  /** Subtopic index (0-based) for check. */
  si?: number;
  /** Question index (0-based) in its list. */
  qi: number;
  question: string;
  reason: string;
};

type Block = Record<string, unknown>;
type QItem = { id: string; doubt: Omit<AnswerDoubt, "reason">; line: string };

const NOTE_CAP = 60000;
const plain = (v: unknown) => String(v ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function blockText(b: Block): string {
  switch (b.type) {
    case "paragraph":
    case "insight":
    case "analogy":
      return plain(b.text);
    case "bullets":
      return arr(b.items).map((i) => `- ${plain(i)}`).join("\n");
    case "formula":
      return `${plain(b.label)}: ${plain(b.equation)}${b.note ? ` (${plain(b.note)})` : ""}`;
    case "symbol":
      return `${plain(b.symbol)} = ${plain(b.name)}: ${plain(b.desc)}`;
    case "table":
      return [arr(b.headers).map(plain).join(" | "), ...arr(b.rows).map((r) => arr(r).map(plain).join(" | "))].join("\n");
    case "workedExample":
      return [
        `Worked example: ${plain(b.title)}`,
        ...arr(b.given).map((g) => `Given: ${plain(g)}`),
        ...arr(b.steps).map((s) => {
          const st = s as Block;
          return `${plain(st.title)} ${plain(st.body)} ${plain(st.math)}`.trim();
        }),
        `Result: ${plain(b.result)}`,
      ].join("\n");
    case "diagram":
      return `Diagram: ${plain(b.caption)}`;
    default:
      return "";
  }
}

/** The note as plain text, for the checker to read. */
export function noteAsText(note: unknown): string {
  const topics = arr((note as Block | null)?.topics) as Block[];
  const out: string[] = [];
  for (const t of topics) {
    out.push(`TOPIC ${plain(t.number)}: ${plain(t.title)}`);
    for (const s of arr(t.subtopics) as Block[]) {
      out.push(`${plain(s.number)} ${plain(s.title)}`);
      for (const b of arr(s.content) as Block[]) {
        const txt = blockText(b);
        if (txt) out.push(txt);
      }
    }
  }
  return out.join("\n").slice(0, NOTE_CAP);
}

function miniLine(q: Block): { question: string; answer: string; options: string } | null {
  const question = plain(q.question);
  if (!question) return null;
  if (q.type === "mcq") {
    const options = arr(q.options).map(plain);
    const i = Number(q.correctIndex);
    return { question, answer: options[i] ?? "", options: options.join(" / ") };
  }
  if (q.type === "fitb") return { question, answer: arr(q.acceptedAnswers).map(plain).join(" or "), options: "" };
  if (q.type === "reveal") return { question, answer: plain(q.answer), options: "" };
  return null;
}

function eoqLine(q: Block): { question: string; answer: string; options: string } | null {
  const question = plain(q.question);
  if (!question) return null;
  const options = arr(q.options).map(plain);
  switch (q.type) {
    case "mcq": {
      const c = plain(q.correct);
      const i = "ABCDEFGH".indexOf(c.toUpperCase());
      return { question, answer: c.length === 1 && i >= 0 && options[i] ? options[i] : c, options: options.join(" / ") };
    }
    case "number":
      return { question, answer: `${plain(q.answer)}${q.unit ? ` ${plain(q.unit)}` : ""}`, options: "" };
    case "short":
      return { question, answer: plain(q.modelAnswer), options: "" };
    default:
      return { question, answer: arr(q.acceptedAnswers).map(plain).join(" or ") || plain(q.correct), options: "" };
  }
}

/** Every quiz question in the note with the answer it marks as right. */
export function listAnswers(note: unknown): QItem[] {
  const n = (note as Block | null) || {};
  const items: QItem[] = [];
  const add = (id: string, doubt: QItem["doubt"], l: { question: string; answer: string; options: string } | null) => {
    if (!l || !l.answer) return;
    items.push({ id, doubt: { ...doubt, question: l.question }, line: `[${id}] ${l.question}${l.options ? `\n  Options: ${l.options}` : ""}\n  Marked answer: ${l.answer}` });
  };
  (arr(n.topics) as Block[]).forEach((t, ti) => {
    (arr(t.subtopics) as Block[]).forEach((s, si) => {
      (arr((s.miniCheck as Block | undefined)?.questions) as Block[]).forEach((q, qi) => add(`c${ti + 1}.${si + 1}.${qi + 1}`, { where: "check", ti, si, qi, question: "" }, miniLine(q)));
    });
    (arr((t.pulseCheck as Block | undefined)?.questions) as Block[]).forEach((q, qi) => add(`p${ti + 1}.${qi + 1}`, { where: "pulse", ti, qi, question: "" }, miniLine(q)));
  });
  (arr((n.eoq as Block | undefined)?.questions) as Block[]).forEach((q, qi) => add(`e${qi + 1}`, { where: "eoq", qi, question: "" }, eoqLine(q)));
  return items;
}

/** Read the checker's answer: only ids we asked about, one doubt each. */
export function parseDoubts(text: string, items: QItem[]): AnswerDoubt[] {
  const clean = text.replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/\s*```$/i, "").trim();
  let raw: unknown;
  try {
    raw = JSON.parse(clean);
  } catch {
    return [];
  }
  const list = Array.isArray(raw) ? raw : arr((raw as Block | null)?.doubts);
  const byId = new Map(items.map((i) => [i.id, i]));
  const seen = new Set<string>();
  const out: AnswerDoubt[] = [];
  for (const d of list) {
    const id = plain((d as Block)?.id);
    const reason = plain((d as Block)?.reason).slice(0, 300);
    const item = byId.get(id);
    if (!item || !reason || seen.has(id)) continue;
    seen.add(id);
    out.push({ ...item.doubt, reason });
  }
  return out;
}

export async function checkAnswers(note: unknown, apiKeyOverride?: string): Promise<AnswerDoubt[]> {
  const items = listAnswers(note);
  if (!items.length) return [];
  const system =
    "You are a careful university examiner. You check quiz answers against the lecture notes they were written from. You never rewrite questions. You answer with JSON only.";
  const user = [
    "LECTURE NOTES:",
    noteAsText(note),
    "",
    "QUIZ QUESTIONS, each with the answer marked as right:",
    items.map((i) => i.line).join("\n"),
    "",
    "Flag a question only when its marked answer is wrong, or when the notes above do not support it (for example a number that doesn't match the worked example, or a fact the notes contradict).",
    "Do not flag a question because it is easy, worded oddly, or because another answer could also be argued.",
    'Return ONLY this JSON: {"doubts":[{"id":"<the id in square brackets>","reason":"<one short sentence: what looks wrong and what the notes say>"}]}',
    'If every marked answer is right, return {"doubts":[]}.',
  ].join("\n");
  const r = await convertPart({ system, user, apiKeyOverride });
  return parseDoubts(r.text, items);
}
