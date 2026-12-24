import { useRef, useState } from 'react';
import Formula from '../../../components/Formula';
import type { ContentBlock } from '../../../types/note';
import { Sheet, SourceBox, UndoLink } from './Sheet';
import { compareWithSource, type SourceDoc } from './source';

// 6.3 edit and confirm a formula: name, equation, green preview, the
// symbol keys phones lack, the WHERE table (the symbol blocks after the
// formula), and a tick before Confirm formula works.
export type SymbolRow = { name: string; desc: string };

const PAD: { label: string; insert?: string; moveBack?: number; back?: true }[] = [
  { label: 'a/b', insert: '\\frac{}{}', moveBack: 3 },
  { label: 'd/dt', insert: '\\frac{d}{dt}' },
  { label: 'xⁿ', insert: '^{}', moveBack: 1 },
  { label: '√', insert: '\\sqrt{}', moveBack: 1 },
  { label: '( )', insert: '()', moveBack: 1 },
  { label: '·', insert: '\\cdot ' },
  { label: 'τ', insert: '\\tau ' },
  { label: 'ω', insert: '\\omega ' },
  { label: 'θ', insert: '\\theta ' },
  { label: 'Δ', insert: '\\Delta ' },
  { label: '∫', insert: '\\int ' },
  { label: '⌫', back: true },
];

export function FormulaSheet({
  block,
  symbols,
  where,
  source,
  onSave,
  onCancel,
}: {
  block: Extract<ContentBlock, { type: 'formula' }>;
  symbols: SymbolRow[];
  where: string;
  source: SourceDoc | null;
  onSave: (b: ContentBlock, symbols: SymbolRow[]) => void;
  onCancel: () => void;
}) {
  type St = { label: string; equation: string; note: string; rows: SymbolRow[] };
  const [st, setSt] = useState<St>({ label: block.label, equation: block.equation, note: block.note || '', rows: symbols.length ? symbols : [{ name: '', desc: '' }] });
  const [history, setHistory] = useState<St[]>([]);
  const [checked, setChecked] = useState(!!block.confirmed);
  const eqRef = useRef<HTMLTextAreaElement>(null);
  const set = (next: Partial<St>) => {
    setHistory((h) => [...h.slice(-40), st]);
    setSt((cur) => ({ ...cur, ...next }));
  };
  const undo = () => {
    const prev = history[history.length - 1];
    if (!prev) return;
    setHistory(history.slice(0, -1));
    setSt(prev);
  };
  const { label, equation, note, rows } = st;

  const pad = (p: (typeof PAD)[number]) => {
    const el = eqRef.current;
    const start = el?.selectionStart ?? equation.length;
    const end = el?.selectionEnd ?? equation.length;
    let next: string;
    let pos: number;
    if (p.back) {
      if (start !== end) { next = equation.slice(0, start) + equation.slice(end); pos = start; }
      else {
        // Delete a whole LaTeX command (\\omega ) at once, else one character.
        const m = /\\[a-zA-Z]+\s?$/.exec(equation.slice(0, start));
        const cut = m ? m[0].length : 1;
        next = equation.slice(0, Math.max(0, start - cut)) + equation.slice(start);
        pos = Math.max(0, start - cut);
      }
    } else {
      const ins = p.insert || '';
      next = equation.slice(0, start) + ins + equation.slice(end);
      pos = start + ins.length - (p.moveBack || 0);
    }
    set({ equation: next });
    requestAnimationFrame(() => {
      try { el?.focus(); el?.setSelectionRange(pos, pos); } catch { /* cosmetic */ }
    });
  };

  const confirm = () => {
    onSave(
      { ...block, label: label.trim(), equation: equation.trim(), note: note.trim(), confirmed: true },
      rows.map((r) => ({ name: r.name.trim(), desc: r.desc.trim() })).filter((r) => r.name || r.desc),
    );
    onCancel();
  };
  const match = source ? compareWithSource(`${label} ${equation}`, source) : null;

  return (
    <Sheet title="Edit formula" sub={`${where} · ${label.trim().toLowerCase() || 'formula'}`} right={<UndoLink onClick={undo} disabled={!history.length} />} onClose={onCancel}>
      <div className="ed-stack">
        <label>
          <span className="ed-label">Name</span>
          <input className="ed-input" value={label} onChange={(e) => set({ label: e.target.value })} placeholder="e.g. First-order dynamic model" />
        </label>
        <label>
          <span className="ed-label">Equation</span>
          <textarea ref={eqRef} className="ed-area" style={{ minHeight: 56 }} value={equation} onChange={(e) => set({ equation: e.target.value })} rows={2} placeholder="\tau \cdot \frac{dy}{dt} + y(t) = K \cdot u(t)" spellCheck={false} />
        </label>
        <div>
          <div className="ed-preview-label" style={{ marginBottom: 8 }}>Preview</div>
          <div className="ed-formula-preview">
            {equation.trim() ? <Formula latex={equation} display /> : <span className="ed-sub">Your formula appears here.</span>}
          </div>
        </div>
        <div className="ed-pad" role="toolbar" aria-label="Symbol keys">
          {PAD.map((p) => (
            <button key={p.label} type="button" onClick={() => pad(p)} aria-label={p.back ? 'Delete' : `Insert ${p.label}`}>{p.label}</button>
          ))}
        </div>
        <div>
          <div className="ed-row-head" style={{ marginBottom: 8 }}>
            <span className="ed-preview-label">Where</span>
            <button type="button" className="ed-addlink" onClick={() => set({ rows: [...rows, { name: '', desc: '' }] })}>+ Add symbol</button>
          </div>
          <div className="ed-stack" style={{ gap: 8 }}>
            {rows.map((r, i) => (
              <div key={i} className="ed-where">
                <input className="ed-input" style={{ fontWeight: 800 }} value={r.name} onChange={(e) => set({ rows: rows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} placeholder="τ" aria-label="Symbol" />
                <input className="ed-input" value={r.desc} onChange={(e) => set({ rows: rows.map((x, j) => (j === i ? { ...x, desc: e.target.value } : x)) })} placeholder="time constant (s)" aria-label="What it means" />
                <button type="button" className="ed-rm" onClick={() => set({ rows: rows.filter((_, j) => j !== i) })} aria-label="Remove symbol">×</button>
              </div>
            ))}
          </div>
        </div>
        {(block.note || note) && (
          <label>
            <span className="ed-label">Note under the formula</span>
            <input className="ed-input" value={note} onChange={(e) => set({ note: e.target.value })} />
          </label>
        )}
        <SourceBox match={match} />
        <label className="ed-check">
          <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
          <span className="ed-box" aria-hidden="true">{checked ? '✓' : ''}</span>
          I checked this against the lecturer’s notes
        </label>
        <div className="ed-actions">
          <button type="button" className="ed-btn ed-btn--white" onClick={onCancel}>Cancel</button>
          <button type="button" className="ed-btn ed-btn--amber" onClick={confirm} disabled={!checked || !equation.trim()}>Confirm formula</button>
        </div>
      </div>
    </Sheet>
  );
}
