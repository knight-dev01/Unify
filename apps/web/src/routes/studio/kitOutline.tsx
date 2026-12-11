import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Check, Copy } from 'lucide-react';
import { ROUTES } from '../../lib/routes';
import { api } from '../../lib/api';
import { OUTLINE_PROMPT, copyText, missingWeeks, parseOutlineWeeks, type ParsedWeek } from '../../lib/kit';
import { describeError } from '../../lib/errors';
import { toastError } from '../../lib/toast';
import BackButton from '../../components/BackButton';
import Flash from '../../components/Flash';

// Add course outline (G3–G5): copy prompt → paste AI result → check weeks → publish.
export default function KitOutlineRoute() {
  const { courseCode } = useParams();
  // React Router already URL-decodes params — never decode again here
  // (a stray % once crashed a course screen).
  const course = (courseCode || '').trim();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [copied, setCopied] = useState(false);
  const [pasted, setPasted] = useState('');
  const [weeks, setWeeks] = useState<ParsedWeek[]>([]);
  const [live, setLive] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setErrorState] = useState('');
  const setError = (m: string) => { setErrorState(m); if (m) toastError(m); };

  const shell = { maxWidth: 'var(--shell, 480px)', margin: '0 auto', padding: '20px 16px 96px' } as const;
  const parsed = useMemo(() => parseOutlineWeeks(pasted), [pasted]);
  const titled = useMemo(() => weeks.filter((w) => w.title.trim()), [weeks]);
  const missing = useMemo(() => missingWeeks(titled.map((w) => w.week)), [titled]);

  const copy = async () => {
    setError('');
    if (await copyText(OUTLINE_PROMPT)) setCopied(true);
    else setError('Copy failed. Long-press the prompt text to copy it by hand.');
  };

  const toCheck = () => {
    setError('');
    if (pasted.trim()) {
      // Merge with any step-3 edits already made: a row the contributor
      // already touched (same week number) wins over the fresh parse.
      const edited = new Map(weeks.map((w) => [w.week, w]));
      setWeeks(parsed.map((p) => edited.get(p.week) || p));
    } else if (!weeks.length) {
      setError('Nothing found yet. Paste the weeks, or type them week by week below.');
      return;
    }
    setStep(3);
  };

  const addTypedWeek = () => {
    const taken = new Set(weeks.map((w) => w.week));
    const next = missing.length ? missing[0] : Math.max(0, ...weeks.map((w) => w.week)) + 1;
    if (taken.has(next)) return;
    setWeeks([...weeks, { week: next, title: '', summary: '' }].sort((a, b) => a.week - b.week));
  };

  const publish = async () => {
    setError('');
    // Untitled rows ship too: the backend stores them as coming-soon weeks
    // instead of dropping them silently.
    if (!titled.length) {
      setError('Add at least one week with a title before publishing.');
      return;
    }
    setSaving(true);
    try {
      await api.kitSaveOutline(course, weeks.map((w) => ({ week: w.week, title: w.title.trim(), summary: w.summary.trim() })), missing);
      await api.kitPublishOutline(course);
      setLive(true);
    } catch (err) {
      setError(describeError(err, 'publish the outline'));
    } finally {
      setSaving(false);
    }
  };

  if (live) {
    const liveMax = Math.max(0, ...titled.map((w) => w.week));
    const shown = titled.slice(0, 4);
    return (
      <div style={shell}>
        <div style={{ background: '#0a0a0a', color: '#f5f4f0', borderRadius: 16, padding: 20, marginTop: 12 }}>
          <b style={{ fontSize: 17 }}>Outline is live</b>
          <p style={{ fontSize: 13, color: 'rgba(245,244,240,.7)', margin: '6px 0 0', lineHeight: 1.5 }}>
            Students in {course} can see weeks 1–{liveMax} now. Your Write screen uses these week titles.
          </p>
        </div>
        <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1, color: 'var(--text2)', marginTop: 16 }}>WHAT STUDENTS SEE</div>
        <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, padding: 12, marginTop: 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {shown.map((w) => (
            <div key={w.week} style={{ fontSize: 13 }}>
              <b>Week {w.week}: {w.title}</b>
              <div style={{ color: 'var(--text2)', fontSize: 12 }}>{w.summary || 'Coming soon'}</div>
            </div>
          ))}
          {titled.length > 4 && <div className="t-13 muted">+ {titled.length - 4} more week{titled.length - 4 === 1 ? '' : 's'}{missing.length ? ', coming soon' : ''}</div>}
        </div>
        <Link to={ROUTES.kitPaper(course)} className="btn btn--amber btn--block" style={{ textDecoration: 'none', textAlign: 'center', marginTop: 16 }}>
          Add past questions next
        </Link>
        <Link to={ROUTES.home} className="btn btn--white btn--block" style={{ textDecoration: 'none', textAlign: 'center', marginTop: 10 }}>
          Back to Home
        </Link>
      </div>
    );
  }

  return (
    <div style={shell}>
      <BackButton to={ROUTES.kit(course)} />
      <div className="t-13 muted" style={{ marginTop: 12 }}>{course} · Step {step} of 3</div>
      <h1 style={{ fontFamily: 'var(--fd)', fontWeight: 800, fontSize: 24, margin: '2px 0 0' }}>
        {step === 1 ? 'Copy the prompt' : step === 2 ? 'Paste the outline' : 'Check the weeks'}
      </h1>
      {error && <Flash tone="error" message={error} ttl={6000} onDismiss={() => setError('')} />}

      {step === 1 && (
        <>
          <p style={{ fontSize: 13, color: 'var(--text2)', margin: '8px 0 0', lineHeight: 1.5 }}>
            Take it to your AI app with a clear photo of each page of the outline your lecturer gave you.
          </p>
          <div style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 12, padding: 14, marginTop: 12, fontSize: 13, lineHeight: 1.6 }}>
            <b style={{ fontSize: 11, letterSpacing: 1, color: 'var(--text2)' }}>PROMPT</b>
            <p style={{ margin: '6px 0 0' }}>{OUTLINE_PROMPT}</p>
          </div>
          <button className="btn btn--amber btn--block" style={{ marginTop: 12 }} onClick={copy}>
            <Copy size={16} /> {copied ? 'Copied — open your AI app' : 'Copy prompt'}
          </button>
          <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, padding: 16, marginTop: 12 }}>
            <b style={{ fontSize: 13 }}>Good photos</b>
            <ul style={{ margin: '8px 0 0', paddingLeft: 20, fontSize: 13, lineHeight: 1.9, color: 'var(--text2)' }}>
              <li>Whole page, flat, in daylight</li>
              <li>One photo per page, in order</li>
              <li>Turn the phone so the text is upright</li>
            </ul>
          </div>
          <button className="btn btn--amber btn--block" style={{ marginTop: 12 }} onClick={() => setStep(2)}>
            I have the result - Next
          </button>
          <button onClick={() => { setWeeks([{ week: 1, title: '', summary: '' }]); setStep(3); }} style={{ display: 'block', margin: '10px auto 0', background: 'none', border: 'none', fontSize: 13, fontWeight: 700, color: 'var(--u-good)', textDecoration: 'underline' }}>
            No AI app? Type it week by week instead
          </button>
        </>
      )}

      {step === 2 && (
        <>
          <textarea
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            placeholder={'Week 1: Introduction to engineering systems\nCovers inputs, outputs, feedback…\n\nWeek 2: …'}
            rows={12}
            style={{ width: '100%', marginTop: 12, padding: 12, border: '1px solid var(--border)', borderRadius: 12, fontSize: 14, lineHeight: 1.6, display: 'block' }}
          />
          <div className="t-13 muted" style={{ marginTop: 8 }}>
            {parsed.length ? `${parsed.length} week${parsed.length === 1 ? '' : 's'} found so far` : 'Paste the weeks above'}
          </div>
          <button className="btn btn--amber btn--block" style={{ marginTop: 12 }} onClick={toCheck}>
            Check the weeks
          </button>
        </>
      )}

      {step === 3 && (
        <>
          <div className="t-13 muted" style={{ marginTop: 12 }}>
            {titled.length} of {Math.max(12, ...weeks.map((w) => w.week), 0)} weeks with titles
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 8 }}>
            {weeks.map((w, i) => (
              <div key={w.week} style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 12 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <span style={{ width: 26, height: 26, borderRadius: 9999, background: 'var(--u-green)', color: '#0a0a0a', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <Check size={14} />
                  </span>
                  <b style={{ flex: 1, fontSize: 14 }}>Week {w.week}</b>
                  <button
                    onClick={() => setWeeks(weeks.filter((_, j) => j !== i))}
                    style={{ background: 'none', border: 'none', fontSize: 12, fontWeight: 700, color: 'var(--text2)', textDecoration: 'underline' }}
                  >
                    Remove
                  </button>
                </div>
                <input
                  value={w.title}
                  onChange={(e) => setWeeks(weeks.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))}
                  placeholder="Week title"
                  style={{ width: '100%', marginTop: 8, padding: 10, border: '1px solid var(--border)', borderRadius: 10, fontSize: 14, display: 'block' }}
                />
                <textarea
                  value={w.summary}
                  onChange={(e) => setWeeks(weeks.map((x, j) => (j === i ? { ...x, summary: e.target.value } : x)))}
                  placeholder="One-line summary"
                  rows={2}
                  style={{ width: '100%', marginTop: 8, padding: 10, border: '1px solid var(--border)', borderRadius: 10, fontSize: 13, display: 'block' }}
                />
              </div>
            ))}
          </div>
          <button onClick={addTypedWeek} style={{ marginTop: 10, background: 'none', border: '1px dashed var(--border)', borderRadius: 12, padding: 12, width: '100%', fontSize: 13, fontWeight: 700, color: 'var(--u-good)' }}>
            + Type another week
          </button>
          {missing.length > 0 && (
            <div style={{ background: 'var(--u-warn-tint)', border: '1px solid #fde68a', borderRadius: 12, padding: 12, marginTop: 12, fontSize: 13, lineHeight: 1.5 }}>
              <b>Weeks {missing.join(', ')} weren't in the photos</b>
              <div style={{ color: 'var(--text2)', marginTop: 4 }}>
                Add another photo, type them in, or publish now and add them later. Students see 'Coming soon' for those weeks.
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                <button onClick={() => setStep(1)} style={{ flex: 1, padding: 10, borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface)', fontWeight: 700, fontSize: 13 }}>
                  Add photo
                </button>
                <button onClick={addTypedWeek} style={{ flex: 1, padding: 10, borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface)', fontWeight: 700, fontSize: 13 }}>
                  Type week {missing[0]}
                </button>
              </div>
            </div>
          )}
          <button disabled={saving} className="btn btn--amber btn--block" style={{ marginTop: 12 }} onClick={publish}>
            {saving ? 'Publishing…' : 'Publish outline'}
          </button>
        </>
      )}
    </div>
  );
}
