import type { MiniCheckQuestion, UnifyNote } from '../../../types/note';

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
    (n, s) => n + s.content.filter((b) => b.type === 'diagram' && !b.imageRef && !b.sketch && !(b.mermaid && b.mermaid.trim())).length,
    0,
  );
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

export function passLabel(note: UnifyNote): string {
  if (note.eoq.passMark) return `${note.eoq.passMark} to pass`;
  return '60% to pass';
}
