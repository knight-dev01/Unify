import { ReaderSkeleton } from '../../components/Skeletons';
import { useEffect, useRef, useState } from 'react';
import { markCourseSeen } from '../../lib/courseSeen';
import { Link, useParams, useNavigate, Navigate, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Check, Download, ArrowUp, Share2, Lock, Flag, Clock, BadgeCheck } from 'lucide-react';
import ReportSheet from '../../components/ReportSheet';
import { api, type TopicMeta } from '../../lib/api';
import { log } from '../../lib/log';
import type { UnifyNote, Topic } from '../../types/note';
import { TopicSlice } from '../../components/TopicSlice';
import { MathPlain } from '../../components/MathText';
import EoqQuiz from '../../components/EoqQuiz';
import { ReadAloud } from '../../components/ReadAloud';
import { ShareModal } from '../../components/ShareModal';
import { XP_GATES, meetsXpGate } from '../../lib/xp';
import { goBack } from '../../lib/navHistory';
import PracticeGames from '../../components/PracticeGames';
import { saveWeekOffline, isWeekSaved } from '../../lib/offline';
import { useProgress } from '../../hooks/useProgress';
import { BoxBoy } from '../../components/redesign/brand';
import ErrorState from '../../components/ErrorState';
import Loading from '../../components/Loading';
import { useNotesQuit } from '../../lib/notesQuit';

