import type { UnifyNote } from '../../../types/note';
import { passLabel, type SectionInfo } from './model';

// 5.0 overview: what the week holds, what is Ready, where to start.
export function ReviewOverview({
  note,
  sections,
  ready,
  assessmentReady,
  onStart,
  onOpenSection,
  onOpenAssessment,
  onPublish,
  publishing,
}: {
  note: UnifyNote;
  sections: SectionInfo[];
  ready: boolean[];
  assessmentReady: boolean;
  onStart: () => void;
  onOpenSection: (ti: number) => void;
  onOpenAssessment: () => void;
  onPublish: () => void;
  publishing: boolean;
}) {
  const remaining = ready.filter((r) => !r).length + (assessmentReady ? 0 : 1);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div>
        <h2 style={{ fontFamily: 'var(--fd)', fontWeight: 800, fontSize: 22, margin: '8px 0 0' }}>{note.title || 'Untitled week'}</h2>
        <p className="t-13 muted" style={{ margin: '4px 0 0', lineHeight: 1.5 }}>{note.learningOutcome || note.subtitle}</p>
      </div>
      <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 14 }}>
        <div className="t-13" style={{ fontWeight: 800, letterSpacing: 1, color: 'var(--text2)' }}>
          THIS WEEK · {sections.length} SECTION{sections.length === 1 ? '' : 'S'} + ASSESSMENT
        </div>
        <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column' }}>
          {sections.map((s, i) => (
            <button
              key={s.ti}
              type="button"
              onClick={() => onOpenSection(i)}
              style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '10px 0', borderTop: i ? '1px solid var(--border)' : 'none', background: 'none', borderLeft: 'none', borderRight: 'none', borderBottom: 'none', textAlign: 'left', color: 'var(--text)', width: '100%' }}
            >
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontWeight: 700, fontSize: 14 }}>{i + 1}. {s.title}</span>
                <span className="t-12 muted">{s.subCount} sub-section{s.subCount === 1 ? '' : 's'} · {s.checks.length} check{s.checks.length === 1 ? '' : 's'} in the section</span>
              </span>
              <span style={{ fontSize: 11, fontWeight: 800, padding: '4px 10px', borderRadius: 9999, background: ready[i] ? 'var(--u-green)' : 'var(--surface2)', color: ready[i] ? '#0a0a0a' : 'var(--text2)' }}>
                {ready[i] ? 'Ready' : 'To do'}
              </span>
            </button>
          ))}
          <button
            type="button"
            onClick={onOpenAssessment}
            style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '10px 0', borderTop: '1px solid var(--border)', background: 'none', borderLeft: 'none', borderRight: 'none', borderBottom: 'none', textAlign: 'left', color: 'var(--text)', width: '100%' }}
          >
            <span style={{ flex: 1 }}>
              <span style={{ display: 'block', fontWeight: 700, fontSize: 14 }}>{sections.length + 1}. Week assessment</span>
              <span className="t-12 muted">{note.eoq.questions.length} questions, {passLabel(note)}</span>
            </span>
            <span style={{ fontSize: 11, fontWeight: 800, padding: '4px 10px', borderRadius: 9999, background: assessmentReady ? 'var(--u-green)' : 'var(--surface2)', color: assessmentReady ? '#0a0a0a' : 'var(--text2)' }}>
              {assessmentReady ? 'Ready' : 'To do'}
            </span>
          </button>
        </div>
        <p className="t-13 muted" style={{ margin: '8px 0 0' }}>Each section is its own scrolling page that ends with its own Section check.</p>
      </div>
      {remaining > 0 && <div className="t-13 muted">{remaining} section{remaining === 1 ? '' : 's'} still have dots to finish.</div>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" onClick={onStart} className="btn btn--white" style={{ flex: 1 }}>Start Section 1</button>
        <button type="button" onClick={onPublish} disabled={publishing || remaining > 0} className="btn btn--amber" style={{ flex: 1, opacity: remaining > 0 ? 0.55 : 1 }}>
          {publishing ? 'Publishing…' : 'Publish week'}
        </button>
      </div>
    </div>
  );
}
