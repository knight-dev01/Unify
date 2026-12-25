import { useState } from 'react';
import { MathText, MathPlain } from '../../../components/MathText';
import type { EOQ, MiniCheckQuestion } from '../../../types/note';
import { Sheet, UndoLink } from './Sheet';

export type EoqQuestion = EOQ['questions'][number];
export type QKind = 'mcq' | 'fitb' | 'number' | 'reveal' | 'maths';
export type RegenDirection = 'again' | 'easier' | 'harder' | 'angle';

const LABEL: Record<QKind, string> = {
  mcq: 'Multiple choice',
  fitb: 'Fill in',
  number: 'Number',
  reveal: 'Short answer',
  maths: 'Maths',
};

/** One editable shape for every question the review shows. */
export type Draft = {
  kind: QKind;
  question: string;
  options: string[];
  correct: number;
  mistakes: string[];
  why: string;
  wrong: string;
  accepted: string;
  answer: string;
  num: string;
  tol: string;
  unit: string;
};

const EMPTY: Draft = { kind: 'mcq', question: '', options: ['', '', '', ''], correct: 0, mistakes: ['', '', '', ''], why: '', wrong: '', accepted: '', answer: '', num: '', tol: '', unit: '' };

export function draftFromCheck(q: MiniCheckQuestion): Draft {
  if (q.type === 'mcq') return { ...EMPTY, kind: 'mcq', question: q.question, options: [...q.options], correct: q.correctIndex, mistakes: q.options.map((_, i) => q.mistakes?.[i] || ''), why: q.why || '' };
  if (q.type === 'fitb') return { ...EMPTY, kind: 'fitb', question: q.question, accepted: (q.acceptedAnswers || []).join('\n') };
  return { ...EMPTY, kind: 'reveal', question: q.question, answer: q.answer };
}

export function draftFromEoq(q: EoqQuestion): Draft {
  const base = { ...EMPTY, question: q.question, why: q.feedback?.correct || '', wrong: q.feedback?.wrong || '' };
  if (q.type === 'mcq') {
    const opts = q.options?.length ? [...q.options] : ['', '', '', ''];
    const i = 'ABCDEF'.indexOf((q.correct || 'A').trim().toUpperCase().charAt(0));
    return { ...base, kind: 'mcq', options: opts, correct: i >= 0 ? i : 0, mistakes: opts.map(() => '') };
  }
  if (q.type === 'number') return { ...base, kind: 'number', num: typeof q.answer === 'number' ? String(q.answer) : '', tol: q.tolerance != null ? String(q.tolerance) : '', unit: q.unit || '' };
  if (q.type === 'short') return { ...base, kind: 'reveal', answer: q.modelAnswer || '' };
  return { ...base, kind: q.type, accepted: (q.acceptedAnswers || []).join('\n') };
}

const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);

/** Blank options are dropped on save; the right answer keeps pointing at the same option. */
function filledOptions(d: Draft): { keep: number[]; correct: number } {
  const keep = d.options.map((o, i) => (o.trim() ? i : -1)).filter((i) => i >= 0);
  return { keep, correct: Math.max(0, keep.indexOf(d.correct)) };
}

export function checkFromDraft(d: Draft): MiniCheckQuestion {
  const question = d.question.trim();
  if (d.kind === 'mcq') {
    const { keep, correct } = filledOptions(d);
    const mistakes = keep.map((i) => (i === d.correct ? '' : (d.mistakes[i] || '').trim()));
    return { type: 'mcq', question, options: keep.map((i) => d.options[i].trim()), correctIndex: correct, ...(mistakes.some(Boolean) ? { mistakes } : {}), ...(d.why.trim() ? { why: d.why.trim() } : {}) };
  }
  if (d.kind === 'fitb') return { type: 'fitb', question, acceptedAnswers: lines(d.accepted) };
  return { type: 'reveal', question, answer: d.answer.trim() };
}

