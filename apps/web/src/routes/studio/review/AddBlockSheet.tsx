import { useState } from 'react';
import { Sheet } from './Sheet';

export type AddKind = 'paragraph' | 'bullets' | 'definition' | 'formula' | 'note' | 'diagram' | 'workedExample' | 'table';

// Handoff "Add · Add a block": eight kinds of block, dropped exactly where the
// contributor tapped + Add block, or "Or ask AI" to have one written.
const OPTIONS: { kind: AddKind; icon: string; label: string; sub: string }[] = [
  { kind: 'paragraph', icon: '¶', label: 'Paragraph', sub: 'Plain text with bold key terms' },
  { kind: 'bullets', icon: '•', label: 'List', sub: 'Bullets or numbered steps' },
  { kind: 'definition', icon: 'D', label: 'Definition', sub: 'Blue box for a key definition' },
  { kind: 'formula', icon: 'ƒ', label: 'Formula', sub: 'Equation with fractions and a symbol table' },
  { kind: 'note', icon: '!', label: 'Take note', sub: 'Grey box for warnings and shortcuts' },
  { kind: 'diagram', icon: '◧', label: 'Diagram', sub: 'Uses the diagram prompt and an AI image' },
  { kind: 'workedExample', icon: '1→', label: 'Worked example', sub: 'Given, numbered steps, answer' },
  { kind: 'table', icon: '▦', label: 'Table', sub: 'Rows and columns, e.g. inputs and outputs' },
];

export function AddBlockSheet({
  where,
  example,
  onPick,
  onAsk,
  asking,
  onCancel,
}: {
  /** "Section 1 · between 1.1 and 1.2" */
  where: string;
  /** Example instruction for the Ask AI box, e.g. “Add a worked example for 1.1 from the lecturer’s note”. */
  example: string;
  onPick: (k: AddKind) => void;
  onAsk: (instruction: string) => void;
  asking: boolean;
  onCancel: () => void;
}) {
  const [ask, setAsk] = useState('');
  return (
    <Sheet title="Add a block here" overlay={where} closeX onClose={onCancel}>
      <p className="ed-sub" style={{ margin: '-8px 0 0', fontWeight: 400 }}>Pick what to add. It drops in where you tapped + Add block.</p>
      <div className="ed-grid">
        {OPTIONS.map((o) => (
          <button key={o.kind} type="button" className="ed-kind" onClick={() => onPick(o.kind)}>
            <span className="ed-kind-ico" aria-hidden="true">{o.icon}</span>
            <b>{o.label}</b>
            <span className="d">{o.sub}</span>
          </button>
        ))}
      </div>
      <form
        className="ed-ai"
        onSubmit={(e) => {
          e.preventDefault();
          const t = ask.trim();
          if (t && !asking) onAsk(t);
        }}
      >
        <span aria-hidden="true">✦</span>
        <input aria-label="Or ask AI" value={ask} onChange={(e) => setAsk(e.target.value.slice(0, 600))} placeholder={`Or ask AI: ${example}`} disabled={asking} />
        <button type="submit" disabled={!ask.trim() || asking}>{asking ? 'Writing…' : 'Ask'}</button>
      </form>
    </Sheet>
  );
}
