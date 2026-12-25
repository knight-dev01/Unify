import { Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { MathPlain } from '../../../components/MathText';
import type { UnifyNote } from '../../../types/note';

export type ShellFooter = {
  /** Small line above the buttons, e.g. "2 sections still have items to finish". */
  note?: string;
  /** Both buttons the same width (overview). */
  even?: boolean;
  back?: { label: string; onClick: () => void; chevron?: boolean };
  next: { label: string; onClick: () => void; disabled?: boolean; chevron?: boolean; tone?: 'amber' | 'white' };
};

// Paged-review shell (docs/Unify_student screens 5.0–5.4): course · week bar
// with an Edit / Student view switch, the week header card (overview and
// sections), named section tabs (sections) or a step bar (assessment), and a
// sticky footer with the page-to-page buttons.
export function ReviewShell({
  note,
  mode,
  studentView,
  onStudentView,
  sections,
  ready,
  assessmentReady,
  pageIndex,
  onJump,
  footer,
  children,
  onExit,
}: {
  note: UnifyNote;
  mode: 'overview' | 'section' | 'assessment';
  studentView: boolean;
  onStudentView: (v: boolean) => void;
  sections: { ti: number; title: string }[];
  ready: boolean[];
  assessmentReady: boolean;
  pageIndex: number; // section index; ignored on overview / assessment
  onJump: (page: 'overview' | number | 'assessment') => void;
  footer: ShellFooter;
  children: React.ReactNode;
  /** Overview only (handoff 5.0 "‹"): save the draft and go to Studio > Review. */
  onExit?: () => void;
}) {
  const steps = sections.length + 1;
  return (
    <div className="rv">
      <div className="rv-top">
        <button
          type="button"
          className="rv-crumb"
          onClick={() => (mode === 'overview' ? onExit?.() : onJump('overview'))}
          aria-label={mode === 'overview' ? 'Save and go to your drafts' : 'Week overview'}
          disabled={mode === 'overview' && !onExit}
        >
          {(mode !== 'overview' || onExit) && <ChevronLeft size={18} aria-hidden="true" />}
          <span>{note.course} · Week {note.week}</span>
        </button>
        <div className="rv-toggle" role="group" aria-label="View">
          <button type="button" className={!studentView ? 'on' : ''} aria-pressed={!studentView} onClick={() => onStudentView(false)}>Edit</button>
          <button type="button" className={studentView ? 'on' : ''} aria-pressed={studentView} onClick={() => onStudentView(true)}>Student view</button>
        </div>
      </div>

      {mode === 'assessment' ? (
        <div className="rv-steps-wrap">
          <div className="rv-eyebrow">Week assessment · {note.eoq.questions.length} question{note.eoq.questions.length === 1 ? '' : 's'}</div>
          <div className="rv-steps" aria-hidden="true">
            {Array.from({ length: steps }, (_, i) => (
              <span key={i} className={i < steps - 1 ? 'done' : 'current'} />
            ))}
          </div>
        </div>
      ) : (
        <div className="hero rv-hero">
          <div className="hero-eyebrow">{note.course} · Week {note.week}</div>
          <div className="hero-title"><MathPlain text={note.title || 'Untitled week'} inline /></div>
          {note.subtitle ? <div className="hero-subtitle"><MathPlain text={note.subtitle} inline /></div> : null}
          {note.learningOutcome && (
            <div className="hero-outcome" style={{ marginBottom: 0 }}>
              {/^\s*by the end/i.test(note.learningOutcome) ? null : <strong>Outcome: </strong>}
              <MathPlain text={note.learningOutcome} inline />
            </div>
          )}
        </div>
      )}

      {mode === 'section' && sections.length > 0 && (
        <div className="segbar segbar--sections rv-tabs" role="tablist" aria-label="Sections">
          {sections.map((s, i) => (
            <button
              key={s.ti}
              type="button"
              role="tab"
              aria-selected={i === pageIndex}
              className={`${ready[i] ? 'done' : ''} ${i === pageIndex ? 'current' : ''}`}
              onClick={() => onJump(i)}
            >
              {ready[i] && i !== pageIndex ? <Check size={12} /> : null}
              <span className="seg-name"><MathPlain text={s.title} inline /></span>
            </button>
          ))}
          <button type="button" role="tab" aria-selected={false} className={assessmentReady ? 'done' : ''} onClick={() => onJump('assessment')}>
            {assessmentReady ? <Check size={12} /> : null}
            <span className="seg-name">Assessment</span>
          </button>
        </div>
      )}

      <div className="rv-body">{children}</div>

      <div className="rv-foot">
        {footer.note && <div className="rv-foot-note">{footer.note}</div>}
        <div className={`reader-nav rv-nav${footer.even ? ' rv-nav--even' : ''}`}>
          {footer.back && (
            <button type="button" className="reader-nav-back" onClick={footer.back.onClick}>
              {footer.back.chevron !== false && <ChevronLeft size={16} aria-hidden="true" />}
              <span className="reader-nav-label">{footer.back.label}</span>
            </button>
          )}
          <button
            type="button"
            className={footer.next.tone === 'white' ? 'reader-nav-back rv-grow' : 'reader-nav-next'}
            onClick={footer.next.onClick}
            disabled={footer.next.disabled}
          >
            <span className="reader-nav-label">{footer.next.label}</span>
            {footer.next.chevron && <ChevronRight size={16} aria-hidden="true" />}
          </button>
        </div>
      </div>
    </div>
  );
}
