import { useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ArrowRight } from 'lucide-react';
import '../../styles/studio-handoff.css';

// Compose sub-screens from the 24 Dec 2026 handoff: 3a0 (copy the prompt),
// 3a (paste), 3b (upload photos) and the problem screens ER1–ER3.

export const MAX_PASTE = 60000;
export const MAX_PAGES = 20;

function BackLink({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="sh-backlink" onClick={onClick}>
      <ChevronLeft size={20} aria-hidden="true" /> Back
    </button>
  );
}

/* ================================ 3a0 ================================ */

export function PromptScreen({ copied, onCopy, onPaste, onPhotos, onBack }: { copied: boolean; onCopy: () => void; onPaste: () => void; onPhotos: () => void; onBack: () => void }) {
  // The screen shows the design's short summary; Copy prompt copies the whole prompt.
  return (
    <div className="sh">
      <div className="sh-head">
        <button type="button" className="sh-backbtn" aria-label="Back" onClick={onBack}><ChevronLeft size={20} aria-hidden="true" /></button>
        <div className="sh-head-text">
          <small>Step 1 of 2</small>
          <b>Add week notes</b>
        </div>
      </div>
      <div className="sh-steps" aria-hidden="true"><span className="on" /><span /><span /></div>
      <h1 className="sh-h1 sh-h1--24">Copy the prompt</h1>
      <p className="sh-body16">Take it to Claude or ChatGPT with the lecturer’s notes (PDF, Word file or photos). For long files, send 10–15 pages at a time.</p>
      <div className="sh-prompt">
        <div className="sh-prompt-label">PROMPT</div>
        <p className="sh-prompt-text">You are preparing a university engineering lecture for Unify Learn… Your only job is FAITHFUL EXTRACTION: turn the attached material into clean, structured text. Keep headings, write formulas in LaTeX, and add a [DIAGRAM] block wherever a diagram belongs… (the full prompt is copied)</p>
      </div>
      <button type="button" className="sh-pill sh-pill--amber" onClick={onCopy}>{copied ? 'Copied ✓' : 'Copy prompt'}</button>
      <div className="sh-box">
        <div className="sh-box-title">Before you paste</div>
        <div className="sh-tick">Read the Extraction Notes at the end of the result</div>
        <div className="sh-tick">Fix anything marked [UNCLEAR]</div>
        <div className="sh-tick">Every diagram has a [DIAGRAM] block</div>
      </div>
      <button type="button" className="sh-pill sh-pill--ghost" onClick={onPaste}>I have the result · Paste it</button>
      <button type="button" className="sh-greenlink" onClick={onPhotos}>No AI app? Upload photos of the notes instead</button>
    </div>
  );
}

/* ================================ 3a ================================ */

const PASTE_EXAMPLE = `## Definition of a system
An **engineering system** is a collection of interconnected elements that interact to achieve a designed purpose.

- Input
- Internal characteristics
- Output

[DIAGRAM 1: Water tank with inflow qi(t), outflow qo(t), level h(t)]

## State variables
State variables are the **minimum set** of independent internal variables.

[EQUATION: ẋ(t) = Ax(t) + Bu(t)]

[QUESTION: What are the state variables of a DC motor?]`;

export function PasteScreen({ eyebrow, value, onChange, onBuild, onBack, fromPhotos, busy }: { eyebrow: string; value: string; onChange: (v: string) => void; onBuild: () => void; onBack: () => void; fromPhotos: boolean; busy: boolean }) {
  return (
    <div className="sh">
      <BackLink onClick={onBack} />
      <div className="sh-title">
        <div className="sh-eyebrow">{eyebrow}</div>
        <h1 className="sh-h1">Paste your notes.</h1>
        <p className="sh-body12">Paste the notes your AI app gave you. Unify Learn finds the headings, lists, diagrams, equations and questions.</p>
      </div>
      {fromPhotos && <div className="sh-card-meta">Read from your photos. Check the text against the pages and fix any [unclear] words before you build.</div>}
      <textarea
        className="sh-area"
        aria-label="Your notes"
        value={value}
        onChange={(e) => onChange(e.target.value.slice(0, 300000))}
        placeholder={PASTE_EXAMPLE}
      />
      <p className="sh-limit">
        <span className="sh-dot" aria-hidden="true" />
        <span>
          Up to 60,000 characters · long notes are split into sections automatically
          {value.length > 0 && ` · ${value.length.toLocaleString()} now`}
          {value.length > MAX_PASTE && ' (too long for notes; only AI JSON this long can be imported)'}
        </span>
      </p>
      <button type="button" className="sh-btn sh-btn--yellow" style={{ width: '100%', minHeight: 56 }} onClick={onBuild} disabled={busy}>
        Build my note <ArrowRight size={18} aria-hidden="true" />
      </button>
      <div className="sh-foot" style={{ color: 'var(--text3)' }}>You’ve read and understood these notes. You’ll confirm that before publishing.</div>
    </div>
  );
}

