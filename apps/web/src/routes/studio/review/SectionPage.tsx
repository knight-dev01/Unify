import { Check, Pencil, Plus, RotateCw } from 'lucide-react';
import { TopicSlice } from '../../../components/TopicSlice';
import { MathPlain, MathText } from '../../../components/MathText';
import { stripCheckLabel } from '../../../components/MiniCheck';
import type { UnifyNote } from '../../../types/note';
import { doubtFor, SECTION_CHECK, type AnswerDoubt, type SectionInfo } from './model';

/** Kept / Keep and Edit, under every question on the review pages. */
export function KeepEdit({
  kept,
  onKeep,
  onEdit,
  onRegenerate,
  regenerating,
}: {
  kept: boolean;
  onKeep: () => void;
  onEdit: () => void;
  /** Absent for question types the AI can't rewrite (number, maths). */
  onRegenerate?: () => void;
  regenerating?: boolean;
}) {
  return (
    <div className="rv-actions">
      <button type="button" className={`rv-pill ${kept ? 'rv-pill--kept' : 'rv-pill--keep'}`} aria-pressed={kept} onClick={onKeep}>
        <Check size={13} strokeWidth={3} aria-hidden="true" /> {kept ? 'Kept' : 'Keep'}
      </button>
      {onRegenerate && (
        <button type="button" className="rv-pill" onClick={onRegenerate} disabled={regenerating} aria-busy={regenerating}>
          <RotateCw size={12} aria-hidden="true" className={regenerating ? 'rv-spin' : undefined} /> {regenerating ? 'Writing…' : 'Regenerate'}
        </button>
      )}
      <button type="button" className="rv-pill" onClick={onEdit}>
        <Pencil size={12} aria-hidden="true" /> Edit
      </button>
    </div>
  );
}

/** The AI double-check's flag under a question, until the contributor keeps it. */
export function AnswerDoubtNote({ reason }: { reason: string }) {
  return (
    <div className="rv-doubt" role="note">
      <b>Double-check this answer.</b> <MathPlain text={reason} inline />
    </div>
  );
}

