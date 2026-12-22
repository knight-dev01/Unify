import { toastError } from '../../lib/toast';
import { useEffect, useRef, useState } from 'react';
import { dropBlankQuestions, dropBlankTopicQuestions } from '../../lib/blankQuestions';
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
import { NoteBuilder, normalizeNote, extractJsonPayload, blankNote, renumberTopics, type BuilderFocus } from './NoteBuilder';
import type { FailedPartState } from './CheckSteps';
import { placeMarkers } from '../../lib/markers';
import { ReviewShell } from './review/ReviewShell';
import { ReviewOverview } from './review/Overview';
import { ReviewSection } from './review/SectionPage';
import { ReviewStudentSection } from './review/StudentSection';
import { ReviewAssessment } from './review/Assessment';
import { PagedReview, type ReviewPage } from './review/PagedReview';
import { PublishGate } from './review/Gate';
import { TextSheet } from './review/TextSheet';
import { FormulaSheet, type SymbolRow } from './review/FormulaSheet';
import { QuestionSheet } from './review/QuestionSheet';
import { AddBlockSheet } from './review/AddBlockSheet';
import { SectionsSheet } from './review/SectionsSheet';
import { FigureSheet } from './review/FigureSheet';
import {
  blankBlock, blockPosition, deleteCheckQuestion, getBlock, insertBlock,
  moveSubtopic, addTopic as addSectionTopic, renameTopic,
  setBlock, setCheckQuestion, setFormulaWithSymbols, symbolsAfter,
} from './review/blocks';
import { MinCourseCard, MinWeekGrid, MinSteps, MinBack, MinBuilding, MinFound, MinDiagrams, deriveDiagrams, buildDiagramPrompt } from './minimal';
import { uploadDiagram } from '../../lib/storage';
import { isOwnDiagram } from '../../lib/storage';
import { hasFigure } from '../../lib/noteGaps';
import { api } from '../../lib/api';
import { localGreeting } from '../../lib/naija';
import { pageToJpeg } from '../../lib/photoPages';
import type { MiniCheckQuestion, UnifyNote } from '../../types/note';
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
  const [ticks, setTicks] = useState<boolean[]>([false, false, false, false]);
  // Paged review (design 5): overview → per-section pages → assessment,
  // sitting between diagrams and the full edit block below.
  const [review, setReview] = useState<null | { page: 'overview' | number | 'assessment' }>(null);
  // Review "Write one with AI": 'c:<ti>' (a section check) or 'e' (the assessment) while writing.
  const [addingKey, setAddingKey] = useState<string | null>(null);
  // Publish gate (design C): machine checks + contributor confirms.
  const [gate, setGate] = useState(false);
  // Post-publish handover: who can read it + lecturer-check state.
  const [liveAudience, setLiveAudience] = useState('');
  const [liveCheck, setLiveCheck] = useState<{ checked: boolean; by: string; at: string } | null>(null);
  const [studentView, setStudentView] = useState(false);
  // Review progress: kept check/assessment questions + explicitly reviewed
  // (empty) sections. Persisted in the draft so a reload never eats it.
  const [keptChecks, setKeptChecks] = useState<Record<string, boolean>>({});
  const [reviewedTopics, setReviewedTopics] = useState<number[]>([]);
  // Edit jumps to the edit block from a review page, and back again.
  const reviewReturn = useRef<null | { page: 'overview' | number | 'assessment' }>(null);
  // Block sheets (design 6.x): tap any block on a 5.x page to edit it here.
  type SheetState =
    | { kind: 'text'; ti: number; si: number; bi: number }
    | { kind: 'formula'; ti: number; si: number; bi: number }
    | { kind: 'question'; ti: number; si: number; qi: number }
    | { kind: 'diagram'; ti: number; si: number; bi: number }
    | { kind: 'add'; ti: number; si: number; index: number }
    | { kind: 'sections' };
  const [sheet, setSheet] = useState<SheetState | null>(null);
  // Regenerate (design 5.1/5.4): which question is being rewritten, c:ti:si:qi or e:qi.
  const [regenKey, setRegenKey] = useState<string | null>(null);
  // Deep link target inside the editor (per-question Edit). Bumped on every
  // jump so the editor remounts onto the right step.
  const [editFocus, setEditFocus] = useState<null | (BuilderFocus & { n: number })>(null);
  // A freshly converted note invalidates old review ticks (edits in the
  // editor keep the same object, so they never reset it).
  const reviewedNoteRef = useRef<UnifyNote | null>(null);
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
  // Auto week suggest: the week grid fills the next free week until the
  // author taps a week themselves (or arrives with ?week=).
  const weekTouched = useRef(false);
  // Review summaries: topics + quiz collapse to one-line summaries
  // (expand for the full preview). Long generations stop being a scroll.
  const [expandedTopic, setExpandedTopic] = useState<string | null>(null);
  const [showQuizPreview, setShowQuizPreview] = useState(false);
  const [catalog, setCatalog] = useState<{ code: string; title: string; staff: { name: string; avatar: string }[] }[]>([]);
  // Minimal compose flow (set A): select → paste → building → found → diagrams.
  const [sub, setSub] = useState<'select' | 'paste' | 'photos' | 'building' | 'found' | 'diagrams' | 'manual'>('select');
  // Upload photos (design 3b): page photos in order, read into text, then the paste step.
  const [photos, setPhotos] = useState<File[]>([]);
  const [readingPhotos, setReadingPhotos] = useState(false);
  const [fromPhotos, setFromPhotos] = useState(false);
  // Parts of a long week that failed twice: listed on Found with "Retry part N".
  const [failedParts, setFailedParts] = useState<FailedPartState[]>([]);
  const [retryingPart, setRetryingPart] = useState<number | null>(null);
  const [courseInfo, setCourseInfo] = useState<Record<string, { liveWeeks: number[]; matWeeks: number[]; matsIn: boolean }>>({});
  const [fixing, setFixing] = useState(false);
  const [figBusy, setFigBusy] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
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
      if (typeof d.raw === 'string') {
        setRaw(d.raw.slice(0, 60000));
        // Minimal flow pastes into one box: refill it from the old raw text.
        setPasted(d.raw.slice(0, 300000));
        if (!d.note && d.raw.trim()) setSub('paste');
      }
      if (typeof d.method === 'string' && (['ai', 'manual', 'external'] as string[]).includes(d.method)) {
        setMethod(d.method as 'ai' | 'manual' | 'external');
      }
      if (Array.isArray(d.failedParts)) setFailedParts((d.failedParts as FailedPartState[]).filter((x) => x && typeof x.text === 'string' && Number.isInteger(x.index)));
      if (d.keptChecks && typeof d.keptChecks === 'object') setKeptChecks(d.keptChecks as Record<string, boolean>);
      if (Array.isArray(d.reviewedTopics)) setReviewedTopics((d.reviewedTopics as unknown[]).filter((n) => typeof n === 'number') as number[]);
      if (d.step === 1 && d.note && typeof d.note === 'object') {
        const rp = (d as Record<string, unknown>).reviewPage;
        if (rp === 'overview' || rp === 'assessment' || (typeof rp === 'number' && Number.isInteger(rp) && rp >= 0)) {
          setReview({ page: rp as 'overview' | number | 'assessment' });
        } else {
          // Drafts saved before the paged review (v2.53) have no page: open the overview.
          setReview({ page: 'overview' });
        }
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
          else setSub(d.method === 'manual' ? 'manual' : 'found');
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
          JSON.stringify({ course, week, title, subtitle, tags, raw: raw.slice(0, 60000), method, note, meta, step, keptChecks, reviewedTopics, reviewPage: review ? review.page : null, failedParts })
        );
      } catch {
        // quota or private mode: session-only this time
      }
    }, 1000);
    return () => window.clearTimeout(t);
  }, [course, week, title, subtitle, tags, raw, method, note, meta, step, keptChecks, reviewedTopics, review, failedParts]);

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
        setCatalog(scoped.map((c) => ({ code: c.code, title: c.title, staff: c.staff || [] })));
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
    if (w && /^\d{1,2}$/.test(w)) { setWeek(w); weekTouched.current = true; }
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

  // Live weeks + materials per assigned course for the minimal cards.
  // One pass per course; failures leave that card on local data only.
  // Also fills the selected course's weeks and auto-suggests the next free
  // week until the author taps the grid (or arrives with ?week=).
  useEffect(() => {
    const codes = catalog.length > 0 ? catalog.map((c) => c.code) : course.trim() ? [course.trim().toUpperCase()] : [];
    if (codes.length === 0) return;
    let cancelled = false;
    (async () => {
      const entries = await Promise.all(
        codes.slice(0, 6).map(async (code) => {
          const [w, m] = await Promise.allSettled([api.courseWeeks(code), api.materials(code)]);
          const liveWeeks = w.status === 'fulfilled' ? w.value.weeks.map((x) => x.week).sort((a, b) => a - b) : [];
          const matWeeks = m.status === 'fulfilled' ? [...new Set((m.value.materials || []).map((x) => x.week))] : [];
          return [code, { liveWeeks, matWeeks, matsIn: matWeeks.length > 0 }] as const;
        })
      );
      if (cancelled) return;
      const byCode: Record<string, { liveWeeks: number[]; matWeeks: number[]; matsIn: boolean }> = {};
      for (const [code, info] of entries) byCode[code] = info;
      setCourseInfo((prev) => ({ ...prev, ...byCode }));
      const sel = course.trim().toUpperCase();
      if (sel && byCode[sel]) {
        setWeeks([]);
        try {
          const res = await api.courseWeeks(sel);
          if (cancelled) return;
          setWeeks(res.weeks);
          if (!weekTouched.current) {
            const max = res.weeks.reduce((mm, w) => Math.max(mm, w.week), 0);
            setWeek(String(max + 1));
          }
        } catch {
          // markers stay empty; the grid still works
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog, course]);

  const pickCourse = async (code: string) => {
    setCourse(code);
    setError('');
    setWeeks([]);
    try {
      const res = await api.courseWeeks(code);
      setWeeks(res.weeks);
      const max = res.weeks.reduce((m, w) => Math.max(m, w.week), 0);
      setWeek(String(max + 1));
    } catch (err) {
      setError(describeError(err, 'load weeks'));
    }
  };

  // Shared poller for text conversion jobs: POST returns instantly, the
  // client polls for real part progress. Returns the finished payload.
  const pollConvertJob = async (jobId: string, total: number) => {
    const deadline = Date.now() + 10 * 60000;
    setConvertProg({ done: 0, total, model: '' });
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
        st = await api.convertStatus(jobId);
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
      if (!st || st.status !== 'done') throw new Error('Conversion ended unexpectedly.');
      return st;
    }
  };

  // Minimal build: pasted AI JSON imports instantly; anything else converts
  // as raw notes through the same job pipeline, then lands on Found.
  const buildFromPaste = async () => {
    setError('');
    setConvertHint('');
    setCanRetryConvert(false);
    setWarnings([]);
    setFailedParts([]);
    const text = pasted.trim();
    if (!text) {
      setError('Paste what your AI gave you first.');
      return;
    }
    const weekNum = Number(week);
    const code = course.trim().toUpperCase();
    if (!code || !Number.isInteger(weekNum) || weekNum < 1) {
      setError('Pick a course and week first.');
      return;
    }
    setRaw(text.slice(0, 60000));
    setWorkStart(Date.now());
    partPace.current = 0;
    lastPartAt.current = 0;
    try {
      const extracted = extractJsonPayload(text);
      if (extracted.ok) {
        const rawJson = extracted.value as { topics?: unknown };
        const clean = Array.isArray(rawJson?.topics) && rawJson.topics.length > 0 ? normalizeNote(extracted.value) : null;
        if (clean) {
          const synced = { ...clean, course: code, week: weekNum };
          const { note: placed, placed: counts } = placeMarkers(synced);
          const total = counts.diagrams + counts.equations + counts.questions;
          setNote(placed);
          setMeta({ course: code, week: weekNum, title: placed.title, subtitle: placed.subtitle });
          if (total > 0) setSuccess(`Placed ${total} marked block${total === 1 ? '' : 's'} (${counts.diagrams} diagram${counts.diagrams === 1 ? '' : 's'}, ${counts.equations} equation${counts.equations === 1 ? '' : 's'}, ${counts.questions} question${counts.questions === 1 ? '' : 's'}).`);
          try {
            const res = await api.validateNote(synced);
            setValidation(res);
          } catch {
            // validation offline; review still allowed
          }
          setEditing(false);
          setFixing(false);
          setSub('found');
          return;
        }
      }
      if (text.length > 60000) {
        setError('That paste is too long for raw notes (60,000 chars) and is not AI JSON — split it or paste the JSON your AI returned.');
        return;
      }
      const estParts = Math.min(3, Math.max(1, Math.ceil(text.length / 20000)));
      if (estParts > 1) {
        setConvertHint(`Large input (~${text.length.toLocaleString()} chars) — converting in ~${estParts} parts. Stay on this page.`);
      }
      setSub('building');
      setWorking(true);
      const started = await api.convert({
        course: code,
        week: weekNum,
        title: title.trim() || undefined,
        subtitle: subtitle.trim() || undefined,
        tags: tags.split(',').map((t) => t.trim()).filter(Boolean),
        segmentationMode: mode,
        rawNotesText: text,
      });
      const total = Math.max(1, started.parts || 1);
      const res = await pollConvertJob(started.jobId, total);
      const built = normalizeNote(res.note);
      if (!built) throw new Error('The week came back unreadable — try pasting again.');
      const { note: placed, placed: counts } = placeMarkers({ ...built, course: code, week: weekNum });
      const placedTotal = counts.diagrams + counts.equations + counts.questions;
      setNote(placed);
      setMeta({ course: code, week: weekNum, title: title.trim() || placed.title, subtitle: subtitle.trim() || placed.subtitle });
      setValidation(res.validation);
      if (res.warnings?.length) setWarnings(res.warnings);
      setFailedParts(res.failedParts || []);
      if (placedTotal > 0) setConvertHint(`Placed ${placedTotal} marked block${placedTotal === 1 ? '' : 's'} from your [BRACKET] markers.`);
      setEditing(false);
      setFixing(false);
      setSub('found');
    } catch (err) {
      const hint = (err as { hint?: string })?.hint;
      const ecode = (err as { code?: string })?.code;
      setError(describeError(err, 'conversion that'));
      if (hint) setConvertHint(hint);
      // Retryable by design: rate limits, overloads, model failures.
      // Auth/key and oversize errors need a fix first, not a retry.
      setCanRetryConvert(!ecode || !['BAD_KEY', 'INPUT_TOO_LARGE'].includes(ecode));
      setSub('paste');
    } finally {
      setWorking(false);
    }
  };

  // Save the in-progress paste, then leave for Home (draft restores it).
  const leaveWithDraft = () => {
    setError('');
    try {
      localStorage.setItem(
        'unify.studio.draft.v1',
        JSON.stringify({ course, week, title, subtitle, tags, raw: pasted.slice(0, 60000), method: 'external', note, meta, step: 0 })
      );
    } catch {
      // quota or private mode: session-only this time
    }
    navigate('/home');
  };

  const copyDiagramPrompt = async () => {
    if (!note) return;
    setError('');
    try {
      const prompt = buildDiagramPrompt(note);
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(prompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 2500);
    } catch {
      setError('Copy failed — long-press the prompt text to copy it manually.');
    }
  };

  const addDiagramImage = async (key: string, file: File) => {
    if (!note || !meta) return;
    const [ti, si, bi] = key.split(':').map(Number);
    if (![ti, si, bi].every((n) => Number.isInteger(n))) return;
    setFigBusy(key);
    setError('');
    try {
      const up = await uploadDiagram(file, note.course || meta.course, note.week || meta.week);
      if (!up.url) {
        setError(up.error || 'Upload failed.');
        return;
      }
      setNote((prev) => {
        if (!prev) return prev;
        const topics = prev.topics.map((t, x) => {
          if (x !== ti) return t;
          return {
            ...t,
            subtopics: t.subtopics.map((s, y) => {
              if (y !== si) return s;
              return {
                ...s,
                content: s.content.map((b, z) => (z === bi && b.type === 'diagram' ? { ...b, imageRef: up.url as string } : b)),
              };
            }),
          };
        });
        return { ...prev, topics };
      });
      setValidation(null);
    } catch {
      setError('Upload failed. Check your connection and try again.');
    } finally {
      setFigBusy(null);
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

  // Manual compose (no AI): start a blank note in the guided editor.
  const startManual = () => {
    setError('');
    const weekNum = Number(week);
    const code = course.trim().toUpperCase();
    if (!code || !Number.isInteger(weekNum) || weekNum < 1) {
      setError('Pick a course and week first.');
      return;
    }
    setMethod('manual');
    if (!note) setNote({ ...blankNote(code, weekNum), title: title.trim(), subtitle: subtitle.trim(), tags: tags.split(',').map((t) => t.trim()).filter(Boolean) });
    setSub('manual');
  };

  // Retry one part of a long week that failed, and put its topics back where
  // that part was. Quiz topic numbers after it move up to match.
  const retryPart = async (fp: FailedPartState) => {
    if (!note || !meta || retryingPart !== null) return;
    setError('');
    setRetryingPart(fp.index);
    try {
      const started = await api.convert({
        course: meta.course,
        week: meta.week,
        title: title.trim() || undefined,
        subtitle: subtitle.trim() || undefined,
        tags: tags.split(',').map((t) => t.trim()).filter(Boolean),
        segmentationMode: mode,
        rawNotesText: fp.text,
      });
      const deadline = Date.now() + 6 * 60000;
      let misses = 0;
      let done: Extract<Awaited<ReturnType<typeof api.convertStatus>>, { status: 'done' }> | null = null;
      while (!done) {
        if (Date.now() > deadline) throw new Error('That part is taking too long. Try again in a minute.');
        await new Promise((r) => setTimeout(r, 3000));
        try {
          const st = await api.convertStatus(started.jobId);
          misses = 0;
          if (st.status === 'done') done = st;
        } catch (e) {
          if ((e as { status?: number })?.status || ++misses > 4) throw e;
        }
      }
      const part = normalizeNote(done.note);
      if (!part || !part.topics.length) throw new Error('That part came back empty. Try again.');
      setNote((prev) => {
        if (!prev) return prev;
        const before = failedParts.filter((f) => f.index < fp.index && f.added !== undefined).reduce((n, f) => n + (f.added || 0), 0);
        const at = Math.min(prev.topics.length, fp.at + before);
        const add = part.topics.length;
        const topics = renumberTopics([...prev.topics.slice(0, at), ...part.topics.map((t) => ({ ...t, lecture: prev.topics[Math.max(0, at - 1)]?.lecture || 1 })), ...prev.topics.slice(at)]);
        const eoq =
          fp.quiz && prev.eoq.questions.length === 0 && part.eoq.questions.length
            ? { ...prev.eoq, questions: part.eoq.questions.map((q, i) => ({ ...q, number: i + 1, topicRef: String(Math.min(Math.max(Number(q.topicRef) || 1, 1) + at, topics.length)) })) }
            : { ...prev.eoq, questions: prev.eoq.questions.map((q) => (Number(q.topicRef) > at ? { ...q, topicRef: String(Number(q.topicRef) + add) } : q)) };
        return { ...prev, topics, eoq };
      });
      setFailedParts((list) => list.map((f) => (f.index === fp.index ? { ...f, added: part.topics.length } : f)));
      setValidation(null);
      setSuccess(`Part ${fp.index} converted: ${part.topics.length} topic${part.topics.length === 1 ? '' : 's'} added in place.`);
    } catch (err) {
      setError(describeError(err, 'part retry'));
    } finally {
      setRetryingPart(null);
    }
  };

  // Minimal flow continues into the existing review below.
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
    if (reviewedNoteRef.current !== synced) {
      reviewedNoteRef.current = synced;
      setKeptChecks({});
      setReviewedTopics([]);
    }
    // The 2.50 review (whole week on one page) is the default again: it never
    // locks Publish. The section-by-section pages stay one tap away.
    reviewReturn.current = null;
    setReview(null);
    setStudentView(false);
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
        noteJson: dropBlankQuestions(note),
        ...(mode ? { mode } : {}),
      });
      const tags = (res.versions || []).map((v) => `L${v.lecture || 1}·Topic ${v.topic} → v${v.version}`).join(' · ');
      setSuccess(
        mode === 'replace'
          ? `${res.course} · Week ${res.week} replaced (${tags}). Old versions are gone.`
          : tags ? `${res.course} · Week ${res.week} is live (${tags}). Old versions are kept.` : `${res.course} · Week ${res.week} is now live for students.`
      );
      setStep(2);
      setGate(false);
      // "Next up" needs the real list of live weeks, not only what
      // "Suggest next free week" happened to load earlier.
      api.courseWeeks(meta.course).then((r) => setWeeks(r.weeks)).catch(() => { /* falls back to what we know */ });
      // Handover context for the live screen: who can read it + whether a
      // lecturer has checked it yet (best effort; never blocks the screen).
      api.me().then((me) => {
        const p = me.profile;
        const who = [p?.level, p?.department].filter(Boolean).join(' ');
        setLiveAudience(who || 'Students');
      }).catch(() => { setLiveAudience('Students'); });
      api.week(meta.course, meta.week).then(
        (w) => setLiveCheck(w.lecturerCheck || null),
        () => { setLiveCheck(null); }
      );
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
    setSub('select');
    setFixing(false);
    setFigBusy(null);
    setCopiedPrompt(false);
    setMethod('ai');
    setFailedParts([]);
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
    setReview(null);
    setGate(false);
    setLiveAudience('');
    setLiveCheck(null);
    setStudentView(false);
    setKeptChecks({});
    setReviewedTopics([]);
    reviewReturn.current = null;
    reviewedNoteRef.current = null;
    setEditFocus(null);
    setSheet(null);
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
        noteJson: dropBlankTopicQuestions(single),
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

  // The minimal flow renders its own Building screen inline (sub covers it),
  // so this legacy full-screen loader only handles the review-load path.
  if (working && sub !== 'building') {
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

  return (
    <div style={{ maxWidth: 'var(--shell, 480px)', margin: '0 auto', padding: '20px 16px 100px' }}>
      <BackButton to="/home" />
      <div className="eyebrow" style={{ marginTop: 4 }}>{localGreeting().text}</div>
      <h1 className="display" style={{ fontSize: 30, lineHeight: 1.05, margin: '4px 0 0' }}>WRITE A WEEK.</h1>
      <p style={{ margin: '6px 0 0', fontSize: 13, color: 'var(--text2)' }}>Pick the course and week, add your notes, check what we found, review, publish.</p>
      <div role="tablist" aria-label="Steps" style={{ display: 'flex', gap: 4, padding: 4, borderRadius: 9999, background: 'var(--surface2)', border: '1px solid var(--border)', margin: '14px 0 20px' }}>
        {['Compose', 'Review', 'Live'].map((label, i) => {
          // The fill-everything-in gate is for notes written by hand. A generated or
          // imported note already passed review once, so going back never locks it out.
          const canGo = i === 0 ? step === 1 : i === 1 ? step === 0 && !!note && !!meta : false;
          return (
            <button
              key={label}
              role="tab"
              aria-selected={i === step}
              disabled={i !== step && !canGo}
              onClick={() => { if (canGo) { if (i === 0) setTicks([false, false, false, false]); setStep(i as 0 | 1); } }}
              style={{ flex: 1, minHeight: 40, borderRadius: 9999, border: 'none', fontWeight: 800, fontSize: 13, background: i === step ? 'var(--text)' : 'transparent', color: i === step ? 'var(--bg)' : 'var(--text2)', opacity: i !== step && !canGo ? 0.55 : 1 }}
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
              <button onClick={buildFromPaste} style={{ padding: '8px 18px', borderRadius: 9999, background: 'var(--u-amber)', color: 'var(--u-black)', border: 'none', borderBottom: '3px solid #c69a1a', fontWeight: 800, fontSize: 13 }}>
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
        <div className="stmin-wrap">
          {error && <div className="stmin-err" role="alert">{error}</div>}
          {sub === 'select' && (
            <>
              {catalog.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {catalog.map((c) => {
                    const info = courseInfo[c.code];
                    const live = info?.liveWeeks ?? [];
                    const pending = (info?.matWeeks ?? []).filter((w) => !live.includes(w));
                    const total = Math.max(1, live.length + pending.length);
                    const next = Math.max(0, ...live, ...pending) + 1;
                    const staff = c.staff?.[0];
                    return (
                      <MinCourseCard
                        key={c.code}
                        code={c.code}
                        title={c.title}
                        live={live.length}
                        total={total}
                        lecturer={staff?.name || ''}
                        avatar={staff?.avatar || ''}
                        selected={course.trim().toUpperCase() === c.code.toUpperCase()}
                        onPick={() => { setCourse(c.code); weekTouched.current = false; setError(''); }}
                      />
                    );
                  })}
                </div>
              ) : (
                <label className="stmin-label">Course
                  <input className="stmin-input" value={course} onChange={(e) => setCourse(e.target.value)} placeholder="Course code" />
                </label>
              )}
              <div>
                <div className="stmin-rowtitle" style={{ marginBottom: 8 }}>Week</div>
                <MinWeekGrid
                  live={new Set(courseInfo[course.trim().toUpperCase()]?.liveWeeks ?? weeks.map((w) => w.week))}
                  value={week}
                  onChange={(w) => { weekTouched.current = true; setWeek(w); }}
                />
                <div className="stmin-muted" style={{ marginTop: 8 }}>
                  {(courseInfo[course.trim().toUpperCase()]?.liveWeeks ?? weeks.map((w) => w.week)).includes(Number(week))
                    ? `Week ${week} is live — publishing adds a new version.`
                    : `Week ${week} is ready to write`}
                </div>
              </div>
            </>
          )}
          {sub === 'select' && (
            <>
              <MinSteps
                onCopy={() => void copyFormat()}
                copied={copied}
                copyBusy={formatLoading}
                onNext={() => { if (!course.trim()) { setError('Pick a course first.'); return; } setError(''); setSub('paste'); }}
              />
              <button type="button" className="stmin-ghost" style={{ justifyContent: 'center' }} onClick={() => { if (!course.trim()) { setError('Pick a course first.'); return; } setError(''); setSub('photos'); }}>
                Or upload photos of the notes
              </button>
              <button type="button" className="stmin-ghost" style={{ justifyContent: 'center' }} onClick={() => { if (!course.trim()) { setError('Pick a course first.'); return; } startManual(); }}>
                Or write it yourself, no AI
              </button>
              <div className="stmin-muted" style={{ textAlign: 'center' }}>2 courses per contributor. Drafts save automatically.</div>
            </>
          )}

          {sub === 'paste' && (
            <>
              <MinBack onClick={() => setSub('select')} />
              <div>
                <div className="stmin-eyebrow">{course.trim().toUpperCase() || 'COURSE'} · WEEK {week || '–'}</div>
                <h2 className="stmin-h1">Paste your notes.</h2>
                <p className="stmin-sub">Paste the notes your AI gave you. Unify Learn finds the headings, lists, diagrams, equations and checks.</p>
              </div>
              {fromPhotos && (
                <div className="stmin-ok">Read from your photos. Check the text against the pages, fix any [unclear] words, then build.</div>
              )}
              <label className="stmin-label">Your AI notes
                <textarea
                  className="stmin-area"
                  rows={10}
                  value={pasted}
                  onChange={(e) => setPasted(e.target.value.slice(0, 300000))}
                  placeholder="Paste messy lecture notes here…"
                />
                <span className="stmin-muted" style={{ display: 'block', marginTop: 4 }}>
                  {pasted.length.toLocaleString()} / 60,000 chars{pasted.length >= 60000 ? ' — over the raw-notes limit: only AI JSON this long can be imported' : ''}
                </span>
              </label>
              <button type="button" className="stmin-cta" onClick={() => void buildFromPaste()}>
                Build my note <ArrowRight size={18} aria-hidden="true" />
              </button>
              <div className="stmin-muted">You&apos;ve read and understood these notes. You confirm that before publishing.</div>
            </>
          )}

          {sub === 'photos' && (
            <>
              <MinBack onClick={() => setSub('select')} />
              <div>
                <div className="stmin-eyebrow">{course.trim().toUpperCase() || 'COURSE'} · WEEK {week || '–'}</div>
                <h2 className="stmin-h1">Upload photos.</h2>
                <p className="stmin-sub">Add the pages of the lecturer&apos;s notes in order, up to 8. Unify Learn types them out, you check the text, then it builds the week.</p>
              </div>
              <label className="stmin-addbtn" style={{ cursor: 'pointer' }}>
                Add pages from your gallery
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  hidden
                  onChange={(e) => {
                    const picked = Array.from(e.target.files || []);
                    e.target.value = '';
                    setPhotos((p) => [...p, ...picked].slice(0, 8));
                  }}
                />
              </label>
              {photos.length > 0 && (
                <div className="stmin-card" style={{ padding: 8 }}>
                  {photos.map((f, i) => (
                    <div key={`${f.name}-${i}`} className="stmin-li" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span className="stmin-countpill">Page {i + 1}</span>
                      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.name}</span>
                      <button type="button" className="stmin-back" aria-label={`Remove page ${i + 1}`} onClick={() => setPhotos((p) => p.filter((_, j) => j !== i))}>
                        <X size={16} aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <div className="stmin-muted">{photos.length} of 8 pages{photos.length >= 8 ? ' · that is the most for one go' : ''}</div>
              <button
                type="button"
                className="stmin-cta"
                disabled={!photos.length || readingPhotos}
                onClick={async () => {
                  setError('');
                  setReadingPhotos(true);
                  try {
                    const images = [];
                    for (const f of photos) images.push(await pageToJpeg(f));
                    const { text } = await api.transcribePhotos(images);
                    setPasted(text);
                    setFromPhotos(true);
                    setPhotos([]);
                    setSub('paste');
                  } catch (e) {
                    // A 5xx here is the reader failing on the pages, not a sleeping
                    // server (it already retried once), so say what actually happened.
                    const st = (e as { status?: number })?.status;
                    setError(st && st >= 500
                      ? "We couldn't read the pages this time. Press Read the pages again; if it keeps failing, try fewer pages at once."
                      : describeError(e));
                  } finally {
                    setReadingPhotos(false);
                  }
                }}
              >
                {readingPhotos ? 'Reading your pages…' : 'Read the pages'} {!readingPhotos && <ArrowRight size={18} aria-hidden="true" />}
              </button>
              <div className="stmin-muted">Clear, flat photos in good light read best. Nothing is published until you check it.</div>
            </>
          )}

          {sub === 'building' && (
            <>
              <div>
                <div className="stmin-eyebrow">{course.trim().toUpperCase()} · WEEK {week}</div>
                <h2 className="stmin-h1">Building week {week}.</h2>
                <p className="stmin-sub">About a minute. Your draft is saved, so you can leave and come back.</p>
              </div>
              <MinBuilding done={convertProg?.done ?? 0} total={convertProg?.total ?? 1} model={convertProg?.model ?? ''} />
              <button type="button" className="stmin-ghost" style={{ justifyContent: 'center' }} onClick={leaveWithDraft}>Save draft and leave</button>
            </>
          )}

          {sub === 'found' && note && meta && (
            <>
              <div>
                <div className="stmin-eyebrow">{meta.course} · WEEK {meta.week}</div>
                <h2 className="stmin-h1">Check what we found.</h2>
                <p className="stmin-sub">Confirm each one before you move on. Fix anything that looks off.</p>
              </div>
              {failedParts.some((f) => f.added === undefined) && (
                <div className="stmin-card" role="alert" style={{ borderColor: 'var(--u-warn-ink, #b45309)' }}>
                  <div className="stmin-rowtitle">Part of the week is missing</div>
                  <div className="stmin-muted" style={{ marginTop: 4 }}>
                    {failedParts.filter((f) => f.added === undefined).length === 1 ? 'One part' : 'Some parts'} of your notes didn't convert, even after a second try. The rest is here. Retry just the missing part and its topics go back in place.
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
                    {failedParts.filter((f) => f.added === undefined).map((f) => (
                      <button key={f.index} type="button" className="stmin-ghost" style={{ justifyContent: 'space-between' }} disabled={retryingPart !== null} onClick={() => void retryPart(f)}>
                        <span>Part {f.index} of {f.total}{f.reason ? ` · ${f.reason}` : ''}</span>
                        <span>{retryingPart === f.index ? 'Converting…' : `Retry part ${f.index}`}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <MinFound
                note={note}
                onLooksRight={() => setSub('diagrams')}
                onFixOne={() => setFixing(true)}
                fixing={fixing}
                onDoneFix={() => { setFixing(false); void revalidate(); }}
                editor={fixing ? <NoteBuilder note={note} onChange={(n) => { setNote(n); setValidation(null); }} /> : null}
              />
              {!fixing && (
                <button type="button" className="stmin-cta" onClick={() => setSub('diagrams')}>Continue to diagrams</button>
              )}
            </>
          )}

          {sub === 'diagrams' && note && meta && (
            <>
              <div>
                <div className="stmin-eyebrow">{meta.course} · WEEK {meta.week}</div>
                <h2 className="stmin-h1">
                  {(() => { const n = deriveDiagrams(note).filter((f) => !f.hasFigure).length; return `${n} diagram${n === 1 ? '' : 's'} needed.`; })()}
                </h2>
                <p className="stmin-sub">
                  {deriveDiagrams(note).length
                    ? 'Copy this prompt, give it to your AI app, and save each drawing it makes. Then add them back.'
                    : 'This week has no figures to draw.'}
                </p>
              </div>
              <MinDiagrams
                figs={deriveDiagrams(note)}
                onCopyPrompt={() => void copyDiagramPrompt()}
                copiedPrompt={copiedPrompt}
                onAddImage={(key, file) => void addDiagramImage(key, file)}
                busyKey={figBusy}
                onContinue={() => void goReview()}
              />
            </>
          )}

          {sub === 'manual' && note && (
            <>
              <MinBack onClick={() => setSub('select')} />
              <div>
                <div className="stmin-eyebrow">{course.trim().toUpperCase()} · WEEK {week}</div>
                <h2 className="stmin-h1">Write it yourself.</h2>
                <p className="stmin-sub">Guided forms in the same format the AI produces. No JSON, no AI.</p>
              </div>
              <NoteBuilder note={note} onChange={(n) => { setNote(n); setValidation(null); }} />
              <button
                type="button"
                className="stmin-cta"
                onClick={() => {
                  // The diagrams screen and the review need the week's meta; the
                  // AI routes set it when the build finishes, so manual sets it here.
                  const weekNum = Number(week);
                  const code = course.trim().toUpperCase();
                  if (!code || !Number.isInteger(weekNum) || weekNum < 1) { setError('Pick a course and week first.'); return; }
                  const synced = { ...note, course: code, week: weekNum };
                  setNote(synced);
                  setMeta({ course: code, week: weekNum, title: synced.title, subtitle: synced.subtitle });
                  setError('');
                  setSub('diagrams');
                }}
              >
                Continue to diagrams <ArrowRight size={18} aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      )}

      {step === 1 && note && meta && review && !gate && (
        <div>
          <PagedReview
            note={{ ...note, course: note.course || meta.course, week: note.week || meta.week }}
            page={review.page}
            onPage={(p: ReviewPage) => setReview({ page: p })}
            onClassic={() => { reviewReturn.current = review; setEditing(false); setReview(null); }}
            regenKey={regenKey}
            onRegenCheck={(ti, si, qi) => {
              const t = note.topics[ti];
              const s = t?.subtopics[si];
              const q = s?.miniCheck?.questions?.[qi];
              if (!t || !s || !q || regenKey) return;
              const key = `c:${ti}:${si}:${qi}`;
              setRegenKey(key);
              api.regenerateQuestion({
                course: meta.course, week: Number(meta.week) || 1, topic: t.title,
                context: JSON.stringify({ topic: t.title, section: s.title, content: s.content }).slice(0, 8000),
                question: q,
              })
                .then(({ question }) => {
                  setNote((n) => {
                    if (!n) return n;
                    const topics = n.topics.map((tt, i) => i !== ti ? tt : {
                      ...tt,
                      subtopics: tt.subtopics.map((ss, j) => j !== si ? ss : {
                        ...ss,
                        miniCheck: { ...ss.miniCheck, questions: ss.miniCheck.questions.map((qq, k) => (k === qi ? question : qq)) },
                      }),
                    });
                    return { ...n, topics };
                  });
                  setValidation(null);
                })
                .catch((e) => toastError(describeError(e)))
                .finally(() => setRegenKey(null));
            }}
            onRegenEoq={(qi) => {
              const q = note.eoq.questions[qi];
              if (!q || regenKey || (q.type !== 'mcq' && q.type !== 'fitb')) return;
              const asCheck = q.type === 'mcq'
                ? { type: 'mcq' as const, question: q.question, options: q.options || [], correctIndex: Math.max(0, (q.options || []).indexOf(q.correct || '')) }
                : { type: 'fitb' as const, question: q.question, acceptedAnswers: q.acceptedAnswers || (q.correct ? [q.correct] : []) };
              const ref = String(q.topicRef || '').split('.')[0];
              const topics = note.topics.filter((t) => !ref || String(t.number) === ref);
              setRegenKey(`e:${qi}`);
              api.regenerateQuestion({
                course: meta.course, week: Number(meta.week) || 1, topic: topics.length === 1 ? topics[0].title : undefined,
                context: JSON.stringify(topics.map((t) => ({ topic: t.title, sections: t.subtopics.map((s) => ({ title: s.title, content: s.content })) }))).slice(0, 8000),
                question: asCheck,
              })
                .then(({ question }) => {
                  setNote((n) => {
                    if (!n) return n;
                    const questions = n.eoq.questions.map((qq, k) => {
                      if (k !== qi) return qq;
                      if (question.type === 'mcq') return { ...qq, type: 'mcq' as const, question: question.question, options: question.options, correct: question.options[question.correctIndex], acceptedAnswers: undefined };
                      if (question.type === 'fitb') return { ...qq, type: 'fitb' as const, question: question.question, acceptedAnswers: question.acceptedAnswers, correct: question.acceptedAnswers[0], options: undefined };
                      return qq;
                    });
                    return { ...n, eoq: { ...n.eoq, questions } };
                  });
                  setValidation(null);
                })
                .catch((e) => toastError(describeError(e)))
                .finally(() => setRegenKey(null));
            }}
            studentView={studentView}
            onStudentView={setStudentView}
            kept={keptChecks}
            onKeep={(key) => setKeptChecks((k) => ({ ...k, [key]: !k[key] }))}
            reviewedTopics={reviewedTopics}
            onMarkReviewed={(ti) => setReviewedTopics((t) => (t.includes(ti) ? t : [...t, ti]))}
            onEditTopic={() => {
              reviewReturn.current = review;
              setEditFocus((f) => ({ view: 'topics', ti: 0, sec: 'details', n: (f?.n || 0) + 1 }));
              setReview(null);
              setEditing(true);
            }}
            onOpenCheck={(ti, si, qi) => setSheet({ kind: 'question', ti, si, qi })}
            onTapBlock={(ti, si, bi) => {
              if (!note) return;
              const b = getBlock(note, ti, si, bi);
              if (!b) return;
              if (b.type === 'paragraph' || b.type === 'bullets') setSheet({ kind: 'text', ti, si, bi });
              else if (b.type === 'formula') setSheet({ kind: 'formula', ti, si, bi });
              else if (b.type === 'diagram') setSheet({ kind: 'diagram', ti, si, bi });
              else {
                reviewReturn.current = review;
                setEditFocus((f) => ({ view: 'topics', ti, sec: 'details', n: (f?.n || 0) + 1 }));
                setReview(null);
                setEditing(true);
              }
            }}
            onAddBlock={(ti, si, index) => setSheet({ kind: 'add', ti, si, index })}
            onEditEoq={() => {
              reviewReturn.current = review;
              setEditFocus((f) => ({ view: 'quiz', n: (f?.n || 0) + 1 }));
              setReview(null);
              setEditing(true);
            }}
            onPublish={() => setGate(true)}
            publishing={publishing}
            addingKey={addingKey}
            onKeepMany={(keys) => setKeptChecks((k) => ({ ...k, ...Object.fromEntries(keys.map((key) => [key, true])) }))}
            onAddCheck={(ti, ai) => {
              const t = note.topics[ti];
              if (!t || !t.subtopics.length || addingKey) return;
              const si = t.subtopics.length - 1;
              const s = t.subtopics[si];
              const qi = s.miniCheck?.questions?.length || 0;
              const put = (q: MiniCheckQuestion) =>
                setNote((n) => {
                  if (!n) return n;
                  const topics = n.topics.map((tt, i) => i !== ti ? tt : {
                    ...tt,
                    subtopics: tt.subtopics.map((ss, j) => j !== si ? ss : { ...ss, miniCheck: { ...ss.miniCheck, questions: [...(ss.miniCheck?.questions || []), q] } }),
                  });
                  return { ...n, topics };
                });
              if (!ai) {
                put({ type: 'reveal', question: '', answer: '' });
                setValidation(null);
                setSheet({ kind: 'question', ti, si, qi });
                return;
              }
              setAddingKey(`c:${ti}`);
              api.regenerateQuestion({
                course: meta.course, week: Number(meta.week) || 1, topic: t.title,
                context: JSON.stringify({ topic: t.title, sections: t.subtopics.map((ss) => ({ title: ss.title, content: ss.content })) }).slice(0, 8000),
                question: { type: 'reveal', question: '', answer: '' },
              })
                .then(({ question }) => { put(question); setValidation(null); })
                .catch((e) => toastError(describeError(e)))
                .finally(() => setAddingKey(null));
            }}
            onAddEoq={(ai) => {
              if (addingKey) return;
              const nextNo = (note.eoq.questions.reduce((m, q) => Math.max(m, q.number || 0), 0) || 0) + 1;
              if (!ai) {
                setNote((n) => n && { ...n, eoq: { ...n.eoq, questions: [...n.eoq.questions, { number: nextNo, type: 'mcq', question: '', options: ['', '', '', ''], correct: '' }] } });
                setValidation(null);
                reviewReturn.current = review;
                setEditFocus((f) => ({ view: 'quiz', n: (f?.n || 0) + 1 }));
                setReview(null);
                setEditing(true);
                return;
              }
              setAddingKey('e');
              api.regenerateQuestion({
                course: meta.course, week: Number(meta.week) || 1,
                context: JSON.stringify(note.topics.map((t) => ({ topic: t.title, sections: t.subtopics.map((ss) => ({ title: ss.title, content: ss.content })) }))).slice(0, 8000),
                question: { type: 'mcq', question: '', options: ['', '', '', ''], correctIndex: 0 },
              })
                .then(({ question }) => {
                  const add = question.type === 'mcq'
                    ? { number: nextNo, type: 'mcq' as const, question: question.question, options: question.options, correct: question.options[question.correctIndex] }
                    : question.type === 'fitb'
                      ? { number: nextNo, type: 'fitb' as const, question: question.question, acceptedAnswers: question.acceptedAnswers, correct: question.acceptedAnswers[0] }
                      : null;
                  if (!add) { toastError("The AI didn't write a quiz-style question. Try again, or add one yourself."); return; }
                  setNote((n) => n && { ...n, eoq: { ...n.eoq, questions: [...n.eoq.questions, add] } });
                  setValidation(null);
                })
                .catch((e) => toastError(describeError(e)))
                .finally(() => setAddingKey(null));
            }}
          />
        </div>
      )}

      {step === 1 && note && meta && gate && (
        <PublishGate
          note={note}
          course={meta.course}
          week={meta.week}
          valid={validation ? validation.valid : null}
          publishing={publishing}
          publishingTopic={publishingTopic !== null ? `${publishingLecture}-${publishingTopic}` : null}
          onBack={() => setGate(false)}
          onPublish={() => void publish()}
          onPublishTopic={(n, lec) => void publishTopic(n, lec)}
          onChange={(n) => { setNote(n); setValidation(null); }}
        />
      )}

      {step === 1 && note && meta && review && sheet && (() => {
        const close = () => setSheet(null);
        if (sheet.kind === 'sections') {
          return (
            <SectionsSheet
              note={note}
              onRenameTopic={(ti, title) => setNote(renameTopic(note, ti, title))}
              onMoveSubtopic={(fromTi, si, toTi) => setNote(moveSubtopic(note, fromTi, si, toTi))}
              onAddTopic={() => setNote(addSectionTopic(note, `Section ${note.topics.length + 1}`))}
              onCancel={close}
            />
          );
        }
        if (sheet.kind === 'add') {
          const { ti, si, index } = sheet;
          return (
            <AddBlockSheet
              onPick={(t) => {
                const b = blankBlock(t === 'insight' ? 'insight' : t === 'bullets' ? 'bullets' : t === 'formula' ? 'formula' : t === 'diagram' ? 'diagram' : t === 'workedExample' ? 'workedExample' : 'paragraph');
                setNote(insertBlock(note, ti, si, index, b));
                const nb = getBlock(insertBlock(note, ti, si, index, b), ti, si, index);
                if (!nb) { close(); return; }
                if (nb.type === 'diagram') setSheet({ kind: 'diagram', ti, si, bi: index });
                else if (nb.type === 'formula') setSheet({ kind: 'formula', ti, si, bi: index });
                else setSheet({ kind: 'text', ti, si, bi: index });
              }}
              onCancel={close}
            />
          );
        }
        if (sheet.kind === 'question') {
          const { ti, si, qi } = sheet;
          const q = note.topics[ti]?.subtopics[si]?.miniCheck.questions[qi];
          if (!q) return null;
          const sub = note.topics[ti]?.subtopics[si];
          return (
            <QuestionSheet
              question={q}
              banner={`Section check · ${sub?.number || ''} · Q${qi + 1}`}
              onSave={(nq) => setNote(setCheckQuestion(note, ti, si, qi, nq))}
              onDelete={() => { setNote(deleteCheckQuestion(note, ti, si, qi)); close(); }}
              onCancel={close}
            />
          );
        }
        const { ti, si, bi } = sheet;
        const pos = blockPosition(note, ti, si, bi);
        if (sheet.kind === 'diagram') {
          const fig = deriveDiagrams(note).find((f) => f.key === `${ti}:${si}:${bi}`);
          if (!fig) return null;
          return (
            <FigureSheet
              fig={fig}
              course={meta.course}
              week={meta.week}
              onUse={(url) => { const b = getBlock(note, ti, si, bi); if (b && b.type === 'diagram') setNote(setBlock(note, ti, si, bi, { ...b, imageRef: url })); close(); }}
              onCancel={close}
            />
          );
        }
        const b = getBlock(note, ti, si, bi);
        if (!b) return null;
        if (sheet.kind === 'formula' && b.type === 'formula') {
          return (
            <FormulaSheet
              block={b}
              symbols={symbolsAfter(note, ti, si, bi)}
              banner={pos.banner}
              preview={pos.preview}
              onSave={(nb, symbols) => setNote(setFormulaWithSymbols(note, ti, si, bi, nb, symbols))}
              onConfirm={close}
              onCancel={close}
            />
          );
        }
        if ((b.type === 'paragraph' || b.type === 'bullets')) {
          return (
            <TextSheet
              block={b}
              banner={pos.banner}
              preview={pos.preview}
              onSave={(nb) => setNote(setBlock(note, ti, si, bi, nb))}
              onInsertFormula={() => { setNote(insertBlock(note, ti, si, bi + 1, blankBlock('formula'))); setSheet({ kind: 'formula', ti, si, bi: bi + 1 }); }}
              onCancel={close}
            />
          );
        }
        return null;
      })()}

      {step === 1 && note && meta && !review && (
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
              <button
                  onClick={() => {
                    const back = reviewReturn.current;
                    reviewReturn.current = null;
                    setEditing(false);
                    setEditFocus(null);
                    setReview(back || { page: 'overview' });
                  }}
                  style={{ flex: 1, padding: 10, background: 'var(--u-green)', color: '#0a0a0a', border: 'none', borderRadius: 12, fontWeight: 800, fontSize: 13 }}
                >
                  Review section by section
                </button>
              <button onClick={() => { setEditFocus(null); setEditing((v) => !v); }} style={{ flex: 1, padding: 10, background: editing ? 'var(--u-amber)' : 'var(--surface)', color: editing ? 'var(--u-black)' : 'var(--u-good)', border: '1px solid var(--border)', borderBottom: '4px solid var(--border)', borderRadius: 12, fontWeight: 800, fontSize: 13 }}>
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
            <NoteBuilder key={editFocus ? `focus-${editFocus.n}` : 'edit'} note={note} initialStep={editFocus} onChange={(n) => { setNote(n); setValidation(null); }} />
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
                        {/* Publishing one topic lives on "Ready to publish?", behind the same checks and boxes. */}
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
          <p style={{ fontSize: 13, color: 'var(--text2)', margin: '8px 0 20px' }}>{liveAudience ? `${liveAudience} can read ${meta?.course || course}, Week ${meta?.week ?? week} now.` : `Students taking ${meta?.course || course} can read it now.`}</p>
          {liveCheck && !liveCheck.checked && (
            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', textAlign: 'left', padding: 12, borderRadius: 12, background: 'var(--u-warn-tint)', color: 'var(--u-warn-ink)', fontSize: 13, marginBottom: 12 }}>
              <span aria-hidden="true" style={{ flexShrink: 0 }}>🕒</span>
              <span>A yellow clock stays on the note until the lecturer checks it. Students can already read it.</span>
            </div>
          )}
          {(() => {
            // C06 "Next up": the next week of this course nobody has published yet.
            const done = new Set([...weeks.map((w) => w.week), Number(meta?.week ?? week)]);
            const next = Array.from({ length: 15 }, (_, i) => i + 1).find((n) => !done.has(n));
            const c = meta?.course || course;
            if (!next || !c) return null;
            return (
              <button onClick={() => { reset(); setCourse(c); setWeek(String(next)); }} className="btn btn--amber btn--block">
                Write Week {next} →
              </button>
            );
          })()}
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button
              onClick={() => { if (meta?.course && meta?.week) navigate(ROUTES.week(meta.course, meta.week)); }}
              style={{ flex: 1, padding: 14, background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', borderBottom: '4px solid var(--border)', borderRadius: 16, fontWeight: 800 }}
            >
              👁 See it as a student
            </button>
            <button onClick={() => { reset(); }} style={{ flex: 1, padding: 14, background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', borderBottom: '4px solid var(--border)', borderRadius: 16, fontWeight: 800 }}>
              Back to Studio
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
