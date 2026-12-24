import { useRef, useState } from 'react';
import { MathPlain } from '../../../components/MathText';
import type { ContentBlock, Topic, UnifyNote } from '../../../types/note';
import { EditPage } from './Sheet';
import { renumberSubtopics } from './blocks';

// 6.6 split the week into sections: rename a section, drag a subtopic by its
// dots into another section, add a section (up to 4, the developer guide's
// rule), then Save sections. Works on a copy until Save.
export const MAX_SECTIONS = 4;

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function partSummary(content: ContentBlock[]): string {
  const ex = content.filter((b) => b.type === 'workedExample').length;
  const dia = content.filter((b) => b.type === 'diagram').length;
  const f = content.filter((b) => b.type === 'formula').length;
  const rest = content.length - ex;
  const bits = [
    rest || !ex ? count(rest, 'block') : '',
    ex ? count(ex, 'example') : '',
    dia ? count(dia, 'diagram') : '',
    f ? count(f, 'formula') : '',
  ].filter(Boolean);
  return bits.join(' · ');
}

const words = (t: Topic) =>
  JSON.stringify(t.subtopics.map((s) => s.content))
    .replace(/<[^>]+>|\\[a-z]+|[{}[\]",:]/gi, ' ')
    .split(/\s+/).filter((w) => w.length > 1).length;

function topicQuestions(t: Topic): number {
  return t.pulseCheck?.questions.length || t.subtopics.reduce((n, s) => n + (s.miniCheck?.questions.length || 0), 0);
}

function minutes(t: Topic): number {
  const figs = t.subtopics.reduce((n, s) => n + s.content.filter((b) => b.type === 'diagram' || b.type === 'workedExample').length, 0);
  return Math.max(1, Math.round(words(t) / 200 + figs * 0.5 + topicQuestions(t) * 0.5));
}

export function SectionsPage({ note, onSave, onCancel }: { note: UnifyNote; onSave: (n: UnifyNote) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState<UnifyNote>(note);
  const [renaming, setRenaming] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ ti: number; si: number } | null>(null);
  const [over, setOver] = useState<{ ti: number; si: number } | null>(null);
  const dragRef = useRef<{ ti: number; si: number } | null>(null);

  const move = (from: { ti: number; si: number }, to: { ti: number; si: number }) => {
    setDraft((n) => {
      const moving = n.topics[from.ti]?.subtopics[from.si];
      if (!moving) return n;
      let topics = n.topics.map((t, x) => (x === from.ti ? { ...t, subtopics: t.subtopics.filter((_, y) => y !== from.si) } : t));
      let at = to.si;
      if (from.ti === to.ti && from.si < to.si) at -= 1;
      topics = topics.map((t, x) => (x === to.ti ? { ...t, subtopics: [...t.subtopics.slice(0, at), moving, ...t.subtopics.slice(at)] } : t));
      return renumberSubtopics({ ...n, topics });
    });
  };

  // Pointer drag by the dots: the drop target is the row (before it) or the
  // section card (its end) under the finger.
  const targetAt = (x: number, y: number): { ti: number; si: number } | null => {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const row = el?.closest('[data-row]') as HTMLElement | null;
    if (row) { const [ti, si] = row.dataset.row!.split(':').map(Number); return { ti, si }; }
    const sec = el?.closest('[data-sec]') as HTMLElement | null;
    if (sec) { const ti = Number(sec.dataset.sec); return { ti, si: draft.topics[ti]?.subtopics.length ?? 0 }; }
    return null;
  };
  const down = (ti: number, si: number, e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { ti, si };
    setDrag({ ti, si });
  };
  const moveP = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    setOver(targetAt(e.clientX, e.clientY));
  };
  const up = (e: React.PointerEvent) => {
    const from = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    setOver(null);
    if (!from) return;
    const to = targetAt(e.clientX, e.clientY);
    if (to && !(to.ti === from.ti && (to.si === from.si || to.si === from.si + 1))) move(from, to);
  };

  const n = draft.topics.length;
  const full = n >= MAX_SECTIONS;
  const save = () => {
    // Drop sections left empty, then number sections in order.
    const kept = draft.topics.filter((t) => t.subtopics.length);
    const renumbered = kept.map((t, i) => ({
      ...t,
      number: i + 1,
      ...(t.pulseCheck ? { pulseCheck: { ...t.pulseCheck, number: i + 1 } } : {}),
    }));
    onSave(renumberSubtopics({ ...draft, topics: renumbered }));
  };

  return (
    <EditPage title="Sections" sub={`${note.course} · Week ${note.week}`} onBack={onCancel}>
      <div className="ed-takenote">
        <b>TAKE NOTE</b>
        Use 2 sections most weeks, never more than {MAX_SECTIONS}. Start a new section at a topic change, or when one section has a lot of diagrams, formulas or worked examples.
      </div>
      {draft.topics.map((t, ti) => {
        const qs = topicQuestions(t);
        return (
          <section key={ti} className={`ed-card${over && over.ti === ti && over.si === t.subtopics.length ? ' drop' : ''}`} data-sec={ti}>
            <div className="ed-row-head" style={{ alignItems: 'flex-start' }}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="ed-sec-k">Section {ti + 1}</div>
                <div className="ed-sec-t">
                  {renaming === ti ? (
                    <input
                      autoFocus
                      value={t.title}
                      onChange={(e) => setDraft({ ...draft, topics: draft.topics.map((x, i) => (i === ti ? { ...x, title: e.target.value } : x)) })}
                      onBlur={() => setRenaming(null)}
                      onKeyDown={(e) => { if (e.key === 'Enter') setRenaming(null); }}
                      aria-label={`Section ${ti + 1} name`}
                    />
                  ) : (
                    <MathPlain text={t.title || `Section ${ti + 1}`} inline />
                  )}
                </div>
              </div>
              <button type="button" className="ed-addlink" style={{ color: 'var(--text2)', marginTop: 12 }} onClick={() => setRenaming(renaming === ti ? null : ti)}>
                {renaming === ti ? 'Done' : 'Rename'}
              </button>
            </div>
            {t.subtopics.map((s, si) => (
              <div
                key={`${s.number}-${si}`}
                data-row={`${ti}:${si}`}
                className={`ed-sub-row${drag && drag.ti === ti && drag.si === si ? ' dragging' : ''}${over && over.ti === ti && over.si === si ? ' drop' : ''}`}
              >
                <button
                  type="button"
                  className="ed-dots"
                  aria-label={`Move ${s.number} ${s.title}. Drag, or use the arrow keys to move it to another section.`}
                  onPointerDown={(e) => down(ti, si, e)}
                  onPointerMove={moveP}
                  onPointerUp={up}
                  onPointerCancel={() => { dragRef.current = null; setDrag(null); setOver(null); }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowUp' && ti > 0) { e.preventDefault(); move({ ti, si }, { ti: ti - 1, si: draft.topics[ti - 1].subtopics.length }); }
                    if (e.key === 'ArrowDown' && ti < n - 1) { e.preventDefault(); move({ ti, si }, { ti: ti + 1, si: 0 }); }
                  }}
                >⋮⋮</button>
                <div style={{ minWidth: 0 }}>
                  <b>{s.number}&nbsp; <MathPlain text={s.title || '(untitled)'} inline /></b>
                  <small>{partSummary(s.content) || 'Empty'}</small>
                </div>
              </div>
            ))}
            {!t.subtopics.length && <div className="ed-sub" style={{ padding: '12px 0' }}>Drag a subtopic here. An empty section is removed when you save.</div>}
            <div className="ed-sub">~{minutes(t)} min · {count(qs, 'question')}</div>
          </section>
        );
      })}
      <button
        type="button"
        className="ed-addsec"
        disabled={full}
        onClick={() => setDraft({ ...draft, topics: [...draft.topics, { number: n + 1, title: `Section ${n + 1}`, abbr: '', subtopics: [] }] })}
      >
        + Add section{full ? `  ·  maximum reached (${MAX_SECTIONS})` : ''}
      </button>
      <p className="ed-sub" style={{ margin: 0, fontWeight: 400 }}>Drag a subtopic by ⋮⋮ to move it into another section.</p>
      <div className="ed-actions">
        <button type="button" className="ed-btn ed-btn--white" onClick={onCancel}>Cancel</button>
        <button type="button" className="ed-btn ed-btn--amber" onClick={save} disabled={!draft.topics.some((t) => t.subtopics.length)}>Save sections</button>
      </div>
    </EditPage>
  );
}
