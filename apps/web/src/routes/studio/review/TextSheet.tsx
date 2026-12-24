import { useRef, useState } from 'react';
import type { ContentBlock } from '../../../types/note';
import { Sheet, SheetActions, Segmented, SourceBox, UndoLink } from './Sheet';
import { compareWithSource, type SourceDoc } from './source';
import { fromEdit, toEdit } from './rich';

type Form = 'paragraph' | 'bullets' | 'numbered';
type TextBlock = Extract<ContentBlock, { type: 'paragraph' }> | Extract<ContentBlock, { type: 'bullets' }>;

// 6.1 Edit text (handoff 24 Dec): Paragraph / Bullet list / Numbered list,
// Bold, Key term, List, Numbered and Formula buttons, the lecturer's notes
// beside it, Undo for the last change, then Cancel or Save.
export function TextSheet({
  block,
  where,
  source,
  onSave,
  onInsertFormula,
  onCancel,
}: {
  block: TextBlock;
  /** "Section 1 · 1.1" */
  where: string;
  source: SourceDoc | null;
  onSave: (b: ContentBlock) => void;
  onInsertFormula: () => void;
  onCancel: () => void;
}) {
  const startForm: Form = block.type === 'paragraph' ? 'paragraph' : block.ordered ? 'numbered' : 'bullets';
  const [form, setForm] = useState<Form>(startForm);
  const [text, setTextRaw] = useState(block.type === 'bullets' ? block.items.map((i) => toEdit(i).replace(/\n/g, ' ')).join('\n') : toEdit(block.text));
  const history = useRef<{ text: string; form: Form }[]>([]);
  const taRef = useRef<HTMLTextAreaElement>(null);

  const remember = () => {
    history.current.push({ text, form });
    if (history.current.length > 50) history.current.shift();
  };
  const setText = (v: string) => { remember(); setTextRaw(v); };
  const undo = () => {
    const last = history.current.pop();
    if (!last) return;
    setTextRaw(last.text);
    setForm(last.form);
  };

  // Wrap the selected words (or insert a placeholder) in a tag.
  const wrap = (open: string, close: string) => {
    const el = taRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const sel = text.slice(start, end) || 'words';
    setText(text.slice(0, start) + open + sel + close + text.slice(end));
    requestAnimationFrame(() => {
      try {
        el?.focus();
        const at = start + open.length + sel.length + close.length;
        el?.setSelectionRange(at, at);
      } catch { /* cosmetic */ }
    });
  };

  // Turn the selected lines into list lines (and switch the block to a list).
  const listify = (numbered: boolean) => {
    remember();
    setForm(numbered ? 'numbered' : 'bullets');
    // Paragraph sentences become one line each when there are no line breaks yet.
    if (!text.includes('\n')) setTextRaw(text.split(/(?<=[.!?])\s+/).filter(Boolean).join('\n'));
  };

  const changeForm = (f: Form) => {
    if (f === form) return;
    if (f === 'paragraph') { remember(); setForm(f); setTextRaw(text.split('\n').map((l) => l.trim()).filter(Boolean).join(' ')); return; }
    listify(f === 'numbered');
  };

  const save = () => {
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    const next: ContentBlock = form === 'paragraph'
      ? { type: 'paragraph', text: fromEdit(text.trim()) }
      : { type: 'bullets', items: lines.map((l) => fromEdit(l, false)), ...(form === 'numbered' ? { ordered: true } : {}) };
    onSave(next);
    onCancel();
  };

  const kind = form === 'paragraph' ? 'paragraph' : form === 'numbered' ? 'numbered list' : 'bullet list';
  const match = compareWithSource(text, source);

  return (
    <Sheet title="Edit text" sub={`${where} · ${kind}`} right={<UndoLink onClick={undo} />} onClose={onCancel}>
      <Segmented<Form>
        label="How the text is arranged"
        value={form}
        onChange={changeForm}
        options={[{ id: 'paragraph', label: 'Paragraph' }, { id: 'bullets', label: 'Bullet list' }, { id: 'numbered', label: 'Numbered list' }]}
      />
      <div>
        <label className="ed-label" htmlFor="ed-text">Text</label>
        <textarea
          id="ed-text"
          ref={taRef}
          className="ed-area"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={form === 'paragraph' ? 4 : 6}
          placeholder={form === 'paragraph' ? 'Write the paragraph…' : 'One item per line…'}
        />
      </div>
      <div className="ed-chips">
        <button type="button" className="ed-chip dark" onClick={() => wrap('**', '**')}><b>B</b> Bold</button>
        <button type="button" className="ed-chip" onClick={() => wrap('__', '__')}>Key term</button>
        <button type="button" className="ed-chip" onClick={() => listify(false)}>• List</button>
        <button type="button" className="ed-chip" onClick={() => listify(true)}>1. Numbered</button>
        <button type="button" className="ed-chip" onClick={onInsertFormula}>ƒ Formula</button>
      </div>
      <SourceBox match={match} />
      <SheetActions onCancel={onCancel} onSave={save} disabled={!text.trim()} />
    </Sheet>
  );
}
