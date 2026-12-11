import { ProgressBar } from '../../../components/redesign/ui';

// Paged-review shell: course · week header, Edit / Student view toggle,
// Sections dropdown, progress. Footer carries the section-to-section nav so
// every review page reads the same way.
export function ReviewShell({
  course,
  week,
  stepLabel,
  studentView,
  onStudentView,
  sections,
  pageIndex,
  onJump,
  footer,
  showViewToggle = true,
  children,
}: {
  course: string;
  week: number;
  stepLabel: string;
  studentView: boolean;
  onStudentView: (v: boolean) => void;
  sections: { ti: number; title: string }[];
  pageIndex: number; // -1 overview, section index, -2 assessment
  onJump: (page: 'overview' | number | 'assessment') => void;
  footer: { back: string; next: string; onBack: () => void; onNext: () => void } | null;
  showViewToggle?: boolean;
  children: React.ReactNode;
}) {
  const total = sections.length + 1; // sections + assessment
  const done = pageIndex === -1 ? 0 : pageIndex === -2 ? total : pageIndex + 1;
  return (
    <div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 2 }}>
        <span className="t-13 muted" style={{ flex: 1 }}>{course} · Week {week} · {stepLabel}</span>
        {showViewToggle && (
          <button
            type="button"
            onClick={() => onStudentView(!studentView)}
            style={{ fontSize: 12, fontWeight: 700, color: studentView ? 'var(--u-good)' : 'var(--text2)', background: 'none', border: 'none', textDecoration: 'underline', padding: 4 }}
          >
            {studentView ? 'Edit' : 'Student view'}
          </button>
        )}
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '8px 0 4px' }}>
        <div style={{ flex: 1 }}>
          <ProgressBar value={total ? done / total : 0} label={`${done} of ${total}`} />
        </div>
        <select
          aria-label="Sections"
          value={pageIndex === -1 ? 'overview' : pageIndex === -2 ? 'assessment' : `t${pageIndex}`}
          onChange={(e) => {
            const v = e.target.value;
            onJump(v === 'overview' ? 'overview' : v === 'assessment' ? 'assessment' : Number(v.slice(1)));
          }}
          style={{ padding: '8px 10px', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface)', fontSize: 12, fontWeight: 700 }}
        >
          <option value="overview">Overview</option>
          {sections.map((s, i) => (
            <option key={s.ti} value={`t${i}`}>Section {i + 1} · {s.title.slice(0, 24)}</option>
          ))}
          <option value="assessment">Week assessment</option>
        </select>
      </div>
      {children}
      {footer && (
        <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
          <button type="button" onClick={footer.onBack} style={{ flex: 1, padding: 12, borderRadius: 12, border: '1px solid var(--border)', background: 'var(--surface)', fontWeight: 700, fontSize: 13 }}>
            ‹ {footer.back}
          </button>
          <button type="button" onClick={footer.onNext} className="btn btn--amber" style={{ flex: 1 }}>
            {footer.next} ›
          </button>
        </div>
      )}
    </div>
  );
}
