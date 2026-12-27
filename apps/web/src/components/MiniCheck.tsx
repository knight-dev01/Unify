import { useState } from 'react';
import { Check, X } from 'lucide-react';
import type { MiniCheckQuestion } from '../types/note';
import { MathText, MathPlain } from './MathText';

/** The AI sometimes repeats the card's own label inside the question (bug handoff, 26 Dec). */
export function stripCheckLabel(text: string): string {
  const out = (text || '').replace(/^\s*(?:<(?:strong|b)>\s*)?(?:think it through|pulse check|section check|quick check)\s*(?:<\/(?:strong|b)>)?\s*[:.—–-]?\s*/i, '');
  return out.trim() ? out : text;
}

export function MiniCheck({ questions, subTitle, topicNum, subAbbr }: { questions: MiniCheckQuestion[]; subTitle: string; topicNum: number; subAbbr: string }) {
  return (
    // Student screens (docs/Unify_student screens, 5.1s): each part ends in a
    // "Pulse check" card; reveal questions sit under "Think it through".
    <div className="mini-check pulse-check" aria-label={`Pulse check: ${subTitle}`}>
      <div className="mini-check-header">
        <span className="mini-check-title">Pulse check</span>
      </div>
      {questions.map((q, idx) => (
        <MiniCheckItem key={`${topicNum}-${subAbbr}-${idx}`} q={q} id={`mc-${topicNum}-${subAbbr}-${idx}`} />
      ))}
    </div>
  );
}

function MiniCheckItem({ q, id }: { q: MiniCheckQuestion; id: string }) {
  const [revealed, setRevealed] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [fitb, setFitb] = useState('');
  const [fitbOk, setFitbOk] = useState<boolean | null>(null);

  if (q.type === 'mcq') {
    return (
      <div className="mc-mcq-item">
        <div className="mc-q">
          <MathPlain text={stripCheckLabel(q.question)} />
        </div>
        <div className="mc-mcq-opts">
          {q.options.map((opt, i) => {
            const isCorrect = i === q.correctIndex;
            const isSelected = selected === i;
            const show = selected !== null;
            return (
              <div
                key={i}
                className={`mc-mcq-opt ${show && isCorrect ? 'mc-correct' : ''} ${show && isSelected && !isCorrect ? 'mc-wrong' : ''} ${show ? 'mc-locked' : ''}`}
                onClick={() => selected === null && setSelected(i)}
              >
                <span className="mc-ltr">{String.fromCharCode(65 + i)}</span> <MathPlain text={opt} />
              </div>
            );
          })}
        </div>
        {selected !== null && (
          <div className="mc-mcq-fb" style={{ display: 'flex', gap: 6, alignItems: 'center', color: selected === q.correctIndex ? 'var(--u-good)' : 'var(--u-red)' }}>
            {selected === q.correctIndex ? <Check size={14} /> : <X size={14} />} {selected === q.correctIndex ? 'Correct!' : 'Not quite — correct highlighted'}
          </div>
        )}
      </div>
    );
  }
  if (q.type === 'fitb') {
    return (
      <div className="mc-fitb-item">
        <div className="mc-q">
          <MathPlain text={q.question} />
        </div>
        <div className="mc-fitb-row">
          <input className="mc-fitb-input" value={fitb} onChange={(e) => setFitb(e.target.value)} placeholder="Your answer…" />
          <button
            className="mc-fitb-btn"
            onClick={() => {
              const ok = q.acceptedAnswers.some((a) => a.trim().toLowerCase() === fitb.trim().toLowerCase());
              setFitbOk(ok);
            }}
          >
            Check
          </button>
        </div>
        {fitbOk !== null && (
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', color: fitbOk ? 'var(--u-good)' : 'var(--u-red)', fontSize: 11, marginTop: 6 }}>
            {fitbOk ? <Check size={12} /> : <X size={12} />}{' '}
            {fitbOk ? (
              'Correct!'
            ) : (
              // Accepted answers render through MathPlain (KaTeX) — a
              // formula answer must render, never show raw \(...\).
              <MathPlain text={`Accepted: ${q.acceptedAnswers.join(' OR ')}`} />
            )}
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="mc-reveal-item">
      <div className="mc-think">Think it through</div>
      <div className="mc-q">
        <MathPlain text={stripCheckLabel(q.question)} />
      </div>
      <button className="mc-reveal-btn" onClick={() => setRevealed(!revealed)}>
        {revealed ? 'Hide answer' : 'Reveal answer'}
      </button>
      {revealed && <MathText html={q.answer} className="mc-answer show" />}
    </div>
  );
}

