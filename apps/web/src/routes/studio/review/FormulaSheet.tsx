import { useRef, useState } from 'react';
import Formula from '../../../components/Formula';
import { MathText } from '../../../components/MathText';
import type { ContentBlock } from '../../../types/note';
import { Sheet, UndoBar, useUndo } from './Sheet';

// 6.2 edit formula: label, LaTeX with live preview, a symbol pad, and the
// WHERE & SYMBOLS list (the sibling symbol blocks after this formula).
export type SymbolRow = { name: string; desc: string };

const PAD: { label: string; insert: string; moveBack?: number }[] = [
  { label: 'a/b', insert: '\\frac{}{}', moveBack: 3 },
  { label: 'x²', insert: '^{}', moveBack: 1 },
  { label: 'x₁', insert: '_{}', moveBack: 1 },
  { label: '√', insert: '\\sqrt{}', moveBack: 1 },
  { label: '∫', insert: '\\int ' },
  { label: '∑', insert: '\\sum ' },
  { label: '×', insert: '\\times ' },
  { label: '÷', insert: '\\div ' },
  { label: '±', insert: '\\pm ' },
  { label: '≤', insert: '\\leq ' },
  { label: '≥', insert: '\\geq ' },
  { label: '≠', insert: '\\neq ' },
  { label: '∞', insert: '\\infty ' },
  { label: 'Δ', insert: '\\Delta ' },
  { label: 'θ', insert: '\\theta ' },
  { label: 'ω', insert: '\\omega ' },
  { label: 'π', insert: '\\pi ' },
  { label: '→', insert: '\\to ' },
  { label: 'd/dt', insert: '\\frac{d}{dt}' },
  { label: '()', insert: '()' , moveBack: 1 },
];

