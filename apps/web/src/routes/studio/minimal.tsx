import type { ReactNode } from 'react';
import { Check, ChevronLeft, ArrowRight, Copy, ImagePlus } from 'lucide-react';
import Formula from '../../components/Formula';
import type { ContentBlock, UnifyNote } from '../../types/note';
import { hasFigure } from '../../lib/noteGaps';

// Derived views over a built note for the minimal found/diagrams screens.
export type SectionItem = { key: string; num: string; title: string };
export type EquationItem = { key: string; label: string; equation: string };
export type FigItem = {
  key: string;
  n: number;
  topicLabel: string;
  caption: string;
  desc: string;
  hasFigure: boolean;
  imageUrl: string | null;
  ti: number;
  si: number;
  bi: number;
};

export function deriveSections(note: UnifyNote): SectionItem[] {
  const out: SectionItem[] = [];
  note.topics.forEach((t, ti) => {
    t.subtopics.forEach((s, si) => {
      out.push({ key: `${ti}:${si}`, num: s.number || `${ti + 1}.${si + 1}`, title: s.title || `Part ${s.number}` });
    });
  });
  return out;
}

export function deriveEquations(note: UnifyNote): EquationItem[] {
  const out: EquationItem[] = [];
  note.topics.forEach((t, ti) => {
    t.subtopics.forEach((s, si) => {
      s.content.forEach((b, bi) => {
        if (b.type === 'formula' && b.equation.trim()) {
          out.push({ key: `${ti}:${si}:${bi}`, label: b.label || `Equation ${out.length + 1}`, equation: b.equation });
        }
      });
    });
  });
  return out;
}

function diagramImage(b: Extract<ContentBlock, { type: 'diagram' }>): string | null {
  if (b.mode === 'shapes') return null; // drawn shapes render in-reader; nothing to upload
  if (b.mode === 'code') return null;
  return b.imageRef || null;
}

export function deriveDiagrams(note: UnifyNote): FigItem[] {
  const out: FigItem[] = [];
  note.topics.forEach((t, ti) => {
    t.subtopics.forEach((s, si) => {
      s.content.forEach((b, bi) => {
        if (b.type !== 'diagram') return;
        out.push({
          key: `${ti}:${si}:${bi}`,
          n: out.length + 1,
          topicLabel: `Topic ${t.number}`,
          caption: b.caption || `Figure ${out.length + 1}`,
          desc: b.description || '',
          hasFigure: hasFigure(b),
          imageUrl: diagramImage(b),
          ti: ti,
          si: si,
          bi: bi,
        });
      });
    });
  });
  return out;
}

export function buildDiagramPrompt(note: UnifyNote): string {
  const figs = deriveDiagrams(note).filter((f) => !f.hasFigure);
  const lines = figs.map((f) => `Fig ${f.n} - ${f.caption}: ${f.desc}`.trim());
  return (
    `Draw ${figs.length || 'each'} diagram(s) for a study note, one per figure, in a plain minimal style (thin dark lines on white, Unify colours). ` +
    `Keep every label readable.\n` +
    (lines.length ? lines.join('\n') : 'No diagrams missing.') +
    `\nSave each drawing as an image, then add them back here one by one.`
  );
}

// ---------- pieces ----------

export function MinBack({ onClick, label = 'Back' }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" onClick={onClick} className="stmin-back" aria-label={label}>
      <ChevronLeft size={16} /> {label}
    </button>
  );
}

export function MinCourseCard({
  code,
  title,
  live,
  total,
  lecturer,
  avatar,
  selected,
  onPick,
}: {
  code: string;
  title: string;
  live: number;
  total: number;
  lecturer: string;
  avatar: string;
  selected: boolean;
  onPick: () => void;
}) {
  return (
    <button type="button" onClick={onPick} className={`stmin-course${selected ? ' is-on' : ''}`} aria-pressed={selected}>
      <span className="stmin-av" aria-hidden="true">
        {avatar ? <img src={avatar} alt="" /> : code.slice(0, 1)}
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span className="stmin-rowtitle" style={{ display: 'block' }}>{code}</span>
        <span className="stmin-muted" style={{ display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {live}/{total} live
        </span>
        <span style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12, color: 'var(--text2)', marginTop: 2 }}>
          <span className="stmin-av" style={{ width: 20, height: 20, fontSize: 10 }} aria-hidden="true">
            {avatar ? <img src={avatar} alt="" /> : (lecturer || '?').slice(0, 1)}
          </span>
          <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{lecturer || 'Lecturer'}</span>
        </span>
      </span>
    </button>
  );
}

