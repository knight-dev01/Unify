import type { UnifyNote, ContentBlock, MiniCheckQuestion } from '../types/note';
import { parses } from './mathAnswer';
import { isOwnDiagram } from './storage';

// What is still missing before a week can go to Review. Review stays greyed out until this
// list is empty, so nothing half-written reaches the checker or the students. Optional fields
// (tags, quiz feedback lines, diagram images) are not counted here; the Review step still
// lists those as warnings.

const filled = (v: unknown): boolean => typeof v === 'string' && v.trim().length > 0;

function blockHasContent(b: ContentBlock): boolean {
  switch (b.type) {
    case 'paragraph':
    case 'insight':
    case 'analogy':
      return filled(b.text);
    case 'bullets':
      return b.items.some(filled);
    case 'formula':
      return filled(b.equation);
    case 'symbol':
      return filled(b.symbol) && filled(b.name);
    case 'workedExample':
      return filled(b.title) && b.steps.length > 0 && filled(b.result);
    case 'diagram':
      return filled(b.caption) || filled(b.description) || hasFigure(b);
    case 'table':
      return b.rows.some((r) => r.some(filled));
  }
}

function questionGap(q: MiniCheckQuestion): string | null {
  if (!filled(q.question)) return 'the question text';
  if (q.type === 'mcq') {
    if (q.options.length < 2 || !q.options.every(filled)) return 'every option';
    if (!Number.isInteger(q.correctIndex) || q.correctIndex < 0 || q.correctIndex >= q.options.length) return 'the right answer';
  } else if (q.type === 'fitb') {
    if (!q.acceptedAnswers.some(filled)) return 'an accepted answer';
  } else if (!filled(q.answer)) return 'the answer';
  return null;
}

// One section of the live checklist under the editor (Week details, each
// topic, the quiz), always in the same order so nothing jumps when fixed.
export type CheckGroup = { key: string; label: string; missing: string[] };

export function noteChecklist(note: UnifyNote | null | undefined, course: string, week: string | number): CheckGroup[] {
  if (!note) return [{ key: 'note', label: 'The note', missing: ['a note to review'] }];
  const groups: CheckGroup[] = [{ key: 'week', label: 'Week details', missing: [] }];
  let gaps = groups[0].missing;
  const w = Number(week);
  if (!course.trim()) gaps.push('the course');
  if (!Number.isInteger(w) || w < 1) gaps.push('a valid week number');
  if (!filled(note.title)) gaps.push('the week title');
  if (!filled(note.subtitle)) gaps.push('the subtitle');
  if (!filled(note.learningOutcome)) gaps.push('the learning outcome');
  if (!note.topics.length) gaps.push('at least one topic');

  // Topics are numbered within each Part, so say the Part when there are several.
  const multiPart = new Set(note.topics.map((t) => t.lecture || 1)).size > 1;
  note.topics.forEach((t, ti) => {
    const T = `${multiPart ? `Part ${t.lecture || 1} ` : ''}Topic ${t.number ?? ti + 1}`;
    const g: CheckGroup = { key: `topic-${ti}`, label: `${T}${filled(t.title) ? ` · ${t.title.trim()}` : ''}`, missing: [] };
    groups.push(g);
    gaps = g.missing;
    if (!filled(t.title)) gaps.push(`${T}: the title`);
    if (!t.subtopics.length) gaps.push(`${T}: at least one part`);
    t.subtopics.forEach((s) => {
      const P = `${T} · Part ${s.number}`;
      if (!filled(s.title)) gaps.push(`${P}: the title`);
      if (!s.content.some(blockHasContent)) gaps.push(`${P}: some content`);
      else if (s.content.some((b) => !blockHasContent(b))) gaps.push(`${P}: an empty block (fill it or delete it)`);
      if (!s.miniCheck.questions.length) gaps.push(`${P}: a pulse check`);
      s.miniCheck.questions.forEach((q, qi) => {
        const g = questionGap(q);
        if (g) gaps.push(`${P} · check ${qi + 1}: ${g}`);
      });
    });
    // Studio handoff (24 Dec 2026): recall cards are optional; a card that
    // exists still needs both sides. The section ends with a 5-question check.
    const cards = t.activeRecall || [];
    cards.forEach((c, ci) => {
      if (!filled(c.question) || !filled(c.answer)) gaps.push(`${T} · recall ${ci + 1}: question and answer`);
    });
    const pq = t.pulseCheck?.questions || [];
    if (pq.length < 5) gaps.push(`${T}: the section check (5 questions, now ${pq.length})`);
    pq.forEach((q, qi) => {
      const g = questionGap(q);
      if (g) gaps.push(`${T} · section check ${qi + 1}: ${g}`);
    });
  });

  const quiz: CheckGroup = { key: 'quiz', label: 'End-of-week quiz', missing: [] };
  groups.push(quiz);
  gaps = quiz.missing;
  const qs = note.eoq.questions;
  const mcq = qs.filter((q) => q.type === 'mcq').length;
  if (qs.length !== 10 || mcq < 6) gaps.push(`the quiz: 10 questions with at least 6 multiple choice (now ${qs.length}, ${mcq} multiple choice)`);
  qs.forEach((q, qi) => {
    const Q = `Quiz question ${qi + 1}`;
    if (!filled(q.question)) gaps.push(`${Q}: the question text`);
    if (q.type === 'mcq') {
      const opts = q.options || [];
      if (opts.length < 2 || !opts.every(filled)) gaps.push(`${Q}: every option`);
      else if (!q.correct || q.correct.charCodeAt(0) - 65 >= opts.length) gaps.push(`${Q}: the right answer`);
    } else if (q.type === 'number') {
      if (!(typeof q.answer === 'number' && Number.isFinite(q.answer))) gaps.push(`${Q}: the number answer`);
    } else if (q.type === 'short') {
      if (!filled(q.modelAnswer)) gaps.push(`${Q}: the model answer`);
    } else if (!(q.acceptedAnswers || []).some(filled)) gaps.push(`${Q}: ${q.type === 'maths' ? 'an accepted expression' : 'an accepted answer'}`);
    // Maths answers must parse, or no student could ever match them.
    if (q.type === 'maths') {
      const bad = (q.acceptedAnswers || []).filter(filled).find((a) => !parses(a));
      if (bad) gaps.push(`${Q}: "${bad}" isn't a maths expression the checker can read`);
    }
  });
  return groups;
}

export function noteGaps(note: UnifyNote | null | undefined, course: string, week: string | number): string[] {
  return noteChecklist(note, course, week).flatMap((g) => g.missing);
}

/** True when a diagram counts as added (bug handoff, 26 Dec): a picture the
 *  contributor uploaded to Unify Learn, or shapes they drew in Studio. Diagram
 *  code or an image link from pasted AI text never counts, so it stays on
 *  "Needs image". The review, the drafts list and the publish screen all use
 *  this one rule, so a week can't look ready and then refuse to publish. */
export function hasFigure(b: Extract<ContentBlock, { type: 'diagram' }>): boolean {
  if (b.mode === 'shapes') return (b.sketch?.shapes.length || 0) > 0;
  if (b.mode === 'code') return false;
  return isOwnDiagram(b.imageRef);
}
