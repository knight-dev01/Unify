import { Check, Plus, RotateCw } from 'lucide-react';
import type { UnifyNote } from '../../../types/note';
import { MathPlain } from '../../../components/MathText';
import { doubtFor, eoqKey, passLabel, type AnswerDoubt } from './model';
import { AnswerDoubtNote, KeepEdit } from './SectionPage';
import { ASSESSMENT_MINUTE_CHOICES, assessmentMinutes } from '../../../lib/assessment';

type EoqQ = UnifyNote['eoq']['questions'][number];

const TYPE_LABEL: Record<EoqQ['type'], string> = {
  mcq: 'Multiple choice',
  fitb: 'Fill in',
  number: 'Number answer',
  maths: 'Maths answer',
  short: 'Short answer',
};

function answerOf(q: EoqQ): string {
  if (q.type === 'mcq') {
    const i = q.correct ? 'ABCD'.indexOf(q.correct.trim().toUpperCase()) : -1;
    return (i >= 0 && q.options?.[i]) || q.correct || '—';
  }
  if (q.type === 'number') {
    if (q.answer == null) return '—';
    return `${q.answer}${q.tolerance ? ` ± ${q.tolerance}` : ''}${q.unit ? ` ${q.unit}` : ''}`;
  }
  if (q.type === 'short') return q.modelAnswer || '—';
  return (q.acceptedAnswers || []).join(' / ') || '—';
}

/** Numbers of the questions not yet kept, for the footer line. */
export function unkeptEoq(note: UnifyNote, kept: Record<string, boolean>): number[] {
  return note.eoq.questions.filter((q) => !kept[eoqKey(q.number, q.question)]).map((q) => q.number);
}

// 5.4 week assessment: every question with its type and answer, Keep / Edit.
export function ReviewAssessment({
  note,
  kept,
  sectionCount,
  onKeep,
  onEditEoq,
  onRegenEoq,
  regenKey,
  onAddEoq,
  addingEoq,
  onKeepAll,
  onTimer,
  doubts,
}: {
  note: UnifyNote;
  kept: Record<string, boolean>;
  sectionCount: number;
  onKeep: (key: string) => void;
  onEditEoq: (qi: number) => void;
  onRegenEoq?: (qi: number) => void;
  regenKey?: string | null;
  /** Add an assessment question: blank (opens the editor) or written by the AI. */
  onAddEoq?: (ai: boolean) => void;
  addingEoq?: boolean;
  onKeepAll?: () => void;
  /** S28: the one timer for the whole assessment, in minutes. */
  onTimer?: (minutes: number) => void;
  /** Answers the AI double-check flagged (owner decision, 31 Dec). */
  doubts?: AnswerDoubt[];
}) {
  const qs = note.eoq.questions;
  const unkept = unkeptEoq(note, kept).length;
  return (
    <div>
      <h1 className="rv-h1">Week {note.week} Assessment</h1>
      <p className="rv-meta">
        {qs.length} question{qs.length === 1 ? '' : 's'} {sectionCount === 1 ? 'from the one section' : `across all ${sectionCount} sections`}
        {' · '}
        {onTimer ? (
          <select
            className="rv-timer"
            value={assessmentMinutes(note.eoq)}
            aria-label="Time for the whole assessment"
            onChange={(e) => onTimer(Number(e.target.value))}
          >
            {[...new Set([...ASSESSMENT_MINUTE_CHOICES, assessmentMinutes(note.eoq)])].sort((a, b) => a - b).map((m) => (
              <option key={m} value={m}>{m} minutes</option>
            ))}
          </select>
        ) : `${assessmentMinutes(note.eoq)} minutes`}
        {' · '}{passLabel(note)}
      </p>
      <div className="rv-qlist">
        {qs.map((q, qi) => {
          const key = eoqKey(q.number, q.question);
          const doubt = kept[key] ? null : doubtFor(doubts, 'eoq', null, q.question);
          return (
            <div key={key} className="rv-qcard">
              <div className="rv-qhead">
                <span className="rv-eyebrow">Question {q.number}</span>
                {q.topicRef ? <span className="rv-chip">Section {q.topicRef}</span> : null}
              </div>
              <div className="rv-qtext"><MathPlain text={q.question} inline /></div>
              <div className="rv-answer">
                {TYPE_LABEL[q.type]} · Answer: <MathPlain text={answerOf(q)} inline />
              </div>
              {doubt && <AnswerDoubtNote reason={doubt} />}
              <KeepEdit
                kept={!!kept[key]}
                onKeep={() => onKeep(key)}
                onEdit={() => onEditEoq(qi)}
                onRegenerate={onRegenEoq && (q.type === 'mcq' || q.type === 'fitb') ? () => onRegenEoq(qi) : undefined}
                regenerating={regenKey === `e:${qi}`}
              />
            </div>
          );
        })}
        {qs.length === 0 && <div className="rv-qcard rv-hint" style={{ textAlign: 'center' }}>No assessment questions yet. Add one below, or let the AI write some.</div>}
        <div className="rv-actions" style={{ justifyContent: 'center' }}>
          {onKeepAll && unkept > 1 && (
            <button type="button" className="rv-pill rv-pill--keep" onClick={onKeepAll}>
              <Check size={13} strokeWidth={3} aria-hidden="true" /> Keep all {unkept}
            </button>
          )}
          {onAddEoq && (
            <>
              <button type="button" className="rv-pill" onClick={() => onAddEoq(false)} disabled={addingEoq}>
                <Plus size={12} aria-hidden="true" /> Add a question
              </button>
              <button type="button" className="rv-pill" onClick={() => onAddEoq(true)} disabled={addingEoq} aria-busy={addingEoq}>
                <RotateCw size={12} aria-hidden="true" className={addingEoq ? 'rv-spin' : undefined} /> {addingEoq ? 'Writing…' : 'Write one with AI'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
