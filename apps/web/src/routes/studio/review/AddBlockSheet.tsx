import type { ContentBlock } from '../../../types/note';
import { Sheet } from './Sheet';

// 6.4 add a block: picker grid for the supported block types. Table has no
// data model yet, so it is listed as coming soon rather than offered.
const OPTIONS: { type: 'paragraph' | 'bullets' | 'formula' | 'insight' | 'diagram' | 'workedExample'; label: string; sub: string }[] = [
  { type: 'paragraph', label: 'Paragraph', sub: 'Rich text with bold and key terms' },
  { type: 'bullets', label: 'List', sub: 'Numbered or bulleted steps' },
  { type: 'formula', label: 'Formula', sub: 'Equation and symbol table' },
  { type: 'insight', label: 'Take note', sub: 'Warning or key point box' },
  { type: 'diagram', label: 'Diagram', sub: 'Uses an AI image' },
  { type: 'workedExample', label: 'Worked example', sub: 'Given, steps, result' },
];

export function AddBlockSheet({ onPick, onCancel }: { onPick: (t: ContentBlock['type']) => void; onCancel: () => void }) {
  return (
    <Sheet eyebrow="It drops it where you tapped + Add block." title="Add a block here" onClose={onCancel}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        {OPTIONS.map((o) => (
          <button
            key={o.type}
            type="button"
            onClick={() => onPick(o.type)}
            style={{ textAlign: 'left', padding: 12, borderRadius: 12, border: '1px solid var(--border)', background: 'var(--surface)' }}
          >
            <b style={{ display: 'block', fontSize: 13 }}>{o.label}</b>
            <span className="t-12 muted">{o.sub}</span>
          </button>
        ))}
      </div>
      <div style={{ marginTop: 10, padding: 12, borderRadius: 12, background: 'var(--surface2)', fontSize: 13, lineHeight: 1.5 }}>
        <b>ask AI:</b> worked-example and table blocks still come from the full editor for now.
      </div>
      <button type="button" onClick={onCancel} className="btn btn--white btn--block" style={{ marginTop: 12 }}>
        Cancel
      </button>
    </Sheet>
  );
}
