import { Check } from 'lucide-react';
import { MathPlain } from '../../../components/MathText';
import type { UnifyNote } from '../../../types/note';
import type { SectionInfo } from './model';

/** "1.1 – 1.3" from a topic's part numbers, or "" when it has none. */
export function partRange(note: UnifyNote, ti: number): string {
  const nums = (note.topics[ti]?.subtopics || []).map((s) => s.number).filter(Boolean);
  if (!nums.length) return '';
  return nums.length === 1 ? nums[0] : `${nums[0]} – ${nums[nums.length - 1]}`;
}

function Status({ ok }: { ok: boolean }) {
  return (
    <span className={`rv-status ${ok ? 'ok' : 'todo'}`}>
      <span className="rv-dot" aria-hidden="true" />
      {ok ? 'Ready' : 'To do'}
    </span>
  );
}

// 5.0 week overview: the sections and the assessment, each Ready / To do.
export function ReviewOverview({
  note,
  sections,
  ready,
  assessmentReady,
  onOpenSection,
  onOpenAssessment,
  onClassic,
  onOpenSections,
  missingParts,
}: {
  /** Headings from the paste the built note seems to have lost. */
  missingParts?: string[];
  note: UnifyNote;
  sections: SectionInfo[];
  ready: boolean[];
  assessmentReady: boolean;
  onOpenSection: (i: number) => void;
  onOpenAssessment: () => void;
  onClassic?: () => void;
  onOpenSections?: () => void;
}) {
  const n = sections.length;
  const qs = note.eoq.questions.length;
  return (
    <div>
      {/* Bug handoff (26 Dec): never shorten a note without telling the contributor. */}
      {missingParts && missingParts.length > 0 && (
        <div role="status" style={{ marginTop: 14, padding: 12, borderRadius: 12, background: 'var(--u-warn-tint)', color: 'var(--u-warn-ink)', fontSize: 12, lineHeight: '18px' }}>
          <b style={{ display: 'block', marginBottom: 4 }}>{missingParts.length === 1 ? 'One part of your notes isn’t in this week' : `${missingParts.length} parts of your notes aren’t in this week`}</b>
          <ul style={{ margin: '0 0 6px', paddingLeft: 18 }}>
            {missingParts.map((h) => <li key={h}><MathPlain text={h} inline /></li>)}
          </ul>
          Add them back before you publish: hold a block and add one, or go back and paste that part again.
        </div>
      )}
      <div className="rv-eyebrow" style={{ margin: '18px 0 10px' }}>
        This week · {n} section{n === 1 ? '' : 's'} + assessment
      </div>
      <div className="rv-list">
        {sections.map((s, i) => {
          const range = partRange(note, s.ti);
          return (
            <button key={s.ti} type="button" className="rv-row" onClick={() => onOpenSection(i)}>
              <span className="rv-num">{i + 1}</span>
              <span className="rv-row-main">
                <span className="rv-row-title"><MathPlain text={s.title} inline /></span>
                <span className="rv-row-sub">
                  {range ? `${range} · ` : ''}{s.checks.length} question{s.checks.length === 1 ? '' : 's'}
                  {s.missingDiagrams ? ` · ${s.missingDiagrams} diagram${s.missingDiagrams === 1 ? '' : 's'} needed` : ''}
                </span>
              </span>
              <Status ok={ready[i]} />
            </button>
          );
        })}
        <button type="button" className="rv-row" onClick={onOpenAssessment}>
          <span className={`rv-num ${assessmentReady ? 'rv-num--done' : ''}`}>
            {assessmentReady ? <Check size={16} strokeWidth={3} /> : n + 1}
          </span>
          <span className="rv-row-main">
            <span className="rv-row-title">Week assessment</span>
            <span className="rv-row-sub">{qs} question{qs === 1 ? '' : 's'} · all sections</span>
          </span>
          <Status ok={assessmentReady} />
        </button>
      </div>
      <p className="rv-hint">
        Each section is one scrolling page that ends with its own section check. Students move to the next section when they finish it.
      </p>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
        {onOpenSections && (
          <button type="button" className="rv-classic" onClick={onOpenSections}>Arrange sections</button>
        )}
        {onClassic && (
          <button type="button" className="rv-classic" onClick={onClassic}>Open the full editor</button>
        )}
      </div>
    </div>
  );
}
