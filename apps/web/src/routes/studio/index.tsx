import { toastError } from '../../lib/toast';
import { useEffect, useRef, useState } from 'react';
import { ProgressBar } from '../../components/redesign/ui';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ROUTES } from '../../lib/routes';
import { ArrowRight, Check, X, ChevronDown, FileText, ExternalLink, AlertTriangle, Sparkles, PenLine, Bot } from 'lucide-react';
import BackButton from '../../components/BackButton';
import Drop from '../../components/Drop';
import Flash from '../../components/Flash';
import { BoxBoy } from '../../components/redesign/brand';
import { TopicSlice } from '../../components/TopicSlice';
import { MathPlain } from '../../components/MathText';
import EoqQuiz from '../../components/EoqQuiz';
import { NoteBuilder, blankNote, normalizeNote, extractJsonPayload } from './NoteBuilder';
import { isOwnDiagram } from '../../lib/storage';
import { noteGaps, gapsSummary, noteChecklist, hasFigure, type CheckGroup } from '../../lib/noteGaps';
import { api, type Material } from '../../lib/api';
import { localGreeting } from '../../lib/naija';
import type { UnifyNote } from '../../types/note';
import { describeError } from '../../lib/errors';

// C02: how raw notes split into topics, shown as a visible choice (it used
// to hide in Advanced, so nearly everyone kept the default).
const MODES = [
  { id: 'whole-week-headers', label: 'Use my headers', sub: 'Recommended. Each header in your notes becomes a topic' },
  { id: 'whole-week-ai', label: 'Let the AI decide', sub: 'It finds where each topic starts and ends' },
  { id: 'per-topic', label: 'One topic at a time', sub: 'Paste and convert topic by topic' },
];

const WORK_MSGS = ['Gathering your notes…', 'Structuring topics…', 'Building checks…'];

type Meta = { course: string; week: number; title: string; subtitle: string };

