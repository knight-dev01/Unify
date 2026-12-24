import { supabaseBrowser, clearRememberSession } from "./supabase";
import { log } from "./log";
// Offline write queue (progress/quiz/resume bank locally when offline).
// Import is function-level only — no init-time cycle with ./offline.
import { queueWrite } from "./offline";

// Backend is now the source of truth (Supabase Auth + Render API).
// Set VITE_USE_BACKEND=0 only to disable API calls (auth still needs Supabase).
export const USE_BACKEND = ((import.meta.env.VITE_USE_BACKEND ?? import.meta.env.USE_BACKEND ?? "1") as string) === "1";

// Built-in fallback (public URL; env vars override when set).
const FALLBACK_API_URL = 'https://unify-api-eu.onrender.com';
const API_URL = (
  ((import.meta.env.VITE_API_URL || import.meta.env.API_URL) as string | undefined) || FALLBACK_API_URL
).replace(/\/$/, '');

// Raw backend root (authoring studio lives here). Null until VITE_API_URL is set.
export function getApiUrl(): string | null {
  return API_URL || null;
}

let warmed = false;

// Fire-and-forget warmup: Render free tier sleeps when idle, first request
// can take 30-60s. Call once on app start so real calls find a warm server.
export function warmupApi(): void {
  if (warmed || !USE_BACKEND || !API_URL) return;
  warmed = true;
  log.info("api", `warmup ping ${API_URL}/healthz`);
  fetch(`${API_URL}/healthz`, { mode: "cors" }).catch(() => {
    log.warn("api", "warmup failed (cold start?) — will retry on first call");
    warmed = false;
  });
}

// Studio: fetch a pasted picture link through the API (the API checks it is a
// public https picture). Returns the picture as a Blob, or an error to show.
export async function fetchImageViaApi(url: string): Promise<{ blob?: Blob; error?: string }> {
  if (!API_URL) return { error: 'The server address is missing.' };
  const token = await sessionToken();
  try {
    const res = await fetch(`${API_URL}/v1/studio/fetch-image`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ url }),
    });
    if (!res.ok) {
      const j = (await res.json().catch(() => null)) as { error?: string } | null;
      return { error: j?.error || `That picture couldn't be fetched (${res.status}).` };
    }
    return { blob: await res.blob() };
  } catch {
    return { error: 'No connection to the server. Try again, or upload the picture instead.' };
  }
}

