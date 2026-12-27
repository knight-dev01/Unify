import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Check } from 'lucide-react';
import { ROUTES } from '../../lib/routes';
import { api, type KitPack, type KitWeek } from '../../lib/api';
import { PAPER_PROMPT, copyText, guessWeek, parsePaperQuestions } from '../../lib/kit';
import { uploadDiagram } from '../../lib/storage';
import { describeError } from '../../lib/errors';
import { toastError } from '../../lib/toast';
import Flash from '../../components/Flash';
import { KitBanner, KitBars, KitHead, PackCard, nextPackQuestion } from './kitParts';

// Add a past paper (handoff G6–G8): which paper → paste the questions →
// check them → publish, with an optional practice pack (G8b checks its steps).
const KINDS = [
  { id: 'exam', label: 'Exam' },
  { id: 'mid-semester', label: 'Mid-semester test' },
  { id: 'quiz', label: 'Quiz' },
] as const;
type Kind = (typeof KINDS)[number]['id'];

/** The last three academic sessions; a new one starts in September. */
function recentSessions(now = new Date()): string[] {
  const start = now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1;
  return [0, 1, 2].map((k) => `${start - k}/${start - k + 1}`);
}

type DraftQ = {
  text: string;
  marks: number;
  marksLabel: string;
  week: number | null;
  diagramNeeded: boolean;
  diagramUrl: string;
};

const SHOWN = 4;

