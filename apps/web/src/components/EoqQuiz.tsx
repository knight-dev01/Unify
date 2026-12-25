import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, Clock, CopyX, Flag, List, RotateCcw, X } from 'lucide-react';
import type { EOQ } from '../types/note';
import { api } from '../lib/api';
import { MathPlain } from './MathText';
import { mathsMatches, numberMatches } from '../lib/mathAnswer';
import { assessmentMinutes } from '../lib/assessment';
import { play } from '../lib/sound';
import { sayPraise } from '../lib/welcomeVoice';
import '../styles/assessment.css';

// Week assessment (handoff S28–S32): a start screen that says what is coming,
// one question at a time under one timer (it starts at Start and submits
// itself at zero), then the results with what to read again. Nothing is
// marked until the student submits. Written answers (S29b) are marked by the
// student against the model answer; the score is saved once they have.
type Q = EOQ['questions'][number];
const PASS_PCT = 60;

function mcqCorrectIndex(q: Q): number | null {
  if (q.type !== 'mcq' || !q.options || !q.correct) return null;
  const i = q.correct.trim().toUpperCase().charCodeAt(0) - 65;
  return i >= 0 && i < q.options.length ? i : null;
}
function accepted(q: Q): string[] {
  if (q.type !== 'fitb' && q.type !== 'maths') return [];
  if (q.acceptedAnswers && q.acceptedAnswers.length) return q.acceptedAnswers.filter((a) => a.trim());
  return q.correct ? [q.correct] : [];
}
function writtenCorrect(q: Q, typed: string): boolean {
  const v = typed.trim();
  if (!v) return false;
  if (q.type === 'number') return typeof q.answer === 'number' && numberMatches(v, q.answer, q.tolerance);
  if (q.type === 'maths') return mathsMatches(v, accepted(q));
  return accepted(q).some((a) => a.trim().toLowerCase() === v.toLowerCase());
}
const gradeableQ = (q: Q) =>
  q.type === 'mcq' ? mcqCorrectIndex(q) !== null
    : q.type === 'number' ? typeof q.answer === 'number'
      : q.type === 'short' ? !!q.modelAnswer?.trim()
        : accepted(q).length > 0;

/** The right answer, in words, for the results list. */
function rightAnswer(q: Q): string {
  if (q.type === 'mcq') { const i = mcqCorrectIndex(q); return i !== null && q.options ? q.options[i] : ''; }
  if (q.type === 'number') return typeof q.answer === 'number' ? `${q.answer}${q.unit ? ` ${q.unit}` : ''}` : '';
  if (q.type === 'short') return q.modelAnswer || '';
  return accepted(q)[0] || '';
}

const HINT: Record<Q['type'], string> = {
  mcq: 'Answer in any order. Answers show after you submit.',
  fitb: 'Type the missing word. Answers show after you submit.',
  number: 'Numbers only. Round to 3 decimal places if needed.',
  maths: 'Use the maths keys. Greek letters like τ are under αβγ.',
  short: 'Write it in your own words. After you submit, you see the model answer and mark yourself against it.',
};

// S31 maths keys: four sets. Each key's label, and what it types.
type KeySet = '123' | 'fx' | 'greek' | 'units';
const KEYSETS: Record<KeySet, string[]> = {
  '123': ['7', '8', '9', '÷', '(', ')', '4', '5', '6', '×', '−', '+', '1', '2', '3', '^', '²', '³', '0', '.', '=', 'π', 'e', '⌫'],
  fx: ['7', '8', '9', '÷', '(', ')', '4', '5', '6', '×', 'xʸ', '√x', '1', '2', '3', '−', 'a/b', 'π', '0', '.', 'ρ', '+', '×10ⁿ', '⌫'],
  greek: ['α', 'β', 'γ', 'δ', 'ε', 'θ', 'λ', 'μ', 'ρ', 'σ', 'τ', 'φ', 'ω', 'Δ', 'η', 'ζ', 'κ', 'ν', 'ξ', 'ψ', 'Ω', 'Φ', 'Σ', '⌫'],
  units: ['s', 'm', 'kg', 'N', 'J', 'W', 'Pa', 'V', 'A', 'Ω', 'Hz', 'K', 'm/s', 'm/s²', 'm²', 'm³', 'm³/s', 'rad/s', 'N·m', 'kW', 'kPa', '°C', 'min', '⌫'],
};
const TYPES: Record<string, string> = { 'xʸ': '^', '√x': '√(', 'a/b': '/', '×10ⁿ': '×10^' };
const KEY_LABEL: Record<string, string> = { '⌫': 'Delete', '√x': 'Square root', 'xʸ': 'Power', 'a/b': 'Fraction', '×10ⁿ': 'Times ten to the power' };

