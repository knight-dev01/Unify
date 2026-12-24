import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ROUTES } from '../lib/routes';
import { api, type KitLive, type KitLiveStep } from '../lib/api';
import { describeError } from '../lib/errors';
import BackButton from '../components/BackButton';
import Flash from '../components/Flash';

// Practice → Past questions (student): papers tagged by week, plus guided
// practice packs worked one step at a time. A step with choices asks the
// student to pick the right one (a wrong pick names the mistake); a step
// without choices simply shows. No scores — the steps are the teaching.

/** The step's choices in a fixed order per step (the same slot rule the Studio shows). */
function stepChoices(s: KitLiveStep): { text: string; mistake: string; right: boolean }[] {
  const wrong = (s.choices || []).filter((c) => c.text.trim());
  if (!wrong.length) return [];
  const rows = wrong.map((c) => ({ text: c.text, mistake: c.mistake, right: false }));
  rows.splice((s.position * 2 + 1) % (wrong.length + 1), 0, { text: s.text, mistake: '', right: true });
  return rows;
}
export default function PastQuestionsRoute() {
  const { courseCode = '' } = useParams();
  const course = (courseCode || '').trim();
  const [live, setLive] = useState<KitLive | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [openPaper, setOpenPaper] = useState<string | null>(null);
  const [practicing, setPracticing] = useState<string | null>(null);
  const [practiceQ, setPracticeQ] = useState(0);
  const [revealed, setRevealed] = useState(1);
  // Per step: the choices tried so far (indexes), so a wrong pick stays marked.
  const [tried, setTried] = useState<Record<string, number[]>>({});

  const shell = { maxWidth: 'var(--shell, 480px)', margin: '0 auto', padding: '20px 16px 96px' } as const;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await api.kitLive(course);
        if (!cancelled) setLive(r);
      } catch (err) {
        if (!cancelled) setError(describeError(err, 'load past questions'));
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [course]);

  const pack = useMemo(() => live?.packs.find((p) => p.id === practicing) || null, [live, practicing]);
  const startPractice = (packId: string) => {
    setPracticing(packId);
    setPracticeQ(0);
    setRevealed(1);
  };

  if (!loaded) return <div style={shell}><p className="t-13 muted">Loading…</p></div>;

  return (
    <div style={shell}>
      <BackButton to={ROUTES.course(course)} />
      <div className="t-13 muted" style={{ marginTop: 12 }}>{course}</div>
      <h1 style={{ fontFamily: 'var(--fd)', fontWeight: 800, fontSize: 24, margin: '2px 0 0' }}>Past questions</h1>
      {error && <Flash tone="error" message={error} ttl={8000} onDismiss={() => setError('')} />}

      {live && live.packs.length > 0 && (
        <>
          <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1, color: 'var(--text2)', marginTop: 16 }}>PRACTICE PACKS</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 8 }}>
            {live.packs.map((p) => (
              <div key={p.id} style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, padding: 14 }}>
                <b style={{ fontSize: 14 }}>{p.title || `${p.session} ${p.kind}`}</b>
                <div className="t-13 muted">{p.questions.length} question{p.questions.length === 1 ? '' : 's'} · guided steps</div>
                {practicing === p.id && pack ? (
                  <div style={{ marginTop: 10 }}>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {pack.questions.map((q, i) => (
                        <button
                          key={q.questionId}
                          onClick={() => { setPracticeQ(i); setRevealed(1); }}
                          style={{ width: 36, height: 36, borderRadius: 9999, border: 'none', fontWeight: 800, fontSize: 13, background: i === practiceQ ? 'var(--u-green)' : 'var(--surface2)', color: i === practiceQ ? '#0a0a0a' : 'var(--text2)' }}
                        >
                          {q.position}
                        </button>
                      ))}
                    </div>
                    {pack.questions[practiceQ] && (
                      <div style={{ marginTop: 10, background: 'var(--surface2)', borderRadius: 12, padding: 12 }}>
                        <div style={{ fontSize: 13, lineHeight: 1.6 }}>{pack.questions[practiceQ].text}</div>
                        <div className="t-13 muted" style={{ marginTop: 4 }}>{pack.questions[practiceQ].marks} marks{pack.questions[practiceQ].steps.length > 0 ? ` · ${revealed} of ${pack.questions[practiceQ].steps.length} steps` : ''}</div>
                        {pack.questions[practiceQ].steps.slice(0, revealed).map((s, i) => {
                          const choices = stepChoices(s);
                          const picks = tried[s.id] || [];
                          const solved = !choices.length || picks.some((k) => choices[k]?.right);
                          const lastWrong = [...picks].reverse().find((k) => !choices[k]?.right);
                          return (
                            <div key={s.id} style={{ fontSize: 13, marginTop: 8, padding: '8px 10px', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8 }}>
                              <b>Step {i + 1}{s.title ? ` · ${s.title}` : ''}</b>
                              {solved ? (
                                <div style={{ marginTop: 4 }}>{s.text}</div>
                              ) : (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
                                  <span className="t-12 muted">Pick the right step.</span>
                                  {choices.map((c, k) => (
                                    <button
                                      key={k}
                                      type="button"
                                      disabled={picks.includes(k)}
                                      onClick={() => setTried((t) => ({ ...t, [s.id]: [...(t[s.id] || []), k] }))}
                                      style={{ textAlign: 'left', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border)', background: picks.includes(k) ? 'var(--u-bad-tint)' : 'var(--surface2)', color: 'var(--text)', fontSize: 13, fontWeight: 600, opacity: picks.includes(k) ? 0.7 : 1 }}
                                    >
                                      {c.text}
                                    </button>
                                  ))}
                                  {lastWrong !== undefined && (
                                    <span className="t-12" style={{ color: 'var(--u-warn-ink)' }}>
                                      Not quite{choices[lastWrong]?.mistake ? `: ${choices[lastWrong].mistake.charAt(0).toLowerCase()}${choices[lastWrong].mistake.slice(1)}` : ''}. Try again.
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                        {revealed < pack.questions[practiceQ].steps.length ? (
                          <button
                            onClick={() => setRevealed(revealed + 1)}
                            disabled={(() => { const cur = pack.questions[practiceQ].steps[revealed - 1]; const ch = cur ? stepChoices(cur) : []; return ch.length > 0 && !(tried[cur.id] || []).some((k) => ch[k]?.right); })()}
                            className="btn btn--amber btn--block"
                            style={{ marginTop: 10 }}
                          >
                            Show next step
                          </button>
                        ) : (
                          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                            {practiceQ > 0 && (
                              <button onClick={() => { setPracticeQ(practiceQ - 1); setRevealed(1); }} className="btn btn--white" style={{ flex: 1 }}>← Prev</button>
                            )}
                            {practiceQ < pack.questions.length - 1 && (
                              <button onClick={() => { setPracticeQ(practiceQ + 1); setRevealed(1); }} className="btn btn--amber" style={{ flex: 1 }}>Next →</button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                    <button onClick={() => setPracticing(null)} style={{ display: 'block', margin: '8px auto 0', background: 'none', border: 'none', fontSize: 12, fontWeight: 700, color: 'var(--text2)', textDecoration: 'underline' }}>
                      Close practice
                    </button>
                  </div>
                ) : (
                  <button onClick={() => startPractice(p.id)} className="btn btn--amber btn--block" style={{ marginTop: 10 }}>
                    Practice this pack
                  </button>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1, color: 'var(--text2)', marginTop: 20 }}>PAPERS BY WEEK</div>
      {!live || live.papers.length === 0 ? (
        <p className="t-13 muted" style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 16, textAlign: 'center' }}>
          No past papers yet — they appear here once published.
        </p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 8 }}>
          {live.papers.map((p) => (
            <div key={p.id} style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, padding: 14 }}>
              <button onClick={() => setOpenPaper(openPaper === p.id ? null : p.id)} style={{ background: 'none', border: 'none', padding: 0, width: '100%', textAlign: 'left', display: 'flex', gap: 8, alignItems: 'center' }}>
                <span style={{ flex: 1 }}>
                  <b style={{ fontSize: 14 }}>{p.session} · {p.kind}</b>
                  {p.instructions ? <span className="t-13 muted" style={{ display: 'block' }}>{p.instructions}</span> : null}
                </span>
                <span className="t-13 muted">{p.questions.length} questions</span>
              </button>
              {openPaper === p.id && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
                  {p.questions.map((q) => (
                    <div key={q.id} style={{ fontSize: 13, padding: '8px 10px', background: 'var(--surface2)', borderRadius: 8 }}>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <b style={{ flex: 1 }}>Q{q.position} · {q.marks} marks</b>
                        {q.week ? <span className="t-12" style={{ color: 'var(--u-good)', fontWeight: 700 }}>Week {q.week}</span> : null}
                      </div>
                      <div style={{ marginTop: 4, lineHeight: 1.5 }}>{q.text}</div>
                      {q.diagramUrl ? (
                        <img src={q.diagramUrl} alt={`Diagram for question ${q.position}`} loading="lazy" style={{ width: '100%', borderRadius: 8, border: '1px solid var(--border)', marginTop: 6, display: 'block' }} />
                      ) : q.diagramNeeded ? (
                        <div className="t-12" style={{ color: 'var(--text2)', marginTop: 4 }}>Has a diagram — picture it from the paper.</div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      <Link to={ROUTES.course(course)} style={{ display: 'block', marginTop: 16, textAlign: 'center', fontSize: 13, fontWeight: 700, color: 'var(--u-good)' }}>
        Back to {course}
      </Link>
    </div>
  );
}
