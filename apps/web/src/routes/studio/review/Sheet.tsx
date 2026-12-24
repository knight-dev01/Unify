import { useEffect, useRef, useState } from 'react';

// Bottom-sheet shell for the 6.x editors (handoff 24 Dec): a dimmed page, an
// optional label on the dim above the sheet, then title + a small line under
// it, an optional action on the right (Undo) or a close ✕, and the form.
export function Sheet({
  title,
  sub,
  overlay,
  right,
  closeX,
  onClose,
  children,
}: {
  title: string;
  sub?: string;
  overlay?: string;
  right?: React.ReactNode;
  closeX?: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="ed-wrap">
      <div className="ed-dim" onClick={onClose} />
      <div className="ed-sheet">
        {overlay && <div className="ed-overlay">{overlay}</div>}
        <div className="ed-panel">
          <div className="ed-grab" aria-hidden="true" />
          <div className="ed-head">
            <div style={{ minWidth: 0 }}>
              <h2 className="ed-title">{title}</h2>
              {sub && <div className="ed-sub">{sub}</div>}
            </div>
            {right}
            {closeX && (
              <button type="button" className="ed-x" aria-label="Close" onClick={onClose}>✕</button>
            )}
          </div>
          <div className="ed-body">{children}</div>
        </div>
      </div>
    </div>
  );
}

/** "↶ Undo" in a sheet header. */
export function UndoLink({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="ed-undo" onClick={onClick} disabled={disabled}>↶ Undo</button>
  );
}

/** Cancel + Save row at the bottom of an edit sheet. */
export function SheetActions({ onCancel, onSave, saveLabel = 'Save', busy, disabled }: { onCancel: () => void; onSave: () => void; saveLabel?: string; busy?: boolean; disabled?: boolean }) {
  return (
    <div className="ed-actions">
      <button type="button" className="ed-btn ed-btn--white" onClick={onCancel}>Cancel</button>
      <button type="button" className="ed-btn ed-btn--amber" onClick={onSave} disabled={busy || disabled}>{busy ? 'Saving…' : saveLabel}</button>
    </div>
  );
}

/** Segmented control (Paragraph · Bullet list · Numbered list). */
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="ed-seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id} className={value === o.id ? 'on' : ''} onClick={() => onChange(o.id)}>{o.label}</button>
      ))}
    </div>
  );
}

/** Compare with source box (6.1–6.3). */
export function SourceBox({ match }: { match: { label: string; excerpt: string; url?: string; matches: boolean } | null }) {
  if (!match) return null;
  return (
    <details className="ed-source">
      <summary>
        {match.url ? <img src={match.url} alt="" className="ed-source-thumb" /> : <span className="ed-source-thumb" aria-hidden="true" />}
        <span style={{ minWidth: 0 }}>
          <b>Compare with source</b>
          <span className="ed-source-label">{match.label}</span>
          <span className={match.matches ? 'ed-match ok' : 'ed-match'}>{match.matches ? '✓ Matches the notes' : 'Check against the notes'}</span>
        </span>
      </summary>
      {match.url && <img src={match.url} alt={match.label} className="ed-source-full" />}
      <p className="ed-source-text">{match.excerpt}</p>
    </details>
  );
}

/** 10-second undo after a sheet save. Returns UI state + handlers. */
export function useUndo<T>(onRevert: (snapshot: T) => void) {
  const [saved, setSaved] = useState<{ snapshot: T; left: number } | null>(null);
  const timer = useRef<number | null>(null);
  const markSaved = (snapshot: T) => {
    if (timer.current) window.clearInterval(timer.current);
    setSaved({ snapshot, left: 10 });
    timer.current = window.setInterval(() => {
      setSaved((s) => {
        if (!s || s.left <= 1) {
          if (timer.current) window.clearInterval(timer.current);
          return null;
        }
        return { ...s, left: s.left - 1 };
      });
    }, 1000);
  };
  useEffect(() => () => {
    if (timer.current) window.clearInterval(timer.current);
  }, []);
  const undo = () => {
    if (!saved) return;
    if (timer.current) window.clearInterval(timer.current);
    onRevert(saved.snapshot);
    setSaved(null);
  };
  return { saved, markSaved, undo };
}

/** Full-page editor (6.6 sections, 7.1 diagram studio): ‹, a small line, a title. */
export function EditPage({ title, sub, onBack, children }: { title: string; sub?: string; onBack: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onBack(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onBack]);
  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="ed-page">
      <div className="ed-page-in">
        <div className="ed-page-head">
          <button type="button" aria-label="Back" onClick={onBack}>‹</button>
          <div style={{ minWidth: 0 }}>
            {sub && <small>{sub}</small>}
            <h2>{title}</h2>
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}

export function UndoBar({ left, onUndo, label = 'Saved as draft' }: { left: number; onUndo: () => void; label?: string }) {
  return (
    <button
      type="button"
      onClick={onUndo}
      className="ed-undobar"
    >
      <span style={{ flex: 1, textAlign: 'left' }}>{label} · Undo ({left}s)</span>
      <span aria-hidden="true">↩</span>
    </button>
  );
}