async function sessionToken(): Promise<string | null> {
  const sb = supabaseBrowser();
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function apiFetch<T>(path: string, init: RequestInit = {}, retries = 1, timeoutMs = 30000): Promise<T> {
  if (!API_URL) throw new Error("VITE_API_URL is not set");
  const started = Date.now();
  const method = (init.method || "GET").toUpperCase();
  const token = await sessionToken();
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  log.info("api", `→ ${method} ${path} ${token ? "(authed)" : "(anon)"}`);

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    let response = await fetch(`${API_URL}${path}`, { ...init, headers, signal: ctrl.signal });
    // Only a refresh that Supabase itself rejects proves the session is dead.
    // A network failure while refreshing keeps the student signed in.
    let refreshRejected = false;
    if (response.status === 401) {
      // Might be a transient multi-tab refresh race, not a dead session:
      // re-read the session once and retry before giving up.
      log.warn("api", `← 401 ${path} (retrying once with fresh session)`);
      try {
        const sb = supabaseBrowser();
        if (sb) {
          await sb.auth.getSession();
          let fresh = await sessionToken();
          if (!fresh || fresh === token) {
            const { data: r, error: rErr } = await sb.auth.refreshSession();
            const st = (rErr as { status?: number } | null)?.status;
            if (rErr) refreshRejected = typeof st === "number" && st >= 400 && st < 500;
            fresh = r.session?.access_token ?? null;
          }
          if (fresh && fresh !== token) {
            const retryRes = await fetch(`${API_URL}${path}`, {
              ...init,
              headers: { ...headers, Authorization: `Bearer ${fresh}` },
              signal: ctrl.signal,
            });
            if (retryRes.ok) {
              log.info("api", `← ${retryRes.status} ${path} (retry ok, ${Date.now() - started}ms)`);
              return (await retryRes.json()) as T;
            }
            response = retryRes;
            // A brand-new token refused too: the session really is over.
            if (retryRes.status === 401) refreshRejected = true;
          }
        }
      } catch {
        // fall through to dead-session handling below
      }
    }
    if (response.status === 401 && refreshRejected === false && (await sessionToken())) {
      // Refresh didn't settle it but wasn't rejected either (offline, Auth
      // slow): keep the session and let this one request fail.
      log.warn("api", `← 401 ${path} (keeping session: refresh not rejected)`);
    } else if (response.status === 401) {
      // Session truly dead (expired/revoked): clear it and send the user to sign in.
      // Public endpoints never 401, so this only fires for authed calls.
      // Local scope: never revoke another tab's newer session server-side.
      log.warn("api", `← 401 ${path} (session dead, signing out)`);
      try {
        await supabaseBrowser()?.auth.signOut({ scope: 'local' });
        clearRememberSession();
      } catch {
        // ignore sign-out errors
      }
      if (typeof window !== 'undefined' && window.location.pathname !== '/auth') {
        window.location.assign('/auth');
      }
    }
    const res = response;
    if (!res.ok) {
      let detail = "";
      let hint = "";
      let code = "";
      let existing: unknown = null;
      try {
        const body = (await res.json()) as {
          error?: string;
          message?: string;
          hint?: string;
          code?: string;
          existing?: unknown;
          details?: { fieldErrors?: Record<string, string[]> };
        };
        const firstIssue = Object.values(body.details?.fieldErrors || {}).flat()[0];
        detail = [body.error || body.message, firstIssue].filter(Boolean).join(" — ") || "";
        hint = body.hint || "";
        code = body.code || "";
        existing = body.existing ?? null;
      } catch {
        detail = "";
      }
      const err = new Error(`API ${res.status}${detail ? `: ${detail}` : ""}`);
      (err as { status?: number }).status = res.status;
      if (hint) (err as { hint?: string }).hint = hint;
      if (code) (err as { code?: string }).code = code;
      if (existing) (err as { existing?: unknown }).existing = existing;
      throw err;
    }
    log.info("api", `← ${res.status} ${path} (${Date.now() - started}ms)`);
    // Any successful write may change who the user is (onboarding, profile,
    // enrolment, role): never serve the memoised /v1/me after one.
    if (method !== "GET") clearMeCache();
    return (await res.json()) as T;
  } catch (e) {
    // Retry transient faults (cold starts, network blips) — never 4xx:
    // those are deterministic (bad input, unknown course) and retrying
    // them only multiplies failing requests.
    const status = (e as { status?: number })?.status;
    if (retries > 0 && !(status && status >= 400 && status < 500)) {
      log.warn("api", `↻ retry ${path} (${e instanceof Error ? e.message : "network error"})`);
      await new Promise((r) => setTimeout(r, 1500));
      return apiFetch<T>(path, init, retries - 1, timeoutMs);
    }
    log.error("api", `✕ ${method} ${path} failed (${e instanceof Error ? e.message : "network error"})`);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

export type University = { id: string; name: string; short_name?: string };
export type Profile = {
  id: string;
  first_name?: string;
  email?: string;
  university?: string;
  faculty?: string;
  department?: string;
  level?: string;
  grad_target?: number;
  role?: string;
  avatar_url?: string;
  notify_new_notes?: boolean;
  email_updates?: boolean;
  quiet_start?: string | null;
  quiet_end?: string | null;
  box_boy_persona?: string | null;
  semester?: string | null;
  semester_start?: string | null;
  semester_weeks?: number | null;
  cgpa_target?: number | null;
  cgpa_current?: number | null;
  hide_cgpa?: boolean;
};

export type LiveWire = {
  id: string; message: string; author: string; role: string; scope: string; course: string; level: string; department: string;
  label: 'starts' | 'deadline' | 'ends'; endsAt: string; createdAt: string; mine: boolean; canEnd: boolean;
};
export type LiveWireTarget = { scope: 'all' | 'faculty' | 'department' | 'class' | 'course'; faculty?: string; department?: string; level?: string; course?: string; label: string };

export type SchoolGuide = {
  institution: string;
  title: string;
  intro: string;
  steps: { title: string; body: string; where: string }[];
  published: boolean;
  updated_at: string;
};

export type AdminUser = {
  id: string;
  first_name?: string;
  email?: string;
  university?: string;
  faculty?: string;
  department?: string;
  level?: string;
  role?: string;
  is_admin?: boolean;
  created_at?: string;
};

export type TopicVersionMeta = {
  id: string;
  version: number;
  authorId: string | null;
  createdAt: string;
};

export type TopicMeta = {
  topic: number;
  lecture: number;
  version: number;
  id: string;
  title: string;
  authorId: string | null;
  versions: TopicVersionMeta[];
};

/** Window event: the notification list changed here, so the bell should recount. */
export const NOTIFS_CHANGED = 'unify:notifs-changed';

export type NotificationItem = {
  id: string;
  type: string;
  title: string;
  body: string;
  course?: string | null;
  week?: number | null;
  topic?: number | null;
  link?: string | null;
  read?: boolean;
  pinned?: boolean;
  created_at?: string;
};

export type NoteAuthor = { name: string; avatar: string };
export type SlotChange = { status: 'cancelled' | 'moved' | 'unconfirmed' | 'confirmed' | 'late'; start: string; end: string; venue: string; note: string };
export type ClassSlot = { id: string; course: string; day: number; start: string; end: string; venue: string; lecturer: string; meetLink?: string; date?: string; change?: SlotChange | null };
export type RosterStudent = { id: string; name: string; email: string; level: string; topicsDone: number; quizzesTaken: number; lastActive: string | null };
export type AdminContentTopic = { topic: number; lecture: number; versions: number; title: string };
export type AdminContentWeek = { week: number; title: string; topics: AdminContentTopic[] };
export type AdminContentCourse = {
  code: string;
  title: string;
  level: string;
  semester: string;
  weekCount: number;
  topicCount: number;
  weeks: AdminContentWeek[];
};

export type KitWeek = { week: number; title: string; summary: string; comingSoon: boolean };
export type KitOutline = { id: string; course: string; status: 'draft' | 'live'; weeks: KitWeek[] } | null;
export type KitPaperSummary = { id: string; course: string; session: string; kind: string; instructions: string; status: string; questionCount: number };
export type KitState = { outline: KitOutline; papers: KitPaperSummary[] };
/** A wrong choice students see next to a step's right answer, and the mistake it tests. */
export type KitChoice = { text: string; mistake: string };
export type KitPackStep = { id: string; position: number; text: string; checked: boolean; kind?: string; title?: string; choices?: KitChoice[] };
export type KitPackQuestion = { questionId: string; position: number; text: string; packText?: string; marks: number; week?: number | null; diagramNeeded?: boolean; diagramUrl?: string; state: 'checked' | 'to_check' | 'not_started'; steps?: KitPackStep[] };
export type KitPack = { id: string; paperId: string; session: string; kind: string; title: string; status: string; questions: KitPackQuestion[] };
export type KitLiveStep = { id: string; position: number; text: string; title?: string; choices?: KitChoice[] };
export type KitLivePackQuestion = { questionId: string; position: number; text: string; marks: number; steps: KitLiveStep[] };
export type KitLivePack = { id: string; paperId: string; session: string; kind: string; title: string; questions: KitLivePackQuestion[] };
export type KitLivePaperQuestion = { id: string; position: number; text: string; marks: number; week: number | null; diagramNeeded: boolean; diagramUrl?: string };
export type KitLivePaper = { id: string; session: string; kind: string; instructions: string; questions: KitLivePaperQuestion[] };
export type KitPaperQuestionIn = { text: string; marks: number; week?: number | null; diagramNeeded?: boolean; diagramUrl?: string };
export type KitLive = { outline: { weeks: KitWeek[] } | null; papers: KitLivePaper[]; packs: KitLivePack[] };

export type MeResponse = { onboarded: boolean; profile: Profile | null; isAdmin: boolean; courses: string[]; avatar: string; pendingRole?: 'lecturer' | 'contributor' | null; resume: { course: string; week: number; topic: number; lecture: number } | null };

// Short-TTL memo for me(): the layout gate + every route each call it on
// navigation — without this every page change costs a full round trip.
// 15s is stale-safe (role changes are admin-driven and rare). Cleared on
// sign-out and fresh sign-in so account switches never read another
// user's profile.
let meCache: { at: number; data: MeResponse } | null = null;
// In-flight /v1/me: the layout, the role gate and the page all ask at once on
// first load — they share one request instead of each hitting the server.
// meGen bumps on every invalidation so a request started before a write or
// sign-out never repopulates the cache or gets handed to a later caller.
let meInflight: Promise<MeResponse> | null = null;
let meGen = 0;
/** The profile if it was fetched in the last few seconds, else null (never fetches). */
export function peekMe(): MeResponse | null {
  return meCache && Date.now() - meCache.at < 15000 ? meCache.data : null;
}
export function clearMeCache(): void {
  meCache = null;
  meInflight = null;
  meGen++;
}


// ---- Head of Class + attendance ----
export type OwnSlot = { id: string; day: number; start: string; end: string; title: string; venue: string };
export type PracticeQuestion = { id: string; week: number | null; question: string; options: string[]; correctIndex: number; explanation: string; mine: boolean };
export type PracticeStep = { key: string; questionId: string | null; question: string; options: string[]; correctIndex: number; explanation: string; week: number | null };
export type PracticeLevel = { key: string; title: string; subtitle: string; steps: PracticeStep[] };
export type PracticeProgress = Record<string, { done: boolean; best: number; total: number }>;
export type PracticeStepStats = { levels: { key: string; title: string; attempts: number; questions: { key: string; position: number; question: string; asked: number; wrongPct: number; avgMs: number | null }[] }[] };
export type PostKind = 'announcement' | 'tip' | 'reminder' | 'test' | 'assignment' | 'exam' | 'notice';
export type BugReport = { id: string; what: string; doing: string; page: string; appVersion: string; device: string; status: 'open' | 'resolved'; resolvedAt: string | null; createdAt: string; by: { name: string; role: string; email: string } };
export type HocPost = {
  id: string; type: 'announcement' | 'tip' | 'question' | 'poll'; title: string | null; content: string; createdAt: string; author: string; mine: boolean;
  byRep?: boolean;
  poll?: { options: string[]; counts: number[]; total: number; myVote: number | null; closesAt: string | null; closed: boolean };
  question?: { answer: string | null; answeredBy: string | null; answeredAt: string | null; same: number; iSame: boolean };
};
export type CourseAttendance = {
  course: string;
  canTake: boolean;
  mine: { held: number; attended: number; weeks: { week: number; held: number; attended: number; classes?: { at: string; came: boolean }[] }[] };
  listed?: number | null;
  slots: { id: string; day: number; start: string; end: string; venue: string }[];
  registers: { id: string; week: number | null; label: string; opensAt: string; open: boolean; present: number }[];
};
// Course page lecturers with their weeks (Review 3, C1/C10).
export type CourseLecturer = {
  name: string;
  weekFrom: number | null;
  weekTo: number | null;
  lecturer: { id: string; name: string; title: string; department: string; avatar: string; persona: string } | null;
};
export type CourseLecturers = { course: string; intro: string; set: boolean; canEdit: boolean; lecturers: CourseLecturer[]; onApp: { id: string; name: string }[] };
export type AttendanceSession = { id: string; course: string; online?: boolean; code: string; rotatesAt: string; rotateSeconds: number; week: number | null; label?: string; slotId?: string; opensAt: string; closesAt: string; open: boolean; startedBy?: { name: string; role: string; mine: boolean } };
export type CgpaCourse = { code: string; title: string; status: 'done' | 'priority' | 'not_yet'; units: number; grade: number | null };
export type CgpaData = { cgpaCurrent: number | null; cgpaTarget: number | null; hideCgpa: boolean; unitsDone: number | null; unitsTotal: number | null; degreeYears?: number | null; level: string | null; courses: CgpaCourse[] };
/** A part of a long week the AI could not convert; `at` = topics before it, `quiz` = it was the part that writes the week quiz. */
export type FailedPart = { index: number; total: number; at: number; quiz: boolean; reason: string; text: string };

export type Material = { id: string; week: number; type: 'slides' | 'notes' | 'past-paper'; title: string; url: string; createdAt: string; mine: boolean };
export type AttendanceRegister = {
  session: AttendanceSession | null;
  // onList: null until the class rep uploads a class list for this course.
  present: { studentId: string; entryId: string; at: string; name: string; matric: string; avatar: string; persona: string; method: 'scan' | 'typed' | 'code'; by: string; onList: boolean | null }[];
  // Everyone on the class list not marked yet (empty without a class list).
  absent: { entryId: string; name: string; matric: string; joined: boolean; notTaking: boolean }[];
  listed: number | null;
  lists: string[];
  enrolled: number;
};
export type StudentCard = { id: string; name: string; matric: string; level: string; department: string; avatar: string; persona: string };
export type AttendancePass = { token: string; rotatesAt: string; rotateSeconds: number; student: StudentCard };
export type ScanResult = { status: 'marked' | 'already' | 'not_enrolled' | 'not_on_list'; method?: 'scan' | 'typed'; course: string; student: StudentCard; onList?: boolean | null };

// Class lists (HOC uploads, students claim their entry).
export type ClassListMe = {
  list: { department: string; level: string; size: number } | null;
  entry: { name: string; matric: string; method: string; verifiedEmail: boolean } | null;
  request: { matric: string; reason: 'not_on_list' | 'already_claimed'; at: string } | null;
  emailPending: { email: string } | null;
  emailFormat: string;
};
export type ClaimOutcome =
  | { status: 'claimed'; entry: { name: string; matric: string } }
  | { status: 'sent_to_hoc'; reason: 'not_on_list' | 'already_claimed' }
  | { status: 'not_found'; reason: 'not_on_list' | 'already_claimed' }
  | { status: 'no_list' };
export type ClassListEntry = { id: string; name: string; matric: string; claimed: boolean; claimedBy: string; avatar?: string; persona?: string; claimMethod: string; verifiedEmail: boolean; removed: boolean };
export type ClassListClaim = {
  id: string; reason: 'not_on_list' | 'already_claimed'; matric: string; name: string; account: string; accountEmail: string;
  verifiedEmail: string; note: string; at: string; entry: { id: string; name: string; claimedBy: string } | null;
};
export type ClassListLog = { id: string; action: string; detail: Record<string, unknown>; at: string; by: string };
export type HocClass = { id: string; course: string; start: string; end: string; venue: string; status: string; newStart: string; newVenue: string; past: boolean };
export type ClassRules = { confirmWhen: 'evening' | '2h' | '1h'; cancelBy: 'evening' | '2h' | '1h' | 'any'; set: boolean };
export type ClassListData = {
  list: { id: string; department: string; level: string; institution: string; updatedAt: string } | null;
  class: { department: string; level: string; institution: string };
  entries: ClassListEntry[];
  claims: ClassListClaim[];
  log: ClassListLog[];
};
export type ParsedClassRow = {
  line: number; name: string; matric: string;
  issue?: 'duplicate' | 'no_name' | 'odd_matric';
  existing: { name: string; removed: boolean } | null;
};
export type ClassListParse = { rows: ParsedClassRow[]; problems: { line: number; text: string; issue: 'no_matric' }[]; skipped: number; source: string };

// Authenticated file download (CSV exports): fetch with the session token, save as a file.
export async function apiDownload(path: string, filename: string): Promise<void> {
  const token = await sessionToken();
  const res = await fetch(`${API_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) {
    let msg = '';
    try { msg = ((await res.json()) as { error?: string }).error || ''; } catch { /* not JSON */ }
    const err = new Error(`API ${res.status}${msg ? `: ${msg}` : ''}`);
    (err as { status?: number }).status = res.status;
    throw err;
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] || filename;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export type PerfPoint = { t: number; n: number; e4: number; e5: number; p50: number; p95: number; max: number };
export type PerfSnapshot = {
  minutes: number;
  from: number;
  to: number;
  serverTime: number;
  total: PerfPoint[];
  totals: Omit<PerfPoint, 't'> & { rpm: number; errRate: number };
  modules: (Omit<PerfPoint, 't'> & { name: string; rpm: number; errRate: number; series: PerfPoint[] })[];
  system: { uptimeSec: number; rssMb: number; heapMb: number; lagMaxMs: number; lag: { t: number; ms: number }[]; db: { t: number; ms: number; ok: boolean }[]; node: string };
  vitals: { page: string; metric: string; n: number; p50: number; p75: number }[];
  alerts: { at: string; signature: string; kind: string; message: string; emailed: boolean; note?: string }[];
};

export type HomeUpdate = { id: string; title: string; body: string; link?: string; cta?: string; pose: import('../components/redesign/brand').Pose; endsAt?: string; createdAt?: string };

export type ScheduledReminder = {
  id: string; title: string; body: string; link: string;
  audience: 'all' | 'students' | 'lecturers' | 'staff';
  sendAt: string; days: number[]; active: boolean; lastSentOn: string | null;
};

/** Every course game whose score is saved. The route path ends with this id. */
export type GameId = 'keywords' | 'crossword' | 'match' | 'truefalse' | 'gapfill';

export const api = {
  universities: () => apiFetch<University[]>("/v1/universities"),
  settings: () => apiFetch<{ currentSemester: string; semesterStart?: string | null; semesterWeeks?: number; semesterEnded?: boolean }>("/v1/settings"),
  me: () => {
    if (meCache && Date.now() - meCache.at < 15000) return Promise.resolve(meCache.data);
    if (meInflight) return meInflight;
    const gen = meGen;
    const p = apiFetch<MeResponse>("/v1/me").then(
      (d) => {
        if (gen === meGen) {
          meCache = { at: Date.now(), data: d };
          meInflight = null;
        }
        return d;
      },
      (e) => {
        if (gen === meGen) meInflight = null;
        throw e;
      }
    );
    meInflight = p;
    return p;
  },
  updateMe: (payload: Record<string, unknown>) =>
    apiFetch<{ ok: boolean; profile: Profile }>("/v1/me", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  onboarding: (payload: Record<string, unknown>) =>
    apiFetch<{ ok: boolean; profile: Profile }>("/v1/onboarding", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  week: (course: string, week: number) =>
    apiFetch<{ course: string; week: number; title: string; subtitle: string; note_json: unknown; topicMeta?: TopicMeta[]; lectures?: number[]; authors?: NoteAuthor[]; lecturerCheck?: { checked: boolean; by: string; at: string } }>(
      `/v1/courses/${encodeURIComponent(course)}/weeks/${week}`
    ),
  progress: (course: string, week: number, topic: number, lectureNo = 1) => {
    const body = JSON.stringify({ course, week, topic, lectureNo });
    // Offline-first: completing while offline banks locally and syncs on
    // reconnect — XP is never lost to a dead connection.
    if (queueWrite('/v1/progress', body)) return Promise.resolve({ ok: true, xp: 0, streak: 0 });
    return apiFetch<{ ok: boolean; xp: number; streak: number }>('/v1/progress', {
      method: 'POST',
      body,
    });
  },
  /** Left a game or topic midway: 5 XP off at once. */
  leftMidway: (b: { kind: 'game' | 'topic'; course: string; week: number; what: string }) =>
    apiFetch<{ ok: boolean; xp: number }>('/v1/xp/left', { method: 'POST', body: JSON.stringify(b) }, 0),
  stats: () =>
    apiFetch<{ xp: number; streak: number; courses: { course: string; topics: number }[]; quizzesTaken: number; quizAvg: number }>("/v1/stats"),
  progressGet: (course: string, week: number) =>
    apiFetch<{ done: ({ topic: number; lecture: number } | number)[] }>(`/v1/progress?course=${encodeURIComponent(course)}&week=${week}`),
  enroll: (course: string, enroll: boolean) =>
    apiFetch<{ ok: boolean; enrolled: string[] }>('/v1/enrollments', {
      method: 'POST',
      body: JSON.stringify({ course, enroll }),
    }),
  repairEnrollments: () =>
    apiFetch<{ ok: boolean; restored: number; enrolled: string[] }>('/v1/enrollments/repair', {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  resume: (course: string, week: number, topic: number, lecture = 1) => {
    const body = JSON.stringify({ course, week, topic, lectureNo: lecture });
    // Bookmarks are low-value offline (the local tab already holds
    // position) — queue quietly, never error.
    if (queueWrite('/v1/resume', body)) return Promise.resolve({ ok: true });
    return apiFetch<{ ok: boolean }>('/v1/resume', {
      method: 'POST',
      body,
    });
  },
  authored: () =>
    apiFetch<{ notes: { id: string; course: string; week: number; topic: number; lecture: number; version: number; title: string }[] }>('/v1/authored'),
  authorStats: () =>
    apiFetch<{ courses: number; topics: number; versions: number; students: number; completions: number; quizzesTaken: number; quizAvg: number }>('/v1/author/stats'),
  courseWeeks: (course: string) => {
    // Never request a blank code: it 404s by design and would only spam
    // retries (this exact storm showed up in production logs).
    if (!course || !course.trim()) return Promise.reject(new Error('No course selected.'));
    return apiFetch<{ weeks: { week: number; title: string; subtitle: string; authors: NoteAuthor[] }[] }>(
      `/v1/courses/${encodeURIComponent(course.trim())}/weeks`
    );
  },
  // asked / wrong: positions in the week's quiz, for the lecturer's most-missed report.
  quizAttempt: (course: string, week: number, score: number, total: number, answers?: { asked: number[]; wrong: number[] }) => {
    const body = JSON.stringify({ course, week, score, total, ...(answers || {}) });
    // Quiz results bank locally offline and flush on reconnect.
    if (queueWrite('/v1/quiz/attempt', body)) return Promise.resolve({ ok: true });
    return apiFetch<{ ok: boolean }>('/v1/quiz/attempt', {
      method: 'POST',
      body,
    });
  },
  convert: (payload: {
    course: string;
    week: number;
    title?: string;
    subtitle?: string;
    learningOutcome?: string;
    tags?: string[];
    segmentationMode?: string;
    rawNotesText: string;
    /** Studio S-R: the server writes the finished build into my draft for this week. */
    saveToDraft?: boolean;
  }) =>
    // Async jobs: the POST only plans the split and returns instantly;
    // poll convertStatus for part progress. Generous timeout for safety.
    apiFetch<{ jobId: string; parts: number; split: boolean }>(
      '/api/convert',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      1,
      60000
    ),
  /** Studio: a new question of the same type for the given section text (author-only). */
  regenerateQuestion: (payload: {
    course: string;
    week: number;
    topic?: string;
    context: string;
    question: import('../types/note').MiniCheckQuestion;
    /** Handoff 6.4: again (default), easier, harder or a different angle. */
    direction?: 'again' | 'easier' | 'harder' | 'angle';
  }) =>
    apiFetch<{ question: import('../types/note').MiniCheckQuestion }>(
      '/api/studio/ai/question',
      { method: 'POST', body: JSON.stringify(payload) },
      1,
      60000
    ),
  /** Handoff Add sheet "Or ask AI": one block written from an instruction, for the contributor to check. */
  askAiBlock: (payload: { course: string; week: number; topic?: string; context: string; instruction: string }) =>
    apiFetch<{ block: import('../types/note').ContentBlock }>(
      '/api/studio/ai/block',
      { method: 'POST', body: JSON.stringify(payload) },
      1,
      60000
    ),
  /** Studio "Upload photos": page photos (base64, in order) read into plain text. */
  transcribePhotos: (images: { mime: string; data: string }[]) =>
    apiFetch<{ text: string; readable?: boolean; reason?: string }>(
      '/api/studio/ai/transcribe',
      { method: 'POST', body: JSON.stringify({ images }) },
      1,
      120000
    ),
  convertStatus: (jobId: string) =>
    apiFetch<
      | { status: 'working'; partsTotal: number; partsDone: number; currentModel: string }
      | {
          status: 'done';
          note: unknown;
          validation: { valid: boolean; errors?: unknown };
          provider: string;
          model: string;
          split: boolean;
          parts: { index: number; topics: number; model: string; attempts: number }[];
          warnings: string[];
          /** Parts that still failed after retries; the rest of the week came back. Older servers omit it. */
          failedParts?: FailedPart[];
        }
    >(`/api/convert/${encodeURIComponent(jobId)}`, {}, 0, 60000),
  validateNote: (note: unknown) =>
    apiFetch<{ valid: boolean; errors?: unknown }>('/api/validate', {
      method: 'POST',
      body: JSON.stringify(note),
    }),
  formatPack: () => apiFetch<{ prompt: string }>('/api/format'),
  publish: (payload: { course: string; week: number; title?: string; subtitle?: string; noteJson: unknown; mode?: 'add' | 'replace' }) =>
    apiFetch<{ ok: boolean; course: string; week: number; versions: { topic: number; lecture: number; version: number; id: string }[] }>('/v1/publish', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  topicPublish: (payload: { course: string; week: number; topic: number; lectureNo?: number; title?: string; noteJson: unknown; mode?: 'add' | 'replace' }) =>
    apiFetch<{ ok: boolean; id: string; version: number }>('/v1/topics/publish', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  topicList: (course: string, week: number) =>
    apiFetch<{ topics: TopicMeta[] }>(`/v1/courses/${encodeURIComponent(course)}/weeks/${week}/topics`),
  noteGet: (id: string) =>
    apiFetch<{ id: string; course: string; week: number; topic: number; version: number; title: string; noteJson: unknown; authorId: string | null }>(`/v1/notes/${id}`),
  noteDelete: (id: string) =>
    apiFetch<{ ok: boolean; remaining: number }>(`/v1/notes/${id}`, { method: 'DELETE' }),
  notifications: (limit = 20) =>
    apiFetch<{ notifications: NotificationItem[]; unread: number }>(`/v1/notifications?limit=${limit}`),
  notificationsMarkRead: (payload: { ids?: string[]; all?: boolean }) =>
    apiFetch<{ ok: boolean }>('/v1/notifications/read', { method: 'POST', body: JSON.stringify(payload) }),
  notificationDelete: (id: string) =>
    apiFetch<{ ok: boolean }>(`/v1/notifications/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  notificationsClear: () =>
    apiFetch<{ ok: boolean }>('/v1/notifications', { method: 'DELETE' }),
  pushSubscribe: (endpoint: string, keys: { p256dh: string; auth: string }) =>
    apiFetch<{ ok: boolean }>('/v1/push/subscribe', { method: 'POST', body: JSON.stringify({ endpoint, keys }) }),
  pushUnsubscribe: (endpoint?: string) =>
    apiFetch<{ ok: boolean }>('/v1/push/unsubscribe', { method: 'POST', body: JSON.stringify(endpoint ? { endpoint } : {}) }),
  shareCreate: (course: string, week: number, ttlHours: number) =>
    apiFetch<{ ok: boolean; token: string; expires_at: string; views: number }>('/v1/share', { method: 'POST', body: JSON.stringify({ course, week, ttlHours }) }),
  shareGet: (token: string) =>
    apiFetch<{ course: string; week: number; title: string; subtitle: string; note_json: unknown; topicMeta: TopicMeta[]; share: { token: string; expires_at: string; views: number } }>(`/v1/share/${encodeURIComponent(token)}`),
  shareMine: () =>
    apiFetch<{ links: { token: string; course: string; week: number; expires_at: string; views: number; created_at: string }[] }>('/v1/share/mine'),
  shareDelete: (token: string) =>
    apiFetch<{ ok: boolean }>(`/v1/share/${encodeURIComponent(token)}`, { method: 'DELETE' }),
  adminAnnounce: (title: string, body: string, link?: string, opts?: { pin?: boolean; email?: boolean }) =>
    apiFetch<{ ok: boolean; reached: number; emailTo?: number }>('/v1/admin/announce', { method: 'POST', body: JSON.stringify({ title, body, link, ...(opts || {}) }) }),
  // Scheduled reminders (migration 0050).
  myReminders: () => apiFetch<{ on: boolean; times: string[]; custom: boolean; lateNight?: boolean }>('/v1/me/reminders'),
  saveMyReminders: (patch: { on?: boolean; times?: string[] | null; lateNight?: boolean }) =>
    apiFetch<{ ok: boolean }>('/v1/me/reminders', { method: 'PUT', body: JSON.stringify(patch) }),
  studioDiagram: (image: string, course: string, week: number) =>
    apiFetch<{ ok: boolean; url: string }>('/v1/studio/diagram', { method: 'POST', body: JSON.stringify({ image, course, week }) }),
  testMyReminder: () => apiFetch<{ ok: boolean; sent?: number; devices?: number; vapid?: boolean }>('/v1/me/reminders/test', { method: 'POST', body: '{}' }),
  adminReminders: () => apiFetch<{ reminders: ScheduledReminder[] }>('/v1/admin/reminders'),
  adminReminderCreate: (r: Omit<ScheduledReminder, 'id' | 'lastSentOn'>) =>
    apiFetch<{ reminder: ScheduledReminder }>('/v1/admin/reminders', { method: 'POST', body: JSON.stringify(r) }),
  adminReminderUpdate: (id: string, patch: Partial<Omit<ScheduledReminder, 'id' | 'lastSentOn'>>) =>
    apiFetch<{ reminder: ScheduledReminder }>(`/v1/admin/reminders/${id}`, { method: 'PUT', body: JSON.stringify(patch) }),
  adminReminderDelete: (id: string) => apiFetch<{ ok: boolean }>(`/v1/admin/reminders/${id}`, { method: 'DELETE' }),
  adminReminderTest: (id: string) => apiFetch<{ ok: boolean }>(`/v1/admin/reminders/${id}/test`, { method: 'POST', body: '{}' }),
  adminEmailTest: (to: string) =>
    apiFetch<{ ok: boolean; status: number; body: string; sender: string; keySet: boolean; fromSet: boolean; budget?: { sent: number; limit: number; appLimit: number } }>('/v1/admin/email/test', { method: 'POST', body: JSON.stringify({ to }) }),
  adminContent: () =>
    apiFetch<{ courses: AdminContentCourse[] }>('/v1/admin/content'),
  adminActivity: () =>
    apiFetch<{
      recentUsers: { first_name: string; email: string; role: string; created_at: string }[];
      recentNotes: { course: string; week: number; topic: number; version: number; title: string; created_at: string }[];
    }>('/v1/admin/activity'),
  adminTrends: () =>
    apiFetch<{
      signups: { day: string; count: number }[];
      notes: { day: string; count: number }[];
      xp: { day: string; count: number }[];
    }>('/v1/admin/trends'),
  adminStats: () =>
    apiFetch<{
      users: number;
      byRole: Record<string, number>;
      weeks: number;
      topics: number;
      courses: number;
      xpTotal: number;
    }>('/v1/admin/stats'),
  adminUsers: (q = '', role = '') =>
    apiFetch<{ users: AdminUser[] }>(`/v1/admin/users?q=${encodeURIComponent(q)}&role=${encodeURIComponent(role)}`),
  adminCourseAssignments: () =>
    apiFetch<{ courses: { code: string; title: string; levels: string[]; semesters: string[]; assignees: { id: string; name: string; role: string }[] }[] }>('/v1/admin/course-assignments'),
  adminAssignCourse: (code: string, userId: string, overCapReason?: string) =>
    apiFetch<{ ok: boolean }>(`/v1/admin/courses/${encodeURIComponent(code)}/assign`, { method: 'POST', body: JSON.stringify({ userId, overCapReason }) }),
  adminUnassignCourse: (code: string, userId: string) =>
    apiFetch<{ ok: boolean }>(`/v1/admin/courses/${encodeURIComponent(code)}/assign/${userId}`, { method: 'DELETE' }),
  adminContributors: (f: { level?: string; department?: string; q?: string } = {}) =>
    apiFetch<{ users: (AdminUser & { courses?: string[] })[] }>(`/v1/admin/users?role=contributor&courses=1&limit=200&q=${encodeURIComponent(f.q || '')}&level=${encodeURIComponent(f.level || '')}&department=${encodeURIComponent(f.department || '')}`),
  adminPatchUser: (id: string, payload: { role?: string; is_admin?: boolean; level?: string }) =>
    apiFetch<{ ok: boolean }>(`/v1/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  adminUserCourses: (id: string) =>
    apiFetch<{ courses: { course: string; kind: string }[] }>(`/v1/admin/users/${id}/courses`),
  adminSetUserCourses: (id: string, courses: string[], overCapReason?: string) =>
    apiFetch<{ ok: boolean; courses: string[] }>(`/v1/admin/users/${id}/courses`, { method: 'PUT', body: JSON.stringify({ courses, overCapReason }) }),
  adminSetSemester: (semester: string, calendar?: { start?: string; weeks?: number }) =>
    apiFetch<{ ok: boolean; currentSemester: string }>('/v1/admin/settings/semester', { method: 'PUT', body: JSON.stringify({ semester, ...(calendar || {}) }) }),
  adminPromote: () =>
    apiFetch<{ ok: boolean; promoted: number; graduated: number }>('/v1/admin/users/promote', { method: 'POST', body: JSON.stringify({}) }),
  adminDeleteUser: (id: string) => apiFetch<{ ok: boolean }>(`/v1/admin/users/${id}`, { method: 'DELETE' }),
  adminModels: (refresh = false) =>
    apiFetch<{ provider: string; default: string; models: { model: string; failures: number; last_ok: string | null }[] }>(
      `/v1/admin/models${refresh ? '?refresh=1' : ''}`
    ),
  adminModelsReset: (model?: string) =>
    apiFetch<{ ok: boolean }>('/v1/admin/models/reset', { method: 'POST', body: JSON.stringify(model ? { model } : {}) }),
  adminInvite: (email: string, role: string) =>
    apiFetch<{ ok: boolean }>('/v1/admin/users/invite', { method: 'POST', body: JSON.stringify({ email, role }) }),
  courses: (level = '', semester = '') => {
    const p = new URLSearchParams();
    if (level) p.set('level', level);
    if (semester) p.set('semester', semester);
    const q = p.toString();
    return apiFetch<{ code: string; title: string; levels: string[]; semesters: string[]; weeks: number; lecturers: string[]; staff: { name: string; avatar: string; persona?: string }[] }[]>(`/v1/courses${q ? `?${q}` : ''}`);
  },
  // The courses a class takes (department code + level), from the faculty's course sheet.
  coursesForClass: (department: string, level: string, semester = '') => {
    const p = new URLSearchParams({ department, level });
    if (semester) p.set('semester', semester);
    return apiFetch<{ courses: { code: string; title: string; status: 'C' | 'R' | 'E' }[] }>(`/v1/courses/for-class?${p.toString()}`);
  },
  courseSearch: (q: string, level = '') => {
    const p = new URLSearchParams({ q });
    if (level) p.set('level', level);
    return apiFetch<{ code: string; title: string; levels: string[]; semesters: string[]; weeks: number; matchedAlias: string | null }[]>(`/v1/courses/search?${p.toString()}`);
  },
  adminCreateUni: (name: string, short_name?: string) =>
    apiFetch<{ ok: boolean }>('/v1/admin/universities', { method: 'POST', body: JSON.stringify({ name, short_name }) }),
  adminDeleteUni: (id: string) => apiFetch<{ ok: boolean }>(`/v1/admin/universities/${id}`, { method: 'DELETE' }),
  adminCreateCourse: (code: string, title: string, levels: string[], semester = 'First Semester') =>
    apiFetch<{ ok: boolean; course: string }>('/v1/admin/courses', { method: 'POST', body: JSON.stringify({ code, title, levels, semester }) }),
  support: () =>
    apiFetch<{ supported: boolean; supportNumber: string }>('/v1/support'),
  // Daily-activity heartbeat (streak fuel): at most one ping per device
  // per day, fired when the student genuinely enters (dashboard, reader).
  // Server dedupes by day; offline days simply don't count.
  pingDaily: () => {
    try {
      const today = new Date().toISOString().slice(0, 10);
      if (localStorage.getItem('unify.ping.v1') === today) return Promise.resolve<{ ok: boolean; first?: boolean; streak?: number }>({ ok: true });
      localStorage.setItem('unify.ping.v1', today);
    } catch {
      // storage blocked: still try, server dedupes
    }
    return apiFetch<{ ok: boolean; first?: boolean; streak?: number }>('/v1/ping', { method: 'POST', body: JSON.stringify({}) }).catch(() => ({ ok: false } as { ok: boolean; first?: boolean; streak?: number }));
  },
  roleRequest: (payload: { role: 'lecturer' | 'contributor'; level: string; courses: string[] }) =>
    apiFetch<{ ok: boolean; id: string }>('/v1/role-requests', { method: 'POST', body: JSON.stringify(payload) }),
  myRoleRequest: () =>
    apiFetch<{ request: { id: string; role: string; level: string; courses: string[]; status: string; created_at: string } | null }>('/v1/role-requests/mine'),
  cancelRoleRequest: () =>
    apiFetch<{ ok: boolean }>('/v1/role-requests/mine', { method: 'DELETE' }),
  adminRoleRequests: (history = false) =>
    apiFetch<{ requests: { id: string; user_id: string; role: string; level: string; courses: string[]; status: string; created_at: string; decided_at?: string; name: string; email: string }[] }>(`/v1/admin/role-requests${history ? '?status=all' : ''}`),
  decideRoleRequest: (id: string, approve: boolean) =>
    apiFetch<{ ok: boolean; approved: boolean; granted?: string[]; capped?: string[] }>(`/v1/admin/role-requests/${id}`, { method: 'POST', body: JSON.stringify({ approve }) }),
  capAudit: () =>
    apiFetch<{ violations: { user_id: string; name: string; email: string; level: string; courses: string[] }[] }>('/v1/admin/cap-audit'),
  capTrim: () =>
    apiFetch<{ ok: boolean; trimmed: number; remaining: unknown[] }>('/v1/admin/cap-audit', { method: 'POST', body: JSON.stringify({ trim: true }) }),
  contributions: () =>
    apiFetch<{ courses: { course: string; level: string; semester: string; assigned: boolean; topics: number; versions: number; totalTopics: number; weeksLive?: number; weeksChecked?: number }[] }>('/v1/contributions'),
  uploadAvatar: (image: string) =>
    apiFetch<{ ok: boolean; avatarUrl: string }>('/v1/avatar', { method: 'POST', body: JSON.stringify({ image }) }),
  setAvatarUrl: (url: string) =>
    apiFetch<{ ok: boolean; avatarUrl: string }>('/v1/avatar', { method: 'POST', body: JSON.stringify({ url }) }),
  logError: (payload: { kind: string; message: string; stack: string; url: string; appVersion: string }) =>
    apiFetch<{ ok: boolean }>('/v1/errors', { method: 'POST', body: JSON.stringify(payload) }),
  updates: () => apiFetch<{ updates: HomeUpdate[] }>('/v1/updates'),
  adminUpdates: () => apiFetch<{ updates: HomeUpdate[] }>('/v1/admin/updates'),
  adminSaveUpdates: (updates: HomeUpdate[]) => apiFetch<{ ok: boolean; updates: HomeUpdate[] }>('/v1/admin/updates', { method: 'PUT', body: JSON.stringify({ updates }) }),
  adminMetrics: (minutes: 15 | 60 | 180) => apiFetch<PerfSnapshot>(`/v1/admin/metrics?minutes=${minutes}`),
  adminTestAlert: () => apiFetch<{ ok: boolean; note: string }>('/v1/admin/alerts/test', { method: 'POST', body: '{}' }),
  adminErrors: () =>
    apiFetch<{ errors: { kind: string; message: string; stack: string; url: string; app_version: string; created_at: string }[] }>('/v1/admin/errors'),
  adminDeleteCourse: (code: string) =>
    apiFetch<{ ok: boolean }>(`/v1/admin/courses/${encodeURIComponent(code)}`, { method: 'DELETE' }),
  teaching: () => apiFetch<{ courses: string[] }>('/v1/teaching'),
  timetable: (course: string) =>
    apiFetch<{ slots: ClassSlot[] }>(`/v1/timetable?course=${encodeURIComponent(course)}`),
  slotAdd: (payload: { course: string; day: number; start: string; end: string; venue: string; meetLink?: string }) =>
    apiFetch<{ ok: boolean; id: string }>('/v1/timetable', { method: 'POST', body: JSON.stringify(payload) }),
  slotSetLink: (id: string, meetLink: string) =>
    apiFetch<{ ok: boolean }>(`/v1/timetable/${id}`, { method: 'PATCH', body: JSON.stringify({ meetLink }) }),
  materials: (course: string) => apiFetch<{ materials: Material[] }>(`/v1/materials?course=${encodeURIComponent(course)}`),
  materialAdd: (payload: { course: string; week: number; type: Material['type']; title: string; url: string }) =>
    apiFetch<{ ok: boolean; id: string }>('/v1/materials', { method: 'POST', body: JSON.stringify(payload) }),
  materialDelete: (id: string) => apiFetch<{ ok: boolean }>(`/v1/materials/${id}`, { method: 'DELETE' }),
  slotChange: (id: string, payload: { status: SlotChange['status'] | 'normal'; date?: string; start?: string; end?: string; venue?: string; note?: string }) =>
    apiFetch<{ ok: boolean; date: string }>(`/v1/timetable/${id}/change`, { method: 'POST', body: JSON.stringify(payload) }),
  slotMove: (id: string, to: { day: number; start: string; end: string }) =>
    apiFetch<{ ok: boolean }>(`/v1/timetable/${id}`, { method: 'PATCH', body: JSON.stringify(to) }, 0),
  slotDelete: (id: string) =>
    apiFetch<{ ok: boolean }>(`/v1/timetable/${id}`, { method: 'DELETE' }),
  roster: (course: string) =>
    apiFetch<{ students: RosterStudent[] }>(`/v1/courses/${encodeURIComponent(course)}/students`),
  setPersona: (persona: string, clearPhoto = false) =>
    apiFetch<{ ok: boolean }>('/v1/persona', { method: 'PUT', body: JSON.stringify({ persona, clearPhoto }) }),
  // CGPA planner (students)
  cgpa: () => apiFetch<CgpaData>('/v1/cgpa'),
  cgpaSave: (payload: {
    cgpaCurrent?: number; cgpaTarget?: number; unitsDone?: number; unitsTotal?: number; degreeYears?: number; hide?: boolean;
    courses?: { code: string; status: CgpaCourse['status']; units: number; grade?: number | null }[];
  }) => apiFetch<{ ok: boolean }>('/v1/cgpa', { method: 'PUT', body: JSON.stringify(payload) }),
  // Head of Class
  // Design extras: most missed (L11), spot check (L16), my own timetable (L09/L17), practice questions (L11).
  lecturerMissed: (course: string, week: number) => apiFetch<{ week: number; attempts: number; questions: { index: number; question: string; asked: number; wrongPct: number }[] }>(`/v1/lecturer/missed?course=${encodeURIComponent(course)}&week=${week}`),
  attendanceRemove: (sessionId: string, studentId: string) => apiFetch<{ ok: boolean }>(`/v1/attendance/sessions/${sessionId}/records/${studentId}`, { method: 'DELETE' }, 0),
  ownSlots: () => apiFetch<{ slots: OwnSlot[] }>('/v1/lecturer/own-slots'),
  ownSlotAdd: (body: { day: number; start: string; end: string; title: string; venue?: string }) => apiFetch<{ ok: boolean }>('/v1/lecturer/own-slots', { method: 'POST', body: JSON.stringify(body) }, 0),
  ownSlotMove: (id: string, to: { day: number; start: string; end: string }) => apiFetch<{ ok: boolean }>(`/v1/lecturer/own-slots/${id}`, { method: 'PATCH', body: JSON.stringify(to) }, 0),
  ownSlotDelete: (id: string) => apiFetch<{ ok: boolean }>(`/v1/lecturer/own-slots/${id}`, { method: 'DELETE' }, 0),
  practice: (course: string) => apiFetch<{ questions: PracticeQuestion[] }>(`/v1/practice?course=${encodeURIComponent(course)}`),
  practiceAdd: (body: { course: string; week?: number; question: string; options: string[]; correctIndex: number; explanation?: string }) => apiFetch<{ ok: boolean }>('/v1/practice', { method: 'POST', body: JSON.stringify(body) }, 0),
  practiceDelete: (id: string) => apiFetch<{ ok: boolean }>(`/v1/practice/${id}`, { method: 'DELETE' }, 0),
  practiceLevelCreate: (course: string, title: string, subtitle?: string) =>
    apiFetch<{ ok: boolean; level: { key: string; title: string; subtitle: string } }>('/v1/practice/levels', { method: 'POST', body: JSON.stringify({ course, title, subtitle }) }, 0),
  practiceLevelDelete: (id: string) => apiFetch<{ ok: boolean }>(`/v1/practice/levels/${encodeURIComponent(id)}`, { method: 'DELETE' }, 0),
  practiceAssign: (id: string, levelKey: string | null) =>
    apiFetch<{ ok: boolean }>(`/v1/practice/${id}`, { method: 'PATCH', body: JSON.stringify({ levelKey }) }, 0),
  // Step practice (design D): auto-built levels from the pool above.
  practiceLevels: (course: string) =>
    apiFetch<{ levels: PracticeLevel[]; progress: PracticeProgress }>(`/v1/practice/levels?course=${encodeURIComponent(course)}`),
  practiceAttempt: (body: { course: string; level: string; step: number; questionId?: string; correct: boolean; ms: number; week?: number }) => {
    const payload = JSON.stringify(body);
    // Step results bank locally offline and flush on reconnect.
    if (queueWrite('/v1/practice/attempt', payload)) return Promise.resolve({ ok: true });
    return apiFetch<{ ok: boolean }>('/v1/practice/attempt', { method: 'POST', body: payload }, 0);
  },
  lecturerPracticeSteps: (course: string) =>
    apiFetch<PracticeStepStats>(`/v1/lecturer/practice-steps?course=${encodeURIComponent(course)}`),
  // Lecturer <-> contributor messages per course.
  courseChatThreads: () => apiFetch<{ threads: { course: string; last: { body: string; at: string; mine: boolean } | null; unread: number }[] }>('/v1/course-chat/threads'),
  courseChat: (course: string) => apiFetch<{ course: string; team: { id: string; name: string; role: string; avatar: string }[]; messages: { id: string; body: string; at: string; mine: boolean; author: string; role: string }[] }>(`/v1/course-chat?course=${encodeURIComponent(course)}`),
  courseChatPost: (course: string, body: string) => apiFetch<{ ok: boolean; id: string; at: string }>('/v1/course-chat', { method: 'POST', body: JSON.stringify({ course, body }) }, 0),
  // Lecturer's weeks (L10) and review of a week (L13).
  lecturerWeekStatus: (course: string) => apiFetch<{ course: string; title: string; levels: string[]; contributors: string[]; students: number; semesterWeek: number | null; weeks: { week: number; title: string; published: boolean; review: { status: 'reviewed' | 'changes'; note: string; at: string } | null; materials: number; classesHeld: number; camePct: number | null }[] }>(`/v1/lecturer/week-status?course=${encodeURIComponent(course)}`),
  lecturerWeekReview: (body: { course: string; week: number; status: 'reviewed' | 'changes'; note?: string }) => apiFetch<{ ok: boolean }>('/v1/lecturer/week-review', { method: 'POST', body: JSON.stringify(body) }, 0),
  // Lecturer course claims (L04) and the class rep's "Is this your lecturer?" (S62).
  lecturerClaims: () => apiFetch<{ courses: { course: string; claimed: boolean; confirmed: number; declined: number; waiting: boolean }[] }>('/v1/lecturer/claims'),
  lecturerClaimAdd: (courses: string[]) => apiFetch<{ ok: boolean; added: string[]; already: string[] }>('/v1/lecturer/claims', { method: 'POST', body: JSON.stringify({ courses }) }, 0),
  lecturerClaimRemove: (course: string) => apiFetch<{ ok: boolean }>(`/v1/lecturer/claims/${encodeURIComponent(course)}`, { method: 'DELETE' }, 0),
  hocLecturerChecks: () => apiFetch<{ class?: string; checks: { id: string; course: string; courseTitle: string; at: string; lecturer: { id: string; name: string; department: string; avatar: string } }[] }>('/v1/hoc/lecturer-checks'),
  hocLecturerAnswer: (id: string, answer: 'yes' | 'no') => apiFetch<{ ok: boolean; status: string }>(`/v1/hoc/lecturer-checks/${id}`, { method: 'POST', body: JSON.stringify({ answer }) }, 0),
  // Send a PDF (lecturer): a signed upload link, then send = materials + post + bell/push.
  lecturerPdfUploadUrl: (body: { course: string; filename: string; size: number }) =>
    apiFetch<{ path: string; token: string; signedUrl: string; bucket: string }>('/v1/lecturer/pdf/upload-url', { method: 'POST', body: JSON.stringify(body) }, 0),
  lecturerPdfSend: (body: { course: string; path: string; title: string; message?: string; week: number; type: 'slides' | 'notes' | 'past-paper'; sizeKb?: number }) =>
    apiFetch<{ ok: boolean; reached: number; url: string }>('/v1/lecturer/pdf', { method: 'POST', body: JSON.stringify(body) }, 0),
  // Faculties and departments (Admin › Faculties & departments).
  adminStructure: () => apiFetch<{ faculties: import('./school').SchoolFaculty[]; people: Record<string, number> }>('/v1/admin/structure'),
  adminFacultyAdd: (body: { name: string; status: 'open' | 'soon' | 'later' }) => apiFetch<{ ok: boolean }>('/v1/admin/faculties', { method: 'POST', body: JSON.stringify(body) }, 0),
  adminFacultyEdit: (id: string, body: { name?: string; status?: 'open' | 'soon' | 'later'; sort?: number }) => apiFetch<{ ok: boolean }>(`/v1/admin/faculties/${id}`, { method: 'PATCH', body: JSON.stringify(body) }, 0),
  adminDeptAdd: (body: { facultyId: string; name: string; code: string }) => apiFetch<{ ok: boolean }>('/v1/admin/departments', { method: 'POST', body: JSON.stringify(body) }, 0),
  adminDeptEdit: (id: string, body: { name?: string; code?: string; active?: boolean; facultyId?: string; sort?: number }) => apiFetch<{ ok: boolean }>(`/v1/admin/departments/${id}`, { method: 'PATCH', body: JSON.stringify(body) }, 0),
  // In-app bug reports (Me › Report a bug) and the admin list.
  bugReport: (payload: { what: string; doing?: string; page?: string; appVersion?: string; device?: string }) =>
    apiFetch<{ ok: boolean; id: string }>('/v1/bug-reports', { method: 'POST', body: JSON.stringify(payload) }, 0),
  adminBugReports: (status: 'open' | 'resolved' | 'all' = 'open') =>
    apiFetch<{ open: number; reports: BugReport[] }>(`/v1/admin/bug-reports?status=${status}`),
  adminBugReportSet: (id: string, action: 'resolve' | 'reopen') =>
    apiFetch<{ ok: boolean }>(`/v1/admin/bug-reports/${encodeURIComponent(id)}/${action}`, { method: 'POST' }, 0),
  classMembers: () =>
    apiFetch<{ department: string | null; level: string | null; members: { id: string; name: string; avatar: string; persona: string | null; isHoc: boolean; me: boolean }[] }>('/v1/hoc/members'),
  hocPosts: () => apiFetch<{ posts: HocPost[]; isHoc: boolean; department?: string; level?: string; audience?: { students: number; fromList: boolean }; waiting?: number }>('/v1/hoc/posts'),
  hocAsk: (content: string) => apiFetch<{ ok: boolean; id: string }>('/v1/hoc/questions', { method: 'POST', body: JSON.stringify({ content }) }, 0),
  boardAnswer: (id: string, answer: string) => apiFetch<{ ok: boolean }>(`/v1/hoc/posts/${id}/answer`, { method: 'POST', body: JSON.stringify({ answer }) }, 0),
  hocSame: (id: string) => apiFetch<{ ok: boolean; same: boolean }>(`/v1/hoc/posts/${id}/same`, { method: 'POST', body: JSON.stringify({}) }, 0),
  hocVote: (id: string, choice: number) => apiFetch<{ ok: boolean }>(`/v1/hoc/posts/${id}/vote`, { method: 'POST', body: JSON.stringify({ choice }) }, 0),
  hocPost: (payload: { type: HocPost['type']; title?: string; content: string; options?: string[]; closesAt?: string }) =>
    apiFetch<{ ok: boolean; id: string }>('/v1/hoc/posts', { method: 'POST', body: JSON.stringify(payload) }),
  hocDelete: (id: string) => apiFetch<{ ok: boolean }>(`/v1/hoc/posts/${id}`, { method: 'DELETE' }),
  hocRequest: (note?: string) => apiFetch<{ ok: boolean; already?: boolean }>('/v1/hoc/request', { method: 'POST', body: JSON.stringify({ note }) }),
  // Scoped roles: level admins, heads of department, deans
  rolesMine: () => apiFetch<{ admin: boolean; grants: { id: string; role: 'level_admin' | 'hod' | 'dean'; faculty: string; department: string; level: string }[]; canApproveHocs: boolean; canSeeReports: boolean }>('/v1/roles/mine'),
  hocRequests: () => apiFetch<{ requests: { id: string; name: string; email: string; department: string; level: string; note: string; status: 'pending' | 'approved' | 'rejected'; at: string; repsInClass: number }[] }>('/v1/hoc/requests'),
  hocAnswer: (id: string, approve: boolean, note?: string) =>
    apiFetch<{ ok: boolean }>(`/v1/hoc/requests/${id}`, { method: 'POST', body: JSON.stringify({ approve, note }) }),
  dailyWord: (course: string, day: string) =>
    apiFetch<{ played: number; solved: number; mine: { guesses: number; solved: boolean } | null }>(`/v1/games/daily?course=${encodeURIComponent(course)}&day=${day}`),
  dailyWordSave: (payload: { course: string; day: string; word: string; guesses: number; solved: boolean }) =>
    apiFetch<{ ok: boolean; first: boolean; xp: number; solved: number }>('/v1/games/daily', { method: 'POST', body: JSON.stringify(payload) }, 0),
  gameScore: (payload: { game: GameId; course: string; week: number; score: number; terms: number; hints: number; seconds: number }) =>
    apiFetch<{ ok: boolean; best: number; newBest: boolean; xp: number }>('/v1/games/score', { method: 'POST', body: JSON.stringify(payload) }),
  gameBoard: (q: { course: string; week?: number; game?: GameId }) =>
    apiFetch<{ players: number; top: { rank: number; name: string; persona: string | null; score: number; terms: number; me: boolean }[]; me: { rank: number; score: number; terms: number } | null }>(
      `/v1/games/leaderboard?course=${encodeURIComponent(q.course)}${q.week ? `&week=${q.week}` : ''}${q.game ? `&game=${q.game}` : ''}`
    ),
  gameMine: (course?: string) =>
    apiFetch<{ termsMastered: number; weeks: { game: string; course: string; week: number; best: number; terms: number; plays: number }[] }>(`/v1/games/mine${course ? `?course=${encodeURIComponent(course)}` : ''}`),
  liveWires: () =>
    apiFetch<{ wires: LiveWire[]; targets: LiveWireTarget[] }>('/v1/livewire'),
  liveWireSend: (payload: Omit<LiveWireTarget, 'label'> & { message: string; minutes: number; label: LiveWire['label'] }) =>
    apiFetch<{ ok: boolean; id: string; endsAt: string }>('/v1/livewire', { method: 'POST', body: JSON.stringify(payload) }),
  liveWireEnd: (id: string) => apiFetch<{ ok: boolean }>(`/v1/livewire/${id}`, { method: 'DELETE' }),
  guide: (institution?: string) =>
    apiFetch<{ guide: SchoolGuide | null; canEdit: boolean }>(`/v1/guide${institution ? `?institution=${encodeURIComponent(institution)}` : ''}`),
  guideSave: (payload: { institution?: string; title: string; intro: string; steps: SchoolGuide['steps']; published: boolean }) =>
    apiFetch<{ ok: boolean; updated_at: string }>('/v1/admin/guide', { method: 'PUT', body: JSON.stringify(payload) }),
  classContributors: (q?: { department: string; level: string }) =>
    apiFetch<{
      department: string; level: string; week: number | null; contributors: number; onTrack: number; behind: number;
      courses: { course: string; students: number; weeksPublished: number; latestWeek: number; lastPublished: string | null; status: 'on_track' | 'behind' | 'unknown'; people: { id: string; name: string; role: 'contributor' | 'lecturer'; lastPublished: string | null }[] }[];
    }>(`/v1/hoc/contributors${q ? `?department=${encodeURIComponent(q.department)}&level=${encodeURIComponent(q.level)}` : ''}`),
  adminOverview: () =>
    apiFetch<{
      attention: { key: string; label: string; n: number; to: string }[];
      modules: { key: string; label: string; lines: string[]; to?: string }[];
      setup: { label: string; to: string }[];
      calendar: { start: string | null; weeks: number; semester: string };
      releaseNotes: { version: string; date: string; body: string }[];
      liveWires: { id: string; message: string; by: string; to: string; endsAt: string }[];
    }>('/v1/admin/overview'),
  roleGrants: () => apiFetch<{ grants: { id: string; role: 'level_admin' | 'hod' | 'dean'; faculty: string; department: string; level: string; name: string; email: string }[] }>('/v1/admin/role-grants'),
  roleGrant: (payload: { email: string; role: 'level_admin' | 'hod' | 'dean'; faculty?: string; department?: string; level?: string }) =>
    apiFetch<{ ok: boolean; name: string }>('/v1/admin/role-grants', { method: 'POST', body: JSON.stringify(payload) }),
  roleRevoke: (id: string) => apiFetch<{ ok: boolean }>(`/v1/admin/role-grants/${id}`, { method: 'DELETE' }),
  attendanceReport: () =>
    apiFetch<{ scope: string; classes: { department: string; level: string; students: number; onUnify: number; courses: { course: string; held: number; marks: number; rate: number | null }[] }[] }>('/v1/reports/attendance'),
  hocGrant: (email: string, revoke = false) =>
    apiFetch<{ ok: boolean; name: string | null; isHoc: boolean }>('/v1/hoc/grant', { method: 'POST', body: JSON.stringify({ email, revoke }) }),
  // Attendance
  attendanceProfile: () => apiFetch<{ fullName: string; matric: string }>('/v1/attendance/profile'),
  attendanceSetProfile: (fullName: string, matric: string) =>
    apiFetch<{ ok: boolean }>('/v1/attendance/profile', { method: 'PUT', body: JSON.stringify({ fullName, matric }) }),
  attendanceStart: (course: string, week?: number, minutes?: number, online?: { meetLink?: string }, which?: { slotId?: string; extra?: boolean }) =>
    apiFetch<AttendanceRegister>('/v1/attendance/sessions', { method: 'POST', body: JSON.stringify({ course, week, minutes, ...(online ? { online: true, meetLink: online.meetLink || undefined } : {}), ...(which || {}) }) }),
  attendanceRegister: (course: string, sessionId?: string) =>
    apiFetch<AttendanceRegister>(`/v1/attendance/sessions?course=${encodeURIComponent(course)}${sessionId ? `&session=${encodeURIComponent(sessionId)}` : ''}`),
  courseLecturers: (course: string) => apiFetch<CourseLecturers>(`/v1/courses/${encodeURIComponent(course)}/lecturers`),
  saveCourseLecturers: (course: string, body: { intro?: string; lecturers: { name: string; weekFrom: number; weekTo: number }[] }) =>
    apiFetch<{ ok: boolean; intro: string; set: boolean; lecturers: CourseLecturer[] }>(`/v1/courses/${encodeURIComponent(course)}/lecturers`, { method: 'PUT', body: JSON.stringify(body) }),
  attendanceCourse: (course: string) => apiFetch<CourseAttendance>(`/v1/attendance/course?course=${encodeURIComponent(course)}`),
  attendanceExtend: (id: string, minutes = 30) =>
    apiFetch<{ ok: boolean; closesAt: string }>(`/v1/attendance/sessions/${id}/extend`, { method: 'POST', body: JSON.stringify({ minutes }) }),
  attendanceClose: (id: string) => apiFetch<{ ok: boolean }>(`/v1/attendance/sessions/${id}/close`, { method: 'POST', body: '{}' }),
  // Online classes only: the code shared in the meeting chat.
  attendanceCheckin: (code: string) =>
    apiFetch<{ ok: boolean; already: boolean; course: string }>('/v1/attendance/checkin', { method: 'POST', body: JSON.stringify({ code }) }),
  attendancePass: () => apiFetch<AttendancePass>('/v1/attendance/pass'),
  attendanceScan: (sessionId: string, input: { token: string } | { matric: string }) =>
    apiFetch<ScanResult>(`/v1/attendance/sessions/${sessionId}/scan`, { method: 'POST', body: JSON.stringify(input) }),
  attendanceMine: () =>
    apiFetch<{ courses: { course: string; held: number; attended: number }[]; recent: { course: string; at: string; method?: string; by?: string }[] }>('/v1/attendance/mine'),
  attendanceFlag: (payload: { course: string; at: string; by?: string; note?: string }) =>
    apiFetch<{ ok: boolean }>('/v1/attendance/flag', { method: 'POST', body: JSON.stringify(payload) }),
  attendanceExport: (sessionId: string, course: string) =>
    apiDownload(`/v1/attendance/sessions/${sessionId}/register.csv`, `${course.replace(/\s+/g, '')}-register.csv`),
  // Learning (S23–S36)
  // Topics done / published for several courses in one request (Home's cards).
  // readTo / newAt / classToday arrive from API 2.56.0 on (Home's S14 cards).
  progressSummary: (courses: string[]) =>
    apiFetch<{ courses: Record<string, { done: number; topics: number; readTo?: number; newAt?: string | null; classToday?: boolean }> }>(`/v1/my-progress/summary?courses=${encodeURIComponent(courses.join(','))}`),
  // Home's course groups: compulsory, electives, and how many electives the class offers.
  courseKinds: () => apiFetch<{ compulsory: string[]; electives: string[]; offered: number }>('/v1/my-courses/kinds'),
  myCourseProgress: (course: string) =>
    apiFetch<{ course: string; lecturers?: { id: string; name: string }[]; namedLecturers?: string[]; weeks: { week: number; title: string; topics: number; topicTitles: string[]; done: number; quiz: { best: number; total: number; attempts: number } | null; hasQuiz: boolean }[] }>(`/v1/courses/${encodeURIComponent(course)}/my-progress`),
  learnActivity: (days = 35) => apiFetch<{ days: { date: string; xp: number }[]; active?: string[]; frozen?: string[]; streak: number; longest: number }>(`/v1/learn/activity?days=${days}`),
  revision: (limit = 10, course?: string) =>
    apiFetch<{ cards: { course: string; week: number; topic: string; question: string; answer: string; badge: string }[]; available: number }>(`/v1/learn/revision?limit=${limit}${course ? `&course=${encodeURIComponent(course)}` : ''}`),
  // Content reports: students' "Report a problem", lecturers' "Review this week"
  contentReport: (payload: { course: string; week: number; topic?: string; kind?: 'problem' | 'review'; reason?: string; text: string }) =>
    apiFetch<{ ok: boolean }>('/v1/content-reports', { method: 'POST', body: JSON.stringify(payload) }),
  contentReports: (course?: string) =>
    apiFetch<{ reports: { id: string; course: string; week: number; topic: string; kind: 'problem' | 'review'; reason: string; text: string; status: 'open' | 'resolved'; at: string; from: string }[] }>(`/v1/content-reports${course ? `?course=${encodeURIComponent(course)}` : ''}`),
  contentReportResolve: (id: string) => apiFetch<{ ok: boolean }>(`/v1/content-reports/${id}/resolve`, { method: 'POST', body: '{}' }),
  // Lecturer (L11, L15, L16) and lecturer profile (S53)
  coursePosts: (course: string) =>
    apiFetch<{ posts: { id: string; type: PostKind; title: string | null; content: string; at: string; author: string; mine: boolean; audience?: string | null }[] }>(`/v1/course-posts?course=${encodeURIComponent(course)}`),
  coursePost: (payload: { course: string; type: PostKind; title?: string; content: string; audience?: string }) =>
    apiFetch<{ ok: boolean; reached: number }>('/v1/course-posts', { method: 'POST', body: JSON.stringify(payload) }),
  coursePostDelete: (id: string) => apiFetch<{ ok: boolean }>(`/v1/course-posts/${id}`, { method: 'DELETE' }),
  courseReport: (course: string) =>
    apiFetch<{ course: string; students: number; classes?: { key: string; students: number }[]; weeks: { week: number; title: string; studied: number; studiedPct: number; quizTakers: number; quizAvg: number | null; attemptsPerStudent: number | null; byClass?: Record<string, number> }[] }>(`/v1/lecturer/course-report?course=${encodeURIComponent(course)}`),
  attendanceStudents: (course: string) =>
    apiFetch<{ course: string; held: number; students: { name: string; matric: string; attended: number; pct: number | null; onUnify: boolean }[] }>(`/v1/attendance/students?course=${encodeURIComponent(course)}`),
  lecturerProfile: (id: string) =>
    apiFetch<{ id: string; name: string; department: string; faculty: string; avatar: string; persona: string; courses: string[]; title?: string; bio?: string; contactEmail?: string; links?: string }>(`/v1/lecturer/profile/${id}`),
  // Delete my account: a 6-digit code is emailed first, then sent back with DELETE.
  sendDeleteCode: () => apiFetch<{ ok: boolean; sentTo: string; minutes: number }>('/v1/me/delete-code', { method: 'POST', body: '{}' }, 0),
  deleteMyAccount: (code: string) => apiFetch<{ ok: boolean }>('/v1/me', { method: 'DELETE', body: JSON.stringify({ confirm: 'DELETE', code }) }, 0),
  // Class lists: student side
  classListMe: () => apiFetch<ClassListMe>('/v1/class-list/me'),
  classListClaim: (matric: string, ask?: { fullName: string; note?: string }) =>
    apiFetch<ClaimOutcome>('/v1/class-list/claim', { method: 'POST', body: JSON.stringify({ matric, ...(ask ? { ...ask, askHoc: true } : {}) }) }),
  classListCancelRequest: () => apiFetch<{ ok: boolean }>('/v1/class-list/request', { method: 'DELETE' }),
  classListEmailStart: (email: string) =>
    apiFetch<{ ok: boolean; email: string; matric: string }>('/v1/class-list/verify-email/start', { method: 'POST', body: JSON.stringify({ email }) }),
  classListEmailConfirm: (code: string, fullName?: string) =>
    apiFetch<ClaimOutcome & { verified: boolean; matric: string }>('/v1/class-list/verify-email/confirm', { method: 'POST', body: JSON.stringify({ code, fullName }) }),
  // Class lists: HOC side
  classList: () => apiFetch<ClassListData>('/v1/class-list'),
  classListParse: (input: { text: string } | { filename: string; data: string }) =>
    apiFetch<ClassListParse>('/v1/class-list/parse', { method: 'POST', body: JSON.stringify(input) }, 0, 60000),
  classListSave: (rows: { name: string; matric: string }[], source?: string) =>
    apiFetch<{ ok: boolean; added: number; restored: number; unchanged: number; nameDiffers: number; linked: number }>('/v1/class-list/entries', { method: 'POST', body: JSON.stringify({ rows, source }) }, 0, 60000),
  classListEdit: (id: string, patch: { name?: string; matric?: string }) =>
    apiFetch<{ ok: boolean }>(`/v1/class-list/entries/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  classListClear: () => apiFetch<{ ok: boolean; cleared: number }>('/v1/class-list/clear', { method: 'POST', body: JSON.stringify({ confirm: 'CLEAR' }) }),
  // Class rep (Review 3, C7/C11): today's classes to confirm, and class rules.
  hocToday: () => apiFetch<{ date: string; when: 'today' | 'tomorrow'; classes: HocClass[] }>('/v1/hoc/today'),
  hocRules: () => apiFetch<ClassRules & { courses: number }>('/v1/hoc/class-rules'),
  hocSaveRules: (r: Pick<ClassRules, 'confirmWhen' | 'cancelBy'>) => apiFetch<ClassRules & { ok: boolean }>('/v1/hoc/class-rules', { method: 'PUT', body: JSON.stringify(r) }),
  classListRemove: (id: string) => apiFetch<{ ok: boolean }>(`/v1/class-list/entries/${id}`, { method: 'DELETE' }),
  classListRestore: (id: string) => apiFetch<{ ok: boolean }>(`/v1/class-list/entries/${id}/restore`, { method: 'POST', body: '{}' }),
  classListUnclaim: (id: string) => apiFetch<{ ok: boolean }>(`/v1/class-list/entries/${id}/unclaim`, { method: 'POST', body: '{}' }),
  classListAnswer: (id: string, action: 'approve' | 'reject', note?: string) =>
    apiFetch<{ ok: boolean }>(`/v1/class-list/claims/${id}`, { method: 'POST', body: JSON.stringify({ action, note }) }),
  // Course kit (contributor outlines + past papers, G1–G8)
  // ---- Studio tabs (handoff S-R / S-L / S-L2, migration 0068) ----
  studioDrafts: () => apiFetch<{ drafts: StudioDraft[] }>('/v1/studio/drafts', {}, 1, 20000),
  studioDraft: (course: string, week: number) =>
    apiFetch<{ draft: (StudioDraft & { state: unknown; build: StudioBuild | null }) | null }>(`/v1/studio/drafts/${encodeURIComponent(course)}/${week}`, {}, 1, 30000),
  studioDraftSave: (course: string, week: number, body: StudioDraftSave) =>
    apiFetch<{ ok: boolean; draft: StudioDraft }>(`/v1/studio/drafts/${encodeURIComponent(course)}/${week}`, { method: 'PUT', body: JSON.stringify(body) }, 0, 30000),
  studioDraftDelete: (course: string, week: number) =>
    apiFetch<{ ok: boolean }>(`/v1/studio/drafts/${encodeURIComponent(course)}/${week}`, { method: 'DELETE' }, 0),
  studioLive: (course: string) =>
    apiFetch<{ course: string; live: StudioLiveWeek[]; unpublished: (StudioLiveWeek & { unpublishedAt: string | null })[] }>(`/v1/studio/live/${encodeURIComponent(course)}`),
  studioUnpublish: (course: string, week: number) =>
    apiFetch<{ ok: boolean }>('/v1/studio/unpublish', { method: 'POST', body: JSON.stringify({ course, week }) }, 0),
  studioRepublish: (course: string, week: number) =>
    apiFetch<{ ok: boolean }>('/v1/studio/republish', { method: 'POST', body: JSON.stringify({ course, week }) }, 0),
  kitGet: (course: string) =>
    apiFetch<KitState>(`/v1/course-kit?course=${encodeURIComponent(course)}`),
  kitSaveOutline: (course: string, weeks: { week: number; title: string; summary: string }[], comingSoonWeeks?: number[]) =>
    apiFetch<{ ok: boolean; outlineId: string }>('/v1/course-kit/outline', { method: 'POST', body: JSON.stringify({ course, weeks, comingSoonWeeks }) }),
  kitPublishOutline: (course: string) =>
    apiFetch<{ ok: boolean }>('/v1/course-kit/outline/publish', { method: 'POST', body: JSON.stringify({ course }) }),
  kitSavePaper: (payload: { course: string; session: string; kind: 'exam' | 'mid-semester' | 'quiz'; instructions?: string; questions: KitPaperQuestionIn[]; makePracticePack?: boolean }) =>
    apiFetch<{ ok: boolean; paperId: string; packId: string | null }>('/v1/course-kit/papers', { method: 'POST', body: JSON.stringify(payload) }, 0),
  kitPatchPaper: (id: string, payload: { session?: string; kind?: 'exam' | 'mid-semester' | 'quiz'; instructions?: string; questions?: KitPaperQuestionIn[] }) =>
    apiFetch<{ ok: boolean }>(`/v1/course-kit/papers/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(payload) }, 0),
  kitPublishPaper: (id: string) =>
    apiFetch<{ ok: boolean }>(`/v1/course-kit/papers/${encodeURIComponent(id)}/publish`, { method: 'POST', body: '{}' }, 0),
  kitPacks: (course: string) =>
    apiFetch<{ packs: KitPack[] }>(`/v1/course-kit/packs?course=${encodeURIComponent(course)}`),
  kitSavePackSteps: (packId: string, questionId: string, steps: { text: string; checked: boolean; title?: string; choices?: KitChoice[] }[], packText?: string) =>
    apiFetch<{ ok: boolean }>(`/v1/course-kit/packs/${encodeURIComponent(packId)}/steps`, { method: 'PATCH', body: JSON.stringify({ questionId, steps, packText }) }, 0),
  /** G8b: the AI writes this question's pack version (figures changed) and its steps, all unchecked. */
  kitGeneratePackSteps: (packId: string, questionId: string) =>
    apiFetch<{ ok: boolean; packText: string; steps: number }>(`/v1/course-kit/packs/${encodeURIComponent(packId)}/generate`, { method: 'POST', body: JSON.stringify({ questionId }) }, 0, 120000),
  kitPublishPack: (packId: string) =>
    apiFetch<{ ok: boolean }>(`/v1/course-kit/packs/${encodeURIComponent(packId)}/publish`, { method: 'POST', body: '{}' }, 0),
  kitLive: (course: string) =>
    apiFetch<KitLive>(`/v1/course-kit/live?course=${encodeURIComponent(course)}`),
};


export type StudioDraftStatus = 'building' | 'needs_diagrams' | 'reviewing' | 'ready' | 'failed';
export type StudioDraft = {
  id: string;
  course: string;
  week: number;
  title: string;
  status: StudioDraftStatus;
  edit_of_live: boolean;
  sections: number;
  diagrams_total: number;
  diagrams_missing: number;
  job_id: string | null;
  created_at: string;
  updated_at: string;
};
export type StudioBuild =
  | { status: 'done'; result: { note: unknown; warnings?: string[]; failedParts?: { index: number; total: number; at: number; quiz: boolean; reason: string; text: string }[]; model?: string } }
  | { status: 'error'; error: { message: string; hint: string; code: string } | null };
export type StudioDraftSave = {
  title?: string;
  status?: StudioDraftStatus;
  editOfLive?: boolean;
  sections?: number;
  diagramsTotal?: number;
  diagramsMissing?: number;
  jobId?: string | null;
  state?: unknown;
  clearBuild?: boolean;
};
export type StudioLiveWeek = { week: number; title: string; sections: number; liveSince: string | null; readers: number };