type Saved = { startedAt: number; picked: Record<number, number>; typed: Record<number, string>; idx: number };

export default function EoqQuiz({
  eoq,
  course,
  week,
  preview = false,
  weekTitle,
  sections,
  author,
  onOpenSection,
  onContinue,
}: {
  eoq: EOQ;
  course: string;
  week: number;
  preview?: boolean;
  weekTitle?: string;
  /** The week's sections, for "From all N sections" and "Worth another look". */
  sections?: { number: number; title: string }[];
  /** Who set the questions ("Time and questions set by …"). */
  author?: string;
  onOpenSection?: (topicNumber: number) => void;
  onContinue?: () => void;
}) {
  const qs = eoq.questions;
  const store = `unify.eoq.${course.trim().toUpperCase()}|${week}`;
  const timerSec = assessmentMinutes(eoq) * 60;
  const [stage, setStage] = useState<'start' | 'run' | 'done'>('start');
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [finishedAt, setFinishedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState<Record<number, number>>({});
  const [typed, setTyped] = useState<Record<number, string>>({});
  // Keep the reader's floating controls off the maths keys while the clock runs.
  useEffect(() => {
    if (stage !== 'run') return;
    document.body.classList.add('asm-running');
    return () => document.body.classList.remove('asm-running');
  }, [stage]);
  const [selfMark, setSelfMark] = useState<Record<number, boolean>>({});
  const [listOpen, setListOpen] = useState(false);
  const [keys, setKeys] = useState<KeySet | null>(null);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [recorded, setRecorded] = useState(false);
  const [nextWeekOpen, setNextWeekOpen] = useState<boolean | null>(null);
  const mathInput = useRef<HTMLInputElement>(null);

  // A refresh mid-assessment carries on with the same clock and answers.
  useEffect(() => {
    if (preview) return;
    try {
      const raw = sessionStorage.getItem(store);
      if (!raw) return;
      const s = JSON.parse(raw) as Saved;
      if (!s || typeof s.startedAt !== 'number') return;
      setPicked(s.picked || {});
      setTyped(s.typed || {});
      setIdx(Math.min(Math.max(0, s.idx || 0), Math.max(qs.length - 1, 0)));
      setStartedAt(s.startedAt);
      setStage('run');
    } catch { /* start fresh */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store]);
  useEffect(() => {
    if (preview || stage !== 'run' || !startedAt) return;
    try { sessionStorage.setItem(store, JSON.stringify({ startedAt, picked, typed, idx } satisfies Saved)); } catch { /* private mode */ }
  }, [preview, stage, startedAt, picked, typed, idx, store]);

  // Does passing open another week? Only say so when there is one.
  useEffect(() => {
    if (preview || !course.trim()) return;
    let cancelled = false;
    api.courseWeeks(course).then((r) => { if (!cancelled) setNextWeekOpen(r.weeks.some((w) => w.week === week + 1)); }).catch(() => { if (!cancelled) setNextWeekOpen(null); });
    return () => { cancelled = true; };
  }, [course, week, preview]);

  const gradeable = qs.map(gradeableQ);
  const answered = qs.map((q, i) => (q.type === 'mcq' ? picked[i] !== undefined : (typed[i] || '').trim().length > 0));
  const correct = qs.map((q, i) => {
    if (!gradeable[i] || !answered[i]) return false;
    if (q.type === 'mcq') return picked[i] === mcqCorrectIndex(q);
    if (q.type === 'short') return selfMark[i] === true;
    return writtenCorrect(q, typed[i] || '');
  });
  const toSelfMark = qs.map((q, i) => i).filter((i) => qs[i].type === 'short' && gradeable[i] && answered[i] && selfMark[i] === undefined);
  const total = gradeable.filter(Boolean).length;
  const score = correct.filter(Boolean).length;
  const pct = total ? Math.round((score / total) * 100) : 0;
  const passAt = eoq.passMark && eoq.passMark > 0 ? Math.min(eoq.passMark, Math.max(total, 1)) : Math.ceil((total * PASS_PCT) / 100);
  const marked = stage === 'done' && toSelfMark.length === 0;
  const passed = marked && total > 0 && score >= passAt;
  const timeLeft = stage === 'run' && startedAt ? Math.max(0, timerSec - Math.floor((now - startedAt) / 1000)) : timerSec;
  const sectionCount = sections?.length || new Set(qs.map((q) => String(q.topicRef || '').split('.')[0]).filter(Boolean)).size;

  const finish = () => {
    setStage('done');
    setFinishedAt(Date.now());
    setKeys(null);
    setListOpen(false);
    setConfirmSubmit(false);
    try { sessionStorage.removeItem(store); } catch { /* ignore */ }
    if (typeof window !== 'undefined') window.scrollTo?.({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    if (stage !== 'run') return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [stage]);
  // Time is up: submit what is there.
  useEffect(() => {
    if (stage === 'run' && startedAt && timeLeft === 0) finish();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, startedAt, timeLeft]);

  // Saved once everything is marked (written answers by the student).
  useEffect(() => {
    if (!marked || total === 0 || recorded || preview) return;
    setRecorded(true);
    const asked = qs.map((_, i) => i).filter((i) => gradeable[i]);
    const wrong = asked.filter((i) => !correct[i]);
    api.quizAttempt(course, week, score, total, { asked, wrong }).catch(() => {});
    if (asked.length && !wrong.length) { play('finish'); sayPraise('perfect'); }
    else if (passed) play('finish');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marked, total, recorded, preview]);

  const start = () => {
    setPicked({});
    setTyped({});
    setSelfMark({});
    setIdx(0);
    setRecorded(false);
    setFinishedAt(null);
    const t = Date.now();
    setStartedAt(t);
    setNow(t);
    setStage('run');
  };

  // Words for "Worth another look": each section a missed question came from.
  const lookAgain = useMemo(() => {
    if (!marked) return [];
    const seen = new Set<number>();
    const out: { number: number; title: string }[] = [];
    qs.forEach((q, i) => {
      if (!gradeable[i] || correct[i]) return;
      const n = Number(String(q.topicRef || '').split('.')[0]);
      if (!n || seen.has(n)) return;
      seen.add(n);
      out.push({ number: n, title: sections?.find((s) => s.number === n)?.title || '' });
    });
    return out.sort((a, b) => a.number - b.number);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marked, picked, typed, selfMark, sections]);

  if (!qs.length) return null;

  // ---- S28 · start -----------------------------------------------------
  if (stage === 'start') {
    const mins = Math.round(timerSec / 60);
    return (
      <div className="asm">
        <h2 className="asm-h1">Week {week}<br />assessment</h2>
        <p className="asm-lead">{[weekTitle, course].filter(Boolean).join(' · ')}</p>
        <div className="asm-card asm-facts">
          <div className="asm-fact">
            <span className="asm-ico" aria-hidden="true"><List size={18} /></span>
            <span><b>{qs.length} question{qs.length === 1 ? '' : 's'}</b>
              <small>{sectionCount > 1 ? `From all ${sectionCount} sections. ` : ''}Answer in any order; answers show after you submit.</small></span>
          </div>
          <div className="asm-fact">
            <span className="asm-ico" aria-hidden="true"><Clock size={18} /></span>
            <span><b>{mins} minute{mins === 1 ? '' : 's'}</b>
              <small>One timer for the whole assessment. It starts when you tap Start, and it submits itself at zero.</small></span>
          </div>
          <div className="asm-fact">
            <span className="asm-ico" aria-hidden="true"><Flag size={18} /></span>
            <span><b>Pass mark {passAt} of {total}</b>
              <small>{nextWeekOpen ? `Passing opens Week ${week + 1}.` : 'Passing clears this week.'}</small></span>
          </div>
          <div className="asm-fact">
            <span className="asm-ico" aria-hidden="true"><CopyX size={18} /></span>
            <span><b>No copying</b>
              <small>Copying the questions is turned off until you finish. Please keep them off screenshots too.</small></span>
          </div>
        </div>
        {author && <p className="asm-note">Time and questions set by {author}, your course contributor</p>}
        {preview && <p className="asm-note">Preview: your answers are not saved.</p>}
        <button type="button" className="asm-btn" onClick={start}>Start assessment</button>
      </div>
    );
  }

  // ---- S29–S31 · one question at a time ---------------------------------
  if (stage === 'run') {
    const q = qs[idx];
    const last = idx === qs.length - 1;
    const left = qs.length - answered.filter(Boolean).length;
    const mm = String(Math.floor(timeLeft / 60)).padStart(2, '0');
    const ss = String(timeLeft % 60).padStart(2, '0');
    const setT = (v: string) => setTyped((t) => ({ ...t, [idx]: v }));
    const pressKey = (k: string) => {
      const el = mathInput.current;
      const cur = typed[idx] || '';
      const a = el?.selectionStart ?? cur.length;
      const b = el?.selectionEnd ?? cur.length;
      let next = cur;
      let caret = a;
      if (k === '⌫') {
        if (a !== b) { next = cur.slice(0, a) + cur.slice(b); caret = a; }
        else if (a > 0) { next = cur.slice(0, a - 1) + cur.slice(a); caret = a - 1; }
      } else {
        const ins = keys === 'units' ? ` ${k}` : TYPES[k] ?? k;
        next = cur.slice(0, a) + ins + cur.slice(b);
        caret = a + ins.length;
      }
      setT(next);
      requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(caret, caret); });
    };
    const moveCaret = (d: number) => {
      const el = mathInput.current;
      if (!el) return;
      const p = Math.min(Math.max(0, (el.selectionStart ?? 0) + d), el.value.length);
      el.focus();
      el.setSelectionRange(p, p);
    };
    const go = (i: number) => { setIdx(i); setKeys(null); setListOpen(false); setConfirmSubmit(false); };
    const words = (typed[idx] || '').trim().split(/\s+/).filter(Boolean).length;

    return (
      <div className="asm asm--run" onCopy={(e) => e.preventDefault()} onCut={(e) => e.preventDefault()} onContextMenu={(e) => e.preventDefault()}>
        <div className="asm-top">
          <span className="asm-k" role="timer" aria-live="off">
            Question {idx + 1} of {qs.length} · <span className={timeLeft <= 60 ? 'asm-late' : ''}>{mm}:{ss} left</span>
          </span>
          <button type="button" className="asm-link" aria-expanded={listOpen} onClick={() => setListOpen((v) => !v)}>Questions {listOpen ? '▴' : '▾'}</button>
        </div>
        <div className="asm-bars" aria-hidden="true">
          {qs.map((_, i) => <span key={i} className={i === idx ? 'now' : answered[i] ? 'done' : ''} />)}
        </div>
        {listOpen && (
          <div className="asm-card asm-list" role="list">
            {qs.map((qq, i) => (
              <button key={i} type="button" role="listitem" className={`asm-list-row${i === idx ? ' now' : ''}`} onClick={() => go(i)}>
                <span className={`asm-dot${answered[i] ? ' on' : ''}`}>{i + 1}</span>
                <span className="asm-list-t"><MathPlain text={qq.question} inline /></span>
                <span className="asm-list-s">{answered[i] ? 'Answered' : 'Not yet'}</span>
              </button>
            ))}
          </div>
        )}

        <div className="asm-card asm-q">
          <div className="asm-q-head">
            <span className="asm-eyebrow">Week {week} assessment</span>
            <span className="asm-pill">Question {idx + 1} of {qs.length}</span>
          </div>
          <p className="asm-hint">{HINT[q.type]}</p>
          <div className="asm-q-text">{idx + 1}. <MathPlain text={q.question} inline /></div>

          {q.type === 'mcq' && (
            <div className="asm-opts" role="radiogroup" aria-label={`Question ${idx + 1}`}>
              {(q.options || []).map((opt, oi) => (
                <button key={oi} type="button" role="radio" aria-checked={picked[idx] === oi} className={`asm-opt${picked[idx] === oi ? ' on' : ''}`} onClick={() => setPicked((p) => ({ ...p, [idx]: oi }))}>
                  <span className="asm-letter">{String.fromCharCode(65 + oi)}</span>
                  <MathPlain text={opt} inline />
                </button>
              ))}
            </div>
          )}
          {q.type === 'fitb' && (
            <input className="asm-input" value={typed[idx] || ''} onChange={(e) => setT(e.target.value)} placeholder="Type the missing word…" aria-label={`Answer to question ${idx + 1}`} autoComplete="off" />
          )}
          {q.type === 'short' && (
            <>
              <textarea className="asm-input" rows={6} value={typed[idx] || ''} onChange={(e) => setT(e.target.value)} placeholder="Write your answer…" aria-label={`Answer to question ${idx + 1}`} />
              <span className="asm-count">{words} word{words === 1 ? '' : 's'}</span>
            </>
          )}
          {q.type === 'number' && (
            <div className="asm-unitrow">
              <input className="asm-input" inputMode="decimal" value={typed[idx] || ''} onChange={(e) => setT(e.target.value)} placeholder="Your answer" aria-label={`Answer to question ${idx + 1}`} autoComplete="off" />
              {q.unit && <span className="asm-unit">{q.unit}</span>}
            </div>
          )}
          {q.type === 'maths' && (
            <div className="asm-unitrow">
              <input
                ref={mathInput}
                className="asm-input"
                value={typed[idx] || ''}
                inputMode={keys ? 'none' : 'text'}
                onChange={(e) => setT(e.target.value)}
                onFocus={() => setKeys((k) => k || 'fx')}
                onClick={() => setKeys((k) => k || 'fx')}
                placeholder="e.g. (8/27)ρV^3"
                aria-label={`Answer to question ${idx + 1}`}
                autoComplete="off"
              />
            </div>
          )}
        </div>

        {last && left > 0 && confirmSubmit && (
          <p className="asm-warn">{left} question{left === 1 ? ' is' : 's are'} not answered yet. Use Questions ▾ to find {left === 1 ? 'it' : 'them'}, or submit now.</p>
        )}
        <div className="asm-nav">
          <button type="button" className="asm-btn asm-btn--white" disabled={idx === 0} onClick={() => go(idx - 1)}>‹ Question {Math.max(1, idx)}</button>
          {last ? (
            <button type="button" className="asm-btn" onClick={() => (left > 0 && !confirmSubmit ? setConfirmSubmit(true) : finish())}>
              {left > 0 && confirmSubmit ? 'Submit anyway' : 'Submit assessment'} <ArrowRight size={18} aria-hidden="true" />
            </button>
          ) : (
            <button type="button" className="asm-btn" onClick={() => go(idx + 1)}>Next: Question {idx + 2} <ArrowRight size={18} aria-hidden="true" /></button>
          )}
        </div>

        {q.type === 'maths' && keys && (
          <div className="asm-keys" role="group" aria-label="Maths keys">
            <div className="asm-keytabs" role="tablist">
              {([['123', '123'], ['fx', 'f(x)'], ['greek', 'αβγ'], ['units', 'Units']] as [KeySet, string][]).map(([k, label]) => (
                <button key={k} type="button" role="tab" aria-selected={keys === k} className={keys === k ? 'on' : ''} onMouseDown={(e) => e.preventDefault()} onClick={() => setKeys(k)}>{label}</button>
              ))}
            </div>
            <div className="asm-keygrid">
              {KEYSETS[keys].map((k) => (
                <button key={k} type="button" className={/^[\d.]$/.test(k) ? 'num' : k === '⌫' ? 'del' : ''} aria-label={KEY_LABEL[k] || k} onMouseDown={(e) => e.preventDefault()} onClick={() => pressKey(k)}>{k}</button>
              ))}
            </div>
            <div className="asm-keybottom">
              <button type="button" aria-label="Move left" onMouseDown={(e) => e.preventDefault()} onClick={() => moveCaret(-1)}>←</button>
              <button type="button" aria-label="Move right" onMouseDown={(e) => e.preventDefault()} onClick={() => moveCaret(1)}>→</button>
              <button type="button" className="space" onMouseDown={(e) => e.preventDefault()} onClick={() => pressKey(' ')}>space</button>
              <button type="button" className="done" onClick={() => { setKeys(null); mathInput.current?.blur(); }}>Done</button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ---- S32 · results ---------------------------------------------------
  const mins = startedAt && finishedAt ? Math.max(1, Math.round((finishedAt - startedAt) / 60000)) : null;
  return (
    <div className="asm">
      <div className="asm-score">
        <div className="asm-score-k">Your score</div>
        <div className="asm-score-n">{marked ? `${score}/${total}` : `…/${total}`}</div>
        {marked ? (
          <span className={`asm-score-pill${passed ? '' : ' miss'}`}>{pct}% · {passed ? 'Passed' : 'Not yet'}</span>
        ) : (
          <span className="asm-score-pill miss">Mark your written answer{toSelfMark.length === 1 ? '' : 's'} below</span>
        )}
        {marked && score === total && total > 0 && <span className="asm-score-pill">★ Perfect score</span>}
        {passed && (
          <div className="asm-score-open"><Check size={16} aria-hidden="true" /> {nextWeekOpen ? `Week ${week + 1} is open` : `Week ${week} cleared`}</div>
        )}
        {marked && !passed && (
          <p className="asm-score-msg">You need {passAt} of {total} to pass. Read the sections below again, then try again.</p>
        )}
        {mins && <p className="asm-score-msg">Finished in {mins} min{preview ? ' · preview, not saved' : ''}</p>}
        {!preview && typeof navigator !== 'undefined' && !navigator.onLine && (
          <p className="asm-score-msg">You’re offline. Your score is saved on this phone and sends itself when you’re back online.</p>
        )}
      </div>

      {toSelfMark.length > 0 && (
        <div className="asm-card">
          <div className="asm-k">Mark your written answer{toSelfMark.length === 1 ? '' : 's'}</div>
          {toSelfMark.map((i) => (
            <div key={i} className="asm-self">
              <b>{i + 1}. <MathPlain text={qs[i].question} inline /></b>
              <div className="asm-self-box"><small>You wrote</small><p>{typed[i]}</p></div>
              <div className="asm-self-box model"><small>Model answer</small><p><MathPlain text={qs[i].modelAnswer || ''} inline /></p></div>
              <div className="asm-nav">
                <button type="button" className="asm-btn" onClick={() => setSelfMark((m) => ({ ...m, [i]: true }))}>I got it</button>
                <button type="button" className="asm-btn asm-btn--white" onClick={() => setSelfMark((m) => ({ ...m, [i]: false }))}>Not quite</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="asm-k" style={{ color: 'var(--text3)' }}>Review your answers</div>
      <div className="asm-card asm-review">
        {qs.map((q, i) => {
          if (!gradeable[i]) return null;
          const pending = q.type === 'short' && answered[i] && selfMark[i] === undefined;
          const ok = correct[i];
          const mine = q.type === 'mcq' ? (picked[i] !== undefined ? q.options?.[picked[i]] || '' : '') : typed[i] || '';
          return (
            <div key={i} className={`asm-rev${ok || pending ? '' : ' miss'}`}>
              <div className="asm-rev-head">
                <span className={`asm-mark${ok ? '' : pending ? ' wait' : ' miss'}`} aria-label={ok ? 'Right' : pending ? 'To mark' : 'Wrong'}>
                  {ok ? <Check size={14} strokeWidth={3} /> : pending ? '…' : <X size={14} strokeWidth={3} />}
                </span>
                <span className="asm-rev-t">{i + 1}. <MathPlain text={q.question} inline /></span>
              </div>
              {!ok && !pending && (
                <p className="asm-rev-why">
                  {answered[i] ? <>You wrote “<MathPlain text={mine} inline />”. </> : 'Not answered. '}
                  {q.feedback?.wrong ? <MathPlain text={q.feedback.wrong} inline /> : null}
                  {q.type !== 'short' && rightAnswer(q) ? <> The answer is <MathPlain text={rightAnswer(q)} inline />.</> : null}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {lookAgain.length > 0 && (
        <div className="asm-card">
          <div className="asm-k" style={{ color: 'var(--text3)' }}>Worth another look</div>
          {lookAgain.map((s) => (
            <button key={s.number} type="button" className="asm-again" disabled={!onOpenSection} onClick={() => onOpenSection?.(s.number)}>
              Section {s.number}{s.title ? `: ${s.title}` : ''} <ArrowRight size={16} aria-hidden="true" />
            </button>
          ))}
        </div>
      )}

      {marked && !passed && (
        <button type="button" className="asm-btn" onClick={start}><RotateCcw size={16} aria-hidden="true" /> Try again</button>
      )}
      {onContinue && (
        <button type="button" className={`asm-btn${marked && !passed ? ' asm-btn--white' : ''}`} disabled={!marked} onClick={onContinue}>Continue</button>
      )}
    </div>
  );
}
