import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileText, Trash2 } from 'lucide-react';
import { api, type StudioDraft, type StudioLiveWeek } from '../../lib/api';
import { describeError } from '../../lib/errors';
import '../../styles/studio-handoff.css';

// Studio screens 2, S-R, S-L and S-L2 from the 24 Dec 2026 handoff.

export type StudioTab = 'compose' | 'review' | 'live';
export type PickCourse = { code: string; live: number; total: number };

export function StudioTop({ tab, onTab }: { tab: StudioTab; onTab: (t: StudioTab) => void }) {
  return (
    <>
      <div className="sh-title">
        <div className="sh-eyebrow">Studio</div>
        <h1 className="sh-h1">Write a week.</h1>
        <p className="sh-lead">Pick a course and week. Add your notes. Review. Publish.</p>
      </div>
      <div className="sh-seg" role="tablist" aria-label="Studio">
        {(['compose', 'review', 'live'] as StudioTab[]).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => onTab(t)}>
            {t === 'compose' ? 'Compose' : t === 'review' ? 'Review' : 'Live'}
          </button>
        ))}
      </div>
    </>
  );
}

export function CoursePicker({ courses, value, onPick }: { courses: PickCourse[]; value: string; onPick: (code: string) => void }) {
  if (!courses.length) return null;
  return (
    <div className="sh-courses">
      {courses.map((c) => (
        <button key={c.code} type="button" className="sh-course" aria-pressed={value.trim().toUpperCase() === c.code.toUpperCase()} onClick={() => onPick(c.code)}>
          <b>{c.code}</b>
          <span>{c.live} of {c.total} live</span>
        </button>
      ))}
    </div>
  );
}

export function WeekPicker({ total, live, value, onChange }: { total: number; live: Set<number>; value: string; onChange: (w: string) => void }) {
  const n = Number(value);
  const status = live.has(n) ? `Week ${n} is live. Publishing adds a new version.` : `Week ${n} is ready to write`;
  return (
    <>
      <div className="sh-weekhead">
        <b>Week</b>
        <span>{status}</span>
      </div>
      <div className="sh-weeks" role="radiogroup" aria-label="Week">
        {Array.from({ length: total }, (_, i) => i + 1).map((w) => {
          const on = w === n;
          return (
            <button key={w} type="button" role="radio" aria-checked={on} onClick={() => onChange(String(w))} className={`sh-week${on ? ' is-on' : live.has(w) ? ' is-live' : ''}`}>
              {w}
            </button>
          );
        })}
      </div>
    </>
  );
}

