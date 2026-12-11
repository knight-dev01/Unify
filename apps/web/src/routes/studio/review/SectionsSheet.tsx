import type { UnifyNote } from '../../../types/note';
import { Sheet } from './Sheet';

// 6.5 sections manager: rename sections, move subtopics between them,
// add a section. No cap — the mock's "3 of 3" was illustrative.
export function SectionsSheet({
  note,
  onRenameTopic,
  onMoveSubtopic,
  onAddTopic,
  onCancel,
}: {
  note: UnifyNote;
  onRenameTopic: (ti: number, title: string) => void;
  onMoveSubtopic: (fromTi: number, si: number, toTi: number) => void;
  onAddTopic: () => void;
  onCancel: () => void;
}) {
  return (
    <Sheet eyebrow="Up to 12 sections. Drag where a topic starts." title="Sections" onClose={onCancel}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {note.topics.map((t, ti) => (
          <section key={ti} style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 12, padding: 12 }}>
            <div className="t-12" style={{ fontWeight: 800, color: 'var(--text2)' }}>SECTION {ti + 1}</div>
            <input
              value={t.title}
              onChange={(e) => onRenameTopic(ti, e.target.value)}
              placeholder={`Section ${ti + 1} title`}
              aria-label={`Rename section ${ti + 1}`}
              style={{ width: '100%', marginTop: 6, padding: 10, border: '1px solid var(--border)', borderRadius: 10, fontSize: 14, fontWeight: 700, display: 'block' }}
            />
            <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
              {t.subtopics.map((s, si) => (
                <div key={si} style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
                  <span style={{ flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {s.number} · {s.title || '(untitled)'}
                  </span>
                  <label className="t-12 muted" style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                    Move to
                    <select
                      value={ti}
                      onChange={(e) => {
                        const to = Number(e.target.value);
                        if (to !== ti) onMoveSubtopic(ti, si, to);
                      }}
                      aria-label={`Move ${s.number} to another section`}
                      style={{ padding: '6px 8px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)', fontSize: 12, fontWeight: 700 }}
                    >
                      {note.topics.map((_, x) => (
                        <option key={x} value={x}>Section {x + 1}</option>
                      ))}
                    </select>
                  </label>
                </div>
              ))}
              {!t.subtopics.length && <div className="t-13 muted">Empty — move a subtopic here or delete it in the editor.</div>}
            </div>
          </section>
        ))}
      </div>
      <button type="button" onClick={onAddTopic} style={{ marginTop: 10, width: '100%', padding: 12, borderRadius: 12, border: '1px dashed var(--border)', background: 'none', fontWeight: 700, fontSize: 13, color: 'var(--u-good)' }}>
        + Add section
      </button>
      <button type="button" onClick={onCancel} className="btn btn--amber btn--block" style={{ marginTop: 10 }}>
        Done
      </button>
    </Sheet>
  );
}