export function FormulaSheet({
  block,
  symbols,
  banner,
  preview,
  onSave,
  onConfirm,
  onCancel,
}: {
  block: Extract<ContentBlock, { type: 'formula' }>;
  symbols: SymbolRow[];
  banner: string;
  preview?: string;
  onSave: (b: ContentBlock, symbols: SymbolRow[]) => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const [label, setLabel] = useState(block.label);
  const [equation, setEquation] = useState(block.equation);
  const [note, setNote] = useState(block.note || '');
  const [rows, setRows] = useState<SymbolRow[]>(symbols.length ? symbols : [{ name: '', desc: '' }]);
  const eqRef = useRef<HTMLTextAreaElement>(null);
  const { saved, markSaved, undo } = useUndo<{ block: ContentBlock; symbols: SymbolRow[] }>(({ block: b, symbols: s }) => onSave(b, s));

  const insertPad = (insert: string, moveBack = 0) => {
    const el = eqRef.current;
    if (!el) {
      setEquation(`${equation}${insert}`);
      return;
    }
    const start = el.selectionStart ?? equation.length;
    const end = el.selectionEnd ?? equation.length;
    const next = equation.slice(0, start) + insert + equation.slice(end);
    setEquation(next);
    requestAnimationFrame(() => {
      try {
        el.focus();
        const pos = start + insert.length - moveBack;
        el.setSelectionRange(pos, pos);
      } catch { /* cosmetic */ }
    });
  };

  const collect = (): { block: ContentBlock; symbols: SymbolRow[] } => ({
    block: { ...block, label: label.trim(), equation: equation.trim(), note: note.trim() },
    symbols: rows.map((r) => ({ name: r.name.trim(), desc: r.desc.trim() })).filter((r) => r.name || r.desc),
  });

  const save = (close: boolean, confirm: boolean) => {
    const s = collect();
    onSave(s.block, s.symbols);
    markSaved({ block, symbols });
    if (confirm) onConfirm();
    if (close) onCancel();
  };

  return (
    <Sheet eyebrow={banner} title="Edit formula" preview={preview} onClose={onCancel}>
      <label style={{ display: 'block', fontSize: 13, fontWeight: 700 }}>
        Name
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. First-order dynamic model" style={{ width: '100%', marginTop: 6, padding: 10, border: '1px solid var(--border)', borderRadius: 10, fontSize: 14, display: 'block' }} />
      </label>
      <div className="t-13" style={{ fontWeight: 800, letterSpacing: 1, color: 'var(--text2)', margin: '12px 0 6px' }}>PREVIEW · WHAT STUDENTS SEE</div>
      <div style={{ background: 'var(--u-green-tint, #eef7ee)', border: '1px solid var(--u-good)', borderRadius: 12, padding: 14 }}>
        {equation.trim() ? <Formula latex={equation} display /> : <span className="t-13 muted">Your equation appears here.</span>}
      </div>
      <label style={{ display: 'block', fontSize: 13, fontWeight: 700, marginTop: 12 }}>
        Equation
        <textarea ref={eqRef} value={equation} onChange={(e) => setEquation(e.target.value)} rows={2} placeholder="T · dy/dt + y(t) = K · u(t)" style={{ width: '100%', marginTop: 6, padding: 10, border: '1px solid var(--border)', borderRadius: 10, fontSize: 14, fontFamily: 'monospace', display: 'block' }} />
      </label>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }} role="toolbar" aria-label="Symbol pad">
        {PAD.map((p) => (
          <button key={p.label} type="button" onClick={() => insertPad(p.insert, p.moveBack || 0)} style={{ minWidth: 40, padding: '7px 8px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)', fontWeight: 700, fontSize: 13 }}>
            {p.label}
          </button>
        ))}
      </div>
      <div className="t-13" style={{ fontWeight: 800, letterSpacing: 1, color: 'var(--text2)', margin: '14px 0 6px' }}>WHERE &amp; SYMBOLS</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {rows.map((r, i) => (
          <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <input value={r.name} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} placeholder="τ" aria-label="Symbol" style={{ width: 64, padding: 8, border: '1px solid var(--border)', borderRadius: 8, fontSize: 14 }} />
            <input value={r.desc} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, desc: e.target.value } : x)))} placeholder="time constant (s)" aria-label="Meaning" style={{ flex: 1, padding: 8, border: '1px solid var(--border)', borderRadius: 8, fontSize: 13 }} />
            <button type="button" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label="Remove symbol" style={{ background: 'none', border: 'none', color: 'var(--text2)', fontSize: 16, padding: 4 }}>×</button>
          </div>
        ))}
      </div>
      <button type="button" onClick={() => setRows([...rows, { name: '', desc: '' }])} style={{ marginTop: 8, background: 'none', border: 'none', color: 'var(--u-good)', fontWeight: 700, fontSize: 13 }}>
        + Add symbol
      </button>
      {!!note.trim() && (
        <div className="t-13 muted" style={{ marginTop: 8 }}><MathText html={note} /></div>
      )}
      <label style={{ display: 'block', fontSize: 13, fontWeight: 700, marginTop: 10 }}>
        Note (optional)
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="What the symbols mean…" style={{ width: '100%', marginTop: 6, padding: 10, border: '1px solid var(--border)', borderRadius: 10, fontSize: 14, display: 'block' }} />
      </label>
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button type="button" onClick={onCancel} className="btn btn--white" style={{ flex: 1 }}>Cancel</button>
        <button type="button" onClick={() => save(false, false)} className="btn btn--amber" style={{ flex: 1 }}>Save changes</button>
      </div>
      <button type="button" onClick={() => save(true, true)} className="btn btn--block" style={{ marginTop: 8, background: 'var(--u-good)', color: '#0a0a0a', border: 'none', borderRadius: 12, padding: 12, fontWeight: 800 }}>
        ✓ Confirm equation
      </button>
      {saved && <UndoBar left={saved.left} onUndo={undo} />}
    </Sheet>
  );
}
