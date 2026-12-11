import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Check } from 'lucide-react';
import { ROUTES } from '../../lib/routes';
import { api, type KitPack, type KitPackStep } from '../../lib/api';
import { describeError } from '../../lib/errors';
import { toastError } from '../../lib/toast';
import BackButton from '../../components/BackButton';
import Flash from '../../components/Flash';

// Practice-pack step review: check every step of every question, then publish.
// Steps here are the guided solution a student reveals one by one.
export default function KitPackRoute() {
  const { courseCode, packId = '' } = useParams();
  // React Router already URL-decodes params — never decode again here
  // (a stray % once crashed a course screen).
  const course = (courseCode || '').trim();
  const [pack, setPack] = useState<KitPack | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, KitPackStep[]>>({});
  // Questions with unsaved edits survive a reload (saving one question
  // must never wipe another's in-progress work).
  const dirtyRef = useRef<Set<string>>(new Set());
  const stepSeq = useRef(0);
  const [savingQ, setSavingQ] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [error, setErrorState] = useState('');
  const setError = (m: string) => { setErrorState(m); if (m) toastError(m); };

  const shell = { maxWidth: 'var(--shell, 480px)', margin: '0 auto', padding: '20px 16px 96px' } as const;

  const touch = (questionId: string, next: KitPackStep[]) => {
    dirtyRef.current.add(questionId);
    setDrafts((d) => ({ ...d, [questionId]: next }));
  };

  const load = async () => {
    try {
      const r = await api.kitPacks(course);
      const p = r.packs.find((x) => x.id === packId) || null;
      setPack(p);
      if (p) {
        const d: Record<string, KitPackStep[]> = {};
        for (const q of p.questions) {
          // Keep in-progress edits; only refresh questions just saved.
          if (dirtyRef.current.has(q.questionId)) continue;
          d[q.questionId] = (q.steps || []).map((s, i) => ({ ...s, position: i }));
        }
        setDrafts((prev) => ({ ...prev, ...d }));
      }
    } catch (err) {
      setError(describeError(err, 'load the pack'));
    } finally {
      setLoaded(true);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [course, packId]);

  const saveSteps = async (questionId: string) => {
    setError('');
    const rows = (drafts[questionId] || []).map((s) => ({ text: s.text.trim(), checked: s.checked })).filter((s) => s.text);
    setSavingQ(questionId);
    try {
      await api.kitSavePackSteps(packId, questionId, rows);
      dirtyRef.current.delete(questionId);
      await load();
    } catch (err) {
      setError(describeError(err, 'save the steps'));
    } finally {
      setSavingQ(null);
    }
  };

  const publish = async () => {
    setError('');
    setPublishing(true);
    try {
      await api.kitPublishPack(packId);
      await load();
    } catch (err) {
      setError(describeError(err, 'publish the pack'));
    } finally {
      setPublishing(false);
    }
  };

  if (!loaded) return <div style={shell}><p className="t-13 muted">Loading…</p></div>;
  if (!pack) {
    return (
      <div style={shell}>
        <BackButton to={ROUTES.kit(course)} />
        <Flash tone="error" message={error || 'Pack not found.'} ttl={6000} onDismiss={() => setError('')} />
      </div>
    );
  }

  const doneCount = pack.questions.filter((q) => q.state === 'checked').length;

  return (
    <div style={shell}>
      <BackButton to={ROUTES.kit(course)} />
      <div className="t-13 muted" style={{ marginTop: 12 }}>{course} · {pack.session} {pack.kind}</div>
      <h1 style={{ fontFamily: 'var(--fd)', fontWeight: 800, fontSize: 24, margin: '2px 0 0' }}>Check the steps</h1>
      <p style={{ fontSize: 13, color: 'var(--text2)', margin: '8px 0 0', lineHeight: 1.5 }}>
        {pack.title || 'Past-paper style'} · {doneCount} of {pack.questions.length} questions checked
        {pack.status === 'live' ? ' · Live' : ' · Draft'}
      </p>
      {error && <Flash tone="error" message={error} ttl={8000} onDismiss={() => setError('')} />}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 12 }}>
        {pack.questions.map((q) => {
          const steps = drafts[q.questionId] || [];
          return (
            <section key={q.questionId} style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, padding: 14 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <span style={{ width: 26, height: 26, borderRadius: 9999, background: q.state === 'checked' ? 'var(--u-green)' : 'var(--surface2)', color: q.state === 'checked' ? '#0a0a0a' : 'var(--text2)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <Check size={14} />
                </span>
                <b style={{ flex: 1, fontSize: 14 }}>Q{q.position} · {q.marks} marks</b>
                <span style={{ fontSize: 11, color: 'var(--text2)' }}>
                  {q.state === 'checked' ? 'checked' : q.state === 'to_check' ? 'to check' : 'not started'}
                </span>
              </div>
              <p style={{ fontSize: 13, margin: '8px 0 0', lineHeight: 1.5 }}>{q.text}</p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
                {steps.map((s, i) => (
                  <div key={s.id || i} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', background: 'var(--surface2)', borderRadius: 10, padding: 8 }}>
                    <input
                      type="checkbox"
                      checked={s.checked}
                      onChange={(e) => touch(q.questionId, steps.map((x, j) => (j === i ? { ...x, checked: e.target.checked } : x)))}
                      style={{ width: 18, height: 18, marginTop: 8, accentColor: 'var(--u-green)' }}
                      aria-label={`Step ${i + 1} checked`}
                    />
                    <textarea
                      value={s.text}
                      onChange={(e) => touch(q.questionId, steps.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))}
                      rows={2}
                      placeholder={`Step ${i + 1}: what the student does`}
                      style={{ flex: 1, padding: 8, border: '1px solid var(--border)', borderRadius: 8, fontSize: 13, display: 'block' }}
                    />
                    <button
                      onClick={() => touch(q.questionId, steps.filter((_, j) => j !== i))}
                      style={{ background: 'none', border: 'none', fontSize: 12, fontWeight: 700, color: 'var(--text2)', textDecoration: 'underline', padding: '8px 4px' }}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <button
                  onClick={() => touch(q.questionId, [...steps, { id: `new-${++stepSeq.current}`, position: steps.length, text: '', checked: false }])}
                  style={{ flex: 1, padding: 10, borderRadius: 10, border: '1px dashed var(--border)', background: 'none', fontWeight: 700, fontSize: 13, color: 'var(--u-good)' }}
                >
                  + Add step
                </button>
                <button
                  disabled={savingQ === q.questionId}
                  onClick={() => void saveSteps(q.questionId)}
                  style={{ flex: 1, padding: 10, borderRadius: 10, border: 'none', background: 'var(--u-green)', fontWeight: 800, fontSize: 13 }}
                >
                  {savingQ === q.questionId ? 'Saving…' : 'Save steps'}
                </button>
              </div>
            </section>
          );
        })}
      </div>

      {pack.status !== 'live' ? (
        <button disabled={publishing} className="btn btn--amber btn--block" style={{ marginTop: 16 }} onClick={publish}>
          {publishing ? 'Publishing…' : `Publish pack (${doneCount}/${pack.questions.length} checked)`}
        </button>
      ) : (
        <Link to={ROUTES.pastQuestions(course)} className="btn btn--white btn--block" style={{ textDecoration: 'none', textAlign: 'center', marginTop: 16 }}>
          See what students see
        </Link>
      )}
    </div>
  );
}