export default function LearnPage() {
  const { courseCode = '', week: weekParam } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const weekNum = Number(weekParam) || 1;
  useEffect(() => { if (courseCode.trim()) markCourseSeen(courseCode.trim()); }, [courseCode]);
  // "CVE214" → "CVE 214": course codes are stored with a space, so a typed or
  // shared link without one would otherwise fail to load.
  const unspaced = /^([A-Za-z]{2,5})(\d{3}[A-Za-z]?)$/.exec(courseCode.trim());
  useEffect(() => {
    if (unspaced) {
      const qs = searchParams.toString();
      navigate(`/learn/${encodeURIComponent(`${unspaced[1].toUpperCase()} ${unspaced[2]}`)}/week/${weekNum}${qs ? `?${qs}` : ''}`, { replace: true });
    }
  }, [unspaced?.[0]]); // eslint-disable-line react-hooks/exhaustive-deps
  const [note, setNote] = useState<UnifyNote | null>(null);
  const [topicMeta, setTopicMeta] = useState<TopicMeta[]>([]);
  const [authors, setAuthors] = useState<{ name: string; avatar: string }[]>([]);
  // Has a lecturer checked this week since its last edit? (yellow clock until then)
  const [lecturerCheck, setLecturerCheck] = useState<{ checked: boolean; by: string; at: string } | null>(null);
  // Older-version views: "lecture::topic" -> Topic payload + viewed version.
  const [overrides, setOverrides] = useState<Record<string, Topic>>({});
  const [viewed, setViewed] = useState<Record<string, number>>({});
  const [loadingVersion, setLoadingVersion] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  // Who's reading (for the preview-aware back target below).
  const [viewer, setViewer] = useState<{ isAdmin: boolean; role: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  // React Router already URL-decodes params — never decode again here.
  const { toggle, isDone, doneCount } = useProgress((courseCode || '').trim().toUpperCase(), weekNum);
  // Celebration burst on fresh completions (never on previews, never for
  // progress that was already banked before this visit).
  const [burst, setBurst] = useState<{ k: number; label: string; sub: string } | null>(null);
  const firstCount = useRef(true);
  const [tab, setTab] = useState(0);
  // BUG-009: a week is Lecture 1/2/3, each with its own numbered topics.
  // The reader switches lectures without reload (?c= param); tabs are
  // per-lecture, the EOQ quiz closes the final lecture.
  const [lecture, setLecture] = useState(() => {
    const c = Number(new URLSearchParams(window.location.search).get('c')) || 1;
    return Math.min(Math.max(c, 1), 3);
  });
  // Lifetime XP drives XP-gated perks (PDF unlocks at 300 XP). Null =
  // unknown (never 0-by-default — a failed fetch must not fake-lock).
  // Retries + refocus refetch keep it truthful; XP only grows.
  const [myXp, setMyXp] = useState<number | null>(null);
  // Focus + zoom are retained per device (localStorage stores) — switching
  // notes keeps both exactly as the reader left them. The layout only
  // hides the chrome bars on reader routes, so neither ever leaks onto
  // dashboard/studio/etc.
  useEffect(() => {
    let cancelled = false;
    let tries = 0;
    const load = () => {
      api
        .stats()
        .then((s) => {
          if (!cancelled) setMyXp(s.xp || 0);
        })
        .catch(() => {
          tries += 1;
          if (!cancelled && tries < 4) window.setTimeout(() => !cancelled && load(), 2500 * tries);
        });
    };
    load();
    const onFocus = () => {
      tries = 0;
      load();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', onFocus);
    };
  }, []);
  // Next / a topic tab / return-to-top land on the topic head: the Topic 1 ·
  // Topic 2 tabs with the topic's title right under them (not the week's big
  // hero above). With a single topic there are no tabs: the topic itself.
  const topicTopRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const [showTop, setShowTop] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [reporting, setReporting] = useState(false);
  // Offline-first: this week saved into Cache Storage opens with zero
  // network (bus, dead hostel wifi). Marker mirrors the cached payload.
  const [savedOff, setSavedOff] = useState(false);
  const [savingOff, setSavingOff] = useState(false);
  const scrollToTopicTop = () => {
    // Wait for the new topic to render, then measure (measuring first used the
    // old topic's layout).
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const el = headerRef.current || topicTopRef.current;
        const top = el ? el.getBoundingClientRect().top + window.scrollY - 70 : 0;
        try {
          window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
        } catch {
          window.scrollTo(0, Math.max(0, top));
        }
      })
    );
  };
  useEffect(() => {
    const onScroll = () => setShowTop(window.scrollY > 600);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  const topics = note?.topics ?? [];
  // Flatten Lecture 1/2/3 → week-level: always treat as single lecture
  const lectures = [1];
  const selLecture = 1;
  const lastLecture = 1;
  const classTopics = topics; // all topics for the week
  const hasQuiz = (note?.eoq?.questions?.length || 0) > 0;
  const tabCount = classTopics.length + (hasQuiz ? 1 : 0);

  useEffect(() => {
    if (!note) return;
    const c = Number(searchParams.get('c')) || 0;
    if (c && lectures.includes(c) && c !== lecture) setLecture(c);
    const t = Math.min(Math.max(Number(searchParams.get('t')) || 0, 0), Math.max(tabCount - 1, 0));
    setTab((cur) => (cur === t ? cur : t));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note, searchParams, tabCount]);

  const previewMode = searchParams.get('preview') === '1';
  // Learning actions (complete buttons, XP bursts) are students-only.
  // Authors/admins read without recording anything.
  const nonLearner = !!viewer && viewer.role !== 'student';
  useEffect(() => {
    // Skip the initial server load (banked progress must never celebrate).
    if (firstCount.current) {
      firstCount.current = false;
      return;
    }
    if (previewMode || nonLearner || topics.length === 0) return;
    if (doneCount >= topics.length) {
      setBurst({ k: Date.now(), label: 'Week complete!', sub: `${topics.length} topics done` });
    } else {
      setBurst({ k: Date.now(), label: '+10 XP', sub: 'Topic complete' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doneCount]);

  useEffect(() => {
    async function load() {
      setLoading(true);
      const code = (courseCode || '').trim();
      if (!courseCode) {
        setLoadError('No course selected. Pick one from Courses.');
        setLoading(false);
        return;
      }
      try {
        // Week + profile load in parallel: a flaky profile check (cold
        // start) must never hide the week. The enrolled-only gate applies
        // only when the check succeeds (authors in ?preview=1 pass through).
        const previewMode = searchParams.get('preview') === '1';
        const [me, data] = await Promise.all([
          api.me().catch(() => null),
          api.week(code, weekNum),
        ]);
        if (me) setViewer({ isAdmin: !!me.isAdmin, role: me.profile?.role || 'student' });
        if (me && !previewMode) {
          const role = me.profile?.role || 'student';
          const enrolled = (me.courses || []).map((c) => c.toUpperCase().trim()).includes(code.toUpperCase());
          // Admins (role or flag) read every week without enrolling.
          if ((role === 'student' || !role) && !enrolled && !me.isAdmin) {
            setBlocked(true);
            setLoading(false);
            return;
          }
        }
        const note = data.note_json as UnifyNote;
        const valid = note && Array.isArray(note.topics) ? note : null;
        setNote(valid);
        // Opening a week to read is engagement: heartbeat for the streak.
        void api.pingDaily();
        setTopicMeta(data.topicMeta || []);
        setAuthors(data.authors || []);
        setLecturerCheck(data.lecturerCheck || null);
        setSavedOff(isWeekSaved(code, weekNum));
        setOverrides({});
        setViewed({});
        // Track the live position for the dashboard Resume card
        // (previews never pollute it).
        if (valid && !previewMode) {
          const c0 = Math.min(Math.max(Number(searchParams.get('c')) || 0, 0), 3) || 1;
          const inClass = valid.topics.filter((t) => (t.lecture || 1) === c0);
          const list = inClass.length > 0 ? inClass : valid.topics;
          const count = list.length + ((valid.eoq?.questions?.length || 0) > 0 ? 1 : 0);
          const t0 = Math.min(Math.max(Number(searchParams.get('t')) || 0, 0), Math.max(count - 1, 0));
          api.resume(data.course, weekNum, t0, c0).catch(() => {});
        }
      } catch {
        setLoadError("Couldn't load this week. Check your connection and retry.");
      } finally {
        setLoading(false);
      }
    }
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseCode, weekNum]);

  // Leaving a topic midway asks first; coming back says where they left off.
  const readingTopic = tab < classTopics.length ? classTopics[tab] : undefined;
  // Started = scrolled well into this topic once (stays on if they scroll back up).
  const [startedTopic, setStartedTopic] = useState<number | null>(null);
  useEffect(() => { if (showTop && readingTopic) setStartedTopic(readingTopic.number); }, [showTop, readingTopic]);
  const midway = !previewMode && !nonLearner && !!readingTopic && startedTopic === readingTopic.number && !isDone(weekNum, readingTopic.number, selLecture);
  const [notesLeavePrompt, leftTopic, clearLeft] = useNotesQuit(courseCode, weekNum, readingTopic?.number, midway);
  useEffect(() => {
    if (leftTopic && isDone(weekNum, leftTopic, selLecture)) clearLeft();
  }, [leftTopic, isDone, weekNum, selLecture, clearLeft]);

  if (loading) return <ReaderSkeleton />;
  if (!courseCode) {
    // Unreachable via router links — redirect to courses instead of stranding.
    log.warn('route', `week with empty course (url=${window.location.href})`);
    return <Navigate to="/courses" replace />;
  }
  if (loadError)
    return (
      <ErrorState
        title={`Couldn't load Week ${weekNum}`}
        message={loadError}
      />
    );
  if (blocked)
    return (
      <div style={{ padding: 40, textAlign: 'center', color: 'var(--text2)', maxWidth: 'var(--shell, 480px)', margin: '0 auto' }}>
        <BoxBoy pose="readingStanding" width={72} />
        <h1 style={{ fontFamily: 'var(--fd)', fontWeight: 800, fontSize: 20, color: 'var(--text)', marginTop: 12 }}>{courseCode} isn't on your list yet</h1>
        <p style={{ fontSize: 14, margin: '8px 0 20px' }}>Add it to open its weeks, topics and quizzes. It takes a second.</p>
        <button
          onClick={async () => {
            setEnrolling(true);
            try {
              await api.enroll((courseCode || '').trim(), true);
            } catch {
              // reload surfaces the error state either way
            }
            window.location.reload();
          }}
          disabled={enrolling}
          style={{ padding: '12px 28px', borderRadius: 9999, background: 'var(--u-amber)', color: 'var(--u-black)', border: 'none', borderBottom: '4px solid #c69a1a', fontWeight: 800, fontSize: 14, opacity: enrolling ? 0.6 : 1 }}
        >
          {enrolling ? 'Adding…' : 'Add course and continue'}
        </button>
        <div style={{ marginTop: 12 }}>
          <button onClick={() => navigate('/courses/find')} style={{ background: 'none', border: 'none', color: 'var(--u-good)', fontWeight: 700, fontSize: 13 }}>
            or find other courses
          </button>
        </div>
      </div>
    );
  if (!note)
    return (
      <div style={{ padding: 40, textAlign: 'center', color: 'var(--text2)' }}>
        <BoxBoy pose="readingStanding" width={72} />
        <div style={{ marginTop: 12 }}>No content for {courseCode} Week {weekNum} yet.</div>
      </div>
    );

  const preview = searchParams.get('preview') === '1';
  // Preview landings (admin/author browsing) go back to their hub, never
  // to the student course page.
  const backTo =
    preview && viewer
      ? viewer.isAdmin
        ? '/admin/content'
        : viewer.role === 'lecturer' || viewer.role === 'contributor'
          ? '/browse'
          : `/courses/${encodeURIComponent(courseCode || '')}`
      : '/home'; // no in-app trail (app reopened, refreshed, opened from a notification): Home
  const goTab = (t: number, lec: number = selLecture) => {
    const list = lec === selLecture ? classTopics : topics.filter((x) => (x.lecture || 1) === lec);
    const count = list.length + (hasQuiz && lec === lastLecture ? 1 : 0);
    const clamped = Math.min(Math.max(t, 0), Math.max(count - 1, 0));
    if (lec !== selLecture && lectures.includes(lec)) setLecture(lec);
    setTab(clamped);
    // Chapters open at the topic head (below hero + chapter bar) — never
    // the very top, no manual scrolling after Next.
    scrollToTopicTop();
    // Preserve ?preview=1 across tab switches (losing it would drop the
    // read-only banner and start recording resume on a preview).
    setSearchParams(
      {
        ...(preview ? { preview: '1' } : {}),
        ...(lec !== lectures[0] ? { c: String(lec) } : {}),
        ...(clamped ? { t: String(clamped) } : {}),
      },
      { replace: true }
    );
    // Every tab switch moves the Resume bookmark (never for previews).
    if (!preview && !blocked && note) {
      api.resume(note.course, weekNum, clamped, lec).catch(() => {});
    }
  };

  const goLecture = (lec: number) => {
    if (!lectures.includes(lec) || lec === selLecture) return;
    setLecture(lec);
    setTab(0);
    scrollToTopicTop();
    setSearchParams(
      { ...(preview ? { preview: '1' } : {}), ...(lec !== lectures[0] ? { c: String(lec) } : {}) },
      { replace: true }
    );
    if (!preview && !blocked && note) {
      api.resume(note.course, weekNum, 0, lec).catch(() => {});
    }
  };

  const vkey = (lec: number, topic: number) => `${lec}::${topic}`;
  const versionByTopic: Record<string, TopicMeta> = {};
  for (const m of topicMeta) versionByTopic[vkey(m.lecture || 1, m.topic)] = m;
  const activeTopic = tab < classTopics.length ? classTopics[tab] : undefined;
  const activeMeta = activeTopic ? versionByTopic[vkey(selLecture, activeTopic.number)] : undefined;
  const shownTopic =
    activeTopic && viewed[vkey(selLecture, activeTopic.number)] !== undefined && overrides[vkey(selLecture, activeTopic.number)]
      ? (overrides[vkey(selLecture, activeTopic.number)] as Topic)
      : activeTopic;
  const viewingOld =
    !!activeMeta && viewed[vkey(selLecture, activeMeta.topic)] !== undefined && viewed[vkey(selLecture, activeMeta.topic)] !== activeMeta.version;

  // View one version of the active topic (latest clears back to live).
  const viewVersion = async (m: TopicMeta, version: number, id: string) => {
    const k = vkey(m.lecture || 1, m.topic);
    if (version === m.version) {
      setViewed((prev) => {
        const next = { ...prev };
        delete next[k];
        return next;
      });
      setOverrides((prev) => {
        const next = { ...prev };
        delete next[k];
        return next;
      });
      return;
    }
    setLoadingVersion(true);
    try {
      const d = await api.noteGet(id);
      setOverrides((prev) => ({ ...prev, [k]: d.noteJson as Topic }));
      setViewed((prev) => ({ ...prev, [k]: version }));
    } catch {
      // keep the live version on failure
    } finally {
      setLoadingVersion(false);
    }
  };

  return (
    <>
    <div className="screen-only reader-zoom note-page" style={{ maxWidth: 640, margin: '0 auto', padding: '24px 20px 100px' }}>
      {burst && (
        <div key={burst.k} className="xp-burst" onAnimationEnd={() => setBurst(null)}>
          <div><span className="xp-burst-pill">{burst.label}</span></div>
          <div style={{ marginTop: 6 }}><span className="xp-burst-sub">{burst.sub}</span></div>
        </div>
      )}
      {showTop && !loading && (
        <button
          className="to-top"
          aria-label="Back to topic top"
          onClick={scrollToTopicTop}
        >
          <ArrowUp size={20} />
        </button>
      )}
      <button onClick={() => goBack(navigate, backTo)} style={{ marginBottom: 16, display: 'flex', gap: 6, alignItems: 'center', background: 'none', border: 'none', color: 'var(--text2)', fontSize: 14 }}>
        <ChevronLeft size={18} /> Back
      </button>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginBottom: 8 }}>
        <button
          onClick={async () => {
            if (savedOff || savingOff || !note) return;
            setSavingOff(true);
            try {
              await saveWeekOffline(note.course, weekNum);
              setSavedOff(true);
            } catch {
              // ErrorState/flash territory is overkill: the button just
              // stays unsaved and retryable.
            } finally {
              setSavingOff(false);
            }
          }}
          disabled={savedOff || savingOff}
          title={savedOff ? 'Saved — opens without internet' : 'Save this week to read offline'}
          style={{ display: 'flex', gap: 6, alignItems: 'center', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 9999, padding: '8px 16px', fontSize: 13, fontWeight: 700, color: savedOff ? 'var(--u-good)' : 'var(--text2)', opacity: savingOff ? 0.6 : 1 }}
        >
          {savedOff ? <Check size={14} /> : <Download size={14} />} {savedOff ? 'Saved offline' : savingOff ? 'Saving…' : 'Save offline'}
        </button>
        {(!viewer || viewer.role === 'lecturer' || viewer.role === 'contributor' || viewer.role === 'admin' || viewer.isAdmin) && (
          <button onClick={() => setSharing(true)} style={{ display: 'flex', gap: 6, alignItems: 'center', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 9999, padding: '8px 16px', fontSize: 13, fontWeight: 700, color: 'var(--u-good)' }}>
            <Share2 size={14} /> Share
          </button>
        )}
        {(!previewMode || viewer?.role === 'lecturer') && (
          <button onClick={() => setReporting(true)} style={{ display: 'flex', gap: 6, alignItems: 'center', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 9999, padding: '8px 16px', fontSize: 13, fontWeight: 700, color: 'var(--text2)' }}>
            <Flag size={14} /> {viewer?.role === 'lecturer' ? 'Review this week' : 'Report'}
          </button>
        )}
      </div>
      {reporting && note && (
        <ReportSheet
          course={note.course}
          week={weekNum}
          topics={topics.map((t) => t.title || `Topic ${t.number}`)}
          current={shownTopic?.title || ''}
          review={viewer?.role === 'lecturer'}
          onClose={() => setReporting(false)}
        />
      )}
      {sharing && note && (
        <ShareModal course={note.course} week={weekNum} title={note.title} topics={topics.map((t) => t.title || `Topic ${t.number}`)} onClose={() => setSharing(false)} />
      )}
      <div className="hero">
        <div className="hero-eyebrow">{note.course} · Week {note.week}</div>
        <div className="hero-title"><MathPlain text={note.title} inline /></div>
        {note.subtitle ? <div className="hero-subtitle"><MathPlain text={note.subtitle} inline /></div> : null}
        {note.learningOutcome && (
          // Written as "By the end of this week, …" it reads on its own (5.1s);
          // other wording keeps the "Outcome" lead-in.
          <div className="hero-outcome">
            {/^\s*by the end/i.test(note.learningOutcome) ? null : <strong>Outcome: </strong>}
            <MathPlain text={note.learningOutcome} inline />
          </div>
        )}
        <div className="hero-meta">
          {(note.metaChips || []).map((chip) => (
            <span key={chip} className="meta-chip">{chip}</span>
          ))}
          <span className="meta-chip">{doneCount * 10} XP earned</span>
          {lecturerCheck && (
            // Handoff: a yellow clock until a lecturer checks the week; a tick once
            // they have (an edit after their check brings the clock back).
            lecturerCheck.checked ? (
              <span className="meta-chip" title={`Checked ${new Date(lecturerCheck.at).toLocaleDateString()}`} style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}>
                <BadgeCheck size={13} color="var(--u-good)" /> Checked by {lecturerCheck.by}
              </span>
            ) : (
              <span className="meta-chip" title="A lecturer hasn't checked this week's notes yet — checks usually land within a few days of publishing. Read with care and report anything that looks wrong." style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}>
                <Clock size={13} color="var(--u-amber)" /> Awaiting lecturer check · usually within a few days
              </span>
            )
          )}
          {authors.length > 0 && (
            <span className="meta-chip" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
              <span style={{ display: 'inline-flex' }}>
                {authors.slice(0, 3).map((a, ai) => (
                  a.avatar ? (
                    <img key={ai} src={a.avatar} alt={a.name} title={a.name} style={{ width: 18, height: 18, borderRadius: '50%', objectFit: 'cover', marginLeft: ai === 0 ? 0 : -5 }} />
                  ) : (
                    <span key={ai} title={a.name} style={{ width: 18, height: 18, borderRadius: '50%', background: 'var(--u-good-tint)', color: 'var(--u-good)', fontWeight: 800, fontSize: 10, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginLeft: ai === 0 ? 0 : -5 }}>
                      {a.name.trim().charAt(0).toUpperCase()}
                    </span>
                  )
                ))}
              </span>
              by {authors.map((a) => a.name).join(', ')}
            </span>
          )}
        </div>
      </div>

      {notesLeavePrompt}
      {leftTopic && !nonLearner && !previewMode && classTopics.some((t) => t.number === leftTopic) && (
        <div className="g-in" role="status" style={{ display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'space-between', padding: '10px 12px', marginBottom: 12, borderRadius: 12, background: 'var(--u-warn-tint)', color: 'var(--u-warn-ink)', fontSize: 13, fontWeight: 700 }}>
          <span>You left Topic {leftTopic} midway last time. Pick up where you left off.</span>
          <button className="btn btn--sm" style={{ whiteSpace: 'nowrap' }} onClick={() => { goTab(classTopics.findIndex((t) => t.number === leftTopic)); }}>Go to Topic {leftTopic}</button>
        </div>
      )}
      {preview && (
        <div style={{ background: 'var(--u-good-tint)', border: '1px solid var(--u-good)', borderRadius: 12, padding: 10, fontSize: 13, color: 'var(--u-good)', marginBottom: 12, display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
          <span>Author preview — read-only, nothing is recorded.</span>
          <button onClick={() => navigate(`/studio?edit=${encodeURIComponent(courseCode || '')}&week=${weekNum}`)} style={{ padding: '8px 14px', borderRadius: 9999, background: 'var(--u-amber)', color: 'var(--u-black)', border: 'none', borderBottom: '3px solid #c69a1a', fontWeight: 800, fontSize: 12, whiteSpace: 'nowrap' }}>
            Edit in Studio
          </button>
        </div>
      )}

      {lectures.length > 1 && (
        <div style={{ fontSize: 12, color: 'var(--text2)', margin: '0 0 6px' }}>This week's content comes in {lectures.length} parts. They're parts of one week, not separate classes.</div>
      )}
      {lectures.length > 1 && (
        <div className="segbar" role="tablist" aria-label="Week parts" style={{ marginBottom: 8 }}>
          {lectures.map((lec) => {
            const n = topics.filter((t) => (t.lecture || 1) === lec).length;
            return (
              <button
                key={lec}
                role="tab"
                aria-selected={lec === selLecture}
                title={`Part ${lec} · ${n} topic${n === 1 ? '' : 's'}`}
                className={lec === selLecture ? 'current' : ''}
                onClick={() => goLecture(lec)}
                style={{ flex: 1 }}
              >
                Part {lec}
              </button>
            );
          })}
        </div>
      )}
      {tabCount > 1 && (
        <div ref={headerRef} className="segbar segbar--sections" role="tablist" aria-label={lectures.length > 1 ? `Part ${selLecture} chapters` : 'Week chapters'}>
          {classTopics.map((t) => {
            const done = isDone(weekNum, t.number, selLecture);
            const idx = classTopics.indexOf(t);
            return (
              <button
                key={`${selLecture}-${t.number}`}
                role="tab"
                aria-selected={idx === tab}
                title={`Topic ${t.number} · +10 XP`}
                className={`${done ? 'done' : ''} ${idx === tab ? 'current' : ''}`}
                onClick={() => goTab(idx)}
              >
                {done ? <Check size={12} /> : null} <span className="seg-name"><MathPlain text={t.title || `Topic ${t.number}`} inline /></span>
              </button>
            );
          })}
          {hasQuiz && (
            <button
              role="tab"
              aria-selected={classTopics.length === tab}
              title="End-of-week assessment"
              className={classTopics.length === tab ? 'current' : ''}
              onClick={() => goTab(classTopics.length)}
            >
              <span className="seg-name">Assessment</span>
            </button>
          )}
        </div>
      )}

      <div ref={topicTopRef}>
      {tab < classTopics.length ? (
        <>
          {activeMeta && activeMeta.versions.length > 1 && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
              <span style={{ fontSize: 11, color: 'var(--text2)', fontWeight: 700 }}>Versions:</span>
              {activeMeta.versions.map((v) => {
                const current = (viewed[vkey(selLecture, activeMeta.topic)] ?? activeMeta.version) === v.version;
                return (
                  <button
                    key={v.id}
                    disabled={loadingVersion}
                    onClick={() => viewVersion(activeMeta, v.version, v.id)}
                    style={{ padding: '4px 12px', borderRadius: 9999, border: `1px solid ${current ? 'var(--u-good)' : 'var(--border)'}`, background: current ? 'var(--u-amber)' : 'var(--surface)', color: current ? 'var(--u-black)' : 'var(--text2)', fontWeight: 800, fontSize: 11 }}
                  >
                    v{v.version}
                  </button>
                );
              })}
              {viewingOld && <span style={{ fontSize: 11, color: 'var(--u-warn-ink)', fontWeight: 700 }}>viewing older version</span>}
            </div>
          )}
          {shownTopic && (
            <>
              <ReadAloud key={`${weekNum}-${selLecture}-${tab}`} topic={shownTopic} />
              <TopicTab
                key={`${weekNum}-${selLecture}-${shownTopic.number}`}
                topic={shownTopic}
                done={isDone(weekNum, shownTopic.number, selLecture)}
                onToggle={() => toggle(weekNum, shownTopic.number, selLecture)}
                preview={preview || viewingOld || nonLearner}
                storeKey={`${(courseCode || '').trim().toUpperCase()}|${weekNum}|${shownTopic.number}`}
              />
            </>
          )}
        </>
      ) : (
        <EoqQuiz
          key={`${note.course}|${note.week}`}
          eoq={note.eoq ?? { questions: [] }}
          course={note.course}
          week={note.week}
          preview={preview}
          weekTitle={note.title}
          sections={classTopics.map((t) => ({ number: t.number, title: t.title }))}
          author={authors[0]?.name}
          onOpenSection={(n) => { const i = classTopics.findIndex((t) => t.number === n); if (i >= 0) goTab(i); }}
          onContinue={!preview && courseCode ? () => navigate(`/courses/${encodeURIComponent(courseCode)}`) : undefined}
        />
      )}
      </div>

      {tabCount > 1 && (() => {
        // Student screens (5.1s): "‹ Overview" / "Next: <section> ›". The
        // first section's back button returns to the course page.
        const li = lectures.indexOf(selLecture);
        const atFirst = tab === 0 && li === 0;
        const atLast = tab >= tabCount - 1 && li === lectures.length - 1;
        const canOverview = atFirst && !preview && !nonLearner && !!courseCode;
        const tabName = (i: number) => (i < classTopics.length ? classTopics[i].title || `Topic ${classTopics[i].number}` : 'Assessment');
        const nextName = tab < tabCount - 1 ? tabName(tab + 1) : li < lectures.length - 1 ? `Part ${lectures[li + 1]}` : '';
        const backLabel = tab > 0 ? 'Back' : li > 0 ? `Part ${lectures[li - 1]}` : 'Overview';
        return (
          <div className="reader-nav">
            <button
              onClick={() => (tab > 0 ? goTab(tab - 1) : li > 0 ? goLecture(lectures[li - 1]) : navigate(`/courses/${encodeURIComponent(courseCode || '')}`))}
              disabled={atFirst && !canOverview}
              className="reader-nav-back"
            >
              <ChevronLeft size={16} /> {backLabel}
            </button>
            <button
              onClick={() => (tab < tabCount - 1 ? goTab(tab + 1) : goLecture(lectures[li + 1]))}
              disabled={atLast}
              className="reader-nav-next"
            >
              <span className="reader-nav-label">{atLast ? 'End of week' : <>Next: <MathPlain text={nextName} inline /></>}</span> <ChevronRight size={16} />
            </button>
          </div>
        );
      })()}
      {/* At the end of the notes (the last tab): practise the week's key terms. */}
      {tab >= tabCount - 1 && !preview && courseCode && <PracticeGames course={courseCode} week={weekNum} />}
    </div>
    <div className="print-only">
      <h1 style={{ fontFamily: 'var(--fd)', fontWeight: 800, fontSize: 22 }}>{note.course} · Week {note.week}: <MathPlain text={note.title} inline /></h1>
      <p style={{ fontSize: 13, color: '#555' }}><MathPlain text={note.subtitle} inline /></p>
      {topics.map((t) => (
        <TopicSlice key={t.number} topic={t} />
      ))}
    </div>
    </>
  );
}

function TopicTab({ topic, done, onToggle, preview, storeKey }: { topic: Topic; done: boolean; onToggle: () => void; preview: boolean; storeKey: string }) {
  // Students open a topic section by section; "Mark Topic Complete" waits for
  // the last one (a finished topic stays markable however it was read).
  const [allShown, setAllShown] = useState(true);
  return (
    <div style={{ marginBottom: 8 }}>
      <TopicSlice topic={topic} stepped={!preview && !done} storeKey={storeKey} onAllShown={setAllShown} />
      {!preview && (allShown || done) && (
        <button
          onClick={onToggle}
          style={{
            marginTop: 12,
            padding: '10px 18px',
            borderRadius: 9999,
            background: done ? 'var(--u-good)' : 'var(--surface)',
            color: done ? 'var(--u-on-good)' : 'var(--text)',
            border: `1px solid ${done ? 'var(--u-good)' : 'var(--border)'}`,
            cursor: 'pointer',
            display: 'flex',
            gap: 6,
            alignItems: 'center',
            fontWeight: 600,
          }}
        >
          <Check size={16} /> {done ? 'Completed' : 'Mark Topic Complete'}
        </button>
      )}
      {/* Finishing a topic adds its recall cards to Revision: say so, with the way there. */}
      {!preview && done && (
        <Link to="/revision" className="g-in" style={{ display: 'inline-flex', gap: 6, alignItems: 'center', marginTop: 10, fontSize: 13, fontWeight: 700, color: 'var(--u-good)', textDecoration: 'none' }}>
          This topic's recall cards are in Revision ›
        </Link>
      )}
    </div>
  );
}