export function AddNotesOptions({ onCopy, onPaste, onPhotos }: { onCopy: () => void; onPaste: () => void; onPhotos: () => void }) {
  const chev = (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" style={{ flexShrink: 0, color: 'var(--text2)' }}>
      <path d="M7.5 4.5 13 10l-5.5 5.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
  return (
    <>
      <h2 className="sh-h2">Add your notes</h2>
      <div className="sh-kicker">With text from an AI app</div>
      <button type="button" className="sh-option" onClick={onCopy}>
        <span className="sh-ico" aria-hidden="true"><FileText size={22} /></span>
        <span className="sh-option-text">
          <span className="sh-option-title">1 · Copy the prompt <span className="sh-chip">Start here</span></span>
          <span className="sh-option-body">Take it to Claude, ChatGPT or any AI app with photos of your lecturer’s notes. It sends back your notes in Unify Learn’s structure.</span>
        </span>
        {chev}
      </button>
      <button type="button" className="sh-option" onClick={onPaste}>
        <span className="sh-ico" aria-hidden="true"><FileText size={22} /></span>
        <span className="sh-option-text">
          <span className="sh-option-title">2 · Paste your notes <span className="sh-chip">Next</span></span>
          <span className="sh-option-body">Paste what your AI app gave you. Unify Learn builds the week from it.</span>
        </span>
        {chev}
      </button>
      <div className="sh-kicker">Or with photos</div>
      <button type="button" className="sh-option" onClick={onPhotos}>
        <span className="sh-ico" aria-hidden="true"><FileText size={22} /></span>
        <span className="sh-option-text">
          <span className="sh-option-title">Upload photos of your notes</span>
          <span className="sh-option-body">Upload photos of the lecturer’s pages from your gallery. Unify Learn reads the text, formulas and diagrams, then builds the week.</span>
        </span>
        {chev}
      </button>
      <div className="sh-foot">2 courses per contributor · Drafts save automatically</div>
    </>
  );
}

/* ================================ S-R ================================ */

export type DraftAction = 'review' | 'diagrams' | 'progress' | 'publish' | 'rebuild';

function draftLine(d: StudioDraft): { chip: string; tone: '' | 'warn' | 'quiet'; meta: string; action: string; act: DraftAction } {
  const secs = d.sections > 0 ? `${d.sections} section${d.sections === 1 ? '' : 's'}` : '';
  if (d.status === 'building') return { chip: 'Building', tone: 'quiet', meta: 'Building… about a minute', action: 'View progress ›', act: 'progress' };
  if (d.status === 'failed') return { chip: 'Stopped', tone: 'warn', meta: 'The build stopped before it finished. Your notes are saved.', action: 'Build it again ›', act: 'rebuild' };
  if (d.diagrams_missing > 0)
    return { chip: 'Needs diagrams', tone: 'warn', meta: [secs, `${d.diagrams_missing} of ${d.diagrams_total} diagram${d.diagrams_total === 1 ? '' : 's'} missing`].filter(Boolean).join(' · '), action: 'Continue review ›', act: 'diagrams' };
  if (d.status === 'ready') return { chip: 'Ready', tone: '', meta: 'Ready to publish · all checks passed', action: 'Review and publish ›', act: 'publish' };
  return { chip: d.edit_of_live ? 'Editing a live week' : 'In review', tone: 'quiet', meta: [secs, d.edit_of_live ? 'Students see the live version until you publish' : 'Not reviewed yet'].filter(Boolean).join(' · '), action: 'Continue review ›', act: 'review' };
}

export function ReviewTab({ course, onOpen, onDeleted }: { course: string; onOpen: (d: StudioDraft, act: DraftAction) => void; onDeleted?: (course: string, week: number) => void }) {
  const [drafts, setDrafts] = useState<StudioDraft[] | null>(null);
  const [error, setError] = useState('');
  // Live test (31 Dec): a draft could never be removed, so an abandoned one
  // stayed here for good. Delete asks first; it can't be undone.
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const remove = async (d: StudioDraft) => {
    setDeleting(d.id);
    setError('');
    try {
      await api.studioDraftDelete(d.course, d.week);
      setDrafts((list) => (list || []).filter((x) => x.id !== d.id));
      setConfirmId(null);
      onDeleted?.(d.course, d.week);
    } catch (e) {
      setError(describeError(e, 'delete that draft'));
    } finally {
      setDeleting(null);
    }
  };
  useEffect(() => {
    let gone = false;
    const load = () => api.studioDrafts().then((r) => { if (!gone) { setDrafts(r.drafts); setError(''); } }).catch((e) => { if (!gone) setError(describeError(e, 'load your drafts')); });
    void load();
    // A building draft changes on its own: look again every 20 s while one is open.
    const t = window.setInterval(() => { if (!document.hidden) void load(); }, 20000);
    return () => { gone = true; window.clearInterval(t); };
  }, []);
  const code = course.trim().toUpperCase().replace(/\s+/g, '');
  const mine = (drafts || []).filter((d) => !code || d.course.toUpperCase().replace(/\s+/g, '') === code).sort((a, b) => a.week - b.week);
  return (
    <>
      <h2 className="sh-list-title">Drafts waiting for review</h2>
      {error && <div className="sh-empty" role="alert">{error}</div>}
      {drafts === null && !error && <div className="sh-empty">Loading your drafts…</div>}
      {drafts !== null && mine.length === 0 && <div className="sh-empty">No drafts for {course || 'this course'} yet. Start one from Compose.</div>}
      {mine.map((d) => {
        const l = draftLine(d);
        return (
          <div key={d.id} className="sh-card">
            <div className="sh-card-top">
              <span className="sh-card-title">Week {d.week}{d.title ? ` · ${d.title}` : ''}</span>
              <span className={`sh-chip${l.tone ? ` sh-chip--${l.tone}` : ''}`} style={{ fontSize: 11 }}>{l.chip}</span>
            </div>
            <div className="sh-card-meta">{l.meta}</div>
            {confirmId === d.id ? (
              <div className="sh-card-actions" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
                <span className="sh-card-meta" style={{ color: 'var(--u-warn-ink)' }}>Delete the Week {d.week} draft? Its notes and review go for good. This can't be undone.</span>
                <span style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="sh-btn sh-btn--danger" style={{ flex: 1, minHeight: 40 }} onClick={() => void remove(d)} disabled={deleting === d.id}>{deleting === d.id ? 'Deleting…' : 'Delete draft'}</button>
                  <button type="button" className="sh-btn sh-btn--white" style={{ flex: 1, minHeight: 40 }} onClick={() => setConfirmId(null)} disabled={deleting === d.id}>Keep it</button>
                </span>
              </div>
            ) : (
              <div className="sh-card-actions" style={{ justifyContent: 'space-between' }}>
                <button type="button" className="sh-link" onClick={() => onOpen(d, l.act)}>{l.action}</button>
                {d.status !== 'building' && (
                  <button type="button" className="sh-link" style={{ color: 'var(--text2)' }} onClick={() => setConfirmId(d.id)}>Delete</button>
                )}
              </div>
            )}
          </div>
        );
      })}
      <div className="sh-note">Drafts save automatically. A week goes live only when you publish it.</div>
    </>
  );
}

/* ============================== S-L / S-L2 ============================== */

const liveDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '');