/* ================================ 3b ================================ */

export type PhotoPage = { id: string; file: File; url: string; status: 'reading' | 'read' | 'blurry'; text: string; reason: string };

export function PhotosScreen({
  eyebrow,
  pages,
  onAdd,
  onReplace,
  onRemove,
  onMove,
  onRead,
  onBack,
}: {
  eyebrow: string;
  pages: PhotoPage[];
  onAdd: (files: File[]) => void;
  onReplace: (id: string, file: File) => void;
  onRemove: (id: string) => void;
  onMove: (from: number, to: number) => void;
  onRead: () => void;
  onBack: () => void;
}) {
  const addRef = useRef<HTMLInputElement>(null);
  const replaceRef = useRef<HTMLInputElement>(null);
  const replacing = useRef<string | null>(null);
  // Hold and drag to reorder (works with touch, mouse and pen).
  const [drag, setDrag] = useState<number | null>(null);
  const hold = useRef<number | null>(null);
  const reading = pages.some((p) => p.status === 'reading');
  const pick = (files: FileList | null) => {
    const list = Array.from(files || []).filter((f) => /^image\/(jpeg|png|webp)$/.test(f.type));
    if (list.length) onAdd(list);
  };
  const targetIndex = (x: number, y: number): number | null => {
    const el = document.elementFromPoint(x, y)?.closest('[data-page-index]') as HTMLElement | null;
    return el ? Number(el.dataset.pageIndex) : null;
  };
  return (
    <div className="sh">
      <BackLink onClick={onBack} />
      <div className="sh-title">
        <div className="sh-eyebrow">{eyebrow}</div>
        <h1 className="sh-h1">Upload photos.</h1>
        <p className="sh-body12">Upload photos of the lecturer’s notes from your gallery, one page per photo. Unify Learn reads them and keeps every diagram exactly as drawn.</p>
      </div>
      <input ref={addRef} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />
      <input
        ref={replaceRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f && replacing.current) onReplace(replacing.current, f);
          replacing.current = null;
        }}
      />
      <div className="sh-drop">
        <span className="sh-drop-ico" aria-hidden="true">🖼️</span>
        <span className="sh-body12" style={{ fontSize: 14, lineHeight: '20px' }}>Pick clear photos of the pages · one page per photo</span>
        <button type="button" className="sh-darkbtn" onClick={() => addRef.current?.click()} disabled={pages.length >= MAX_PAGES}>Choose from gallery</button>
      </div>
      {pages.length > 0 && (
        <>
          <div className="sh-pages-head">
            <b>Your pages · {pages.length}</b>
            <span>Hold and drag to reorder</span>
          </div>
          <div className="sh-pages">
            {pages.map((p, i) => (
              <div
                key={p.id}
                data-page-index={i}
                className={`sh-page${drag === i ? ' is-drag' : ''}${p.status === 'blurry' ? ' is-bad' : ''}`}
                onPointerDown={(e) => {
                  if ((e.target as HTMLElement).closest('button')) return;
                  const id = window.setTimeout(() => setDrag(i), 280);
                  hold.current = id;
                }}
                onPointerMove={(e) => {
                  if (drag === null) return;
                  const t = targetIndex(e.clientX, e.clientY);
                  if (t !== null && t !== drag) {
                    onMove(drag, t);
                    setDrag(t);
                  }
                }}
                onPointerUp={() => { if (hold.current) window.clearTimeout(hold.current); setDrag(null); }}
                onPointerCancel={() => { if (hold.current) window.clearTimeout(hold.current); setDrag(null); }}
              >
                <img src={p.url} alt={`Page ${i + 1}`} draggable={false} />
                <button type="button" className="sh-page-x" aria-label={`Remove page ${i + 1}`} onClick={() => onRemove(p.id)}>×</button>
                {p.status === 'read' && <span className="sh-page-label ok">✓ Page {i + 1}</span>}
                {p.status === 'reading' && <span className="sh-page-label">Reading…</span>}
                {p.status === 'blurry' && (
                  <button type="button" className="sh-page-label bad" title={p.reason} onClick={() => { replacing.current = p.id; replaceRef.current?.click(); }}>
                    Blurry · replace
                  </button>
                )}
              </div>
            ))}
            {pages.length < MAX_PAGES && (
              <button type="button" className="sh-addpage" onClick={() => addRef.current?.click()}>
                <b aria-hidden="true">+</b>
                <span>Add page</span>
              </button>
            )}
          </div>
        </>
      )}
      <p className="sh-limit"><span className="sh-dot" aria-hidden="true" /><span>Up to 20 pages · diagrams are cropped, never redrawn</span></p>
      <button type="button" className="sh-btn sh-btn--yellow" style={{ width: '100%', minHeight: 56 }} disabled={!pages.length || reading} onClick={onRead}>
        {reading ? 'Reading your pages…' : <>Read my pages <ArrowRight size={18} aria-hidden="true" /></>}
      </button>
      <div className="sh-foot" style={{ color: 'var(--text3)' }}>You’ve read and understood these notes. You’ll confirm that before publishing.</div>
    </div>
  );
}

