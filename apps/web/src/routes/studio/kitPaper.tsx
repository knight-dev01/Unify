import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Copy } from 'lucide-react';
import { ROUTES } from '../../lib/routes';
import { api, type KitPack, type KitWeek } from '../../lib/api';
import { PAPER_PROMPT, copyText, parsePaperQuestions } from '../../lib/kit';
import { describeError } from '../../lib/errors';
import { toastError } from '../../lib/toast';
import BackButton from '../../components/BackButton';
import Flash from '../../components/Flash';

// Add a past paper (G6–G8): which paper → paste questions → check → publish.
const SESSIONS = ['2025/2026', '2024/2025', '2023/2024', '2022/2023'];
const KINDS = [
  { id: 'exam', label: 'Exam' },
  { id: 'mid-semester', label: 'Mid-semester test' },
  { id: 'quiz', label: 'Quiz' },
] as const;

type DraftQ = { text: string; marks: number; week: string; diagramNeeded: boolean };

/** Week tags accept whole weeks 1–30 only; anything else means untagged. */
function cleanWeek(raw: string): number | null {
  if (!raw.trim()) return null;
  const n = Number(raw.trim());
  return Number.isInteger(n) && n >= 1 && n <= 30 ? n : null;
}

export default function KitPaperRoute() {
  const { courseCode } = useParams();
  // React Router already URL-decodes params — never decode again here
  // (a stray % once crashed a course screen).
  const course = (courseCode || '').trim();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [session, setSession] = useState(SESSIONS[0]);
  const [kind, setKind] = useState<(typeof KINDS)[number]['id']>('exam');
  const [instructions, setInstructions] = useState('');
  const [copied, setCopied] = useState(false);
  const [pasted, setPasted] = useState('');
  const [questions, setQuestions] = useState<DraftQ[]>([]);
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

  const shell = { maxWidth: 'var(--shell, 480px)', margin: '0 auto', padding: '20px 16px 96px' } as const;
  const parsed = useMemo(() => parsePaperQuestions(pasted), [pasted]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const s = await api.kitGet(course);
        if (!cancelled) setOutlineWeeks(s.outline?.weeks.filter((w) => !w.comingSoon) || []);
      } catch {
        // Outline suggestions are a nicety; week tags can be typed by hand.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [course]);

  const copy = async () => {
    setError('');
    if (await copyText(PAPER_PROMPT)) setCopied(true);
    else setError('Copy failed. Long-press the prompt text to copy it by hand.');
  };

  const toCheck = () => {
    setError('');
    const rows = pasted.trim() ? parsed : [];
    if (!rows.length) {
      setError('Nothing found yet. Paste the questions first.');
      return;
    }
    // Preserve review edits when bouncing between paste and check: rows
    // already reviewed (same count and order) keep their week tags,
    // marks tweaks and diagram flags.
    const keep = questions.length === rows.length ? questions : [];
    setQuestions(
      rows.map((q, i) => ({
        text: q.text,
        marks: keep[i] ? keep[i].marks : q.marks,
        week: keep[i] ? keep[i].week : '',
        diagramNeeded: keep[i] ? keep[i].diagramNeeded : /diagram needed|figure|diagram/i.test(q.text),
      }))
    );
    setStep(3);
  };

  const publish = async () => {
    setError('');
    const rows = questions.filter((q) => q.text.trim());
    if (!rows.length) {
      setError('Add at least one question before publishing.');
      return;
    }
    const badWeek = rows.findIndex((q) => q.week.trim() && cleanWeek(q.week) === null);
    if (badWeek >= 0) {
      setError(`Question ${badWeek + 1} has a week tag that isn't a whole week 1–30. Fix it or clear it.`);
      return;
    }
    setSaving(true);
    try {
      const payload = {
        course,
        session,
        kind,
        instructions: instructions.trim(),
        questions: rows.map((q) => ({
          text: q.text.trim(),
          marks: q.marks,
          week: cleanWeek(q.week),
          diagramNeeded: q.diagramNeeded,
        })),
        makePracticePack: makePack,
      };
      let id = paperId;
      if (id) {
        // A previous attempt already saved this draft (publish failed
        // after the save): update it in place instead of duplicating.
        await api.kitPatchPaper(id, { session, kind, instructions: instructions.trim(), questions: payload.questions });
      } else {
        const r = await api.kitSavePaper(payload);
        id = r.paperId;
        setPaperId(id);
      }
      await api.kitPublishPaper(id);
      if (makePack) {
        try {
          const packs = await api.kitPacks(course);
          setPack(packs.packs.find((p) => p.paperId === id) || null);
        } catch {
          setPack(null);
        }
      } else setPack(null);
      setLive(true);
    } catch (err) {
      setError(describeError(err, 'publish the paper'));
    } finally {
      setSaving(false);
    }
  };

  if (live) {
    return (
      <div style={shell}>
        <div style={{ background: '#0a0a0a', color: '#f5f4f0', borderRadius: 16, padding: 20, marginTop: 12 }}>
          <b style={{ fontSize: 17 }}>{session} {kind === 'exam' ? 'exam' : kind} is live</b>
          <p style={{ fontSize: 13, color: 'rgba(245,244,240,.7)', margin: '6px 0 0', lineHeight: 1.5 }}>
            Students can practice under Practice → Past questions, tagged by week.
          </p>
        </div>
        {pack && (
          <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, padding: 16, marginTop: 12 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <b style={{ flex: 1, fontSize: 14 }}>{pack.title || 'Pack 4 - Past-paper style'}</b>
              <span style={{ fontSize: 11, fontWeight: 800, padding: '4px 10px', borderRadius: 9999, background: 'var(--surface2)', color: 'var(--text2)' }}>Draft</span>
            </div>
            <div className="t-13 muted" style={{ marginTop: 4 }}>{pack.questions.length} questions · steps to check</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 10 }}>
              {pack.questions.slice(0, 4).map((q) => (
                <div key={q.questionId} style={{ fontSize: 13, display: 'flex', gap: 8 }}>
                  <span style={{ flex: 1 }}>Q{q.position}</span>
                  <span style={{ color: 'var(--text2)' }}>{q.state === 'checked' ? 'checked' : q.state === 'to_check' ? 'steps to check' : 'not started'}</span>
                </div>
              ))}
            </div>
            <p className="t-13 muted" style={{ marginTop: 10 }}>Check each step before the pack goes live.</p>
            <Link to={ROUTES.kitPack(course, pack.id)} className="btn btn--amber btn--block" style={{ textDecoration: 'none', textAlign: 'center', marginTop: 4 }}>
              Check the steps
            </Link>
          </div>
        )}
        <button
          className="btn btn--white btn--block"
          style={{ marginTop: 16 }}
          onClick={() => {
            setLive(false);
            setPack(null);
            setPaperId(null);
            setPasted('');
            setQuestions([]);
            setStep(1);
          }}
        >
          Add another paper
        </button>
        <Link to={ROUTES.kit(course)} className="btn btn--amber btn--block" style={{ textDecoration: 'none', textAlign: 'center', marginTop: 10 }}>
          Back to Course kit
        </Link>
      </div>
    );
  }

  return (
    <div style={shell}>
      <BackButton to={ROUTES.kit(course)} />
      <div className="t-13 muted" style={{ marginTop: 12 }}>{course} · Step {step} of 3</div>
      <h1 style={{ fontFamily: 'var(--fd)', fontWeight: 800, fontSize: 24, margin: '2px 0 0' }}>
        {step === 1 ? 'Which paper is this?' : step === 2 ? 'Paste the questions' : 'Check the questions'}
      </h1>
      {error && <Flash tone="error" message={error} ttl={6000} onDismiss={() => setError('')} />}

      {step === 1 && (
        <>
          <b style={{ display: 'block', fontSize: 13, marginTop: 16 }}>Session</b>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
            {SESSIONS.map((s) => (
              <button
                key={s}
                onClick={() => setSession(s)}
                style={{ padding: '10px 14px', borderRadius: 9999, border: 'none', fontWeight: 700, fontSize: 13, background: session === s ? 'var(--u-green)' : 'var(--surface2)', color: session === s ? '#0a0a0a' : 'var(--text2)' }}
              >
                {s}
              </button>
            ))}
          </div>
          <b style={{ display: 'block', fontSize: 13, marginTop: 16 }}>Type</b>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
            {KINDS.map((k) => (
              <button
                key={k.id}
                onClick={() => setKind(k.id)}
                style={{ padding: '10px 14px', borderRadius: 9999, border: 'none', fontWeight: 700, fontSize: 13, background: kind === k.id ? 'var(--u-green)' : 'var(--surface2)', color: kind === k.id ? '#0a0a0a' : 'var(--text2)' }}
              >
                {k.label}
              </button>
            ))}
          </div>
          <label style={{ display: 'block', fontSize: 13, fontWeight: 700, marginTop: 16 }}>
            Instructions on the paper
            <input
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="2 hours · Answer 4 of 6"
              style={{ width: '100%', marginTop: 6, padding: 12, border: '1px solid var(--border)', borderRadius: 12, display: 'block', fontSize: 14 }}
            />
          </label>
          <div style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 12, padding: 14, marginTop: 12, fontSize: 13, lineHeight: 1.6 }}>
            <b style={{ fontSize: 11, letterSpacing: 1, color: 'var(--text2)' }}>PROMPT</b>
            <p style={{ margin: '6px 0 0' }}>{PAPER_PROMPT}</p>
          </div>
          <button className="btn btn--amber btn--block" style={{ marginTop: 12 }} onClick={copy}>
            <Copy size={16} /> {copied ? 'Copied — open your AI app' : 'Copy prompt'}
          </button>
          <button className="btn btn--amber btn--block" style={{ marginTop: 10 }} onClick={() => setStep(2)}>
            Paste the result - Next
          </button>
        </>
      )}

      {step === 2 && (
        <>
          <textarea
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            placeholder={'Q1 Define… (6 marks)\n\nQ2 A tank has… (10 marks)'}
            rows={12}
            style={{ width: '100%', marginTop: 12, padding: 12, border: '1px solid var(--border)', borderRadius: 12, fontSize: 14, lineHeight: 1.6, display: 'block' }}
          />
          <div className="t-13 muted" style={{ marginTop: 8 }}>
            {parsed.length ? `${session} · ${parsed.length} found` : 'Paste the questions above'}
          </div>
          <button className="btn btn--amber btn--block" style={{ marginTop: 12 }} onClick={toCheck}>
            Check the questions
          </button>
        </>
      )}

      {step === 3 && (
        <>
          <div className="t-13 muted" style={{ marginTop: 12 }}>
            {session} · {kind} · {instructions || 'no instructions'} · {questions.length} found
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 8 }}>
            {questions.map((q, i) => (
              <div key={i} style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 12 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <b style={{ flex: 1, fontSize: 14 }}>Question {i + 1}</b>
                  <label style={{ fontSize: 12, color: 'var(--text2)', display: 'flex', gap: 4, alignItems: 'center' }}>
                    <input
                      type="number"
                      min={0}
                      max={200}
                      value={q.marks}
                      onChange={(e) => setQuestions(questions.map((x, j) => (j === i ? { ...x, marks: Math.min(200, Math.max(0, Number(e.target.value) || 0)) } : x)))}
                      style={{ width: 56, padding: 6, border: '1px solid var(--border)', borderRadius: 8, fontSize: 13 }}
                    /> marks
                  </label>
                  <button
                    onClick={() => setQuestions(questions.filter((_, j) => j !== i))}
                    style={{ background: 'none', border: 'none', fontSize: 12, fontWeight: 700, color: 'var(--text2)', textDecoration: 'underline' }}
                  >
                    Remove
                  </button>
                </div>
                <textarea
                  value={q.text}
                  onChange={(e) => setQuestions(questions.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))}
                  rows={3}
                  style={{ width: '100%', marginTop: 8, padding: 10, border: '1px solid var(--border)', borderRadius: 10, fontSize: 13, display: 'block' }}
                />
                <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center' }}>
                  <label style={{ flex: 1, fontSize: 12, color: 'var(--text2)' }}>
                    Week
                    <input
                      value={q.week}
                      onChange={(e) => setQuestions(questions.map((x, j) => (j === i ? { ...x, week: e.target.value } : x)))}
                      placeholder="e.g. 3"
                      list={`kit-weeks-${course}`}
                      style={{ width: '100%', marginTop: 4, padding: 8, border: '1px solid var(--border)', borderRadius: 8, fontSize: 13, display: 'block' }}
                    />
                  </label>
                  <label style={{ fontSize: 12, color: 'var(--text2)', display: 'flex', gap: 6, alignItems: 'center', marginTop: 18 }}>
                    <input
                      type="checkbox"
                      checked={q.diagramNeeded}
                      onChange={(e) => setQuestions(questions.map((x, j) => (j === i ? { ...x, diagramNeeded: e.target.checked } : x)))}
                    /> Diagram needed
                  </label>
                </div>
              </div>
            ))}
          </div>
          <datalist id={`kit-weeks-${course}`}>
            {outlineWeeks.map((w) => (
              <option key={w.week} value={w.week}>{`Week ${w.week}: ${w.title}`}</option>
            ))}
          </datalist>
          <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, marginTop: 12, lineHeight: 1.5 }}>
            <input type="checkbox" checked={makePack} onChange={(e) => setMakePack(e.target.checked)} style={{ marginTop: 3 }} />
            <span><b>Also make a practice pack.</b> Same questions with the figures changed, broken into steps. You check each step before it goes live.</span>
          </label>
          <button disabled={saving} className="btn btn--amber btn--block" style={{ marginTop: 12 }} onClick={publish}>
            {saving ? 'Publishing…' : 'Publish paper'}
          </button>
        </>
      )}
    </div>
  );
}
