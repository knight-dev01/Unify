import type { UnifyNote } from '../../../types/note';
import { MathPlain, MathText } from '../../../components/MathText';
import { eoqKey, passLabel } from './model';

// 5.4 week assessment: every exam question with Keep / Edit, then publish.
export function ReviewAssessment({
  note,
  kept,
  onKeep,
  onEditEoq,
  onPublish,
  publishing,
  allReady,
}: {
  note: UnifyNote;
  kept: Record<string, boolean>;
  onKeep: (key: string) => void;
  onEditEoq: (qi: number) => void;
  onPublish: () => void;
  publishing: boolean;
  allReady: boolean;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div>
        <div className="t-13" style={{ fontWeight: 800, letterSpacing: 1, color: 'var(--text2)', marginTop: 8 }}>
          WEEK ASSESSMENT · {note.eoq.questions.length} QUESTIONS
        </div>
        <h2 style={{ fontFamily: 'var(--fd)', fontWeight: 800, fontSize: 20, margin: '4px 0 0' }}>Week assessment</h2>
        <p className="t-13 muted" style={{ margin: '4px 0 0' }}>
          {note.eoq.questions.length} questions from all sections, {passLabel(note)}
          {note.eoq.timerMinutes ? ` · ${note.eoq.timerMinutes} min` : ''}.
        </p>
      </div>
      {note.eoq.questions.map((q, qi) => {
        const key = eoqKey(q.number, q.question);
        const isKept = !!kept[key];
        return (
          <div key={key} style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 12 }}>
            <div style={{ fontSize: 11, fontWeight: 800, color: 'var(--text2)' }}>
              QUESTION {q.number} · Section {q.topicRef || '?'} · {q.type.toUpperCase()}
            </div>
            <div style={{ fontSize: 14, fontWeight: 700, marginTop: 4 }}><MathPlain text={q.question} inline /></div>
            {q.type === 'fitb' && (
              <div className="t-13 muted" style={{ marginTop: 4 }}>Answer: {(q.acceptedAnswers || []).join(' / ') || '—'}</div>
            )}
            {q.type === 'number' && (
              <div className="t-13 muted" style={{ marginTop: 4 }}>
                Answer: {q.answer ?? '—'}{q.tolerance ? ` ± ${q.tolerance}` : ''}{q.unit ? ` ${q.unit}` : ''}
              </div>
            )}
            {q.type === 'maths' && (
              <div className="t-13 muted" style={{ marginTop: 4 }}>Answer: {(q.acceptedAnswers || []).join(' / ') || '—'}</div>
            )}
            {q.feedback && (q.feedback.correct || q.feedback.wrong) && (
              <div className="t-12 muted" style={{ marginTop: 4 }}>
                {q.feedback.correct ? <MathText html={`✓ ${q.feedback.correct}`} /> : null}
                {q.feedback.wrong ? <MathText html={`✗ ${q.feedback.wrong}`} /> : null}
              </div>
            )}
            {q.type === 'mcq' && (() => {
              // EOQ stores the answer as a letter ("A"); fall back to first.
              const correctIdx = q.correct ? 'ABCD'.indexOf(q.correct.trim().toUpperCase()) : 0;
              return (
                <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {(q.options || []).map((o, oi) => (
                    <div key={oi} style={{ fontSize: 13, padding: '6px 8px', borderRadius: 8, background: oi === correctIdx ? 'var(--u-green)' : 'var(--surface2)', color: oi === correctIdx ? '#0a0a0a' : 'var(--text)' }}>
                      {String.fromCharCode(65 + oi)}. {o}{oi === correctIdx ? ' ✓' : ''}
                    </div>
                  ))}
                </div>
              );
            })()}
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <button
                type="button"
                onClick={() => onKeep(key)}
                style={{ flex: 1, padding: 8, borderRadius: 9999, border: 'none', background: isKept ? 'var(--u-green)' : 'var(--surface2)', color: isKept ? '#0a0a0a' : 'var(--text)', fontWeight: 800, fontSize: 12 }}
              >
                {isKept ? 'Kept ✓' : 'Keep'}
              </button>
              <button
                type="button"
                onClick={() => onEditEoq(qi)}
                style={{ flex: 1, padding: 8, borderRadius: 9999, border: '1px solid var(--border)', background: 'var(--surface)', fontWeight: 700, fontSize: 12 }}
              >
                Edit
              </button>
            </div>
          </div>
        );
      })}
      {note.eoq.questions.length === 0 && (
        <div className="t-13 muted" style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 16, textAlign: 'center' }}>
          No assessment questions yet — add them in the editor.
        </div>
      )}
      <button type="button" onClick={onPublish} disabled={publishing || !allReady} className="btn btn--amber btn--block" style={{ opacity: !allReady ? 0.55 : 1 }}>
        {publishing ? 'Publishing…' : 'Publish week'}
      </button>
    </div>
  );
}