/** "2–12", "2, 5–12": the weeks with nothing live. */
function weekRanges(ws: number[]): string {
  const out: string[] = [];
  for (let i = 0; i < ws.length; i++) {
    let j = i;
    while (j + 1 < ws.length && ws[j + 1] === ws[j] + 1) j++;
    out.push(i === j ? `${ws[i]}` : `${ws[i]}–${ws[j]}`);
    i = j;
  }
  return out.join(', ');
}

export function LiveTab({ course, totalWeeks, onEditLive, onChanged }: { course: string; totalWeeks: number; onEditLive: (week: number) => void; onChanged: () => void }) {
  const [data, setData] = useState<{ live: StudioLiveWeek[]; unpublished: (StudioLiveWeek & { unpublishedAt: string | null })[] } | null>(null);
  const [error, setError] = useState('');
  const [sheet, setSheet] = useState<StudioLiveWeek | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [reload, setReload] = useState(0);
  const code = course.trim().toUpperCase();
  useEffect(() => {
    if (!code) return;
    let gone = false;
    setData(null);
    setError('');
    api.studioLive(code).then((r) => { if (!gone) setData(r); }).catch((e) => { if (!gone) setError(describeError(e, 'load the live weeks')); });
    return () => { gone = true; };
  }, [code, reload]);
  if (!code) return <div className="sh-empty">Pick a course to see its live weeks.</div>;
  const liveSet = new Set((data?.live || []).map((w) => w.week));
  const notLive = Array.from({ length: totalWeeks }, (_, i) => i + 1).filter((w) => !liveSet.has(w));
  const unpublish = async (w: StudioLiveWeek) => {
    setBusy(w.week);
    setError('');
    try {
      await api.studioUnpublish(code, w.week);
      setSheet(null);
      setReload((n) => n + 1);
      onChanged();
    } catch (e) {
      setError(describeError(e, 'unpublish that week'));
    } finally {
      setBusy(null);
    }
  };
  const republish = async (w: StudioLiveWeek) => {
    setBusy(w.week);
    setError('');
    try {
      await api.studioRepublish(code, w.week);
      setReload((n) => n + 1);
      onChanged();
    } catch (e) {
      setError(describeError(e, 'publish that week again'));
    } finally {
      setBusy(null);
    }
  };
  const readers = (n: number) => `${n.toLocaleString()} student${n === 1 ? '' : 's'}`;
  return (
    <>
      <h2 className="sh-list-title">Live weeks · {code}</h2>
      {error && <div className="sh-empty" role="alert" style={{ color: 'var(--u-red)' }}>{error}</div>}
      {data === null && !error && <div className="sh-empty">Loading live weeks…</div>}
      {data?.live.map((w) => (
        <div key={w.week} className="sh-card">
          <div className="sh-card-top">
            <span className="sh-card-title">Week {w.week}{w.title ? ` · ${w.title}` : ''}</span>
            <span className="sh-chip" style={{ fontSize: 11 }}>Live</span>
          </div>
          <div className="sh-card-meta">
            {[w.liveSince ? `Live since ${liveDate(w.liveSince)}` : '', `${w.sections} section${w.sections === 1 ? '' : 's'}`, `${readers(w.readers)} reading`].filter(Boolean).join(' · ')}
          </div>
          <div className="sh-card-actions">
            <Link className="sh-link" to={`/learn/${encodeURIComponent(code)}/week/${w.week}?preview=1`}>Preview</Link>
            <button type="button" className="sh-link" onClick={() => setSheet(w)}>Edit or unpublish ›</button>
          </div>
        </div>
      ))}
      {data && data.unpublished.length > 0 && (
        <>
          <h2 className="sh-list-title">Unpublished</h2>
          {data.unpublished.map((w) => (
            <div key={w.week} className="sh-card">
              <div className="sh-card-top">
                <span className="sh-card-title">Week {w.week}{w.title ? ` · ${w.title}` : ''}</span>
                <span className="sh-chip sh-chip--quiet" style={{ fontSize: 11 }}>Hidden</span>
              </div>
              <div className="sh-card-meta">Hidden from students{w.unpublishedAt ? ` since ${liveDate(w.unpublishedAt)}` : ''}. Their progress and answers are kept.</div>
              <div className="sh-card-actions">
                <button type="button" className="sh-link" disabled={busy === w.week} onClick={() => void republish(w)}>{busy === w.week ? 'Publishing…' : 'Publish again ›'}</button>
                <button type="button" className="sh-link" onClick={() => onEditLive(w.week)}>Edit first ›</button>
              </div>
            </div>
          ))}
        </>
      )}
      {data && notLive.length > 0 && (
        <div className="sh-card-meta sh-infobox">
          {notLive.length === 1 ? `Week ${notLive[0]} is not live yet.` : `Weeks ${weekRanges(notLive)} are not live yet.`} Publish them from Compose or Review.
        </div>
      )}
      {sheet && (
        <div className="sh-scrim" onClick={() => busy === null && setSheet(null)}>
          <div className="sh-sheet" role="dialog" aria-modal="true" aria-label={`Week ${sheet.week} is live`} onClick={(e) => e.stopPropagation()}>
            <span className="sh-grab" aria-hidden="true" />
            <div>
              <h2 className="sh-sheet-title">Week {sheet.week} is live</h2>
              <div className="sh-card-meta">{readers(sheet.readers)} {sheet.readers === 1 ? 'is' : 'are'} reading this week.</div>
            </div>
            <button type="button" className="sh-choice" onClick={() => { setSheet(null); onEditLive(sheet.week); }}>
              <b>Edit this week</b>
              <span>You edit a copy. Students keep seeing the current version until you publish your changes.</span>
            </button>
            <button type="button" className="sh-choice sh-choice--danger" disabled={busy !== null} onClick={() => void unpublish(sheet)}>
              <b>{busy === sheet.week ? 'Unpublishing…' : 'Unpublish'}</b>
              <span>Hides the week from students. Their progress and answers are kept, and you can publish again later.</span>
            </button>
            <WeekVersions code={code} week={sheet.week} onChanged={() => { setReload((n) => n + 1); onChanged(); }} />
            <button type="button" className="sh-btn sh-btn--white" style={{ minHeight: 48, fontSize: 15 }} onClick={() => setSheet(null)} disabled={busy !== null}>Cancel</button>
          </div>
        </div>
      )}
    </>
  );
}

