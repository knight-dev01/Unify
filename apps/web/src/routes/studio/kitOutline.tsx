import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Check } from 'lucide-react';
import { ROUTES } from '../../lib/routes';
import { api } from '../../lib/api';
import { OUTLINE_PROMPT, copyText, missingWeeks, parseOutlineWeeks, weekRange, type ParsedWeek } from '../../lib/kit';
import { pageToJpeg } from '../../lib/photoPages';
import { describeError } from '../../lib/errors';
import { toastError } from '../../lib/toast';
import Flash from '../../components/Flash';
import { KitBanner, KitBars, KitHead } from './kitParts';

// Add course outline (handoff G2–G5): copy the prompt → paste the AI's result →
// check the weeks → publish. An outline that already exists opens on G4.
export default function KitOutlineRoute() {
  const { courseCode } = useParams();
  // React Router already URL-decodes params — never decode again here
  // (a stray % once crashed a course screen).
  const course = (courseCode || '').trim();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [copied, setCopied] = useState(false);
  const [pasted, setPasted] = useState('');
  const [weeks, setWeeks] = useState<ParsedWeek[]>([]);
  const [editing, setEditing] = useState<Set<number>>(new Set());
  const [live, setLive] = useState(false);
  const [noteWeeks, setNoteWeeks] = useState<Set<number>>(new Set());
  const [saving, setSaving] = useState(false);
  const [reading, setReading] = useState(false);
  // Each photo added, as the prepared page that is sent, and what it gave.
  const [shots, setShots] = useState<{ src: string; state: 'reading' | 'found' | 'nothing' }[]>([]);
  const [error, setErrorState] = useState('');
  const setError = (m: string) => { setErrorState(m); if (m) toastError(m); };
  const photoInput = useRef<HTMLInputElement>(null);
  const weeksRef = useRef(weeks);
  weeksRef.current = weeks;

  const parsed = useMemo(() => parseOutlineWeeks(pasted), [pasted]);
  const titled = useMemo(() => weeks.filter((w) => w.title.trim()), [weeks]);
  const missing = useMemo(() => missingWeeks(titled.map((w) => w.week)), [titled]);
  const total = Math.max(12, ...weeks.map((w) => w.week), 0);

  // A saved outline opens on "Check the weeks", ready to change.
  useEffect(() => {
    let cancelled = false;
    api.kitGet(course).then((s) => {
      if (cancelled || !s.outline?.weeks.length) return;
      setWeeks(s.outline.weeks.filter((w) => !w.comingSoon && w.title.trim()).map((w) => ({ week: w.week, title: w.title, summary: w.summary })));
      setStep(3);
    }).catch(() => { /* no outline yet: start at step 1 */ });
    return () => { cancelled = true; };
  }, [course]);

  // G5 marks the weeks that already have notes.
  useEffect(() => {
    if (!live) return;
    api.courseWeeks(course).then((r) => setNoteWeeks(new Set(r.weeks.map((w) => w.week)))).catch(() => { /* "Soon" for all */ });
  }, [live, course]);

  const copy = async () => {
    setError('');
    if (await copyText(OUTLINE_PROMPT)) setCopied(true);
    else setError('Copy failed. Long-press the prompt text to copy it by hand.');
  };

  const toCheck = () => {
    setError('');
    if (pasted.trim()) {
      if (!parsed.length) {
        setError('No weeks found. Each week should start with “Week 1:”, “Week 2:” and so on.');
        return;
      }
      // A week already edited on G4 keeps its edits over the fresh paste.
      const edited = new Map(weeks.filter((w) => w.title.trim()).map((w) => [w.week, w]));
      const merged = new Map(parsed.map((p) => [p.week, edited.get(p.week) || p]));
      for (const [n, w] of edited) if (!merged.has(n)) merged.set(n, w);
      setWeeks([...merged.values()].sort((a, b) => a.week - b.week));
    } else if (!weeks.length) {
      setError('Paste the weeks first, or go back and type them week by week.');
      return;
    }
    setStep(3);
  };

  const setWeek = (n: number, patch: Partial<ParsedWeek>) => setWeeks((ws) => ws.map((w) => (w.week === n ? { ...w, ...patch } : w)));
  const toggleEdit = (n: number, on: boolean) => setEditing((s) => {
    const next = new Set(s);
    if (on) next.add(n); else next.delete(n);
    return next;
  });

  // "Type weeks 8–12" / "No AI app?": empty cards to fill in, open for editing.
  const addEmpty = (nums: number[]) => {
    const have = new Set(weeks.map((w) => w.week));
    const add = nums.filter((n) => !have.has(n)).map((n) => ({ week: n, title: '', summary: '' }));
    setWeeks((ws) => [...ws, ...add].sort((a, b) => a.week - b.week));
    setEditing((s) => new Set([...s, ...nums]));
  };

  // "Add photo": read each page and fill in weeks that are still missing.
  const addPhotos = async (files: FileList | null) => {
    if (!files || !files.length) return;
    setError('');
    setReading(true);
    let found = 0;
    try {
      for (const f of Array.from(files).slice(0, 6)) {
        const img = await pageToJpeg(f);
        const src = `data:${img.mime};base64,${img.data}`;
        setShots((s) => [...s, { src, state: 'reading' }]);
        const mark = (state: 'found' | 'nothing') => setShots((s) => s.map((x) => (x.src === src ? { ...x, state } : x)));
        const res = await api.transcribePhotos([img]);
        if (res.readable === false || !res.text?.trim()) { mark('nothing'); continue; }
        const byWeek = new Map(weeksRef.current.map((w) => [w.week, w]));
        const before = found;
        for (const r of parseOutlineWeeks(res.text)) {
          const cur = byWeek.get(r.week);
          if (!cur || !cur.title.trim()) { byWeek.set(r.week, r); found++; }
        }
        mark(found > before ? 'found' : 'nothing');
        const next = [...byWeek.values()].sort((a, b) => a.week - b.week);
        weeksRef.current = next;
        setWeeks(next);
      }
      if (!found) setError('No new weeks found in that photo. Try a clearer photo, or type the weeks in.');
    } catch (e) {
      setShots((s) => s.map((x) => (x.state === 'reading' ? { ...x, state: 'nothing' } : x)));
      setError(describeError(e, 'read that photo'));
    } finally {
      setReading(false);
      if (photoInput.current) photoInput.current.value = '';
    }
  };

  const publish = async () => {
    setError('');
    if (!titled.length) {
      setError('Add at least one week with a title before publishing.');
      return;
    }
    setSaving(true);
    try {
      // Untitled weeks are sent as coming soon, never dropped silently.
      await api.kitSaveOutline(course, titled.map((w) => ({ week: w.week, title: w.title.trim(), summary: w.summary.trim() })), missing);
      await api.kitPublishOutline(course);
      setLive(true);
    } catch (err) {
      setError(describeError(err, 'publish the outline'));
    } finally {
      setSaving(false);
    }
  };

  if (live) {
    const shown = titled.slice(0, 4);
    const more = titled.length - shown.length;
    return (
      <div className="kit">
        <KitHead to={ROUTES.kit(course)} eyebrow={course} title="Course outline" />
        <KitBanner title="Outline is live">
          Students in {course} can see week{titled.length === 1 ? '' : 's'} {weekRange(titled.map((w) => w.week))} now. Your Write screen uses these week titles.
        </KitBanner>
        <div className="kit-k">What students see</div>
        <div className="kit-card" style={{ gap: 0, paddingTop: 4, paddingBottom: 4 }}>
          <div className="kit-list">
            {shown.map((w) => (
              <div key={w.week}>
                <span>Week {w.week} · {w.title}</span>
                {noteWeeks.has(w.week) ? <span className="ok">Notes <Check size={12} aria-hidden="true" /></span> : <span className="soon">Soon</span>}
              </div>
            ))}
          </div>
          {(more > 0 || missing.length > 0) && (
            <p className="kit-small" style={{ padding: '0 0 12px' }}>
              {[more > 0 ? `+ ${more} more week${more === 1 ? '' : 's'}` : '', missing.length ? `${missing.length} coming soon` : ''].filter(Boolean).join(', ')}
            </p>
          )}
        </div>
        <Link to={ROUTES.kitPaper(course)} className="kit-btn">Add past questions next</Link>
        <Link to={ROUTES.home} className="kit-btn kit-btn--white">Back to Home</Link>
      </div>
    );
  }

  const back = () => setStep(step === 3 && !pasted.trim() ? 1 : step === 3 ? 2 : 1);

  return (
    <div className="kit">
      {step === 1 ? (
        <KitHead to={ROUTES.kit(course)} eyebrow="Step 1 of 3" title="Add course outline" />
      ) : (
        <KitHead onBack={back} eyebrow={`Step ${step} of 3`} title="Add course outline" />
      )}
      <KitBars step={step} />
      {error && <Flash tone="error" message={error} ttl={6000} onDismiss={() => setError('')} />}

      {step === 1 && (
        <>
          <h1 className="kit-h2">Copy the prompt</h1>
          <p className="kit-lead">Take it to your AI app with a clear photo of each page of the outline your lecturer gave you.</p>
          <div className="kit-prompt">
            <div className="kit-prompt-k">Prompt</div>
            <p>{OUTLINE_PROMPT}</p>
          </div>
          <button type="button" className="kit-btn" onClick={copy}>{copied ? 'Copied. Open your AI app' : 'Copy prompt'}</button>
          <div className="kit-card">
            <b style={{ fontSize: 16, lineHeight: '24px' }}>Good photos</b>
            <ul className="kit-checks">
              <li>Whole page, flat, in daylight</li>
              <li>One photo per page, in order</li>
              <li>Turn the phone so the text is upright</li>
            </ul>
          </div>
          <button type="button" className="kit-btn kit-btn--white" onClick={() => setStep(2)}>I have the result · Next</button>
          <button
            type="button"
            className="kit-link kit-link--big"
            onClick={() => { addEmpty(Array.from({ length: 12 }, (_, i) => i + 1)); setStep(3); }}
          >
            No AI app? Type it week by week instead
          </button>
        </>
      )}

      {step === 2 && (
        <>
          <h1 className="kit-h2">Paste the outline</h1>
          <textarea
            className="kit-paste"
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            placeholder={'Week 1: Introduction to engineering systems\n- What a system is, inputs and outputs\nWeek 2: …'}
            aria-label="Paste the outline"
          />
          <div className="kit-row">
            <span className="kit-small" style={{ fontWeight: 600 }}>{parsed.length} week{parsed.length === 1 ? '' : 's'} found so far</span>
            {pasted && <button type="button" className="kit-link" onClick={() => setPasted('')}>Clear</button>}
          </div>
          <button type="button" className="kit-btn" onClick={toCheck}>Check the weeks</button>
        </>
      )}

      {step === 3 && (
        <>
          <h1 className="kit-h2">Check the weeks</h1>
          <div className="kit-chiprow">
            <span className="kit-pill good">{titled.length} of {total} weeks found</span>
            {missing.length > 0 && <span className="kit-pill">{missing.length} missing</span>}
          </div>
          {weeks.map((w) => {
            const open = editing.has(w.week) || !w.title.trim();
            return (
              <div key={w.week} className="kit-card">
                <div className="kit-week">
                  <span className="kit-num">{w.week}</span>
                  {open ? (
                    <input className="kit-input" value={w.title} placeholder={`Week ${w.week} title`} aria-label={`Week ${w.week} title`} onChange={(e) => { toggleEdit(w.week, true); setWeek(w.week, { title: e.target.value }); }} />
                  ) : (
                    <span className="kit-week-t">{w.title}</span>
                  )}
                  {!open && <button type="button" className="kit-link" onClick={() => toggleEdit(w.week, true)}>Edit</button>}
                </div>
                {open ? (
                  <>
                    <textarea className="kit-input" rows={2} value={w.summary} placeholder="Topics, separated by commas" aria-label={`Week ${w.week} topics`} onChange={(e) => setWeek(w.week, { summary: e.target.value })} />
                    <div className="kit-row">
                      <button type="button" className="kit-link" style={{ color: 'var(--u-red)' }} onClick={() => { setWeeks((ws) => ws.filter((x) => x.week !== w.week)); toggleEdit(w.week, false); }}>Remove week</button>
                      <button type="button" className="kit-link" disabled={!w.title.trim()} onClick={() => toggleEdit(w.week, false)}>Done</button>
                    </div>
                  </>
                ) : (
                  w.summary && <p className="kit-small">{w.summary}</p>
                )}
              </div>
            );
          })}
          {missing.length > 0 && (
            <div className="kit-missing">
              <b>Week{missing.length === 1 ? '' : 's'} {weekRange(missing)} {missing.length === 1 ? 'wasn’t' : 'weren’t'} in the photos</b>
              <p>Add another photo, type {missing.length === 1 ? 'it' : 'them'} in, or publish now and add {missing.length === 1 ? 'it' : 'them'} later. Students see “Coming soon” for {missing.length === 1 ? 'that week' : 'those weeks'}.</p>
              <div className="kit-chiprow">
                <button type="button" className="kit-chip" disabled={reading} onClick={() => photoInput.current?.click()}>{reading ? 'Reading the photo…' : 'Add photo'}</button>
                <button type="button" className="kit-chip" onClick={() => addEmpty(missing)}>Type week{missing.length === 1 ? '' : 's'} {weekRange(missing)}</button>
              </div>
              <input ref={photoInput} type="file" accept="image/*" multiple hidden onChange={(e) => void addPhotos(e.target.files)} />
            </div>
          )}
          {shots.length > 0 && (
            <div className="kit-chiprow" aria-label="Photos added">
              {shots.map((p, i) => (
                <figure key={i} style={{ margin: 0, width: 72, textAlign: 'center' }}>
                  <img src={p.src} alt={`Photo ${i + 1}`} style={{ width: 72, height: 96, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--border)', opacity: p.state === 'reading' ? 0.6 : 1 }} />
                  <figcaption style={{ fontSize: 12, lineHeight: '16px', color: p.state === 'found' ? 'var(--u-good)' : 'var(--text2)', marginTop: 2 }}>{p.state === 'reading' ? 'Reading…' : p.state === 'found' ? 'Weeks added' : 'Nothing new'}</figcaption>
                </figure>
              ))}
            </div>
          )}
          <button type="button" className="kit-btn" disabled={saving || reading} onClick={publish}>{saving ? 'Publishing…' : 'Publish outline'}</button>
        </>
      )}
    </div>
  );
}
