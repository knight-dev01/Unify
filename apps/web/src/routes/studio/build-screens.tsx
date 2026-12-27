import { useState, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import Formula from '../../components/Formula';
import { MathPlain } from '../../components/MathText';
import type { UnifyNote } from '../../types/note';
import { deriveDiagrams, deriveEquations, deriveSections, type FigItem } from './minimal';
import '../../styles/studio-handoff.css';

// Screens 4, 4b and 4c from the 24 Dec 2026 handoff: building the note,
// checking what the AI found, and the diagrams the week needs.

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** 4 · Building your note. */
export function BuildingScreen({ week, chars, done, total, onLeave }: { week: string; chars: number; done: number; total: number; onLeave: () => void }) {
  const parts = Math.max(total, 1);
  // 0 read · 1 sections · 2 diagrams+equations (per part) · 3 checks · 4 fit
  const current = done <= 0 ? 1 : done < parts ? 2 : 3;
  const rows: { label: string; sub?: string }[] = [
    { label: 'Read your text', sub: `${chars.toLocaleString('en-NG')} characters, ${plural(parts, 'part')}` },
    { label: 'Found the sections', sub: done > 0 ? `${plural(done, 'part')} done` : undefined },
    { label: 'Spotting diagrams and equations', sub: `Part ${Math.min(done + 1, parts)} of ${parts}` },
    { label: 'Writing section checks and quiz' },
    { label: 'Checking everything fits' },
  ];
  const pct = Math.round(((current + (parts > 1 && current === 2 ? done / parts : 0.5)) / rows.length) * 100);
  return (
    <div className="sh" style={{ textAlign: 'center' }}>
      <img src="/boxboy/handoff-reading.webp" alt="" width={170} height={170} style={{ alignSelf: 'center', objectFit: 'contain' }} />
      <h1 className="sh-h1 sh-h1--24">Building week {week}.</h1>
      <p className="sh-body12" style={{ color: 'var(--text2)' }}>About a minute. Your draft is saved, so you can leave and come back.</p>
      <div className="sh-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Building"><span style={{ width: `${pct}%` }} /></div>
      <div className="sh-card" style={{ gap: 16, borderRadius: 20, textAlign: 'left' }}>
        {rows.map((r, i) => {
          const state = i < current ? 'done' : i === current ? 'now' : 'todo';
          return (
            <div key={r.label} className={`sh-bstep is-${state}`}>
              <span className="sh-bdot" aria-hidden="true">{state === 'done' ? <Check size={14} strokeWidth={3} /> : state === 'now' ? <i /> : null}</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <b>{r.label}</b>
                {r.sub && state !== 'todo' && <small>{r.sub}</small>}
              </span>
              {state === 'now' && <span className="sh-nowpill">Now</span>}
            </div>
          );
        })}
      </div>
      <button type="button" className="sh-btn sh-btn--white sh-btn--shadow" style={{ marginTop: 'auto' }} onClick={onLeave}>Save draft and leave</button>
    </div>
  );
}

/** 4b · Check what we found. */
export function FoundScreen({
  course,
  week,
  note,
  fixing,
  editor,
  onFixOne,
  onDoneFix,
  onContinue,
}: {
  course: string;
  week: number | string;
  note: UnifyNote;
  fixing: boolean;
  editor: ReactNode;
  onFixOne: () => void;
  onDoneFix: () => void;
  onContinue: () => void;
}) {
  const [eqOk, setEqOk] = useState(false);
  const sections = deriveSections(note);
  const equations = deriveEquations(note);
  const diagrams = deriveDiagrams(note);
  if (fixing) {
    return (
      <div className="sh">
        <div className="sh-eyebrow" style={{ color: 'var(--text2)' }}>{course} · Week {week}</div>
        <h1 className="sh-h1">Fix one thing.</h1>
        <p className="sh-lead">Edit titles, equations and diagrams below, then tap Done.</p>
        {editor}
        <button type="button" className="sh-btn sh-btn--yellow" onClick={onDoneFix}>Done fixing</button>
      </div>
    );
  }
  return (
    <div className="sh">
      <div className="sh-eyebrow" style={{ color: 'var(--text2)' }}>{course} · Week {week}</div>
      <h1 className="sh-h1">Check what we found.</h1>
      <p className="sh-lead">Confirm each one before you move on. Fix anything that looks off.</p>
      <div className="sh-card" style={{ gap: 12 }}>
        <div className="sh-found-head"><b>Notes structure</b><span className="sh-countpill good">{plural(sections.length, 'section')}</span></div>
        {sections.map((s) => <div key={s.key} className="sh-found-li"><MathPlain text={s.title} inline /></div>)}
        {!sections.length && <div className="sh-found-li">No sections found.</div>}
      </div>
      <div className="sh-card" style={{ gap: 12 }}>
        <div className="sh-found-head"><b>Equations</b><span className="sh-countpill">{equations.length} found</span></div>
        {equations.map((e) => <div key={e.key} className="sh-found-eq"><Formula latex={e.equation} /></div>)}
        {!equations.length && <div className="sh-found-li">No equations found.</div>}
        {equations.length > 0 && (
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className={`sh-btn ${eqOk ? 'sh-btn--white' : 'sh-btn--yellow'}`} style={{ flex: 1, minHeight: 56 }} aria-pressed={eqOk} onClick={() => setEqOk(true)}>
              {eqOk ? '✓ Confirmed' : 'Looks right'}
            </button>
            <button type="button" className="sh-btn sh-btn--white" style={{ flex: 1, minHeight: 56 }} onClick={onFixOne}>Fix one</button>
          </div>
        )}
      </div>
      <div className="sh-card" style={{ gap: 12 }}>
        <div className="sh-found-head"><b>Diagrams</b><span className="sh-countpill">{diagrams.length} found</span></div>
        {diagrams.map((d) => <div key={d.key} className="sh-found-li"><MathPlain text={d.caption.replace(/^fig\s*[\d.]+\s*[—–-]\s*/i, '')} inline /></div>)}
        {!diagrams.length && <div className="sh-found-li">No diagrams called for.</div>}
      </div>
      <button type="button" className="sh-btn sh-btn--yellow" style={{ minHeight: 56 }} onClick={onContinue}>
        {diagrams.length ? 'Continue to diagrams' : 'Continue to review'}
      </button>
    </div>
  );
}

/** 4c · Diagrams you need. */
export function DiagramsScreen({
  course,
  week,
  figs,
  copied,
  onCopy,
  onAddImage,
  busyKey,
  busyPreview,
  onContinue,
}: {
  course: string;
  week: number | string;
  figs: FigItem[];
  copied: boolean;
  onCopy: () => void;
  onAddImage: (key: string, file: File) => void;
  busyKey: string | null;
  /** The prepared picture for the diagram being uploaded. */
  busyPreview?: string | null;
  onContinue: () => void;
}) {
  const added = figs.filter((f) => f.hasFigure).length;
  const needed = figs.length - added;
  return (
    <div className="sh">
      <div className="sh-eyebrow" style={{ color: 'var(--text2)' }}>{course} · Week {week}</div>
      <h1 className="sh-h1">{!figs.length ? 'No diagrams needed.' : needed ? `${plural(needed, 'diagram')} needed.` : `All ${plural(figs.length, 'diagram')} added.`}</h1>
      <p className="sh-lead">
        {figs.length && !needed
          ? 'Every figure has its picture. Change any of them below, or go on to review.'
          : figs.length
          ? 'Copy this prompt, give it to your AI app, and save each drawing it makes. Then add them below.'
          : 'This week has no figures to draw. Go on to review.'}
      </p>
      {figs.length > 0 && (
        <>
          <button type="button" className="sh-btn sh-btn--outline" onClick={onCopy}>{copied ? '✓ Copied. Paste it into your AI app' : 'Copy diagram prompt'}</button>
          <div className="sh-added">
            <b>{added} of {figs.length} added</b>
            <span className="sh-track sh-track--thin"><span style={{ width: `${figs.length ? (added / figs.length) * 100 : 0}%` }} /></span>
          </div>
        </>
      )}
      {figs.map((f) => {
        const name = f.caption.replace(/^fig\s*[\d.]+\s*[—–-]\s*/i, '');
        return (
          <div key={f.key} className="sh-card" style={{ gap: 12 }}>
            <b style={{ fontSize: 16, lineHeight: '24px' }}>Fig {f.n} · <MathPlain text={name} inline /></b>
            {f.desc && <p className="sh-body12" style={{ color: 'var(--text2)', margin: 0 }}><MathPlain text={f.desc} inline /></p>}
            {busyKey === f.key && busyPreview ? <img src={busyPreview} alt="Uploading this picture" style={{ maxWidth: '100%', borderRadius: 12, border: '1px solid var(--border)', opacity: 0.6 }} /> : f.imageUrl && <img src={f.imageUrl} alt={name} style={{ maxWidth: '100%', borderRadius: 12, border: '1px solid var(--border)' }} />}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              {f.hasFigure ? <span className="sh-countpill good">✓ Added</span> : <span className="sh-countpill">Needs image</span>}
              <label className="sh-btn sh-btn--white" style={{ width: 'auto', minHeight: 56, padding: '0 20px', opacity: busyKey === f.key ? 0.6 : 1, cursor: busyKey ? 'default' : 'pointer' }}>
                {busyKey === f.key ? 'Uploading…' : f.hasFigure ? 'Change image' : 'Add image'}
                <input type="file" accept="image/*" disabled={busyKey !== null} style={{ display: 'none' }} onChange={(e) => { const fl = e.target.files?.[0]; e.target.value = ''; if (fl) onAddImage(f.key, fl); }} />
              </label>
            </div>
          </div>
        );
      })}
      {figs.length > 0 && <p className="sh-body12" style={{ color: 'var(--text3)', margin: 0 }}>The prompt asks your AI for plain, minimal drawings in Unify Learn colours.</p>}
      <button type="button" className="sh-btn sh-btn--yellow" style={{ minHeight: 56 }} onClick={onContinue}>Continue to review</button>
    </div>
  );
}