export function eoqFromDraft(d: Draft, prev: EoqQuestion): EoqQuestion {
  const base: EoqQuestion = {
    number: prev.number,
    type: 'mcq',
    question: d.question.trim(),
    feedback: { correct: d.why.trim(), wrong: d.wrong.trim() || prev.feedback?.wrong || '' },
    ...(prev.topicRef ? { topicRef: prev.topicRef } : {}),
  };
  if (d.kind === 'mcq') {
    const { keep, correct } = filledOptions(d);
    return { ...base, type: 'mcq', options: keep.map((i) => d.options[i].trim()), correct: String.fromCharCode(65 + correct) };
  }
  if (d.kind === 'number') {
    const n = Number(d.num);
    const t = d.tol.trim() === '' ? undefined : Math.max(0, Number(d.tol));
    return { ...base, type: 'number', answer: Number.isFinite(n) ? n : 0, ...(t != null && Number.isFinite(t) ? { tolerance: t } : {}), ...(d.unit.trim() ? { unit: d.unit.trim() } : {}) };
  }
  if (d.kind === 'reveal') return { ...base, type: 'short', modelAnswer: d.answer.trim() };
  return { ...base, type: d.kind === 'maths' ? 'maths' : 'fitb', acceptedAnswers: lines(d.accepted) };
}

/** EOQ question → the AI's check shape (number/maths can't be rewritten). */
export function eoqAsCheck(q: EoqQuestion): MiniCheckQuestion | null {
  if (q.type === 'mcq') {
    const i = 'ABCDEF'.indexOf((q.correct || 'A').trim().toUpperCase().charAt(0));
    return { type: 'mcq', question: q.question, options: q.options || [], correctIndex: i >= 0 ? i : 0 };
  }
  if (q.type === 'fitb') return { type: 'fitb', question: q.question, acceptedAnswers: q.acceptedAnswers || (q.correct ? [q.correct] : []) };
  if (q.type === 'short') return { type: 'reveal', question: q.question, answer: q.modelAnswer || '' };
  return null;
}

/** The AI's check-shaped rewrite → an EOQ question (keeps number, section and feedback). */
export function checkIntoEoq(prev: EoqQuestion, q: MiniCheckQuestion): EoqQuestion {
  const feedback = { correct: (q.type === 'mcq' && q.why) || prev.feedback?.correct || '', wrong: prev.feedback?.wrong || '' };
  if (q.type === 'mcq') return { ...prev, type: 'mcq', question: q.question, options: q.options, correct: String.fromCharCode(65 + q.correctIndex), acceptedAnswers: undefined, modelAnswer: undefined, answer: undefined, tolerance: undefined, unit: undefined, feedback };
  if (q.type === 'fitb') return { ...prev, type: 'fitb', question: q.question, acceptedAnswers: q.acceptedAnswers, correct: undefined, options: undefined, answer: undefined, tolerance: undefined, unit: undefined, modelAnswer: undefined, feedback };
  if (q.type === 'reveal') return { ...prev, type: 'short', question: q.question, modelAnswer: q.answer, acceptedAnswers: undefined, correct: undefined, options: undefined, answer: undefined, tolerance: undefined, unit: undefined, feedback };
  return prev;
}

function convert(d: Draft, kind: QKind): Draft {
  if (d.kind === kind) return d;
  const next: Draft = { ...d, kind };
  if (kind === 'mcq' && d.options.every((o) => !o.trim())) next.options = ['', '', '', ''];
  if (kind === 'mcq') next.mistakes = next.options.map((_, i) => d.mistakes[i] || '');
  return next;
}

