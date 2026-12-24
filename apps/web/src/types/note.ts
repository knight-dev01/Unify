import type { Sketch } from '../components/Sketch';

// Lean Unify Note JSON — from notes-engine/samples/hand_authored_note.json + server.js SCHEMA_SPEC
export type ContentBlock =
  | { type: 'paragraph'; text: string }
  /** ordered: a numbered list (1. 2. 3.) instead of bullets. */
  | { type: 'bullets'; items: string[]; ordered?: boolean }
  | { type: 'formula'; label: string; equation: string; note?: string; /** Studio 6.3: the contributor checked it against the lecturer's notes. */ confirmed?: boolean }
  | { type: 'symbol'; symbol: string; name: string; desc: string }
  /** kind: 'definition' is the blue DEFINITION box; 'note' is a Take note callout with its own label (handoff 6.2). No kind = Key Insight. */
  | { type: 'insight'; text: string; kind?: 'definition' | 'note'; label?: string }
  /** A plain table (handoff Add sheet). Cells may hold \( LaTeX \). */
  | { type: 'table'; caption: string; headers: string[]; rows: string[][] }
  /** sketch: optional drag-and-drop shapes picture under the analogy. */
  | { type: 'analogy'; text: string; sketch?: Sketch }
  | { type: 'workedExample'; eyebrow: string; title: string; given: string[]; steps: { label: string; title: string; body: string; math: string }[]; result: string }
  /** mode picks what students see: an uploaded image (default), shapes drawn in the Studio, or Mermaid code. */
  | { type: 'diagram'; caption: string; description: string; imageRef: string | null; mode?: 'image' | 'shapes' | 'code'; sketch?: Sketch; mermaid?: string };

export type MiniCheckQuestion =
  /** mistakes[i]: the mistake wrong option i tests (handoff 6.4); why: shown after answering. */
  | { type: 'mcq'; question: string; options: string[]; correctIndex: number; mistakes?: string[]; why?: string }
  | { type: 'fitb'; question: string; acceptedAnswers: string[] }
  | { type: 'reveal'; question: string; answer: string };

export type Subtopic = {
  number: string;
  abbr: string;
  title: string;
  content: ContentBlock[];
  miniCheck: { questions: MiniCheckQuestion[] };
};

export type Topic = {
  number: number;
  lecture?: number;
  title: string;
  abbr: string;
  audioRef?: string | null;
  subtopics: Subtopic[];
  activeRecall?: { badge: string; question: string; answer: string }[];
  pulseCheck?: { number: number; questions: MiniCheckQuestion[] };
};

export type EOQ = {
  /** Minutes for the whole assessment (S28: the clock starts at Start). Absent = the default (lib/assessment). */
  timerMinutes?: number;
  /** Correct answers needed to pass. Absent = 60% of the questions. */
  passMark?: number;
  questions: {
    number: number;
    /** mcq, fitb (a word), number (S30: numeric answer within a tolerance), maths (S31: an expression, checked by value),
     *  short (S29b: a few sentences, marked by the student against the model answer). */
    type: 'mcq' | 'fitb' | 'number' | 'maths' | 'short';
    question: string;
    options?: string[];
    correct?: string;
    acceptedAnswers?: string[];
    /** number: the answer, an allowed +/- tolerance (absolute; default 1% of the answer) and a unit shown after the box. */
    answer?: number;
    tolerance?: number;
    unit?: string;
    /** short: the full answer the student marks themselves against. */
    modelAnswer?: string;
    feedback?: { correct: string; wrong: string };
    topicRef?: string;
  }[];
};

export type UnifyNote = {
  course: string;
  week: number;
  title: string;
  subtitle: string;
  learningOutcome: string;
  metaChips: string[];
  tags: string[];
  topics: Topic[];
  eoq: EOQ;
};

