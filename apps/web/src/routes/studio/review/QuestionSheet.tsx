import { useState } from 'react';
import { MathText, MathPlain } from '../../../components/MathText';
import type { MiniCheckQuestion } from '../../../types/note';
import { Sheet, UndoBar, useUndo } from './Sheet';

const TYPES: { id: MiniCheckQuestion['type']; label: string }[] = [
  { id: 'mcq', label: 'Multiple choice' },
  { id: 'fitb', label: 'Fill in' },
  { id: 'reveal', label: 'Reveal' },
];

function blankOf(type: MiniCheckQuestion['type']): MiniCheckQuestion {
  switch (type) {
    case 'mcq':
      return { type: 'mcq', question: '', options: ['', ''], correctIndex: 0 };
    case 'fitb':
      return { type: 'fitb', question: '', acceptedAnswers: [''] };
    case 'reveal':
      return { type: 'reveal', question: '', answer: '' };
  }
}

// 6.3 edit question: type chips, tap-the-circle options, why-it-is-right,
// delete. Regenerate arrives with the model track.
export function QuestionSheet({
  question,
  banner,
  preview,
  onSave,
  onDelete,
  onCancel,
}: {
  question: MiniCheckQuestion;
  banner: string;
  preview?: string;
  onSave: (q: MiniCheckQuestion) => void;
  onDelete: () => void;
  onCancel: () => void;
}) {
  const [q, setQ] = useState<MiniCheckQuestion>(question);
  const { saved, markSaved, undo } = useUndo<MiniCheckQuestion>(onSave);

  const save = (next: MiniCheckQuestion) => {
    onSave(next);
    markSaved(question);
  };

  return (
    <Sheet eyebrow={banner} title="Edit question" preview={preview} onClose={onCancel}>
      <div style={{ fontSize: 11, fontWeight: 800, color: 'var(--u-good)' }}>WRITTEN BY AI · you can change anything</div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
        {TYPES.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setQ(q.type === t.id ? q : { ...blankOf(t.id), question: q.question })}
            style={{ padding: '8px 12px', borderRadius: 9999, border: 'none', background: q.type === t.id ? 'var(--u-amber)' : 'var(--surface2)', color: q.type === t.id ? 'var(--u-black)' : 'var(--text2)', fontWeight: 800, fontSize: 12 }}
          >
            {t.label}
          </button>
        ))}
      </div>
      <label style={{ display: 'block', fontSize: 13, fontWeight: 700, marginTop: 12 }}>
        Question
        <textarea value={q.question} onChange={(e) => setQ({ ...q, question: e.target.value } as MiniCheckQuestion)} rows={2} style={{ width: '100%', marginTop: 6, padding: 10, border: '1px solid var(--border)', borderRadius: 10, fontSize: 14, display: 'block' }} />
      </label>

      {q.type === 'mcq' && (
        <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="t-12 muted">Tap the circle to mark the right answer.</div>
          {q.options.map((o, i) => (
            <label key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '8px 10px', borderRadius: 10, background: i === q.correctIndex ? 'var(--u-green-tint, #eef7ee)' : 'var(--surface2)', border: i === q.correctIndex ? '1px solid var(--u-good)' : '1px solid var(--border)' }}>
              <input type="radio" name="correct" checked={i === q.correctIndex} onChange={() => setQ({ ...q, correctIndex: i })} style={{ width: 18, height: 18, accentColor: 'var(--u-good)' }} aria-label={`Mark option ${i + 1} correct`} />
              <input value={o} onChange={(e) => setQ({ ...q, options: q.options.map((x, j) => (j === i ? e.target.value : x)) })} placeholder={`Option ${String.fromCharCode(65 + i)}`} style={{ flex: 1, padding: 8, border: '1px solid var(--border)', borderRadius: 8, fontSize: 13, background: 'var(--surface)' }} />
              <button type="button" onClick={() => setQ({ ...q, options: q.options.filter((_, j) => j !== i), correctIndex: Math.min(q.correctIndex, q.options.length - 2) })} aria-label="Remove option" style={{ background: 'none', border: 'none', color: 'var(--text2)', fontSize: 16, padding: 4 }}>×</button>
            </label>
          ))}
          <button type="button" onClick={() => setQ({ ...q, options: [...q.options, ''] })} style={{ background: 'none', border: 'none', color: 'var(--u-good)', fontWeight: 700, fontSize: 13, alignSelf: 'flex-start' }}>
            + Add option
          </button>
        </div>
      )}

      {(q.type === 'fitb') && (
        <label style={{ display: 'block', fontSize: 13, fontWeight: 700, marginTop: 10 }}>
          Accepted answers (one per line)
          <textarea value={q.acceptedAnswers.join('\n')} onChange={(e) => setQ({ ...q, acceptedAnswers: e.target.value.split('\n') } as MiniCheckQuestion)} rows={2} style={{ width: '100%', marginTop: 6, padding: 10, border: '1px solid var(--border)', borderRadius: 10, fontSize: 14, display: 'block' }} />
        </label>
      )}

      {q.type === 'reveal' && (
        <label style={{ display: 'block', fontSize: 13, fontWeight: 700, marginTop: 10 }}>
          Answer (revealed)
          <textarea value={q.answer} onChange={(e) => setQ({ ...q, answer: e.target.value } as MiniCheckQuestion)} rows={2} style={{ width: '100%', marginTop: 6, padding: 10, border: '1px solid var(--border)', borderRadius: 10, fontSize: 14, display: 'block' }} />
        </label>
      )}

      <div style={{ marginTop: 12, background: 'var(--surface2)', borderRadius: 10, padding: '10px 12px' }}>
        <div style={{ fontSize: 11, fontWeight: 800, color: 'var(--text2)', letterSpacing: 1 }}>WHY THE ANSWER IS RIGHT</div>
        <div className="t-13" style={{ marginTop: 4, lineHeight: 1.5 }}>
          <RightAnswer q={q} />
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button type="button" onClick={onDelete} style={{ flex: 1, padding: 12, borderRadius: 12, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--u-red)', fontWeight: 700, fontSize: 13 }}>
          Delete
        </button>
        <button type="button" onClick={() => { save(q); onCancel(); }} className="btn btn--amber" style={{ flex: 2 }}>
          Save question
        </button>
      </div>
      {saved && <UndoBar left={saved.left} onUndo={undo} />}
    </Sheet>
  );
}

// Read-only correct-answer line for review display (shared copy).
export function RightAnswer({ q }: { q: MiniCheckQuestion }) {
  if (q.type === 'mcq') return <MathPlain text={q.options[q.correctIndex] || '—'} inline />;
  if (q.type === 'fitb') return <>{(q.acceptedAnswers || []).filter(Boolean).join(' / ') || '—'}</>;
  return <MathText html={q.answer || '—'} />;
}