// 6.4 edit question: type chips, tap-the-circle options with the mistake each
// wrong option tests, why the answer is right, the AI rewrites (Regenerate,
// Easier, Harder, Different angle), Delete (with Undo) and Save question.
export function QuestionSheet({
  initial,
  kinds,
  where,
  writtenByAi,
  onSave,
  onDelete,
  onRegenerate,
  onCancel,
}: {
  initial: Draft;
  kinds: QKind[];
  where: string;
  writtenByAi?: boolean;
  onSave: (d: Draft) => void;
  onDelete: () => void;
  /** Returns the AI's rewrite as a draft (not saved until Save question), or null on failure. */
  onRegenerate?: (dir: RegenDirection, current: Draft) => Promise<Draft | null>;
  onCancel: () => void;
}) {
  const [d, setD] = useState<Draft>(initial);
  const [history, setHistory] = useState<Draft[]>([]);
  const [busy, setBusy] = useState<RegenDirection | null>(null);
  const set = (next: Draft) => {
    setHistory((h) => [...h.slice(-40), d]);
    setD(next);
  };
  const undo = () => {
    const prev = history[history.length - 1];
    if (!prev) return;
    setHistory(history.slice(0, -1));
    setD(prev);
  };
  const regen = async (dir: RegenDirection) => {
    if (!onRegenerate || busy) return;
    setBusy(dir);
    try {
      const r = await onRegenerate(dir, d);
      if (r) set(r);
    } finally {
      setBusy(null);
    }
  };
  const canRegen = !!onRegenerate && (d.kind === 'mcq' || d.kind === 'fitb' || d.kind === 'reveal');
  const filled =
    !!d.question.trim() &&
    (d.kind === 'mcq'
      ? d.options.filter((o) => o.trim()).length >= 2 && !!d.options[d.correct]?.trim()
      : d.kind === 'number'
        ? d.num.trim() !== '' && Number.isFinite(Number(d.num))
        : d.kind === 'reveal'
          ? !!d.answer.trim()
          : lines(d.accepted).length > 0);
  const showWhy = d.kind === 'mcq' || kinds.includes('number');

  return (
    <Sheet
      title="Edit question"
      sub={`${where}${writtenByAi ? ' · written by AI' : ''}`}
      right={<UndoLink onClick={undo} disabled={!history.length} />}
      onClose={onCancel}
    >
      <div className="ed-stack">
        <div className="ed-chips" role="radiogroup" aria-label="Question type">
          {kinds.map((k) => (
            <button key={k} type="button" role="radio" aria-checked={d.kind === k} className={`ed-chip pill${d.kind === k ? ' dark' : ''}`} onClick={() => set(convert(d, k))}>
              {LABEL[k]}
            </button>
          ))}
        </div>
        <label>
          <span className="ed-label">Question</span>
          <textarea className="ed-area" style={{ minHeight: 72, fontWeight: 700 }} value={d.question} onChange={(e) => set({ ...d, question: e.target.value })} rows={2} placeholder={d.kind === 'fitb' ? 'Use ________ for the blank' : 'Type the question'} />
        </label>

        {d.kind === 'mcq' && (
          <div className="ed-stack" style={{ gap: 12 }}>
            <span className="ed-label" style={{ margin: 0 }}>Options · tap the circle to mark the right answer</span>
            {d.options.map((o, i) => {
              const right = i === d.correct;
              const letter = String.fromCharCode(65 + i);
              return (
                <div key={i} className={`ed-opt${right ? ' right' : ''}`}>
                  <button type="button" className={`ed-radio${right ? ' on' : ''}`} aria-label={`Mark ${letter} as the right answer`} aria-pressed={right} onClick={() => set({ ...d, correct: i })}>
                    {right ? '✓' : ''}
                  </button>
                  <div className="ed-opt-body">
                    <div className="ed-opt-line">
                      <span>{letter}.</span>
                      <input value={o} onChange={(e) => set({ ...d, options: d.options.map((x, j) => (j === i ? e.target.value : x)) })} placeholder={`Option ${letter}`} aria-label={`Option ${letter}`} />
                      {d.options.length > 2 && (
                        <button
                          type="button"
                          className="ed-rm"
                          aria-label={`Remove option ${letter}`}
                          onClick={() => set({ ...d, options: d.options.filter((_, j) => j !== i), mistakes: d.mistakes.filter((_, j) => j !== i), correct: d.correct === i ? 0 : d.correct > i ? d.correct - 1 : d.correct })}
                        >×</button>
                      )}
                    </div>
                    {!right && (
                      <label className="ed-opt-mis">
                        <span>Mistake it tests:</span>
                        <input
                          value={d.mistakes[i] || ''}
                          onChange={(e) => set({ ...d, mistakes: d.options.map((_, j) => (j === i ? e.target.value : d.mistakes[j] || '')) })}
                          placeholder="what a student who picks this got wrong"
                          aria-label={`Mistake option ${letter} tests`}
                        />
                      </label>
                    )}
                  </div>
                </div>
              );
            })}
            {d.options.length < 6 && (
              <button type="button" className="ed-addlink" style={{ alignSelf: 'flex-start' }} onClick={() => set({ ...d, options: [...d.options, ''], mistakes: [...d.mistakes, ''] })}>+ Add option</button>
            )}
          </div>
        )}

        {(d.kind === 'fitb' || d.kind === 'maths') && (
          <label>
            <span className="ed-label">{d.kind === 'maths' ? 'Accepted expressions (one per line; any equal form counts)' : 'Accepted answers (one per line)'}</span>
            <textarea className="ed-area" style={{ minHeight: 64 }} value={d.accepted} onChange={(e) => set({ ...d, accepted: e.target.value })} rows={2} />
          </label>
        )}

        {d.kind === 'number' && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
            <label><span className="ed-label">Answer</span><input className="ed-input" inputMode="decimal" value={d.num} onChange={(e) => set({ ...d, num: e.target.value })} /></label>
            <label><span className="ed-label">Allow ±</span><input className="ed-input" inputMode="decimal" value={d.tol} onChange={(e) => set({ ...d, tol: e.target.value })} placeholder="1%" /></label>
            <label><span className="ed-label">Unit</span><input className="ed-input" value={d.unit} onChange={(e) => set({ ...d, unit: e.target.value })} placeholder="kW" /></label>
          </div>
        )}

        {d.kind === 'reveal' && (
          <label>
            <span className="ed-label">Model answer</span>
            <textarea className="ed-area" style={{ minHeight: 64 }} value={d.answer} onChange={(e) => set({ ...d, answer: e.target.value })} rows={2} />
          </label>
        )}

        {showWhy && (
          <label>
            <span className="ed-label">Why the answer is right</span>
            <textarea className="ed-area" style={{ minHeight: 64, fontSize: 14, lineHeight: '20px' }} value={d.why} onChange={(e) => set({ ...d, why: e.target.value })} rows={2} />
          </label>
        )}

        {canRegen && (
          <div className="ed-chips">
            <button type="button" className="ed-chip" style={{ borderRadius: 99 }} onClick={() => void regen('again')} disabled={!!busy}>↻ {busy === 'again' ? 'Writing…' : 'Regenerate'}</button>
            <button type="button" className="ed-chip pill" onClick={() => void regen('easier')} disabled={!!busy}>{busy === 'easier' ? 'Writing…' : 'Easier'}</button>
            <button type="button" className="ed-chip pill" onClick={() => void regen('harder')} disabled={!!busy}>{busy === 'harder' ? 'Writing…' : 'Harder'}</button>
            <button type="button" className="ed-chip pill" onClick={() => void regen('angle')} disabled={!!busy}>{busy === 'angle' ? 'Writing…' : 'Different angle'}</button>
          </div>
        )}

        <div className="ed-actions">
          <button type="button" className="ed-btn ed-btn--white" onClick={onDelete}>Delete</button>
          <button type="button" className="ed-btn ed-btn--amber" disabled={!filled || !!busy} onClick={() => { onSave(d); onCancel(); }}>Save question</button>
        </div>
      </div>
    </Sheet>
  );
}

// Read-only correct-answer line for review display (shared copy).
export function RightAnswer({ q }: { q: MiniCheckQuestion }) {
  if (q.type === 'mcq') return <MathPlain text={q.options[q.correctIndex] || '—'} inline />;
  if (q.type === 'fitb') return <>{(q.acceptedAnswers || []).filter(Boolean).join(' / ') || '—'}</>;
  return <MathText html={q.answer || '—'} />;
}
