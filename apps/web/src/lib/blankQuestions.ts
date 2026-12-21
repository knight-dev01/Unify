import type { MiniCheckQuestion, Topic, UnifyNote } from '../types/note';

// The "write it yourself" builder starts every part and topic with empty
// question slots. Any the author never filled (or regenerated) are dropped
// before publishing, so students never see a blank "1." with no answer.
const filled = (q: { question?: string }) => !!q.question?.trim();
const keep = (qs: MiniCheckQuestion[] | undefined) => (qs || []).filter(filled);

export function dropBlankTopicQuestions(t: Topic): Topic {
  return {
    ...t,
    subtopics: t.subtopics.map((s) => ({ ...s, miniCheck: { ...s.miniCheck, questions: keep(s.miniCheck?.questions) } })),
    ...(t.activeRecall ? { activeRecall: t.activeRecall.filter(filled) } : {}),
    ...(t.pulseCheck ? { pulseCheck: { ...t.pulseCheck, questions: keep(t.pulseCheck.questions) } } : {}),
  };
}

export function dropBlankQuestions(note: UnifyNote): UnifyNote {
  const eoq = note.eoq?.questions || [];
  const eoqKept = eoq.filter(filled);
  return {
    ...note,
    topics: note.topics.map(dropBlankTopicQuestions),
    // Renumber only when a blank was dropped, so AI-made weeks keep their numbers.
    eoq: { ...note.eoq, questions: eoqKept.length === eoq.length ? eoq : eoqKept.map((q, i) => ({ ...q, number: i + 1 })) },
  };
}