/* ============================== ER1–ER3 ============================== */

export function ProblemScreen({
  art,
  title,
  body,
  rows,
  primary,
  secondary,
  link,
}: {
  art: 'peeking' | 'resting';
  title: string;
  body: ReactNode;
  rows: { label: string; tag: string; tone: 'good' | 'bad' | 'warn' | 'quiet' }[];
  primary: { label: string; onClick: () => void; busy?: boolean };
  secondary: { label: string; onClick: () => void };
  link?: { label: string; onClick: () => void };
}) {
  const tone = (t: string) => (t === 'good' ? 'var(--u-good)' : t === 'bad' ? 'var(--u-red)' : t === 'warn' ? 'var(--u-warn-ink)' : 'var(--text2)');
  return (
    <div className="sh" style={{ alignItems: 'stretch', textAlign: 'center' }}>
      <img src={`/boxboy/handoff-${art}.webp`} alt="" width={art === 'peeking' ? 220 : 200} style={{ alignSelf: 'center', height: 'auto', maxWidth: '70%' }} />
      <h1 className="sh-h1 sh-h1--24">{title}</h1>
      <p className="sh-body12">{body}</p>
      <div className="sh-box" style={{ gap: 0, padding: 0 }}>
        {rows.map((r, i) => (
          <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '12px 16px', borderTop: i ? '1px solid var(--border)' : 'none' }}>
            <span style={{ fontSize: 14, lineHeight: 1.45, fontWeight: 600 }}>{r.label}</span>
            <span style={{ fontSize: 11, lineHeight: 1.45, fontWeight: 700, color: tone(r.tone) }}>{r.tag}</span>
          </div>
        ))}
      </div>
      <button type="button" className="sh-btn sh-btn--yellow" style={{ minHeight: 52, fontSize: 15 }} onClick={primary.onClick} disabled={primary.busy}>{primary.label}</button>
      <button type="button" className="sh-btn sh-btn--white" style={{ minHeight: 52, fontSize: 15 }} onClick={secondary.onClick}>{secondary.label}</button>
      {link && <button type="button" className="sh-greenlink" style={{ textAlign: 'center' }} onClick={link.onClick}>{link.label}</button>}
    </div>
  );
}

/** "Pages 1, 2, 4, 5" */
export function pageList(nums: number[]): string {
  return nums.length === 1 ? `Page ${nums[0]}` : `Pages ${nums.join(', ')}`;
}
