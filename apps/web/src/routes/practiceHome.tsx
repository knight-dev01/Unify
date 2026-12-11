import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ROUTES } from '../lib/routes';
import { api, type PracticeLevel } from '../lib/api';
import { describeError } from '../lib/errors';
import { PracticeRunner } from '../components/PracticeQuestions';
import BackButton from '../components/BackButton';
import Flash from '../components/Flash';

// Step practice (design D): auto-built levels from the lecturer's question
// pool. Each step is worth one mark; finish a level to unlock the next.
// Timers are client-side — only marks + per-step ms are sent to the server.
type Phase = { name: 'list' } | { name: 'run'; level: PracticeLevel; qi: number } | { name: 'done'; level: PracticeLevel };

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export default function PracticeHomeRoute() {
  const { courseCode = '' } = useParams();
  const course = (courseCode || '').trim();
  const [title, setTitle] = useState('');
  const [levels, setLevels] = useState<PracticeLevel[] | null>(null);
  const [progress, setProgress] = useState<Record<string, { done: boolean; best: number; total: number }>>({});
  const [tab, setTab] = useState<'topic' | 'lecturer'>('topic');
  const [phase, setPhase] = useState<Phase>({ name: 'list' });
  const [error, setError] = useState('');
  // Run state (per attempt, in seconds/ms).
  const [picks, setPicks] = useState<(number | null)[]>([]);
  const [stepMs, setStepMs] = useState<number[]>([]);
  const [elapsed, setElapsed] = useState(0);
  const stepStart = useRef(0);

  const shell = { maxWidth: 'var(--shell, 480px)', margin: '0 auto', padding: '20px 16px 96px' } as const;

  const load = async () => {
    try {
      const r = await api.practiceLevels(course);
      setLevels(r.levels || []);
      setProgress(r.progress || {});
    } catch (e) {
      setLevels([]);
      setError(describeError(e, 'load practice levels'));
    }
    api.courses().then((list) => {
      const c = list.find((x) => x.code.toUpperCase() === course.toUpperCase());
      if (c) setTitle(c.title);
    }).catch(() => {});
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [course]);

  // Per-second ticker while running.
  useEffect(() => {
    if (phase.name !== 'run') return;
    stepStart.current = Date.now();
    const t = window.setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => window.clearInterval(t);
  }, [phase]);

  const startLevel = (level: PracticeLevel) => {
    if (!level.steps.length) return;
    setPicks(new Array(level.steps.length).fill(null));
    setStepMs(new Array(level.steps.length).fill(0));
    setElapsed(0);
    setError('');
    setPhase({ name: 'run', level, qi: 0 });
  };

  const answer = (level: PracticeLevel, qi: number, pick: number) => {
    if (picks[qi] !== null && picks[qi] !== undefined) return;
    const q = level.steps[qi];
    const ms = Date.now() - stepStart.current;
    const next = picks.slice();
    next[qi] = pick;
    setPicks(next);
    const times = stepMs.slice();
    times[qi] = ms;
    setStepMs(times);
    void api.practiceAttempt({
      course, level: level.key, step: qi, correct: pick === q.correctIndex, ms,
      ...(q.questionId ? { questionId: q.questionId } : {}),
      ...(q.week ? { week: q.week } : {}),
    }).catch(() => {}).finally(() => {
      // Refresh locks once the level is fully answered.
      if (next.every((p) => p !== null && p !== undefined)) void loadQuiet();
    });
  };

  const loadQuiet = async () => {
    try {
      const r = await api.practiceLevels(course);
      setProgress(r.progress || {});
    } catch { /* locks just don't advance until next visit */ }
  };

  const next = (level: PracticeLevel, qi: number) => {
    stepStart.current = Date.now();
    if (qi + 1 >= level.steps.length) setPhase({ name: 'done', level });
    else setPhase({ name: 'run', level, qi: qi + 1 });
  };

  const locked = useMemo(() => {
    if (!levels) return new Set<string>();
    const s = new Set<string>();
    levels.forEach((l, i) => {
      if (i > 0 && !progress[levels[i - 1].key]?.done) s.add(l.key);
    });
    return s;
  }, [levels, progress]);

  if (!levels) return <div style={shell}><p className="t-13 muted">Loading…</p></div>;

  /* ---------- results ---------- */
  if (phase.name === 'done') {
    const { level } = phase;
    const marks = level.steps.filter((s, i) => picks[i] === s.correctIndex).length;
    const totalMs = stepMs.reduce((a, b) => a + b, 0);
    const slowest = stepMs.length ? stepMs.indexOf(Math.max(...stepMs)) : 0;
    const maxMs = Math.max(1, ...stepMs);
    return (
      <div style={shell}>
        <div className="t-13 muted">{course}{title ? ` · ${title}` : ''}</div>
        <h1 style={{ fontFamily: 'var(--fd)', fontWeight: 800, fontSize: 26, margin: '4px 0 0' }}>{marks} of {level.steps.length} marks · {fmt(Math.round(totalMs / 1000))}</h1>
        <p className="t-13 muted" style={{ margin: '6px 0 0' }}>
          {stepMs.length ? `Slowest on step ${slowest + 1}. ` : ''}Red bars are marks you would lose in the exam.
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 12 }}>
          {level.steps.map((s, i) => {
            const ok = picks[i] === s.correctIndex;
            const w = stepMs[i] ? Math.max(6, Math.round((stepMs[i] / maxMs) * 100)) : 6;
            return (
              <div key={s.key}>
                <div style={{ display: 'flex', gap: 8, fontSize: 13 }}>
                  <span style={{ flex: 1, fontWeight: 700 }}>Step {i + 1}</span>
                  <span className="t-12 muted">{fmt(Math.round((stepMs[i] || 0) / 1000))}</span>
                </div>
                <div style={{ height: 8, borderRadius: 9999, background: 'var(--surface2)', marginTop: 4 }}>
                  <div style={{ width: `${w}%`, height: '100%', borderRadius: 9999, background: ok ? 'var(--u-good)' : 'var(--u-red)' }} />
                </div>
              </div>
            );
          })}
        </div>
        <button onClick={() => startLevel(level)} className="btn btn--amber btn--block" style={{ marginTop: 16 }}>Try again</button>
        <button onClick={() => { setPhase({ name: 'list' }); void loadQuiet(); }} className="btn btn--white btn--block" style={{ marginTop: 10 }}>Back to levels</button>
      </div>
    );
  }

  /* ---------- runner ---------- */
  if (phase.name === 'run') {
    const { level, qi } = phase;
    const q = level.steps[qi];
    const pick = picks[qi];
    const answered = pick !== null && pick !== undefined;
    const segs = level.steps.length;
    return (
      <div style={shell}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
          <span className="t-13 muted" style={{ flex: 1 }}>{level.title} · Step {qi + 1} of {segs}</span>
          <span className="t-13" style={{ fontWeight: 800, background: 'var(--surface2)', borderRadius: 8, padding: '2px 8px' }}>{fmt(elapsed)}</span>
        </div>
        <div style={{ display: 'flex', gap: 4, margin: '8px 0 4px' }} aria-hidden="true">
          {level.steps.map((_, i) => (
            <span key={i} style={{ flex: 1, height: 6, borderRadius: 9999, background: picks[i] !== null && picks[i] !== undefined ? 'var(--u-green)' : i === qi ? '#0a0a0a' : 'var(--border)' }} />
          ))}
        </div>
        <h2 style={{ fontFamily: 'var(--fd)', fontWeight: 800, fontSize: 20, margin: '12px 0' }}>{q.question}</h2>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {q.options.map((o, i) => {
            const isRight = i === q.correctIndex;
            const isPick = i === pick;
            const tone = !answered ? {} : isRight ? { border: '2px solid var(--u-good)', background: 'var(--u-green-tint, #eef7ee)' } : isPick ? { border: '2px solid var(--u-red)', background: 'var(--u-bad-tint, #fdeeee)' } : {};
            return (
              <button
                key={i}
                disabled={answered}
                onClick={() => answer(level, qi, i)}
                style={{ display: 'flex', gap: 10, alignItems: 'flex-start', textAlign: 'left', padding: 12, borderRadius: 12, border: '1px solid var(--border)', background: 'var(--surface)', fontSize: 14, ...tone }}
              >
                <span style={{ width: 26, height: 26, borderRadius: 9999, border: '1px solid var(--border)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 800, flexShrink: 0, background: !answered ? 'var(--surface2)' : isRight ? 'var(--u-good)' : isPick ? 'var(--u-red)' : 'var(--surface2)', color: !answered ? 'var(--text)' : isRight || isPick ? '#fff' : 'var(--text)' }}>
                  {String.fromCharCode(65 + i)}
                </span>
                <span style={{ flex: 1 }}>{o}</span>
              </button>
            );
          })}
        </div>
        {answered && (
          <div style={{ marginTop: 12, padding: 12, borderRadius: 12, background: 'var(--surface2)', fontSize: 13, lineHeight: 1.5 }}>
            <b>{pick === q.correctIndex ? 'Mark kept on this step.' : 'Mark lost on this step.'}</b>
            {q.explanation ? <div className="t-13" style={{ marginTop: 4 }}>{q.explanation}</div> : null}
          </div>
        )}
        {answered && (
          <button onClick={() => next(level, qi)} className="btn btn--amber btn--block" style={{ marginTop: 12 }}>
            {qi + 1 >= level.steps.length ? 'See results' : 'Next step'}
          </button>
        )}
        <button onClick={() => setPhase({ name: 'list' })} style={{ display: 'block', margin: '10px auto 0', background: 'none', border: 'none', fontSize: 13, fontWeight: 700, color: 'var(--text2)', textDecoration: 'underline' }}>
          Back to levels
        </button>
      </div>
    );
  }

  /* ---------- level list + tabs ---------- */
  return (
    <div style={shell}>
      <BackButton to={ROUTES.course(course)} />
      <div className="t-13 muted" style={{ marginTop: 12 }}>{course}{title ? ` · ${title}` : ''}</div>
      <h1 style={{ fontFamily: 'var(--fd)', fontWeight: 800, fontSize: 24, margin: '2px 0 0' }}>Practice questions</h1>
      {error && <Flash tone="error" message={error} ttl={6000} onDismiss={() => setError('')} />}
      <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
        {(['topic', 'lecturer'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            style={{ padding: '8px 14px', borderRadius: 9999, border: '1px solid var(--border)', background: tab === t ? '#0a0a0a' : 'var(--surface)', color: tab === t ? '#fff' : 'var(--text)', fontWeight: 700, fontSize: 13 }}
          >
            {t === 'topic' ? 'Topic practice' : 'From your lecturer'}
          </button>
        ))}
      </div>
      {tab === 'lecturer' ? (
        <div style={{ marginTop: 12 }}><PracticeRunner course={course} /></div>
      ) : (() => {
        const playable = levels.filter((l) => l.steps.length > 0);
        if (!playable.length) return (
          <div style={{ marginTop: 12, padding: 16, borderRadius: 12, background: 'var(--surface)', border: '1px solid var(--border)', textAlign: 'center' }} className="t-13 muted">
            No practice levels yet — lecturers add questions and group them into levels under Practice › From your lecturer.
          </div>
        );
        return (
          <>
            <p className="t-13 muted" style={{ margin: '10px 0 0', lineHeight: 1.5 }}>
              Each step is worth one mark, the way your lecturer marks. Work up from the basics to full questions.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 12 }}>
              {playable.map((l, i) => {
                const prog = progress[l.key];
                const isLocked = i > 0 && !progress[playable[i - 1].key]?.done;
                const done = !!prog?.done;
                return (
                  <button
                    key={l.key}
                    disabled={isLocked}
                    onClick={() => startLevel(l)}
                    style={{ display: 'flex', gap: 12, alignItems: 'center', textAlign: 'left', padding: 14, borderRadius: 14, border: '1px solid var(--border)', background: 'var(--surface)', opacity: isLocked ? 0.6 : 1, width: '100%' }}
                  >
                    <span style={{ width: 30, height: 30, borderRadius: 9999, background: done ? 'var(--u-green)' : 'var(--surface2)', color: done ? '#0a0a0a' : 'var(--text)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 14, flexShrink: 0 }}>
                      {done ? '✓' : i + 1}
                    </span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: 'block', fontWeight: 700, fontSize: 15 }}>{l.title}</span>
                      <span className="t-12 muted">{l.subtitle}</span>
                    </span>
                    <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text2)', flexShrink: 0 }}>
                      {isLocked ? 'Locked' : prog ? (prog.done ? `${prog.total}/${prog.total}` : prog.best > 0 ? `${prog.best}/${prog.total}` : 'Start') : 'Start'}
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        );
      })()}
    </div>
  );
}
