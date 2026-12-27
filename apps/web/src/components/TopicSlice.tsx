import { Fragment, useEffect, useRef, useState } from 'react';
import { ChevronRight, Check, Pencil } from 'lucide-react';
import type { Topic } from '../types/note';
import { ContentBlockView } from './ContentBlock';
import { MiniCheck } from './MiniCheck';
import { SectionCheck } from './SectionCheck';
import { RecallDeck } from './RecallDeck';
import { MathPlain } from './MathText';
import { hasFigure } from '../lib/noteGaps';

// Story beat: each block rises in the first time it scrolls into view,
// so a topic reads like chapters unfolding, not a wall of text.
function Beat({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      el.classList.add('in');
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) {
            el.classList.add('in');
            io.disconnect();
          }
        });
      },
      { threshold: 0.06 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className="beat">
      {children}
    </div>
  );
}

// Sections (Contributor Studio handoff, approved 2 Dec): a long topic is one
// long scroll, so students get it a section (subtopic 1.1, 1.2…) at a time.
// Each section ends in a "Continue" step to the next, and the marker under the
// title says which section they're on. Sections already opened stay open, and
// how far they got is kept per device, so coming back doesn't start over.
// Recall cards and the pulse check come after the last section. `stepped` is
// off for previews, older versions and print, which show everything.
const sectionsKey = (k: string) => `unify:sections:${k}`;
function readShown(k: string | undefined): number {
  if (!k) return 1;
  try {
    return Math.max(1, Number(localStorage.getItem(sectionsKey(k))) || 1);
  } catch {
    return 1;
  }
}

type Block = Topic['subtopics'][number]['content'][number];

// Student screens (5.1s): running text sits in white cards; definitions,
// analogies, figures and worked examples stand on their own between them.
const STANDALONE = new Set<Block['type']>(['insight', 'analogy', 'diagram', 'workedExample', 'table']);
function runs(blocks: Block[]): { card: boolean; start: number; blocks: Block[] }[] {
  const out: { card: boolean; start: number; blocks: Block[] }[] = [];
  blocks.forEach((b, i) => {
    const card = !STANDALONE.has(b.type);
    const last = out[out.length - 1];
    if (card && last && last.card) last.blocks.push(b);
    else out.push({ card, start: i, blocks: [b] });
  });
  return out;
}

