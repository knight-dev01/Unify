import type { MiniCheckQuestion, UnifyNote } from '../../../types/note';
import { hasFigure } from '../../../lib/noteGaps';
import type { AnswerDoubt } from '../../../lib/api';

// Paged review (design 5): the week note split into reviewable pages.
// Section N = Topic N. A section's check = that topic's miniCheck
// questions flattened across its subtopics. A section is Ready when every
// check is Kept (or explicitly marked reviewed when it has no checks).

export type CheckItem = {
  key: string;
  ti: number;
  si: number;
  qi: number;
  subtopic: string;
  q: MiniCheckQuestion;
};

/** Keep-flags keyed by content, not position: editing an approved question
 *  (or inserting one above it) must not silently transfer the approval. */
export function checkKey(tNumber: number, sNumber: string, qText: string): string {
  return `t${tNumber}|s${sNumber}|${qText.trim().slice(0, 80)}`;
}

export function eoqKey(qNumber: number, qText: string): string {
  return `eoq:${qNumber}:${qText.trim().slice(0, 80)}`;
}

export type SectionInfo = {
  ti: number;
  number: number;
  title: string;
  subCount: number;
  checks: CheckItem[];
  /** Diagram blocks still without a picture (handoff: required before publish). */
  missingDiagrams: number;
};

function missingDiagramsIn(t: UnifyNote['topics'][number]): number {
  return t.subtopics.reduce(
    // Same rule as the publish screen (lib/noteGaps hasFigure).
    (n, s) => n + s.content.filter((b) => b.type === 'diagram' && !hasFigure(b)).length,
    0,
  );
}

/** Owner decision (31 Dec): after a build, a second AI pass flags quiz
 *  answers that look wrong (notes-engine/src/lib/answerCheck.ts). Flags only:
 *  the contributor decides. */
export type { AnswerDoubt };

const plainQ = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();

/** The flag on this question, matched by its text, so a rewritten or
 *  regenerated question loses it. ti is null for the week assessment. */
export function doubtFor(doubts: AnswerDoubt[] | undefined, where: AnswerDoubt['where'], ti: number | null, question: string): string | null {
  if (!doubts?.length || !question.trim()) return null;
  const q = plainQ(question);
  const d = doubts.find((x) => x.where === where && (ti === null || x.ti === ti) && plainQ(x.question) === q);
  return d ? d.reason : null;
}

/** si = -1: the question is in the topic's Section check (topic.pulseCheck). */
export const SECTION_CHECK = -1;

export function deriveReviewSections(note: UnifyNote): SectionInfo[] {
  return note.topics.map((t, ti) => {
    const checks: CheckItem[] = [];
    // Handoff 24 Dec: the Section check (5 questions) is what the contributor
    // keeps. Weeks built before it have no Section check: their per-part
    // checks stay the list, so nothing already written is lost.
    const sectionQs = t.pulseCheck?.questions || [];
    if (sectionQs.length) {
      sectionQs.forEach((q, qi) => {
        checks.push({ key: checkKey(t.number, 'S', q.question), ti, si: SECTION_CHECK, qi, subtopic: 'Section check', q });
      });
      return { ti, number: t.number, title: t.title || '(untitled)', subCount: t.subtopics.length, checks, missingDiagrams: missingDiagramsIn(t) };
    }
    t.subtopics.forEach((s, si) => {
      (s.miniCheck?.questions || []).forEach((q, qi) => {
        checks.push({ key: checkKey(t.number, s.number, q.question), ti, si, qi, subtopic: s.title || `Part ${s.number}`, q });
      });
    });
    return { ti, number: t.number, title: t.title || '(untitled)', subCount: t.subtopics.length, checks, missingDiagrams: missingDiagramsIn(t) };
  });
}

export function isSectionReady(s: SectionInfo, kept: Record<string, boolean>, reviewedTopicNumbers: number[]): boolean {
  // Owner decision (24 Dec): diagrams are required before publish.
  if (s.missingDiagrams > 0) return false;
  if (reviewedTopicNumbers.includes(s.number)) return true;
  if (!s.checks.length) return false;
  return s.checks.every((c) => kept[c.key]);
}

export function isAssessmentReady(note: UnifyNote, kept: Record<string, boolean>): boolean {
  if (!note.eoq.questions.length) return false;
  return note.eoq.questions.every((q) => kept[eoqKey(q.number, q.question)]);
}

const andList = (xs: (string | number)[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : String(xs[0] ?? ''));

/** The first thing stopping the week from publishing, in reading order, and
 *  where it is (bug handoff, 26 Dec: say why in one line, tap to open it). */
export type PublishBlocker = {
  text: string;
  /** Section index, or the assessment. */
  page: number | 'assessment';
  /** The first diagram without a picture, when that is the blocker. */
  diagram?: { ti: number; si: number; bi: number };
};

export function firstPublishBlocker(
  note: UnifyNote,
  sections: SectionInfo[],
  kept: Record<string, boolean>,
  reviewedTopicNumbers: number[],
): PublishBlocker | null {
  for (let i = 0; i < sections.length; i++) {
    const s = sections[i];
    if (s.missingDiagrams > 0) {
      const t = note.topics[s.ti];
      let diagram: PublishBlocker['diagram'];
      t?.subtopics.some((sub, si) => sub.content.some((b, bi) => {
        if (b.type === 'diagram' && !hasFigure(b)) { diagram = { ti: s.ti, si, bi }; return true; }
        return false;
      }));
      return {
        text: `Add ${s.missingDiagrams === 1 ? 'the picture for the diagram' : `pictures for ${s.missingDiagrams} diagrams`} in Section ${i + 1} to publish`,
        page: i,
        diagram,
      };
    }
    if (isSectionReady(s, kept, reviewedTopicNumbers)) continue;
    const unkept = s.checks.map((c, qi) => (kept[c.key] ? 0 : qi + 1)).filter(Boolean);
    return {
      text: unkept.length
        ? `Keep or edit question${unkept.length === 1 ? '' : 's'} ${andList(unkept)} in Section ${i + 1} to publish`
        : `Add a question to Section ${i + 1}, or mark it reviewed, to publish`,
      page: i,
    };
  }
  if (!note.eoq.questions.length) return { text: 'Add assessment questions to publish', page: 'assessment' };
  const unkept = note.eoq.questions.filter((q) => !kept[eoqKey(q.number, q.question)]).map((q) => q.number);
  if (unkept.length) return { text: `Keep or edit question${unkept.length === 1 ? '' : 's'} ${andList(unkept)} to publish`, page: 'assessment' };
  return null;
}

export function passLabel(note: UnifyNote): string {
  if (note.eoq.passMark) return `${note.eoq.passMark} to pass`;
  return '60% to pass';
}
