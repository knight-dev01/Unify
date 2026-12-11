import { ContentBlockView } from '../../../components/ContentBlock';
import { MathPlain, MathText } from '../../../components/MathText';
import type { UnifyNote } from '../../../types/note';
import type { SectionInfo } from './model';

// 5.1–5.3 section page (edit view): the section's content read-only, an Edit
// jump into the full editor, and its own Section check to Keep through.
export function ReviewSection({
  note,
  section,
  index,
  total,
  kept,
  ready,
  onKeep,
  onEditTopic,
  onOpenCheck,
  onMarkReviewed,
  onTapBlock,
  onAddBlock,
}: {
  note: UnifyNote;
  section: SectionInfo;
  index: number;
  total: number;
  kept: Record<string, boolean>;
  ready: boolean;
  onKeep: (key: string) => void;
  onEditTopic: () => void;
  onOpenCheck: (ti: number, si: number, qi: number) => void;
  onMarkReviewed: () => void;
  onTapBlock: (ti: number, si: number, bi: number) => void;
  onAddBlock: (ti: number, si: number, index: number) => void;
}) {
  const topic = note.topics[section.ti];
  const nums = topic.subtopics.map((s) => s.number).filter(Boolean);
  const range = nums.length ? `${nums[0]} – ${nums[nums.length - 1]}` : `Topic ${topic.number}`;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="t-13" style={{ fontWeight: 800, letterSpacing: 1, color: 'var(--text2)', marginTop: 8 }}>
        SECTION {index + 1} OF {total} · {range}
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <h2 style={{ fontFamily: 'var(--fd)', fontWeight: 800, fontSize: 20, margin: 0, flex: 1 }}>
          Topic {topic.number} · {topic.title || '(untitled)'}
        </h2>
        <button
          type="button"
          onClick={onEditTopic}
          style={{ padding: '8px 14px', borderRadius: 9999, border: '1px solid var(--border)', background: 'var(--surface)', fontWeight: 700, fontSize: 12 }}
        >
          Edit
        </button>
      </div>
      {topic.subtopics.map((s, si) => (
        <section key={`${section.ti}:${si}`} style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 14 }}>
          <div className="t-13" style={{ fontWeight: 800, color: 'var(--u-good)' }}>{s.number} · {s.title}</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 8 }}>
            {s.content.map((b, bi) => (
              <div key={bi}>
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => onTapBlock(section.ti, si, bi)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onTapBlock(section.ti, si, bi); } }}
                  aria-label={`Edit ${b.type} block ${bi + 1}`}
                  style={{ borderRadius: 10, padding: 6, margin: '0 -6px', cursor: 'pointer' }}
                >
                  <ContentBlockView key={bi} block={b} fig={bi + 1} />
                </div>
                <button
                  type="button"
                  onClick={() => onAddBlock(section.ti, si, bi + 1)}
                  aria-label="Add a block here"
                  style={{ width: '100%', padding: 4, background: 'none', border: 'none', color: 'var(--text3)', fontSize: 16, lineHeight: 1 }}
                >
                  +
                </button>
              </div>
            ))}
          </div>
        </section>
      ))}
      <div style={{ background: 'var(--surface)', border: '1px solid var(--u-good)', borderRadius: 12, padding: 14 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
          <b style={{ flex: 1, fontSize: 14 }}>Section check</b>
          <span className="t-12 muted">{section.checks.length} question{section.checks.length === 1 ? '' : 's'}</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
          {section.checks.map((c, i) => {
            const q = c.q;
            const isKept = !!kept[c.key];
            return (
              <div key={c.key} style={{ background: isKept ? 'var(--u-good-tint)' : 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 10, padding: 10 }}>
                <div style={{ fontSize: 13, fontWeight: 700 }}><MathPlain text={`${i + 1}. ${q.question}`} inline /></div>
                {q.type === 'mcq' && (
                  <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {q.options.map((o, oi) => (
                      <div key={oi} style={{ fontSize: 13, padding: '6px 8px', borderRadius: 8, background: oi === q.correctIndex ? 'var(--u-green)' : 'var(--surface)', color: oi === q.correctIndex ? '#0a0a0a' : 'var(--text)' }}>
                        {String.fromCharCode(65 + oi)}. {o}{oi === q.correctIndex ? ' ✓' : ''}
                      </div>
                    ))}
                  </div>
                )}
                {q.type === 'fitb' && <div className="t-13 muted" style={{ marginTop: 4 }}>Answer: {(q.acceptedAnswers || []).join(' / ')}</div>}
                {q.type === 'reveal' && <div className="t-13" style={{ marginTop: 4 }}><MathText html={q.answer} /></div>}
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <button
                    type="button"
                    onClick={() => onKeep(c.key)}
                    style={{ flex: 1, padding: 8, borderRadius: 9999, border: 'none', background: isKept ? 'var(--u-green)' : 'var(--surface)', color: isKept ? '#0a0a0a' : 'var(--text)', fontWeight: 800, fontSize: 12 }}
                  >
                    {isKept ? 'Kept ✓' : 'Keep'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenCheck(section.ti, c.si, c.qi)}
                    style={{ flex: 1, padding: 8, borderRadius: 9999, border: '1px solid var(--border)', background: 'var(--surface)', fontWeight: 700, fontSize: 12 }}
                  >
                    Edit
                  </button>
                </div>
              </div>
            );
          })}
          {!section.checks.length && (
            <div className="t-13 muted">No checks in this section yet — add them in the editor, or mark it reviewed.</div>
          )}
        </div>
        {!ready && (
          <button type="button" onClick={onMarkReviewed} style={{ marginTop: 10, width: '100%', padding: 10, borderRadius: 10, border: '1px dashed var(--border)', background: 'none', fontWeight: 700, fontSize: 13, color: 'var(--u-good)' }}>
            {section.checks.length ? 'Mark section reviewed anyway' : 'Mark section reviewed'}
          </button>
        )}
        {ready && <div className="t-13" style={{ marginTop: 10, fontWeight: 800, color: 'var(--u-good)' }}>Ready ✓</div>}
      </div>
    </div>
  );
}