export function MinWeekGrid({ live, value, onChange }: { live: Set<number>; value: string; onChange: (w: string) => void }) {
  return (
    <div className="stmin-weekgrid" role="radiogroup" aria-label="Week">
      {Array.from({ length: 12 }, (_, i) => i + 1).map((w) => {
        const on = String(w) === String(value);
        return (
          <button
            key={w}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(String(w))}
            className={`stmin-week${on ? ' is-on' : ''}${!on && live.has(w) ? ' is-live' : ''}`}
          >
            {w}
          </button>
        );
      })}
    </div>
  );
}

export function MinSteps({ onCopy, copied, copyBusy, onNext }: { onCopy: () => void; copied: boolean; copyBusy: boolean; onNext: () => void }) {
  return (
    <div className="stmin-card" style={{ padding: 6 }}>
      <div style={{ fontSize: 13, fontWeight: 800, padding: '6px 8px 0' }}>Add your notes in 2 steps</div>
      <button type="button" className="stmin-step" onClick={onCopy} disabled={copyBusy}>
        <span className="stmin-ico" aria-hidden="true"><Copy size={15} /></span>
        <span style={{ flex: 1 }}>
          <span style={{ display: 'block', fontWeight: 800, fontSize: 13 }}>1 - Copy the prompt</span>
          <span className="stmin-muted" style={{ display: 'block', marginTop: 2, lineHeight: 1.45 }}>
            Take it to your AI app with your raw notes. {copied ? 'Copied — paste it into your AI.' : 'Start here'}
          </span>
        </span>
        <ChevronLeft size={16} style={{ transform: 'rotate(180deg)', color: 'var(--text3)' }} aria-hidden="true" />
      </button>
      <button type="button" className="stmin-step" onClick={onNext}>
        <span className="stmin-ico" aria-hidden="true"><ArrowRight size={15} /></span>
        <span style={{ flex: 1 }}>
          <span style={{ display: 'block', fontWeight: 800, fontSize: 13 }}>2 - Paste your notes</span>
          <span className="stmin-muted" style={{ display: 'block', marginTop: 2, lineHeight: 1.45 }}>Paste what the AI gave you. Unify builds the week from it.</span>
        </span>
        <ChevronLeft size={16} style={{ transform: 'rotate(180deg)', color: 'var(--text3)' }} aria-hidden="true" />
      </button>
    </div>
  );
}

export function MinBuilding({ done, total, model }: { done: number; total: number; model: string }) {
  const steps = [
    { label: 'Read your text', state: 'done' as const },
    { label: 'Found the sections', state: done >= 1 ? ('done' as const) : ('now' as const) },
    { label: 'Spotting diagrams and equations', state: 'now' as const },
    { label: 'Writing recall cards and quiz', state: 'todo' as const },
    { label: 'Checking everything fits', state: 'todo' as const },
  ];
  return (
    <div className="stmin-card">
      {steps.map((s, i) => (
        <div key={i} className="stmin-checkrow">
          <span className={`stmin-dot${s.state === 'done' ? ' is-done' : s.state === 'now' ? ' is-now' : ''}`} aria-hidden="true">
            {s.state === 'done' ? <Check size={13} /> : null}
          </span>
          <span style={{ flex: 1 }}>{s.label}</span>
          {s.state === 'now' ? <span className="stmin-nowpill">Now</span> : null}
        </div>
      ))}
      <div className="stmin-muted" style={{ marginTop: 8 }}>
        Part {Math.min(done + 1, Math.max(total, 1))} of {Math.max(total, 1)}{model ? ` · ${model}` : ''}… stay here, your draft appears automatically.
      </div>
    </div>
  );
}