// onEditBlock (Studio Review only): every block becomes tappable and opens
// that one block for editing. Students never get it.
export function TopicSlice({ topic, stepped = false, storeKey, onAllShown, onEditBlock, onHoldBlock, onAddBlock, review = false }: { topic: Topic; stepped?: boolean; storeKey?: string; onAllShown?: (all: boolean) => void; onEditBlock?: (subIndex: number, blockIndex: number) => void; /** Studio review (handoff 6.5): hold a block, or tap its ⋯, for block options. */ onHoldBlock?: (subIndex: number, blockIndex: number) => void; /** Studio review: a + after each block inserts a new one there. */ onAddBlock?: (subIndex: number, index: number) => void; /** Studio review: content only; the review page shows its own checks. */ review?: boolean }) {
  // Long press (500 ms) opens block options instead of the editor.
  const hold = useRef<{ t: number | null; fired: boolean; x: number; y: number }>({ t: null, fired: false, x: 0, y: 0 });
  const holdStart = (si: number, i: number, e: React.PointerEvent) => {
    if (!onHoldBlock || e.button > 0) return;
    hold.current.fired = false;
    hold.current.x = e.clientX;
    hold.current.y = e.clientY;
    if (hold.current.t) window.clearTimeout(hold.current.t);
    hold.current.t = window.setTimeout(() => { hold.current.fired = true; hold.current.t = null; onHoldBlock(si, i); }, 500);
  };
  const holdMove = (e: React.PointerEvent) => {
    if (hold.current.t && Math.hypot(e.clientX - hold.current.x, e.clientY - hold.current.y) > 8) { window.clearTimeout(hold.current.t); hold.current.t = null; }
  };
  const holdEnd = () => { if (hold.current.t) { window.clearTimeout(hold.current.t); hold.current.t = null; } };
  const total = topic.subtopics.length;
  const stepping = stepped && total > 1;
  const [shown, setShown] = useState(() => (stepping ? Math.min(readShown(storeKey), total) : total));
  useEffect(() => {
    setShown(stepping ? Math.min(readShown(storeKey), total) : total);
  }, [storeKey, stepping, total]);
  const allShown = shown >= total;
  useEffect(() => {
    onAllShown?.(allShown);
  }, [allShown, onAllShown]);
  const openNext = () => {
    const next = Math.min(shown + 1, total);
    setShown(next);
    if (storeKey) {
      try {
        localStorage.setItem(sectionsKey(storeKey), String(next));
      } catch {
        // private mode: progress just isn't remembered
      }
    }
    // Land on the new section's heading, below the reader's top bar.
    const id = `sec-${topic.number}-${topic.subtopics[next - 1]?.number}`;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const el = document.getElementById(id);
        if (el) window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - 80), behavior: 'smooth' });
      })
    );
  };
  // Number diagram blocks per topic so figures read "Fig 1.1, Fig 1.2…".
  let figSeen = 0;
  const figFor = (b: Block): string | undefined => {
    if (b.type !== 'diagram') return undefined;
    figSeen += 1;
    return `${topic.number}.${figSeen}`;
  };
  const addAfter = (si: number, i: number) =>
    onAddBlock ? (
      <button type="button" className="rv-add" onClick={() => onAddBlock(si, i + 1)} aria-label="Add a block here">+</button>
    ) : null;
  const renderBlock = (b: Block, si: number, i: number) => (
    <Fragment key={i}>
      {renderBlockBody(b, si, i)}
      {addAfter(si, i)}
    </Fragment>
  );
  const renderBlockBody = (b: Block, si: number, i: number) =>
    onEditBlock ? (
      <div
        key={i}
        className="tap-edit"
        role="button"
        tabIndex={0}
        aria-label={`Edit this ${b.type === 'paragraph' ? 'text' : b.type === 'workedExample' ? 'worked example' : b.type} block`}
        onClick={() => { if (hold.current.fired) { hold.current.fired = false; return; } onEditBlock(si, i); }}
        onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onEditBlock(si, i); } }}
        onPointerDown={(e) => holdStart(si, i, e)}
        onPointerMove={holdMove}
        onPointerUp={holdEnd}
        onPointerCancel={holdEnd}
        onPointerLeave={holdEnd}
        onContextMenu={onHoldBlock ? (e) => { e.preventDefault(); holdEnd(); onHoldBlock(si, i); } : undefined}
      >
        <ContentBlockView block={b} fig={figFor(b)} />
        {review && b.type === 'diagram' && (
          <span className="rv-blockstat">
            {hasFigure(b) ? <><span className="ok">Image added</span><span>Replace</span></> : <><span className="todo">Needs image</span><span>Add image</span></>}
          </span>
        )}
        {review && b.type === 'formula' && b.confirmed && (
          <span className="rv-blockstat"><span className="ok">✓ Confirmed</span></span>
        )}
        <span className="tap-edit-pen" aria-hidden="true"><Pencil size={11} /> Edit</span>
        {onHoldBlock && (
          <button
            type="button"
            className="tap-edit-more"
            aria-label="Block options"
            onClick={(e) => { e.stopPropagation(); onHoldBlock(si, i); }}
            onPointerDown={(e) => e.stopPropagation()}
          >⋯</button>
        )}
      </div>
    ) : (
      <ContentBlockView key={i} block={b} fig={figFor(b)} />
    );
  const visible = topic.subtopics.slice(0, shown);
  const next = topic.subtopics[shown];
  return (
    <div className="note-page">
      <div className="section-label">Topic {topic.number}</div>
      <div className="section-title">
        <MathPlain text={topic.title} />
      </div>
      {stepping && (
        <div role="status" aria-label={`${shown} of ${total} parts open`} style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '4px 0 12px', fontSize: 12, fontWeight: 700, color: 'var(--text2)' }}>
          <span>{Math.min(shown, total)} of {total} parts</span>
          <span aria-hidden="true" style={{ display: 'flex', gap: 4, flex: 1 }}>
            {topic.subtopics.map((s, i) => (
              <span key={s.number} style={{ flex: 1, maxWidth: 28, height: 4, borderRadius: 2, background: i < shown ? 'var(--u-good)' : 'var(--border)' }} />
            ))}
          </span>
        </div>
      )}
      {visible.map((sub, si) => (
        <Beat key={sub.number}>
          <div className="subtopic-heading" id={`sec-${topic.number}-${sub.number}`}>
            <span className="subtopic-num">{sub.number}</span>
            <h3>
              <MathPlain text={sub.title} />
            </h3>
          </div>
          {(() => {
            // Pulse check (note rules, Dec 2026): in the middle of the subtopic,
            // after the 3rd content card, or after the 1st when it is short.
            const rs = runs(sub.content);
            const at = rs.length >= 3 ? 2 : 0;
            const pulse = !review && sub.miniCheck?.questions?.length > 0 && (
              <MiniCheck questions={sub.miniCheck.questions} subTitle={sub.title} topicNum={topic.number} subAbbr={sub.abbr} />
            );
            return (
              <>
                {rs.map((run, ri) => (
                  <Fragment key={run.start}>
                    {run.card ? (
                      <div className="topic-card">
                        {run.blocks.map((b, k) => renderBlock(b, si, run.start + k))}
                      </div>
                    ) : (
                      <div className="topic-standalone">
                        {renderBlock(run.blocks[0], si, run.start)}
                      </div>
                    )}
                    {ri === at && pulse}
                  </Fragment>
                ))}
                {!rs.length && pulse}
              </>
            );
          })()}
        </Beat>
      ))}
      {next && (
        // The break between sections: what's done, what's next, one button.
        <div className="g-in" style={{ marginTop: 20, padding: 14, borderRadius: 14, background: 'var(--surface)', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13, fontWeight: 700, color: 'var(--u-good)' }}>
            <Check size={14} /> {topic.subtopics[shown - 1]?.number} done
          </div>
          <div style={{ fontSize: 14, color: 'var(--text2)' }}>
            Next: <b style={{ color: 'var(--text)' }}>{next.number} <MathPlain text={next.title} inline /></b>
          </div>
          <button className="beat-next" onClick={openNext} style={{ justifyContent: 'center' }}>
            Continue <ChevronRight size={16} />
          </button>
        </div>
      )}
      {!review && allShown && topic.activeRecall && topic.activeRecall.length > 0 && (
        <Beat>
          <RecallDeck items={topic.activeRecall} />
        </Beat>
      )}
      {!review && allShown && topic.pulseCheck && (
        <Beat>
          <SectionCheck questions={topic.pulseCheck.questions} idBase={`sc-${topic.number}`} />
        </Beat>
      )}
    </div>
  );
}

