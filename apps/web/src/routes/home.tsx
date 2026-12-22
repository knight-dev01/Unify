import { toastError } from '../lib/toast';
import { prefetchDaily } from '../lib/dailyword';
import { CGPA_TARGET } from '../lib/features';
import { useEffect, useMemo, useState } from 'react';
import { ProgressBar } from '../components/redesign/ui';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { BookOpen, ChevronRight, Trash2, MessageCircle, RotateCcw } from 'lucide-react';
import { hasNewNotes } from '../lib/courseSeen';
import { TermTiles } from '../components/GameIcons';
import DailyGoal from '../components/DailyGoal';
import OfflineSaver from '../components/OfflineSaver';
import { supabaseBrowser } from '../lib/supabase';
import { api, clearMeCache, type Profile, type HomeUpdate } from '../lib/api';
import { fileJoinIntent, getJoinIntent, ROLE_EVENT } from '../lib/joinIntent';
import { canOpenLink } from '../lib/updateLinks';
import { profileGaps, gapsText } from '../lib/profileGaps';
import { DashboardSkeleton, LecturerHomeSkeleton } from '../components/Skeletons';
import ErrorState from '../components/ErrorState';
import { BoxBoy, PERSONAS } from '../components/redesign/brand';
import { resolvePicture } from '../lib/picture';
import Typewriter from '../components/Typewriter';
import Flash from '../components/Flash';
import ConfirmModal from '../components/ConfirmModal';
import { HomeHero } from '../components/redesign/HomeHero';
import { useClassListReady } from '../lib/classListReady';
import { contributorNeedsWelcome } from './contributor-welcome';
import LecturerDashboard from './lecturer-dashboard';
import { ROUTES } from '../lib/routes';
import { UpdatesSlider, type UpdateSlide } from '../components/redesign/UpdatesSlider';
import { FACTS } from '../lib/naija';
import LiveWire from '../components/LiveWire';
import ClassRepHome from '../components/ClassRepHome';
import StreakScreen from '../components/StreakScreen';
import { useNeedsMatric } from '../components/CoursePageParts';
import Loading from '../components/Loading';

type CourseStat = { course: string; topics: number };

type Platform = { users: number; weeks: number; topics: number; courses: number; xpTotal: number };
type Activity = {
  recentUsers: { first_name: string; email: string; role: string; created_at: string }[];
  recentNotes: { course: string; week: number; topic: number; version: number; title: string; created_at: string }[];
};

// Admin oversight: platform totals + latest signups + latest published
// notes in one dark card. Main admin (role) gets the manage link,
// normal admins (flag) get the view-only notes link.
// S20: back after a few days or more away. Kind, a little teasing, no guilt:
// one step to get going. A week or more gets the gentle version.
// Shown once a day at most (dismiss hides it until tomorrow).
// A different line each visit; teasing for a short break, gentle after a long one.
function welcomeLine(name: string, days: number): { title: string; body: string } {
  const n = name || 'there';
  const short = [
    { title: `Look who's back, ${n}!`, body: `${days} days off. Your notes didn't read themselves… one topic and you're back on track.` },
    { title: `Oh, hello ${n}`, body: `Box Boy kept your seat warm for ${days} days. Five minutes today?` },
    { title: `${n}! We were about to send a search party`, body: "Today's Term of the Day is waiting. Bet you get it in three." },
    { title: `Back for more, ${n}?`, body: `${days} days away. One quick game or one topic gets you moving again.` },
  ];
  const long = [
    { title: `Welcome back, ${n}`, body: `It's been ${days} days. One topic today and you're moving again.` },
    { title: `Good to see you, ${n}`, body: 'No catching up needed. Start with one topic, that is all.' },
  ];
  const list = days >= 7 ? long : short;
  return list[Math.floor(Math.random() * list.length)];
}

function WelcomeBack({ firstName, resume }: { firstName: string; resume: { course: string; week: number; topic: number } | null }) {
  const [away, setAway] = useState<number | null>(null);
  const key = 'unify.welcomeBack.' + new Date().toISOString().slice(0, 10);
  const [hidden, setHidden] = useState(() => { try { return !!localStorage.getItem(key); } catch { return false; } });
  useEffect(() => {
    if (hidden) return;
    api.learnActivity(60).then((a) => {
      const days = a.days.filter((d) => d.xp > 0).map((d) => d.date).sort();
      if (!days.length) return; // brand new: the usual Home is the welcome
      const last = days[days.length - 1];
      const gap = Math.floor((Date.now() - new Date(`${last}T12:00:00`).getTime()) / 86400000);
      if (gap >= 2) setAway(gap);
    }).catch(() => {});
  }, [hidden]);
  // Chosen once, so the line doesn't change while Home re-renders.
  const line = useMemo(() => (away == null ? null : welcomeLine(firstName, away)), [away, firstName]);
  if (hidden || away == null || !line) return null;
  const close = () => { setHidden(true); try { localStorage.setItem(key, '1'); } catch { /* optional */ } };
  return (
    <div className="rise" style={{ margin: '12px 16px 0', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 14, display: 'flex', gap: 12, alignItems: 'center' }}>
      <BoxBoy pose="wavePhone" width={56} calm />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 800, fontSize: 15 }}>{line.title}</div>
        <div style={{ fontSize: 13, color: 'var(--text2)' }}>{line.body}</div>
        <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
          {resume ? (
            <Link to={`/learn/${encodeURIComponent(resume.course.trim())}/week/${resume.week}${resume.topic ? `?t=${resume.topic}` : ''}`} className="btn btn--amber btn--sm" onClick={close}>Pick up {resume.course} · Week {resume.week}</Link>
          ) : (
            <Link to="/revision" className="btn btn--amber btn--sm" onClick={close}>Five-minute revision</Link>
          )}
          {away < 7 && <Link to={ROUTES.dailyWord} className="btn btn--white btn--sm" onClick={close}>Term of the Day</Link>}
          <button className="btn btn--white btn--sm" onClick={close}>Not now</button>
        </div>
      </div>
    </div>
  );
}

// Home course card (design S19 CourseCard), in the app's own look: the lecturer's
// Box Boy avatar, code (+ PRIORITY for another level's course), title, lecturer,
// an In progress / Not started / Done pill, a progress bar of topics done, and
// where the semester is. The whole card opens the course.
// Every card asks for its progress in the same render; the asks are gathered
// and sent as one request instead of one per card. If the server doesn't have
// the combined endpoint yet, each card falls back to its own request.
type Prog = { done: number; topics: number; readTo?: number; newAt?: string | null; classToday?: boolean };
let progQueue: { course: string; resolve: (p: Prog | null) => void }[] = [];
function loadProgress(course: string): Promise<Prog | null> {
  return new Promise((resolve) => {
    progQueue.push({ course, resolve });
    if (progQueue.length > 1) return;
    window.setTimeout(() => {
      const batch = progQueue;
      progQueue = [];
      const one = (c: string) => api.myCourseProgress(c)
        .then((r) => ({
          done: r.weeks.reduce((s, w) => s + w.done, 0),
          topics: r.weeks.reduce((s, w) => s + w.topics, 0),
          readTo: r.weeks.reduce((m, w) => (w.done > 0 && w.week > m ? w.week : m), 0),
        }))
        .catch(() => null);
      api.progressSummary([...new Set(batch.map((b) => b.course))])
        .then((r) => batch.forEach((b) => b.resolve(r.courses[b.course.toUpperCase()] || r.courses[b.course] || { done: 0, topics: 0 })))
        .catch(() => batch.forEach((b) => void one(b.course).then(b.resolve)));
    }, 0);
  });
}