export function MinFound({
  note,
  onLooksRight,
  onFixOne,
  fixing,
  onDoneFix,
  editor,
}: {
  note: UnifyNote;
  onLooksRight: () => void;
  onFixOne: () => void;
  fixing: boolean;
  onDoneFix: () => void;
  editor: ReactNode;
}) {
  const sections = deriveSections(note);
  const equations = deriveEquations(note);
  const diagrams = deriveDiagrams(note);
  if (fixing) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="stmin-card">
          <div className="stmin-rowtitle">Fix one thing</div>
          <div className="stmin-muted">Edit titles, equations and diagrams below, then done.</div>
        </div>
        {editor}
        <button type="button" className="stmin-cta" onClick={onDoneFix}>Done fixing</button>
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="stmin-card">
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
          <span className="stmin-rowtitle" style={{ flex: 1 }}>Notes structure</span>
          <span className="stmin-countpill">{sections.length} sections</span>
        </div>
        <div style={{ marginTop: 6 }}>
          {sections.map((s) => (
            <div key={s.key} className="stmin-li">{s.title}</div>
          ))}
          {sections.length === 0 && <div className="stmin-muted">No sections found.</div>}
        </div>
      </div>
      <div className="stmin-card">
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
          <span className="stmin-rowtitle" style={{ flex: 1 }}>Equations</span>
          <span className="stmin-countpill">{equations.length} found</span>
        </div>
        <div style={{ marginTop: 6 }}>
          {equations.map((e) => (
            <div key={e.key} className="stmin-eq"><Formula latex={e.equation} /></div>
          ))}
          {equations.length === 0 && <div className="stmin-muted">No equations found.</div>}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" className="stmin-cta" onClick={onLooksRight} style={{ flex: 1 }}>Looks right</button>
        <button type="button" className="stmin-ghost" onClick={onFixOne} style={{ flex: 1, justifyContent: 'center' }}>Fix one</button>
      </div>
      <div className="stmin-card">
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
          <span className="stmin-rowtitle" style={{ flex: 1 }}>Diagrams</span>
          <span className="stmin-countpill">{diagrams.length} found</span>
        </div>
        <div className="stmin-muted" style={{ marginTop: 4 }}>
          {diagrams.length ? diagrams.map((d) => d.caption).join(' · ') : 'No diagrams called for.'}
        </div>
      </div>
    </div>
  );
}

export function MinDiagrams({
  figs,
  onCopyPrompt,
  copiedPrompt,
  onAddImage,
  busyKey,
  onContinue,
}: {
  figs: FigItem[];
  onCopyPrompt: () => void;
  copiedPrompt: boolean;
  onAddImage: (key: string, file: File) => void;
  busyKey: string | null;
  onContinue: () => void;
}) {
  const added = figs.filter((f) => f.hasFigure).length;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="stmin-muted">Copy this prompt, give it to your AI app, and save each drawing it makes. Then add them back.</div>
      <button type="button" className="stmin-ghost" onClick={onCopyPrompt} style={{ justifyContent: 'center' }}>
        {copiedPrompt ? 'Copied — paste it into your AI' : 'Copy diagram prompt'}
      </button>
      <div className="stmin-muted">{added} of {figs.length} added</div>
      {figs.map((f) => (
        <div key={f.key} className="stmin-fig">
          <div className="stmin-rowtitle">Fig {f.n} - {f.caption}</div>
          {f.desc ? <div className="stmin-muted" style={{ lineHeight: 1.5 }}>{f.desc}</div> : null}
          {f.imageUrl ? <img src={f.imageUrl} alt={f.caption} className="stmin-figimg" /> : null}
          <div>
            {f.hasFigure ? <span className="stmin-added">Added ✓</span> : <span className="stmin-need">Needs image</span>}
          </div>
          <label className="stmin-addbtn" style={{ opacity: busyKey === f.key ? 0.6 : 1 }}>
            {busyKey === f.key ? 'Uploading…' : f.hasFigure ? 'Change image' : 'Add image'}
            <input
              type="file"
              accept="image/*"
              disabled={busyKey !== null}
              onChange={(e) => { const fl = e.target.files?.[0]; e.target.value = ''; if (fl) onAddImage(f.key, fl); }}
              style={{ display: 'none' }}
            />
          </label>
        </div>
      ))}
      {figs.length === 0 && <div className="stmin-card stmin-muted">No diagrams called for — continue to review.</div>}
      <button type="button" className="stmin-cta" onClick={onContinue}>
        <ImagePlus size={16} style={{ display: 'none' }} aria-hidden="true" /> Continue to review
      </button>
    </div>
  );
}