type AuthoredNote = { id: string; course: string; week: number; topic: number; lecture: number; version: number; title: string };

/** Your published topic versions for one live week. Moved here from Home
 *  (Home follows the handoff now): delete one version; older versions of
 *  that topic stay live for students. */
function WeekVersions({ code, week, onChanged }: { code: string; week: number; onChanged: () => void }) {
  const [notes, setNotes] = useState<AuthoredNote[] | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let gone = false;
    api.authored()
      .then((r) => { if (!gone) setNotes(r.notes.filter((n) => n.course.trim().toUpperCase() === code && n.week === week)); })
      .catch(() => { if (!gone) setNotes([]); });
    return () => { gone = true; };
  }, [code, week]);
  if (!notes || !notes.length) return null;
  // One row per topic: its latest version, with how many older ones stay.
  const rows = new Map<string, { n: AuthoredNote; older: number }>();
  for (const n of [...notes].sort((a, b) => b.version - a.version)) {
    const k = `${n.lecture || 1}::${n.topic}`;
    const g = rows.get(k);
    if (!g) rows.set(k, { n, older: 0 });
    else g.older += 1;
  }
  const remove = async (id: string) => {
    setDeleting(id);
    setError('');
    try {
      await api.noteDelete(id);
      setNotes((prev) => (prev || []).filter((n) => n.id !== id));
      setConfirm(null);
      onChanged();
    } catch (e) {
      setError(describeError(e, 'delete that version'));
    } finally {
      setDeleting(null);
    }
  };
  return (
    <div className="sh-versions">
      <div className="sh-card-meta" style={{ fontWeight: 800 }}>Your published versions</div>
      {[...rows.values()].sort((a, b) => (a.n.lecture || 1) - (b.n.lecture || 1) || a.n.topic - b.n.topic).map(({ n, older }) => (
        <div key={n.id} className="sh-version">
          <div style={{ flex: 1, minWidth: 0 }}>
            <b>{n.title || `Topic ${n.topic}`}</b>
            <span>Part {n.lecture || 1} · Topic {n.topic} · v{n.version}{older ? ` · ${older} older` : ''}</span>
          </div>
          {confirm === n.id ? (
            <>
              <button type="button" className="sh-link" style={{ color: 'var(--u-red)' }} disabled={deleting !== null} onClick={() => void remove(n.id)}>{deleting === n.id ? 'Deleting…' : 'Delete'}</button>
              <button type="button" className="sh-link" disabled={deleting !== null} onClick={() => setConfirm(null)}>Keep</button>
            </>
          ) : (
            <button type="button" className="sh-version-del" aria-label={`Delete version ${n.version} of topic ${n.topic}`} onClick={() => setConfirm(n.id)}><Trash2 size={16} aria-hidden="true" /></button>
          )}
        </div>
      ))}
      {confirm && <div className="sh-card-meta">{older(rows, confirm) ? 'The older version of this topic goes live again for students.' : 'This is the only version of this topic. Students stop seeing it.'}</div>}
      {error && <div className="sh-card-meta" role="alert" style={{ color: 'var(--u-red)' }}>{error}</div>}
    </div>
  );
}
const older = (rows: Map<string, { n: AuthoredNote; older: number }>, id: string) => [...rows.values()].find((r) => r.n.id === id)?.older ?? 0;
