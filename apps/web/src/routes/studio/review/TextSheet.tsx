import { useRef, useState } from 'react';
import { MathText } from '../../../components/MathText';
import type { ContentBlock } from '../../../types/note';
import { Sheet, UndoBar, useUndo } from './Sheet';

// 6.1 edit paragraph/list: marker formatting, list conversion, reader
// preview, draft save with 10-second undo. AI rewrite rows arrive with
// the model track — the sheet reserves their place (see below).
export function TextSheet({
  block,
  banner,
  preview,
  onSave,
  onInsertFormula,
  onCancel,
}: {
  block: Extract<ContentBlock, { type: 'paragraph' }> | Extract<ContentBlock, { type: 'bullets' }>;
  banner: string;
  preview?: string;
  onSave: (b: ContentBlock) => void;
  onInsertFormula: () => void;
  onCancel: () => void;
}) {
  const isList = block.type === 'bullets';
  const [text, setText] = useState(isList ? block.items.join('\n') : block.text);
  const [saving, setSaving] = useState(false);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const { saved, markSaved, undo } = useUndo<ContentBlock>(onSave);

  const wrap = (open: string, close: string) => {
    const el = taRef.current;
    if (!el) {
      setText(`${text}${open}text${close}`);
      return;
    }
    const start = el.selectionStart ?? text.length;
    const end = el.selectionEnd ?? text.length;
    const sel = text.slice(start, end) || 'text';
    setText(text.slice(0, start) + open + sel + close + text.slice(end));
    requestAnimationFrame(() => {
      try {
        el.focus();
        el.setSelectionRange(start + open.length + sel.length + close.length, start + open.length + sel.length + close.length);
      } catch { /* cosmetic */ }
    });
  };

  const toggleList = () => {
    if (isList) onSave({ type: 'paragraph', text: text.split('\n').filter((l) => l.trim()).join('\n') || text });
    else onSave({ type: 'bullets', items: text.split('\n').map((l) => l.trim()).filter(Boolean) });
    markSaved(block);
  };

  const save = () => {
    setSaving(true);
    try {
      const next: ContentBlock = isList
        ? { ...block, items: text.split('\n').map((l) => l.trim()).filter(Boolean) }
        : { ...block, text };
      onSave(next);
      markSaved(block);
    } finally {
      setSaving(false);
    }
  };

  const chip = (active: boolean): React.CSSProperties => ({
    padding: '6px 12px',
    borderRadius: 9999,
    border: '1px solid var(--border)',
    background: active ? 'var(--u-amber)' : 'var(--surface)',
    color: active ? 'var(--u-black)' : 'var(--text)',
    fontWeight: 800,
    fontSize: 12,
  });

  return (
    <Sheet eyebrow={banner} title={isList ? 'Edit list' : 'Edit paragraph'} preview={preview} onClose={onCancel}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <button type="button" onClick={() => wrap('*', '*')} style={chip(false)}><b>B</b> Bold</button>
        <button type="button" onClick={() => wrap('_', '_')} style={chip(false)}><i>I</i> Italic</button>
        <button type="button" onClick={toggleList} style={chip(isList)}>List</button>
        <button type="button" onClick={toggleList} style={chip(!isList)}>Paragraph</button>
        <button type="button" onClick={onInsertFormula} style={chip(false)}>f Formula</button>
      </div>
      <textarea
        ref={taRef}
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={isList ? 5 : 4}
        placeholder={isList ? 'One item per line…' : 'Paragraph text…'}
        style={{ width: '100%', marginTop: 10, padding: 12, border: '1px solid var(--border)', borderRadius: 12, fontSize: 14, lineHeight: 1.6, display: 'block' }}
      />
      {!!text.trim() && (
        <div style={{ marginTop: 8, background: 'var(--surface2)', border: '1px dashed var(--border)', borderRadius: 8, padding: '10px 12px' }}>
          <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: 1, color: 'var(--text3)', marginBottom: 4 }}>PREVIEW · WHAT STUDENTS SEE</div>
          <MathText html={text} />
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button type="button" onClick={onCancel} className="btn btn--white" style={{ flex: 1 }}>Cancel</button>
        <button type="button" onClick={save} disabled={saving} className="btn btn--amber" style={{ flex: 1 }}>
          {saving ? 'Saving…' : 'Save changes'}
        </button>
      </div>
      {saved && <UndoBar left={saved.left} onUndo={undo} />}
    </Sheet>
  );
}
