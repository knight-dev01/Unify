import { useState } from 'react';
import type { ContentBlock } from '../../../types/note';
import { Sheet, SheetActions, SourceBox, UndoLink } from './Sheet';
import { compareWithSource, type SourceDoc } from './source';
import { fromEdit, toEdit } from './rich';

type Callout = Extract<ContentBlock, { type: 'insight' } | { type: 'analogy' }>;
type BoxType = 'definition' | 'note' | 'analogy' | 'given';

const TYPES: { id: BoxType; label: string }[] = [
  { id: 'definition', label: 'Definition' },
  { id: 'note', label: 'Take note' },
  { id: 'analogy', label: 'Analogy' },
  { id: 'given', label: 'Given' },
];

function typeOf(b: Callout): BoxType {
  if (b.type === 'analogy') return 'analogy';
  if (b.kind === 'definition') return 'definition';
  if (b.kind === 'note' && /^given$/i.test((b.label || '').trim())) return 'given';
  return 'note';
}

const plain = (html: string) => html.replace(/<[^>]+>|\*\*|__/g, '').replace(/\s+/g, ' ').trim();

// 6.2 edit box: Definition / Take note / Analogy / Given, a term or label,
// the text, and a live preview of the box students will see.
export function CalloutSheet({
  block,
  where,
  source,
  onSave,
  onCancel,
}: {
  block: Callout;
  where: string;
  source: SourceDoc | null;
  onSave: (b: ContentBlock) => void;
  onCancel: () => void;
}) {
  const start = { type: typeOf(block), term: block.type === 'insight' ? block.label || '' : '', text: toEdit(block.text) };
  const [state, setState] = useState(start);
  const [history, setHistory] = useState<typeof start[]>([]);
  const set = (next: Partial<typeof start>) => {
    setHistory((h) => [...h.slice(-30), state]);
    setState({ ...state, ...next });
  };
  const undo = () => {
    const prev = history[history.length - 1];
    if (!prev) return;
    setHistory(history.slice(0, -1));
    setState(prev);
  };

  const { type, term, text } = state;
  const build = (): ContentBlock => {
    const text = fromEdit(state.text.trim());
    if (type === 'analogy') return { type: 'analogy', text, ...(block.type === 'analogy' && block.sketch ? { sketch: block.sketch } : {}) };
    if (type === 'definition') return { type: 'insight', kind: 'definition', text, ...(term.trim() ? { label: term.trim() } : {}) };
    if (type === 'given') return { type: 'insight', kind: 'note', label: 'Given', text };
    return { type: 'insight', kind: 'note', label: term.trim() || 'Take note', text };
  };
  const kindWord = TYPES.find((t) => t.id === type)?.label.toLowerCase() || 'box';
  const termLabel = type === 'definition' ? 'Term' : type === 'note' ? 'Label' : null;
  const previewKey = type === 'definition' ? 'Definition' : type === 'analogy' ? 'Analogy' : type === 'given' ? 'Given' : term.trim() || 'Take note';
  const match = source ? compareWithSource(plain(text), source) : null;

  return (
    <Sheet title="Edit box" sub={`${where} · ${kindWord}`} right={<UndoLink onClick={undo} disabled={!history.length} />} onClose={onCancel}>
      <div className="ed-stack">
        <div>
          <span className="ed-label">Box type</span>
          <div className="ed-chips" role="radiogroup" aria-label="Box type">
            {TYPES.map((t) => (
              <button key={t.id} type="button" role="radio" aria-checked={type === t.id} className={`ed-chip pill${type === t.id ? ' dark' : ''}`} onClick={() => type !== t.id && set({ type: t.id })}>
                {t.label}
              </button>
            ))}
          </div>
        </div>
        {termLabel && (
          <label>
            <span className="ed-label">{termLabel}</span>
            <input className="ed-input" value={term} onChange={(e) => set({ term: e.target.value.slice(0, 80) })} placeholder={type === 'definition' ? 'e.g. System' : 'e.g. Where a system ends'} />
          </label>
        )}
        <label>
          <span className="ed-label">Text</span>
          <textarea className="ed-area" value={text} onChange={(e) => set({ text: e.target.value })} rows={4} />
        </label>
        <SourceBox match={match} />
        <div>
          <div className="ed-preview-label" style={{ marginBottom: 8 }}>Preview</div>
          <div className={`ed-callout${type === 'definition' ? '' : ' note'}`}>
            <div className="k">{previewKey}</div>
            {type === 'definition' && term.trim() && <div className="t">{term}</div>}
            <div className="b">{plain(text) || 'Your text appears here.'}</div>
          </div>
        </div>
        <SheetActions onCancel={onCancel} onSave={() => { onSave(build()); onCancel(); }} disabled={!text.trim()} />
      </div>
    </Sheet>
  );
}