// 5.1–5.3 section page (edit view): the section exactly as students read it,
// every block tappable to edit (+ adds one), then its Section check with the
// answers shown, each question to Keep or Edit.
export function ReviewSection({
  note,
  section,
  kept,
  ready,
  onKeep,
  onEditTopic,
  onOpenCheck,
  onRegenCheck,
  regenKey,
  onMarkReviewed,
  onTapBlock,
  onHoldBlock,
  onAddBlock,
  onAddCheck,
  addingCheck,
  onKeepAll,
  doubts,
}: {
  note: UnifyNote;
  section: SectionInfo;
  kept: Record<string, boolean>;
  ready: boolean;
  onKeep: (key: string) => void;
  onEditTopic: () => void;
  onOpenCheck: (ti: number, si: number, qi: number) => void;
  onRegenCheck?: (ti: number, si: number, qi: number) => void;
  regenKey?: string | null;
  onMarkReviewed: () => void;
  onTapBlock: (ti: number, si: number, bi: number) => void;
  onHoldBlock?: (ti: number, si: number, bi: number) => void;
  onAddBlock: (ti: number, si: number, index: number) => void;
  /** Add a question to this section's check: blank (opens the editor) or written by the AI. */
  onAddCheck?: (ai: boolean) => void;
  addingCheck?: boolean;
  /** Keep every question in this section at once. */
  onKeepAll?: () => void;
  /** Answers the AI double-check flagged (owner decision, 31 Dec). */
  doubts?: AnswerDoubt[];
}) {
  const topic = note.topics[section.ti];
  const n = section.checks.length;
  const unkept = section.checks.filter((c) => !kept[c.key]).length;
  return (
    <div>
      {/* Bug handoff (26 Dec): no Edit section button; tapping a block opens its editor. */}
      <div className="rv-sec-tools">
        <span className="rv-hint" style={{ margin: 0 }}>Tap a block to edit it. Hold it for more choices.</span>
      </div>
      <TopicSlice
        topic={topic}
        review
        onEditBlock={(si, bi) => onTapBlock(section.ti, si, bi)}
        onHoldBlock={onHoldBlock ? (si, bi) => onHoldBlock(section.ti, si, bi) : undefined}
        onAddBlock={(si, index) => onAddBlock(section.ti, si, index)}
      />

      <div className="section-check rv-check">
        <div className="section-check-head">
          <span className="section-check-title">Section check</span>
          <span className="section-check-count">{n} question{n === 1 ? '' : 's'}</span>
        </div>
        <p className="section-check-intro">Answer these before you move on. They cover everything in this section.</p>
        {section.checks.map((c, i) => {
          const q = c.q;
          const doubt = kept[c.key] ? null : doubtFor(doubts, c.si === SECTION_CHECK ? 'pulse' : 'check', section.ti, q.question);
          return (
            <div key={c.key} className="sc-q">
              {q.question.trim() ? (
                <div className="sc-q-text"><MathPlain text={`${i + 1}. ${stripCheckLabel(q.question)}`} inline /></div>
              ) : (
                <div className="sc-q-text">{i + 1}. <span className="rv-hint">Empty question. Regenerate or edit it; left empty, it's dropped when you publish.</span></div>
              )}
              {q.type === 'mcq' && (
                <div className="sc-opts">
                  {q.options.map((o, oi) => (
                    <div key={oi} className={`sc-opt ${oi === q.correctIndex ? 'sc-correct' : ''}`}>
                      <span className="sc-ltr">{String.fromCharCode(65 + oi)}</span>
                      <span style={{ flex: 1 }}><MathPlain text={o} inline /></span>
                      {oi === q.correctIndex && <Check size={14} strokeWidth={3} aria-label="correct answer" />}
                    </div>
                  ))}
                </div>
              )}
              {q.type === 'fitb' && (
                <div className="rv-answer">Answer: {(q.acceptedAnswers || []).join(' / ') || '—'}</div>
              )}
              {q.type === 'reveal' && (
                <div className="rv-answer">Model answer: <MathText html={q.answer} /></div>
              )}
              {doubt && <AnswerDoubtNote reason={doubt} />}
              <KeepEdit
                kept={!!kept[c.key]}
                onKeep={() => onKeep(c.key)}
                onEdit={() => onOpenCheck(section.ti, c.si, c.qi)}
                onRegenerate={onRegenCheck ? () => onRegenCheck(section.ti, c.si, c.qi) : undefined}
                regenerating={regenKey === `c:${section.ti}:${c.si}:${c.qi}`}
              />
            </div>
          );
        })}
        {!n && <p className="rv-hint">No questions in this section yet. Add one below, or mark the section reviewed.</p>}
        {(onAddCheck || (onKeepAll && unkept > 1)) && (
          <div className="rv-actions" style={{ marginTop: 10 }}>
            {onKeepAll && unkept > 1 && (
              <button type="button" className="rv-pill rv-pill--keep" onClick={onKeepAll}>
                <Check size={13} strokeWidth={3} aria-hidden="true" /> Keep all {unkept}
              </button>
            )}
            {onAddCheck && (
              <>
                <button type="button" className="rv-pill" onClick={() => onAddCheck(false)} disabled={addingCheck}>
                  <Plus size={12} aria-hidden="true" /> Add a question
                </button>
                <button type="button" className="rv-pill" onClick={() => onAddCheck(true)} disabled={addingCheck} aria-busy={addingCheck}>
                  <RotateCw size={12} aria-hidden="true" className={addingCheck ? 'rv-spin' : undefined} /> {addingCheck ? 'Writing…' : 'Write one with AI'}
                </button>
              </>
            )}
          </div>
        )}
        {section.missingDiagrams > 0 && (
          <p className="rv-hint" role="status">
            {section.missingDiagrams === 1 ? '1 diagram still needs its picture' : `${section.missingDiagrams} diagrams still need their pictures`}. Tap the diagram to add it, or hold it to delete the block.
          </p>
        )}
        {ready ? (
          <div className="rv-ready"><Check size={14} strokeWidth={3} /> Section ready</div>
        ) : section.missingDiagrams > 0 ? null : (
          <button type="button" className="rv-mark" onClick={onMarkReviewed}>
            {n ? 'Mark section reviewed anyway' : 'Mark section reviewed'}
          </button>
        )}
      </div>
    </div>
  );
}