export default function KitPaperRoute() {
  const { courseCode } = useParams();
  // React Router already URL-decodes params — never decode again here
  // (a stray % once crashed a course screen).
  const course = (courseCode || '').trim();
  const sessions = useMemo(() => recentSessions(), []);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [session, setSession] = useState(sessions[1]);
  const [older, setOlder] = useState(false);
  const [kind, setKind] = useState<Kind>('exam');
  const [duration, setDuration] = useState('');
  const [answer, setAnswer] = useState('');
  const [copied, setCopied] = useState(false);
  const [pasted, setPasted] = useState('');
  const [questions, setQuestions] = useState<DraftQ[]>([]);
  const [showAll, setShowAll] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [uploading, setUploading] = useState<number | null>(null);
  // The prepared picture, shown on its question while it uploads.
  const [preview, setPreview] = useState<string | null>(null);
  const [makePack, setMakePack] = useState(true);
  const [outlineWeeks, setOutlineWeeks] = useState<KitWeek[]>([]);
  const [pack, setPack] = useState<KitPack | null>(null);
  const [live, setLive] = useState(false);
  // Retry safety: once saved, a failed publish retries against the same
  // draft (PATCH) instead of creating a duplicate paper.
  const [paperId, setPaperId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setErrorState] = useState('');
  const setError = (m: string) => { setErrorState(m); if (m) toastError(m); };
  const pictureFor = useRef<number | null>(null);
  const picInput = useRef<HTMLInputElement>(null);

  const parsed = useMemo(() => parsePaperQuestions(pasted), [pasted]);
  const instructions = [duration.trim(), answer.trim()].filter(Boolean).join(' · ');
  const kindLabel = KINDS.find((k) => k.id === kind)?.label || 'Exam';

  useEffect(() => {
    let cancelled = false;
    api.kitGet(course).then((s) => {
      if (!cancelled) setOutlineWeeks(s.outline?.weeks.filter((w) => !w.comingSoon) || []);
    }).catch(() => { /* week tags can be picked by hand */ });
    return () => { cancelled = true; };
  }, [course]);

  const copy = async () => {
    setError('');
    if (await copyText(PAPER_PROMPT)) setCopied(true);
    else setError('Copy failed. Long-press the prompt text to copy it by hand.');
  };

  const toCheck = () => {
    setError('');
    if (!parsed.length) {
      setError('No questions found. Each one should start with “Question 1”, “Q1” or “1.”.');
      return;
    }
    // Coming back from G7 with the same questions keeps their tags and pictures.
    const keep = questions.length === parsed.length ? questions : [];
    setQuestions(parsed.map((q, i) => ({
      text: q.text,
      marks: keep[i] ? keep[i].marks : q.marks,
      marksLabel: keep[i] ? keep[i].marksLabel : q.marksLabel,
      week: keep[i] ? keep[i].week : guessWeek(q.text, outlineWeeks),
      diagramNeeded: keep[i] ? keep[i].diagramNeeded : q.diagramNeeded,
      diagramUrl: keep[i] ? keep[i].diagramUrl : '',
    })));
    setEditing(null);
    setShowAll(false);
    setStep(3);
  };

  const setQ = (i: number, patch: Partial<DraftQ>) => setQuestions((qs) => qs.map((q, j) => (j === i ? { ...q, ...patch } : q)));

  const addPicture = async (file: File | undefined) => {
    const i = pictureFor.current;
    if (!file || i === null) return;
    setUploading(i);
    try {
      const r = await uploadDiagram(file, course, questions[i]?.week || 0, setPreview);
      if (r.url) setQ(i, { diagramUrl: r.url, diagramNeeded: true });
      else setError(r.error || 'That picture did not upload. Try again.');
    } finally {
      setUploading(null);
      setPreview(null);
      if (picInput.current) picInput.current.value = '';
    }
  };

  const publish = async () => {
    setError('');
    const rows = questions.filter((q) => q.text.trim());
    if (!rows.length) {
      setError('Add at least one question before publishing.');
      return;
    }
    setSaving(true);
    try {
      const qs = rows.map((q) => ({ text: q.text.trim(), marks: q.marks, week: q.week, diagramNeeded: q.diagramNeeded, diagramUrl: q.diagramUrl }));
      let id = paperId;
      if (id) {
        // A previous attempt already saved this draft (publish failed
        // after the save): update it in place instead of duplicating.
        await api.kitPatchPaper(id, { session, kind, instructions, questions: qs });
      } else {
        const r = await api.kitSavePaper({ course, session, kind, instructions, questions: qs, makePracticePack: makePack });
        id = r.paperId;
        setPaperId(id);
      }
      await api.kitPublishPaper(id);
      setPack(null);
      if (makePack) {
        try {
          const packs = await api.kitPacks(course);
          setPack(packs.packs.find((p) => p.paperId === id) || null);
        } catch {
          setPack(null);
        }
      }
      setLive(true);
    } catch (err) {
      setError(describeError(err, 'publish the paper'));
    } finally {
      setSaving(false);
    }
  };

  const startOver = () => {
    setLive(false);
    setPack(null);
    setPaperId(null);
    setPasted('');
    setQuestions([]);
    setCopied(false);
    setStep(1);
  };

  if (live) {
    const next = pack ? nextPackQuestion(pack) : null;
    return (
      <div className="kit">
        <KitHead to={ROUTES.kit(course)} eyebrow={course} title="Past questions" />
        <KitBanner title={`${session} ${kindLabel.toLowerCase()} is live`}>
          Students see it under Practice → Past questions, tagged by week.
        </KitBanner>
        {pack && <PackCard pack={pack} hrefFor={(qi) => ROUTES.kitPack(course, pack.id, qi)} />}
        {pack && next !== null && (
          <Link to={ROUTES.kitPack(course, pack.id, next)} className="kit-btn">Check Q{pack.questions[next].position} steps</Link>
        )}
        <button type="button" className={`kit-btn${pack && next !== null ? ' kit-btn--white' : ''}`} onClick={startOver}>Add another paper</button>
        {!pack && <Link to={ROUTES.kit(course)} className="kit-btn kit-btn--white">Back to Course kit</Link>}
      </div>
    );
  }

  const shown = showAll ? questions : questions.slice(0, SHOWN);

  return (
    <div className="kit">
      {step === 1 ? (
        <KitHead to={ROUTES.kit(course)} eyebrow="Step 1 of 3" title="Add a past paper" />
      ) : (
        <KitHead onBack={() => setStep((step - 1) as 1 | 2)} eyebrow={`Step ${step} of 3`} title="Add a past paper" />
      )}
      <KitBars step={step} />
      {error && <Flash tone="error" message={error} ttl={6000} onDismiss={() => setError('')} />}

      {step === 1 && (
        <>
          <h1 className="kit-h2">Which paper is this?</h1>
          <div className="kit-card">
            <div className="kit-label">Session</div>
            <div className="kit-chiprow" role="radiogroup" aria-label="Session">
              {sessions.map((s) => (
                <button key={s} type="button" role="radio" aria-checked={!older && session === s} className={`kit-chip${!older && session === s ? ' on' : ''}`} onClick={() => { setOlder(false); setSession(s); }}>{s}</button>
              ))}
              <button type="button" role="radio" aria-checked={older} className={`kit-chip${older ? ' on' : ''}`} onClick={() => { setOlder(true); setSession(''); }}>Older</button>
            </div>
            {older && (
              <input className="kit-input" value={session} placeholder="e.g. 2019/2020" aria-label="Which session" maxLength={40} onChange={(e) => setSession(e.target.value)} />
            )}
            <div className="kit-label">Type</div>
            <div className="kit-chiprow" role="radiogroup" aria-label="Type">
              {KINDS.map((k) => (
                <button key={k.id} type="button" role="radio" aria-checked={kind === k.id} className={`kit-chip${kind === k.id ? ' on' : ''}`} onClick={() => setKind(k.id)}>{k.label}</button>
              ))}
            </div>
            <div className="kit-label">Instructions on the paper</div>
            <div className="kit-chiprow">
              <input className="kit-chip soft" value={duration} placeholder="2 hours" aria-label="How long the paper is" maxLength={40} onChange={(e) => setDuration(e.target.value)} />
              <input className="kit-chip soft" value={answer} placeholder="Answer 4 of 6" aria-label="How many questions to answer" maxLength={80} onChange={(e) => setAnswer(e.target.value)} />
            </div>
          </div>
          <div className="kit-prompt">
            <div className="kit-prompt-k">Prompt</div>
            <p>{PAPER_PROMPT}</p>
          </div>
          <button type="button" className="kit-btn" onClick={copy}>{copied ? 'Copied. Open your AI app' : 'Copy prompt'}</button>
          <button
            type="button"
            className="kit-btn kit-btn--white"
            onClick={() => {
              if (!session.trim()) { setError('Pick the session, or type it after Older.'); return; }
              setError('');
              setStep(2);
            }}
          >
            Paste the result · Next
          </button>
        </>
      )}

      {step === 2 && (
        <>
          <h1 className="kit-h2">Paste the questions</h1>
          <textarea
            className="kit-paste"
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            placeholder={'Question 1 (10 marks)\n(a) …\n(b) …\nQuestion 2 (10 marks)\n…'}
            aria-label="Paste the questions"
          />
          <div className="kit-row">
            <span className="kit-small" style={{ fontWeight: 600 }}>{parsed.length} question{parsed.length === 1 ? '' : 's'} found so far</span>
            {pasted && <button type="button" className="kit-link" onClick={() => setPasted('')}>Clear</button>}
          </div>
          <button type="button" className="kit-btn" onClick={toCheck}>Check the questions</button>
        </>
      )}

      {step === 3 && (
        <>
          <h1 className="kit-h2">Check the questions</h1>
          <p className="kit-small" style={{ fontWeight: 600 }}>
            {[`${session} ${kindLabel}`, instructions, `${questions.length} found`].filter(Boolean).join(' · ')}
          </p>
          {shown.map((q, i) => (
            <div key={i} className="kit-card">
              <div className="kit-card-head">
                <span className="kit-card-t">Question {i + 1}</span>
                <span className="kit-small" style={{ fontWeight: 700 }}>
                  {q.marksLabel && q.marks === eval0(q.marksLabel) ? q.marksLabel : `${q.marks} mark${q.marks === 1 ? '' : 's'}`}
                </span>
              </div>
              {editing === i ? (
                <>
                  <textarea className="kit-input" rows={5} value={q.text} aria-label={`Question ${i + 1}`} onChange={(e) => setQ(i, { text: e.target.value })} />
                  <div className="kit-two">
                    <label className="kit-label">Marks
                      <input className="kit-input" type="number" min={0} max={200} value={q.marks} onChange={(e) => setQ(i, { marks: Math.min(200, Math.max(0, Math.round(Number(e.target.value) || 0))) })} />
                    </label>
                    <label className="kit-label">Week
                      <select className="kit-input" value={q.week ?? ''} onChange={(e) => setQ(i, { week: e.target.value ? Number(e.target.value) : null })}>
                        <option value="">No week</option>
                        {(outlineWeeks.length ? outlineWeeks.map((w) => w.week) : Array.from({ length: 15 }, (_, k) => k + 1)).map((n) => {
                          const t = outlineWeeks.find((w) => w.week === n)?.title;
                          return <option key={n} value={n}>{t ? `Week ${n} · ${t}` : `Week ${n}`}</option>;
                        })}
                      </select>
                    </label>
                  </div>
                  <button type="button" className="kit-tickrow" style={{ padding: 12, borderRadius: 12 }} role="checkbox" aria-checked={q.diagramNeeded} onClick={() => setQ(i, { diagramNeeded: !q.diagramNeeded })}>
                    <span className={`kit-box${q.diagramNeeded ? ' on' : ''}`} style={{ marginTop: 0 }}>{q.diagramNeeded && <Check size={14} strokeWidth={3} />}</span>
                    <span style={{ fontSize: 14, fontWeight: 700 }}>This question has a diagram</span>
                  </button>
                  <div className="kit-row">
                    <button type="button" className="kit-link" style={{ color: 'var(--u-red)' }} onClick={() => { setQuestions((qs) => qs.filter((_, j) => j !== i)); setEditing(null); }}>Remove question</button>
                    <button type="button" className="kit-link" disabled={!q.text.trim()} onClick={() => setEditing(null)}>Done</button>
                  </div>
                </>
              ) : (
                <>
                  <p className="kit-qtext">{q.text}</p>
                  {uploading === i && preview ? <img className="kit-qimg" src={preview} alt="Uploading this picture" style={{ opacity: 0.6 }} /> : q.diagramUrl && <img className="kit-qimg" src={q.diagramUrl} alt={`Diagram for question ${i + 1}`} />}
                  <div className="kit-chiprow" style={{ alignItems: 'center' }}>
                    {q.week ? <span className="kit-pill good">Week {q.week}</span> : <button type="button" className="kit-pill muted" onClick={() => setEditing(i)}>No week</button>}
                    {q.diagramNeeded && (
                      <button type="button" className={`kit-pill${q.diagramUrl ? ' good' : ''}`} disabled={uploading !== null} onClick={() => { pictureFor.current = i; picInput.current?.click(); }}>
                        {uploading === i ? 'Uploading…' : q.diagramUrl ? 'Change picture' : 'Diagram needed'}
                      </button>
                    )}
                    <button type="button" className="kit-link" onClick={() => setEditing(i)}>Edit</button>
                  </div>
                </>
              )}
            </div>
          ))}
          {!showAll && questions.length > SHOWN && (
            <button type="button" className="kit-link kit-link--big" style={{ color: 'var(--text2)' }} onClick={() => setShowAll(true)}>
              + {questions.length - SHOWN} more question{questions.length - SHOWN === 1 ? '' : 's'}
            </button>
          )}
          <input ref={picInput} type="file" accept="image/*" hidden onChange={(e) => void addPicture(e.target.files?.[0])} />
          <button type="button" className="kit-tickrow" role="checkbox" aria-checked={makePack} onClick={() => setMakePack(!makePack)}>
            <span className={`kit-box${makePack ? ' on' : ''}`}>{makePack && <Check size={14} strokeWidth={3} />}</span>
            <span>
              <b>Also make a practice pack</b>
              <span className="sub">Same questions with the figures changed, broken into steps. You check each step before it goes live.</span>
            </span>
          </button>
          <button type="button" className="kit-btn" disabled={saving || uploading !== null} onClick={publish}>{saving ? 'Publishing…' : 'Publish paper'}</button>
        </>
      )}
    </div>
  );
}

/** "6 + 4 marks" → 10, so an edited mark count stops showing the old label. */
function eval0(label: string): number {
  return (label.match(/\d+/g) || []).map(Number).reduce((a, b) => a + b, 0);
}
