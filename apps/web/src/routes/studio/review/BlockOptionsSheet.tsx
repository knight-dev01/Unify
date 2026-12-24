import { useState } from 'react';
import { Sheet, UndoLink } from './Sheet';

// 6.5 block options (hold a block): edit, change type, move, duplicate, add
// below, move to another section, delete (with Undo on the page).
export type BlockAction = 'edit' | 'up' | 'down' | 'duplicate' | 'add' | 'delete';

export type TypeChoice = { id: string; label: string };

export function BlockOptionsSheet({
  where,
  canUp,
  canDown,
  types,
  sections,
  onAction,
  onChangeType,
  onMoveTo,
  onUndo,
  onCancel,
}: {
  /** "Section 2 · 2.1 · “Take note” box" */
  where: string;
  canUp: boolean;
  canDown: boolean;
  /** Types this block can turn into (empty when it can't change type). */
  types: TypeChoice[];
  /** Other sections it can move to: index + label. */
  sections: { ti: number; label: string }[];
  onAction: (a: BlockAction) => void;
  onChangeType: (id: string) => void;
  onMoveTo: (ti: number) => void;
  /** Take back the last change on the page (null when there is none). */
  onUndo: (() => void) | null;
  onCancel: () => void;
}) {
  const [view, setView] = useState<'menu' | 'type' | 'move'>('menu');
  if (view === 'type') {
    return (
      <Sheet title="Change type" sub={where} closeX onClose={onCancel}>
        <div className="ed-menu">
          {types.map((t) => (
            <button key={t.id} type="button" onClick={() => onChangeType(t.id)}><span className="i" aria-hidden="true">⇄</span><span><b>{t.label}</b></span></button>
          ))}
          <button type="button" onClick={() => setView('menu')}><span className="i" aria-hidden="true">‹</span><span><b>Back</b></span></button>
        </div>
      </Sheet>
    );
  }
  if (view === 'move') {
    return (
      <Sheet title="Move to another section" sub={where} closeX onClose={onCancel}>
        <div className="ed-menu">
          {sections.map((s) => (
            <button key={s.ti} type="button" onClick={() => onMoveTo(s.ti)}><span className="i" aria-hidden="true">⇥</span><span><b>{s.label}</b><small>Goes to the end of that section</small></span></button>
          ))}
          <button type="button" onClick={() => setView('menu')}><span className="i" aria-hidden="true">‹</span><span><b>Back</b></span></button>
        </div>
      </Sheet>
    );
  }
  const sectionList = sections.map((s) => s.label.replace(/^Section /, ''));
  const sectionWords = sectionList.length > 1 ? `Section ${sectionList.slice(0, -1).join(', ')} or ${sectionList[sectionList.length - 1]}` : sectionList.length ? `Section ${sectionList[0]}` : '';
  return (
    <Sheet title="Block options" sub={where} right={<UndoLink onClick={() => onUndo?.()} disabled={!onUndo} />} onClose={onCancel}>
      <div className="ed-menu">
        <button type="button" onClick={() => onAction('edit')}><span className="i" aria-hidden="true">✎</span><span><b>Edit</b></span></button>
        {types.length > 0 && (
          <button type="button" onClick={() => setView('type')}><span className="i" aria-hidden="true">⇄</span><span><b>Change type</b><small>{types.map((t) => t.label.toLowerCase()).slice(0, 3).join(', ')}{types.length > 3 ? '…' : ''}</small></span></button>
        )}
        <button type="button" disabled={!canUp} onClick={() => onAction('up')}><span className="i" aria-hidden="true">↑</span><span><b>Move up</b></span></button>
        <button type="button" disabled={!canDown} onClick={() => onAction('down')}><span className="i" aria-hidden="true">↓</span><span><b>Move down</b></span></button>
        <button type="button" onClick={() => onAction('duplicate')}><span className="i" aria-hidden="true">⧉</span><span><b>Duplicate</b></span></button>
        <button type="button" onClick={() => onAction('add')}><span className="i" aria-hidden="true">+</span><span><b>Add a block below</b><small>Text, list, box, formula, diagram, example</small></span></button>
        {sections.length > 0 && (
          <button type="button" onClick={() => setView('move')}><span className="i" aria-hidden="true">⇥</span><span><b>Move to another section</b><small>{sectionWords}</small></span></button>
        )}
        <button type="button" onClick={() => onAction('delete')}><span className="i" aria-hidden="true">🗑</span><span><b>Delete block</b><small>You can undo this</small></span></button>
      </div>
    </Sheet>
  );
}
