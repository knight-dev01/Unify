import { useEffect, useRef, useState } from 'react';

// Bottom-sheet shell for the 6.x block editors. Each sheet shows which
// block is being edited, an optional student-preview strip, the form,
// and (after saving) a 10-second Undo bar instead of a toast.
export function Sheet({
  eyebrow,
  title,
  preview,
  onClose,
  children,
}: {
  eyebrow: string;
  title: string;
  preview?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div role="dialog" aria-modal="true" aria-label={title} style={{ position: 'fixed', inset: 0, zIndex: 60 }}>
      <div onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'rgba(10,10,10,.45)' }} />
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '92dvh', overflowY: 'auto', background: 'var(--surface)', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: '12px 16px calc(20px + env(safe-area-inset-bottom))', maxWidth: 'var(--shell, 480px)', margin: '0 auto' }}>
        <div style={{ width: 44, height: 4, borderRadius: 9999, background: 'var(--border)', margin: '0 auto 10px' }} />
        <div style={{ background: 'var(--u-warn-tint)', border: '1px solid #fde68a', borderRadius: 12, padding: '10px 12px', fontSize: 13, lineHeight: 1.5 }}>
          <b style={{ display: 'block', fontSize: 11, letterSpacing: 1, color: 'var(--text2)' }}>BLOCK BEING EDITED</b>
          {eyebrow}
        </div>
        {preview && <p className="t-13 muted" style={{ margin: '8px 2px 0' }}>{preview}</p>}
        <h2 style={{ fontFamily: 'var(--fd)', fontWeight: 800, fontSize: 20, margin: '10px 0 0' }}>{title}</h2>
        <div style={{ marginTop: 12 }}>{children}</div>
      </div>
    </div>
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

export function UndoBar({ left, onUndo }: { left: number; onUndo: () => void }) {
  return (
    <button
      type="button"
      onClick={onUndo}
      style={{ display: 'flex', gap: 8, alignItems: 'center', width: '100%', marginTop: 10, padding: 12, borderRadius: 12, border: 'none', background: 'var(--u-green)', color: '#0a0a0a', fontWeight: 800, fontSize: 13 }}
    >
      <span style={{ flex: 1, textAlign: 'left' }}>Saved as draft · Undo ({left}s)</span>
      <span aria-hidden="true">↩</span>
    </button>
  );
}