export default function StudioRoute() {
  const navigate = useNavigate();
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [course, setCourse] = useState('');
  const [week, setWeek] = useState('1');
  const [weeks, setWeeks] = useState<{ week: number; title: string }[]>([]);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [tags, setTags] = useState('');
  const [mode, setMode] = useState(MODES[0].id);
  const [raw, setRaw] = useState('');
  const [note, setNote] = useState<UnifyNote | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [validation, setValidation] = useState<{ valid: boolean; errors?: unknown } | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  // Materials the lecturer or class rep shared for the chosen course.
  const [mats, setMats] = useState<Material[]>([]);
  const [ticks, setTicks] = useState<boolean[]>([false, false, false, false]);
  useEffect(() => {
    const c = course.trim();
    if (!c) { setMats([]); return; }
    let cancelled = false;
    api.materials(c).then((r) => { if (!cancelled) setMats(r.materials || []); }).catch(() => { if (!cancelled) setMats([]); });
    return () => { cancelled = true; };
  }, [course]);
  const [convertHint, setConvertHint] = useState('');
  const [canRetryConvert, setCanRetryConvert] = useState(false);
  const [error, setErrorState] = useState('');
  // Toast mirror: every failure surfaces globally AND stays readable inline.
  const setError = (m: string) => { setErrorState(m); if (m) toastError(m); };
  const [success, setSuccess] = useState('');
  const [working, setWorking] = useState(false);
  // Opening a published week for editing uses the same loader, without the AI wording.
  const [loadingWeek, setLoadingWeek] = useState(false);
  const [workMsg, setWorkMsg] = useState(0);
  const [publishing, setPublishing] = useState(false);
  const [publishingTopic, setPublishingTopic] = useState<number | null>(null);
  // Part 1 Topic 1 and Part 2 Topic 1 share a number; this tells them apart.
  const [publishingLecture, setPublishingLecture] = useState(1);
  // Live convert progress (parts done/total + model), so long generations
  // never look stuck on a generic spinner.
  const [convertProg, setConvertProg] = useState<{ done: number; total: number; model: string } | null>(null);
  // Wall-clock start of the current convert, for a live elapsed timer.
  const [workStart, setWorkStart] = useState(0);
  // Bumped once a second while working so the elapsed clock re-renders.
  const [elapsedTick, setElapsedTick] = useState(0);
  // Observed pace of conversion (ms per part) + when the last part
  // completed — together they project the in-flight part's share.
  const partPace = useRef(0);
  const lastPartAt = useRef(0);
  // Review summaries: topics + quiz collapse to one-line summaries
  // (expand for the full preview). Long generations stop being a scroll.
  const [expandedTopic, setExpandedTopic] = useState<string | null>(null);
  const [showQuizPreview, setShowQuizPreview] = useState(false);
  const [catalog, setCatalog] = useState<{ code: string; title: string }[]>([]);
  const [method, setMethod] = useState<'ai' | 'manual' | 'external'>('ai');
  const [editing, setEditing] = useState(false);
  const [formatPack, setFormatPack] = useState('');
  const [formatLoading, setFormatLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pasted, setPasted] = useState('');
  const [searchParams] = useSearchParams();
  // Draft persistence: refreshes, crashes and cold starts never eat a
  // note again. The whole compose state saves debounced; returning
  // restores it with a notice (explicit ?edit= links always win fresh).
  const [draftRestored, setDraftRestored] = useState(false);
  const draftWins = useRef(false);
  const [pendingStart, setPendingStart] = useState<{ course: string; week: string } | null>(null);

  useEffect(() => {
    if (searchParams.get('edit')) return;
    try {
      const rawSaved = localStorage.getItem('unify.studio.draft.v1');
      if (!rawSaved) return;
      const d = JSON.parse(rawSaved) as Record<string, unknown>;
      if (!d || typeof d !== 'object') return;
      // Arriving with ?course=&week= (Pipeline, Home's "Next up") while an
      // unfinished draft is for a different week: keep the draft and ask,
      // instead of pouring that draft's notes into the new course.
      const qc = (searchParams.get('course') || '').toUpperCase();
      const qw = searchParams.get('week') || '';
      const hasWork = (typeof d.raw === 'string' && d.raw.trim()) || (d.note && typeof d.note === 'object');
      if (qc && hasWork && (String(d.course || '').toUpperCase() !== qc || (qw && String(d.week || '') !== qw))) {
        draftWins.current = true;
        setPendingStart({ course: qc, week: /^\d{1,2}$/.test(qw) ? qw : '1' });
      }
      if (typeof d.course === 'string') setCourse(d.course);
      if (typeof d.week === 'string') setWeek(d.week);
      if (typeof d.title === 'string') setTitle(d.title);
      if (typeof d.subtitle === 'string') setSubtitle(d.subtitle);
      if (typeof d.tags === 'string') setTags(d.tags);
      if (typeof d.raw === 'string') setRaw(d.raw.slice(0, 60000));
      if (typeof d.method === 'string' && (['ai', 'manual', 'external'] as string[]).includes(d.method)) {
        setMethod(d.method as 'ai' | 'manual' | 'external');
      }
      if (d.note && typeof d.note === 'object') {
        const synced = normalizeNote(d.note);
        if (synced) {
          setNote(synced);
          if (d.meta && typeof d.meta === 'object') {
            const m = d.meta as Record<string, unknown>;
            setMeta({
              course: typeof m.course === 'string' ? m.course : synced.course,
              week: typeof m.week === 'number' ? m.week : synced.week,
              title: typeof m.title === 'string' ? m.title : synced.title,
              subtitle: typeof m.subtitle === 'string' ? m.subtitle : synced.subtitle,
            });
          }
          if (d.step === 1 || d.step === 2) setStep(d.step);
        }
      }
      setDraftRestored(true);
    } catch {
      // corrupt draft: start clean
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        if (!course && !raw && !note && !title) {
          localStorage.removeItem('unify.studio.draft.v1');
          return;
        }
        localStorage.setItem(
          'unify.studio.draft.v1',
          JSON.stringify({ course, week, title, subtitle, tags, raw: raw.slice(0, 60000), method, note, meta, step })
        );
      } catch {
        // quota or private mode: session-only this time
      }
    }, 1000);
    return () => window.clearTimeout(t);
  }, [course, week, title, subtitle, tags, raw, method, note, meta, step]);

  const discardDraft = () => {
    try {
      localStorage.removeItem('unify.studio.draft.v1');
    } catch {
      // ignore
    }
    setDraftRestored(false);
  };

  useEffect(() => {
    if (!working) return;
    setWorkMsg(0);
    const t = setInterval(() => setWorkMsg((i) => (i + 1) % WORK_MSGS.length), 2500);
    // Re-render every second while a job runs so the elapsed clock ticks.
    const tick = setInterval(() => setElapsedTick((n) => n + 1), 1000);
    return () => {
      clearInterval(t);
      clearInterval(tick);
    };
  }, [working]);

  // Course dropdown: contributors see ONLY assigned courses (server
  // enforces on publish too); everyone else sees the full catalog.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [list, me] = await Promise.all([api.courses(), api.me().catch(() => null)]);
        if (cancelled) return;
        const role = me?.profile?.role;
        const isContrib = role === 'contributor' && !me?.isAdmin;
        const assigned = new Set((me?.courses || []).map((c) => (c || '').toUpperCase().trim()));
        const scoped = isContrib
          ? list.filter((c) => assigned.has((c.code || '').toUpperCase().trim()))
          : list;
        setCatalog(scoped.map((c) => ({ code: c.code, title: c.title })));
      } catch {
        // offline: manual input fallback below stays
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Deep link from author preview: /studio?edit=COURSE&week=N loads the
  // published week straight into review for editing, then re-publish.
  // ?course=X&week=N (from Home's "Next up") starts a NEW week with those filled in.
  useEffect(() => {
    if (searchParams.get('edit') || draftWins.current) return;
    const c = searchParams.get('course');
    const w = searchParams.get('week');
    if (c) setCourse(c.toUpperCase());
    if (w && /^\d{1,2}$/.test(w)) setWeek(w);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const editCourse = searchParams.get('edit');
    const editWeek = Number(searchParams.get('week'));
    if (!editCourse || !Number.isInteger(editWeek) || editWeek < 1) return;
    let cancelled = false;
    (async () => {
      setError('');
      setWorkStart(Date.now());
      setLoadingWeek(true);
      setWorking(true);
      try {
        const data = await api.week(editCourse, editWeek);
        const loaded = normalizeNote(data.note_json);
        if (!loaded) throw new Error('Week has no readable content yet.');
        if (cancelled) return;
        setNote(loaded);
        setMeta({ course: data.course, week: data.week, title: data.title || loaded.title, subtitle: data.subtitle || '' });
        // Fill the compose fields too: without them the review checks saw no
        // course, Review stayed locked after going back, and the draft saved blank.
        setCourse(data.course);
        setWeek(String(data.week));
        setMethod('manual');
        setValidation(null);
        setEditing(false);
        setStep(1);
      } catch (err) {
        if (!cancelled) setError(describeError(err, 'load week'));
      } finally {
        if (!cancelled) { setWorking(false); setLoadingWeek(false); }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const suggestWeek = async () => {
    setError('');
    const code = course.trim().toUpperCase();
    if (!code) {
      setError('Enter a course code first.');
      return;
    }
    try {
      const res = await api.courseWeeks(code);
      setWeeks(res.weeks);
      const max = res.weeks.reduce((m, w) => Math.max(m, w.week), 0);
      setWeek(String(max + 1));
    } catch (err) {
      setError(describeError(err, 'load weeks'));
    }
  };

  const convert = async () => {
    setError('');
    setConvertHint('');
    setCanRetryConvert(false);
    setWarnings([]);
    if (!raw.trim()) {
      setError('Paste your raw lecture notes first.');
      return;
    }
    const weekNum = Number(week);
    const code = course.trim().toUpperCase();
    if (!code || !Number.isInteger(weekNum) || weekNum < 1) {
      setError('Enter a course code and a valid week number.');
      return;
    }
    // Large inputs split server-side into sequential parts — warn upfront
    // so a long conversion never looks stuck.
    const estParts = Math.min(3, Math.max(1, Math.ceil(raw.length / 20000)));
    if (estParts > 1) {
      setConvertHint(`Large input (~${raw.length.toLocaleString()} chars) — converting in ~${estParts} parts. Stay on this page; progress shows below.`);
    }
    // Start time so the loader can show a live elapsed clock.
    setWorkStart(Date.now());
    partPace.current = 0;
    lastPartAt.current = 0;
    setWorking(true);
    try {
      // Async jobs: POST plans instantly, then poll for real part progress.
      const started = await api.convert({
        course: code,
        week: weekNum,
        title: title.trim() || undefined,
        subtitle: subtitle.trim() || undefined,
        tags: tags.split(',').map((t) => t.trim()).filter(Boolean),
        segmentationMode: mode,
        rawNotesText: raw,
      });
      const total = Math.max(1, started.parts || 1);
      const deadline = Date.now() + 10 * 60000;
      setConvertProg({ done: 0, total, model: '' });
      let res: Awaited<ReturnType<typeof api.convertStatus>> | null = null;
      const pollStart = Date.now();
      let seenDone = 0;
      let pollMisses = 0;
      for (;;) {
        if (Date.now() > deadline) throw new Error('Conversion is taking too long — the job may still finish; press Generate again in a minute.');
        await new Promise((r) => setTimeout(r, 3000));
        // A dropped connection mid-poll must not abandon a job that is still
        // running on the server: retry a few times. A real failure comes back
        // with an HTTP status and stops at once.
        let st: Awaited<ReturnType<typeof api.convertStatus>>;
        try {
          st = await api.convertStatus(started.jobId);
          pollMisses = 0;
        } catch (e) {
          if ((e as { status?: number })?.status || ++pollMisses > 4) throw e;
          continue;
        }
        if (st.status === 'working') {
          const d = Math.min(st.partsDone, total);
          if (d > seenDone) {
            // Record observed pace so the bar can project the part in flight.
            partPace.current = (Date.now() - pollStart) / d;
            lastPartAt.current = Date.now();
            seenDone = d;
          }
          setConvertProg({ done: d, total, model: st.currentModel || '' });
          setConvertHint(`Converting part ${Math.min(st.partsDone + 1, total)} of ${total}${st.currentModel ? ` · ${st.currentModel}` : ''}…`);
          continue;
        }
        res = st;
        break;
      }
      if (!res || res.status !== 'done') throw new Error('Conversion ended unexpectedly.');
      setNote(res.note as UnifyNote);
      setMeta({ course: code, week: weekNum, title: title.trim(), subtitle: subtitle.trim() });
      setValidation(res.validation);
      if (res.warnings?.length) setWarnings(res.warnings);
      if (res.split) {
        const made = (res.parts || []).map((p) => `part ${p.index} (${p.topics} topics, ${p.attempts} attempt${p.attempts === 1 ? '' : 's'})`).join(' + ');
        setConvertHint(made ? `Converted in parts and merged: ${made}. Review before publishing.` : 'Converted in parts and merged. Review before publishing.');
      } else {
        setConvertHint('');
      }
      setEditing(false);
      setStep(1);
    } catch (err) {
      const hint = (err as { hint?: string })?.hint;
      const code = (err as { code?: string })?.code;
      setError(describeError(err, 'conversion that'));
      if (hint) setConvertHint(hint);
      // Retryable by design: rate limits, overloads, model failures.
      // Auth/key and oversize errors need a fix first, not a retry.
      setCanRetryConvert(!code || !['BAD_KEY', 'INPUT_TOO_LARGE'].includes(code));
    } finally {
      setWorking(false);
    }
  };

  const revalidate = async () => {
    if (!note) return;
    setError('');
    try {
      const res = await api.validateNote(note);
      setValidation(res);
      if (!res.valid) setError('Validation found problems — fix them in Edit content (list below).');
    } catch (err) {
      setError(describeError(err, 'validation that'));
    }
  };

  // Manual compose: start a blank note, or keep editing the current draft.
  const startManual = () => {
    setError('');
    if (note) return;
    const weekNum = Number(week);
    const code = course.trim().toUpperCase();
    if (!code || !Number.isInteger(weekNum) || weekNum < 1) {
      setError('Pick a course and a valid week number first.');
      return;
    }
    setNote({
      ...blankNote(code, weekNum),
      title: title.trim(),
      subtitle: subtitle.trim(),
      tags: tags.split(',').map((t) => t.trim()).filter(Boolean),
    });
  };

  // Manual/external path into review: sync the selected course+week,
  // validate once for guidance, then preview.
  const goReview = async () => {
    if (!note) return;
    const weekNum = Number(week);
    const code = course.trim().toUpperCase();
    if (!code || !Number.isInteger(weekNum) || weekNum < 1) {
      setError('Pick a course and a valid week number first.');
      return;
    }
    const synced = { ...note, course: code, week: weekNum };
    setNote(synced);
    setMeta({ course: code, week: weekNum, title: synced.title, subtitle: synced.subtitle });
    setError('');
    setSuccess('');
    try {
      const res = await api.validateNote(synced);
      setValidation(res);
      if (!res.valid) setError('Heads up — the checker found problems (listed below). You can still publish.');
    } catch {
      // validation offline; publish still allowed
    }
    setEditing(false);
    setStep(1);
  };

  // External-AI import: paste back whatever your own AI produced with our
  // format pack, normalize defensively, then review like any other note.
  const importPasted = async () => {
    setError('');
    setSuccess('');
    if (!pasted.trim()) {
      setError('Paste the AI output first.');
      return;
    }
    const extracted = extractJsonPayload(pasted);
    if (!extracted.ok) {
      setError(extracted.error);
      return;
    }
    const raw = extracted.value as { topics?: unknown };
    if (!Array.isArray(raw?.topics)) {
      setError('JSON parsed, but it has no "topics" array — ask the AI to follow the format strictly.');
      return;
    }
    if (raw.topics.length === 0) {
      setError('JSON parsed, but "topics" is empty — ask the AI for at least 1 topic.');
      return;
    }
    const clean = normalizeNote(extracted.value);
    if (!clean) {
      setError('JSON parsed, but the topics are unusable — check they have titles and content.');
      return;
    }
    const weekNum = Number(week);
    const code = course.trim().toUpperCase();
    if (!code || !Number.isInteger(weekNum) || weekNum < 1) {
      setError('Pick a course and a valid week number first.');
      return;
    }
    const synced = { ...clean, course: code, week: weekNum };
    setNote(synced);
    setMeta({ course: code, week: weekNum, title: synced.title, subtitle: synced.subtitle });
    try {
      const res = await api.validateNote(synced);
      setValidation(res);
      const tCount = synced.topics.length;
      const qCount = synced.eoq.questions.length;
      if (!res.valid) setSuccess(`Imported (${tCount} topics, ${qCount} quiz Qs) — the checker found problems (listed below). Fix in Edit content or publish anyway.`);
      else setSuccess(`Imported and valid (${tCount} topics, ${qCount} quiz Qs). Review below.`);
    } catch {
      setSuccess('Imported. Review below.');
    }
    setEditing(false);
    setStep(1);
  };

  const copyFormat = async () => {
    setError('');
    try {
      let pack = formatPack;
      if (!pack) {
        setFormatLoading(true);
        const res = await api.formatPack();
        pack = res.prompt;
        setFormatPack(pack);
      }
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(pack);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setError('Copy failed — open "View format text" below and copy manually.');
    } finally {
      setFormatLoading(false);
    }
  };

  const publish = async (mode?: 'add' | 'replace') => {
    if (!note || !meta) return;
    setError('');
    setSuccess('');
    setPublishing(true);
    try {
      const res = await api.publish({
        course: meta.course,
        week: meta.week,
        title: meta.title || note.title,
        subtitle: meta.subtitle || note.subtitle,
        noteJson: note,
        ...(mode ? { mode } : {}),
      });
      const tags = (res.versions || []).map((v) => `L${v.lecture || 1}·Topic ${v.topic} → v${v.version}`).join(' · ');
      setSuccess(
        mode === 'replace'
          ? `${res.course} · Week ${res.week} replaced (${tags}). Old versions are gone.`
          : tags ? `${res.course} · Week ${res.week} is live (${tags}). Old versions are kept.` : `${res.course} · Week ${res.week} is now live for students.`
      );
      setStep(2);
      // "Next up" needs the real list of live weeks, not only what
      // "Suggest next free week" happened to load earlier.
      api.courseWeeks(meta.course).then((r) => setWeeks(r.weeks)).catch(() => { /* falls back to what we know */ });
      // Published: the saved draft has served its purpose.
      try {
        localStorage.removeItem('unify.studio.draft.v1');
      } catch {
        // ignore
      }
      setDraftRestored(false);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      const existing = (err as { existing?: { topics?: number[]; versions?: number; titles?: string[] } })?.existing;
      if (code === 'WEEK_OCCUPIED' && !mode) {
        const t = (existing?.topics || []).join(', ');
        setOccupy({
          kind: 'week',
          summary: `Week ${meta.week} already has ${existing?.versions || 'some'} published version(s)${t ? ` (topics ${t})` : ''}${existing?.titles?.length ? `: ${existing.titles.join(' · ')}` : ''}.`,
        });
        return;
      }
      setError(describeError(err, 'publish that'));
    } finally {
      setPublishing(false);
    }
  };

  const reset = () => {
    setTicks([false, false, false, false]);
    setStep(0);
    setMethod('ai');
    setNote(null);
    setMeta(null);
    setValidation(null);
    setError('');
    setSuccess('');
    setRaw('');
    setPasted('');
    setEditing(false);
    setWarnings([]);
    setConvertHint('');
    setCanRetryConvert(false);
    setOccupy(null);
    discardDraft();
  };

  // Occupied-week/topic choice sheet (BUG-007): Replace / Add as new
  // version / Cancel. Nothing stacks or overwrites silently.
  const [occupy, setOccupy] = useState<null | { kind: 'week' | 'topic'; topic?: number; lecture?: number; summary: string }>(null);

  // Publish a single topic as a new version (v1, v2, v3...) without
  // touching the other topics in the week. Lecture-scoped: Lecture 1
  // Topic 1 and Lecture 2 Topic 1 version independently.
  const publishTopic = async (topicNumber: number, lecture = 1, mode?: 'add' | 'replace') => {
    if (!note || !meta || publishingTopic !== null) return;
    const single = note.topics.find((t) => t.number === topicNumber && (t.lecture || 1) === lecture);
    if (!single) return;
    setError('');
    setSuccess('');
    setPublishingTopic(topicNumber);
    setPublishingLecture(lecture);
    try {
      const res = await api.topicPublish({
        course: meta.course,
        week: meta.week,
        topic: topicNumber,
        lectureNo: lecture,
        title: single.title,
        noteJson: single,
        ...(mode ? { mode } : {}),
      });
      setSuccess(
        mode === 'replace'
          ? `${meta.course} · Week ${meta.week} · Part ${lecture} Topic ${topicNumber} replaced as fresh v${res.version}. Old versions are gone.`
          : `${meta.course} · Week ${meta.week} · Part ${lecture} Topic ${topicNumber} saved as v${res.version}. Old versions are kept.`
      );
    } catch (err) {
      const code = (err as { code?: string })?.code;
      const existing = (err as { existing?: { versions?: number[]; title?: string } })?.existing;
      if (code === 'TOPIC_OCCUPIED' && !mode) {
        setOccupy({
          kind: 'topic',
          topic: topicNumber,
          lecture,
          summary: `Part ${lecture} Topic ${topicNumber} already published (${(existing?.versions || []).map((v) => `v${v}`).join(', ') || 'existing versions'})${existing?.title ? ` — ${existing.title}` : ''}.`,
        });
        return;
      }
      setError(describeError(err, 'topic publish'));
    } finally {
      setPublishingTopic(null);
    }
  };

  if (working) {
    // Start-to-finish %: completed parts + a smooth share of the in-flight
    // one (time since the last part landed vs the observed per-part pace),
    // so the bar always advances instead of stepping only when a part lands.
    const elapsed = workStart ? Math.max(0, Math.floor((Date.now() - workStart) / 1000)) : 0;
    let pct = 0;
    if (convertProg && convertProg.total > 0) {
      const { done, total } = convertProg;
      const pace = partPace.current;
      const sinceLast = lastPartAt.current ? Date.now() - lastPartAt.current : 0;
      const inFlight = pace > 0 && done > 0 ? Math.min(0.98, sinceLast / pace) : 0;
      pct = Math.round(((done + inFlight) / total) * 100);
    }
    const mm = String(Math.floor(elapsed / 60));
    const ss = String(elapsed % 60).padStart(2, '0');
    const elapsedLabel = `${mm}:${ss}`;
    if (loadingWeek) {
      return (
        <div style={{ maxWidth: 480, margin: '0 auto', padding: '60px 20px 80px', textAlign: 'center' }}>
          <BoxBoy pose="teaching" width={110} />
          <h1 style={{ fontFamily: 'var(--fd)', fontWeight: 800, fontSize: 22, marginTop: 12 }}>Opening the published week…</h1>
        </div>
      );
    }
    return (
      <div style={{ maxWidth: 480, margin: '0 auto', padding: '60px 20px 80px', textAlign: 'center' }}>
        <BoxBoy pose="teaching" width={110} />
        <h1 style={{ fontFamily: 'var(--fd)', fontWeight: 800, fontSize: 22, marginTop: 12 }}>
          {convertProg && convertProg.total > 1 ? `Converting part ${Math.min(convertProg.done + 1, convertProg.total)} of ${convertProg.total}` : WORK_MSGS[workMsg]}
        </h1>
        <ProgressBar value={(convertProg ? Math.max(pct, 6) : 12) / 100} label="Converting" style={{ marginTop: 16 }} />
        <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 8 }}>
          {convertProg && convertProg.total > 1
            ? `${pct}% · ${elapsedLabel} elapsed${convertProg.model ? ` · ${convertProg.model}` : ''}`
            : `Talking to the model… · ${elapsedLabel} elapsed`}
        </div>
        <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 4 }}>Stay on this page — your draft appears here when it's ready.</div>
      </div>
    );
  }

  const input = {
    width: '100%',
    padding: 12,
    marginTop: 6,
    border: '1px solid var(--border)',
    borderRadius: 12,
    display: 'block',
    fontSize: 14,
  } as const;
  const label = { fontSize: 12, fontWeight: 700 } as const;

  // Review stays greyed out until every required field of the note is filled in.
  const gaps = noteGaps(note, course, week);
  const reviewReady = gaps.length === 0;

  return (
    <div style={{ maxWidth: 'var(--shell, 480px)', margin: '0 auto', padding: '20px 16px 100px' }}>
      <BackButton to="/home" />
      <div className="eyebrow" style={{ marginTop: 4 }}>{localGreeting().text}</div>
      <h1 className="display" style={{ fontSize: 30, lineHeight: 1.05, margin: '4px 0 0' }}>WRITE A WEEK.</h1>
      <p style={{ margin: '6px 0 0', fontSize: 13, color: 'var(--text2)' }}>Pick the course and week, add your material, review, publish.</p>
      <div role="tablist" aria-label="Steps" style={{ display: 'flex', gap: 4, padding: 4, borderRadius: 9999, background: 'var(--surface2)', border: '1px solid var(--border)', margin: '14px 0 20px' }}>
        {['Compose', 'Review', 'Live'].map((label, i) => {
          // The fill-everything-in gate is for notes written by hand. A generated or
          // imported note already passed review once, so going back never locks it out.
          const canGo = i === 0 ? step === 1 : i === 1 ? step === 0 && !!note && !!meta && (method !== 'manual' || reviewReady) : false;
          return (
            <button
              key={label}
              role="tab"
              aria-selected={i === step}
              disabled={i !== step && !canGo}
              title={i === 1 && step === 0 && note && !reviewReady ? `Review unlocks when every field is filled in. Missing: ${gapsSummary(gaps, 4)}` : undefined}
              onClick={() => { if (canGo) { if (i === 0) setTicks([false, false, false, false]); setStep(i as 0 | 1); } }}
              style={{ flex: 1, minHeight: 40, borderRadius: 9999, border: 'none', fontWeight: 800, fontSize: 13, background: i === step ? '#0a0a0a' : 'transparent', color: i === step ? '#fff' : 'var(--text2)', opacity: i !== step && !canGo ? 0.55 : 1 }}
            >
              {label}
            </button>
          );
        })}
      </div>

      {success && <Flash tone="success" message={success} onDismiss={() => setSuccess('')} />}
      {draftRestored && (
        <div style={{ padding: 12, background: 'var(--u-good-tint)', border: '1px solid var(--u-good)', borderRadius: 12, fontSize: 13, color: 'var(--u-good)', display: 'flex', gap: 8, alignItems: 'center' }}>
          <span style={{ flex: 1 }}>Draft restored — right where you left it.</span>
          <button onClick={() => { discardDraft(); reset(); }} style={{ padding: '6px 14px', borderRadius: 9999, background: 'var(--surface)', border: '1px solid var(--border)', fontWeight: 700, fontSize: 12, color: 'var(--text2)' }}>
            Discard
          </button>
        </div>
      )}
      {pendingStart && (
        <div style={{ padding: 12, background: 'var(--u-warn-tint)', border: '1px solid #fde68a', borderRadius: 12, fontSize: 13, color: 'var(--u-warn-ink)', display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
          <span>You have an unfinished draft{course ? ` for ${course} Week ${week}` : ''}. It's below, untouched.</span>
          <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button onClick={() => setPendingStart(null)} style={{ padding: '6px 14px', borderRadius: 9999, background: 'var(--surface)', border: '1px solid var(--border)', fontWeight: 700, fontSize: 12, color: 'var(--text)' }}>
              Keep the draft
            </button>
            <button onClick={() => { const p = pendingStart; reset(); setPendingStart(null); setCourse(p.course); setWeek(p.week); }} style={{ padding: '6px 14px', borderRadius: 9999, background: 'var(--u-amber)', color: 'var(--u-black)', border: 'none', fontWeight: 800, fontSize: 12 }}>
              Discard it and start {pendingStart.course} Week {pendingStart.week}
            </button>
          </span>
        </div>
      )}
      {convertHint && (
        <div style={{ padding: 12, background: 'var(--u-warn-tint)', border: '1px solid #fde68a', borderRadius: 12, fontSize: 13, color: 'var(--u-warn-ink)' }}>
          {convertHint}
          {canRetryConvert && !working && (
            <div style={{ marginTop: 8 }}>
              <button onClick={convert} style={{ padding: '8px 18px', borderRadius: 9999, background: 'var(--u-amber)', color: 'var(--u-black)', border: 'none', borderBottom: '3px solid #c69a1a', fontWeight: 800, fontSize: 13 }}>
                Retry conversion
              </button>
            </div>
          )}
        </div>
      )}
      {warnings.length > 0 && (
        <div style={{ padding: 12, background: 'var(--u-warn-tint)', border: '1px solid #fde68a', borderRadius: 12, fontSize: 13, color: 'var(--u-warn-ink)' }}>
          <div style={{ fontWeight: 800, marginBottom: 4 }}>Review before publishing:</div>
          <ul style={{ paddingLeft: 18, margin: 0 }}>
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {step === 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* The Pipeline is its own page, so the Studio never waits on every course's weeks and materials. */}
          <Link to={ROUTES.studioPipeline} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: 14, borderRadius: 12, background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)', textDecoration: 'none' }}>
            <span>
              <span style={{ display: 'block', fontWeight: 800, fontSize: 14 }}>Pipeline</span>
              <span style={{ display: 'block', fontSize: 12, color: 'var(--text2)', marginTop: 2 }}>Every course you teach, week by week: what's published and what's ready to write</span>
            </span>
            <span aria-hidden="true" style={{ color: 'var(--text3)' }}>›</span>
          </Link>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <label style={{ ...label, flex: 1, minWidth: 140 }}>
              Course
              {catalog.length > 0 ? (
                <Drop
                  value={course}
                  onChange={setCourse}
                  label="Course"
                  style={input}
                  options={[
                    ...(course && !catalog.some((c) => c.code === course) ? [{ value: course, label: course }] : []),
                    ...catalog.map((c) => ({ value: c.code, label: `${c.code} — ${c.title}` })),
                  ]}
                />
              ) : (
                <input value={course} onChange={(e) => setCourse(e.target.value)} placeholder="Course code" style={input} />
              )}
            </label>
            <label style={{ ...label, width: 100 }}>
              Week
              <input value={week} onChange={(e) => setWeek(e.target.value)} inputMode="numeric" placeholder="1" style={input} />
            </label>
          </div>
          <button onClick={suggestWeek} style={{ padding: 10, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, fontWeight: 700, fontSize: 13, color: 'var(--u-good)' }}>
            Suggest next free week
          </button>
          {weeks.length > 0 && (
            <div style={{ fontSize: 12, color: 'var(--text2)' }}>
              Already live: {weeks.map((w) => `W${w.week}`).join(', ')}
            </div>
          )}
          {mats.length > 0 && (
            <div className="card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="eyebrow">From your lecturer and class rep</div>
              {[...mats].sort((a, b) => Number(b.week === Number(week)) - Number(a.week === Number(week))).slice(0, 6).map((m) => (
                <a key={m.id} href={m.url} target="_blank" rel="noopener noreferrer" style={{ display: 'flex', gap: 10, alignItems: 'center', textDecoration: 'none', color: 'var(--text)', minHeight: 44 }}>
                  <FileText size={18} color="var(--u-good)" />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: 'block', fontWeight: 700, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.title}</span>
                    <span style={{ fontSize: 12, color: 'var(--text2)' }}>Week {m.week} · {m.type === 'past-paper' ? 'past paper' : m.type}</span>
                  </span>
                  <ExternalLink size={14} color="var(--text3)" />
                </a>
              ))}
            </div>
          )}
          <div style={{ display: 'flex', gap: 6 }}>
            {(['ai', 'manual', 'external'] as const).map((m) => (
              <button
                key={m}
                onClick={() => { setMethod(m); setError(''); }}
                style={{
                  flex: 1,
                  minHeight: 44,
                  padding: '10px 8px',
                  borderRadius: 14,
                  border: `1px solid ${method === m ? '#0a0a0a' : 'var(--border)'}`,
                  background: method === m ? '#0a0a0a' : 'var(--surface)',
                  color: method === m ? '#fff' : 'var(--text)',
                  fontWeight: 800,
                  fontSize: 12,
                  display: 'flex',
                  gap: 6,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {m === 'ai' ? <Sparkles size={14} /> : m === 'manual' ? <PenLine size={14} /> : <Bot size={14} />}
                {m === 'ai' ? 'AI Generate' : m === 'manual' ? 'Manual' : 'External AI'}
              </button>
            ))}
          </div>

          {method === 'ai' && (
            <>
              <label style={label}>
                Raw lecture notes
                <textarea value={raw} onChange={(e) => setRaw(e.target.value.slice(0, 60000))} rows={10} placeholder="Paste messy lecture notes here…" style={{ ...input, resize: 'vertical' }} />
                <span style={{ display: 'block', fontSize: 11, color: raw.length >= 60000 ? 'var(--u-red)' : 'var(--text3)', marginTop: 4, fontWeight: 700 }}>
                  {raw.length.toLocaleString()} / 60,000 chars{raw.length >= 60000 ? ' — limit reached: split into classes or generate per topic' : ` · ~${Math.min(3, Math.max(1, Math.ceil((raw.length || 1) / 20000)))} part${Math.min(3, Math.max(1, Math.ceil((raw.length || 1) / 20000))) === 1 ? '' : 's'}`}
                </span>
              </label>
              <details style={{ border: '1px solid var(--border)', borderRadius: 12, padding: '10px 14px' }}>
                <summary style={{ fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>Advanced (title, tags)</summary>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 12 }}>
                  <label style={label}>
                    Week title
                    <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Energy Sources" style={input} />
                  </label>
                  <label style={label}>
                    Subtitle
                    <input value={subtitle} onChange={(e) => setSubtitle(e.target.value)} placeholder="One-line summary" style={input} />
                  </label>
                  <label style={label}>
                    Tags (comma-separated)
                    <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="Turbine, Density, Torque" style={input} />
                  </label>
                </div>
              </details>
              <div role="radiogroup" aria-label="How should it split into topics?" style={{ border: '1px solid var(--border)', borderRadius: 12, overflow: 'hidden' }}>
                <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1, color: 'var(--text3)', padding: '10px 14px 4px', textTransform: 'uppercase' }}>How should it split into topics?</div>
                {MODES.map((m) => {
                  const on = mode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => setMode(m.id)}
                      style={{ width: '100%', display: 'flex', gap: 12, alignItems: 'center', padding: '10px 14px', background: on ? 'var(--u-good-tint)' : 'var(--surface)', border: 'none', borderTop: '1px solid var(--border)', textAlign: 'left', color: 'var(--text)', cursor: 'pointer' }}
                    >
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: 'block', fontWeight: 800, fontSize: 14 }}>{m.label}</span>
                        <span style={{ display: 'block', fontSize: 12, color: 'var(--text2)' }}>{m.sub}</span>
                      </span>
                      <span aria-hidden style={{ width: 20, height: 20, borderRadius: 10, flexShrink: 0, boxSizing: 'border-box', border: on ? '6px solid var(--u-black)' : '1.5px solid var(--border)', background: '#fff' }} />
                    </button>
                  );
                })}
              </div>
              <button onClick={convert} style={{ padding: 14, background: 'var(--u-amber)', color: 'var(--u-black)', border: 'none', borderBottom: '4px solid #c69a1a', borderRadius: 16, fontWeight: 800, fontSize: 16, display: 'flex', justifyContent: 'center', gap: 8, alignItems: 'center' }}>
                Generate note <ArrowRight size={18} />
              </button>
            </>
          )}

          {method === 'manual' && (
            <>
              <div style={{ fontSize: 13, color: 'var(--text2)', background: 'var(--u-good-tint)', border: '1px solid var(--u-good)', borderRadius: 12, padding: 12 }}>
                Compose the week yourself with guided forms — same format the AI produces, no JSON, no tokens spent.
              </div>
              {!note ? (
                <button onClick={startManual} style={{ padding: 14, background: 'var(--u-amber)', color: 'var(--u-black)', border: 'none', borderBottom: '4px solid #c69a1a', borderRadius: 16, fontWeight: 800, fontSize: 16, display: 'flex', justifyContent: 'center', gap: 8, alignItems: 'center' }}>
                  Start composing <ArrowRight size={18} />
                </button>
              ) : (
                <>
                  <NoteBuilder note={note} onChange={setNote} />
                  <button onClick={goReview} disabled={!reviewReady} aria-disabled={!reviewReady} style={{ opacity: reviewReady ? 1 : 0.45, filter: reviewReady ? undefined : 'grayscale(1)', cursor: reviewReady ? 'pointer' : 'not-allowed', padding: 14, background: 'var(--u-amber)', color: 'var(--u-black)', border: 'none', borderBottom: '4px solid #c69a1a', borderRadius: 16, fontWeight: 800, fontSize: 16, display: 'flex', justifyContent: 'center', gap: 8, alignItems: 'center' }}>
                    Continue to review <ArrowRight size={18} />
                  </button>
                  {/* Live checklist: every section in a fixed order, ticked when complete,
                  so finishing a topic never moves it or anything else on the list. */}
                  <ReviewChecklist groups={noteChecklist(note, course, week)} />
                </>
              )}
            </>
          )}

          {method === 'external' && (
            <>
              <div style={{ fontSize: 13, color: 'var(--text2)', background: 'var(--u-good-tint)', border: '1px solid var(--u-good)', borderRadius: 12, padding: 12 }}>
                Use your own AI (ChatGPT, Claude, Gemini app) and spend zero server tokens:
                copy our format, paste it plus your raw notes into your AI, paste the JSON it returns below.
              </div>
              <button onClick={copyFormat} disabled={formatLoading} style={{ padding: 12, background: 'var(--surface)', border: '1px solid var(--border)', borderBottom: '4px solid var(--border)', borderRadius: 12, fontWeight: 800, fontSize: 14, color: 'var(--u-good)', opacity: formatLoading ? 0.6 : 1 }}>
                {formatLoading ? 'Loading format…' : copied ? 'Copied — paste it into your AI' : 'Copy AI format'}
              </button>
              {formatPack && (
                <details style={{ border: '1px solid var(--border)', borderRadius: 12, padding: '10px 14px' }}>
                  <summary style={{ fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>View format text (manual copy)</summary>
                  <pre style={{ whiteSpace: 'pre-wrap', fontSize: 11, background: 'var(--surface2)', padding: 10, borderRadius: 8, marginTop: 8, maxHeight: 240, overflow: 'auto' }}>{formatPack}</pre>
                </details>
              )}
              <label style={label}>
                AI output (JSON)
                <textarea value={pasted} onChange={(e) => setPasted(e.target.value.slice(0, 300000))} rows={8} spellCheck={false} placeholder="Paste the JSON your AI returned…" style={{ ...input, resize: 'vertical', fontFamily: 'monospace', fontSize: 12 }} />
                <span style={{ display: 'block', fontSize: 11, color: pasted.length >= 300000 ? 'var(--u-red)' : 'var(--text3)', marginTop: 4, fontWeight: 700 }}>
                  {pasted.length.toLocaleString()} / 300,000 chars{pasted.length >= 300000 ? ' — limit reached: paste one week at a time' : ''}
                </span>
              </label>
              <button onClick={importPasted} style={{ padding: 14, background: 'var(--u-amber)', color: 'var(--u-black)', border: 'none', borderBottom: '4px solid #c69a1a', borderRadius: 16, fontWeight: 800, fontSize: 16, display: 'flex', justifyContent: 'center', gap: 8, alignItems: 'center' }}>
                Import into review <ArrowRight size={18} />
              </button>
            </>
          )}
        </div>
      )}

      {step === 1 && note && meta && (
        <div>
          <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 16, marginBottom: 16 }}>
            <div style={{ fontSize: 10, letterSpacing: 2, color: 'var(--u-good)', fontWeight: 700, textTransform: 'uppercase' }}>
              Review · {meta.course} · Week {meta.week}
            </div>
            <h2 style={{ fontFamily: 'var(--fd)', fontWeight: 800, fontSize: 20, margin: '8px 0 4px' }}><MathPlain text={note.title} inline /></h2>
            <p style={{ fontSize: 13, color: 'var(--text2)' }}><MathPlain text={note.subtitle} inline /></p>
            {validation && (
              <div style={{ marginTop: 10, fontSize: 12, fontWeight: 700, display: 'flex', gap: 6, alignItems: 'center', color: validation.valid ? 'var(--u-good)' : 'var(--u-red)' }}>
                {validation.valid ? <Check size={14} /> : <X size={14} />}
                {validation.valid ? 'Schema valid' : 'Schema has problems'}
              </div>
            )}
            {validation && !validation.valid && Array.isArray(validation.errors) && validation.errors.length > 0 && (
              <ul style={{ marginTop: 8, paddingLeft: 18, fontSize: 12, color: 'var(--u-red)', fontWeight: 500 }}>
                {(validation.errors as unknown[]).slice(0, 8).map((e, i) => (
                  <li key={i}>{String(e)}</li>
                ))}
                {(validation.errors as unknown[]).length > 8 && (
                  <li>…and {(validation.errors as unknown[]).length - 8} more</li>
                )}
              </ul>
            )}
            {(() => {
              // Beware checklist: live counts of everything authors must
              // verify before publishing. Anything red blocks nothing, but
              // nothing here should surprise you after pressing Publish.
              const lectures = [...new Set(note.topics.map((t) => t.lecture || 1))].sort();
              const diagrams = note.topics.flatMap((t) =>
                t.subtopics.flatMap((s) => s.content.filter((b) => b.type === 'diagram'))
              );
              const diagramsBare = diagrams.filter((b) => b.type === 'diagram' && !hasFigure(b)).length;
              // A picture that is only a link to another site breaks once that link
              // expires (AI image tools do this), so it shows up here in red.
              const diagramsLinked = diagrams.filter((b) => b.type === 'diagram' && (b.mode || 'image') === 'image' && !!b.imageRef && !isOwnDiagram(b.imageRef)).length;
              const formulas = note.topics.flatMap((t) =>
                t.subtopics.flatMap((s) => s.content.filter((b) => b.type === 'formula'))
              ).length;
              const mcq = note.eoq.questions.filter((q) => q.type === 'mcq').length;
              const fitb = note.eoq.questions.length - mcq;
              // 10 questions, at least 6 multiple choice; the rest fill-in, number or maths.
              const quizOk = note.eoq.questions.length === 10 && mcq >= 6;
              const rows: { ok: boolean; text: string }[] = [
                { ok: note.topics.length > 0, text: `${note.topics.length} topic${note.topics.length === 1 ? '' : 's'} in Part${lectures.length === 1 ? '' : 's'} ${lectures.join(', ')}` },
                { ok: quizOk, text: quizOk ? `Quiz complete: 10 questions (${mcq} multiple choice + ${fitb} written)` : `Quiz short: ${note.eoq.questions.length}/10 (${mcq} multiple choice + ${fitb} written; needs 10 with at least 6 multiple choice)` },
                { ok: diagramsBare === 0, text: diagrams.length ? (diagramsBare ? `${diagramsBare} diagram${diagramsBare === 1 ? '' : 's'} still need${diagramsBare === 1 ? 's' : ''} an image, shapes or code` : `All ${diagrams.length} diagrams are drawn`) : 'No diagrams called for' },
                ...(diagramsLinked ? [{ ok: false, text: `${diagramsLinked} diagram picture${diagramsLinked === 1 ? ' is a link' : 's are links'} to another site and may stop showing. Open ${diagramsLinked === 1 ? 'it' : 'each'} and press "Save a copy in Unify Learn".` }] : []),
                { ok: true, text: `${formulas} formula${formulas === 1 ? '' : 's'} — open each Reader preview to confirm the render` },
              ];
              return (
                <div style={{ marginTop: 10, background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 10, padding: '10px 12px' }}>
                  <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1, marginBottom: 6 }}>BEFORE YOU PUBLISH — CHECK</div>
                  {rows.map((r, i) => (
                    <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12, color: r.ok ? 'var(--text)' : 'var(--u-red)', fontWeight: r.ok ? 500 : 700, marginTop: i ? 4 : 0 }}>
                      <span style={{ flexShrink: 0 }}>{r.ok ? <Check size={14} color="var(--u-good)" /> : <X size={14} />}</span>
                      <span>{r.text}</span>
                    </div>
                  ))}
                </div>
              );
            })()}
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <button onClick={() => { setEditing((v) => !v); }} style={{ flex: 1, padding: 10, background: editing ? 'var(--u-amber)' : 'var(--surface)', color: editing ? 'var(--u-black)' : 'var(--u-good)', border: '1px solid var(--border)', borderBottom: '4px solid var(--border)', borderRadius: 12, fontWeight: 800, fontSize: 13 }}>
                {editing ? 'Done editing' : 'Edit content'}
              </button>
              {!editing && (
                <button onClick={revalidate} style={{ flex: 1, padding: 10, background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', borderBottom: '4px solid var(--border)', borderRadius: 12, fontWeight: 800, fontSize: 13 }}>
                  Check again
                </button>
              )}
            </div>
          </div>
          {editing ? (
            <NoteBuilder note={note} onChange={(n) => { setNote(n); setValidation(null); }} />
          ) : (
            <>
              <div style={{ maxWidth: 640, margin: '0 auto' }}>
                {note.topics.map((t) => {
                  const key = `${t.lecture || 1}-${t.number}`;
                  const open = expandedTopic === key;
                  const checks = t.subtopics.reduce((n, s) => n + (s.miniCheck?.questions?.length || 0), 0);
                  const recalls = t.activeRecall?.length || 0;
                  const pulse = t.pulseCheck?.questions?.length || 0;
                  return (
                  <div key={key} style={{ marginBottom: 12, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, overflow: 'hidden' }}>
                    <button
                      onClick={() => setExpandedTopic(open ? null : key)}
                      aria-expanded={open}
                      style={{ width: '100%', display: 'flex', gap: 8, alignItems: 'center', padding: '12px 14px', background: 'none', border: 'none', textAlign: 'left', color: 'var(--text)' }}
                    >
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ fontWeight: 800, fontSize: 14, display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          L{t.lecture || 1}·T{t.number} — <MathPlain text={t.title || '(untitled)'} inline />
                        </span>
                        <span style={{ fontSize: 11, color: 'var(--text2)' }}>
                          {t.subtopics.length} parts · {checks} checks{recalls ? ` · ${recalls} recalls` : ''}{pulse ? ` · pulse ${pulse}` : ''}
                        </span>
                      </span>
                      <span style={{ fontSize: 11, fontWeight: 800, color: 'var(--u-good)', whiteSpace: 'nowrap', display: 'flex', gap: 2, alignItems: 'center' }}>{open ? 'Hide' : 'Preview'} <ChevronDown size={12} style={{ transform: open ? 'rotate(180deg)' : 'none' }} /></span>
                    </button>
                    {open && (
                      <div style={{ borderTop: '1px solid var(--border)', padding: 12 }}>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
                          <span style={{ fontSize: 11, fontWeight: 800, color: 'var(--text2)' }}>
                            Part {(t.lecture || 1)} · Topic {t.number}
                          </span>
                          <Drop
                            value={String(t.lecture || 1)}
                            onChange={(v) => {
                              const lec = Number(v) || 1;
                              setNote({
                                ...note,
                                topics: note.topics.map((x) =>
                                  x === t ? { ...x, lecture: lec } : x
                                ),
                              });
                              setValidation(null);
                            }}
                            label={`Part for Topic ${t.number}`}
                            style={{ width: 108, flexShrink: 0 }}
                            options={[1, 2, 3].map((l) => ({ value: String(l), label: `Part ${l}` }))}
                          />
                        </div>
                        <TopicSlice topic={t} />
                        <button
                          onClick={() => publishTopic(t.number, t.lecture || 1)}
                          disabled={publishingTopic !== null}
                          style={{ marginTop: 6, padding: '8px 14px', borderRadius: 9999, background: 'var(--surface)', border: '1px solid var(--border)', fontWeight: 700, fontSize: 12, color: 'var(--u-good)' }}
                        >
                          {publishingTopic === t.number && publishingLecture === (t.lecture || 1) ? 'Publishing…' : `Publish only Part ${t.lecture || 1} Topic ${t.number}`}
                        </button>
                      </div>
                    )}
                  </div>
                  );
                })}
              </div>
              {note.eoq.questions.length > 0 && (() => {
                const mcq = note.eoq.questions.filter((q) => q.type === 'mcq').length;
                const fitb = note.eoq.questions.length - mcq;
                return (
                  <div style={{ maxWidth: 640, margin: '16px auto 0', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, overflow: 'hidden' }}>
                    <button
                      onClick={() => setShowQuizPreview((v) => !v)}
                      aria-expanded={showQuizPreview}
                      style={{ width: '100%', display: 'flex', gap: 8, alignItems: 'center', padding: '12px 14px', background: 'none', border: 'none', textAlign: 'left', color: 'var(--text)' }}
                    >
                      <span style={{ flex: 1 }}>
                        <span style={{ fontWeight: 800, fontSize: 14, display: 'block' }}>End-of-week quiz — {note.eoq.questions.length} questions</span>
                        <span style={{ fontSize: 11, color: 'var(--text2)' }}>{mcq} MCQ · {fitb} fill-in · {note.eoq.passMark ? 'pass mark ' + note.eoq.passMark : '60% to pass'}{note.eoq.timerMinutes ? ' · ' + note.eoq.timerMinutes + ' min' : ''}</span>
                      </span>
                      <span style={{ fontSize: 11, fontWeight: 800, color: 'var(--u-good)', whiteSpace: 'nowrap', display: 'flex', gap: 2, alignItems: 'center' }}>{showQuizPreview ? 'Hide' : 'Preview'} <ChevronDown size={12} style={{ transform: showQuizPreview ? 'rotate(180deg)' : 'none' }} /></span>
                    </button>
                    {showQuizPreview && (
                      <div style={{ borderTop: '1px solid var(--border)', padding: 12 }}>
                        <EoqQuiz eoq={note.eoq} course={note.course} week={note.week} preview />
                      </div>
                    )}
                  </div>
                );
              })()}
            </>
          )}
          {note && (() => {
            const auto: [string, boolean][] = [
              ['Add a clear week title', note.title.trim().length > 2],
              ['Add at least one topic with content', note.topics.length > 0],
              ['Give the end-of-week quiz some questions', (note.eoq?.questions?.length || 0) > 0],
            ];
            const fails = auto.filter(([, ok]) => !ok).map(([l]) => l).concat(warnings);
            const manual = ["Outcomes match the lecturer's outline", 'Every formula checked against the slides', 'Quiz answers and model solutions are right', 'Nothing copied from a past paper'];
            return (
              <>
                {fails.length > 0 && (
                  <div style={{ marginTop: 16, padding: 14, borderRadius: 14, background: 'var(--u-warn-tint)', color: 'var(--u-warn-ink)', display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <span style={{ display: 'flex', gap: 6, alignItems: 'center', fontWeight: 800, fontSize: 14 }}><AlertTriangle size={16} />{fails.length} thing{fails.length === 1 ? '' : 's'} to look at before publishing</span>
                    {fails.slice(0, 6).map((f, i) => <span key={i} style={{ fontSize: 13 }}>• {f}</span>)}
                  </div>
                )}
                <div className="card" style={{ marginTop: 16, padding: 6, display: 'flex', flexDirection: 'column' }}>
                  <div className="eyebrow" style={{ padding: '10px 10px 4px' }}>Before you publish, check</div>
                  {manual.map((label, i) => (
                    <button
                      key={label}
                      type="button"
                      role="checkbox"
                      aria-checked={ticks[i]}
                      onClick={() => setTicks(ticks.map((t, k) => (k === i ? !t : t)))}
                      style={{ display: 'flex', gap: 12, alignItems: 'center', minHeight: 48, padding: '8px 10px', background: 'none', border: 'none', textAlign: 'left', color: 'var(--text)', fontSize: 14, fontWeight: 600 }}
                    >
                      <span style={{ width: 24, height: 24, borderRadius: 8, flexShrink: 0, display: 'grid', placeItems: 'center', border: `2px solid ${ticks[i] ? 'var(--u-good)' : 'var(--border)'}`, background: ticks[i] ? 'var(--u-good)' : 'transparent', color: 'var(--u-on-good)' }}>
                        {ticks[i] && <Check size={14} />}
                      </span>
                      {label}
                    </button>
                  ))}
                </div>
              </>
            );
          })()}
          <div className="studio-actions" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {/* Same as the Edit content button up top: opens the editor right here.
            It used to jump back to Compose, where a generated note had no editor
            (only the raw-notes box) and Review could stay locked. */}
            <button onClick={() => { setEditing(true); window.scrollTo({ top: 0, behavior: 'smooth' }); }} style={{ flex: 1, minWidth: 120, padding: 14, background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', borderBottom: '4px solid var(--border)', borderRadius: 16, fontWeight: 800 }}>
              Edit content
            </button>
            <button onClick={() => publish()} disabled={publishing || !ticks.every(Boolean)} title={ticks.every(Boolean) ? undefined : 'Tick every check first'} style={{ opacity: ticks.every(Boolean) ? 1 : 0.55, flex: 2, minWidth: 160, padding: 14, background: 'var(--u-amber)', color: 'var(--u-black)', border: 'none', borderBottom: '4px solid #c69a1a', borderRadius: 16, fontWeight: 800, display: 'flex', justifyContent: 'center', gap: 8, alignItems: 'center' }}>
              {publishing ? 'Publishing…' : 'Publish to students'} <ArrowRight size={18} />
            </button>
          </div>
          {occupy && meta && (
            <div className="modal-veil" onClick={() => setOccupy(null)} role="dialog" aria-modal="true" aria-label="Week already published">
              <div className="modal-card" onClick={(e) => e.stopPropagation()}>
                <div className="modal-title" style={{ textAlign: 'center' }}>
                  {occupy.kind === 'week' ? `${meta.course} · Week ${meta.week} is already live` : `Topic ${occupy.topic} is already live`}
                </div>
                <div className="modal-body" style={{ textAlign: 'center' }}>{occupy.summary}</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 18 }}>
                  <button
                    onClick={() => {
                      const o = occupy;
                      setOccupy(null);
                      if (o.kind === 'week') void publish('replace');
                      else if (o.topic !== undefined) void publishTopic(o.topic, o.lecture || 1, 'replace');
                    }}
                    disabled={publishing || publishingTopic !== null}
                    style={{ padding: 13, borderRadius: 14, background: '#dc2626', color: '#fff', border: 'none', borderBottom: '3px solid var(--u-red)', fontWeight: 800, fontSize: 14 }}
                  >
                    Replace — remove the old, publish mine as fresh
                  </button>
                  <button
                    onClick={() => {
                      const o = occupy;
                      setOccupy(null);
                      if (o.kind === 'week') void publish('add');
                      else if (o.topic !== undefined) void publishTopic(o.topic, o.lecture || 1, 'add');
                    }}
                    disabled={publishing || publishingTopic !== null}
                    style={{ padding: 13, borderRadius: 14, background: 'var(--u-good)', color: 'var(--u-on-good)', border: 'none', borderBottom: '3px solid #14532d', fontWeight: 800, fontSize: 14 }}
                  >
                    Add as new version — keep everything
                  </button>
                  <button onClick={() => setOccupy(null)} className="modal-cancel" style={{ padding: 13 }}>
                    Cancel — publish nothing
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {step === 2 && (
        <div style={{ textAlign: 'center', padding: '24px 0' }}>
          <BoxBoy pose="cheer" width={170} />
          <h2 className="display" style={{ fontSize: 40, lineHeight: 1, marginTop: 12 }}>{`WEEK ${meta?.week ?? week ?? ''}`}<br />IS LIVE.</h2>
          <p style={{ fontSize: 13, color: 'var(--text2)', margin: '8px 0 20px' }}>Students taking {meta?.course || course} can read it now. Find it under your level and course, and on your Home.</p>
          {(() => {
            // C06 "Next up": the next week of this course nobody has published yet.
            const done = new Set([...weeks.map((w) => w.week), Number(meta?.week ?? week)]);
            const next = Array.from({ length: 15 }, (_, i) => i + 1).find((n) => !done.has(n));
            const c = meta?.course || course;
            if (!next || !c) return null;
            return (
              <div style={{ textAlign: 'left', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 14, marginBottom: 12 }}>
                <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1, color: 'var(--text2)' }}>NEXT UP</div>
                <div style={{ fontWeight: 800, fontSize: 15, marginTop: 2 }}>{c} · Week {next}</div>
                <button onClick={() => { reset(); setCourse(c); setWeek(String(next)); }} style={{ marginTop: 8, padding: '8px 14px', borderRadius: 9999, background: 'var(--u-amber)', color: 'var(--u-black)', border: 'none', borderBottom: '3px solid #c69a1a', fontWeight: 800, fontSize: 12 }}>
                  Start Week {next}
                </button>
              </div>
            );
          })()}
          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={reset} style={{ flex: 1, padding: 14, background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', borderBottom: '4px solid var(--border)', borderRadius: 16, fontWeight: 800 }}>
              Author another
            </button>
            <button onClick={() => navigate('/home')} style={{ flex: 1, padding: 14, background: 'var(--u-amber)', color: 'var(--u-black)', border: 'none', borderBottom: '4px solid #c69a1a', borderRadius: 16, fontWeight: 800 }}>
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// What is done and what is left before Review, section by section.
function ReviewChecklist({ groups }: { groups: CheckGroup[] }) {
  const left = groups.reduce((n, g) => n + g.missing.length, 0);
  const doneGroups = groups.filter((g) => g.missing.length === 0).length;
  const strip = (m: string) => m.replace(/^(Part \d+ )?Topic \d+(: | · )/, '');
  return (
    <div role="status" aria-live="polite" style={{ fontSize: 13, color: left ? 'var(--u-warn-ink)' : 'var(--u-good)', background: left ? 'var(--u-warn-tint)' : 'var(--u-good-tint)', border: `1px solid ${left ? '#fde68a' : 'var(--u-good)'}`, borderRadius: 12, padding: 12 }}>
      <div style={{ fontWeight: 800, marginBottom: 8, display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
        <span style={{ flex: 1 }}>{left ? `${left} thing${left === 1 ? '' : 's'} left before review` : 'Everything is filled in. Review is open.'}</span>
        <span style={{ fontSize: 12, fontWeight: 700 }}>{doneGroups} of {groups.length} sections done</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {groups.map((g) => {
          const ok = g.missing.length === 0;
          return (
            <div key={g.key} style={{ background: 'var(--surface)', borderRadius: 10, padding: '8px 10px', border: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <span aria-hidden="true" style={{ width: 20, height: 20, borderRadius: 6, flexShrink: 0, display: 'grid', placeItems: 'center', background: ok ? 'var(--u-good)' : 'transparent', border: ok ? 'none' : '2px solid var(--border)', color: 'var(--u-on-good)' }}>
                  {ok && <Check size={13} />}
                </span>
                <span style={{ flex: 1, minWidth: 0, fontWeight: 700, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.label}</span>
                <span style={{ fontSize: 12, fontWeight: 800, color: ok ? 'var(--u-good)' : 'var(--u-warn-ink)', whiteSpace: 'nowrap' }}>{ok ? 'Complete' : `${g.missing.length} left`}</span>
              </div>
              {!ok && (
                <ul style={{ margin: '6px 0 0', paddingLeft: 36, display: 'flex', flexDirection: 'column', gap: 2, color: 'var(--text2)' }}>
                  {g.missing.map((m, i) => <li key={i}>{strip(m)}</li>)}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
