import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Check } from 'lucide-react';
import { ROUTES } from '../../lib/routes';
import { api, type KitChoice, type KitPack, type KitPackStep } from '../../lib/api';
import { describeError } from '../../lib/errors';
import { toastError } from '../../lib/toast';
import Flash from '../../components/Flash';
import { KitHead, PackCard, nextPackQuestion } from './kitParts';

// Practice pack (handoff G8 / G8b). Without ?q= it lists the pack's questions;
// with ?q=N it checks question N one step at a time. The AI writes the pack's
// version of the question (figures changed) and its steps; nothing reaches
// students until the contributor checks it. Every action saves straight away.
type Step = { title: string; text: string; checked: boolean; choices: KitChoice[] };

const toStep = (s: KitPackStep): Step => ({ title: s.title || '', text: s.text, checked: s.checked, choices: s.choices || [] });
const LETTERS = 'ABCDEF';
const MAX_WRONG = 4;

/** Where the right answer sits among the choices: fixed per step, never always first. */
const rightSlot = (pos: number, wrong: number) => (wrong ? (pos * 2 + 1) % (wrong + 1) : 0);

export default function KitPackRoute() {
  const { courseCode, packId = '' } = useParams();
  // React Router already URL-decodes params — never decode again here
  // (a stray % once crashed a course screen).
  const course = (courseCode || '').trim();
  const [params, setParams] = useSearchParams();
  const qNum = Number(params.get('q') || 0);
  const [pack, setPack] = useState<KitPack | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [fix, setFix] = useState<Step | null>(null);
  const [qEdit, setQEdit] = useState<string | null>(null);
  const [busy, setBusy] = useState<'' | 'saving' | 'writing' | 'publishing'>('');
  const [error, setErrorState] = useState('');
  const setError = (m: string) => { setErrorState(m); if (m) toastError(m); };
  const autoWrote = useRef<Set<string>>(new Set());

  const load = async () => {
    try {
      const r = await api.kitPacks(course);
      setPack(r.packs.find((x) => x.id === packId) || null);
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

  const qi = pack && qNum >= 1 && qNum <= pack.questions.length ? qNum - 1 : null;
  const q = pack && qi !== null ? pack.questions[qi] : null;
  const steps: Step[] = (q?.steps || []).map(toStep);

  // A new question opens on its first step still to check.
  useEffect(() => {
    setFix(null);
    setQEdit(null);
    const first = (q?.steps || []).findIndex((s) => !s.checked);
    setOpen(first >= 0 ? first : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q?.questionId]);

  const writeWithAi = async () => {
    if (!pack || !q) return;
    setError('');
    setBusy('writing');
    try {
      await api.kitGeneratePackSteps(pack.id, q.questionId);
      await load();
      setOpen(0);
    } catch (err) {
      setError(describeError(err, 'write the steps'));
    } finally {
      setBusy('');
    }
  };

  // A question nobody has started gets its steps written when it first opens.
  useEffect(() => {
    if (!pack || !q || (q.steps || []).length || autoWrote.current.has(q.questionId) || busy) return;
    autoWrote.current.add(q.questionId);
    void writeWithAi();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pack, q?.questionId]);

  const save = async (next: Step[], packText?: string, thenOpen?: number | null) => {
    if (!pack || !q) return false;
    setError('');
    setBusy('saving');
    try {
      await api.kitSavePackSteps(
        pack.id,
        q.questionId,
        next.filter((s) => s.text.trim()).map((s) => ({ text: s.text.trim(), checked: s.checked, title: s.title.trim(), choices: s.choices.filter((c) => c.text.trim()).map((c) => ({ text: c.text.trim(), mistake: c.mistake.trim() })) })),
        packText
      );
      await load();
      if (thenOpen !== undefined) setOpen(thenOpen);
      return true;
    } catch (err) {
      setError(describeError(err, 'save the steps'));
      return false;
    } finally {
      setBusy('');
    }
  };

  const nextUnchecked = (list: Step[], after: number) => {
    const later = list.findIndex((s, i) => i > after && !s.checked);
    if (later >= 0) return later;
    const any = list.findIndex((s) => !s.checked);
    return any >= 0 ? any : null;
  };

  const looksRight = async (i: number) => {
    const next = steps.map((s, k) => (k === i ? { ...s, checked: true } : s));
    await save(next, undefined, nextUnchecked(next, i));
  };

  const saveFix = async () => {
    if (open === null || !fix) return;
    if (!fix.text.trim()) { setError('The right answer cannot be empty.'); return; }
    const next = [...steps];
    next[open] = { ...fix, checked: true };
    if (await save(next, undefined, nextUnchecked(next, open))) setFix(null);
  };

  const deleteStep = async (i: number) => {
    const next = steps.filter((_, k) => k !== i);
    if (await save(next, undefined, nextUnchecked(next, i - 1))) setFix(null);
  };

  const addStep = () => {
    setOpen(steps.length);
    setFix({ title: '', text: '', checked: false, choices: [{ text: '', mistake: '' }, { text: '', mistake: '' }] });
  };

  const publish = async () => {
    if (!pack) return;
    setError('');
    setBusy('publishing');
    try {
      await api.kitPublishPack(pack.id);
      await load();
      setParams({});
    } catch (err) {
      setError(describeError(err, 'publish the pack'));
    } finally {
      setBusy('');
    }
  };

  if (!loaded) return <div className="kit"><p className="kit-small">Loading…</p></div>;
  if (!pack) {
    return (
      <div className="kit">
        <KitHead to={ROUTES.kit(course)} eyebrow={course} title="Practice pack" />
        <Flash tone="error" message={error || 'That pack is gone.'} ttl={6000} onDismiss={() => setError('')} />
      </div>
    );
  }

  // Ready to publish: no question half-checked, and at least one fully checked.
  const halfDone = pack.questions.filter((x) => x.state === 'to_check');
  const canPublish = !halfDone.length && pack.questions.some((x) => x.state === 'checked');

  // ---- G8: the pack's questions --------------------------------------
  if (!q || qi === null) {
    const next = nextPackQuestion(pack);
    return (
      <div className="kit">
        <KitHead to={ROUTES.kit(course)} eyebrow={course} title="Past questions" />
        {error && <Flash tone="error" message={error} ttl={8000} onDismiss={() => setError('')} />}
        <PackCard pack={pack} hrefFor={(i) => ROUTES.kitPack(course, pack.id, i)} />
        {next !== null ? (
          <Link to={ROUTES.kitPack(course, pack.id, next)} className="kit-btn">Check Q{pack.questions[next].position} steps</Link>
        ) : (
          <button type="button" className="kit-btn" disabled={!canPublish || busy !== ''} onClick={publish}>
            {busy === 'publishing' ? 'Publishing…' : pack.status === 'live' ? 'Publish the changes' : 'Publish pack'}
          </button>
        )}
        <Link to={ROUTES.kitPaper(course)} className="kit-btn kit-btn--white">Add another paper</Link>
      </div>
    );
  }

  // ---- G8b: one question, step by step ------------------------------
  const checkedCount = steps.filter((s) => s.checked).length;
  const toCheck = steps.length - checkedCount;
  const last = qi === pack.questions.length - 1;
  const goTo = (i: number | null) => setParams(i === null ? {} : { q: String(i + 1) });
  const qText = q.packText || q.text;
  const cur = open !== null ? (fix && open >= steps.length ? fix : steps[open]) : null;
  const others = steps.map((s, i) => ({ s, i })).filter(({ i }) => i !== open);

  return (
    <div className="kit">
      <KitHead onBack={() => goTo(null)} eyebrow={pack.title || 'Practice pack'} title={`Question ${q.position}`} />
      <h1 className="kit-h2">Check the steps</h1>
      {steps.length > 0 && (
        <p className="kit-small" style={{ fontWeight: 600 }}>
          {checkedCount} of {steps.length} steps checked{toCheck ? ` · ${toCheck} to check` : ''}
        </p>
      )}
      {error && <Flash tone="error" message={error} ttl={8000} onDismiss={() => setError('')} />}

      <div className="kit-card">
        <div className="kit-card-head">
          <span className="kit-card-t">The question</span>
          <span className="kit-small" style={{ fontWeight: 700 }}>{q.marks} mark{q.marks === 1 ? '' : 's'}</span>
        </div>
        {qEdit !== null ? (
          <>
            <textarea className="kit-input" rows={5} value={qEdit} aria-label="The question" onChange={(e) => setQEdit(e.target.value)} />
            <div className="kit-row">
              <button type="button" className="kit-link" style={{ color: 'var(--text2)' }} onClick={() => setQEdit(null)}>Cancel</button>
              <button type="button" className="kit-link" disabled={!qEdit.trim() || busy !== ''} onClick={async () => { if (await save(steps, qEdit.trim())) setQEdit(null); }}>Save</button>
            </div>
          </>
        ) : (
          <>
            <p className="kit-qtext">{qText}</p>
            {q.diagramUrl && <img className="kit-qimg" src={q.diagramUrl} alt={`Diagram for question ${q.position}`} />}
            <div className="kit-chiprow" style={{ alignItems: 'center' }}>
              {q.week ? <span className="kit-pill good">Week {q.week}</span> : null}
              {q.packText && q.packText !== q.text && <span className="kit-pill">Figures changed</span>}
              <button type="button" className="kit-link" onClick={() => setQEdit(qText)}>Edit</button>
            </div>
          </>
        )}
      </div>

      {!steps.length && !fix && (
        <div className="kit-card">
          {busy === 'writing' ? (
            <p className="kit-small">Writing the steps with new figures… This takes about a minute.</p>
          ) : (
            <>
              <p className="kit-small">No steps yet. The AI can change the figures and break the answer into steps for you to check, or you can type them.</p>
              <button type="button" className="kit-btn" onClick={writeWithAi}>Write the steps with AI</button>
              <button type="button" className="kit-btn kit-btn--white" onClick={addStep}>Type the steps myself</button>
            </>
          )}
        </div>
      )}

      {cur && open !== null && (
        <div className="kit-card">
          <div className="kit-card-head">
            <b>Step {open + 1}{!fix && cur.title ? ` · ${cur.title}` : ''}</b>
            <span className={`kit-pill${cur.checked ? ' good' : ''}`}>{cur.checked ? 'Checked' : 'To check'}</span>
          </div>
          {fix ? (
            <>
              <label className="kit-label">Step name
                <input className="kit-input" value={fix.title} placeholder="e.g. Put in the values" maxLength={200} onChange={(e) => setFix({ ...fix, title: e.target.value })} />
              </label>
              <label className="kit-label">Right answer
                <textarea className="kit-input" rows={2} value={fix.text} maxLength={2000} onChange={(e) => setFix({ ...fix, text: e.target.value })} />
              </label>
              <div className="kit-label">Wrong choices</div>
              {fix.choices.map((c, k) => (
                <div key={k} className="kit-opt" style={{ flexDirection: 'column', gap: 8 }}>
                  <div className="kit-row" style={{ width: '100%' }}>
                    <input className="kit-input" value={c.text} placeholder="What a student might write" aria-label={`Wrong choice ${k + 1}`} maxLength={600} onChange={(e) => setFix({ ...fix, choices: fix.choices.map((x, j) => (j === k ? { ...x, text: e.target.value } : x)) })} />
                    <button type="button" className="kit-link" style={{ color: 'var(--text2)', fontSize: 18 }} aria-label={`Remove wrong choice ${k + 1}`} onClick={() => setFix({ ...fix, choices: fix.choices.filter((_, j) => j !== k) })}>×</button>
                  </div>
                  <input className="kit-input" value={c.mistake} placeholder="Mistake it tests" aria-label={`Mistake wrong choice ${k + 1} tests`} maxLength={300} onChange={(e) => setFix({ ...fix, choices: fix.choices.map((x, j) => (j === k ? { ...x, mistake: e.target.value } : x)) })} />
                </div>
              ))}
              {fix.choices.length < MAX_WRONG && (
                <button type="button" className="kit-link" style={{ alignSelf: 'flex-start' }} onClick={() => setFix({ ...fix, choices: [...fix.choices, { text: '', mistake: '' }] })}>+ Add a wrong choice</button>
              )}
              <div className="kit-row">
                {open < steps.length ? (
                  <button type="button" className="kit-link" style={{ color: 'var(--u-red)' }} disabled={busy !== ''} onClick={() => deleteStep(open)}>Delete step</button>
                ) : <span />}
                <button type="button" className="kit-link" style={{ color: 'var(--text2)' }} onClick={() => { setFix(null); if (open >= steps.length) setOpen(steps.length ? 0 : null); }}>Cancel</button>
              </div>
              <button type="button" className="kit-btn" disabled={busy !== '' || !fix.text.trim()} onClick={saveFix}>{busy === 'saving' ? 'Saving…' : 'Save step'}</button>
            </>
          ) : (
            <>
              <p className="kit-small">
                {cur.choices.length
                  ? `Students pick the right step from these. Check the right answer and ${cur.choices.length === 2 ? 'both mistakes' : 'the mistakes'}.`
                  : 'Students see this step. Add wrong choices with Fix it so they can pick.'}
              </p>
              {(() => {
                const slot = rightSlot(open + 1, cur.choices.length);
                const rows: { text: string; mistake: string; right: boolean }[] = cur.choices.map((c) => ({ ...c, right: false }));
                rows.splice(slot, 0, { text: cur.text, mistake: '', right: true });
                return rows.map((r, k) => (
                  <div key={k} className={`kit-opt${r.right ? ' right' : ''}`}>
                    <span className="kit-opt-dot" aria-hidden="true">{r.right && <Check size={12} strokeWidth={3} />}</span>
                    <span>
                      <b>{LETTERS[k]}.&nbsp; {r.text}</b>
                      {!r.right && r.mistake && <small>Mistake it tests: {r.mistake}</small>}
                      {r.right && <span className="visually-hidden"> (right answer)</span>}
                    </span>
                  </div>
                ));
              })()}
              <div className="kit-two">
                <button type="button" className="kit-btn" disabled={busy !== ''} onClick={() => looksRight(open)}>{busy === 'saving' ? 'Saving…' : 'Looks right'}</button>
                <button type="button" className="kit-btn kit-btn--white" disabled={busy !== ''} onClick={() => setFix({ ...cur, choices: cur.choices.length ? cur.choices : [{ text: '', mistake: '' }, { text: '', mistake: '' }] })}>Fix it</button>
              </div>
            </>
          )}
        </div>
      )}

      {steps.length > 0 && (
        <div className="kit-card">
          <b style={{ fontSize: 16, lineHeight: '24px' }}>Next</b>
          {others.filter(({ s }) => !s.checked).map(({ s, i }) => (
            <button key={i} type="button" className="kit-steprow" onClick={() => { setFix(null); setOpen(i); }}>
              <span>{i + 1} · {s.title ? `${s.title}: ` : ''}{s.text}</span>
              <span aria-hidden="true">›</span>
            </button>
          ))}
          {!others.some(({ s }) => !s.checked) && <p className="kit-small">Nothing else to check in this question.</p>}
          <button type="button" className="kit-link" style={{ alignSelf: 'flex-start' }} disabled={!!fix} onClick={addStep}>+ Add a step</button>
        </div>
      )}

      {checkedCount > 0 && (
        <div className="kit-card">
          <div className="kit-card-head">
            <b>Checked</b>
            <span className="kit-pill good">{checkedCount} of {steps.length}</span>
          </div>
          {others.filter(({ s }) => s.checked).map(({ s, i }) => (
            <button key={i} type="button" className="kit-steprow" onClick={() => { setFix(null); setOpen(i); }}>
              <span>{i + 1} · {s.title ? `${s.title}: ` : ''}{s.text}</span>
              <Check size={14} className="ok" aria-label="Checked" />
            </button>
          ))}
        </div>
      )}

      {steps.length > 0 && toCheck > 0 && (
        <p className="kit-small kit-center">Check {toCheck} more step{toCheck === 1 ? '' : 's'} to finish Question {q.position}</p>
      )}
      {last && !toCheck && halfDone.length > 0 && (
        <p className="kit-small kit-center">Question {halfDone.map((x) => x.position).join(', ')} still {halfDone.length === 1 ? 'has' : 'have'} steps to check.</p>
      )}
      {last ? (
        <button type="button" className="kit-btn" disabled={toCheck > 0 || !canPublish || busy !== ''} onClick={publish}>
          {busy === 'publishing' ? 'Publishing…' : 'Publish pack'}
        </button>
      ) : (
        <button type="button" className="kit-btn" disabled={toCheck > 0 || busy !== ''} onClick={() => goTo(qi + 1)}>
          Next: Question {pack.questions[qi + 1].position}
        </button>
      )}
      <button type="button" className="kit-btn kit-btn--white" onClick={() => goTo(null)}>Save and leave</button>
    </div>
  );
}