// Figma S14 course card, in the app's own look: code (+ a "Class today" or
// "New notes" tag), title on two lines, the lecturer, a progress bar of topics
// done, then where the student is ("All caught up", "Read to Wk 2"). The
// whole card opens the course.
function initials(name: string): string {
  const parts = name.replace(/^(Dr|Prof|Engr|Mr|Mrs|Ms|Arc)\.?\s+/i, '').split(/[\s.]+/).filter(Boolean);
  return ((parts[0]?.[0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() || '?';
}

function CourseCard({ index, course, title, staff, priority }: {
  index: number; course: string; title: string; staff: { name: string; avatar: string; persona?: string }[]; priority: boolean;
}) {
  const [prog, setProg] = useState<Prog | null>(null);
  useEffect(() => {
    let gone = false;
    void loadProgress(course).then((p) => { if (!gone && p) setProg(p); });
    return () => { gone = true; };
  }, [course]);
  const pct = prog && prog.topics ? Math.min(1, prog.done / prog.topics) : 0;
  // An API older than 2.56.0 sends no readTo: then say how many topics are done.
  const status = !prog ? '' : !prog.topics ? 'No notes yet' : prog.done >= prog.topics ? 'All caught up'
    : prog.readTo ? `Read to Wk ${prog.readTo}` : prog.done > 0 ? `${prog.done} of ${prog.topics} topics done` : 'Not started';
  const tag = prog?.classToday ? 'today' : hasNewNotes(course, prog?.newAt) ? 'new' : priority ? 'priority' : '';
  const lead = staff[0];
  const pic = lead ? resolvePicture({ avatar_url: lead.avatar, box_boy_persona: lead.persona }) : null;
  const tagStyle = { padding: '2px 8px', borderRadius: 9999, fontSize: 11, fontWeight: 800, whiteSpace: 'nowrap' as const, flexShrink: 0 };
  return (
    <Link
      to={`/courses/${encodeURIComponent(course)}`}
      className="rise"
      style={{ animationDelay: `${Math.min(index, 6) * 40}ms`, minWidth: 0, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 20, padding: '16px 12px', display: 'flex', flexDirection: 'column', gap: 8, textDecoration: 'none', color: 'var(--text)' }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, minHeight: 24 }}>
        <span style={{ fontFamily: 'var(--fd)', fontWeight: 900, fontSize: 17, lineHeight: 1.2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{course}</span>
        {tag === 'today' && <span style={{ ...tagStyle, background: 'var(--u-warn-tint)', color: 'var(--u-warn-ink)' }}>Class today</span>}
        {tag === 'new' && <span style={{ ...tagStyle, background: 'var(--u-good-tint)', color: 'var(--u-good)' }}>New notes</span>}
        {tag === 'priority' && <span className="pill pill--amber" style={{ fontSize: 9, padding: '2px 7px' }}>PRIORITY</span>}
      </div>
      <div style={{ fontSize: 12, color: 'var(--text2)', lineHeight: '16px', height: 32, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{title}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 24, minWidth: 0 }}>
        {lead && (pic && pic.kind !== 'none' ? (
          <img src={pic.src} alt="" width={24} height={24} loading="lazy" style={{ width: 24, height: 24, borderRadius: '50%', objectFit: 'cover', flexShrink: 0, background: 'var(--u-good-tint)' }} />
        ) : (
          <span aria-hidden="true" style={{ width: 24, height: 24, borderRadius: '50%', background: 'var(--u-good-tint)', color: 'var(--text)', fontSize: 9, fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{initials(lead.name)}</span>
        ))}
        {!lead && (
          <span aria-hidden="true" style={{ width: 24, height: 24, borderRadius: '50%', background: 'var(--u-good-tint)', color: 'var(--u-good)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><BookOpen size={13} /></span>
        )}
        <span style={{ fontSize: 12, fontWeight: 700, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {lead ? `${lead.name}${staff.length > 1 ? ` +${staff.length - 1}` : ''}` : 'Lecturer not added yet'}
        </span>
      </div>
      <div style={{ marginTop: 'auto' }}><ProgressBar value={pct} label={`${Math.round(pct * 100)}% of published topics done`} /></div>
      <div style={{ fontSize: 12, color: 'var(--text2)', minHeight: 16, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{status}</div>
    </Link>
  );
}

// C01 for authors: the next week to write in each course (with the lecturer's
// materials for it, when they've shared some) and open student reports.
function AuthorNextUp({ courses }: { courses: string[] }) {
  const [rows, setRows] = useState<{ course: string; next: number; material: string }[]>([]);
  const [reports, setReports] = useState<{ course: string; week: number; topic: string; text: string; reason: string }[]>([]);
  useEffect(() => {
    let gone = false;
    (async () => {
      const out: { course: string; next: number; material: string }[] = [];
      for (const c of courses.slice(0, 4)) {
        try {
          const [w, m] = await Promise.all([api.courseWeeks(c), api.materials(c).catch(() => ({ materials: [] as { week: number; title: string }[] }))]);
          const have = new Set(w.weeks.map((x) => x.week));
          const next = Array.from({ length: 15 }, (_, i) => i + 1).find((n) => !have.has(n));
          if (next) out.push({ course: c, next, material: m.materials.find((x) => x.week === next)?.title || '' });
        } catch {
          // a course that fails just doesn't show
        }
      }
      if (!gone) setRows(out);
      api.contentReports().then((r) => { if (!gone) setReports(r.reports.filter((x) => x.status === 'open')); }).catch(() => {});
    })();
    return () => { gone = true; };
  }, [courses.join('|')]);
  if (!rows.length && !reports.length) return null;
  return (
    <div style={{ margin: '16px 16px 0', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <h2 style={{ fontFamily: 'var(--fd)', fontWeight: 800 }}>Next up</h2>
      {rows.map((r) => (
        <Link key={r.course} to={`/studio?course=${encodeURIComponent(r.course)}&week=${r.next}`} style={{ padding: 12, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, display: 'flex', gap: 10, alignItems: 'center', textDecoration: 'none', color: 'var(--text)' }}>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'block', fontWeight: 800, fontSize: 14 }}>{r.course} · Week {r.next}</span>
            <span style={{ display: 'block', fontSize: 12, color: 'var(--text2)' }}>{r.material ? `Lecturer's material ready: ${r.material}` : 'Waiting for the lecturer’s materials, or start from your own notes'}</span>
          </span>
          <ChevronRight size={16} color="var(--u-good)" />
        </Link>
      ))}
      {reports.length > 0 && (
        <Link to="/content-reports" style={{ minWidth: 0, padding: 12, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, display: 'flex', gap: 10, alignItems: 'center', textDecoration: 'none', color: 'var(--text)' }}>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'block', fontWeight: 800, fontSize: 14 }}>Student reports</span>
            <span style={{ display: 'block', fontSize: 12, color: 'var(--text2)' }}>{reports.length} to look at</span>
            {/* C01: quote an open report so the fix is clear without opening it. */}
            <span style={{ display: 'block', fontSize: 12, marginTop: 4, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {reports[0].course} · Week {reports[0].week}{reports[0].topic ? `, ${reports[0].topic}` : ''}: “{(reports[0].text || reports[0].reason || '').slice(0, 90)}”
            </span>
          </span>
          <ChevronRight size={16} color="var(--u-good)" />
        </Link>
      )}
    </div>
  );
}

function OversightCard({ platform, activity, mainAdmin }: { platform: Platform; activity: Activity | null; mainAdmin: boolean }) {
  return (
    <div style={{ margin: '12px 16px 0', background: '#111827', borderRadius: 12, padding: 16, color: '#fff' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ fontWeight: 800, fontSize: 14 }}>Platform</div>
        {mainAdmin ? (
          <Link to="/admin" style={{ fontSize: 12, color: '#6ee7b7', fontWeight: 700, textDecoration: 'none' }}>Open Admin panel</Link>
        ) : (
          <Link to="/admin/content" style={{ fontSize: 12, color: '#6ee7b7', fontWeight: 700, textDecoration: 'none' }}>View notes</Link>
        )}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 12, textAlign: 'center', marginTop: 10 }}>
        <div>
          <div className="stat-num" style={{ fontSize: 18 }}>{platform.users}</div>
          <div style={{ fontSize: 11, color: '#9ca3af' }}>Users</div>
        </div>
        <div>
          <div className="stat-num" style={{ fontSize: 18 }}>{platform.courses}</div>
          <div style={{ fontSize: 11, color: '#9ca3af' }}>Courses</div>
        </div>
        <div>
          <div className="stat-num" style={{ fontSize: 18 }}>{platform.weeks}</div>
          <div style={{ fontSize: 11, color: '#9ca3af' }}>Weeks</div>
        </div>
        <div>
          <div className="stat-num" style={{ fontSize: 18 }}>{platform.topics}</div>
          <div style={{ fontSize: 11, color: '#9ca3af' }}>Topics</div>
        </div>
      </div>
      {activity && (activity.recentUsers.length > 0 || activity.recentNotes.length > 0) && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 12 }}>
          <div>
            <div style={{ fontSize: 11, color: '#6ee7b7', fontWeight: 800, letterSpacing: 1, marginBottom: 6 }}>LATEST SIGNUPS</div>
            {activity.recentUsers.slice(0, 3).map((u, i) => (
              <div key={i} style={{ fontSize: 12, color: '#e5e7eb', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {u.first_name || 'Unnamed'} · {u.role}
              </div>
            ))}
          </div>
          <div>
            <div style={{ fontSize: 11, color: '#6ee7b7', fontWeight: 800, letterSpacing: 1, marginBottom: 6 }}>LATEST PUBLISHED NOTES</div>
            {activity.recentNotes.slice(0, 3).map((n, i) => (
              <div key={i} style={{ fontSize: 12, color: '#e5e7eb', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {n.course} W{n.week}T{n.topic}v{n.version}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function HomeRoute() {
  const navigate = useNavigate();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [xp, setXp] = useState(0);
  const [streak, setStreak] = useState(0);
  const [streakShow, setStreakShow] = useState(0);
  // Review 3: until the matric number is linked, its slide replaces the guide.
  const needsMatric = useNeedsMatric();
  const [courses, setCourses] = useState<CourseStat[]>([]);
  const [enrolled, setEnrolled] = useState<string[]>([]);
  const [signInPhoto, setSignInPhoto] = useState('');
  const gaps = profileGaps(profile, signInPhoto);
  const [isRep, setIsRep] = useState(false);
  const [liveUpdates, setLiveUpdates] = useState<HomeUpdate[]>([]);
  // My pass is only offered once the student's class list is up.
  const passReady = useClassListReady();
  useEffect(() => {
    api.updates().then((r) => setLiveUpdates(r.updates || [])).catch(() => {});
  }, []);
  // S44: the school's guide sits in the carousel; it leads when the admin has
  // updated it since this student last opened it.
  const [guide, setGuide] = useState<{ title: string; steps: number; updated: string; fresh: boolean } | null>(null);
  useEffect(() => {
    api.guide().then((r) => {
      if (!r.guide) return;
      let seen = '';
      try { seen = localStorage.getItem('unify:guide-seen') || ''; } catch { /* fine */ }
      setGuide({ title: r.guide.title, steps: r.guide.steps.length, updated: r.guide.updated_at, fresh: seen !== r.guide.updated_at });
    }).catch(() => {});
  }, []);
  const [resume, setResume] = useState<{ course: string; week: number; topic: number; lecture?: number } | null>(null);
  const [quizzes, setQuizzes] = useState({ taken: 0, avg: 0 });
  // Figma S14 course groups (students); null until it answers or if it can't.
  const [kinds, setKinds] = useState<{ compulsory: string[]; electives: string[]; offered: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  const [astats, setAstats] = useState<{ courses: number; topics: number; versions: number; students: number; completions: number; quizzesTaken: number; quizAvg: number } | null>(null);
  const [platform, setPlatform] = useState<{ users: number; weeks: number; topics: number; courses: number; xpTotal: number } | null>(null);
  const [activity, setActivity] = useState<{
    recentUsers: { first_name: string; email: string; role: string; created_at: string }[];
    recentNotes: { course: string; week: number; topic: number; version: number; title: string; created_at: string }[];
  } | null>(null);
  const [notes, setNotes] = useState<{ id: string; course: string; week: number; topic: number; lecture: number; version: number; title: string }[]>([]);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [noteError, setNoteErrorState] = useState('');
  // Toast mirror: every failure surfaces globally AND stays readable inline.
  const setNoteError = (m: string) => { setNoteErrorState(m); if (m) toastError(m); };
  // BUG-012: catalog meta for course cards (title, weeks, lecturers) +
  // elective removal target. Hooks stay above every early return (#310).
  const [catalog, setCatalog] = useState<Record<string, { title: string; weeks: number; lecturers: string[]; levels?: string[]; staff: { name: string; avatar: string; persona?: string }[] }>>({});
  // Skeleton variant follows the last-known role on THIS device (same
  // hint as the nav) so the loader matches the real dashboard — students
  // and contributors each see their own shape, even on first paint.
  const [skelRole] = useState(() => {
    try { return localStorage.getItem('unify.role.v1') || 'student'; } catch { return 'student'; }
  });
  const skelAuthor = skelRole === 'lecturer' || skelRole === 'contributor' || skelRole === 'admin';
  // Teaching courses: lecturers always get My Classes; contributors with
  // assigned teaching courses do too (backend gates the page either way).
  const [teaching, setTeaching] = useState<string[]>([]);
  // Unread lecturer/contributor messages (contributor dashboard).
  const [unreadMsgs, setUnreadMsgs] = useState(0);
  const [myContribs, setMyContribs] = useState<{ course: string; level: string; semester: string; assigned: boolean; topics: number; versions: number; totalTopics: number; weeksLive?: number; weeksChecked?: number }[]>([]);
  const [confirmUnenroll, setConfirmUnenroll] = useState<string | null>(null);
  const [unenrolling, setUnenrolling] = useState(false);
  // Waiting room: a student with a pending staff request sees application
  // status + a way out — never a silent demotion to "just a student".
  const [pendingReq, setPendingReq] = useState<{ id: string; role: string; level: string; courses: string[]; status: string; created_at: string } | null>(null);
  const [cancellingReq, setCancellingReq] = useState(false);
  const [waitingLecturer, setWaitingLecturer] = useState(false);

  const cancelRequest = async () => {
    setCancellingReq(true);
    try {
      await api.cancelRoleRequest();
      clearMeCache();
      setPendingReq(null);
      setWaitingLecturer(false);
      window.dispatchEvent(new Event(ROLE_EVENT));
    } catch {
      // card stays; retry from here
    } finally {
      setCancellingReq(false);
    }
  };
  // Delete-confirm target. Declared with the other hooks: a useState placed
  // after an early return changes the hook count between renders (#310).
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  useEffect(() => {
    const sb = supabaseBrowser();
    if (!sb) {
      setLoading(false);
      return;
    }
    (async () => {
      const { data: sessionData } = await sb.auth.getSession();
      if (!sessionData.session) {
        navigate('/auth');
        return;
      }
      try {
        // me + stats + catalog launch together: three sequential round
        // trips used to gate the whole dashboard on cold start.
        const [me, statsRes, catRes] = await Promise.all([
          api.me(),
          api.stats().catch(() => null),
          api.courses().catch(() => [] as { code: string; title: string; weeks: number; lecturers: string[]; levels?: string[]; staff: { name: string; avatar: string; persona?: string }[] }[]),
        ]);
        if (!me.onboarded || !me.profile) {
          navigate('/onboarding');
          return;
        }
        setProfile(me.profile);
        setSignInPhoto(me.avatar || '');
        setEnrolled(me.courses || []);
        setResume(me.resume || null);
        setIsAdmin(!!me.isAdmin);
        // Review 4: opened from a lecturer/contributor link before the profile
        // was finished: file the request now. A pending lecturer waits here.
        let pendingRole = me.pendingRole || null;
        if (!pendingRole && getJoinIntent()) {
          try { pendingRole = await fileJoinIntent(me); } catch { /* retried on next open */ }
        }
        setWaitingLecturer(pendingRole === 'lecturer' && (me.profile?.role || 'student') === 'student');
        // Term of the Day: get today's word ready while Home is idle, so Play opens instantly.
        if ((me.profile?.role || 'student') === 'student') prefetchDaily(me.courses || []);
        if ((me.profile?.role || 'student') === 'student') api.courseKinds().then(setKinds).catch(() => {});
        // Streak heartbeat: showing up counts (server records one/day).
        // The day's first open shows the streak screen (Review 3: C5, C13, C14).
        if ((me.profile?.role || 'student') === 'student') {
          void api.pingDaily().then((r) => { if (r.first && r.streak) setStreakShow(r.streak); });
        } else void api.pingDaily();
        // Waiting-room lookup: students who applied for staff see status.
        // Not awaited here: joins the panel batch below so it never delays the rest.
        const roleReq =
          (me.profile?.role || 'student') === 'student'
            ? api
                .myRoleRequest()
                .then((mine) => {
                  if (mine.request && mine.request.status === 'pending') setPendingReq(mine.request);
                })
                .catch(() => {
                  // no waiting room without a readable request
                })
            : Promise.resolve();
        // BUG-012: one catalog fetch feeds every course card (title,
        // weeks, lecturers) — never one request per card.
        try {
          const map: Record<string, { title: string; weeks: number; lecturers: string[]; levels?: string[]; staff: { name: string; avatar: string; persona?: string }[] }> = {};
          for (const c of catRes) map[c.code.toUpperCase().trim()] = { title: c.title, weeks: c.weeks || 0, lecturers: c.lecturers || [], levels: c.levels || [], staff: c.staff || [] };
          setCatalog(map);
        } catch {
          // cards fall back to codes
        }
        // BUG-013: warm the enrolled course week-lists in the background
        // so course pages open instantly (kills the slow-blank feel).
        try {
          const warm = () => {
            for (const c of me.courses || []) {
              if (c && c.trim()) api.courseWeeks(c.trim()).catch(() => {});
            }
          };
          const ric = (window as unknown as { requestIdleCallback?: (cb: () => void) => void }).requestIdleCallback;
          if (ric) ric(warm);
          else window.setTimeout(warm, 1500);
        } catch {
          // warmup is best-effort
        }
        const stats = statsRes;
        if (stats) {
          setXp(stats.xp);
          setStreak(stats.streak);
          setCourses(stats.courses || []);
          setQuizzes({ taken: stats.quizzesTaken || 0, avg: stats.quizAvg || 0 });
        }
        // Author + admin panels are independent: fire them all together
        // (each failure leaves only its own panel empty).
        const panels: Promise<unknown>[] = [roleReq];
        if (me.profile?.role === 'lecturer' || me.profile?.role === 'contributor') {
          panels.push(
            api.authored().then((a) => setNotes(a.notes)).catch(() => {}),
            api.teaching().then((t) => setTeaching(t.courses || [])).catch(() => {}),
            api.contributions().then((c) => {
              setMyContribs(c.courses || []);
              // Newly assigned (or new courses): the short contributor onboarding first.
              const assigned = (c.courses || []).filter((x) => x.assigned).map((x) => x.course);
              if (me.profile?.role === 'contributor' && contributorNeedsWelcome(me.profile.id, assigned)) navigate(ROUTES.contributorWelcome);
            }).catch(() => {}),
            api.authorStats().then(setAstats).catch(() => {}),
            api.courseChatThreads().then((r) => setUnreadMsgs(r.threads.reduce((n, t) => n + t.unread, 0))).catch(() => {}),
          );
        }
        // Oversight loads for every effective admin, both dashboard views.
        if (me.isAdmin) {
          panels.push(
            api
              .adminStats()
              .then((s) => setPlatform({ users: s.users, weeks: s.weeks, topics: s.topics, courses: s.courses, xpTotal: s.xpTotal }))
              .catch(() => {}),
            api.adminActivity().then(setActivity).catch(() => {}),
          );
        }
        // Panels fill in as they arrive: Home no longer waits an extra round
        // trip (role request, author/admin panels) before showing anything.
        void Promise.all(panels);
      } catch {
        setLoadError("Couldn't load your profile. Check your connection and try again.");
      } finally {
        setLoading(false);
      }
    })();
  }, [navigate]);

  if (loading) return skelRole === 'lecturer' ? <LecturerHomeSkeleton /> : <DashboardSkeleton author={skelAuthor} />;
  if (loadError)
    return <ErrorState title="Couldn't load Home" message={loadError} />;
  // Admins have one front page: the admin Overview.
  if (profile?.role === 'admin') return <Navigate to="/admin" replace />;

  const firstName = profile?.first_name || 'Builder';
  // Review 3: the student's own Box Boy on their study cards.
  const myPersonaImg = (PERSONAS.find((p) => p.key === profile?.box_boy_persona) ?? PERSONAS[0]).img;
  const cleanEnrolled = enrolled.map((c) => (c || '').trim()).filter(Boolean);
  const shown = cleanEnrolled.length
    ? cleanEnrolled.map((course) => ({ course }))
    : courses.map((c) => ({ course: c.course }));
  const isAuthor = profile?.role === 'lecturer' || profile?.role === 'contributor';
  const roleLabel = profile?.role ? profile.role.charAt(0).toUpperCase() + profile.role.slice(1) : '';

  // BUG-012: electives leave with one tap (compulsory courses are
  // re-added by repairEnrollments on next Explore visit if removed).
  const unenroll = async (course: string) => {
    setUnenrolling(true);
    try {
      await api.enroll(course, false);
      setEnrolled((prev) => prev.filter((c) => c.toUpperCase().trim() !== course.toUpperCase().trim()));
    } catch {
      // card stays; retry from the course page
    } finally {
      setUnenrolling(false);
    }
  };
  // Delete one published topic version (own notes; admins can remove any).
  const deleteNote = async (id: string) => {
    setDeleting(id);
    setNoteError('');
    try {
      await api.noteDelete(id);
      setNotes((prev) => prev.filter((n) => n.id !== id));
    } catch {
      setNoteError("Couldn't delete that note. Check your connection and retry.");
    } finally {
      setDeleting(null);
    }
  };
  // Review 4: signed up from the lecturer link, approval still pending.
  // Nothing else opens until an admin approves (the tabs are hidden too).
  if (waitingLecturer)
    return (
      <div style={{ maxWidth: 'var(--shell, 480px)', margin: '0 auto', padding: '32px 20px 80px', textAlign: 'center' }}>
        <BoxBoy pose="wavePhone" width={120} />
        <h1 style={{ fontFamily: 'var(--fd)', fontWeight: 800, fontSize: 24, marginTop: 12 }}>
          Thanks{profile?.first_name ? `, ${profile.first_name}` : ''}. Your lecturer account is waiting for approval
        </h1>
        <p style={{ fontSize: 14, color: 'var(--text2)', lineHeight: 1.6, marginTop: 10 }}>
          An admin checks every lecturer sign-up before it opens. You'll get a notification and an email the moment it's approved. Until then there's nothing to set up.
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center', marginTop: 20 }}>
          <Link to="/me" className="btn btn--white btn--sm">Add your photo while you wait</Link>
          <button onClick={() => void cancelRequest()} disabled={cancellingReq} style={{ background: 'none', border: 'none', fontSize: 13, fontWeight: 700, color: 'var(--text2)', textDecoration: 'underline' }}>
            {cancellingReq ? 'Withdrawing…' : "I'm not a lecturer: withdraw"}
          </button>
        </div>
      </div>
    );
  // Lecturers get their own Home (design L07): today's class, their courses by
  // level. No notes publishing, contributions or timetable editing (Review Round 2).
  if (profile?.role === 'lecturer' && !isAdmin)
    return (
      <LecturerDashboard
        profile={profile}
        firstName={firstName}
        hasPhoto={!!(signInPhoto || (profile as unknown as { avatar_url?: string }).avatar_url)}
        catalog={Object.entries(catalog).map(([code, c]) => ({ code, title: c.title, levels: c.levels }))}
      />
    );
  if (isAuthor)
    return (
      <div style={{ maxWidth: 'var(--shell, 480px)', margin: '0 auto', paddingBottom: 80 }}>
        <HomeHero profile={profile!} firstName={firstName} />
        {gaps.length > 0 && (
          <div style={{ margin: '12px 16px 0', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 12, display: 'flex', gap: 10, alignItems: 'center' }}>
            <div style={{ flex: 1, fontSize: 13 }}><strong>Finish your profile</strong> <span style={{ color: 'var(--text2)' }}>— still missing {gapsText(gaps)}.</span></div>
            <Link to="/me" style={{ padding: '8px 16px', background: 'var(--u-amber)', color: 'var(--u-black)', borderBottom: '3px solid #c69a1a', borderRadius: 9999, textDecoration: 'none', fontWeight: 800, fontSize: 12, whiteSpace: 'nowrap' }}>
              {gaps.length === 1 && gaps[0] === 'a picture' ? 'Add photo' : 'Finish up'}
            </Link>
          </div>
        )}
        {astats && !isAdmin && (
          <div className="rise" style={{ margin: '12px 16px', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 16, display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 12, textAlign: 'center' }}>
            <div>
              <div className="stat-num" style={{ fontSize: 18 }}>{astats.topics}</div>
              <div style={{ fontSize: 11, color: 'var(--text2)' }}>Notes</div>
            </div>
            <div>
              <div className="stat-num" style={{ fontSize: 18 }}>{astats.courses}</div>
              <div style={{ fontSize: 11, color: 'var(--text2)' }}>Courses</div>
            </div>
            <div>
              <div className="stat-num" style={{ fontSize: 18 }}>{astats.students}</div>
              <div style={{ fontSize: 11, color: 'var(--text2)' }}>Students</div>
            </div>
            <div>
              <div className="stat-num" style={{ fontSize: 18 }}>{astats.completions}</div>
              <div style={{ fontSize: 11, color: 'var(--text2)' }}>Done</div>
            </div>
          </div>
        )}
        {isAdmin && platform && (
          <OversightCard platform={platform} activity={activity} mainAdmin={profile?.role === 'admin'} />
        )}
        <div style={{ margin: '16px 16px 0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={{ fontFamily: 'var(--fd)', fontWeight: 800 }}>Published notes</h2>
          <Link to="/browse" style={{ fontSize: 13, color: 'var(--u-good)', fontWeight: 700, textDecoration: 'none', display: 'flex', gap: 4, alignItems: 'center' }}>
            Browse {profile?.level ? `${profile.level} ` : ''}notes <ChevronRight size={14} />
          </Link>
        </div>
        {/* Lecturers only: contributors don't set timetables (Review Round 2). */}
        {profile?.role === 'lecturer' ? (
          <Link to="/my-classes" style={{ margin: '12px 16px 0', padding: 14, background: 'var(--u-green)', color: 'var(--u-black)', borderRadius: 12, display: 'flex', gap: 10, alignItems: 'center', textDecoration: 'none' }}>
            <BookOpen size={20} />
            <span style={{ flex: 1 }}>
              <span style={{ fontWeight: 800, display: 'block' }}>My Classes</span>
              <span style={{ fontSize: 12, opacity: 0.9 }}>Timetable + roster for the courses you teach</span>
            </span>
            <ChevronRight size={16} />
          </Link>
        ) : null}
        {(profile?.role === 'contributor' || profile?.role === 'lecturer') && myContribs.some((c) => c.assigned) && (
          <AuthorNextUp courses={myContribs.filter((c) => c.assigned).map((c) => c.course)} />
        )}
        {(profile?.role === 'contributor' || profile?.role === 'lecturer') && (
          <div style={{ margin: '16px 16px 0' }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
              <h2 style={{ fontFamily: 'var(--fd)', fontWeight: 800, flex: 1 }}>My courses</h2>
              <Link to="/messages" style={{ fontSize: 12, fontWeight: 700, color: 'var(--u-good)', textDecoration: 'none' }}>Messages{unreadMsgs ? ` · ${unreadMsgs}` : ''}</Link>
              {profile?.role === 'contributor' && <Link to={ROUTES.contributorWelcome} style={{ fontSize: 12, fontWeight: 700, color: 'var(--u-good)', textDecoration: 'none' }}>How it works</Link>}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 2, lineHeight: 1.5 }}>
              The courses an admin assigned you to write notes for ({myContribs.filter((c) => c.assigned).length} of {profile?.role === 'contributor' ? '2' : myContribs.filter((c) => c.assigned).length}). Each shows how many notes are live for students and how many of them you wrote.
            </div>
            <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {myContribs.length === 0 && (
                <div style={{ padding: 20, textAlign: 'center', color: 'var(--text2)', background: 'var(--surface)', border: '1px dashed var(--border)', borderRadius: 12, fontSize: 13 }}>
                  No courses assigned yet. An admin assigns your courses; they show here once they do.
                </div>
              )}
              {myContribs.map((c) => (
                <div key={c.course} style={{ padding: 12, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, display: 'flex', gap: 10, alignItems: 'center' }}>
                  {c.assigned && <Link to={`/messages/${encodeURIComponent(c.course)}`} aria-label={`Messages for ${c.course}`} style={{ display: 'flex', padding: 6, borderRadius: 10, background: 'var(--u-good-tint)', color: 'var(--u-good)' }}><MessageCircle size={16} /></Link>}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 800, fontSize: 14 }}>{c.course}</div>
                    <div style={{ fontSize: 11, color: 'var(--text2)' }}>{[c.level, (c.semester || '').replace(' Semester', '')].filter(Boolean).join(' · ') || 'Unscoped'}</div>
                    {(c.weeksLive || 0) > 0 && (
                      <div style={{ fontSize: 11, marginTop: 2, color: 'var(--text2)' }}>
                        {c.weeksLive} week{c.weeksLive === 1 ? '' : 's'} live · <span style={{ color: 'var(--u-good)', fontWeight: 700 }}>{c.weeksChecked || 0} checked by a lecturer</span>
                        {(c.weeksLive || 0) - (c.weeksChecked || 0) > 0 && <> · <span style={{ color: 'var(--u-warn-ink, #92400e)', fontWeight: 700 }}>{(c.weeksLive || 0) - (c.weeksChecked || 0)} waiting</span></>}
                      </div>
                    )}
                  </div>
                  <div style={{ textAlign: 'right', fontSize: 11, color: 'var(--text2)' }}>
                    <div><strong style={{ color: 'var(--text)', fontSize: 14 }}>{c.totalTopics}</strong> note{c.totalTopics === 1 ? '' : 's'} live</div>
                    <div>{c.topics} written by you{c.versions > c.topics ? ` · ${c.versions - c.topics} update${c.versions - c.topics === 1 ? '' : 's'}` : ''}</div>
                    {c.assigned && profile?.role === 'contributor' && (
                      <Link to={ROUTES.kit(c.course)} style={{ display: 'inline-block', marginTop: 4, fontSize: 12, fontWeight: 800, color: 'var(--u-good)', textDecoration: 'none' }}>Course kit ›</Link>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        <div style={{ margin: '12px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {notes.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--text2)', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12 }}>
              <BoxBoy pose="chairRelax" width={77} />
              <div style={{ marginTop: 8 }}>Nothing published yet. Open Studio to author your first week.</div>
            </div>
          ) : (
            (() => {
              // BUG-008: one row per topic showing ONLY the latest version;
              // older versions stay reachable in the reader, not in the list.
              // Lecture-scoped: L1·T1 and L2·T1 are different rows.
              const seen = new Map<string, { n: (typeof notes)[number]; older: number }>();
              for (const n of notes) {
                const k = `${n.course}::${n.week}::${n.lecture || 1}::${n.topic}`;
                const g = seen.get(k);
                if (!g) seen.set(k, { n, older: 0 });
                else g.older += 1;
              }
              return [...seen.values()].map(({ n, older }) => (
              <div key={n.id} style={{ padding: 14, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, display: 'flex', gap: 10, alignItems: 'center' }}>
                <Link to={`/learn/${encodeURIComponent(n.course)}/week/${n.week}?preview=1`} style={{ flex: 1, textDecoration: 'none', color: 'var(--text)', display: 'block' }}>
                  <div style={{ fontSize: 11, color: 'var(--u-good)', fontWeight: 800, letterSpacing: 1 }}>{n.course} · WEEK {n.week} · L{n.lecture || 1}·T{n.topic} · v{n.version}{older > 0 ? ` · ${older} older` : ''}</div>
                  <div style={{ fontWeight: 700, marginTop: 2 }}>{n.title || `Topic ${n.topic}`}</div>
                </Link>
                <button
                  onClick={() => setConfirmDelete(n.id)}
                  disabled={deleting === n.id}
                  aria-label={`Delete ${n.course} week ${n.week} topic ${n.topic} version ${n.version}`}
                  style={{ padding: 10, borderRadius: 10, background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--u-red)', opacity: deleting === n.id ? 0.5 : 1 }}
                >
                  <Trash2 size={16} />
                </button>
              </div>
              ));
            })()
          )}
        </div>
        {confirmDelete && (
          <ConfirmModal
            title="Delete this version?"
            body="The version is removed but older versions stay live for students."
            confirmLabel="Delete"
            busy={deleting !== null}
            onConfirm={() => {
              const id = confirmDelete;
              setConfirmDelete(null);
              void deleteNote(id);
            }}
            onCancel={() => setConfirmDelete(null)}
          />
        )}
      </div>
    );
  // Admin updates: the button shows only for viewers who can open its page
  // (role-gated pages would bounce everyone else straight back to Home).
  const updateSlides: UpdateSlide[] = liveUpdates.map((u) => {
    const linkOk = canOpenLink(u.link, profile?.role, isAdmin);
    return { id: 'live-' + u.id, pose: u.pose, tag: 'From Unify Learn', title: u.title, body: u.body, to: linkOk && u.link && u.link.startsWith('/') ? u.link : undefined, href: u.link && u.link.startsWith('https://') ? u.link : undefined, cta: u.cta || 'Open' };
  });
  // Continue-where-you-stopped leads the slideshow, opening the exact topic.
  // Owner, 22 Dec 2026: Figma S14 has no Resume card, so Resume leads the
  // slides (it was Home's first card since Review 4), with the quiz average.
  if (resume && resume.course) {
    const q = new URLSearchParams();
    if (resume.topic) q.set('t', String(resume.topic));
    if (resume.lecture && resume.lecture > 1) q.set('c', String(resume.lecture));
    const qs = q.toString();
    const quizLine = quizzes.taken > 0 ? ` ${quizzes.taken} ${quizzes.taken === 1 ? 'quiz' : 'quizzes'} taken · ${quizzes.avg}% average.` : ' A few minutes keeps the streak alive.';
    updateSlides.unshift({ id: 'resume', pose: 'readingStanding', tag: 'Pick up where you stopped', title: `${resume.course} · Week ${resume.week}${resume.topic ? ` · Topic ${resume.topic}` : ''}`, body: `You stopped here.${quizLine}`, to: `/learn/${encodeURIComponent(resume.course.trim())}/week/${resume.week}${qs ? `?${qs}` : ''}`, cta: 'Resume' });
  }
  if (shown.length === 0) updateSlides.push({ id: 'enroll', pose: 'peeking', tag: 'Start here', title: 'Add your courses', body: 'Find your department’s courses and the notes appear on Home.', to: '/courses/find', cta: 'Find courses' });
  if (needsMatric && (profile?.role || 'student') === 'student') {
    updateSlides.splice(resume ? 1 : 0, 0, { id: 'matric', pose: 'thumbsUpPhone', tag: 'Attendance', title: 'Link your matric number', body: 'So your attendance counts. It takes a minute, once.', to: `${ROUTES.attendanceSetup}?next=${encodeURIComponent('/home')}`, cta: 'Link now' });
  } else if (guide) {
    const slide: UpdateSlide = { id: 'guide', pose: 'targetSign', tag: guide.fresh ? 'Updated by your school' : 'Guide', title: guide.title, body: `${guide.steps} steps, in order, with where to go for each one.`, to: '/guide', cta: 'Open the guide' };
    if (guide.fresh) updateSlides.splice(resume ? 1 : 0, 0, slide);
    else updateSlides.push(slide);
  }
  if (passReady) updateSlides.push({ id: 'attend', pose: 'phoneOut', tag: 'In class', title: 'Your attendance pass', body: 'In class, open My pass and let your class rep or lecturer scan it.', to: '/attendance/pass', cta: 'My pass' });
  // Review 4: "Finish your profile" is a slide now, not a card above the courses.
  if (gaps.length > 0) {
    const onlyPhoto = gaps.length === 1 && gaps[0] === 'a picture';
    updateSlides.splice(updateSlides.length && updateSlides[0].id === 'resume' ? 1 : 0, 0, { id: 'profile', pose: 'peeking', tag: 'Your profile', title: 'Finish your profile', body: `Still missing ${gapsText(gaps)}.`, to: '/me', cta: onlyPhoto ? 'Add photo' : 'Finish up' });
  }
  updateSlides.push({ id: 'class', pose: 'thumbsUpPhone', tag: 'Your class', title: 'Notices from your class rep', body: 'Board posts and shared materials from your course live in Class.', to: '/class', cta: 'Open Class' });
  {
    const f = FACTS[new Date().getDate() % FACTS.length];
    updateSlides.push({ id: 'fact', pose: 'chairRelax', tag: f.tag, title: 'Did you know?', body: f.text });
  }
  // Figma S14: Compulsory and Electives groups (from the class course sheet);
  // anything else the student takes (carryovers, other levels) under Other
  // courses. With no sheet for their class, one plain list as before.
  const groups: { key: string; label: string; count: string; courses: string[] }[] = (() => {
    const all = shown.map((c) => c.course.trim());
    if (!kinds || (!kinds.compulsory.length && !kinds.electives.length)) return [{ key: 'all', label: '', count: '', courses: all }];
    const norm = (c: string) => c.toUpperCase().replace(/\s+/g, ' ').trim();
    const comp = new Set(kinds.compulsory.map(norm));
    const elec = new Set(kinds.electives.map(norm));
    const c1 = all.filter((c) => comp.has(norm(c)));
    const c2 = all.filter((c) => !comp.has(norm(c)) && elec.has(norm(c)));
    const c3 = all.filter((c) => !comp.has(norm(c)) && !elec.has(norm(c)));
    const n = (k: number) => `${k} ${k === 1 ? 'course' : 'courses'}`;
    return [
      { key: 'compulsory', label: 'Compulsory', count: n(c1.length), courses: c1 },
      { key: 'electives', label: 'Electives', count: kinds.offered ? `${c2.length} of ${kinds.offered} picked` : `${c2.length} picked`, courses: c2 },
      { key: 'other', label: 'Other courses', count: n(c3.length), courses: c3 },
    ].filter((g) => g.courses.length || (g.key === 'electives' && kinds.offered > 0));
  })();
  return (
    <div style={{ maxWidth: 'var(--shell, 480px)', margin: '0 auto', paddingBottom: 80 }}>
      {streakShow > 0 && <StreakScreen streak={streakShow} resume={resume} onClose={() => setStreakShow(0)} />}
      {/* Review 3: the CGPA target is hidden until setting it works properly. */}
      {/* Review 4: XP and streak sit in the header; the stats card is gone
          (the course count is the list itself). */}
      <HomeHero profile={profile!} firstName={firstName} showCgpa={CGPA_TARGET && profile?.role === 'student'} stats={{ xp, streak }} />

      {/* Figma S14: the update slides sit right under the header (Resume first). */}
      <div style={{ marginTop: 16 }}>
        <UpdatesSlider slides={updateSlides} />
      </div>

      {profile?.role === 'student' && <WelcomeBack firstName={firstName} resume={resume} />}

      {/* Review 3 (C7): class reps get a quiet tools row and Confirm today
          instead of the big "Send a live wire" button and the countdown. */}
      {profile?.role === 'student' && <ClassRepHome onRep={setIsRep} />}
      {/* Live wire: urgent messages only; hidden when nothing is live. */}
      {/* Review 3: no countdown for anyone; the card says it's for emergencies. */}
      <LiveWire allowSend={false} countdown={false} />

      {pendingReq && (
        <div style={{ margin: '0 16px 12px', background: 'var(--u-warn-tint)', border: '1px solid var(--border)', borderRadius: 12, padding: 16 }}>
          <div style={{ fontWeight: 800, fontSize: 15 }}>
            Welcome{profile?.first_name ? `, ${profile.first_name}` : ''} — your {pendingReq.role} application is with the admin
          </div>
          <div style={{ fontSize: 13, color: 'var(--text2)', marginTop: 4, lineHeight: 1.6 }}>
            Applied{pendingReq.level ? ` for ${pendingReq.level}` : ''}{pendingReq.courses?.length ? ` · ${pendingReq.courses.join(', ')}` : ''} ·
            sent {new Date(pendingReq.created_at).toLocaleDateString()}. Nothing is taken from you while you wait —
            full student access stays, and approval lands on your bell and email.
          </div>
          <button
            onClick={() => void cancelRequest()}
            disabled={cancellingReq}
            style={{ marginTop: 10, padding: '8px 16px', borderRadius: 9999, background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text2)', fontWeight: 700, fontSize: 12, opacity: cancellingReq ? 0.6 : 1 }}
          >
            {cancellingReq ? 'Withdrawing…' : 'Withdraw application'}
          </button>
        </div>
      )}

      {isAdmin && platform && (
        <OversightCard platform={platform} activity={activity} mainAdmin={profile?.role === 'admin'} />
      )}

      <div style={{ margin: '16px 16px 0', paddingTop: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ fontFamily: 'var(--fd)', fontWeight: 900, fontSize: 24 }}>Your courses</h2>
        <Link to="/courses/find" style={{ fontSize: 12, color: 'var(--u-good)', fontWeight: 800, textDecoration: 'none' }}>Manage ›</Link>
      </div>
      {shown.length === 0 ? (
        <div style={{ margin: '12px 16px', padding: 24, textAlign: 'center', color: 'var(--text2)', background: 'var(--surface)', border: '2px solid var(--border)', borderRadius: 16 }}>
          <BoxBoy pose="peeking" width={77} />
          <div style={{ marginTop: 8 }}>No courses yet. Add the ones you're taking this semester.</div>
          <Link to="/courses/find" style={{ display: 'inline-block', marginTop: 12, padding: '10px 22px', background: 'var(--u-amber)', color: 'var(--u-black)', borderRadius: 9999, textDecoration: 'none', fontWeight: 800, borderBottom: '4px solid #c69a1a' }}>
            Explore courses to enroll
          </Link>
        </div>
      ) : (
        groups.map((g) => (
          <section key={g.key} aria-label={g.label || 'Your courses'} style={{ margin: '12px 16px 0' }}>
            {g.label && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingTop: 4, marginBottom: 8 }}>
                <span style={{ display: 'flex', alignItems: 'baseline', gap: 8, fontSize: 12 }}>
                  <span style={{ fontWeight: 900, letterSpacing: 1, textTransform: 'uppercase' }}>{g.label}</span>
                  <span style={{ color: 'var(--text2)', fontWeight: 700 }}>{g.count}</span>
                </span>
                {g.key === 'electives' && <Link to="/courses/find" style={{ fontSize: 12, color: 'var(--u-good)', fontWeight: 800, textDecoration: 'none' }}>Change ›</Link>}
              </div>
            )}
            {/* Two columns; every card in a row as tall as the tallest. */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gridAutoRows: '1fr', gap: 8 }}>
              {g.courses.map((course, i) => {
                const meta = catalog[course.toUpperCase().trim()];
                const levels = meta?.levels || [];
                return (
                  <CourseCard
                    key={course}
                    index={i}
                    course={course}
                    title={meta?.title || ''}
                    staff={(meta?.staff || []).slice(0, 3)}
                    // PRIORITY: another level's course, when there are no groups to say so.
                    priority={!g.label && !!profile?.level && levels.length > 0 && !levels.includes(profile.level)}
                  />
                );
              })}
            </div>
          </section>
        ))
      )}

      {/* Figma S14: Daily goal and Term of the Day as two half tiles under the courses. */}
      {profile?.role === 'student' && shown.length > 0 && (
        <div style={{ margin: '16px 16px 0', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <DailyGoal tile />
          <Link to={ROUTES.dailyWord} aria-label="Term of the Day: guess today's key term in 6 tries" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 10, background: 'var(--u-black)', border: '1px solid var(--border)', borderRadius: 20, padding: 16, color: 'var(--u-on-dark)', textDecoration: 'none', minWidth: 0 }}>
            <TermTiles size={16} />
            <span style={{ fontWeight: 800, fontSize: 16 }}>Term of the Day</span>
            <span style={{ fontSize: 12, color: 'var(--u-on-dark-2)', marginTop: -6 }}>Guess it in 6 tries</span>
            <span style={{ marginTop: 'auto', padding: '6px 16px', borderRadius: 9999, background: 'var(--u-amber)', color: 'var(--u-black)', fontWeight: 900, fontSize: 15 }}>Play ›</span>
          </Link>
        </div>
      )}
      {/* Kept from before S14: Revise (once a topic is finished) and every game. */}
      {profile?.role === 'student' && shown.length > 0 && (
        <div style={{ margin: '12px 16px 0', display: 'flex', gap: 8 }}>
          {courses.some((c) => c.topics > 0) && (
            <Link to="/revision" style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 10, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, padding: '10px 12px', color: 'var(--text)', textDecoration: 'none' }}>
              <img src={myPersonaImg} alt="" width={28} height={28} loading="lazy" style={{ width: 28, height: 28, borderRadius: '50%', flexShrink: 0 }} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontWeight: 800, fontSize: 14 }}>Revise</span>
                <span style={{ display: 'block', fontSize: 11, color: 'var(--text2)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Quick recall cards from finished topics</span>
              </span>
              <RotateCcw size={16} color="var(--u-good)" />
            </Link>
          )}
          <Link to={ROUTES.games} style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 4, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, padding: '10px 14px', color: 'var(--u-good)', fontWeight: 800, fontSize: 13, textDecoration: 'none' }}>
            All games <ChevronRight size={14} />
          </Link>
        </div>
      )}

      {/* Courses kept on the phone: automatic on Wi-Fi, asks on mobile data (hidden otherwise). */}
      {profile?.role === 'student' && <div style={{ marginTop: 12 }}><OfflineSaver courses={shown.map((c) => c.course)} /></div>}
      {confirmUnenroll && (
        <ConfirmModal
          title={`Remove ${confirmUnenroll}?`}
          body="It leaves Home. You can add it back any time from Courses, and your XP and progress stay."
          confirmLabel="Remove"
          busy={unenrolling}
          onConfirm={() => {
            const code = confirmUnenroll;
            setConfirmUnenroll(null);
            void unenroll(code);
          }}
          onCancel={() => setConfirmUnenroll(null)}
        />
      )}

    </div>
  );
}

