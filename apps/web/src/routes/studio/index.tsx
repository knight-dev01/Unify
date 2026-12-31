import { toastError } from '../../lib/toast';
import { useEffect, useMemo, useRef, useState } from 'react';
import { dropBlankQuestions, dropBlankTopicQuestions } from '../../lib/blankQuestions';
import { ProgressBar } from '../../components/redesign/ui';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ROUTES } from '../../lib/routes';
import { ArrowRight, Check, X, ChevronDown, AlertTriangle, Clock, Eye } from 'lucide-react';
import Drop from '../../components/Drop';
import Flash from '../../components/Flash';
import { BoxBoy } from '../../components/redesign/brand';
import { TopicSlice } from '../../components/TopicSlice';
import { MathPlain } from '../../components/MathText';
import EoqQuiz from '../../components/EoqQuiz';
import { NoteBuilder, normalizeNote, extractJsonPayload, blankNote, renumberTopics, type BuilderFocus } from './NoteBuilder';
import type { FailedPartState } from './CheckSteps';
import { placeMarkers } from '../../lib/markers';
import { PagedReview, type ReviewPage } from './review/PagedReview';
import { PublishGate } from './review/Gate';
import { TextSheet } from './review/TextSheet';
import { FormulaSheet } from './review/FormulaSheet';
import { QuestionSheet, draftFromCheck, draftFromEoq, checkFromDraft, eoqFromDraft, eoqAsCheck, checkIntoEoq, type RegenDirection } from './review/QuestionSheet';
import { AddBlockSheet, type AddKind } from './review/AddBlockSheet';
import { SectionsPage } from './review/SectionsPage';
import { FigurePage } from './review/FigurePage';
import { CalloutSheet } from './review/CalloutSheet';
import { BlockOptionsSheet, type BlockAction } from './review/BlockOptionsSheet';
import { useUndo, UndoBar } from './review/Sheet';
import type { SourceDoc } from './review/source';
import {
  blankBlock, deleteCheckQuestion, getBlock, insertBlock,
  setBlock, setCheckQuestion, setFormulaWithSymbols, symbolsAfter,
  getCheckQuestion, addCheckQuestion, moveBlock, duplicateBlock, removeBlock,
  moveBlockToSection, BLOCK_LABEL, blockName,
} from './review/blocks';
import { MinBack, deriveDiagrams, buildDiagramPrompt } from './minimal';
import { uploadDiagram } from '../../lib/storage';
import { StudioTop, CoursePicker, WeekPicker, AddNotesOptions, ReviewTab, LiveTab, type StudioTab, type DraftAction } from './tabs';
import { deriveReviewSections, isSectionReady, isAssessmentReady, SECTION_CHECK, type AnswerDoubt } from './review/model';
import type { StudioDraft, StudioDraftStatus } from '../../lib/api';
import { isOwnDiagram } from '../../lib/storage';
import { hasFigure } from '../../lib/noteGaps';
import { api } from '../../lib/api';
import { pageToJpeg } from '../../lib/photoPages';
import { PromptScreen, PasteScreen, PhotosScreen, ProblemScreen, pageList, MAX_PAGES, type PhotoPage } from './compose';
import { contributorPrompt } from './prompts';
import { BuildingScreen, FoundScreen, DiagramsScreen } from './build-screens';
import type { ContentBlock as ContentBlockT, MiniCheckQuestion, UnifyNote } from '../../types/note';
import { describeError } from '../../lib/errors';
import { courseTotalWeeks, schoolLineOf } from '../../lib/courseWeeks';
import { missingHeadings } from '../../lib/coverage';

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
  // Studio tabs (handoff 2 / S-R / S-L): Compose is the writing flow below.
  const [tab, setTab] = useState<StudioTab>('compose');
  // This draft is a copy of a live week (S-L2 "Edit this week").
  const [editOfLive, setEditOfLive] = useState(false);
  // Server copy of the draft (S-R): saved a few seconds after each change.
  const serverSaveAt = useRef<string>('');
  const [course, setCourse] = useState('');
  const [week, setWeek] = useState('1');
  const [weeks, setWeeks] = useState<{ week: number; title: string }[]>([]);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [tags, setTags] = useState('');
  const [mode] = useState(MODES[0].id);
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
    | { kind: 'eoq'; qi: number }
    | { kind: 'diagram'; ti: number; si: number; bi: number }
    | { kind: 'callout'; ti: number; si: number; bi: number }
    | { kind: 'options'; ti: number; si: number; bi: number }
    | { kind: 'add'; ti: number; si: number; index: number }
    | { kind: 'sections' };
  // Delete block / question (6.4, 6.5): Undo for 10 seconds.
  const [undoLabel, setUndoLabel] = useState('Deleted');
  const pageUndo = useUndo<UnifyNote>((prev) => { setNote(prev); setValidation(null); });
  const withUndo = (label: string, prev: UnifyNote, next: UnifyNote) => {
    setNote(next);
    setValidation(null);
    setUndoLabel(label);
    pageUndo.markSaved(prev);
  };
  const [askingAi, setAskingAi] = useState(false);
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
  const [, setElapsedTick] = useState(0);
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
  // Weeks in the semester (profile, default 12). The catalog's own "weeks"
  // counts weeks already written, so it is never used as the total.
  const [semWeeks, setSemWeeks] = useState(12);
  // "LASU Engineering" for the week header (bug handoff, 26 Dec).
  const [schoolLine, setSchoolLine] = useState('');
  // Minimal compose flow (set A): select → paste → building → found → diagrams.
  const [sub, setSub] = useState<'select' | 'prompt' | 'paste' | 'photos' | 'building' | 'found' | 'diagrams' | 'manual' | 'problem'>('select');
  // Upload photos (handoff 3b): each page is read on its own as soon as it is
  // added, so one blurry photo never costs the others (ER1).
  const [pages, setPages] = useState<PhotoPage[]>([]);
  const pagesRef = useRef<PhotoPage[]>([]);
  pagesRef.current = pages;
  // Problem screens: ER1 (a page needs a new photo), ER2 (AI down, retry in
  // 2 min), ER3 (offline, resume when back online).
  const [problem, setProblem] = useState<null | { kind: 'page' } | { kind: 'busy'; retryAt: number } | { kind: 'offline' }>(null);
  const [, setProblemTick] = useState(0);
  const [fromPhotos, setFromPhotos] = useState(false);
  // Parts of a long week that failed twice: listed on Found with "Retry part N".
  const [failedParts, setFailedParts] = useState<FailedPartState[]>([]);
  // Owner decision (31 Dec): quiz answers the AI double-check flagged after the build.
  const [answerDoubts, setAnswerDoubts] = useState<AnswerDoubt[]>([]);
  const [retryingPart, setRetryingPart] = useState<number | null>(null);
  const [courseInfo, setCourseInfo] = useState<Record<string, { liveWeeks: number[]; matWeeks: number[]; matsIn: boolean }>>({});
  // Bug handoff (26 Dec): "0/1 live" counted weeks already written; a course
  // has the semester's weeks, and the week being written always fits.
  // Bug handoff (26 Dec): headings from the paste that the built note lost.
  const lostParts = useMemo(() => missingHeadings(raw, note), [raw, note]);
  const totalWeeksFor = (code: string) => {
    const k = code.trim().toUpperCase();
    const sel = k === course.trim().toUpperCase() ? Number(week) || 0 : 0;
    return courseTotalWeeks(semWeeks, ...(courseInfo[k]?.liveWeeks ?? []), sel);
  };
  const [fixing, setFixing] = useState(false);
  const [figBusy, setFigBusy] = useState<string | null>(null);
  // The prepared picture for the diagram being uploaded, shown meanwhile.
  const [figPreview, setFigPreview] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [method, setMethod] = useState<'ai' | 'manual' | 'external'>('ai');
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pasted, setPasted] = useState('');
  const [searchParams] = useSearchParams();
  // Draft persistence: refreshes, crashes and cold starts never eat a
  // note again. The whole compose state saves debounced; returning
  // restores it with a notice (explicit ?edit= links always win fresh).
  const [draftRestored, setDraftRestored] = useState(false);
  const draftWins = useRef(false);
  const [pendingStart, setPendingStart] = useState<{ course: string; week: string } | null>(null);

  // Restore a saved draft (this device's copy, or the server copy opened from
  // Studio > Review). Same shape either way.
  const applyDraftState = (d: Record<string, unknown>) => {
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
    if (Array.isArray(d.answerDoubts)) setAnswerDoubts((d.answerDoubts as AnswerDoubt[]).filter((x) => x && typeof x.question === 'string' && typeof x.reason === 'string'));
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
        } else {
          // Server-written drafts (a finished build) carry the note but no meta:
          // without it the found / diagrams / review screens have nothing to show.
          const c = typeof d.course === 'string' && d.course.trim() ? d.course.trim().toUpperCase() : synced.course;
          const w = Number(d.week) || synced.week;
          setMeta({ course: c, week: w, title: synced.title, subtitle: synced.subtitle });
        }
        if (d.step === 1 || d.step === 2) setStep(d.step);
        else setSub(d.method === 'manual' ? 'manual' : 'found');
      }
    }
  };

  useEffect(() => {
    if (searchParams.get('edit')) return;
    try {
      const rawSaved = localStorage.getItem('unify.studio.draft.v1');
      if (!rawSaved) return;
      const d = JSON.parse(rawSaved) as Record<string, unknown>;
      if (!d || typeof d !== 'object') return;
      // A week that was published is done, not an unfinished draft.
      if (d.step === 2) {
        localStorage.removeItem('unify.studio.draft.v1');
        return;
      }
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
      applyDraftState(d);
      // Only real work is "restored"; a saved course and week alone is not.
      if (hasWork) setDraftRestored(true);
    } catch {
      // corrupt draft: start clean
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        // Once a week is published (step 2) there is nothing left to save.
        if (step === 2 || (!course && !raw && !note && !title)) {
          localStorage.removeItem('unify.studio.draft.v1');
          return;
        }
        localStorage.setItem(
          'unify.studio.draft.v1',
          JSON.stringify({ course, week, title, subtitle, tags, raw: raw.slice(0, 60000), method, note, meta, step, keptChecks, reviewedTopics, reviewPage: review ? review.page : null, failedParts, answerDoubts })
        );
      } catch {
        // quota or private mode: session-only this time
      }
    }, 1000);
    return () => window.clearTimeout(t);
  }, [course, week, title, subtitle, tags, raw, method, note, meta, step, keptChecks, reviewedTopics, review, failedParts, answerDoubts]);

  // Server draft (handoff S-R): the same draft, saved for Studio > Review on
  // any device. Only a built week (or one building) goes up; pasted text
  // alone stays on this device until it is built.
  const draftStatus = (): StudioDraftStatus | null => {
    if (sub === 'building' && working) return 'building';
    if (!note) return null;
    const figs = deriveDiagrams(note);
    if (figs.some((f) => !f.hasFigure)) return 'needs_diagrams';
    const secs = deriveReviewSections(note);
    const allReady = secs.length > 0 && secs.every((x) => isSectionReady(x, keptChecks, reviewedTopics)) && isAssessmentReady(note, keptChecks);
    return allReady ? 'ready' : 'reviewing';
  };
  const serverDraft = () => {
    const code = course.trim().toUpperCase();
    const w = Number(week);
    const status = draftStatus();
    if (!code || !Number.isInteger(w) || w < 1 || !status || step === 2) return null;
    const figs = note ? deriveDiagrams(note) : [];
    const body = {
      title: (meta?.title || note?.title || title || '').slice(0, 300),
      status,
      editOfLive,
      sections: note?.topics.length || 0,
      diagramsTotal: figs.length,
      diagramsMissing: figs.filter((f) => !f.hasFigure).length,
      state: { course: code, week: String(w), title, subtitle, tags, raw: raw.slice(0, 60000), method, note, meta, step, keptChecks, reviewedTopics, reviewPage: review ? review.page : null, failedParts, answerDoubts, editOfLive },
    };
    return { code, w, status, body };
  };
  useEffect(() => {
    const d = serverDraft();
    if (!d) return;
    const { code, w, status, body } = d;
    const key = JSON.stringify(body);
    if (key === serverSaveAt.current) return;
    const t = window.setTimeout(() => {
      api.studioDraftSave(code, w, status === 'building' ? { status, title: body.title } : { ...body, clearBuild: true })
        .then(() => { serverSaveAt.current = key; })
        .catch(() => { /* this device keeps its copy; the next change tries again */ });
    }, 3000);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [course, week, title, subtitle, tags, raw, method, note, meta, step, keptChecks, reviewedTopics, review, failedParts, answerDoubts, editOfLive, sub, working]);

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
        const assigned = new Set((me?.courses || []).map((c) => (c || '').toUpperCase().trim()));
        // Bug handoff (26 Dec): a contributor sees only the courses an admin
        // assigned to them, also when their account has admin rights (an
        // admin contributor with nothing assigned still sees everything).
        const isContrib = role === 'contributor' && (!me?.isAdmin || assigned.size > 0);
        if (me?.profile?.semester_weeks) setSemWeeks(me.profile.semester_weeks);
        setSchoolLine(schoolLineOf(me?.profile?.university, me?.profile?.faculty));
        const scoped = isContrib
          ? list.filter((c) => assigned.has((c.code || '').toUpperCase().trim()))
          : list;
        setCatalog(scoped.map((c) => ({ code: c.code, title: c.title, staff: c.staff || [] })));
        // Design 2: the first course is picked when nothing else is.
        if (scoped.length) setCourse((prev) => prev || scoped[0].code);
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
        setEditOfLive(true);
        setReview({ page: 'overview' });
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

  // Shared poller for text conversion jobs: POST returns instantly, the
  // client polls for real part progress. Returns the finished payload.
  const pollConvertJob = async (jobId: string, total: number) => {
    // Smaller parts mean more of them (up to 14 after splits): allow 20 minutes.
    const deadline = Date.now() + 20 * 60000;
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
      // The "Converting part N of M" line must not outlive the build.
      setConvertHint('');
      return st;
    }
  };

  // Minimal build: pasted AI JSON imports instantly; anything else converts
  // as raw notes through the same job pipeline, then lands on Found.
  const buildFromPaste = async (fromText?: string) => {
    setError('');
    setConvertHint('');
    setCanRetryConvert(false);
    setWarnings([]);
    setFailedParts([]);
    setAnswerDoubts([]);
    setProblem(null);
    const text = (fromText ?? pasted).trim();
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
      // Matches the server: 9,000-character parts (notes-engine/src/lib/ai.ts).
      const estParts = Math.min(7, Math.max(1, Math.ceil(text.length / 9000)));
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
        // The server keeps the build with the draft, so leaving the page (or
        // the phone dying) never loses it: Studio > Review picks it up.
        saveToDraft: true,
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
      setAnswerDoubts(res.answerDoubts || []);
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
      const st = (err as { status?: number })?.status;
      if (!navigator.onLine || (!st && err instanceof TypeError)) {
        // ER3: no internet. The draft is on this phone; resume when back online.
        setProblem({ kind: 'offline' });
        setSub('problem');
      } else if ((st && (st === 429 || st >= 500)) || ecode === 'AI_BUSY' || ecode === 'RATE_LIMIT') {
        // ER2: the AI is busy or down. Retry by itself in 2 minutes.
        setProblem({ kind: 'busy', retryAt: Date.now() + 120000 });
        setSub('problem');
      } else {
        setSub('paste');
      }
    } finally {
      setWorking(false);
    }
  };

  // ---- Handoff 3b: read each page on its own (2 at a time) -------------
  const readQueue = useRef(0);
  const readPage = async (pg: PhotoPage) => {
    try {
      const img = await pageToJpeg(pg.file);
      const res = await api.transcribePhotos([img]);
      const ok = res.readable !== false && !!res.text?.trim();
      setPages((list) => list.map((p) => (p.id === pg.id ? { ...p, status: ok ? 'read' : 'blurry', text: ok ? res.text : '', reason: ok ? '' : res.reason || 'The page could not be read.' } : p)));
    } catch (e) {
      const st = (e as { status?: number })?.status;
      setPages((list) => list.map((p) => (p.id === pg.id ? { ...p, status: 'blurry', text: '', reason: st && st >= 500 ? 'Reading failed this time. Replace the photo or try again.' : describeError(e) } : p)));
    }
  };
  const pumpPages = () => {
    const waiting = pagesRef.current.filter((p) => p.status === 'reading' && !readStarted.current.has(p.id));
    for (const pg of waiting) {
      if (readQueue.current >= 2) break;
      readStarted.current.add(pg.id);
      readQueue.current++;
      void readPage(pg).finally(() => {
        readQueue.current--;
        window.setTimeout(pumpPages, 0);
      });
    }
  };
  const readStarted = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (pages.some((p) => p.status === 'reading' && !readStarted.current.has(p.id))) pumpPages();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages]);
  useEffect(() => () => { pagesRef.current.forEach((p) => URL.revokeObjectURL(p.url)); }, []);
  const newPage = (file: File): PhotoPage => ({ id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, file, url: URL.createObjectURL(file), status: 'reading', text: '', reason: '' });
  const addPages = (files: File[]) => {
    setError('');
    setPages((list) => {
      const room = Math.max(0, MAX_PAGES - list.length);
      if (files.length > room) setError(`Up to ${MAX_PAGES} pages a week. ${files.length - room} photo${files.length - room === 1 ? ' was' : 's were'} left out.`);
      return [...list, ...files.slice(0, room).map(newPage)];
    });
  };
  const replacePage = (id: string, file: File) => {
    setPages((list) => list.map((p) => {
      if (p.id !== id) return p;
      URL.revokeObjectURL(p.url);
      return { ...newPage(file), id: `${id}-r${Date.now()}` };
    }));
  };
  const removePage = (id: string) => {
    setPages((list) => {
      const gone = list.find((p) => p.id === id);
      if (gone) URL.revokeObjectURL(gone.url);
      return list.filter((p) => p.id !== id);
    });
  };
  const movePage = (from: number, to: number) => {
    setPages((list) => {
      if (from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
      const next = [...list];
      const [m] = next.splice(from, 1);
      next.splice(to, 0, m);
      return next;
    });
  };
  const pagesText = (list: PhotoPage[]) => list.filter((p) => p.status === 'read').map((p) => p.text.trim()).filter(Boolean).join('\n\n');
  const readMyPages = (skipBad = false) => {
    const list = pagesRef.current;
    if (!list.length) return;
    if (list.some((p) => p.status === 'reading')) return;
    if (!skipBad && list.some((p) => p.status === 'blurry')) {
      setProblem({ kind: 'page' });
      setSub('problem');
      return;
    }
    const text = pagesText(list);
    if (!text) {
      setError('No page could be read. Replace the photos with clearer ones.');
      setProblem(null);
      setSub('photos');
      return;
    }
    setFromPhotos(true);
    setPasted(text.slice(0, 300000));
    void buildFromPaste(text);
  };

  // ER2: try again by itself after 2 minutes. ER3: start again when back online.
  useEffect(() => {
    if (!problem || problem.kind !== 'busy') return;
    const tick = window.setInterval(() => setProblemTick((n) => n + 1), 1000);
    const wait = Math.max(0, problem.retryAt - Date.now());
    const t = window.setTimeout(() => { void buildFromPaste(); }, wait);
    return () => { window.clearInterval(tick); window.clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [problem]);
  useEffect(() => {
    if (!problem || problem.kind !== 'offline') return;
    const back = () => { void buildFromPaste(); };
    window.addEventListener('online', back);
    return () => window.removeEventListener('online', back);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [problem]);

  // ---- Studio > Review: open a saved draft ---------------------------
  const finishBuilt = (built: unknown, code: string, weekNum: number, extra?: { warnings?: string[]; failedParts?: FailedPartState[]; answerDoubts?: AnswerDoubt[] }) => {
    const n = normalizeNote(built);
    if (!n) return false;
    const { note: placed } = placeMarkers({ ...n, course: code, week: weekNum });
    setNote(placed);
    setMeta({ course: code, week: weekNum, title: placed.title, subtitle: placed.subtitle });
    setWarnings(extra?.warnings || []);
    setFailedParts(extra?.failedParts || []);
    setAnswerDoubts(extra?.answerDoubts || []);
    return true;
  };
  const openDraft = async (d: StudioDraft, act: DraftAction) => {
    setError('');
    try {
      const got = await api.studioDraft(d.course, d.week);
      const full = got.draft;
      if (!full) throw new Error('That draft is gone. It may have been published or deleted.');
      const state = (full.state && typeof full.state === 'object' ? full.state : {}) as Record<string, unknown>;
      reset();
      setPendingStart(null);
      applyDraftState({ ...state, course: d.course, week: String(d.week) });
      setCourse(d.course);
      setWeek(String(d.week));
      weekTouched.current = true;
      setEditOfLive(!!full.edit_of_live);
      setTab('compose');
      const b = full.build;
      // A note saved in the draft is newer than the build that made it.
      if (b && b.status === 'done' && b.result && !(state.note && typeof state.note === 'object')) {
        const r = b.result;
        if (finishBuilt(r.note, d.course, d.week, { warnings: r.warnings, failedParts: r.failedParts as FailedPartState[] | undefined, answerDoubts: r.answerDoubts })) {
          // The build is now in the draft itself; drop the copy.
          api.studioDraftSave(d.course, d.week, { clearBuild: true }).catch(() => { /* harmless */ });
        }
      } else if (b && b.status === 'error') {
        setError(b.error?.message || 'The build stopped. Build it again.');
        if (b.error?.hint) setConvertHint(b.error.hint);
        setSub('paste');
        return;
      } else if (full.status === 'building' && full.job_id) {
        setSub('building');
        setWorking(true);
        setWorkStart(Date.now());
        try {
          const res = await pollConvertJob(full.job_id, 1);
          finishBuilt(res.note, d.course, d.week, { warnings: res.warnings, failedParts: res.failedParts, answerDoubts: res.answerDoubts });
          setValidation(res.validation);
          setSub('found');
        } catch (e) {
          setError(describeError(e, 'conversion that'));
          setSub('paste');
        } finally {
          setWorking(false);
        }
        return;
      }
      if (act === 'rebuild') { setSub('paste'); return; }
      if (act === 'diagrams') { setStep(0); setSub('diagrams'); return; }
      if (act === 'progress') { setSub(full.status === 'building' ? 'building' : 'found'); return; }
      // review / publish: open the section-by-section review (decision 3).
      setStep(1);
      setReview({ page: 'overview' });
      if (act === 'publish') setGate(true);
    } catch (e) {
      setError(describeError(e, 'open that draft'));
      setTab('compose');
    }
  };

  // ---- Studio > Live > Edit this week: a copy; live stays until republish
  const editLiveWeek = async (code: string, w: number) => {
    if (!code) return;
    setError('');
    try {
      const data = await api.week(code, w);
      const loaded = normalizeNote(data.note_json);
      if (!loaded) throw new Error('Week has no readable content yet.');
      reset();
      setNote(loaded);
      setMeta({ course: data.course, week: data.week, title: data.title || loaded.title, subtitle: data.subtitle || '' });
      setCourse(data.course);
      setWeek(String(data.week));
      weekTouched.current = true;
      setMethod('manual');
      setEditOfLive(true);
      setStep(1);
      setReview({ page: 'overview' });
      setTab('compose');
    } catch (e) {
      toastError(describeError(e, 'open that week'));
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
      const up = await uploadDiagram(file, note.course || meta.course, note.week || meta.week, setFigPreview);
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
      setFigPreview(null);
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

  // Tap a block on a review page (handoff 5.1): the sheet for its kind; the
  // full editor for worked examples, tables and the rest.
  const openBlock = (ti: number, si: number, bi: number) => {
    if (!note) return;
    const b = getBlock(note, ti, si, bi);
    if (!b) return;
    if (b.type === 'paragraph' || b.type === 'bullets') setSheet({ kind: 'text', ti, si, bi });
    else if (b.type === 'formula') setSheet({ kind: 'formula', ti, si, bi });
    else if (b.type === 'diagram') setSheet({ kind: 'diagram', ti, si, bi });
    else if (b.type === 'insight' || b.type === 'analogy') setSheet({ kind: 'callout', ti, si, bi });
    else {
      setSheet(null);
      reviewReturn.current = review;
      setEditFocus((f) => ({ view: 'topics', ti, sec: 'details', n: (f?.n || 0) + 1 }));
      setReview(null);
      setEditing(true);
    }
  };

  // Rewrite one check question with the AI (Regenerate / Easier / Harder /
  // Different angle). si = -1 is the Section check; the context is the whole
  // section there, or the part for a Pulse check.
  const regenCheck = (ti: number, si: number, qi: number, direction: 'again' | 'easier' | 'harder' | 'angle' = 'again', after?: (q: MiniCheckQuestion) => void) => {
    if (!note || !meta || regenKey) return;
    const t = note.topics[ti];
    const q = getCheckQuestion(note, ti, si, qi);
    if (!t || !q) return;
    const context = si < 0
      ? JSON.stringify({ topic: t.title, sections: t.subtopics.map((ss) => ({ title: ss.title, content: ss.content })) })
      : JSON.stringify({ topic: t.title, section: t.subtopics[si]?.title, content: t.subtopics[si]?.content });
    setRegenKey(`c:${ti}:${si}:${qi}`);
    api.regenerateQuestion({ course: meta.course, week: Number(meta.week) || 1, topic: t.title, context: context.slice(0, 8000), question: q, direction })
      .then(({ question }) => {
        setNote((n) => n && setCheckQuestion(n, ti, si, qi, question));
        setValidation(null);
        after?.(question);
      })
      .catch((e) => toastError(describeError(e)))
      .finally(() => setRegenKey(null));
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
    // Handoff 24 Dec (owner decision 3): the section-by-section review is the
    // flow. Publish unlocks when every section and the assessment are Ready.
    reviewReturn.current = null;
    setReview({ page: 'overview' });
    setStudentView(false);
    setStep(1);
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

  // Handoff 5.0 "‹": save the draft where every device sees it, then open
  // Studio > Review. This phone's copy is cleared only once the save worked.
  const [exiting, setExiting] = useState(false);
  const exitToDrafts = async () => {
    if (exiting) return;
    const d = serverDraft();
    if (d) {
      setExiting(true);
      try {
        await api.studioDraftSave(d.code, d.w, { ...d.body, clearBuild: true });
        serverSaveAt.current = JSON.stringify(d.body);
      } catch (e) {
        toastError(`${describeError(e, 'save this draft')} It is still on this phone.`);
        return;
      } finally {
        setExiting(false);
      }
    }
    discardDraft();
    reset();
    setTab('review');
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
    setAnswerDoubts([]);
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

  return (
    <div style={{ maxWidth: 'var(--shell, 480px)', margin: '0 auto', padding: '20px 16px 100px' }}>
      {(tab !== 'compose' || (step === 0 && sub === 'select')) && (
        <div className="sh" style={{ marginBottom: 16 }}>
          <StudioTop tab={tab} onTab={(t) => { setError(''); setTab(t); }} />
          <CoursePicker
            courses={catalog.map((c) => ({ code: c.code, live: (courseInfo[c.code]?.liveWeeks ?? []).length, total: totalWeeksFor(c.code) }))}
            value={course}
            onPick={(code) => { setCourse(code); weekTouched.current = false; setError(''); }}
          />
          {catalog.length === 0 && (
            <label className="stmin-label">Course
              <input className="stmin-input" value={course} onChange={(e) => setCourse(e.target.value)} placeholder="Course code" />
            </label>
          )}
          {tab === 'review' && (
            <ReviewTab
              course={course}
              onOpen={(d, act) => void openDraft(d, act)}
              // The open week's own copy goes too, or saving it would bring the draft back.
              onDeleted={(c, w) => { if (c.replace(/\s+/g, '').toUpperCase() === course.replace(/\s+/g, '').toUpperCase() && String(w) === week) reset(); }}
            />
          )}
          {tab === 'live' && (
            <LiveTab
              course={course}
              totalWeeks={totalWeeksFor(course)}
              onEditLive={(w) => editLiveWeek(course.trim().toUpperCase(), w)}
              onChanged={() => setCourseInfo((prev) => { const n = { ...prev }; delete n[course.trim().toUpperCase()]; return n; })}
            />
          )}
        </div>
      )}

      {success && <Flash tone="success" message={success} onDismiss={() => setSuccess('')} />}
      {tab === 'compose' && draftRestored && (
        <div style={{ padding: 12, background: 'var(--u-good-tint)', border: '1px solid var(--u-good)', borderRadius: 12, fontSize: 13, color: 'var(--u-good)', display: 'flex', gap: 8, alignItems: 'center' }}>
          <span style={{ flex: 1 }}>Draft restored — right where you left it.</span>
          <button className="hit44" onClick={() => { discardDraft(); reset(); }} style={{ padding: '6px 14px', borderRadius: 9999, background: 'var(--surface)', border: '1px solid var(--border)', fontWeight: 700, fontSize: 12, color: 'var(--text2)' }}>
            Discard
          </button>
        </div>
      )}
      {tab === 'compose' && pendingStart && (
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
      {tab === 'compose' && convertHint && sub !== 'building' && (
        <div style={{ padding: 12, background: 'var(--u-warn-tint)', border: '1px solid #fde68a', borderRadius: 12, fontSize: 13, color: 'var(--u-warn-ink)' }}>
          {convertHint}
          {canRetryConvert && !working && (
            <div style={{ marginTop: 8 }}>
              <button onClick={() => void buildFromPaste()} style={{ padding: '8px 18px', borderRadius: 9999, background: 'var(--u-amber)', color: 'var(--u-black)', border: 'none', borderBottom: '3px solid #c69a1a', fontWeight: 800, fontSize: 13 }}>
                Retry conversion
              </button>
            </div>
          )}
        </div>
      )}
      {tab === 'compose' && warnings.length > 0 && (
        <div style={{ padding: 12, background: 'var(--u-warn-tint)', border: '1px solid #fde68a', borderRadius: 12, fontSize: 13, color: 'var(--u-warn-ink)' }}>
          <div style={{ fontWeight: 800, marginBottom: 4 }}>Review before publishing:</div>
          <ul style={{ paddingLeft: 18, margin: 0 }}>
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {tab === 'compose' && step === 0 && (
        <div className="stmin-wrap">
          {error && <div className="stmin-err" role="alert">{error}</div>}
          {sub === 'select' && (
            <div className="sh">
              <WeekPicker
                total={totalWeeksFor(course)}
                live={new Set(courseInfo[course.trim().toUpperCase()]?.liveWeeks ?? weeks.map((w) => w.week))}
                value={week}
                onChange={(w) => { weekTouched.current = true; setWeek(w); }}
              />
              <AddNotesOptions
                onCopy={() => { if (!course.trim()) { setError('Pick a course first.'); return; } setError(''); setSub('prompt'); }}
                onPaste={() => { if (!course.trim()) { setError('Pick a course first.'); return; } setError(''); setSub('paste'); }}
                onPhotos={() => { if (!course.trim()) { setError('Pick a course first.'); return; } setError(''); setSub('photos'); }}
              />
            </div>
          )}

          {sub === 'prompt' && (
            <PromptScreen
              copied={copied}
              onCopy={async () => {
                const text = contributorPrompt({ code: course.trim().toUpperCase(), title: catalog.find((c) => c.code.toUpperCase() === course.trim().toUpperCase())?.title }, week);
                try {
                  if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
                  await navigator.clipboard.writeText(text);
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 2500);
                } catch {
                  setError('Copy failed. Long-press the prompt to copy it yourself.');
                }
              }}
              onPaste={() => { setError(''); setSub('paste'); }}
              onPhotos={() => { setError(''); setSub('photos'); }}
              onBack={() => setSub('select')}
            />
          )}

          {sub === 'paste' && (
            <PasteScreen
              eyebrow={`${course.trim().toUpperCase() || 'COURSE'} · WEEK ${week || '–'}`}
              value={pasted}
              onChange={setPasted}
              onBuild={() => void buildFromPaste()}
              onBack={() => setSub('select')}
              fromPhotos={fromPhotos}
              busy={working}
            />
          )}

          {sub === 'photos' && (
            <PhotosScreen
              eyebrow={`${course.trim().toUpperCase() || 'COURSE'} · WEEK ${week || '–'}`}
              pages={pages}
              onAdd={addPages}
              onReplace={replacePage}
              onRemove={removePage}
              onMove={movePage}
              onRead={() => readMyPages()}
              onBack={() => setSub('select')}
            />
          )}

          {sub === 'problem' && problem?.kind === 'page' && (() => {
            const bad = pages.map((p, i) => ({ p, n: i + 1 })).filter((x) => x.p.status === 'blurry');
            const good = pages.map((p, i) => ({ p, n: i + 1 })).filter((x) => x.p.status === 'read');
            const first = bad[0];
            if (!first) return null;
            return (
              <ProblemScreen
                art="peeking"
                title={bad.length === 1 ? '1 page needs a new photo.' : `${bad.length} pages need a new photo.`}
                body={`Unify Learn read ${good.length} of ${pages.length} pages. Replace the page${bad.length === 1 ? '' : 's'} below and we’ll carry on from there.`}
                rows={[
                  ...bad.map((x) => ({ label: `Page ${x.n}`, tag: 'Blurry · replace', tone: 'bad' as const })),
                  ...(good.length ? [{ label: pageList(good.map((x) => x.n)), tag: 'Read', tone: 'good' as const }] : []),
                ]}
                primary={{ label: `Replace page ${first.n}`, onClick: () => { setProblem(null); setSub('photos'); } }}
                secondary={{
                  label: 'Skip it and continue',
                  onClick: () => {
                    // Skip the unreadable pages: build from the ones that were read.
                    setPages((list) => list.filter((p) => p.status !== 'blurry'));
                    pagesRef.current = pagesRef.current.filter((p) => p.status !== 'blurry');
                    readMyPages(true);
                  },
                }}
              />
            );
          })()}

          {sub === 'problem' && problem?.kind === 'busy' && (
            <ProblemScreen
              art="resting"
              title="Unify Learn can’t build notes right now."
              body="Our AI is busy or down. Your notes are saved, so nothing is lost."
              rows={[
                { label: 'Your draft', tag: 'Saved', tone: 'good' },
                {
                  label: 'We’ll retry',
                  tag: (() => {
                    const left = Math.max(0, Math.ceil((problem.retryAt - Date.now()) / 1000));
                    return left > 60 ? `Automatically in ${Math.ceil(left / 60)} min` : left > 0 ? `Automatically in ${left} s` : 'Trying now…';
                  })(),
                  tone: 'quiet',
                },
              ]}
              primary={{ label: 'Try again now', onClick: () => void buildFromPaste() }}
              secondary={{
                label: 'Leave and come back',
                onClick: () => {
                  // Park the pasted notes as a stopped draft so Studio > Review
                  // shows it (Build again picks up from here, on any device).
                  const code = course.trim().toUpperCase();
                  const w = Number(week);
                  setProblem(null);
                  setSub('paste');
                  if (code && Number.isInteger(w) && w >= 1 && pasted.trim()) {
                    api.studioDraftSave(code, w, { status: 'failed', title: title.trim() || `Week ${w}`, state: { course: code, week: String(w), title, subtitle, tags, raw: pasted.slice(0, 60000), method: 'external', step: 0 } })
                      .catch(() => { /* this phone still has it */ })
                      .finally(() => setTab('review'));
                  } else setTab('review');
                },
              }}
              link={{ label: 'Write it by hand while you wait', onClick: () => { setProblem(null); startManual(); } }}
            />
          )}

          {sub === 'problem' && problem?.kind === 'offline' && (
            <ProblemScreen
              art="peeking"
              title="You’re offline."
              body="Your draft is saved on this phone. Building needs the internet, so it will start again when you’re back online."
              rows={[
                { label: 'Draft', tag: 'Saved on this phone', tone: 'good' },
                { label: 'Building', tag: 'Waiting for connection', tone: 'warn' },
              ]}
              primary={{ label: 'Try again', onClick: () => { if (navigator.onLine) void buildFromPaste(); else toastError('Still offline. It will start by itself when you’re back online.'); } }}
              secondary={{ label: 'Back to Studio', onClick: () => { setProblem(null); setSub('select'); } }}
            />
          )}

          {sub === 'building' && (
            <BuildingScreen
              week={week}
              chars={(raw || pasted).length}
              done={convertProg?.done ?? 0}
              total={convertProg?.total ?? 1}
              onLeave={leaveWithDraft}
            />
          )}

          {sub === 'found' && note && meta && failedParts.some((f) => f.added === undefined) && (
            // A long week is built in parts; one that failed even after the
            // automatic second try is listed here so it can be retried alone.
            <div className="sh-card" role="alert" style={{ gap: 8, borderColor: 'var(--u-warn-ink)', marginBottom: 12 }}>
              <b style={{ fontSize: 16, lineHeight: '24px' }}>Part of the week is missing</b>
              <p className="sh-body12" style={{ margin: 0, color: 'var(--text2)' }}>
                {failedParts.filter((f) => f.added === undefined).length === 1 ? 'One part' : 'Some parts'} of your notes didn't convert, even after a second try. The rest is here. Retry just the missing part and its topics go back in place.
              </p>
              {failedParts.filter((f) => f.added === undefined).map((f) => (
                <button key={f.index} type="button" className="sh-btn sh-btn--white" style={{ minHeight: 48, justifyContent: 'space-between', gap: 8, padding: '0 16px' }} disabled={retryingPart !== null} onClick={() => void retryPart(f)}>
                  <span>Part {f.index} of {f.total}{f.reason ? ` · ${f.reason}` : ''}</span>
                  <span>{retryingPart === f.index ? 'Converting…' : `Retry part ${f.index}`}</span>
                </button>
              ))}
            </div>
          )}
          {sub === 'found' && note && meta && (
            <FoundScreen
              course={meta.course}
              week={meta.week}
              note={note}
              fixing={fixing}
              editor={fixing ? <NoteBuilder note={note} onChange={(n) => { setNote(n); setValidation(null); }} /> : null}
              onFixOne={() => setFixing(true)}
              onDoneFix={() => { setFixing(false); void revalidate(); }}
              onContinue={() => { if (deriveDiagrams(note).length) setSub('diagrams'); else void goReview(); }}
            />
          )}

          {sub === 'diagrams' && note && meta && (
            <DiagramsScreen
              course={meta.course}
              week={meta.week}
              figs={deriveDiagrams(note)}
              copied={copiedPrompt}
              onCopy={() => void copyDiagramPrompt()}
              onAddImage={(key, file) => void addDiagramImage(key, file)}
              busyKey={figBusy}
              busyPreview={figPreview}
              onContinue={() => void goReview()}
            />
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

      {tab === 'compose' && step === 1 && note && meta && review && !gate && (
        <div>
          <PagedReview
            note={{ ...note, course: note.course || meta.course, week: note.week || meta.week }}
            weekOf={totalWeeksFor(meta.course)}
            school={schoolLine}
            missingParts={lostParts}
            answerDoubts={answerDoubts}
            page={review.page}
            onPage={(p: ReviewPage) => setReview({ page: p })}
            onTimer={(m) => setNote((n) => n && { ...n, eoq: { ...n.eoq, timerMinutes: m } })}
            onExit={() => void exitToDrafts()}
            onClassic={() => { reviewReturn.current = review; setEditing(false); setReview(null); }}
            regenKey={regenKey}
            onRegenCheck={(ti, si, qi) => regenCheck(ti, si, qi)}
            onRegenEoq={(qi) => {
              const q = note.eoq.questions[qi];
              const asCheck = q && eoqAsCheck(q);
              if (!q || !asCheck || regenKey) return;
              const ref = String(q.topicRef || '').split('.')[0];
              const topics = note.topics.filter((t) => !ref || String(t.number) === ref);
              setRegenKey(`e:${qi}`);
              api.regenerateQuestion({
                course: meta.course, week: Number(meta.week) || 1, topic: topics.length === 1 ? topics[0].title : undefined,
                context: JSON.stringify(topics.map((t) => ({ topic: t.title, sections: t.subtopics.map((s) => ({ title: s.title, content: s.content })) }))).slice(0, 8000),
                question: asCheck,
              })
                .then(({ question }) => {
                  setNote((n) => n && { ...n, eoq: { ...n.eoq, questions: n.eoq.questions.map((qq, k) => (k === qi ? checkIntoEoq(qq, question) : qq)) } });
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
            onTapBlock={openBlock}
            onHoldBlock={(ti, si, bi) => setSheet({ kind: 'options', ti, si, bi })}
            onOpenSections={() => setSheet({ kind: 'sections' })}
            onAddBlock={(ti, si, index) => setSheet({ kind: 'add', ti, si, index })}
            onEditEoq={(qi) => setSheet({ kind: 'eoq', qi })}
            onPublish={() => setGate(true)}
            publishing={publishing}
            addingKey={addingKey}
            onKeepMany={(keys) => setKeptChecks((k) => ({ ...k, ...Object.fromEntries(keys.map((key) => [key, true])) }))}
            onAddCheck={(ti, ai) => {
              const t = note.topics[ti];
              if (!t || addingKey) return;
              // New questions go into the Section check (handoff: 5 per section).
              const si = SECTION_CHECK;
              const qi = t.pulseCheck?.questions.length || 0;
              const blank: MiniCheckQuestion = { type: 'mcq', question: '', options: ['', '', '', ''], correctIndex: 0 };
              if (!ai) {
                setNote((n) => n && addCheckQuestion(n, ti, si, blank));
                setValidation(null);
                setSheet({ kind: 'question', ti, si, qi });
                return;
              }
              setAddingKey(`c:${ti}`);
              api.regenerateQuestion({
                course: meta.course, week: Number(meta.week) || 1, topic: t.title,
                context: JSON.stringify({ topic: t.title, sections: t.subtopics.map((ss) => ({ title: ss.title, content: ss.content })) }).slice(0, 8000),
                question: blank,
              })
                .then(({ question }) => { setNote((n) => n && addCheckQuestion(n, ti, si, question)); setValidation(null); })
                .catch((e) => toastError(describeError(e)))
                .finally(() => setAddingKey(null));
            }}
            onAddEoq={(ai) => {
              if (addingKey) return;
              const nextNo = (note.eoq.questions.reduce((m, q) => Math.max(m, q.number || 0), 0) || 0) + 1;
              if (!ai) {
                const qi = note.eoq.questions.length;
                setNote((n) => n && { ...n, eoq: { ...n.eoq, questions: [...n.eoq.questions, { number: nextNo, type: 'mcq', question: '', options: ['', '', '', ''], correct: 'A', feedback: { correct: '', wrong: '' } }] } });
                setValidation(null);
                setSheet({ kind: 'eoq', qi });
                return;
              }
              setAddingKey('e');
              api.regenerateQuestion({
                course: meta.course, week: Number(meta.week) || 1,
                context: JSON.stringify(note.topics.map((t) => ({ topic: t.title, sections: t.subtopics.map((ss) => ({ title: ss.title, content: ss.content })) }))).slice(0, 8000),
                question: { type: 'mcq', question: '', options: ['', '', '', ''], correctIndex: 0 },
              })
                .then(({ question }) => {
                  // EOQ multiple choice stores the right answer as a letter (the quiz grades by it).
                  const add = question.type === 'mcq' || question.type === 'fitb'
                    ? checkIntoEoq({ number: nextNo, type: 'mcq', question: '', feedback: { correct: '', wrong: '' } }, question)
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

      {tab === 'compose' && step === 1 && note && meta && gate && (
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

      {tab === 'compose' && step === 1 && note && meta && review && sheet && (() => {
        const close = () => setSheet(null);
        const source: SourceDoc | null = (raw || pasted || pages.length)
          ? { pasted: raw || pasted, pages: pages.filter((p) => p.status === 'read').map((p, i, a) => ({ n: i + 1, of: a.length, text: p.text, url: p.url })) }
          : null;
        const secOf = (ti: number) => `Section ${ti + 1}`;
        const partOf = (ti: number, si: number) => note.topics[ti]?.subtopics[si]?.number || '';
        if (sheet.kind === 'sections') {
          return (
            <SectionsPage
              note={note}
              onSave={(n) => { setNote(n); setValidation(null); close(); setReview({ page: 'overview' }); }}
              onCancel={close}
            />
          );
        }
        if (sheet.kind === 'add') {
          const { ti, si, index } = sheet;
          const content = note.topics[ti]?.subtopics[si]?.content || [];
          const nameOf = (b?: ContentBlockT) => (b ? blockName(b) : '');
          const before = nameOf(content[index - 1]);
          const after = nameOf(content[index]);
          const between = before && after ? `between ${before} and ${after}` : before ? `after ${before}` : after ? `before ${after}` : 'in an empty part';
          const t = note.topics[ti];
          return (
            <AddBlockSheet
              where={`${secOf(ti)} · ${partOf(ti, si)} · ${between}`}
              example={`Add a worked example for ${partOf(ti, si)} from the lecturer’s note`}
              asking={askingAi}
              onPick={(k: AddKind) => {
                const b = blankBlock(k);
                const next = insertBlock(note, ti, si, index, b);
                setNote(next);
                setValidation(null);
                if (k === 'diagram') setSheet({ kind: 'diagram', ti, si, bi: index });
                else if (k === 'formula') setSheet({ kind: 'formula', ti, si, bi: index });
                else if (k === 'definition' || k === 'note') setSheet({ kind: 'callout', ti, si, bi: index });
                else if (k === 'paragraph' || k === 'bullets') setSheet({ kind: 'text', ti, si, bi: index });
                else {
                  // Worked example and table: dropped in empty, filled in the full editor.
                  close();
                  reviewReturn.current = review;
                  setEditFocus((f) => ({ view: 'topics', ti, sec: 'details', n: (f?.n || 0) + 1 }));
                  setReview(null);
                  setEditing(true);
                }
              }}
              onAsk={(instruction) => {
                if (!t || askingAi) return;
                setAskingAi(true);
                const ctx = JSON.stringify({ section: t.title, parts: t.subtopics.map((x) => ({ number: x.number, title: x.title, content: x.content })) });
                api.askAiBlock({ course: meta.course, week: Number(meta.week) || 1, topic: t.title, context: `${ctx}\n\nLECTURER NOTES:\n${(raw || pasted).slice(0, 6000)}`.slice(0, 12000), instruction })
                  .then(({ block }) => {
                    const prev = note;
                    const next = insertBlock(prev, ti, si, index, block);
                    close();
                    withUndo('AI block added — check it', prev, next);
                  })
                  .catch((e) => toastError(describeError(e)))
                  .finally(() => setAskingAi(false));
              }}
              onCancel={close}
            />
          );
        }
        if (sheet.kind === 'question') {
          const { ti, si, qi } = sheet;
          const q = getCheckQuestion(note, ti, si, qi);
          if (!q) return null;
          const isSection = si < 0;
          return (
            <QuestionSheet
              initial={draftFromCheck(q)}
              kinds={isSection ? ['mcq', 'fitb'] : ['mcq', 'fitb', 'reveal']}
              where={isSection ? `${secOf(ti)} check · question ${qi + 1}` : `${partOf(ti, si)} pulse check · question ${qi + 1}`}
              writtenByAi
              onSave={(d) => { setNote(setCheckQuestion(note, ti, si, qi, checkFromDraft(d))); setValidation(null); }}
              onDelete={() => { const prev = note; close(); withUndo('Question deleted', prev, deleteCheckQuestion(prev, ti, si, qi)); }}
              onRegenerate={(dir: RegenDirection, d) => new Promise((resolve) => {
                const t = note.topics[ti];
                if (!t) return resolve(null);
                const context = isSection
                  ? JSON.stringify({ topic: t.title, sections: t.subtopics.map((x) => ({ title: x.title, content: x.content })) })
                  : JSON.stringify({ topic: t.title, section: t.subtopics[si]?.title, content: t.subtopics[si]?.content });
                api.regenerateQuestion({ course: meta.course, week: Number(meta.week) || 1, topic: t.title, context: context.slice(0, 8000), question: checkFromDraft(d), direction: dir })
                  .then(({ question }) => resolve(draftFromCheck(question)))
                  .catch((e) => { toastError(describeError(e)); resolve(null); });
              })}
              onCancel={close}
            />
          );
        }
        if (sheet.kind === 'eoq') {
          const { qi } = sheet;
          const q = note.eoq.questions[qi];
          if (!q) return null;
          const ref = String(q.topicRef || '').split('.')[0];
          const topics = note.topics.filter((t) => !ref || String(t.number) === ref);
          return (
            <QuestionSheet
              initial={draftFromEoq(q)}
              kinds={['mcq', 'fitb', 'number', 'maths', 'reveal']}
              where={`Week assessment · question ${qi + 1}${ref ? ` · Section ${ref}` : ''}`}
              writtenByAi
              onSave={(d) => { setNote((n) => n && { ...n, eoq: { ...n.eoq, questions: n.eoq.questions.map((x, k) => (k === qi ? eoqFromDraft(d, x) : x)) } }); setValidation(null); }}
              onDelete={() => {
                const prev = note;
                close();
                withUndo('Question deleted', prev, { ...prev, eoq: { ...prev.eoq, questions: prev.eoq.questions.filter((_, k) => k !== qi).map((x, i) => ({ ...x, number: i + 1 })) } });
              }}
              onRegenerate={(dir: RegenDirection, d) => new Promise((resolve) => {
                const asCheck = eoqAsCheck(eoqFromDraft(d, q));
                if (!asCheck) return resolve(null);
                api.regenerateQuestion({
                  course: meta.course, week: Number(meta.week) || 1, topic: topics.length === 1 ? topics[0].title : undefined,
                  context: JSON.stringify(topics.map((t) => ({ topic: t.title, sections: t.subtopics.map((x) => ({ title: x.title, content: x.content })) }))).slice(0, 8000),
                  question: asCheck, direction: dir,
                })
                  .then(({ question }) => resolve(draftFromEoq(checkIntoEoq(eoqFromDraft(d, q), question))))
                  .catch((e) => { toastError(describeError(e)); resolve(null); });
              })}
              onCancel={close}
            />
          );
        }
        const { ti, si, bi } = sheet;
        const b = getBlock(note, ti, si, bi);
        if (!b) return null;
        const where = `${secOf(ti)} · ${partOf(ti, si)}`;
        if (sheet.kind === 'options') {
          const content = note.topics[ti]?.subtopics[si]?.content || [];
          const callout = b.type === 'insight' || b.type === 'analogy';
          const textish = b.type === 'paragraph' || b.type === 'bullets';
          const types = callout
            ? [{ id: 'definition', label: 'Definition' }, { id: 'note', label: 'Take note' }, { id: 'analogy', label: 'Analogy' }, { id: 'paragraph', label: 'Paragraph' }]
            : textish
              ? [{ id: 'paragraph', label: 'Paragraph' }, { id: 'bullets', label: 'List' }, { id: 'definition', label: 'Definition' }, { id: 'note', label: 'Take note' }]
              : [];
          const label = b.type === 'insight'
            ? (b.kind === 'definition' ? 'definition box' : `“${b.label?.trim() || (b.kind === 'note' ? 'Take note' : 'Key insight')}” box`)
            : BLOCK_LABEL[b.type].toLowerCase();
          const textOf = (x: ContentBlockT): string =>
            x.type === 'bullets' ? x.items.join('\n') : 'text' in x && typeof x.text === 'string' ? x.text : '';
          return (
            <BlockOptionsSheet
              where={`${where} · ${label}`}
              canUp={bi > 0}
              canDown={bi < content.length - 1}
              types={types.filter((t) => !(t.id === b.type || (b.type === 'insight' && t.id === (b.kind || 'note'))))}
              sections={note.topics.map((t, x) => ({ ti: x, label: secOf(x) })).filter((x) => x.ti !== ti && (note.topics[x.ti]?.subtopics.length || 0) > 0)}
              onAction={(a: BlockAction) => {
                if (a === 'edit') { openBlock(ti, si, bi); return; }
                if (a === 'add') { setSheet({ kind: 'add', ti, si, index: bi + 1 }); return; }
                if (a === 'delete') { const prev = note; close(); withUndo('Block deleted', prev, removeBlock(prev, ti, si, bi)); return; }
                if (a === 'duplicate') { setNote(duplicateBlock(note, ti, si, bi)); setValidation(null); close(); return; }
                setNote(moveBlock(note, ti, si, bi, a === 'up' ? -1 : 1));
                setValidation(null);
                close();
              }}
              onChangeType={(id) => {
                const text = textOf(b).trim();
                const html = text.split('\n').filter(Boolean);
                const nb: ContentBlockT =
                  id === 'paragraph' ? { type: 'paragraph', text: html.join('<br>') }
                    : id === 'bullets' ? { type: 'bullets', items: html.length ? html : [''] }
                      : id === 'analogy' ? { type: 'analogy', text }
                        : id === 'definition' ? { type: 'insight', kind: 'definition', text, ...(b.type === 'insight' && b.label ? { label: b.label } : {}) }
                          : { type: 'insight', kind: 'note', label: b.type === 'insight' && b.kind === 'note' && b.label ? b.label : 'Take note', text };
                setNote(setBlock(note, ti, si, bi, nb));
                setValidation(null);
                close();
              }}
              onUndo={pageUndo.saved ? () => { pageUndo.undo(); close(); } : null}
              onMoveTo={(toTi) => {
                const prev = note;
                close();
                withUndo(`Moved to ${secOf(toTi)}`, prev, moveBlockToSection(prev, ti, si, bi, toTi));
              }}
              onCancel={close}
            />
          );
        }
        if (sheet.kind === 'diagram' && b.type === 'diagram') {
          const t = note.topics[ti];
          let n = 0;
          t?.subtopics.forEach((x, y) => x.content.forEach((c, z) => { if (c.type === 'diagram' && (y < si || (y === si && z <= bi))) n += 1; }));
          const fig = deriveDiagrams(note).find((f) => f.key === `${ti}:${si}:${bi}`);
          return (
            <FigurePage
              figLabel={`Fig ${t?.number ?? ti + 1}.${n}`}
              where={where}
              caption={b.caption}
              description={b.description}
              imageUrl={fig?.imageUrl ?? b.imageRef}
              course={meta.course}
              week={meta.week}
              onSave={({ caption, description, imageUrl }) => {
                setNote(setBlock(note, ti, si, bi, { ...b, caption, description, imageRef: imageUrl, mode: 'image' }));
                setValidation(null);
                close();
              }}
              onCancel={close}
            />
          );
        }
        if (sheet.kind === 'formula' && b.type === 'formula') {
          return (
            <FormulaSheet
              block={b}
              symbols={symbolsAfter(note, ti, si, bi)}
              where={where}
              source={source}
              onSave={(nb, symbols) => { setNote(setFormulaWithSymbols(note, ti, si, bi, nb, symbols)); setValidation(null); }}
              onCancel={close}
            />
          );
        }
        if (sheet.kind === 'callout' && (b.type === 'insight' || b.type === 'analogy')) {
          return (
            <CalloutSheet
              block={b}
              where={where}
              source={source}
              onSave={(nb) => { setNote(setBlock(note, ti, si, bi, nb)); setValidation(null); }}
              onCancel={close}
            />
          );
        }
        if (sheet.kind === 'text' && (b.type === 'paragraph' || b.type === 'bullets')) {
          return (
            <TextSheet
              block={b}
              where={where}
              source={source}
              onSave={(nb) => { setNote(setBlock(note, ti, si, bi, nb)); setValidation(null); }}
              onInsertFormula={() => { setNote(insertBlock(note, ti, si, bi + 1, blankBlock('formula'))); setSheet({ kind: 'formula', ti, si, bi: bi + 1 }); }}
              onCancel={close}
            />
          );
        }
        return null;
      })()}

      {tab === 'compose' && step === 1 && note && review && pageUndo.saved && (
        <div className="ed-undo-float"><UndoBar label={undoLabel} left={pageUndo.saved.left} onUndo={pageUndo.undo} /></div>
      )}

      {tab === 'compose' && step === 1 && note && meta && !review && (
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

      {tab === 'compose' && step === 2 && (
        <div className="sh" style={{ textAlign: 'center', paddingTop: 8 }}>
          <img src="/boxboy/handoff-thumbs-up.webp" alt="" width={137} height={170} style={{ alignSelf: 'center', objectFit: 'contain' }} />
          <h1 className="sh-h1">Week {meta?.week ?? week} is live.</h1>
          <p className="sh-lead" style={{ fontWeight: 500 }}>{liveAudience ? `${liveAudience} can read ${meta?.course || course}, Week ${meta?.week ?? week} now.` : `Students taking ${meta?.course || course} can read it now.`}</p>
          {liveCheck && !liveCheck.checked && (
            <div className="sh-clock">
              <Clock size={24} aria-hidden="true" />
              <span>A yellow clock stays on the note until the lecturer checks it. Students can already read it.</span>
            </div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginTop: 24 }}>
            {(() => {
              // C06 "Next up": the next week of this course nobody has published yet.
              const done = new Set([...weeks.map((w) => w.week), Number(meta?.week ?? week)]);
              const c = meta?.course || course;
              // Only weeks inside the semester: never "Write Week 13" on a 12-week course.
              const next = Array.from({ length: totalWeeksFor(c) }, (_, i) => i + 1).find((n) => !done.has(n));
              if (!next || !c) return null;
              return (
                <button type="button" className="sh-btn sh-btn--yellow" style={{ minHeight: 56, borderRadius: 20 }} onClick={() => { reset(); setCourse(c); setWeek(String(next)); }}>
                  Write Week {next} <ArrowRight size={18} aria-hidden="true" />
                </button>
              );
            })()}
            <button type="button" className="sh-btn sh-btn--white sh-btn--shadow" onClick={() => { if (meta?.course && meta?.week) navigate(`${ROUTES.week(meta.course, meta.week)}?preview=1`); }}>
              <Eye size={18} aria-hidden="true" /> See it as a student
            </button>
            <button type="button" className="sh-btn sh-btn--white sh-btn--shadow" onClick={() => { reset(); setTab('live'); }}>
              Back to Studio
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
