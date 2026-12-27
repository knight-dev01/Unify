import { useState } from 'react';
import type { MiniCheckQuestion } from '../types/note';
import { MathText, MathPlain } from './MathText';
import { sameWords } from '../lib/mathAnswer';
import { stripCheckLabel } from './MiniCheck';

// Student screens (docs/Unify_student screens, 5.1s): every section ends in a
// "Section check": numbered questions answered first, then marked together with
// "Check my answers". Reveal-type questions are self-checked and not scored.
export function SectionCheck({ questions, idBase }: { questions: MiniCheckQuestion[]; idBase: string }) {
  const [picks, setPicks] = useState<Record<number, number>>({});
  const [typed, setTyped] = useState<Record<number, string>>({});
  const [revealed, setRevealed] = useState<Record<number, boolean>>({});
  const [checked, setChecked] = useState(false);
  // Bug handoff (26 Dec): a typed answer has its own Check button beside the box.
  const [typedChecked, setTypedChecked] = useState<Record<number, boolean>>({});

  const scored = questions.map((q, i) => ({ q, i })).filter(({ q }) => q.type !== 'reveal');
  const isRight = (q: MiniCheckQuestion, i: number): boolean => {
    if (q.type === 'mcq') return picks[i] === q.correctIndex;
    if (q.type === 'fitb') {
      const a = typed[i] || '';
      return a.trim().length > 0 && q.acceptedAnswers.some((x) => sameWords(x, a));
    }
    return false;
  };
  const right = scored.filter(({ q, i }) => isRight(q, i)).length;
  const answered = scored.filter(({ q, i }) => (q.type === 'mcq' ? picks[i] !== undefined : (typed[i] || '').trim().length > 0)).length;

  const missed = checked ? scored.filter(({ q, i }) => !isRight(q, i)).map(({ i }) => i) : [];
  // S26a: "Try question 3 again" clears only the missed answers; the right
  // ones stay picked and are marked again on the next check.
  const retry = () => {
    setPicks((p) => { const n = { ...p }; missed.forEach((i) => delete n[i]); return n; });
    setTyped((t) => { const n = { ...t }; missed.forEach((i) => delete n[i]); return n; });
    setTypedChecked((t) => { const n = { ...t }; missed.forEach((i) => delete n[i]); return n; });
    setChecked(false);
  };
  const retryLabel = missed.length === 1 ? `Try question ${missed[0] + 1} again` : `Try the ${missed.length} you missed again`;

  return (
    <section className="section-check" aria-label="Section check">
      <div className="section-check-head">
        <span className="section-check-title">Section check</span>
        <span className="section-check-count" role={checked ? 'status' : undefined}>
          {checked ? `${right} / ${scored.length}` : `${questions.length} question${questions.length === 1 ? '' : 's'}`}
        </span>
      </div>
      <p className="section-check-intro">
        {!checked
          ? 'Answer these before you move on. They cover everything in this section.'
          : missed.length === 0
            ? 'All right. Carry on to the next part of the week.'
            : `Look over the ${missed.length === 1 ? 'one' : `${missed.length}`} you missed, then carry on.`}
      </p>
      {questions.map((q, i) => {
        const id = `${idBase}-${i}`;
        const marked = checked || (q.type === 'fitb' && !!typedChecked[i]);
        const ok = marked && q.type !== 'reveal' ? isRight(q, i) : null;
        return (
          <div key={id} className="sc-q">
            <div className="sc-q-text">
              {i + 1}. <MathPlain text={stripCheckLabel(q.question)} inline />
            </div>
            {q.type === 'mcq' && (
              <div className="sc-opts" role="radiogroup" aria-label={`Question ${i + 1}`}>
                {q.options.map((opt, oi) => {
                  const picked = picks[i] === oi;
                  // Marked: the right option green; a wrong pick yellow (S26a).
                  const cls = checked ? (oi === q.correctIndex ? 'sc-correct' : picked ? 'sc-wrong' : '') : picked ? 'sc-picked' : '';
                  return (
                    <button
                      key={oi}
                      type="button"
                      role="radio"
                      aria-checked={picked}
                      disabled={checked}
                      className={`sc-opt ${cls}`}
                      onClick={() => setPicks((p) => ({ ...p, [i]: oi }))}
                    >
                      <span className="sc-ltr">{String.fromCharCode(65 + oi)}</span>
                      <span><MathPlain text={opt} inline /></span>
                    </button>
                  );
                })}
              </div>
            )}
            {q.type === 'fitb' && (
              <>
                <div className="sc-fitb-row">
                  <input
                    className={`mc-fitb-input sc-input${marked ? (ok ? ' sc-input--ok' : ' sc-input--bad') : ''}`}
                    aria-label={`Answer to question ${i + 1}`}
                    placeholder="Your answer"
                    value={typed[i] || ''}
                    disabled={checked}
                    onChange={(e) => { const v = e.target.value; setTyped((t) => ({ ...t, [i]: v })); setTypedChecked((t) => ({ ...t, [i]: false })); }}
                    onKeyDown={(e) => { if (e.key === 'Enter' && (typed[i] || '').trim()) setTypedChecked((t) => ({ ...t, [i]: true })); }}
                  />
                  <button
                    type="button"
                    className="sc-fitb-check"
                    disabled={checked || !(typed[i] || '').trim()}
                    onClick={() => setTypedChecked((t) => ({ ...t, [i]: true }))}
                  >
                    Check
                  </button>
                </div>
                {marked && ok && <div className="sc-fb" style={{ color: 'var(--u-good)' }}>Correct</div>}
                {marked && !ok && (
                  <div className="sc-fb sc-fb--bad">
                    <MathPlain text={`Accepted: ${q.acceptedAnswers.join(' OR ')}`} inline />
                  </div>
                )}
              </>
            )}
            {q.type === 'reveal' && (
              <>
                <button type="button" className="mc-reveal-btn" onClick={() => setRevealed((r) => ({ ...r, [i]: !r[i] }))}>
                  {revealed[i] ? 'Hide answer' : 'Reveal answer'}
                </button>
                {revealed[i] && <MathText html={q.answer} className="mc-answer show" />}
              </>
            )}
            {ok !== null && (() => {
              // "Right." / "Not quite." then why: the mistake the wrong pick
              // tests, or the author's explanation.
              const why = q.type === 'mcq' ? (!ok && picks[i] !== undefined ? q.mistakes?.[picks[i]] : '') || q.why || '' : '';
              const answered = q.type === 'mcq' ? picks[i] !== undefined : (typed[i] || '').trim().length > 0;
              return (
                <div className={`sc-fb ${ok ? 'sc-fb--ok' : 'sc-fb--bad'}`}>
                  <b>{ok ? 'Right.' : answered ? 'Not quite.' : 'Not answered.'}</b>{' '}
                  {why ? <MathPlain text={why} inline /> : !ok && q.type === 'mcq' ? 'The right answer is marked.' : null}
                </div>
              );
            })()}
          </div>
        );
      })}
      {scored.length > 0 &&
        (checked ? (
          <div className="sc-result">
            <b>
              {right} of {scored.length} right
            </b>
            {missed.length > 0 && (
              <button type="button" className="sc-again" onClick={retry}>
                {retryLabel}
              </button>
            )}
          </div>
        ) : (
          <button type="button" className="sc-submit" disabled={answered === 0} onClick={() => setChecked(true)}>
            Check my answers
          </button>
        ))}
    </section>
  );
}
