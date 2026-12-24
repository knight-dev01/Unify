import { apiLimiter } from "../middleware/limits";
import { emailWithoutPush, sendSimpleEmail } from "../lib/email";
import { createHash, randomInt } from "node:crypto";
import { brandEmail, escHtml, panel, textHtml } from "../lib/email-templates";
import { noteClientError } from "../lib/alert";
import { Router, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { courseLock, semesterEnded } from "../lib/courseLock";
import { cachedWeek } from "../lib/weekCache";
import { courseKinds, syncClassCourses } from "../lib/classCourses";
import { calcStreak, longestRun, streakDetail } from "../lib/streak";
import { sendWelcomeEmail } from "../lib/welcomeEmail";
import { supabaseAdmin } from "../lib/supabase";
import { inChunks, pageAll, takersOf } from "../lib/paging";
import { catalogLevels, catalogNotes, catalogWeeks } from "../lib/catalog";
import { getSemesterCalendar, forgetSemesterCalendar } from "../lib/calendar";
import { notifyCoursePublished, notifyInAppNewNote } from "../lib/email";
import { pushNewNote, pushAnnounce, pushToUser, sendPushToUsers } from "../lib/push";
const sendPushToUsersSafe = (ids: string[], p: { title: string; body: string; url: string }) => sendPushToUsers(ids, p).catch(() => {});
import { requireAuth, type AuthedRequest } from "../middleware/requireAuth";
import { requireAuthor } from "../middleware/requireAuthor";
import { fetchRemoteImage, ImageFetchError } from "../lib/remoteImage";
import { requireCourseAccess, isCourseStaff } from "../middleware/requireCourseAccess";
import { hiddenSet, isWeekHidden, showWeek, weekKey } from "../lib/hiddenWeeks";
import { lecturerCancelTooLate } from "./classRep";

const router = Router();

// /me SSO-picture backfill throttle: one Auth lookup per user per hour
// while the profile has no picture (password users have none to find).
const emailBackfillAt = new Map<string, number>();
const picBackfillAt = new Map<string, number>();
// /me ADMIN_EMAILS check: the Auth email per user, remembered 10 min so a
// non-admin's every /me no longer costs an Auth admin round trip. (Read from
// Auth, never from the profile row, which the user may be able to edit.)
const authEmailCache = new Map<string, { email: string; until: number }>();
async function authEmailOf(userId: string): Promise<string> {
  const now = Date.now();
  const hit = authEmailCache.get(userId);
  if (hit && hit.until > now) return hit.email;
  const uRes = await supabaseAdmin().auth.admin.getUserById(userId);
  const email = ((uRes.data as { user?: { email?: string } } | null)?.user?.email || "").toLowerCase();
  if (authEmailCache.size >= 5000) authEmailCache.clear();
  authEmailCache.set(userId, { email, until: now + 10 * 60 * 1000 });
  return email;
}
// Per-session (not per-IP) limits: see middleware/limits.ts. The old 200 requests per 15 minutes
// per IP would have locked a whole lecture hall out behind one campus IP.
router.use(apiLimiter);

const TOPIC_XP = 10;

// Course codes are user-typed in several places: normalize once (trim +
// upper) and treat blank as invalid. Without this, a whitespace-only code
// sails through min(1) validation and poisons lookups with invisible rows.
function cleanCode(raw: unknown): string | null {
  const s = String(raw ?? "").trim().toUpperCase();
  return s ? s : null;
}

const LEVEL_ORDER = ["100 Level", "200 Level", "300 Level", "400 Level", "500 Level"];
const SEMESTERS = ["First Semester", "Second Semester"] as const;

// Admin-owned active semester (students see only this semester's courses).
async function getCurrentSemester(): Promise<string> {
  try {
    const { data } = await supabaseAdmin()
      .from("app_settings")
      .select("value")
      .eq("key", "current_semester")
      .single();
    const v = (data as { value?: string } | null)?.value;
    if (v && (SEMESTERS as readonly string[]).includes(v)) return v;
  } catch {
    // fall through to default
  }
  return "First Semester";
}


const onboardingSchema = z.object({
  firstName: z.string().min(1).max(60),
  // Only students complete the full flow; lecturers/contributors stop
  // after name, so these accept missing AND explicit null (client state
  // initializes unpicked fields to null, not undefined).
  university: z.string().min(1).max(120).nullish(),
  faculty: z.string().min(1).max(120).nullish(),
  department: z.string().min(1).max(100).nullish(),
  level: z.string().min(1).max(40).nullish(),
  universityId: z.string().uuid().max(80).optional(),
  gradTarget: z.number().finite().min(0).max(5).refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "Use at most two decimal places.").optional(),
  // No role here on purpose: every signup is a student (the column default)
  // and other roles are granted server-side. The client never sends its own.
  semester: z.string().min(1).max(40).optional(),
  courses: z.array(z.string().min(1).max(20)).max(30).optional(),
});

const profileSchema = onboardingSchema.partial().extend({
  notifyNewNotes: z.boolean().optional(),
  emailUpdates: z.boolean().optional(),
  // Quiet hours for push (Lagos time). Both null to switch off.
  quietStart: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
  quietEnd: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
  // Onboarding S09/S10.
  studyGoal: z.enum(["grades", "habit", "understand", "together", "balance"]).optional(),
  studyTime: z.enum(["morning", "afternoon", "evening", "night", "any"]).optional(),
  focusMinutes: z.number().int().min(10).max(120).optional(),
  // Lecturers: "Let students know you" (L05). Empty string clears.
  title: z.enum(["", "Dr.", "Prof.", "Engr.", "Mr.", "Mrs.", "Ms."]).optional(),
  bio: z.string().trim().max(400).optional(),
  contactEmail: z.string().trim().max(120).refine((v) => v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Use a full email address.").optional(),
  links: z.string().trim().max(300).optional(),
});

const progressSchema = z.object({
  course: z.string().min(1).max(20),
  week: z.number().int().min(1).max(52),
  topic: z.number().int().min(0).max(100),
  lectureNo: z.number().int().min(1).max(3).default(1),
});

function dbError(e: unknown): { error: string; message: string } {
  return { error: "Database error", message: e instanceof Error ? e.message : String(e) };
}

// A Head of Class posts to their own class, and class is read from the profile:
// letting an HOC edit it would let them post to any class. Throws on a failed
// lookup so a database blip can never wave the change through.
async function hocClassChangeBlocked(
  userId: string,
  d: { university?: string | null; faculty?: string | null; department?: string | null; level?: string | null }
): Promise<boolean> {
  const { data, error } = await supabaseAdmin()
    .from("profiles")
    .select("is_hoc,university,faculty,department,level")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  const p = data as { is_hoc?: boolean; university?: string | null; faculty?: string | null; department?: string | null; level?: string | null } | null;
  if (!p?.is_hoc) return false;
  return (["university", "faculty", "department", "level"] as const).some(
    (k) => d[k] !== undefined && (d[k] ?? null) !== (p[k] ?? null)
  );
}
const HOC_CLASS_LOCKED = "Your class is locked while you're Head of Class. Contact Unify Learn support to change it.";

// Streaks (weekends free, one forgiven weekday per 7 days): lib/streak.

// Public: never dead-ends onboarding when seeded.
router.get("/universities", async (_req: Request, res: Response) => {
  try {
    const { data, error } = await supabaseAdmin()
      .from("universities")
      .select("id,name,short_name")
      .order("name");
    if (error) throw error;
    res.json(data ?? []);
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Delete my account (review: "In-app account deletion stays"). The person types
// DELETE, then enters a 6-digit code emailed to the account's address (good for
// 15 minutes, 5 tries), so a phone left signed in can't delete the account.
// Their profile, progress, notes history, notifications and
// sign-in go. What belongs to the class stays: attendance taken against their
// class-list entry keeps the entry (name + matric, from the class rep's list)
// without the account, and the entry is free to be claimed again. Platform
// admins are removed by another admin, so the panel is never left without one.
const DELETE_CODE_MINUTES = 15;
const deleteCodeHash = (userId: string, code: string) => createHash("sha256").update(`delete:${userId}:${code}`).digest("hex");
const deleteCodeLimiter = rateLimit({
  windowMs: 24 * 60 * 60 * 1000,
  max: 6,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => (req as AuthedRequest).userId || "anon",
  message: { error: "Too many codes today. Try again tomorrow." },
});

router.post("/me/delete-code", requireAuth, deleteCodeLimiter, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  try {
    const sb = supabaseAdmin();
    const { data: prof } = await sb.from("profiles").select("is_admin,role,first_name").eq("id", userId).maybeSingle();
    const p = prof as { is_admin?: boolean; role?: string; first_name?: string | null } | null;
    if (!p) {
      res.status(404).json({ error: "Account not found." });
      return;
    }
    if (p.is_admin || p.role === "admin") {
      res.status(403).json({ error: "Admins are removed by another admin from the admin panel." });
      return;
    }
    const { data: authUser } = await sb.auth.admin.getUserById(userId);
    const email = authUser?.user?.email;
    if (!email) {
      res.status(400).json({ error: "This account has no email address to send a code to. Contact support from Help." });
      return;
    }
    const { data: prev } = await sb.from("account_delete_codes").select("sent_at").eq("user_id", userId).maybeSingle();
    const sentAt = (prev as { sent_at: string } | null)?.sent_at;
    if (sentAt && Date.now() - new Date(sentAt).getTime() < 60 * 1000) {
      res.status(429).json({ error: "We just sent a code. Wait a minute before asking again." });
      return;
    }
    const code = String(randomInt(0, 1000000)).padStart(6, "0");
    const { error } = await sb.from("account_delete_codes").upsert({
      user_id: userId,
      code_hash: deleteCodeHash(userId, code),
      attempts: 0,
      sent_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + DELETE_CODE_MINUTES * 60 * 1000).toISOString(),
    });
    if (error) throw error;
    const sent = await sendSimpleEmail({
      to: [{ email, name: p.first_name || undefined }],
      subject: `${code} is your Unify Learn account deletion code`,
      html: brandEmail({
        eyebrow: "Your account",
        title: "Confirm you want to delete your account",
        pose: "phone-out",
        body:
          `<p style="margin:0 0 4px;">Hi ${escHtml((p.first_name || "there").trim().split(/\s+/)[0])}, enter this code in the app to delete your Unify Learn account:</p>` +
          panel(`<div style="font-family:'DM Sans',Arial,sans-serif;font-size:32px;font-weight:700;letter-spacing:8px;text-align:center;color:#0a0a0a;">${code}</div>`) +
          `<p style="margin:8px 0 0;">It works for ${DELETE_CODE_MINUTES} minutes. Deleting can't be undone.</p>`,
        note: "Didn't ask for this? Don't share the code, and change your password. Your account stays as it is.",
      }),
    });
    if (!sent) {
      await sb.from("account_delete_codes").delete().eq("user_id", userId);
      res.status(502).json({ error: "We couldn't send the code right now. Try again in a few minutes." });
      return;
    }
    // Show where it went without printing the whole address.
    const [name, domain] = email.split("@");
    res.json({ ok: true, sentTo: `${name.slice(0, 2)}${"•".repeat(Math.max(1, name.length - 2))}@${domain}`, minutes: DELETE_CODE_MINUTES });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

router.delete("/me", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  const parsed = z.object({ confirm: z.literal("DELETE"), code: z.string().trim().regex(/^\d{6}$/) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Type DELETE and the 6-digit code from the email." });
    return;
  }
  try {
    const sb = supabaseAdmin();
    const { data: prof } = await sb.from("profiles").select("is_admin,role").eq("id", userId).maybeSingle();
    const p = prof as { is_admin?: boolean; role?: string } | null;
    if (p?.is_admin || p?.role === "admin") {
      res.status(403).json({ error: "Admins are removed by another admin from the admin panel." });
      return;
    }
    const { data: codeRow } = await sb.from("account_delete_codes").select("code_hash,attempts,expires_at").eq("user_id", userId).maybeSingle();
    const c = codeRow as { code_hash: string; attempts: number; expires_at: string } | null;
    if (!c || new Date(c.expires_at).getTime() < Date.now()) {
      res.status(410).json({ error: "That code has expired. Send a new one." });
      return;
    }
    if (c.attempts >= 5) {
      res.status(429).json({ error: "Too many wrong codes. Send a new one." });
      return;
    }
    if (deleteCodeHash(userId, parsed.data.code) !== c.code_hash) {
      await sb.from("account_delete_codes").update({ attempts: c.attempts + 1 }).eq("user_id", userId);
      res.status(400).json({ error: "That code isn't right. Check the latest email." });
      return;
    }
    // Class register entries stay with the class list; everything else cascades with the profile.
    await sb.from("attendance_records").update({ student_id: null }).eq("student_id", userId).not("entry_id", "is", null);
    await sb.from("class_list_entries").update({ student_id: null, claimed_at: null, claim_method: null, verified_email: null }).eq("student_id", userId);
    const { error } = await sb.from("profiles").delete().eq("id", userId);
    if (error) throw error;
    try {
      await sb.auth.admin.deleteUser(userId);
    } catch {
      // profile is gone; a leftover auth row can only sign in to onboarding
    }
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Authed: own profile, or onboarded:false when missing.
router.get("/me", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  try {
    // Profile, enrollments and saved position are independent: one round trip, not three.
    const sbm = supabaseAdmin();
    const [{ data, error }, { data: enrolled }, { data: saved }, { data: pendingRq }] = await Promise.all([
      sbm.from("profiles").select("*").eq("id", userId).single(),
      sbm.from("enrollments").select("course").eq("user_id", userId),
      sbm.from("resume_state").select("course,week,topic,lecture_no").eq("user_id", userId).maybeSingle(),
      // Review 4: a lecturer who signed up from the lecturer link waits on
      // approval before anything opens; the app reads this to hold them there.
      sbm.from("role_requests").select("role").eq("user_id", userId).eq("status", "pending").limit(1).maybeSingle(),
    ]);
    if (error || !data) {
      res.json({ onboarded: false, profile: null });
      return;
    }
    const p = data as {
      university?: string;
      role?: string;
      first_name?: string;
      is_admin?: boolean;
      email?: string;
      email_confirmed?: boolean;
    };
    // Students need a university; lecturers/contributors/admins stop after name.
    const onboarded =
      Boolean(p.university) ||
      ((p.role === "lecturer" || p.role === "contributor" || p.role === "admin") && Boolean(p.first_name));
    // One-time backfill (then only while unconfirmed): email + confirmation
    // from Auth, so publish notifications can reach confirmed inboxes.
    // Throttled per user (hourly): an unconfirmed account used to cost two extra
    // round trips on every /me.
    if ((!p.email || !p.email_confirmed) && Date.now() - (emailBackfillAt.get(userId) || 0) > 60 * 60 * 1000) {
      emailBackfillAt.set(userId, Date.now());
      try {
        const uRes = await supabaseAdmin().auth.admin.getUserById(userId);
        const u = (uRes.data as { user?: { email?: string; email_confirmed_at?: string } } | null)?.user;
        if (u?.email) {
          await supabaseAdmin()
            .from("profiles")
            .update({
              email: u.email.toLowerCase(),
              email_confirmed: Boolean(u.email_confirmed_at),
              updated_at: new Date().toISOString(),
            })
            .eq("id", userId);
          p.email = u.email.toLowerCase();
          p.email_confirmed = Boolean(u.email_confirmed_at);
        }
      } catch {
        // notify targeting degrades gracefully without it
      }
    }
    // SSO picture backfill: Google/Apple sign-in already stores the email
    // account's photo in user_metadata — copy it onto the profile while no
    // picture exists, so using the picture from the email needs no
    // revalidation round-trip from users.
    if (!(data as { avatar_url?: string }).avatar_url) {
      const now = Date.now();
      if (now - (picBackfillAt.get(userId) || 0) > 60 * 60 * 1000) {
        picBackfillAt.set(userId, now);
        try {
          const uRes = await supabaseAdmin().auth.admin.getUserById(userId);
          const u = (uRes.data as { user?: { user_metadata?: { avatar_url?: string; picture?: string } } } | null)?.user;
          const pic = (u?.user_metadata?.avatar_url || u?.user_metadata?.picture || "").trim();
          if (/^https:\/\//.test(pic)) {
            await supabaseAdmin()
              .from("profiles")
              .update({ avatar_url: pic, updated_at: new Date().toISOString() })
              .eq("id", userId);
            (data as { avatar_url?: string }).avatar_url = pic;
          }
        } catch {
          // retried on a later /me (hourly throttle)
        }
      }
    }
    // Week of the semester: the admin sets the semester's start date once (Admin
    // → Academic session); a profile's own date, if any, wins.
    const prof = data as { semester_start?: string | null; semester_weeks?: number | null };
    if (!prof.semester_start) {
      const cal = await getSemesterCalendar();
      if (cal.start) {
        prof.semester_start = cal.start;
        prof.semester_weeks = cal.weeks;
      }
    }
    // Effective admin: the is_admin flag, ADMIN_EMAILS, or the admin role.
    // (Admin is a first-class role now; the flag stays for older accounts.)
    let isAdmin = Boolean(p.is_admin) || p.role === "admin";
    if (!isAdmin) {
      const adminEmails = (process.env.ADMIN_EMAILS || "")
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      if (adminEmails.length) {
        try {
          const email = await authEmailOf(userId);
          if (email && adminEmails.includes(email)) isAdmin = true;
        } catch {
          // stay non-admin
        }
      }
    }
    // Never hand blank codes to clients (they render as ghost courses).
    let courses = ((enrolled ?? []) as { course: string }[])
      .map((r) => r.course)
      .filter((c) => c && c.trim());
    // A student with no courses (signed up before courses were assigned, or
    // wiped by promotion) gets their class's courses now, not a picker.
    if (!courses.length && onboarded && (p.role || "student") === "student" && (data as { department?: string }).department && (data as { level?: string }).level) {
      try {
        if (await syncClassCourses([userId])) {
          const { data: again } = await sbm.from("enrollments").select("course").eq("user_id", userId);
          courses = ((again ?? []) as { course: string }[]).map((r) => r.course).filter((c) => c && c.trim());
        }
      } catch {
        // Home still opens; Find courses is there
      }
    }
    // Resume: live position if tracked, else the most recently completed
    // topic (pre-tracking progress still resumes somewhere sensible).
    let resume: { course: string; week: number; topic: number; lecture: number } | null = null;
    if (saved) {
      const r = saved as { course: string; week: number; topic: number; lecture_no?: number };
      if (r.course) resume = { course: r.course, week: r.week, topic: r.topic, lecture: r.lecture_no || 1 };
    } else {
      const { data: last } = await supabaseAdmin()
        .from("topic_progress")
        .select("course,week,topic,lecture_no")
        .eq("user_id", userId)
        .order("completed_at", { ascending: false })
        .limit(1);
      const row = ((last ?? []) as { course: string; week: number; topic: number; lecture_no?: number }[])[0];
      if (row && row.course) resume = { course: row.course, week: row.week, topic: row.topic, lecture: row.lecture_no || 1 };
    }
    // An unpublished week (Studio S-L2) can't be resumed until it's back.
    if (resume && (await isWeekHidden(resume.course, resume.week))) resume = null;
    const pendingRole = (pendingRq as { role?: string } | null)?.role || null;
    res.json({ onboarded, profile: data, isAdmin, courses, resume, pendingRole, avatar: await avatarFor(data as { avatar_url?: string; email?: string } | null) });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Public: platform settings students need (active semester picker source).
router.get("/settings", async (_req: Request, res: Response) => {
  const cal = await getSemesterCalendar();
  res.json({ currentSemester: await getCurrentSemester(), semesterStart: cal.start, semesterWeeks: cal.weeks, semesterEnded: semesterEnded(cal) });
});

// Authed: enroll/unenroll in a course (taking for students, teaching for
// authors). This is the post-onboarding enrollment path (catalog buttons).
router.post("/enrollments", requireAuth, async (req: Request, res: Response) => {
  const parsed = z
    .object({ course: z.string().min(1).max(20), enroll: z.boolean() })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  const userId = (req as AuthedRequest).userId as string;
  const code = cleanCode(parsed.data.course);
  if (!code) {
    res.status(400).json({ error: "Invalid course" });
    return;
  }
  try {
    const sb = supabaseAdmin();
    const { data: courseRow } = await sb.from("courses").select("code").eq("code", code).single();
    if (!courseRow) {
      res.status(404).json({ error: "Course not found" });
      return;
    }
    if (parsed.data.enroll) {
      const { data: prof } = await sb.from("profiles").select("role,level").eq("id", userId).single();
      const role = (prof as { role?: string } | null)?.role || "student";
      const kind = role === "student" ? "taking" : "teaching";
      // Students: higher levels wait for promotion, the next semester for the
      // running one to end (lib/courseLock). Carryovers stay open.
      if (kind === "taking") {
        const [{ data: slots }, current, cal] = await Promise.all([
          sb.from("course_levels").select("level,semester").eq("course", code).limit(20),
          getCurrentSemester(),
          getSemesterCalendar(),
        ]);
        const why = courseLock((prof as { level?: string } | null)?.level, ((slots ?? []) as { level: string; semester: string }[]), current, semesterEnded(cal));
        if (why) {
          res.status(403).json({ error: `${code} is locked for now. ${why}.` });
          return;
        }
      }
      // Contributor cap at the self-enroll path too: a contributor tapping
      // Enroll on a 3rd course gets a 403, not a 3rd course. Only an admin
      // can assign more (with a reason).
      if (kind === "teaching" && role === "contributor") {
        const others = (await teachingCourses(userId)).filter((t) => t.course !== code);
        if (others.length >= CONTRIBUTOR_CAP) {
          res.status(403).json({ error: `Contributors write at most ${CONTRIBUTOR_CAP} courses. Ask an admin if you should take on more.` });
          return;
        }
      }
      const { error } = await sb
        .from("enrollments")
        .upsert({ user_id: userId, course: code, kind }, { onConflict: "user_id,course" });
      if (error) throw error;
    } else {
      const { error } = await sb.from("enrollments").delete().eq("user_id", userId).eq("course", code);
      if (error) throw error;
    }
    const { data: enrolled } = await sb.from("enrollments").select("course").eq("user_id", userId);
    res.json({ ok: true, enrolled: ((enrolled ?? []) as { course: string }[]).map((r) => r.course) });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Authed: re-enroll in every course with traces of this user (progress,
// resume). Self-heal for accounts whose enrollments were wiped (promote,
// admin cleanup) while learning history survived. Taking-kind only;
// existing rows untouched.
router.post("/enrollments/repair", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  try {
    const sb = supabaseAdmin();
    const [prog, resume, known] = await Promise.all([
      sb.from("topic_progress").select("course").eq("user_id", userId).limit(500),
      sb.from("resume_state").select("course").eq("user_id", userId).single(),
      sb.from("courses").select("code"),
    ]);
    const valid = new Set(
      ((known.data ?? []) as { code: string }[]).map((r) => r.code.toUpperCase())
    );
    const found = new Set<string>();
    for (const r of ((prog.data ?? []) as { course: string }[])) {
      const c = String(r.course || "").trim().toUpperCase();
      if (c && valid.has(c)) found.add(c);
    }
    const rc = (resume.data as { course?: string } | null)?.course;
    if (rc && rc.trim() && valid.has(rc.trim().toUpperCase())) {
      found.add(rc.trim().toUpperCase());
    }
    const { data: prof } = await sb.from("profiles").select("role").eq("id", userId).single();
    const kind = (prof as { role?: string } | null)?.role === "student" ? "taking" : "teaching";
    let restored = 0;
    for (const course of found) {
      const { error } = await sb
        .from("enrollments")
        .upsert({ user_id: userId, course, kind }, { onConflict: "user_id,course" });
      if (error) throw error;
      restored += 1;
    }
    const { data: enrolled } = await sb.from("enrollments").select("course").eq("user_id", userId);
    res.json({
      ok: true,
      restored,
      enrolled: ((enrolled ?? []) as { course: string }[]).map((r) => r.course),
    });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});
// Authed: record the live learning position (week view / tab switch feeds
// the dashboard Resume card). Topic here is the reader tab index.
router.post("/resume", requireAuth, async (req: Request, res: Response) => {
  const parsed = z
    .object({
      course: z.string().min(1).max(20),
      week: z.number().int().min(1).max(52),
      topic: z.number().int().min(0).max(100),
      lectureNo: z.number().int().min(1).max(3).default(1),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  const userId = (req as AuthedRequest).userId as string;
  const course = cleanCode(parsed.data.course);
  if (!course) {
    res.status(400).json({ error: "Invalid course" });
    return;
  }
  try {
    const { error } = await supabaseAdmin()
      .from("resume_state")
      .upsert(
        {
          user_id: userId,
          course,
          week: parsed.data.week,
          topic: parsed.data.topic,
          lecture_no: parsed.data.lectureNo,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" }
      );
    if (error) throw error;
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Authed: partial profile update (display name etc). Full setup goes via /onboarding.
router.put("/me", requireAuth, async (req: Request, res: Response) => {
  const parsed = profileSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  const userId = (req as AuthedRequest).userId as string;
  const d = parsed.data;
  try {
    if (await hocClassChangeBlocked(userId, d)) {
      res.status(403).json({ error: HOC_CLASS_LOCKED });
      return;
    }
    const { data, error } = await supabaseAdmin()
      .from("profiles")
      .upsert(
        {
          id: userId,
          first_name: d.firstName,
          university: d.university,
          faculty: d.faculty,
          department: d.department,
          level: d.level,
          university_id: d.universityId,
          grad_target: d.gradTarget,
          // The profile's one target is the CGPA target: the onboarding pick sets it too.
          ...(d.gradTarget != null ? { cgpa_target: d.gradTarget } : {}),
          // role is immutable: never updated via PUT (see POST lock above)
          ...(typeof d.notifyNewNotes === "boolean" ? { notify_new_notes: d.notifyNewNotes } : {}),
          ...(typeof d.emailUpdates === "boolean" ? { email_updates: d.emailUpdates } : {}),
          ...(d.quietStart !== undefined ? { quiet_start: d.quietStart } : {}),
          ...(d.quietEnd !== undefined ? { quiet_end: d.quietEnd } : {}),
          ...(d.studyGoal ? { study_goal: d.studyGoal } : {}),
          ...(d.studyTime ? { study_time: d.studyTime } : {}),
          ...(d.focusMinutes ? { focus_minutes: d.focusMinutes } : {}),
          ...(d.title !== undefined ? { title: d.title || null } : {}),
          ...(d.bio !== undefined ? { bio: d.bio || null } : {}),
          ...(d.contactEmail !== undefined ? { contact_email: d.contactEmail.toLowerCase() || null } : {}),
          ...(d.links !== undefined ? { links: d.links || null } : {}),
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" }
      )
      .select("*")
      .single();
    if (error) throw error;
    res.json({ ok: true, profile: data });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Authed: latest notifications + unread count (the bell badge polls this).
router.get("/notifications", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 50);
  try {
    const sb = supabaseAdmin();
    const { data, error } = await sb
      .from("notifications")
      .select("id,type,title,body,course,week,topic,link,read,pinned,created_at")
      .eq("user_id", userId)
      .order("pinned", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) throw error;
    const { count, error: cErr } = await sb
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("read", false);
    if (cErr) throw cErr;
    res.json({ notifications: data ?? [], unread: count ?? 0 });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Authed: mark notifications read (explicit ids, or all:true).
router.post("/notifications/read", requireAuth, async (req: Request, res: Response) => {
  const parsed = z
    .object({ ids: z.array(z.string().uuid()).max(50).optional(), all: z.boolean().optional() })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  if (!parsed.data.ids?.length && !parsed.data.all) {
    res.status(400).json({ error: "Provide ids or all:true" });
    return;
  }
  const userId = (req as AuthedRequest).userId as string;
  try {
    const query = supabaseAdmin().from("notifications").update({ read: true }).eq("user_id", userId);
    if (parsed.data.ids?.length) query.in("id", parsed.data.ids);
    const { error } = await query;
    if (error) throw error;
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Authed: delete one of my notifications. Scoped to the caller, so someone
// else's id simply matches nothing.
router.delete("/notifications/:id", requireAuth, async (req: Request, res: Response) => {
  const parsed = z.string().uuid().safeParse(req.params.id);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid notification id" });
    return;
  }
  const userId = (req as AuthedRequest).userId as string;
  try {
    const { error } = await supabaseAdmin().from("notifications").delete().eq("user_id", userId).eq("id", parsed.data);
    if (error) throw error;
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Authed: clear all of my notifications, including ones past the page's list
// limit. Pinned messages from Unify stay (delete those one at a time).
router.delete("/notifications", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  try {
    const { error } = await supabaseAdmin().from("notifications").delete().eq("user_id", userId).eq("pinned", false);
    if (error) throw error;
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// ---- Web Push subscriptions (browser push, third notify leg) ----
const pushSubSchema = z.object({
  endpoint: z.string().url().max(1000),
  keys: z.object({ p256dh: z.string().min(1).max(300), auth: z.string().min(1).max(200) }),
});

router.post("/push/subscribe", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  const parsed = pushSubSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  try {
    const { error } = await supabaseAdmin().from("push_subscriptions").upsert(
      {
        user_id: userId,
        endpoint: parsed.data.endpoint,
        p256dh: parsed.data.keys.p256dh,
        auth: parsed.data.keys.auth,
      },
      { onConflict: "endpoint" }
    );
    if (error) throw error;
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

router.post("/push/unsubscribe", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  const parsed = z.object({ endpoint: z.string().max(1000).optional() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  try {
    const sb = supabaseAdmin();
    if (parsed.data.endpoint) {
      await sb.from("push_subscriptions").delete().eq("user_id", userId).eq("endpoint", parsed.data.endpoint);
    } else {
      await sb.from("push_subscriptions").delete().eq("user_id", userId);
    }
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// The browser replaced this phone's push subscription (pushsubscriptionchange
// in sw.js). The worker has no sign-in, so the old endpoint is the proof: only
// a row that already exists moves to the new one. Without this, reminders went
// quiet until the person opened the app and turned notifications on again.
const pushRotateLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false });
router.post("/push/rotate", pushRotateLimiter, async (req: Request, res: Response) => {
  const parsed = pushSubSchema.extend({ oldEndpoint: z.string().url().max(1000) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body" });
    return;
  }
  try {
    const { data, error } = await supabaseAdmin()
      .from("push_subscriptions")
      .update({ endpoint: parsed.data.endpoint, p256dh: parsed.data.keys.p256dh, auth: parsed.data.keys.auth })
      .eq("endpoint", parsed.data.oldEndpoint)
      .select("user_id");
    if (error) throw error;
    res.json({ ok: true, moved: (data ?? []).length });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Studio: fetch a pasted image link so the Studio can save its own copy
// (lib/remoteImage.ts). Authors only, a few a minute.
const imageFetchLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => (req as AuthedRequest).userId || "anon",
  message: { error: "Too many pictures at once. Wait a minute." },
});
router.post("/studio/fetch-image", requireAuth, requireAuthor, imageFetchLimiter, async (req: Request, res: Response) => {
  const parsed = z.object({ url: z.string().min(8).max(4000) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Pass { url }." });
    return;
  }
  try {
    const { bytes, type } = await fetchRemoteImage(parsed.data.url);
    res.setHeader("Content-Type", type);
    res.setHeader("Cache-Control", "no-store");
    res.send(bytes);
  } catch (e) {
    const msg = e instanceof ImageFetchError ? e.message : "That picture couldn't be fetched.";
    res.status(422).json({ error: msg });
  }
});

// Studio diagram upload through the API. The browser saves straight to the
// diagrams bucket first, but Storage only lets in profiles that is_author()
// accepts (migration 0033). The Studio also lets in admins named in
// ADMIN_EMAILS, so those uploads were refused and the picture never saved.
// This route uses the same author check as the Studio itself.
router.post("/studio/diagram", requireAuth, requireAuthor, imageFetchLimiter, async (req: Request, res: Response) => {
  const parsed = z.object({ image: z.string().min(100).max(3000000), course: z.string().max(20).optional(), week: z.number().int().min(1).max(52).optional() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Pass { image: dataURL, course, week } (up to 2 MB)." });
    return;
  }
  const m = parsed.data.image.match(/^data:([^;,]*)(?:;[^,]*)?;base64,([\s\S]+)$/i);
  if (!m) {
    res.status(400).json({ error: "That picture couldn't be read." });
    return;
  }
  const buf = Buffer.from(m[2].replace(/\s+/g, ""), "base64");
  if (buf.length > 2 * 1024 * 1024) {
    res.status(400).json({ error: "That picture is too big." });
    return;
  }
  const kind =
    buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff ? "jpg" :
    buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 ? "png" :
    buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP" ? "webp" : "";
  if (!kind) {
    res.status(400).json({ error: "That file isn't a picture." });
    return;
  }
  const course = (parsed.data.course || "misc").replace(/[^A-Za-z0-9]+/g, "").slice(0, 12) || "misc";
  const path = `${course}/w${parsed.data.week || 0}/${Date.now()}-${randomInt(1e6)}.${kind}`;
  try {
    const sb = supabaseAdmin();
    const { error } = await sb.storage.from("diagrams").upload(path, buf, { contentType: kind === "jpg" ? "image/jpeg" : `image/${kind}`, upsert: false, cacheControl: "31536000" });
    if (error) throw error;
    res.json({ ok: true, url: sb.storage.from("diagrams").getPublicUrl(path).data.publicUrl });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Authed: complete onboarding (server-validated — replaces client Firestore write).
router.post("/onboarding", requireAuth, async (req: Request, res: Response) => {
  const parsed = onboardingSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  const userId = (req as AuthedRequest).userId as string;
  const d = parsed.data;
  // Role is never written here: a new row takes the column default (student)
  // and an existing row keeps whatever the server granted it.
  let isNewProfile = true;
  try {
    const { data: existing } = await supabaseAdmin()
      .from("profiles")
      .select("role")
      .eq("id", userId)
      .single();
    isNewProfile = !(existing as { role?: string } | null)?.role;
  } catch {
    // No existing profile (or lookup failed) -> treat as new, continue.
    isNewProfile = true;
  }
  try {
    if (await hocClassChangeBlocked(userId, d)) {
      res.status(403).json({ error: HOC_CLASS_LOCKED });
      return;
    }
    const { data, error } = await supabaseAdmin()
      .from("profiles")
      .upsert(
        {
          id: userId,
          first_name: d.firstName,
          university: d.university,
          faculty: d.faculty,
          department: d.department,
          level: d.level,
          university_id: d.universityId ?? null,
          grad_target: d.gradTarget ?? null,
          ...(d.gradTarget != null ? { cgpa_target: d.gradTarget } : {}),
          semester: d.semester ?? null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" }
      )
      .select("*")
      .single();
    if (error) throw error;
    const isStudent = ((data as { role?: string } | null)?.role || "student") === "student";
    // Enrollments: full replace (taking for students, teaching for authors).
    if (d.courses && d.courses.length) {
      const sb2 = supabaseAdmin();
      const codes = [...new Set(d.courses.map((c) => String(c).trim().toUpperCase()).filter(Boolean))];
      const { data: known } = await sb2.from("courses").select("code").in("code", codes);
      const valid = new Set(((known ?? []) as { code: string }[]).map((r) => r.code));
      const kind = isStudent ? "taking" : "teaching";
      await sb2.from("enrollments").delete().eq("user_id", userId);
      const rows = codes.filter((c) => valid.has(c)).map((course) => ({ user_id: userId, course, kind }));
      if (rows.length) {
        const { error: eErr } = await sb2.from("enrollments").insert(rows);
        if (eErr) throw eErr;
      }
    }
    // Students never pick courses: their class's courses for this semester are
    // enrolled for them (and swapped if they change department or level).
    if (isStudent) await syncClassCourses([userId]).catch((e) => console.warn("[class-courses] onboarding", e));
    // First onboarding ever: drop a welcome notification (re-saves skip it).
    if (isNewProfile) {
      try {
        await supabaseAdmin().from("notifications").insert({
          user_id: userId,
          type: "welcome",
          title: "Welcome to Unify Learn",
          body: isStudent
            ? "You're in. Open Week 1 of any of your courses and finish your first topic: a few minutes is enough to start."
            : "Your author account is ready. Open the Studio to publish your first topic.",
          link: isStudent ? "/course" : "/studio",
        });
      } catch {
        // onboarding must never fail on a nicety
      }
      // And once by email: their name, assigned courses and a link into Week 1.
      // Sent in the background so finishing setup never waits on Brevo.
      if (isStudent) void sendWelcomeEmail(userId, d.firstName);
    }
    res.json({ ok: true, profile: data });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Public: course list with levels + semesters. ?level= / ?semester= filter.
router.get("/courses", async (req: Request, res: Response) => {
  const level = String(req.query.level || "");
  const semester = String(req.query.semester || "");
  try {
    // The whole list is the same for everyone: built once a minute (cleared on
    // any course or note write) instead of 4-5 database trips per request.
    let out = await cachedWeek("catalog:courseList", () => buildCourseList());
    if (level) out = out.filter((c) => c.levels.includes(level));
    if (semester) out = out.filter((c) => c.semesters.includes(semester));
    res.json(out);
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Public: the courses a class takes (department code + level), from the
// faculty's course sheet (migration 0060). Onboarding ticks them for the
// student, so nobody scrolls the whole faculty list to find their own.
// Shared courses appear under every class that takes them.
router.get("/courses/for-class", async (req: Request, res: Response) => {
  const department = String(req.query.department || "").trim().toUpperCase();
  const level = String(req.query.level || "").trim();
  const semester = String(req.query.semester || "").trim();
  if (!department || !level) {
    res.status(400).json({ error: "Department and level are required." });
    return;
  }
  try {
    const rows = await cachedWeek(`catalog:class:${department}|${level}`, async () => {
      const { data, error } = await supabaseAdmin()
        .from("course_departments")
        .select("course,semester,status")
        .eq("department", department)
        .eq("level", level)
        .order("course")
        .limit(200);
      if (error) throw error;
      return (data ?? []) as { course: string; semester: string; status: string }[];
    });
    const titles = new Map((await cachedWeek("catalog:courseList", () => buildCourseList())).map((c) => [c.code, c.title]));
    res.json({
      courses: rows
        .filter((r) => !semester || r.semester === semester)
        .map((r) => ({ code: r.course, title: titles.get(r.course) || "", status: r.status })),
    });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

type CourseListItem = { code: string; title: string; levels: string[]; semesters: string[]; weeks: number; lecturers: string[]; staff: { name: string; avatar: string; persona: string }[] };
async function buildCourseList(): Promise<CourseListItem[]> {
    const sb = supabaseAdmin();
    // Independent reads go out together: one round trip instead of four in a row.
    const [coursesRes, linksRes, weeksRes, teachingRes] = await Promise.all([
      sb.from("courses").select("code,title").order("code"),
      catalogLevels(),
      // Week counts ride along so catalog screens never fan out into one
      // request per course (that N+1 is what melts the server in a pilot).
      catalogWeeks(),
      sb.from("enrollments").select("course,user_id").eq("kind", "teaching").limit(2000).then((r) => r, () => ({ data: null })),
    ]);
    if (coursesRes.error) throw coursesRes.error;
    if (linksRes.error) throw linksRes.error;
    if (weeksRes.error) throw weeksRes.error;
    const courses = coursesRes.data;
    const links = linksRes.data;
    const weekRows = weeksRes.data;
    const weeksByCourse: Record<string, number> = {};
    for (const w of ((weekRows ?? []) as { course: string }[])) {
      weeksByCourse[w.course] = (weeksByCourse[w.course] || 0) + 1;
    }
    // Course cards show the course's LECTURER (review p.4: "Show the lecturer's
    // name, not the contributor's"), capitalised ("Dr Yussuf", not "dr yussuf"),
    // with their uploaded photo or their Box Boy persona (no generated patterns).
    // Batched, no N+1.
    const staffByCourse: Record<string, { name: string; avatar: string; persona: string }[]> = {};
    const titleCase = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase().replace(/(^|[\s'’\-.])([a-z])/g, (_, a, b) => a + b.toUpperCase());
    try {
      const teaching = teachingRes.data;
      const ids = [...new Set(((teaching ?? []) as { course: string; user_id: string }[]).map((t) => t.user_id))].slice(0, 500);
      if (ids.length) {
        const { data: profs } = await sb.from("profiles").select("id,first_name,avatar_url,box_boy_persona,role").in("id", ids).eq("role", "lecturer");
        const byId: Record<string, { name: string; avatar: string; persona: string }> = {};
        for (const p of ((profs ?? []) as { id: string; first_name: string; avatar_url: string; box_boy_persona: string | null }[])) {
          if (p.first_name) byId[p.id] = { name: titleCase(p.first_name), avatar: p.avatar_url || "", persona: p.box_boy_persona || "" };
        }
        for (const t of ((teaching ?? []) as { course: string; user_id: string }[])) {
          const who = byId[t.user_id];
          if (!who) continue;
          const list = (staffByCourse[t.course] = staffByCourse[t.course] || []);
          if (list.some((s) => s.name === who.name) || list.length >= 4) continue;
          list.push(who);
        }
      }
    } catch {
      // cards fall back to code-only
    }
    const byCourse: Record<string, { levels: string[]; semesters: string[] }> = {};
    for (const l of ((links ?? []) as { course: string; level: string; semester: string }[])) {
      const e = (byCourse[l.course] = byCourse[l.course] || { levels: [], semesters: [] });
      if (!e.levels.includes(l.level)) e.levels.push(l.level);
      if (l.semester && !e.semesters.includes(l.semester)) e.semesters.push(l.semester);
    }
    return ((courses ?? []) as { code: string; title: string }[])
      .filter((c) => c.code && c.code.trim())
      .map((c) => ({
      ...c,
      levels: (byCourse[c.code]?.levels || []).sort(),
      semesters: (byCourse[c.code]?.semesters || []).sort(),
      weeks: weeksByCourse[c.code] || 0,
      lecturers: (staffByCourse[c.code] || []).map((s) => s.name),
      staff: staffByCourse[c.code] || [],
    }));
}

// Public: course search across code, title AND aliases (BUG-006: "ME 352"
// finds "MEE 352"). Level-scoped when given; spans both semesters with
// badges so nothing hides — enrollment stays the student's choice.
router.get("/courses/search", async (req: Request, res: Response) => {
  const q = String(req.query.q || "").trim();
  const level = String(req.query.level || "");
  if (q.length < 2) {
    res.status(400).json({ error: "Type at least 2 characters to search." });
    return;
  }
  try {
    const sb = supabaseAdmin();
    const like = `%${q.replace(/[%_,]/g, "")}%`;
    const [coursesRes, aliasRes, linksRes, weeksRes] = await Promise.all([
      sb.from("courses").select("code,title").or(`code.ilike.${like},title.ilike.${like}`).limit(30),
      sb.from("course_aliases").select("alias,course").ilike("alias", like).limit(30),
      catalogLevels(),
      catalogWeeks(),
    ]);
    const err = coursesRes.error || aliasRes.error || linksRes.error || weeksRes.error;
    if (err) throw err;
    const byCode = new Map<string, { code: string; title: string; viaAlias?: string }>();
    for (const c of ((coursesRes.data ?? []) as { code: string; title: string }[])) {
      if (c.code) byCode.set(c.code, { code: c.code, title: c.title });
    }
    const aliasTargets = (((aliasRes.data ?? []) as { alias: string; course: string }[]))
      .map((a) => a.course)
      .filter((code) => code && !byCode.has(code));
    if (aliasTargets.length) {
      const { data: extra } = await sb.from("courses").select("code,title").in("code", aliasTargets);
      for (const c of ((extra ?? []) as { code: string; title: string }[])) {
        if (c.code) byCode.set(c.code, { code: c.code, title: c.title });
      }
    }
    const aliasByCourse = new Map<string, string>();
    for (const a of ((aliasRes.data ?? []) as { alias: string; course: string }[])) {
      if (byCode.has(a.course) && !aliasByCourse.has(a.course)) aliasByCourse.set(a.course, a.alias);
    }
    const byCourse: Record<string, { levels: string[]; semesters: string[] }> = {};
    for (const l of ((linksRes.data ?? []) as { course: string; level: string; semester: string }[])) {
      const e = (byCourse[l.course] = byCourse[l.course] || { levels: [], semesters: [] });
      if (!e.levels.includes(l.level)) e.levels.push(l.level);
      if (l.semester && !e.semesters.includes(l.semester)) e.semesters.push(l.semester);
    }
    const weeksByCourse: Record<string, number> = {};
    for (const w of ((weeksRes.data ?? []) as { course: string }[])) {
      weeksByCourse[w.course] = (weeksByCourse[w.course] || 0) + 1;
    }
    let out = [...byCode.values()].map((c) => ({
      ...c,
      levels: (byCourse[c.code]?.levels || []).sort(),
      semesters: (byCourse[c.code]?.semesters || []).sort(),
      weeks: weeksByCourse[c.code] || 0,
      matchedAlias: aliasByCourse.get(c.code) || null,
    }));
    if (level) out = out.filter((c) => c.levels.includes(level));
    res.json(out);
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Public: one week of a course. Topics assemble from the latest version
// of each topic_note (v1, v2, v3...); the weeks row is only the shell
// (title/subtitle/eoq). Legacy week-embedded topics still work until the
// boot backfill moves them into topic_notes.
type TopicNoteRow = {
  id: string;
  course: string;
  week: number;
  topic: number;
  lecture_no?: number;
  version: number;
  title: string;
  note_json: unknown;
  author_id: string | null;
  created_at: string;
};

type TopicMeta = {
  topic: number;
  lecture: number;
  version: number;
  id: string;
  title: string;
  authorId: string | null;
  versions: { id: string; version: number; authorId: string | null; createdAt: string }[];
};

function courseVariants(code: string): string[] {
  return [...new Set([code, code.replace(/\s/g, "")])];
}

async function topicRowsFor(course: string, week: number): Promise<TopicNoteRow[]> {
  const sb = supabaseAdmin();
  // One query per code spelling, run together; results keep spelling order.
  const results = await Promise.all(
    courseVariants(course).map((v) =>
      sb
        .from("topic_notes")
        .select("id,course,week,topic,lecture_no,version,title,note_json,author_id,created_at")
        .eq("course", v)
        .eq("week", week)
        .order("lecture_no")
        .order("topic")
        .order("version", { ascending: false })
    )
  );
  const out: TopicNoteRow[] = [];
  for (const { data, error } of results) {
    if (error) throw error;
    out.push(...((data ?? []) as TopicNoteRow[]));
  }
  return out;
}

function groupTopics(rows: TopicNoteRow[]): { topics: unknown[]; meta: TopicMeta[]; lectures: number[] } {
  const byKey = new Map<string, TopicNoteRow[]>();
  for (const r of rows) {
    const lecture = r.lecture_no || 1;
    const key = `${lecture}::${r.topic}`;
    const list = byKey.get(key) || [];
    list.push(r);
    byKey.set(key, list);
  }
  const topics: unknown[] = [];
  const meta: TopicMeta[] = [];
  const lectureSet = new Set<number>();
  const sortedKeys = [...byKey.keys()].sort((a, b) => {
    const [la, ta] = a.split("::").map(Number);
    const [lb, tb] = b.split("::").map(Number);
    return la - lb || ta - tb;
  });
  for (const key of sortedKeys) {
    const list = byKey.get(key) as TopicNoteRow[];
    const [lecture, num] = key.split("::").map(Number);
    lectureSet.add(lecture);
    const sorted = [...list].sort((a, b) => b.version - a.version);
    const payload = sorted[0].note_json;
    topics.push(
      payload && typeof payload === "object" && !Array.isArray(payload)
        ? { ...(payload as Record<string, unknown>), lecture }
        : payload
    );
    meta.push({
      topic: num,
      lecture,
      version: sorted[0].version,
      id: sorted[0].id,
      title: sorted[0].title,
      authorId: sorted[0].author_id,
      versions: sorted.map((r) => ({
        id: r.id,
        version: r.version,
        authorId: r.author_id,
        createdAt: r.created_at,
      })),
    });
  }
  return { topics, meta, lectures: [...lectureSet].sort((a, b) => a - b) };
}

router.get("/courses/:code/weeks/:week", requireAuth, requireCourseAccess, async (req: Request, res: Response) => {
  const code = cleanCode(decodeURIComponent(req.params.code));
  const week = Number(req.params.week);
  if (!code) {
    res.status(400).json({ error: "Invalid course" });
    return;
  }
  if (!Number.isInteger(week) || week < 1) {
    res.status(400).json({ error: "Invalid week" });
    return;
  }
  try {
    // Unpublished (Studio S-L2): hidden from students, still open to staff.
    const hidden = await isWeekHidden(code, week);
    if (hidden && !(await isCourseStaff((req as AuthedRequest).userId))) {
      res.status(404).json({ error: "Week not found", code: "UNPUBLISHED" });
      return;
    }
    const assembled = await assembleWeek(code, week);
    if (!assembled) {
      res.status(404).json({ error: "Week not found" });
      return;
    }
    res.json(hidden ? { ...assembled, unpublished: true } : assembled);
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Shared assembly (reader + public share links): shell + latest topics.
// Cached for a minute (lib/weekCache); any note write clears it.
function assembleWeek(code: string, week: number): ReturnType<typeof assembleWeekFresh> {
  return cachedWeek(`${cleanCode(code) || code}|${week}`, () => assembleWeekFresh(code, week));
}
async function assembleWeekFresh(
  code: string,
  week: number
): Promise<{ course: string; week: number; title: string; subtitle: string; note_json: unknown; topicMeta: TopicMeta[]; lectures: number[]; authors: { name: string; avatar: string }[]; lecturerCheck?: { checked: boolean; by: string; at: string } } | null> {
  const sb = supabaseAdmin();
  type Shell = { course: string; week: number; title: string; subtitle: string; note_json: unknown };
  // Shell lookups (every code spelling) and topic rows all run together;
  // the first spelling that has a shell still wins, as before.
  const [shells, rows] = await Promise.all([
    Promise.all(
      courseVariants(code).map((v) =>
        sb.from("weeks").select("course,week,title,subtitle,note_json").eq("course", v).eq("week", week).maybeSingle()
      )
    ),
    topicRowsFor(code, week),
  ]);
  const shell: Shell | null = (shells.find((r) => !r.error && r.data)?.data as Shell | undefined) ?? null;
  if (!shell && rows.length === 0) return null;
  if (rows.length === 0 && shell) {
    return { ...shell, topicMeta: [], lectures: [1], authors: [] };
  }
  const { topics, meta, lectures } = groupTopics(rows);
  const shellNote = ((shell?.note_json ?? {}) as Record<string, unknown>) || {};
  const course = shell?.course ?? rows[0].course;
  const title = shell?.title || (typeof shellNote.title === "string" ? shellNote.title : `Week ${week}`);
  const subtitle = shell?.subtitle || (typeof shellNote.subtitle === "string" ? shellNote.subtitle : "");
  // Contributor badges: distinct authors behind this week's topics, with
  // pictures (upload wins, Gravatar-by-email fallback).
  let authors: { name: string; avatar: string }[] = [];
  try {
    const ids = [...new Set(rows.map((r) => r.author_id).filter(Boolean))] as string[];
    if (ids.length) {
      const { data: profs } = await sb.from("profiles").select("id,first_name,email,avatar_url").in("id", ids.slice(0, 20));
      const { createHash } = await import("node:crypto");
      const seen = new Set<string>();
      for (const p of ((profs ?? []) as { id: string; first_name: string; email: string; avatar_url: string }[])) {
        const nm = (p.first_name || "").trim();
        if (!nm || seen.has(nm)) continue;
        seen.add(nm);
        let avatar = (p.avatar_url || "").trim();
        if (!avatar && p.email) {
          avatar = `https://www.gravatar.com/avatar/${createHash("md5").update(p.email.trim().toLowerCase()).digest("hex")}?d=identicon&s=128`;
        }
        authors.push({ name: nm, avatar });
        if (authors.length >= 4) break;
      }
    }
  } catch {
    // badges stay empty; content never blocks on them
  }
  return {
    course,
    week,
    title,
    subtitle,
    note_json: { ...shellNote, course, week, title, subtitle, topics },
    topicMeta: meta,
    lectures,
    authors,
    lecturerCheck: await lecturerCheckFor(code, week, rows),
  };
}

// Weeks live in a course, and how many of them a lecturer has marked
// reviewed after the newest topic version (same rule as lecturerCheckFor).
async function weekCheckCounts(code: string): Promise<{ weeksLive: number; weeksChecked: number }> {
  try {
    const sb = supabaseAdmin();
    const [notes, reviews] = await Promise.all([
      sb.from("topic_notes").select("week,created_at").in("course", courseVariants(code)).limit(5000),
      sb.from("week_reviews").select("week,updated_at").in("course", courseVariants(code)).eq("status", "reviewed").limit(2000),
    ]);
    const newest = new Map<number, number>();
    const hidden = await hiddenSet();
    for (const n of ((notes.data ?? []) as { week: number; created_at: string }[])) {
      if (hidden.has(weekKey(code, n.week))) continue; // unpublished: not live
      newest.set(n.week, Math.max(newest.get(n.week) || 0, Date.parse(n.created_at) || 0));
    }
    const checked = new Set<number>();
    for (const r of ((reviews.data ?? []) as { week: number; updated_at: string }[])) {
      const n = newest.get(r.week);
      if (n !== undefined && Date.parse(r.updated_at) >= n) checked.add(r.week);
    }
    return { weeksLive: newest.size, weeksChecked: checked.size };
  } catch {
    return { weeksLive: 0, weeksChecked: 0 };
  }
}

// Contributor Studio handoff: a week shows a yellow clock until a lecturer
// checks it. "Checked" needs a lecturer's "reviewed" (L13) made AFTER the
// newest topic version, so a later edit puts the clock back until they look
// again. "Needs changes" or no review at all is still waiting.
async function lecturerCheckFor(code: string, week: number, rows: TopicNoteRow[]): Promise<{ checked: boolean; by: string; at: string }> {
  const waiting = { checked: false, by: "", at: "" };
  try {
    const sb = supabaseAdmin();
    const { data } = await sb.from("week_reviews").select("lecturer_id,status,updated_at").in("course", courseVariants(code)).eq("week", week).eq("status", "reviewed");
    const newestNote = Math.max(0, ...rows.map((r) => Date.parse((r as { created_at?: string }).created_at || "") || 0));
    const fresh = ((data ?? []) as { lecturer_id: string; updated_at: string }[])
      .filter((r) => Date.parse(r.updated_at) >= newestNote)
      .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))[0];
    if (!fresh) return waiting;
    const { data: p } = await sb.from("profiles").select("first_name").eq("id", fresh.lecturer_id).maybeSingle();
    return { checked: true, by: (p as { first_name?: string } | null)?.first_name || "the lecturer", at: fresh.updated_at };
  } catch {
    return waiting; // never block the notes on this
  }
}

// ---- Expiring share links (/s/:token): any signed-in user shares a
// week; recipients read free until expiry, no account needed. ----
const shareCreateSchema = z.object({
  course: z.string().min(1).max(20),
  week: z.number().int().min(1).max(52),
  ttlHours: z.number().int().min(1).max(720).default(168),
});

router.post("/share", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  const parsed = shareCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  const course = cleanCode(parsed.data.course);
  if (!course) {
    res.status(400).json({ error: "Invalid course" });
    return;
  }
  try {
    // Sharing is an author/admin act (lecturers, contributors, admins).
    // Students read shared links; they don't mint them.
    const { data: prof } = await supabaseAdmin().from("profiles").select("role,is_admin").eq("id", userId).single();
    const p = prof as { role?: string; is_admin?: boolean } | null;
    const canShare = Boolean(p?.is_admin || (p?.role && ["lecturer", "contributor", "admin"].includes(p.role)));
    if (!canShare) {
      res.status(403).json({ error: "Only authors and admins can share notes" });
      return;
    }
    // Only share weeks that actually exist.
    const assembled = await assembleWeek(course, parsed.data.week);
    if (!assembled) {
      res.status(404).json({ error: "Week not found" });
      return;
    }
    const { randomBytes } = await import("node:crypto");
    const token = randomBytes(9).toString("base64url");
    const expires_at = new Date(Date.now() + parsed.data.ttlHours * 3600000).toISOString();
    const { error } = await supabaseAdmin().from("share_links").insert({
      token,
      user_id: userId,
      course,
      week: parsed.data.week,
      expires_at,
    });
    if (error) throw error;
    res.json({ ok: true, token, expires_at, views: 0 });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Public: resolve a share link (no session needed). 404 unknown, 410
// expired. Views count up; content is always the live latest version.
// Authed: my links (manage + revoke expired ones). Registered BEFORE
// /share/:token: Express matches in order, and "mine" would otherwise be
// swallowed as a token and 404 (that silently broke the live-links list).
router.get("/share/mine", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  try {
    const { data, error } = await supabaseAdmin()
      .from("share_links")
      .select("token,course,week,expires_at,views,created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw error;
    res.json({ links: data ?? [] });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

router.get("/share/:token", async (req: Request, res: Response) => {
  const token = String(req.params.token || "").slice(0, 64);
  if (!token) {
    res.status(400).json({ error: "Invalid token" });
    return;
  }
  try {
    const sb = supabaseAdmin();
    const { data, error } = await sb
      .from("share_links")
      .select("course,week,expires_at,views")
      .eq("token", token)
      .single();
    if (error || !data) {
      res.status(404).json({ error: "Link not found" });
      return;
    }
    const row = data as { course: string; week: number; expires_at: string; views: number };
    if (new Date(row.expires_at).getTime() <= Date.now()) {
      res.status(410).json({ error: "This link expired" });
      return;
    }
    if (await isWeekHidden(row.course, row.week)) {
      res.status(404).json({ error: "Week not found", code: "UNPUBLISHED" });
      return;
    }
    const assembled = await assembleWeek(row.course, row.week);
    if (!assembled) {
      res.status(404).json({ error: "Week not found" });
      return;
    }
    await sb
      .from("share_links")
      .update({ views: (row.views || 0) + 1 })
      .eq("token", token);
    res.json({ ...assembled, share: { token, expires_at: row.expires_at, views: (row.views || 0) + 1 } });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

router.delete("/share/:token", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  try {
    const sb = supabaseAdmin();
    const { data: existing } = await sb
      .from("share_links")
      .select("user_id")
      .eq("token", req.params.token)
      .single();
    if (!existing) {
      res.status(404).json({ error: "Link not found" });
      return;
    }
    const owner = (existing as { user_id: string }).user_id === userId;
    let admin = owner;
    if (!owner) {
      const { data: prof } = await sb.from("profiles").select("is_admin,role").eq("id", userId).single();
      const p = prof as { is_admin?: boolean; role?: string } | null;
      admin = Boolean(p?.is_admin || p?.role === "admin");
    }
    if (!admin) {
      res.status(403).json({ error: "Not your link" });
      return;
    }
    const { error } = await sb.from("share_links").delete().eq("token", req.params.token);
    if (error) throw error;
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// ---- Client error log (Sentry backup / Sentry alternative). ----
// Public by design: crashes happen pre-auth too. Tiny payloads, global
// rate limit applies, rows capped (oldest trimmed) so it can't be used
// as free storage.
const clientErrorSchema = z.object({
  kind: z.string().max(30).default("client"),
  message: z.string().max(500).default(""),
  stack: z.string().max(4000).default(""),
  url: z.string().max(300).default(""),
  appVersion: z.string().max(20).default(""),
});

router.post("/errors", async (req: Request, res: Response) => {
  const parsed = clientErrorSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body" });
    return;
  }
  try {
    const sb = supabaseAdmin();
    let userId: string | null = null;
    try {
      const auth = req.headers.authorization || "";
      const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
      if (token) {
        const { data } = await sb.auth.getUser(token);
        userId = data.user?.id ?? null;
      }
    } catch {
      userId = null;
    }
    const { error } = await sb.from("client_errors").insert({
      user_id: userId,
      kind: parsed.data.kind,
      message: parsed.data.message,
      stack: parsed.data.stack,
      url: parsed.data.url,
      app_version: parsed.data.appVersion,
    });
    if (error) throw error;
    noteClientError(String(parsed.data.message || ""));
    // Cap: keep the latest 500, trim the rest (one cheap delete).
    await sb.from("client_errors").delete().lt(
      "created_at",
      new Date(Date.now() - 30 * 86400000).toISOString()
    );
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Public: support channel config (WhatsApp number only — token never
// leaves the server). The app shows a help button when supported.
router.get("/support", async (_req: Request, res: Response) => {
  try {
    const { whatsappPublic } = await import("../lib/whatsapp");
    res.json(whatsappPublic());
  } catch {
    res.json({ supported: false, supportNumber: "" });
  }
});

// Admin: latest client errors (newest first).
router.get("/admin/errors", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireAdminUser(req, res);
  if (!adminId) return;
  try {
    const { data, error } = await supabaseAdmin()
      .from("client_errors")
      .select("kind,message,stack,url,app_version,created_at")
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw error;
    res.json({ errors: data ?? [] });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Admin: latest client errors (newest first).
router.get("/admin/errors", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireAdminUser(req, res);
  if (!adminId) return;
  try {
    const { data, error } = await supabaseAdmin()
      .from("client_errors")
      .select("kind,message,stack,url,app_version,created_at")
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw error;
    res.json({ errors: data ?? [] });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// ---- Staff role requests: apply as lecturer/contributor, admin approves.
// Until approval the account stays a student — picking a staff role in
// onboarding never grants powers by itself. ----

// Avatar shown across the app: uploaded picture wins, otherwise Gravatar
// from the email (works for every user with zero setup).
async function avatarFor(profile: { avatar_url?: string; email?: string } | null): Promise<string> {
  const up = (profile?.avatar_url || "").trim();
  if (up) return up;
  const email = (profile?.email || "").trim().toLowerCase();
  if (!email) return "";
  try {
    const { createHash } = await import("node:crypto");
    return `https://www.gravatar.com/avatar/${createHash("md5").update(email).digest("hex")}?d=identicon&s=128`;
  } catch {
    return "";
  }
}

async function adminRecipients(): Promise<{ ids: string[]; emails: { email: string; name: string }[] }> {
  const ids: string[] = [];
  const emails: { email: string; name: string }[] = [];
  try {
    const { data } = await supabaseAdmin()
      .from("profiles")
      .select("id,first_name,email")
      .or("is_admin.eq.true,role.eq.admin")
      .limit(50);
    for (const p of ((data ?? []) as { id: string; first_name: string; email: string }[])) {
      ids.push(p.id);
      if (p.email) emails.push({ email: p.email, name: p.first_name || "Admin" });
    }
  } catch {
    // notify best-effort
  }
  return { ids, emails };
}

const roleRequestSchema = z.object({
  role: z.enum(["lecturer", "contributor"]),
  level: z.string().max(40).default(""),
  courses: z.array(z.string().min(1).max(20)).max(10).default([]),
});

// Authed: file (or re-file) a staff role request.
router.post("/role-requests", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  const parsed = roleRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  // Review 4: contributors now sign up from their own link and wait for an
  // admin's approval, like lecturers (they keep student access meanwhile).
  try {
    const sb = supabaseAdmin();
    const { data: prof } = await sb.from("profiles").select("first_name,email,role").eq("id", userId).single();
    const p = prof as { first_name?: string; email?: string; role?: string } | null;
    if (p?.role === "lecturer" || p?.role === "contributor" || p?.role === "admin") {
      res.status(400).json({ error: "You already hold a staff role." });
      return;
    }
    const courses = [...new Set(parsed.data.courses.map((c) => cleanCode(c)).filter(Boolean))];
    // One live request per user: re-filing replaces the pending one.
    await sb.from("role_requests").delete().eq("user_id", userId).eq("status", "pending");
    const { data: ins, error } = await sb
      .from("role_requests")
      .insert({ user_id: userId, role: parsed.data.role, level: parsed.data.level, courses })
      .select("id")
      .single();
    if (error) throw error;
    // Admins hear about it twice: bell notification + email.
    const label = parsed.data.role === "lecturer" ? "Lecturer" : "Contributor";
    const { ids, emails } = await adminRecipients();
    if (ids.length) {
      await sb.from("notifications").insert(
        ids.map((id) => ({
          user_id: id,
          type: "role_request",
          title: `New ${label} request: ${p?.first_name || "Unnamed"}`,
          body: `${p?.first_name || "Someone"} (${p?.email || "no email"}) wants the ${label} role${parsed.data.level ? ` · ${parsed.data.level}` : ""}${courses.length ? ` · ${courses.join(", ")}` : ""}.`,
          link: "/admin",
        }))
      );
    }
    if (emails.length) {
      const { sendSimpleEmail } = await import("../lib/email");
      const base = (process.env.CORS_ORIGIN || "").split(",")[0].trim() || "https://unifylearn.app";
      await sendSimpleEmail({
        to: emails,
        subject: `Unify Learn: new ${label} request to review`,
        html: brandEmail({
          eyebrow: "Needs review",
          title: `New ${label} request`,
          pose: "arms-crossed",
          body: `<p style="margin:0;"><strong>${escHtml(p?.first_name || "Someone")}</strong> (${escHtml(p?.email || "no email")}) asked for the <strong>${escHtml(label)}</strong> role${parsed.data.level ? ` for <strong>${escHtml(parsed.data.level)}</strong>` : ""}${courses.length ? `, teaching ${escHtml(courses.join(", "))}` : ""}.</p>`,
          cta: { url: `${base}/admin`, label: "Review it" },
          note: "You get this because you're an admin on Unify Learn.",
        }),
      }).catch(() => {});
    }
    res.json({ ok: true, id: (ins as { id: string }).id });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Authed: my pending request (onboarding shows "under review" instead of
// letting staff through).
router.get("/role-requests/mine", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  try {
    const { data, error } = await supabaseAdmin()
      .from("role_requests")
      .select("id,role,level,courses,status,created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1);
    if (error) throw error;
    res.json({ request: ((data ?? []) as unknown[])[0] || null });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Authed: cancel my pending request (the waiting room's way out —
// standing down changes nothing about student access).
router.delete("/role-requests/mine", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  try {
    const { error } = await supabaseAdmin()
      .from("role_requests")
      .delete()
      .eq("user_id", userId)
      .eq("status", "pending");
    if (error) throw error;
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Admin: staff requests — pending queue by default, recent decisions with
// ?status=all (every module keeps its history, not just its inbox).
router.get("/admin/role-requests", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireAdminUser(req, res);
  if (!adminId) return;
  const all = String(req.query.status || "") === "all";
  try {
    const sb = supabaseAdmin();
    let q = sb
      .from("role_requests")
      .select("id,user_id,role,level,courses,status,created_at,decided_at")
      .order("created_at", { ascending: !all });
    q = all ? q.neq("status", "pending").limit(20) : q.eq("status", "pending").limit(100);
    const { data, error } = await q;
    if (error) throw error;
    const rows = ((data ?? []) as { id: string; user_id: string; role: string; level: string; courses: string[]; status: string; created_at: string }[]);
    const ids = [...new Set(rows.map((r) => r.user_id))];
    let names: Record<string, { name: string; email: string }> = {};
    if (ids.length) {
      const { data: profs } = await sb.from("profiles").select("id,first_name,email").in("id", ids);
      for (const p of ((profs ?? []) as { id: string; first_name: string; email: string }[])) {
        names[p.id] = { name: p.first_name || "Unnamed", email: p.email || "" };
      }
    }
    res.json({
      requests: rows.map((r) => ({
        ...r,
        name: names[r.user_id]?.name || "Unnamed",
        email: names[r.user_id]?.email || "",
      })),
    });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Contributor cap (Contributor Studio handoff): at most 2 teaching courses per
// contributor in total, across all levels. Lecturers are exempt (they teach
// whole departments). Only an admin can go past it, and only with a written
// reason (why this person is qualified), kept on the enrollment row.
const CONTRIBUTOR_CAP = 2;
const overCapReason = z.string().trim().min(10, "Give a reason of at least 10 characters.").max(500);
async function teachingCourses(userId: string): Promise<{ course: string; reason: string | null }[]> {
  const { data, error } = await supabaseAdmin().from("enrollments").select("course,over_cap_reason").eq("user_id", userId).eq("kind", "teaching").limit(100);
  if (error) throw error;
  return ((data ?? []) as { course: string; over_cap_reason: string | null }[]).map((r) => ({ course: r.course, reason: r.over_cap_reason }));
}
// The 409 the admin screens turn into a caution dialog asking for a reason.
function overCapRefusal(res: Response, name: string, current: string[]): void {
  res.status(409).json({
    error: `${name} already has ${current.length} course${current.length === 1 ? "" : "s"} (${current.join(", ")}). Contributors normally write at most ${CONTRIBUTOR_CAP}. Give a reason to assign more.`,
    code: "over_cap",
    existing: current,
  });
}

// Applicant decision fan-out: push + email alongside the bell row the
// caller already inserted. Best-effort; the bell is the source of truth.
async function notifyApplicant(userId: string, title: string, body: string, url: string): Promise<void> {
  try {
    const { data } = await supabaseAdmin().from("profiles").select("first_name,email,email_confirmed").eq("id", userId).single();
    const u = data as { first_name?: string; email?: string; email_confirmed?: boolean } | null;
    pushToUser(userId, { title, body, url }).catch(() => {});
    if (u?.email && u.email_confirmed) {
      const { sendSimpleEmail } = await import("../lib/email");
      const base = (process.env.CORS_ORIGIN || "").split(",")[0].trim() || "https://unifylearn.app";
      await sendSimpleEmail({
        to: [{ email: u.email, name: u.first_name || "" }],
        subject: `Unify Learn: ${title}`,
        html: brandEmail({
          eyebrow: "Your request",
          title,
          pose: "thumbs-up",
          body: `<p style="margin:0 0 8px;">Hi${u.first_name ? ` ${escHtml(u.first_name)}` : ""},</p><p style="margin:0;">${textHtml(body)}</p>`,
          cta: { url: `${base}${url}`, label: "Open Unify Learn" },
          note: "You get this because you asked for a staff role on Unify Learn.",
        }),
      }).catch(() => {});
    }
  } catch {
    // bell row already inserted by the caller
  }
}

// Admin: approve (grants role + enrolls teaching courses within cap) or
// reject a staff request. The applicant is notified both ways, by bell.
router.post("/admin/role-requests/:id", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireAdminUser(req, res);
  if (!adminId) return;
  const parsed = z.object({ approve: z.boolean() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Pass { approve: true|false }." });
    return;
  }
  try {
    const sb = supabaseAdmin();
    const { data: rq } = await sb.from("role_requests").select("*").eq("id", req.params.id).single();
    const r = rq as { id: string; user_id: string; role: string; level: string; courses: string[]; status: string } | null;
    if (!r || r.status !== "pending") {
      res.status(404).json({ error: "Request not found or already decided." });
      return;
    }
    if (!parsed.data.approve) {
      await sb.from("role_requests").update({ status: "rejected", decided_at: new Date().toISOString() }).eq("id", r.id);
      await sb.from("notifications").insert({
        user_id: r.user_id,
        type: "role",
        title: "Staff request not approved",
        body: "An admin reviewed your lecturer/contributor request and declined it this time. You keep full student access.",
        link: "/home",
      });
      void notifyApplicant(r.user_id, "Staff request not approved", "An admin reviewed your lecturer/contributor request and declined it this time. You keep full student access.", "/home");
      res.json({ ok: true, approved: false });
      return;
    }
    // Approve: grant the role first (enrollments are kinded by role).
    await sb.from("profiles").update({ role: r.role, level: r.level || undefined, updated_at: new Date().toISOString() }).eq("id", r.user_id);
    // Enroll requested teaching courses, honoring the contributor cap.
    const { data: prof } = await sb.from("profiles").select("role").eq("id", r.user_id).single();
    const isContributor = (prof as { role?: string } | null)?.role === "contributor";
    const held = new Set(isContributor ? (await teachingCourses(r.user_id)).map((t) => t.course) : []);
    const granted: string[] = [];
    const capped: string[] = [];
    for (const c of r.courses) {
      if (held.has(c)) continue;
      if (isContributor && held.size >= CONTRIBUTOR_CAP) {
        capped.push(c);
        continue;
      }
      granted.push(c);
      held.add(c);
    }
    if (granted.length) {
      await sb.from("enrollments").upsert(
        granted.map((course) => ({ user_id: r.user_id, course, kind: "teaching" })),
        { onConflict: "user_id,course" }
      );
    }
    await sb.from("role_requests").update({ status: "approved", decided_at: new Date().toISOString() }).eq("id", r.id);
    const label = r.role === "lecturer" ? "Lecturer" : "Contributor";
    const approveBody = granted.length
      ? `Approved! You teach ${granted.join(", ")}.${capped.length ? ` Contributors start with at most ${CONTRIBUTOR_CAP} courses, so ${capped.join(", ")} ${capped.length === 1 ? "is" : "are"} on hold; an admin can add more.` : ""} Open the Studio to begin.`
      : "Approved! Open the Studio to begin.";
    await sb.from("notifications").insert({
      user_id: r.user_id,
      type: "role",
      title: `You're now a ${label}`,
      body: approveBody,
      link: r.role === "lecturer" ? "/classes" : "/studio",
    });
    void notifyApplicant(r.user_id, `You're now a ${label}`, approveBody, r.role === "lecturer" ? "/classes" : "/studio");
    res.json({ ok: true, approved: true, granted, capped });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Authed author: my contributions grouped by course (topics + versions),
// with level/semester context for the contributor dashboard.
router.get("/contributions", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  try {
    const sb = supabaseAdmin();
    const { data: prof } = await sb.from("profiles").select("role").eq("id", userId).single();
    const role = (prof as { role?: string } | null)?.role || "";
    if (!["lecturer", "contributor", "admin"].includes(role)) {
      const { data: isAdm } = await sb.from("profiles").select("is_admin").eq("id", userId).single();
      if (!(isAdm as { is_admin?: boolean } | null)?.is_admin) {
        res.status(403).json({ error: "Authors only." });
        return;
      }
    }
    const [mine, teaching, links] = await Promise.all([
      sb.from("topic_notes").select("course,week,topic,lecture_no,version").eq("author_id", userId).limit(5000),
      sb.from("enrollments").select("course").eq("user_id", userId).eq("kind", "teaching").limit(100),
      catalogLevels(),
    ]);
    if (mine.error) throw mine.error;
    // Course totals across ALL authors: shared courses show the whole
    // library next to the contributor's own count.
    const { data: allNotes } = await catalogNotes();
    const totalByCourse: Record<string, Set<string>> = {};
    for (const n of (((allNotes ?? []) as unknown[]) as { course: string; week: number; topic: number; lecture_no?: number }[])) {
      const e = (totalByCourse[n.course] = totalByCourse[n.course] || new Set());
      e.add(`${n.week}::${n.lecture_no || 1}::${n.topic}`);
    }
    const lvl: Record<string, { level: string; semester: string }> = {};
    for (const l of ((links.data ?? []) as { course: string; level: string; semester: string }[])) {
      if (!lvl[l.course]) lvl[l.course] = { level: l.level, semester: l.semester };
    }
    const byCourse: Record<string, { topics: Set<string>; versions: number }> = {};
    for (const n of ((mine.data ?? []) as { course: string; week: number; topic: number; lecture_no?: number; version: number }[])) {
      const e = (byCourse[n.course] = byCourse[n.course] || { topics: new Set(), versions: 0 });
      e.topics.add(`${n.week}::${n.lecture_no || 1}::${n.topic}`);
      e.versions += 1;
    }
    const assigned = new Set(((teaching.data ?? []) as { course: string }[]).map((r) => r.course));
    const courses = [...new Set([...Object.keys(byCourse), ...assigned])].sort().map((course) => ({
      course,
      level: lvl[course]?.level || "",
      semester: lvl[course]?.semester || "",
      assigned: assigned.has(course),
      topics: byCourse[course]?.topics.size || 0,
      versions: byCourse[course]?.versions || 0,
      totalTopics: totalByCourse[course]?.size || 0,
    }));
    // Contributor dashboard (C01): weeks live and how many a lecturer has
    // checked since their newest version, per course ("3 live · 2 checked").
    const counts = await Promise.all(courses.map((c) => weekCheckCounts(c.course)));
    res.json({ courses: courses.map((c, i) => ({ ...c, ...counts[i] })) });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Authed: upload a profile picture (staff and students alike). ≤2MB image
// into the avatars bucket; the public URL lands on the profile.
router.post("/avatar", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  // Review 4: the app now uploads straight to Storage, the same way Studio
  // uploads diagrams, and only sends the URL here. Accept it only when it
  // points into this user's own folder of the avatars bucket.
  const byUrl = z.object({ url: z.string().url().max(600) }).safeParse(req.body);
  if (byUrl.success) {
    try {
      const own = supabaseAdmin().storage.from("avatars").getPublicUrl(`${userId}/`).data.publicUrl;
      const clean = byUrl.data.url.split("?")[0];
      if (!clean.startsWith(own) || clean.length <= own.length || clean.slice(own.length).includes("/")) {
        res.status(400).json({ error: "That picture isn't in your own folder." });
        return;
      }
      const avatarUrl = `${clean}?v=${Date.now()}`;
      const { error: profErr } = await supabaseAdmin().from("profiles").update({ avatar_url: avatarUrl, updated_at: new Date().toISOString() }).eq("id", userId);
      if (profErr) throw profErr;
      res.json({ ok: true, avatarUrl });
    } catch (e) {
      res.status(500).json(dbError(e));
    }
    return;
  }
  const parsed = z.object({ image: z.string().min(100).max(3000000) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Pass { image: dataURL } (≤2MB)." });
    return;
  }
  // Any data URL is fine: "data:<whatever>;base64,<bytes>". The bytes decide
  // what the picture is, never the label. (This used to demand
  // "data:image/jpeg:base64," with a colon, which no real picture has, so every
  // photo sent this way was refused with "Image must be a PNG/JPEG/WEBP".)
  const m = parsed.data.image.match(/^data:([^;,]*)(?:;[^,]*)?;base64,([\s\S]+)$/i);
  if (!m) {
    res.status(400).json({ error: "That picture couldn't be read. Try another photo." });
    return;
  }
  try {
    const buf = Buffer.from(m[2].replace(/\s+/g, ""), "base64");
    if (buf.length > 2 * 1024 * 1024) {
      res.status(400).json({ error: "That picture is too big. Try a smaller one." });
      return;
    }
    const sniff =
      buf.length > 12 && buf[0] === 0x89 && buf[1] === 0x50 ? "png" :
      buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff ? "jpg" :
      buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP" ? "webp" :
      buf.length > 4 && buf.toString("ascii", 0, 4) === "GIF8" ? "gif" :
      buf.length > 12 && buf.toString("ascii", 4, 8) === "ftyp" ? "avif" :
      buf.length > 2 && buf[0] === 0x42 && buf[1] === 0x4d ? "bmp" :
      "";
    if (!sniff) {
      res.status(400).json({ error: "That file isn't a picture. Pick a photo." });
      return;
    }
    const ext = sniff;
    const contentType = sniff === "jpg" ? "image/jpeg" : `image/${sniff}`;
    const path = `${userId}.${ext}`;
    const { error: upErr } = await supabaseAdmin().storage.from("avatars").upload(path, buf, {
      contentType,
      upsert: true,
      // The URL carries ?v=<time>, so a long cache is safe and makes pictures instant on repeat views.
      cacheControl: "31536000",
    });
    if (upErr) throw upErr;
    const { data } = supabaseAdmin().storage.from("avatars").getPublicUrl(path);
    // The storage path per user never changes — ?v= busts every browser/SW
    // cache the moment a new picture lands, so header, profile and cards
    // all pick up the update instead of the old cached image.
    const avatarUrl = `${data.publicUrl}?v=${Date.now()}`;
    // Review 4: a failed profile write used to be ignored, so the picture
    // "uploaded" but never showed. Report it instead.
    const { error: profErr } = await supabaseAdmin().from("profiles").update({ avatar_url: avatarUrl, updated_at: new Date().toISOString() }).eq("id", userId);
    if (profErr) throw profErr;
    res.json({ ok: true, avatarUrl });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Public: per-topic version lists for a week (reader badges + author tools).
router.get("/courses/:code/weeks/:week/topics", requireAuth, requireCourseAccess, async (req: Request, res: Response) => {
  const code = cleanCode(decodeURIComponent(req.params.code));
  const week = Number(req.params.week);
  if (!code) {
    res.status(400).json({ error: "Invalid course" });
    return;
  }
  if (!Number.isInteger(week) || week < 1) {
    res.status(400).json({ error: "Invalid week" });
    return;
  }
  try {
    const { meta } = groupTopics(await topicRowsFor(code, week));
    res.json({ topics: meta });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Public: one published topic version (for viewing older v1, v2...).
router.get("/notes/:id", requireAuth, requireCourseAccess, async (req: Request, res: Response) => {
  try {
    const { data, error } = await supabaseAdmin()
      .from("topic_notes")
      .select("id,course,week,topic,version,title,note_json,author_id,created_at")
      .eq("id", req.params.id)
      .single();
    if (error || !data) {
      res.status(404).json({ error: "Note not found" });
      return;
    }
    const r = data as TopicNoteRow;
    res.json({
      id: r.id,
      course: r.course,
      week: r.week,
      topic: r.topic,
      version: r.version,
      title: r.title,
      noteJson: r.note_json,
      authorId: r.author_id,
      createdAt: r.created_at,
    });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Authed: delete one topic version. Authors delete their own; admins any.
// Older versions automatically become current again.
router.delete("/notes/:id", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  try {
    const sb = supabaseAdmin();
    const { data: found, error: findErr } = await sb
      .from("topic_notes")
      .select("id,course,week,topic,author_id")
      .eq("id", req.params.id)
      .single();
    if (findErr || !found) {
      res.status(404).json({ error: "Note not found" });
      return;
    }
    const row = found as { id: string; course: string; week: number; topic: number; author_id: string | null };
    const owner = row.author_id === userId;
    let admin = false;
    if (!owner) {
      const { data: prof } = await sb.from("profiles").select("is_admin").eq("id", userId).single();
      admin = Boolean((prof as { is_admin?: boolean } | null)?.is_admin);
    }
    if (!owner && !admin) {
      res.status(403).json({ error: "You can only delete your own notes" });
      return;
    }
    const { error: delErr } = await sb.from("topic_notes").delete().eq("id", req.params.id);
    if (delErr) throw delErr;
    const { count } = await sb
      .from("topic_notes")
      .select("id", { count: "exact", head: true })
      .eq("course", row.course)
      .eq("week", row.week)
      .eq("topic", row.topic);
    res.json({ ok: true, remaining: count ?? 0 });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Authed: mark topic complete -> +XP, returns total xp + streak.
router.post("/progress", requireAuth, async (req: Request, res: Response) => {
  const parsed = progressSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  const userId = (req as AuthedRequest).userId as string;
  const { week, topic } = parsed.data;
  const course = cleanCode(parsed.data.course);
  if (!course) {
    res.status(400).json({ error: "Invalid course" });
    return;
  }
  try {
    const sb = supabaseAdmin();
    // XP + progress + streaks are students-only. Authors/admins reading
    // outside preview record nothing (their taps must never mint XP or
    // pollute student stats).
    const { data: prof } = await sb.from("profiles").select("role").eq("id", userId).single();
    if ((prof as { role?: string } | null)?.role && (prof as { role?: string }).role !== "student") {
      res.json({ ok: true, xp: 0, streak: 0, awarded: 0 });
      return;
    }
    // Progress, resume position and XP are independent writes: one round trip.
    const [{ error: upErr }] = await Promise.all([
      sb.from("topic_progress").upsert(
        { user_id: userId, course, week, topic, lecture_no: parsed.data.lectureNo, done: true, completed_at: new Date().toISOString() },
        { onConflict: "user_id,course,week,topic,lecture_no" }
      ),
      // Keep the Resume card on the just-completed position.
      sb.from("resume_state").upsert(
        { user_id: userId, course, week, topic, lecture_no: parsed.data.lectureNo, updated_at: new Date().toISOString() },
        { onConflict: "user_id" }
      ),
      sb.from("xp_events").insert({
        user_id: userId,
        amount: TOPIC_XP,
        reason: `topic_complete:${course}:w${week}:l${parsed.data.lectureNo}:t${topic}`,
      }),
    ]);
    if (upErr) throw upErr;
    const { data: xpRows } = await sb
      .from("xp_events")
      .select("amount,created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(120);
    const rows = (xpRows ?? []) as { amount: number; created_at: string }[];
    const xp = rows.reduce((s, r) => s + (r.amount || 0), 0);
    res.json({ ok: true, xp, streak: calcStreak(rows.map((r) => r.created_at)) });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Authed author: publish a week of notes. Occupied weeks NEVER stack
// silently (BUG-007): without an explicit mode the API answers 409 and the
// Studio asks Replace / Add as new version / Cancel.
const publishSchema = z.object({
  course: z.string().min(1).max(20),
  week: z.number().int().min(1).max(52),
  title: z.string().max(200).optional(),
  subtitle: z.string().max(300).optional(),
  noteJson: z.object({}).passthrough(),
  mode: z.enum(["add", "replace"]).optional(),
});

async function nextTopicVersion(course: string, week: number, topic: number, lectureNo = 1): Promise<number> {
  const { data } = await supabaseAdmin()
    .from("topic_notes")
    .select("version")
    .eq("course", course)
    .eq("week", week)
    .eq("topic", topic)
    .eq("lecture_no", lectureNo)
    .order("version", { ascending: false })
    .limit(1);
  const rows = (data ?? []) as { version: number }[];
  return (rows[0]?.version || 0) + 1;
}

// After a publish: an unpublished week is live again (Studio S-L2), and the
// author's server draft for that week is done with (Studio S-R). Neither may
// fail the publish itself.
async function afterPublish(userId: string, code: string, week: number): Promise<void> {
  await showWeek(code, week).catch(() => {});
  try {
    await supabaseAdmin().from("studio_drafts").delete().eq("author_id", userId).in("course", courseVariants(code)).eq("week", week);
  } catch {
    // the draft stays; the contributor can discard it from Review
  }
}

router.post("/publish", requireAuth, requireAuthor, requireCourseAccess, async (req: Request, res: Response) => {
  const parsed = publishSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  const { course, week, noteJson } = parsed.data;
  const userId = (req as AuthedRequest).userId as string;
  const code = cleanCode(course);
  if (!code) {
    res.status(400).json({ error: "Invalid course" });
    return;
  }
  const note = noteJson as { title?: unknown; subtitle?: unknown; topics?: unknown };
  const topics = Array.isArray(note.topics) ? (note.topics as Record<string, unknown>[]) : [];
  try {
    const sb = supabaseAdmin();
    // Occupied-week guard: stack only on explicit "add", wipe on "replace".
    const { data: existing } = await sb
      .from("topic_notes")
      .select("topic,version,title")
      .eq("course", code)
      .eq("week", week)
      .limit(100);
    const occupied = ((existing ?? []) as { topic: number; version: number; title: string }[]);
    if (occupied.length && parsed.data.mode !== "add" && parsed.data.mode !== "replace") {
      res.status(409).json({
        error: `Week ${week} already has ${occupied.length} published topic version(s).`,
        code: "WEEK_OCCUPIED",
        existing: {
          topics: [...new Set(occupied.map((r) => r.topic))].sort((a, b) => a - b),
          versions: occupied.length,
          titles: [...new Set(occupied.map((r) => r.title).filter(Boolean))].slice(0, 5),
        },
      });
      return;
    }
    const versions: { topic: number; lecture: number; version: number; id: string }[] = [];
    const cleanTopics = topics.flatMap((t) => {
      const num = Number((t as { number?: unknown }).number);
      if (!Number.isInteger(num) || num < 1 || num > 100) return [];
      const clsRaw = Number((t as { lecture?: unknown }).lecture);
      const cls = clsRaw === 2 || clsRaw === 3 ? clsRaw : 1;
      return [{ num, cls, title: typeof t.title === "string" ? t.title : "", noteJson: t }];
    });
    // Safety: a course deleted mid-authoring must not FK-fail the publish.
    // Insert-only so admin-customized titles are never overwritten.
    const { data: courseRow } = await sb.from("courses").select("code").eq("code", code).single();
    if (!courseRow) {
      const { error: cErr } = await sb.from("courses").insert({ code, title: code });
      if (cErr) throw cErr;
    }
    // Week shell keeps title/subtitle/eoq only; topics live in topic_notes.
    const { error: shellErr } = await sb.from("weeks").upsert(
      {
        course: code,
        week,
        author_id: userId,
        title:
          parsed.data.title ??
          (typeof note.title === "string" ? note.title : `Week ${week}`),
        subtitle:
          parsed.data.subtitle ?? (typeof note.subtitle === "string" ? note.subtitle : ""),
        note_json: { ...(noteJson as Record<string, unknown>), topics: [] },
      },
      { onConflict: "course,week" }
    );
    if (shellErr) throw shellErr;
    if (parsed.data.mode === "replace" && occupied.length) {
      // Replace runs as ONE database transaction (delete old rows +
      // progress, insert fresh v1s): concurrent publishers can never leave
      // a half-deleted week. Last writer still wins — but wins whole.
      const { data: rpcData, error: rpcErr } = await sb.rpc("replace_week_topics", {
        p_course: code,
        p_week: week,
        p_author: userId,
        p_rows: cleanTopics.map((t) => ({ topic: t.num, lecture: t.cls, version: 1, title: t.title, noteJson: t.noteJson })),
      });
      if (rpcErr) throw rpcErr;
      for (const v of ((rpcData ?? []) as { topic: number; lecture: number; version: number; id: string }[])) {
        versions.push(v);
      }
      await afterPublish(userId, code, week);
      res.json({ ok: true, course: code, week, versions });
      if (versions.length) {
        void notifyCoursePublished(code, week, versions).catch(() => {});
        void notifyInAppNewNote(code, week, versions).catch(() => {});
        void pushNewNote(code, week, versions).catch(() => {});
      }
      return;
    }
    for (const t of cleanTopics) {
      const version = await nextTopicVersion(code, week, t.num, t.cls);
      const { data: ins, error: insErr } = await sb
        .from("topic_notes")
        .insert({
          course: code,
          week,
          topic: t.num,
          lecture_no: t.cls,
          version,
          title: t.title,
          note_json: t.noteJson,
          author_id: userId,
        })
        .select("id")
        .single();
      if (insErr) throw insErr;
      versions.push({ topic: t.num, lecture: t.cls, version, id: (ins as { id: string }).id });
    }
    await afterPublish(userId, code, week);
    res.json({ ok: true, course: code, week, versions });
    // Notify enrolled students (fire-and-forget; never blocks publish).
    if (versions.length) {
      void notifyCoursePublished(code, week, versions).catch(() => {});
      void notifyInAppNewNote(code, week, versions).catch(() => {});
      void pushNewNote(code, week, versions).catch(() => {});
    }
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Authed author: publish ONE topic. Occupied topics NEVER stack silently
// (BUG-007): without an explicit mode the API answers 409.
const topicPublishSchema = z.object({
  course: z.string().min(1).max(20),
  week: z.number().int().min(1).max(52),
  topic: z.number().int().min(1).max(100),
  title: z.string().max(200).optional(),
  noteJson: z.object({}).passthrough(),
  mode: z.enum(["add", "replace"]).optional(),
  lectureNo: z.number().int().min(1).max(3).default(1),
});

router.post("/topics/publish", requireAuth, requireAuthor, requireCourseAccess, async (req: Request, res: Response) => {
  const parsed = topicPublishSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  const { course, week, topic, noteJson } = parsed.data;
  const userId = (req as AuthedRequest).userId as string;
  const code = cleanCode(course);
  if (!code) {
    res.status(400).json({ error: "Invalid course" });
    return;
  }
  const single = noteJson as { title?: unknown };
  try {
    const sb = supabaseAdmin();
    const lecture = parsed.data.lectureNo;
    const { data: existing } = await sb
      .from("topic_notes")
      .select("version,title")
      .eq("course", code)
      .eq("week", week)
      .eq("topic", topic)
      .eq("lecture_no", lecture)
      .order("version", { ascending: false })
      .limit(10);
    const occupied = ((existing ?? []) as { version: number; title: string }[]);
    if (occupied.length && parsed.data.mode !== "add" && parsed.data.mode !== "replace") {
      res.status(409).json({
        error: `Topic ${topic} already has v${occupied[0].version} published.`,
        code: "TOPIC_OCCUPIED",
        existing: { versions: occupied.map((r) => r.version), title: occupied[0].title || "" },
      });
      return;
    }
    if (parsed.data.mode === "replace" && occupied.length) {
      const { error: delErr } = await sb
        .from("topic_notes")
        .delete()
        .eq("course", code)
        .eq("week", week)
        .eq("topic", topic)
        .eq("lecture_no", lecture);
      if (delErr) throw delErr;
      await sb.from("topic_progress").delete().eq("course", code).eq("week", week).eq("topic", topic);
    }
    const { data: courseRow } = await sb.from("courses").select("code").eq("code", code).single();
    if (!courseRow) {
      const { error: cErr } = await sb.from("courses").insert({ code, title: code });
      if (cErr) throw cErr;
    }
    const { data: shell } = await sb
      .from("weeks")
      .select("course")
      .eq("course", code)
      .eq("week", week)
      .single();
    if (!shell) {
      const { error: shellErr } = await sb.from("weeks").insert({
        course: code,
        week,
        author_id: userId,
        title: `Week ${week}`,
        subtitle: "",
        note_json: { course: code, week, topics: [], eoq: { questions: [] } },
      });
      if (shellErr) throw shellErr;
    }
    const version = await nextTopicVersion(code, week, topic, lecture);
    const { data: ins, error: insErr } = await sb
      .from("topic_notes")
      .insert({
        course: code,
        week,
        topic,
        lecture_no: lecture,
        version,
        title:
          parsed.data.title ?? (typeof single.title === "string" ? single.title : `Topic ${topic}`),
        note_json: noteJson,
        author_id: userId,
      })
      .select("id")
      .single();
    if (insErr) throw insErr;
    await afterPublish(userId, code, week);
    res.json({ ok: true, id: (ins as { id: string }).id, version });
    // Notify enrolled students (fire-and-forget; never blocks publish).
    void notifyCoursePublished(code, week, [{ topic, version }]).catch(() => {});
    void notifyInAppNewNote(code, week, [{ topic, version }]).catch(() => {});
    void pushNewNote(code, week, [{ topic, version }]).catch(() => {});
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Authed: xp total + streak + per-course topic counts for the dashboard.
router.get("/stats", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  try {
    const sb = supabaseAdmin();
    // Three independent reads: run together.
    const [{ data: xpRows }, { data: progRows }, { data: quizRows }] = await Promise.all([
      sb.from("xp_events").select("amount,created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(200),
      sb.from("topic_progress").select("course").eq("user_id", userId),
      sb.from("quiz_attempts").select("score,total").eq("user_id", userId).limit(200),
    ]);
    const rows = (xpRows ?? []) as { amount: number; created_at: string }[];
    const counts: Record<string, number> = {};
    for (const r of ((progRows ?? []) as { course: string }[])) {
      counts[r.course] = (counts[r.course] || 0) + 1;
    }
    const qa = ((quizRows ?? []) as { score: number; total: number }[]).filter((r) => r.total > 0);
    res.json({
      xp: rows.reduce((s, r) => s + (r.amount || 0), 0),
      streak: calcStreak(rows.map((r) => r.created_at)),
      courses: Object.entries(counts).map(([course, topics]) => ({ course, topics })),
      quizzesTaken: qa.length,
      quizAvg: qa.length ? Math.round((qa.reduce((s, r) => s + r.score / r.total, 0) / qa.length) * 100) : 0,
    });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Authed: completed topic indices for one week (client holds nothing locally).
router.get("/progress", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  const course = String(req.query.course || "").trim().toUpperCase();
  const week = Number(req.query.week);
  if (!course || !Number.isInteger(week) || week < 1) {
    res.status(400).json({ error: "Invalid course/week" });
    return;
  }
  try {
    const { data, error } = await supabaseAdmin()
      .from("topic_progress")
      .select("topic,lecture_no")
      .eq("user_id", userId)
      .eq("course", course)
      .eq("week", week);
    if (error) throw error;
    res.json({ done: ((data ?? []) as { topic: number; lecture_no?: number }[]).map((r) => ({ topic: r.topic, lecture: r.lecture_no || 1 })) });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// ---- Learning: course progress, activity/streak, revision (S23–S25, S34–S36) ----

type AssembledTopic = { number?: number; lecture?: number; title?: string; activeRecall?: { question?: string; answer?: string; badge?: string }[] };
// Recall cards from a topic's check questions: reveal Qs as they are, fill-in-
// the-blank with the accepted answer, multiple choice with the right option.
type CheckQ = { type?: string; question?: string; answer?: string; acceptedAnswers?: string[]; options?: string[]; correctIndex?: number };
function recallFromChecks(t: AssembledTopic): { question: string; answer: string; badge: string }[] {
  const raw = t as unknown as { subtopics?: { miniCheck?: { questions?: CheckQ[] } }[]; pulseCheck?: { questions?: CheckQ[] } };
  const qs: CheckQ[] = [...(raw.subtopics || []).flatMap((s) => s.miniCheck?.questions || []), ...(raw.pulseCheck?.questions || [])];
  const out: { question: string; answer: string; badge: string }[] = [];
  for (const q of qs) {
    if (!q.question) continue;
    const answer = q.type === "reveal" ? q.answer : q.type === "fitb" ? q.acceptedAnswers?.[0] : q.type === "mcq" ? q.options?.[q.correctIndex ?? -1] : undefined;
    if (answer) out.push({ question: q.question, answer, badge: "Check" });
    if (out.length >= 6) break;
  }
  return out;
}
const topicsOf = (noteJson: unknown): AssembledTopic[] => {
  const t = (noteJson as { topics?: unknown } | null)?.topics;
  return Array.isArray(t) ? (t as AssembledTopic[]) : [];
};

// My progress through one course, week by week: topics done of total and best quiz.
router.get("/courses/:code/my-progress", requireAuth, requireCourseAccess, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  const code = cleanCode(decodeURIComponent(req.params.code));
  if (!code) {
    res.status(400).json({ error: "Invalid course" });
    return;
  }
  try {
    const sb = supabaseAdmin();
    const variants = courseVariants(code);
    const { data: weekRows } = await sb.from("weeks").select("week").in("course", variants).order("week");
    const hiddenW = await hiddenSet();
    const weeks = [...new Set(((weekRows ?? []) as { week: number }[]).map((w) => w.week))]
      .filter((w) => !hiddenW.has(weekKey(code, w))) // unpublished weeks are not live
      .sort((a, b) => a - b);
    const [assembled, { data: prog }, { data: quiz }, { data: teach }] = await Promise.all([
      Promise.all(weeks.map((w) => assembleWeek(code, w).catch(() => null))),
      sb.from("topic_progress").select("week,topic,lecture_no").eq("user_id", userId).in("course", variants),
      sb.from("quiz_attempts").select("week,score,total").eq("user_id", userId).in("course", variants).limit(500),
      sb.from("enrollments").select("user_id").eq("kind", "teaching").in("course", variants).limit(20),
    ]);
    // Names from the faculty's course list (migration 0051), shown until a
    // lecturer on Unify Learn teaches the course.
    const { data: named } = await sb.from("courses").select("lecturer_names").in("code", variants).not("lecturer_names", "is", null).limit(1);
    const namedLecturers = (((named ?? [])[0] as { lecturer_names?: string } | undefined)?.lecturer_names || "")
      .split("/").map((n) => n.trim()).filter(Boolean).slice(0, 4);
    // The course's lecturers (S53: tap through to their profile).
    const teachIds = [...new Set(((teach ?? []) as { user_id: string }[]).map((t) => t.user_id))];
    const lecturers: { id: string; name: string }[] = [];
    if (teachIds.length) {
      const { data: ps } = await sb.from("profiles").select("id,first_name,role").in("id", teachIds).eq("role", "lecturer");
      const tc = (s: string) => s.trim().toLowerCase().replace(/(^|[\s'’\-.])([a-z])/g, (_, a, b) => a + b.toUpperCase());
      for (const p of (ps ?? []) as { id: string; first_name: string | null }[]) if (p.first_name) lecturers.push({ id: p.id, name: tc(p.first_name) });
    }
    const done = new Map<number, Set<string>>();
    for (const p of (prog ?? []) as { week: number; topic: number; lecture_no: number | null }[]) {
      const s = done.get(p.week) || new Set<string>();
      s.add(`${p.lecture_no || 1}:${p.topic}`);
      done.set(p.week, s);
    }
    const best = new Map<number, { score: number; total: number; attempts: number }>();
    for (const q of (quiz ?? []) as { week: number; score: number; total: number }[]) {
      const b = best.get(q.week);
      const better = !b || q.score / (q.total || 1) > b.score / (b.total || 1);
      best.set(q.week, { score: better ? q.score : b!.score, total: better ? q.total : b!.total, attempts: (b?.attempts || 0) + 1 });
    }
    res.json({
      course: code,
      lecturers,
      namedLecturers: lecturers.length ? [] : namedLecturers,
      weeks: weeks.map((w, i) => {
        const a = assembled[i];
        const topics = a ? topicsOf(a.note_json) : [];
        const q = best.get(w);
        return {
          week: w,
          title: a?.title || "",
          topics: topics.length,
          topicTitles: topics.map((t) => t.title || "").filter(Boolean).slice(0, 12),
          done: Math.min(done.get(w)?.size || 0, topics.length || Infinity),
          quiz: q ? { best: q.score, total: q.total, attempts: q.attempts } : null,
          hasQuiz: !!(a?.note_json as { eoq?: { questions?: unknown[] } } | null)?.eoq?.questions?.length,
        };
      }),
    });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Home's course groups (Figma S14): compulsory, electives and how many
// electives the student's class can pick from. Anything else they take
// (carryovers, other levels) is in neither list.
router.get("/my-courses/kinds", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  try {
    res.json(await courseKinds(userId));
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Home's course cards: topics done out of topics published, for several
// courses in one request (was one my-progress request per card). Uses the
// cached week list and cached weeks, plus one progress read for all courses.
router.get("/my-progress/summary", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  const codes = [...new Set(String(req.query.courses || "").split(",").map((c) => cleanCode(c)).filter((c): c is string => !!c))].slice(0, 30);
  if (!codes.length) {
    res.json({ courses: {} });
    return;
  }
  try {
    const sb = supabaseAdmin();
    const variantsOf = new Map(codes.map((c) => [c, courseVariants(c)]));
    const allVariants = [...new Set([...variantsOf.values()].flat())];
    // Figma S14 card extras: notes published this past week ("New notes") and
    // a class on today's timetable ("Class today", unless cancelled for today).
    const lagos = new Date(new Date().toLocaleString("en-US", { timeZone: "Africa/Lagos" }));
    const todayDow = lagos.getDay();
    const todayDate = `${lagos.getFullYear()}-${String(lagos.getMonth() + 1).padStart(2, "0")}-${String(lagos.getDate()).padStart(2, "0")}`;
    const since = new Date(Date.now() - 7 * 86400000).toISOString();
    const [{ data: weekRows }, { data: prog }, { data: fresh }, { data: slots }] = await Promise.all([
      catalogWeeks(),
      sb.from("topic_progress").select("course,week,topic,lecture_no").eq("user_id", userId).in("course", allVariants).limit(5000),
      sb.from("topic_notes").select("course,week,created_at").in("course", allVariants).gt("created_at", since).order("created_at", { ascending: false }).limit(1000),
      sb.from("class_slots").select("id,course").in("course", allVariants).eq("day", todayDow).limit(1000),
    ]);
    const todaySlots = (slots ?? []) as { id: string; course: string }[];
    const cancelled = new Set<string>();
    if (todaySlots.length) {
      const { data: ch } = await sb.from("slot_changes").select("slot_id,status").in("slot_id", todaySlots.map((t) => t.id)).eq("class_date", todayDate);
      for (const c of (ch ?? []) as { slot_id: string; status: string }[]) if (c.status === "cancelled") cancelled.add(c.slot_id);
    }
    const out: Record<string, { done: number; topics: number; readTo: number; newAt: string | null; classToday: boolean }> = {};
    await Promise.all(codes.map(async (code) => {
      const vs = new Set(variantsOf.get(code));
      const weeks = [...new Set((weekRows ?? []).filter((w) => vs.has(w.course)).map((w) => w.week))];
      const assembled = await Promise.all(weeks.map((w) => assembleWeek(code, w).catch(() => null)));
      const doneBy = new Map<number, Set<string>>();
      for (const p of (prog ?? []) as { course: string; week: number; topic: number; lecture_no: number | null }[]) {
        if (!vs.has(p.course)) continue;
        const s = doneBy.get(p.week) || new Set<string>();
        s.add(`${p.lecture_no || 1}:${p.topic}`);
        doneBy.set(p.week, s);
      }
      let done = 0;
      let topics = 0;
      // readTo: the furthest week the student has finished a topic in.
      let readTo = 0;
      weeks.forEach((w, i) => {
        const n = assembled[i] ? topicsOf(assembled[i]!.note_json).length : 0;
        topics += n;
        const d = Math.min(doneBy.get(w)?.size || 0, n || Infinity);
        done += d;
        if (d > 0 && w > readTo) readTo = w;
      });
      const live = new Set(weeks);
      const newest = ((fresh ?? []) as { course: string; week: number; created_at: string }[]).find((f) => vs.has(f.course) && live.has(f.week));
      const classToday = todaySlots.some((t) => vs.has(t.course) && !cancelled.has(t.id));
      out[code] = { done, topics, readTo, newAt: newest ? newest.created_at : null, classToday };
    }));
    res.json({ courses: out });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Days I studied (any XP) over the last N days, for the streak screen.
router.get("/learn/activity", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  const days = Math.min(Math.max(Number(req.query.days) || 35, 7), 120);
  try {
    const since = new Date(Date.now() - days * 86400000).toISOString();
    const { data } = await supabaseAdmin().from("xp_events").select("amount,created_at").eq("user_id", userId).gt("created_at", since).limit(2000);
    const rows = (data ?? []) as { amount: number; created_at: string }[];
    const byDay: Record<string, number> = {};
    for (const r of rows) byDay[r.created_at.slice(0, 10)] = (byDay[r.created_at.slice(0, 10)] || 0) + (r.amount || 0);
    // Longest run (same rules as the streak). Any activity counts, including
    // the daily check-in (amount 0), so `active` lists those days. `frozen`:
    // the weekdays a streak freeze covered, for the streak screen.
    const active = new Set(rows.map((r) => r.created_at.slice(0, 10)));
    const { streak, frozen } = streakDetail(rows.map((r) => r.created_at));
    res.json({ days: Object.entries(byDay).map(([date, xp]) => ({ date, xp })), active: [...active].sort(), streak, frozen, longest: Math.max(longestRun(active, days), streak) });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Revision: recall cards from topics I've finished, shuffled (S35).
router.get("/learn/revision", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  const limit = Math.min(Math.max(Number(req.query.limit) || 10, 3), 30);
  const onlyCourse = cleanCode(String(req.query.course || ""));
  try {
    const sb = supabaseAdmin();
    let q = sb.from("topic_progress").select("course,week,topic,lecture_no").eq("user_id", userId).limit(2000);
    if (onlyCourse) q = q.in("course", courseVariants(onlyCourse));
    const { data } = await q;
    const done = (data ?? []) as { course: string; week: number; topic: number; lecture_no: number | null }[];
    const hiddenR = await hiddenSet();
    const weeks = [...new Set(done.filter((d) => !hiddenR.has(weekKey(d.course, d.week))).map((d) => `${d.course}\u0000${d.week}`))].slice(0, 20);
    const cards: { course: string; week: number; topic: string; question: string; answer: string; badge: string }[] = [];
    const assembled = await Promise.all(weeks.map((k) => { const [c, w] = k.split("\u0000"); return assembleWeek(c, Number(w)).catch(() => null); }));
    weeks.forEach((k, i) => {
      const [c, w] = k.split("\u0000");
      const a = assembled[i];
      if (!a) return;
      const mine = new Set(done.filter((d) => d.course === c && d.week === Number(w)).map((d) => `${d.lecture_no || 1}:${d.topic}`));
      const topics = topicsOf(a.note_json);
      // A topic counts as finished on its exact lecture, or on lecture 1 when the
      // week shows every lecture's topics together (the reader records lecture 1).
      const lectureOf = new Map<number, number>();
      for (const t of topics) if (typeof t.number === "number") lectureOf.set(t.number, (lectureOf.get(t.number) || 0) + 1);
      for (const t of topics) {
        const exact = mine.has(`${t.lecture || 1}:${t.number}`);
        const loose = (lectureOf.get(t.number as number) || 0) === 1 && mine.has(`1:${t.number}`);
        if (!exact && !loose) continue;
        const before = cards.length;
        for (const r of t.activeRecall || []) {
          if (r.question && r.answer) cards.push({ course: c, week: Number(w), topic: t.title || "", question: r.question, answer: r.answer, badge: r.badge || "" });
        }
        // No Active Recall written for this topic: use its other questions
        // (mini checks and the pulse check), so finishing it still gives cards.
        if (cards.length === before) {
          for (const q of recallFromChecks(t)) cards.push({ course: c, week: Number(w), topic: t.title || "", ...q });
        }
      }
    });
    for (let i = cards.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
    res.json({ cards: cards.slice(0, limit), available: cards.length });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Authed author: impact stats for the author dashboard (topics published,
// students enrolled, completions and quizzes on own courses).
// Courses = union of teaching enrollments + authored topic rows.
router.get("/author/stats", requireAuth, requireAuthor, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  try {
    const sb = supabaseAdmin();
    const [teaching, authored, mine] = await Promise.all([
      sb.from("enrollments").select("course").eq("user_id", userId).eq("kind", "teaching"),
      sb.from("topic_notes").select("course").eq("author_id", userId),
      sb.from("topic_notes").select("course,week,topic,lecture_no,version").eq("author_id", userId),
    ]);
    const courses = [
      ...new Set([
        ...(((teaching.data ?? []) as { course: string }[]).map((r) => r.course)),
        ...(((authored.data ?? []) as { course: string }[]).map((r) => r.course)),
      ]),
    ];
    const rows = ((mine.data ?? []) as { course: string; week: number; topic: number; lecture_no?: number; version: number }[]);
    const topics = new Set(rows.map((r) => `${r.course}|${r.week}|${r.lecture_no || 1}|${r.topic}`)).size;
    let students = 0;
    let completions = 0;
    let quizzesTaken = 0;
    let quizAvg = 0;
    if (courses.length) {
      const [enr, prog, qa] = await Promise.all([
        sb.from("enrollments").select("user_id").eq("kind", "taking").in("course", courses).limit(2000),
        sb.from("topic_progress").select("course").in("course", courses).limit(2000),
        sb.from("quiz_attempts").select("score,total").in("course", courses).limit(1000),
      ]);
      students = new Set((((enr.data ?? []) as { user_id: string }[]).map((r) => r.user_id))).size;
      completions = ((prog.data ?? []) as unknown[]).length;
      const attempts = ((qa.data ?? []) as { score: number; total: number }[]).filter((r) => r.total > 0);
      quizzesTaken = attempts.length;
      quizAvg = attempts.length
        ? Math.round((attempts.reduce((s, r) => s + r.score / r.total, 0) / attempts.length) * 100)
        : 0;
    }
    res.json({
      courses: courses.length,
      topics,
      versions: rows.length,
      students,
      completions,
      quizzesTaken,
      quizAvg,
    });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});
// Authed: topic versions this user published (author dashboard lists own
// notes with version numbers + delete).
router.get("/authored", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  try {
    const { data, error } = await supabaseAdmin()
      .from("topic_notes")
      .select("id,course,week,topic,lecture_no,version,title,created_at")
      .eq("author_id", userId)
      .order("course")
      .order("week")
      .order("lecture_no")
      .order("topic")
      .order("version", { ascending: false });
    if (error) throw error;
    res.json({
      notes: ((data ?? []) as { lecture_no?: number; [k: string]: unknown }[]).map((r) => ({
        ...r,
        lecture: r.lecture_no || 1,
      })),
    });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// ---- Lecturer timetable (recurring weekly slots) + class management. ----
// Slots are set once per course (day + time + venue) and repeat weekly.
// Managing needs the course: a teaching enrollment in it, or admin.
async function canManageCourse(userId: string, course: string): Promise<boolean> {
  try {
    const sb = supabaseAdmin();
    const { data: prof } = await sb.from("profiles").select("role,is_admin").eq("id", userId).single();
    const p = prof as { role?: string; is_admin?: boolean } | null;
    if (p?.is_admin || p?.role === "admin") return true;
    const { data: en } = await sb
      .from("enrollments")
      .select("course")
      .eq("user_id", userId)
      .eq("course", course)
      .eq("kind", "teaching")
      .limit(1);
    return ((en ?? []) as unknown[]).length > 0;
  } catch {
    return false;
  }
}

// Courses the caller teaches (lecturer Classes section).
router.get("/teaching", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  try {
    const { data, error } = await supabaseAdmin()
      .from("enrollments")
      .select("course")
      .eq("user_id", userId)
      .eq("kind", "teaching")
      .order("course");
    if (error) throw error;
    res.json({ courses: ((data ?? []) as { course: string }[]).map((r) => r.course) });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// The date (YYYY-MM-DD, Lagos) of weekday `day` (0 Sun … 6 Sat) in the current Mon–Sun week.
function thisWeekDate(day: number): string {
  const today = new Date(new Date().toLocaleString("en-US", { timeZone: "Africa/Lagos" }));
  const dow = today.getDay();
  const mondayOffset = (dow + 6) % 7; // days since Monday
  const target = (day + 6) % 7; // Monday-based index of the slot's day
  const d = new Date(today);
  d.setDate(today.getDate() - mondayOffset + target);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Class rep / lecturer: this week's class is cancelled, moved or not confirmed yet
// (or back to normal with status "normal"). Students taking the course are told.
router.post("/timetable/:id/change", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
  const parsed = z
    .object({
      status: z.enum(["cancelled", "moved", "unconfirmed", "confirmed", "late", "normal"]),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      start: hhmm.optional(),
      end: hhmm.optional(),
      venue: z.string().trim().max(120).optional(),
      note: z.string().trim().max(200).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success || !/^[0-9a-f-]{36}$/i.test(req.params.id)) {
    res.status(400).json({ error: "Pick cancelled, moved, running late, confirmed, not confirmed or normal." });
    return;
  }
  try {
    const sb = supabaseAdmin();
    const { data: slot } = await sb.from("class_slots").select("id,course,day,start_time,end_time,venue").eq("id", req.params.id).maybeSingle();
    const s = slot as { id: string; course: string; day: number; start_time: string; end_time: string; venue: string } | null;
    if (!s) {
      res.status(404).json({ error: "Class not found." });
      return;
    }
    if (!(await canSetTimetable(userId, s.course, { lecturer: true }))) {
      res.status(403).json({ error: "Only your class rep changes class times." });
      return;
    }
    const d = parsed.data;
    const date = d.date || thisWeekDate(s.day);
    // Review 3 (C11): past the class rep's cut-off, a lecturer can't cancel here.
    if (d.status === "cancelled") {
      const { data: who } = await sb.from("profiles").select("role,is_admin,is_hoc").eq("id", userId).maybeSingle();
      const w = who as { role?: string; is_admin?: boolean; is_hoc?: boolean } | null;
      if (w?.role === "lecturer" && !w.is_admin) {
        const tooLate = await lecturerCancelTooLate(s.course, date, s.start_time);
        if (tooLate) {
          res.status(403).json({ error: tooLate });
          return;
        }
      }
    }
    if (d.status === "moved" && !d.start && !d.venue) {
      res.status(400).json({ error: "Say where or when it moved to." });
      return;
    }
    if (d.status === "late" && !d.start) {
      res.status(400).json({ error: "Say what time it now starts." });
      return;
    }
    if (d.status === "normal") {
      await sb.from("slot_changes").delete().eq("slot_id", s.id).eq("class_date", date);
    } else {
      const { error } = await sb.from("slot_changes").upsert(
        { slot_id: s.id, class_date: date, status: d.status, new_start: d.start || null, new_end: d.end || null, new_venue: d.venue || null, note: d.note || "", changed_by: userId },
        { onConflict: "slot_id,class_date" }
      );
      if (error) throw error;
    }
    // Tell everyone taking the course (bell + push). Never fails the change.
    try {
      const ids = (await takersOf([s.course])).filter((x) => x !== userId);
      const day = new Date(`${date}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
      const title =
        d.status === "cancelled" ? `${s.course} on ${day} is cancelled`
        : d.status === "moved" ? `${s.course} on ${day} has moved`
        : d.status === "unconfirmed" ? `${s.course} on ${day} isn't confirmed yet`
        : d.status === "confirmed" ? `${s.course} on ${day} is on: your lecturer confirmed it`
        : d.status === "late" ? `${s.course} on ${day} is running late`
        : `${s.course} on ${day} is back on as normal`;
      const body = [
        d.status === "moved" ? `Now ${d.start || s.start_time}${d.end ? `–${d.end}` : ""}${d.venue ? ` · ${d.venue}` : ""}.` :
        d.status === "late" ? `Now starts at ${d.start}.` :
        d.status === "confirmed" ? `${s.start_time}–${s.end_time}${s.venue ? ` · ${s.venue}` : ""}.` : d.status === "normal" ? `${s.start_time}–${s.end_time}${s.venue ? ` · ${s.venue}` : ""}.` : "",
        d.note || "",
      ].filter(Boolean).join(" ");
      if (ids.length) {
        for (let i = 0; i < ids.length; i += 500) {
          await sb.from("notifications").insert(ids.slice(i, i + 500).map((user_id) => ({ user_id, type: "class_change", title, body: body || "Check the timetable.", course: s.course, link: "/timetable" })));
        }
        void sendPushToUsersSafe(ids, { title, body: body || "Check the timetable.", url: "/timetable" });
        // Email backup for students push can't reach (cancelled, moved, running late).
        if (d.status === "cancelled" || d.status === "moved" || d.status === "late") {
          const base = (process.env.CORS_ORIGIN || "").split(",")[0].trim() || "https://unifylearn.app";
          void emailWithoutPush(ids, (first) => ({
            subject: `Unify Learn: ${title}`,
            html: brandEmail({
              eyebrow: "Class update",
              title,
              pose: "phone-out",
              body: `<p style="margin:0 0 8px;">Hi${first ? ` ${escHtml(first)}` : ""},</p><p style="margin:0;">${textHtml(body || "Check the timetable for the details.")}</p>`,
              cta: { url: `${base}/timetable`, label: "Open your timetable" },
              note: "You get this by email because push notifications aren't on for you. Turn them on in Settings, Notifications to get these instantly.",
            }),
          }), "urgent").catch(() => 0);
        }
      }
    } catch {
      // the change is saved either way
    }
    res.json({ ok: true, date });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Read a course timetable (every signed-in user: students see class times).
router.get("/timetable", requireAuth, async (req: Request, res: Response) => {
  const course = cleanCode(String(req.query.course || ""));
  if (!course) {
    res.status(400).json({ error: "Pass ?course=CODE." });
    return;
  }
  try {
    const sb = supabaseAdmin();
    const { data, error } = await sb
      .from("class_slots")
      .select("id,course,lecturer_id,day,start_time,end_time,venue,meet_link")
      .eq("course", course)
      .order("day")
      .order("start_time");
    if (error) throw error;
    const rows = ((data ?? []) as { id: string; course: string; lecturer_id: string; day: number; start_time: string; end_time: string; venue: string; meet_link: string | null }[]);
    let names: Record<string, string> = {};
    const ids = [...new Set(rows.map((r) => r.lecturer_id).filter(Boolean))];
    if (ids.length) {
      // lecturer_id is whoever added the slot (null once their account is deleted); only a lecturer's name is shown as "the lecturer".
      const { data: profs } = await sb.from("profiles").select("id,first_name,role").in("id", ids);
      for (const p of ((profs ?? []) as { id: string; first_name: string; role?: string }[])) {
        if (p.first_name && p.role === "lecturer") names[p.id] = p.first_name;
      }
    }
    // This week's date for each slot (Mon–Sun, Lagos) and any one-off change for it.
    const dates = rows.map((r) => thisWeekDate(r.day));
    const changes: Record<string, { status: string; new_start: string | null; new_end: string | null; new_venue: string | null; note: string }> = {};
    if (rows.length) {
      const { data: ch } = await sb.from("slot_changes").select("slot_id,class_date,status,new_start,new_end,new_venue,note").in("slot_id", rows.map((r) => r.id)).in("class_date", [...new Set(dates)]);
      for (const c of (ch ?? []) as { slot_id: string; class_date: string; status: string; new_start: string | null; new_end: string | null; new_venue: string | null; note: string }[]) {
        changes[`${c.slot_id}|${c.class_date}`] = c;
      }
    }
    res.json({
      slots: rows.map((r, i) => {
        const c = changes[`${r.id}|${dates[i]}`];
        return {
          id: r.id,
          course: r.course,
          day: r.day,
          start: r.start_time,
          end: r.end_time,
          venue: r.venue,
          meetLink: r.meet_link || "",
          lecturer: names[r.lecturer_id] || "",
          date: dates[i],
          change: c ? { status: c.status, start: c.new_start || "", end: c.new_end || "", venue: c.new_venue || "", note: c.note || "" } : null,
        };
      }),
    });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

const slotSchema = z.object({
  course: z.string().min(1).max(20),
  day: z.number().int().min(0).max(6),
  start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  venue: z.string().max(120).default(""),
  // Optional online-class link; only https URLs are accepted.
  meetLink: z.string().trim().max(300).url().refine((u) => /^https:\/\//i.test(u), "Use an https link.").or(z.literal("")).default(""),
});

// Who sets a course's class times: its lecturer, an admin, or (review: "the HOC
// sets the timetable") a class rep who takes the course. Contributors author
// content but don't set class times.
// Class times belong to the class rep (Review Round 2): adding, editing and
// removing a slot is class rep or admin only. A lecturer may still cancel or
// move their own class for a week (the /change route passes lecturer: true).
async function canSetTimetable(userId: string, course: string, opts: { lecturer?: boolean } = {}): Promise<boolean> {
  const sb = supabaseAdmin();
  const { data } = await sb.from("profiles").select("role,is_admin,is_hoc").eq("id", userId).maybeSingle();
  const p = data as { role?: string; is_admin?: boolean; is_hoc?: boolean } | null;
  if (!p) return false;
  if (p.is_admin || p.role === "admin") return true;
  if (p.role === "lecturer") return !!opts.lecturer && canManageCourse(userId, course);
  if (!p.is_hoc) return false;
  const { data: e } = await sb
    .from("enrollments")
    .select("course")
    .eq("user_id", userId)
    .eq("kind", "taking")
    .in("course", [...new Set([course, course.replace(/\s/g, "")])])
    .limit(1);
  return !!(e && e.length);
}

// Add a weekly slot (lecturer, class rep or admin).
router.post("/timetable", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  const parsed = slotSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  const course = cleanCode(parsed.data.course);
  if (!course) {
    res.status(400).json({ error: "Invalid course" });
    return;
  }
  if (parsed.data.end <= parsed.data.start) {
    res.status(400).json({ error: "End time must be after start time." });
    return;
  }
  if (!(await canSetTimetable(userId, course))) {
    res.status(403).json({ error: "Only your class rep sets class times." });
    return;
  }
  try {
    const { data, error } = await supabaseAdmin()
      .from("class_slots")
      .insert({
        course,
        lecturer_id: userId,
        day: parsed.data.day,
        start_time: parsed.data.start,
        end_time: parsed.data.end,
        venue: parsed.data.venue,
        meet_link: parsed.data.meetLink,
      })
      .select("id")
      .single();
    if (error) {
      if (String((error as { code?: string }).code) === "23505") {
        res.status(409).json({ error: "That day and start time already has a slot.", code: "SLOT_OCCUPIED" });
        return;
      }
      throw error;
    }
    res.json({ ok: true, id: (data as { id: string }).id });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Set or clear the online-class link on a slot (lecturer, class rep or admin),
// or move the class to a new weekly time (dragged on the timetable: class rep
// or admin only, and the class is told).
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
router.patch("/timetable/:id", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  if (req.body && typeof req.body.start === "string") {
    const mv = z.object({ day: z.number().int().min(0).max(6), start: z.string().regex(HHMM), end: z.string().regex(HHMM) }).safeParse(req.body);
    if (!mv.success || mv.data.end <= mv.data.start) {
      res.status(400).json({ error: "Pick a day, and an end after the start." });
      return;
    }
    try {
      const sb = supabaseAdmin();
      const { data: slot } = await sb.from("class_slots").select("id,course,day,start_time,end_time,venue").eq("id", req.params.id).single();
      const s = slot as { id: string; course: string; day: number; start_time: string; end_time: string; venue: string | null } | null;
      if (!s) {
        res.status(404).json({ error: "Slot not found." });
        return;
      }
      if (!(await canSetTimetable(userId, s.course))) {
        res.status(403).json({ error: "Only your class rep sets class times." });
        return;
      }
      const { error } = await sb.from("class_slots").update({ day: mv.data.day, start_time: mv.data.start, end_time: mv.data.end }).eq("id", s.id);
      if (error) {
        if (String((error as { code?: string }).code) === "23505") {
          res.status(409).json({ error: "That day and start time already has a class.", code: "SLOT_OCCUPIED" });
          return;
        }
        throw error;
      }
      // Tell the class (bell + push). Never fails the move.
      try {
        const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
        const ids = (await takersOf([s.course])).filter((x) => x !== userId);
        const title = `${s.course} has a new class time`;
        const body = `Now ${DAYS[mv.data.day]}s ${mv.data.start}–${mv.data.end}${s.venue ? ` · ${s.venue}` : ""} (was ${DAYS[s.day]}s ${String(s.start_time).slice(0, 5)}). Every week from now.`;
        for (let i = 0; i < ids.length; i += 500) {
          await sb.from("notifications").insert(ids.slice(i, i + 500).map((user_id) => ({ user_id, type: "class_change", title, body, course: s.course, link: "/timetable" })));
        }
        if (ids.length) void sendPushToUsersSafe(ids, { title, body, url: "/timetable" });
      } catch { /* the move stands */ }
      res.json({ ok: true });
    } catch (e) {
      res.status(500).json(dbError(e));
    }
    return;
  }
  const parsed = z
    .object({ meetLink: z.string().trim().max(300).url().refine((u) => /^https:\/\//i.test(u), "Use an https link.").or(z.literal("")) })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Paste a full https link (for example your Google Meet link)." });
    return;
  }
  try {
    const sb = supabaseAdmin();
    const { data: slot } = await sb.from("class_slots").select("id,course,lecturer_id").eq("id", req.params.id).single();
    const s = slot as { id: string; course: string; lecturer_id: string } | null;
    if (!s) {
      res.status(404).json({ error: "Slot not found." });
      return;
    }
    // The online-class link is the lecturer's to set (class times aren't).
    if (!(await canSetTimetable(userId, s.course, { lecturer: true }))) {
      res.status(403).json({ error: "Only the course lecturer or class rep sets the online link." });
      return;
    }
    const { error } = await sb.from("class_slots").update({ meet_link: parsed.data.meetLink }).eq("id", req.params.id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Remove a slot (lecturer, class rep or admin).
router.delete("/timetable/:id", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  try {
    const sb = supabaseAdmin();
    const { data: slot } = await sb
      .from("class_slots")
      .select("id,course,lecturer_id")
      .eq("id", req.params.id)
      .single();
    const s = slot as { id: string; course: string; lecturer_id: string } | null;
    if (!s) {
      res.status(404).json({ error: "Slot not found." });
      return;
    }
    if (!(await canSetTimetable(userId, s.course))) {
      res.status(403).json({ error: "Only your class rep or the course lecturer removes class times." });
      return;
    }
    const { error } = await sb.from("class_slots").delete().eq("id", req.params.id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Class roster: the course lecturer sees who's taking their course.
// Contributors do NOT (assigned courses + counts via /contributions),
// and neither do admins (platform stats + content browser instead).
router.get("/courses/:code/students", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  const course = cleanCode(decodeURIComponent(req.params.code));
  if (!course) {
    res.status(400).json({ error: "Invalid course" });
    return;
  }
  const { data: prof } = await supabaseAdmin().from("profiles").select("role,is_admin").eq("id", userId).single();
  const pr = prof as { role?: string; is_admin?: boolean } | null;
  // Lecturers only — admins oversee through contributions + the content
  // browser, never the student roster.
  const staff = pr?.role === "lecturer";
  if (!staff || !(await canManageCourse(userId, course))) {
    res.status(403).json({ error: "Only the course lecturer sees the roster." });
    return;
  }
  try {
    const sb = supabaseAdmin();
    const { data: taking, error: takeErr } = await sb
      .from("enrollments")
      .select("user_id")
      .eq("course", course)
      .eq("kind", "taking")
      .limit(500);
    if (takeErr) throw takeErr;
    const ids = ((taking ?? []) as { user_id: string }[]).map((r) => r.user_id);
    if (!ids.length) {
      res.json({ students: [] });
      return;
    }
    const [profs, prog, quiz] = await Promise.all([
      sb.from("profiles").select("id,first_name,email,level").in("id", ids),
      sb.from("topic_progress").select("user_id,completed_at").eq("course", course).in("user_id", ids).limit(5000),
      sb.from("quiz_attempts").select("user_id,created_at").eq("course", course).in("user_id", ids).limit(2000),
    ]);
    if (profs.error) throw profs.error;
    const doneBy: Record<string, number> = {};
    const activeBy: Record<string, string> = {};
    for (const p of ((prog.data ?? []) as { user_id: string; completed_at: string }[])) {
      doneBy[p.user_id] = (doneBy[p.user_id] || 0) + 1;
      if (!activeBy[p.user_id] || p.completed_at > activeBy[p.user_id]) activeBy[p.user_id] = p.completed_at;
    }
    const quizBy: Record<string, number> = {};
    for (const q of ((quiz.data ?? []) as { user_id: string; created_at: string }[])) {
      quizBy[q.user_id] = (quizBy[q.user_id] || 0) + 1;
      if (!activeBy[q.user_id] || q.created_at > activeBy[q.user_id]) activeBy[q.user_id] = q.created_at;
    }
    res.json({
      students: ((profs.data ?? []) as { id: string; first_name: string; email: string; level: string }[]).map((p) => ({
        id: p.id,
        name: p.first_name || "Unnamed",
        email: p.email || "",
        level: p.level || "",
        topicsDone: doneBy[p.id] || 0,
        quizzesTaken: quizBy[p.id] || 0,
        lastActive: activeBy[p.id] || null,
      })),
    });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// Public: week list for a course (titles for pickers + student week lists).
router.get("/courses/:code/weeks", requireAuth, requireCourseAccess, async (req: Request, res: Response) => {
  const code = cleanCode(decodeURIComponent(req.params.code));
  if (!code) {
    res.status(400).json({ error: "Invalid course" });
    return;
  }
  try {
    const sb = supabaseAdmin();
    const variants = [...new Set([code, code.replace(/\s/g, "")])];
    const seen = new Map<number, { week: number; title: string; subtitle: string }>();
    for (const v of variants) {
      const { data, error } = await sb
        .from("weeks")
        .select("week,title,subtitle")
        .eq("course", v)
        .order("week");
      if (error) throw error;
      for (const r of ((data ?? []) as { week: number; title: string; subtitle: string }[])) {
        if (!seen.has(r.week)) seen.set(r.week, r);
      }
    }
    // Unpublished weeks (Studio S-L2) are not live: left out of the list.
    const hidden = await hiddenSet();
    for (const w of [...seen.keys()]) if (hidden.has(weekKey(code, w))) seen.delete(w);
    // Contributor badges per week (actual note authors, any role, with pictures).
    const weekNums = [...seen.keys()];
    const authorsByWeek: Record<number, { name: string; avatar: string }[]> = {};
    if (weekNums.length) {
      const { data: tn } = await sb
        .from("topic_notes")
        .select("week,author_id")
        .in("course", variants)
        .in("week", weekNums)
        .limit(2000);
      const ids = [...new Set(((tn ?? []) as { week: number; author_id: string }[]).map((r) => r.author_id).filter(Boolean))];
      let names: Record<string, { name: string; avatar: string }> = {};
      if (ids.length) {
        const { data: profs } = await sb.from("profiles").select("id,first_name,email,avatar_url").in("id", ids.slice(0, 100));
        const { createHash } = await import("node:crypto");
        for (const p of ((profs ?? []) as { id: string; first_name: string; email: string; avatar_url: string }[])) {
          if (!p.first_name) continue;
          let avatar = (p.avatar_url || "").trim();
          if (!avatar && p.email) {
            avatar = `https://www.gravatar.com/avatar/${createHash("md5").update(p.email.trim().toLowerCase()).digest("hex")}?d=identicon&s=128`;
          }
          names[p.id] = { name: p.first_name, avatar };
        }
      }
      for (const r of ((tn ?? []) as { week: number; author_id: string }[])) {
        const who = names[r.author_id];
        if (!who) continue;
        const list = (authorsByWeek[r.week] = authorsByWeek[r.week] || []);
        if (!list.some((s) => s.name === who.name) && list.length < 3) list.push(who);
      }
    }
    res.json({
      weeks: [...seen.values()]
        .sort((a, b) => a.week - b.week)
        .map((w) => ({ ...w, authors: authorsByWeek[w.week] || [] })),
    });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// ---- Content browsing: admins see everything; authors see the tree too
// (clients scope authors to their contributing level). ----
async function requireContentViewer(req: Request, res: Response): Promise<string | null> {
  const userId = (req as AuthedRequest).userId;
  if (!userId) {
    res.status(401).json({ error: "Missing session" });
    return null;
  }
  try {
    const sb = supabaseAdmin();
    const { data } = await sb.from("profiles").select("is_admin,role").eq("id", userId).single();
    const prof = data as { is_admin?: boolean; role?: string } | null;
    if (
      prof?.is_admin ||
      prof?.role === "admin" ||
      prof?.role === "lecturer" ||
      prof?.role === "contributor"
    ) {
      return userId;
    }
  } catch {
    // deny below
  }
  res.status(403).json({ error: "Admins and authors only" });
  return null;
}

// ---- Admin (platform owner): stats, user management ----
async function requireAdminUser(req: Request, res: Response): Promise<string | null> {
  const userId = (req as AuthedRequest).userId;
  if (!userId) {
    res.status(401).json({ error: "Missing session" });
    return null;
  }
  try {
    const sb = supabaseAdmin();
    const { data } = await sb.from("profiles").select("is_admin,role").eq("id", userId).single();
    const prof = data as { is_admin?: boolean; role?: string } | null;
    if (prof?.is_admin || prof?.role === "admin") return userId;
    const adminEmails = (process.env.ADMIN_EMAILS || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (adminEmails.length) {
      const uRes = await sb.auth.admin.getUserById(userId);
      const email = ((uRes.data as { user?: { email?: string } } | null)?.user?.email || "").toLowerCase();
      if (email && adminEmails.includes(email)) return userId;
    }
  } catch {
    // deny below
  }
  res.status(403).json({ error: "Admin only" });
  return null;
}

router.get("/admin/stats", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireAdminUser(req, res);
  if (!adminId) return;
  try {
    const sb = supabaseAdmin();
    const [users, weeks, topics, courses, xp] = await Promise.all([
      sb.from("profiles").select("id,role", { count: "exact" }),
      sb.from("weeks").select("course", { count: "exact" }),
      sb.from("topic_notes").select("id", { count: "exact", head: true }),
      sb.from("courses").select("code", { count: "exact", head: true }),
      sb.from("xp_events").select("amount"),
    ]);
    const rows = ((users.data ?? []) as { role?: string }[]);
    const byRole: Record<string, number> = {};
    for (const r of rows) {
      const k = r.role || "unknown";
      byRole[k] = (byRole[k] || 0) + 1;
    }
    const xpRows = ((xp.data ?? []) as { amount: number }[]);
    res.json({
      users: users.count ?? rows.length,
      byRole,
      weeks: weeks.count ?? 0,
      topics: topics.count ?? 0,
      courses: courses.count ?? 0,
      xpTotal: xpRows.reduce((s, r) => s + (r.amount || 0), 0),
    });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// ---- Admin: full content tree (every course → weeks → topics/versions).
// Contributors see ONLY their assigned (teaching) courses, enforced here
// — clients must not be trusted with the filter (BUG-001).
router.get("/admin/content", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireContentViewer(req, res);
  if (!adminId) return;
  try {
    const sb = supabaseAdmin();
    const { data: meProf } = await sb.from("profiles").select("role,is_admin").eq("id", adminId).single();
    const me = meProf as { role?: string; is_admin?: boolean } | null;
    let allowed: Set<string> | null = null;
    if (me?.role === "contributor" && !me?.is_admin) {
      const { data: mine } = await sb
        .from("enrollments")
        .select("course")
        .eq("user_id", adminId)
        .eq("kind", "teaching")
        .limit(100);
      allowed = new Set(
        ((mine ?? []) as { course: string }[]).map((r) => (r.course || "").toUpperCase().trim()).filter(Boolean)
      );
    }
    const [coursesRes, levelsRes, weeksRes, notesRes] = await Promise.all([
      sb.from("courses").select("code,title").order("code").limit(500),
      catalogLevels(),
      catalogWeeks(),
      catalogNotes(),
    ]);
    const err = coursesRes.error || levelsRes.error || weeksRes.error || notesRes.error;
    if (err) throw err;
    const levelByCourse = new Map<string, { level: string; semester: string }>();
    for (const r of ((levelsRes.data ?? []) as { course: string; level: string; semester: string }[])) {
      if (!levelByCourse.has(r.course)) levelByCourse.set(r.course, { level: r.level, semester: r.semester });
    }
    const topicsByWeek = new Map<string, { topic: number; lecture: number; versions: number; title: string }[]>();
    for (const n of ((notesRes.data ?? []) as { course: string; week: number; topic: number; lecture_no?: number; version: number; title: string }[])) {
      const lecture = n.lecture_no || 1;
      const key = `${n.course}::${n.week}`;
      const list = topicsByWeek.get(key) || [];
      const last = list[list.length - 1];
      if (last && last.topic === n.topic && last.lecture === lecture) {
        last.versions = Math.max(last.versions, n.version);
        if (!last.title && n.title) last.title = n.title;
      } else {
        list.push({ topic: n.topic, lecture, versions: n.version, title: n.title || "" });
      }
      topicsByWeek.set(key, list);
    }
    const weeksByCourse = new Map<string, { week: number; title: string; topics: { topic: number; lecture: number; versions: number; title: string }[] }[]>();
    for (const w of ((weeksRes.data ?? []) as { course: string; week: number; title: string }[])) {
      const list = weeksByCourse.get(w.course) || [];
      list.push({ week: w.week, title: w.title || "", topics: topicsByWeek.get(`${w.course}::${w.week}`) || [] });
      weeksByCourse.set(w.course, list);
    }
    const courses = (((coursesRes.data ?? []) as { code: string; title: string }[]))
      .filter((c) => !allowed || allowed.has((c.code || "").toUpperCase().trim()))
      .map((c) => {
      const lv = levelByCourse.get(c.code);
      const weeks = weeksByCourse.get(c.code) || [];
      const topicCount = weeks.reduce((n, w) => n + w.topics.length, 0);
      return { code: c.code, title: c.title, level: lv?.level || "", semester: lv?.semester || "", weeks, weekCount: weeks.length, topicCount };
    });
    res.json({ courses });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// ---- Admin: recent activity for the oversight dashboard (latest
// signups + latest published note versions). ----
router.get("/admin/activity", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireAdminUser(req, res);
  if (!adminId) return;
  try {
    const sb = supabaseAdmin();
    const [users, notes] = await Promise.all([
      sb.from("profiles").select("first_name,email,role,created_at").order("created_at", { ascending: false }).limit(5),
      // Boot-seeded demo rows are the library, not news — the feed shows
      // human publishes only.
      sb.from("topic_notes").select("course,week,topic,version,title,created_at").eq("is_seed", false).order("created_at", { ascending: false }).limit(5),
    ]);
    if (users.error) throw users.error;
    if (notes.error) throw notes.error;
    res.json({ recentUsers: users.data ?? [], recentNotes: notes.data ?? [] });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// ---- Admin: 14-day trends for the analytics charts (signups,
// published note versions, XP earned). Small tables, grouped in code. ----
router.get("/admin/trends", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireAdminUser(req, res);
  if (!adminId) return;
  try {
    const sb = supabaseAdmin();
    const since = new Date(Date.now() - 14 * 86400000).toISOString();
    const [users, notes, xp] = await Promise.all([
      sb.from("profiles").select("created_at").gte("created_at", since).limit(5000),
      sb.from("topic_notes").select("created_at").gte("created_at", since).limit(5000),
      sb.from("xp_events").select("amount,created_at").gte("created_at", since).limit(10000),
    ]);
    if (users.error) throw users.error;
    if (notes.error) throw notes.error;
    if (xp.error) throw xp.error;
    const days: string[] = [];
    for (let i = 13; i >= 0; i--) {
      days.push(new Date(Date.now() - i * 86400000).toISOString().slice(0, 10));
    }
    const bucket = (rows: { created_at: string }[]) => {
      const counts = Object.fromEntries(days.map((d) => [d, 0]));
      for (const r of rows) {
        const d = String(r.created_at || "").slice(0, 10);
        if (d in counts) counts[d] += 1;
      }
      return days.map((d) => ({ day: d.slice(5), count: counts[d] }));
    };
    const xpByDay = Object.fromEntries(days.map((d) => [d, 0]));
    for (const r of ((xp.data ?? []) as { amount: number; created_at: string }[])) {
      const d = String(r.created_at || "").slice(0, 10);
      if (d in xpByDay) xpByDay[d] += r.amount || 0;
    }
    res.json({
      signups: bucket((users.data ?? []) as { created_at: string }[]),
      notes: bucket((notes.data ?? []) as { created_at: string }[]),
      xp: days.map((d) => ({ day: d.slice(5), count: xpByDay[d] })),
    });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// ---- Admin: assign teaching courses to an author (BUG-001). The
// contributor's reachable set IS this list — gates enforce it server-side.
router.get("/admin/users/:id/courses", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireAdminUser(req, res);
  if (!adminId) return;
  try {
    const { data, error } = await supabaseAdmin()
      .from("enrollments")
      .select("course,kind")
      .eq("user_id", req.params.id);
    if (error) throw error;
    res.json({ courses: (data ?? []) as { course: string; kind: string }[] });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

router.put("/admin/users/:id/courses", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireAdminUser(req, res);
  if (!adminId) return;
  const parsed = z.object({ courses: z.array(z.string().min(1).max(20)).max(10), overCapReason: overCapReason.optional() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  try {
    const sb = supabaseAdmin();
    const codes = [...new Set(parsed.data.courses.map((c) => String(c).trim().toUpperCase()).filter(Boolean))];
    // Only real catalog courses can be assigned (typos fail loudly).
    const { data: known } = await sb.from("courses").select("code").in("code", codes.length ? codes : ["__none__"]);
    const valid = new Set(((known ?? []) as { code: string }[]).map((r) => r.code));
    const bad = codes.filter((c) => !valid.has(c));
    if (bad.length) {
      res.status(400).json({ error: `Unknown course codes: ${bad.join(", ")}` });
      return;
    }
    const { data: prof } = await sb.from("profiles").select("role,first_name").eq("id", req.params.id).single();
    const role = (prof as { role?: string } | null)?.role || "";
    const kind = role === "student" ? "taking" : "teaching";
    // Contributor cap (2 courses in total): past it, the admin must give a
    // reason. Courses that already carry a reason keep it (their rows are
    // left in place); the new reason goes on the courses past the first two.
    // Lecturers are exempt.
    const extra: Record<string, { over_cap_reason: string; over_cap_by: string; over_cap_at: string }> = {};
    if (kind === "teaching" && role === "contributor") {
      const before = await teachingCourses(req.params.id);
      const had = new Map(before.map((t) => [t.course, t.reason]));
      const plain = codes.filter((c) => !had.get(c));
      if (plain.length > CONTRIBUTOR_CAP) {
        if (!parsed.data.overCapReason) {
          overCapRefusal(res, (prof as { first_name?: string } | null)?.first_name || "This contributor", before.map((t) => t.course));
          return;
        }
        // Courses they already had come first, so the reason lands on the new ones.
        const order = [...plain.filter((c) => had.has(c)), ...plain.filter((c) => !had.has(c))];
        const at = new Date().toISOString();
        for (const c of order.slice(CONTRIBUTOR_CAP)) extra[c] = { over_cap_reason: parsed.data.overCapReason, over_cap_by: adminId, over_cap_at: at };
      }
    }
    // Drop the courses no longer in the list, then upsert the list. Rows that
    // stay keep their columns (including an earlier reason); auto goes false
    // because an admin chose these.
    let drop = sb.from("enrollments").delete().eq("user_id", req.params.id).eq("kind", kind);
    if (codes.length) drop = drop.not("course", "in", `(${codes.map((c) => `"${c}"`).join(",")})`);
    const { error: dropErr } = await drop;
    if (dropErr) throw dropErr;
    // Two upserts, never one mixed batch: in a batch, rows missing the reason
    // columns would have them written as NULL, wiping earlier reasons.
    const plainRows = codes.filter((c) => !extra[c]).map((course) => ({ user_id: req.params.id, course, kind, auto: false }));
    const reasonRows = codes.filter((c) => extra[c]).map((course) => ({ user_id: req.params.id, course, kind, auto: false, ...extra[course] }));
    for (const rows of [plainRows, reasonRows]) {
      if (!rows.length) continue;
      const { error } = await sb.from("enrollments").upsert(rows, { onConflict: "user_id,course" });
      if (error) throw error;
    }
    res.json({ ok: true, courses: codes });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// ---- Admin: course assignment (Review 4). Every course with who teaches it
// ("11 courses, 3 unassigned"), and an Assign action. Lecturers and
// contributors can be assigned; contributors keep the 2-course limit (more only with a reason).
router.get("/admin/course-assignments", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireAdminUser(req, res);
  if (!adminId) return;
  try {
    const sb = supabaseAdmin();
    const [coursesRes, linksRes, teachRes] = await Promise.all([
      sb.from("courses").select("code,title").order("code"),
      catalogLevels(),
      sb.from("enrollments").select("course,user_id").eq("kind", "teaching").limit(5000),
    ]);
    if (coursesRes.error) throw coursesRes.error;
    const teach = (teachRes.data ?? []) as { course: string; user_id: string }[];
    const ids = [...new Set(teach.map((t) => t.user_id))];
    const people: Record<string, { name: string; role: string }> = {};
    for (let i = 0; i < ids.length; i += 500) {
      const { data } = await sb.from("profiles").select("id,first_name,role").in("id", ids.slice(i, i + 500));
      for (const p of (data ?? []) as { id: string; first_name: string | null; role: string | null }[]) people[p.id] = { name: p.first_name || "Unnamed", role: p.role || "" };
    }
    const levels: Record<string, Set<string>> = {};
    const sems: Record<string, Set<string>> = {};
    for (const l of linksRes.data) {
      (levels[l.course] ||= new Set()).add(l.level);
      (sems[l.course] ||= new Set()).add(l.semester);
    }
    const by: Record<string, { id: string; name: string; role: string }[]> = {};
    for (const t of teach) {
      const p = people[t.user_id];
      // Only staff count as assignees (a student row with kind teaching is stale).
      if (p && (p.role === "lecturer" || p.role === "contributor")) (by[t.course] ||= []).push({ id: t.user_id, ...p });
    }
    const courses = ((coursesRes.data ?? []) as { code: string; title: string | null }[]).map((c) => ({
      code: c.code,
      title: c.title || "",
      levels: [...(levels[c.code] || [])].sort(),
      semesters: [...(sems[c.code] || [])].sort(),
      assignees: (by[c.code] || []).sort((a, b) => a.role.localeCompare(b.role) || a.name.localeCompare(b.name)),
    }));
    res.json({ courses });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

router.post("/admin/courses/:code/assign", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireAdminUser(req, res);
  if (!adminId) return;
  const parsed = z.object({ userId: z.string().uuid(), overCapReason: overCapReason.optional() }).safeParse(req.body);
  const code = cleanCode(decodeURIComponent(req.params.code));
  if (!parsed.success || !code) {
    res.status(400).json({ error: "Pass { userId } for a real course." });
    return;
  }
  try {
    const sb = supabaseAdmin();
    const [{ data: course }, { data: prof }] = await Promise.all([
      sb.from("courses").select("code").eq("code", code).maybeSingle(),
      sb.from("profiles").select("role,first_name").eq("id", parsed.data.userId).maybeSingle(),
    ]);
    if (!course) { res.status(404).json({ error: "Unknown course." }); return; }
    const role = (prof as { role?: string } | null)?.role || "";
    if (role !== "lecturer" && role !== "contributor") {
      res.status(400).json({ error: "Only lecturers and contributors can be assigned a course." });
      return;
    }
    let over: { over_cap_reason: string; over_cap_by: string; over_cap_at: string } | null = null;
    if (role === "contributor") {
      const current = await teachingCourses(parsed.data.userId);
      if (current.some((t) => t.course === code)) { res.json({ ok: true }); return; }
      const plain = current.filter((t) => !t.reason);
      if (plain.length >= CONTRIBUTOR_CAP) {
        if (!parsed.data.overCapReason) {
          overCapRefusal(res, (prof as { first_name?: string } | null)?.first_name || "This contributor", current.map((t) => t.course));
          return;
        }
        over = { over_cap_reason: parsed.data.overCapReason, over_cap_by: adminId, over_cap_at: new Date().toISOString() };
      }
    }
    const { error } = await sb.from("enrollments").upsert({ user_id: parsed.data.userId, course: code, kind: "teaching", ...(over || {}) }, { onConflict: "user_id,course" });
    if (error) throw error;
    await sb.from("notifications").insert({
      user_id: parsed.data.userId,
      type: "role",
      title: `You've been assigned ${code}`,
      body: role === "lecturer" ? `${code} is now on your Home.` : `Open the Studio to start writing ${code}.`,
      link: role === "lecturer" ? "/home" : "/studio",
    }).then(() => {}, () => {});
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

router.delete("/admin/courses/:code/assign/:userId", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireAdminUser(req, res);
  if (!adminId) return;
  const code = cleanCode(decodeURIComponent(req.params.code));
  try {
    await supabaseAdmin().from("enrollments").delete().eq("user_id", req.params.userId).eq("course", code).eq("kind", "teaching");
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// ---- Admin: contributor-cap audit. Lists every contributor holding more
// than 2 teaching courses that carry no admin reason (rows from before the
// limit, or from when it was 2 per level). POST { trim: true } unassigns the
// excess, keeping the two earliest of those; courses with a reason are never
// touched. Lecturers are exempt and never listed.
async function capViolations(): Promise<{ user_id: string; name: string; email: string; level: string; courses: string[] }[]> {
  const sb = supabaseAdmin();
  const { data: contribs } = await sb.from("profiles").select("id,first_name,email").eq("role", "contributor").limit(500);
  const users = ((contribs ?? []) as { id: string; first_name: string; email: string }[]);
  if (!users.length) return [];
  const { data: teaching, error } = await sb.from("enrollments").select("user_id,course,over_cap_reason").in("user_id", users.map((u) => u.id)).eq("kind", "teaching").limit(5000);
  if (error) throw error;
  const plainBy: Record<string, string[]> = {};
  for (const t of ((teaching ?? []) as { user_id: string; course: string; over_cap_reason: string | null }[])) {
    if (!t.over_cap_reason) (plainBy[t.user_id] = plainBy[t.user_id] || []).push(t.course);
  }
  return users
    .filter((u) => (plainBy[u.id] || []).length > CONTRIBUTOR_CAP)
    .map((u) => ({ user_id: u.id, name: u.first_name || "Unnamed", email: u.email || "", level: "All levels", courses: plainBy[u.id].sort() }));
}

router.get("/admin/cap-audit", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireAdminUser(req, res);
  if (!adminId) return;
  try {
    res.json({ violations: await capViolations() });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

router.post("/admin/cap-audit", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireAdminUser(req, res);
  if (!adminId) return;
  if ((req.body as { trim?: unknown } | null)?.trim !== true) {
    res.status(400).json({ error: "Pass { trim: true } to unassign the excess (keeps the earliest two; courses with a reason stay)." });
    return;
  }
  try {
    const sb = supabaseAdmin();
    const violations = await capViolations();
    let trimmed = 0;
    for (const v of violations) {
      // Earliest two stay: enrollments carry no order of assignment that is
      // reliable here, so course code order is the deterministic stand-in.
      const targets = v.courses.slice(CONTRIBUTOR_CAP);
      if (!targets.length) continue;
      const { error } = await sb.from("enrollments").delete().eq("user_id", v.user_id).eq("kind", "teaching").is("over_cap_reason", null).in("course", targets);
      if (error) throw error;
      trimmed += targets.length;
    }
    res.json({ ok: true, trimmed, remaining: await capViolations() });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

router.get("/admin/users", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireAdminUser(req, res);
  if (!adminId) return;
  const q = String(req.query.q || "").toLowerCase();
  const role = String(req.query.role || "");
  const limit = Math.min(Number(req.query.limit) || 50, 200);
  try {
    let query = supabaseAdmin()
      .from("profiles")
      .select("id,first_name,email,university,faculty,department,level,role,is_admin,created_at")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (role === "student" || role === "lecturer" || role === "contributor" || role === "admin") {
      query = query.eq("role", role);
    }
    // Review 4: the Course Contributors page filters by level and department.
    const level = String(req.query.level || "").slice(0, 40);
    const department = String(req.query.department || "").slice(0, 120);
    if (level) query = query.eq("level", level);
    if (department) query = query.eq("department", department);
    const { data, error } = await query;
    if (error) throw error;
    let rows = ((data ?? []) as Record<string, unknown>[]);
    if (q) {
      rows = rows.filter(
        (r) =>
          String(r.first_name || "").toLowerCase().includes(q) ||
          String(r.email || "").toLowerCase().includes(q)
      );
    }
    // ?courses=1: each person's teaching courses in the same answer (one query).
    if (req.query.courses === "1" && rows.length) {
      const ids = rows.map((r) => String(r.id));
      const { data: links } = await supabaseAdmin().from("enrollments").select("user_id,course").eq("kind", "teaching").in("user_id", ids);
      const by: Record<string, string[]> = {};
      for (const l of (links ?? []) as { user_id: string; course: string }[]) (by[l.user_id] ||= []).push(l.course);
      rows = rows.map((r) => ({ ...r, courses: (by[String(r.id)] || []).sort() }));
    }
    res.json({ users: rows });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

const adminUserSchema = z.object({
  role: z.enum(["student", "lecturer", "contributor", "admin"]).optional(),
  is_admin: z.boolean().optional(),
  level: z
    .string()
    .min(1)
    .max(40)
    .refine((v) => [...LEVEL_ORDER, "Graduated"].includes(v), { message: "Unknown level" })
    .optional(),
});

router.patch("/admin/users/:id", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireAdminUser(req, res);
  if (!adminId) return;
  const parsed = adminUserSchema.safeParse(req.body);
  if (!parsed.success || (!("role" in parsed.data) && !("is_admin" in parsed.data) && !("level" in parsed.data))) {
    res.status(400).json({ error: "Provide role, level and/or is_admin" });
    return;
  }
  if (req.params.id === adminId && parsed.data.is_admin === false) {
    res.status(403).json({ error: "You cannot remove your own admin flag" });
    return;
  }
  if (req.params.id === adminId && parsed.data.role && parsed.data.role !== "admin") {
    res.status(403).json({ error: "You cannot demote your own admin role" });
    return;
  }
  try {
    // Role changes notify the recipient (promotion or demotion).
    let roleChanged: string | null = null;
    if (parsed.data.role) {
      const { data: before } = await supabaseAdmin()
        .from("profiles")
        .select("role,first_name")
        .eq("id", req.params.id)
        .single();
      const oldRole = (before as { role?: string } | null)?.role;
      if (oldRole && oldRole !== parsed.data.role) roleChanged = parsed.data.role;
    }
    const { data, error } = await supabaseAdmin()
      .from("profiles")
      .update({ ...parsed.data, updated_at: new Date().toISOString() })
      .eq("id", req.params.id)
      .select("*")
      .single();
    if (error) throw error;
    if (roleChanged) {
      const label = roleChanged.charAt(0).toUpperCase() + roleChanged.slice(1);
      const link = roleChanged === "student" ? "/course" : roleChanged === "admin" ? "/admin" : "/studio";
      const body =
        roleChanged === "student"
          ? "You now learn with guided paths, XP and streaks."
          : roleChanged === "admin"
            ? "You now manage the whole platform: users, courses, content and announcements."
            : "You now author notes. Open the Studio and pick your contributing level.";
      await supabaseAdmin().from("notifications").insert({
        user_id: req.params.id,
        type: "role",
        title: `Your role is now ${label}`,
        body,
        link,
      });
      void pushToUser(req.params.id, { title: `Your role is now ${label}`, body, url: link }).catch(() => {});
      // Email leg for role news (confirmed inbox only).
      void (async () => {
        try {
          const { data: up } = await supabaseAdmin().from("profiles").select("first_name,email,email_confirmed").eq("id", req.params.id).single();
          const u = up as { first_name?: string; email?: string; email_confirmed?: boolean } | null;
          if (u?.email && u.email_confirmed) {
            const { sendSimpleEmail } = await import("../lib/email");
            const base = (process.env.CORS_ORIGIN || "").split(",")[0].trim() || "https://unifylearn.app";
            await sendSimpleEmail({
              to: [{ email: u.email, name: u.first_name || "" }],
              subject: `Unify Learn: your role is now ${label}`,
              html: brandEmail({
                eyebrow: "Account update",
                title: `Your role is now ${label}`,
                pose: "thumbs-up",
                body: `<p style="margin:0 0 8px;">Hi${u.first_name ? ` ${escHtml(u.first_name)}` : ""},</p><p style="margin:0;">${textHtml(body)}</p>`,
                cta: { url: `${base}${link}`, label: "Open Unify Learn" },
                note: "You get this because an admin changed your role on Unify Learn.",
              }),
            }).catch(() => {});
          }
        } catch {
          // bell + push already delivered
        }
      })();
    }
    res.json({ ok: true, profile: data });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

router.delete("/admin/users/:id", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireAdminUser(req, res);
  if (!adminId) return;
  if (req.params.id === adminId) {
    res.status(403).json({ error: "You cannot delete yourself" });
    return;
  }
  try {
    const sb = supabaseAdmin();
    const id = req.params.id;
    // A delete must leave nothing behind, so signing up again starts fresh.
    // 1. Tables keyed by user_id with no foreign key (nothing cascades to them).
    const loose = ["enrollments", "topic_progress", "xp_events", "quiz_attempts", "resume_state", "notifications", "client_errors"];
    const wiped = await Promise.all(loose.map((t) => sb.from(t).delete().eq("user_id", id)));
    const wipeErr = wiped.find((r) => r.error)?.error;
    if (wipeErr) throw wipeErr;
    // 2. The profile: everything else (attendance, games, posts, roles, push…)
    //    cascades or is unlinked by its foreign key.
    const { error: profErr } = await sb.from("profiles").delete().eq("id", id);
    if (profErr) throw profErr;
    // 3. The sign-in account itself. supabase-js reports failure in `error`
    //    (it never throws), which is how deletes used to fail silently.
    const { error: authErr } = await sb.auth.admin.deleteUser(id);
    if (authErr && !/not.?found/i.test(authErr.message || "")) {
      res.status(500).json({ error: `Their data is gone, but the sign-in account couldn't be removed: ${authErr.message}` });
      return;
    }
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// ---- Admin catalog: universities ----
const adminUniSchema = z.object({
  name: z.string().min(1).max(120),
  short_name: z.string().max(20).optional(),
});

router.post("/admin/universities", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireAdminUser(req, res);
  if (!adminId) return;
  const parsed = adminUniSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  try {
    const { data, error } = await supabaseAdmin()
      .from("universities")
      .upsert(
        { name: parsed.data.name, short_name: parsed.data.short_name ?? null },
        { onConflict: "name" }
      )
      .select("*")
      .single();
    if (error) throw error;
    res.json({ ok: true, university: data });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

router.delete("/admin/universities/:id", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireAdminUser(req, res);
  if (!adminId) return;
  try {
    const sb = supabaseAdmin();
    await sb.from("profiles").update({ university_id: null }).eq("university_id", req.params.id);
    const { error } = await sb.from("universities").delete().eq("id", req.params.id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// ---- Admin catalog: courses per level ----
const adminCourseSchema = z.object({
  code: z.string().min(1).max(20),
  title: z.string().min(1).max(120),
  levels: z.array(z.string().min(1).max(40)).min(1).max(8),
  semester: z.enum(["First Semester", "Second Semester"]).default("First Semester"),
});

router.post("/admin/courses", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireAdminUser(req, res);
  if (!adminId) return;
  const parsed = adminCourseSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  const code = cleanCode(parsed.data.code);
  if (!code) {
    res.status(400).json({ error: "Invalid course" });
    return;
  }
  try {
    const sb = supabaseAdmin();
    const { error: cErr } = await sb.from("courses").upsert({ code, title: parsed.data.title }, { onConflict: "code" });
    if (cErr) throw cErr;
    await sb.from("course_levels").delete().eq("course", code);
    const { error: lErr } = await sb
      .from("course_levels")
      .insert(parsed.data.levels.map((level) => ({ course: code, level, semester: parsed.data.semester })));
    if (lErr) throw lErr;
    res.json({ ok: true, course: code });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

router.delete("/admin/courses/:code", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireAdminUser(req, res);
  if (!adminId) return;
  try {
    const sb = supabaseAdmin();
    const code = cleanCode(decodeURIComponent(req.params.code));
    if (!code) {
      res.status(400).json({ error: "Invalid course" });
      return;
    }
    await sb.from("course_levels").delete().eq("course", code);
    const { error } = await sb.from("courses").delete().eq("code", code);
    if (error) throw error;
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// ---- Admin: invite a user by email (Supabase sends the invite; the
// profile shell carries the starting role so onboarding resumes correctly).
router.post("/admin/users/invite", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireAdminUser(req, res);
  if (!adminId) return;
  const parsed = z
    .object({
      email: z.string().email().max(120),
  role: z.enum(["student", "lecturer", "contributor", "admin"]).default("student"),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  try {
    const sb = supabaseAdmin();
    const { data, error } = await sb.auth.admin.inviteUserByEmail(parsed.data.email);
    if (error) throw error;
    const newId = (data as { user?: { id?: string } } | null)?.user?.id;
    if (newId) {
      await sb.from("profiles").upsert(
        { id: newId, email: parsed.data.email.toLowerCase(), role: parsed.data.role },
        { onConflict: "id" }
      );
    }
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// ---- Admin: academic session (active semester + bulk promotion) ----
router.put("/admin/settings/semester", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireAdminUser(req, res);
  if (!adminId) return;
  const parsed = z
    .object({
      semester: z.enum(SEMESTERS),
      // When teaching started (Week 1's Monday) and how many teaching weeks.
      start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      weeks: z.number().int().min(6).max(26).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  try {
    const now = new Date().toISOString();
    const rows: { key: string; value: string; updated_at: string }[] = [{ key: "current_semester", value: parsed.data.semester, updated_at: now }];
    if (parsed.data.start) rows.push({ key: "semester_start", value: parsed.data.start, updated_at: now });
    if (parsed.data.weeks) rows.push({ key: "semester_weeks", value: String(parsed.data.weeks), updated_at: now });
    const { error } = await supabaseAdmin().from("app_settings").upsert(rows, { onConflict: "key" });
    if (error) throw error;
    forgetSemesterCalendar();
    // New semester: every student gets their class's courses for it.
    void syncClassCourses().catch((e) => console.warn("[class-courses] semester", e));
    res.json({ ok: true, currentSemester: parsed.data.semester });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// One-click promotion at the end of a session: every student moves up exactly
// one level (500 Level -> Graduated) and the new session starts on its First
// Semester. Courses follow on their own (lib/classCourses): last level's
// class courses and the electives a student added at that level go; courses
// they added from a LOWER level (carryovers still being cleared) stay. A
// course just failed at the old level is re-added from Find courses as a
// carryover. Graduates keep nothing. Teaching assignments are never touched.
router.post("/admin/users/promote", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireAdminUser(req, res);
  if (!adminId) return;
  try {
    const sb = supabaseAdmin();
    const students = await pageAll<{ id: string; level: string | null }>((from, to) =>
      sb.from("profiles").select("id,level").or("role.is.null,role.eq.student").order("id").range(from, to));
    const [mine, levelRows] = await Promise.all([
      inChunks<{ user_id: string; course: string; auto: boolean }>(students.map((p) => p.id), (c, from, to) =>
        sb.from("enrollments").select("user_id,course,auto").in("user_id", c).eq("kind", "taking").order("user_id").order("course").range(from, to)),
      pageAll<{ course: string; level: string }>((from, to) => sb.from("course_levels").select("course,level").order("course").order("level").range(from, to)),
    ]);
    const levelsOf = new Map<string, Set<string>>();
    for (const r of levelRows) {
      if (!levelsOf.has(r.course)) levelsOf.set(r.course, new Set());
      levelsOf.get(r.course)!.add(r.level);
    }
    const takingOf = new Map<string, { course: string; auto: boolean }[]>();
    for (const m of mine) takingOf.set(m.user_id, [...(takingOf.get(m.user_id) || []), m]);
    let promoted = 0;
    let graduated = 0;
    const now = new Date().toISOString();
    for (const p of students) {
      const idx = LEVEL_ORDER.indexOf(p.level || "");
      if (idx === -1) continue;
      const old = LEVEL_ORDER[idx];
      const next = idx + 1 < LEVEL_ORDER.length ? LEVEL_ORDER[idx + 1] : "Graduated";
      const { error: uErr } = await sb.from("profiles").update({ level: next, updated_at: now }).eq("id", p.id);
      if (uErr) throw uErr;
      // Keep only the student's own lower-level courses (carryovers).
      const drop = (takingOf.get(p.id) || [])
        .filter((m) => next === "Graduated" || m.auto || levelsOf.get(m.course)?.has(old) || !levelsOf.get(m.course)?.size)
        .map((m) => m.course);
      if (drop.length) await sb.from("enrollments").delete().eq("user_id", p.id).eq("kind", "taking").in("course", drop);
      if (next === "Graduated") graduated += 1;
      else promoted += 1;
    }
    // A new session starts on its First Semester; the admin sets its start date.
    const { error: sErr } = await sb.from("app_settings").upsert([{ key: "current_semester", value: "First Semester", updated_at: now }], { onConflict: "key" });
    if (sErr) throw sErr;
    forgetSemesterCalendar();
    // New level, new semester: every student gets their new class's courses.
    void syncClassCourses().catch((e) => console.warn("[class-courses] promote", e));
    res.json({ ok: true, promoted, graduated, semester: "First Semester" });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// ---- Live updates shown in the Home slider (admin-managed) ----
// Stored as one JSON list in app_settings (no migration). Everyone signed in
// reads the active ones; only admins write. Reads are cached for 30 s so a
// crowd opening Home at once costs one database read, not one each.
const POSES = ["cheer", "armsCrossed", "peeking", "wavePhone", "thumbsUpPhone", "thumbsUp", "chairRelax", "readingStanding", "teaching", "targetSign", "phoneOut", "keyHandover", "sittingPhone"] as const;
const updateItemSchema = z.object({
  id: z.string().min(1).max(40),
  title: z.string().min(1).max(80),
  body: z.string().min(1).max(240),
  link: z.string().max(300).optional(),
  cta: z.string().max(24).optional(),
  pose: z.enum(POSES).default("cheer"),
  endsAt: z.string().max(40).optional(),
  createdAt: z.string().max(40).optional(),
});
type UpdateItem = z.infer<typeof updateItemSchema>;
let updatesCache: { at: number; items: UpdateItem[] } | null = null;

async function readUpdates(): Promise<UpdateItem[]> {
  if (updatesCache && Date.now() - updatesCache.at < 30000) return updatesCache.items;
  let items: UpdateItem[] = [];
  try {
    const { data } = await supabaseAdmin().from("app_settings").select("value").eq("key", "home_updates").maybeSingle();
    const raw = (data as { value?: string } | null)?.value;
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) items = arr.map((x) => updateItemSchema.safeParse(x)).filter((r) => r.success).map((r) => (r as { data: UpdateItem }).data);
    }
  } catch {
    // no updates is a fine answer
  }
  updatesCache = { at: Date.now(), items };
  return items;
}

router.get("/updates", requireAuth, async (_req: Request, res: Response) => {
  const now = Date.now();
  const items = (await readUpdates()).filter((u) => !u.endsAt || Number.isNaN(Date.parse(u.endsAt)) || Date.parse(u.endsAt) > now);
  res.set("Cache-Control", "private, max-age=30");
  res.json({ updates: items });
});

router.get("/admin/updates", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireAdminUser(req, res);
  if (!adminId) return;
  updatesCache = null;
  res.json({ updates: await readUpdates() });
});

router.put("/admin/updates", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireAdminUser(req, res);
  if (!adminId) return;
  const parsed = z.object({ updates: z.array(updateItemSchema).max(12) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  // Links must stay inside the app (a path) or be https, never javascript: and friends.
  const bad = parsed.data.updates.find((u) => u.link && !(u.link.startsWith("/") && !u.link.startsWith("//") && !u.link.includes("\\")) && !u.link.startsWith("https://"));
  if (bad) {
    res.status(400).json({ error: "A link must start with / (inside Unify Learn) or https://" });
    return;
  }
  try {
    const { error } = await supabaseAdmin()
      .from("app_settings")
      .upsert({ key: "home_updates", value: JSON.stringify(parsed.data.updates), updated_at: new Date().toISOString() }, { onConflict: "key" });
    if (error) throw error;
    updatesCache = null;
    res.json({ ok: true, updates: parsed.data.updates });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// ---- Admin: broadcast an announcement to every user (in-app bell) ----
router.post("/admin/announce", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireAdminUser(req, res);
  if (!adminId) return;
  const parsed = z
    .object({
      title: z.string().min(1).max(120),
      body: z.string().min(1).max(500),
      link: z.string().max(300).optional(),
      // Pinned: stays on top of everyone's Notifications. Email: only for what really
      // matters (review p.5); older clients that don't send it keep emailing.
      pin: z.boolean().optional(),
      email: z.boolean().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  try {
    const sb = supabaseAdmin();
    // Paged: one request stops at 1,000 rows (everyone after got no bell).
    const ids = (await pageAll<{ id: string }>((from, to) => sb.from("profiles").select("id").order("id").range(from, to))).map((r) => r.id);
    // Mailboxes are collected BEFORE the bell inserts so the response can
    // tell the admin how many inboxes this announcement actually reaches.
    // Keyset pagination over profiles.id, breaking on the RAW page size (not
    // on the filtered list — a few emailless rows used to strand the tail).
    const inboxes: { email: string; name?: string }[] = [];
    let lastInbox = "";
    for (;;) {
      let q = sb
        .from("profiles")
        .select("id,first_name,email")
        .eq("email_confirmed", true)
        .not("email", "is", null)
        .order("id")
        .limit(500);
      if (lastInbox) q = q.gt("id", lastInbox);
      const { data: page, error: pgErr } = await q;
      if (pgErr) {
        console.warn("[email] announce recipient walk failed", pgErr.message);
        break;
      }
      const rows = ((page ?? []) as { id: string; first_name?: string; email?: string }[]);
      if (!rows.length) break;
      for (const p of rows) if (p.email) inboxes.push({ email: p.email, name: p.first_name || undefined });
      lastInbox = rows[rows.length - 1].id;
      if (rows.length < 500) break;
    }
    const rows = ids.map((user_id) => ({
      user_id,
      type: "announce",
      title: parsed.data.title,
      body: parsed.data.body,
      link: parsed.data.link || "/home",
      pinned: !!parsed.data.pin,
    }));
    for (let i = 0; i < rows.length; i += 200) {
      const { error: iErr } = await sb.from("notifications").insert(rows.slice(i, i + 200));
      if (iErr) throw iErr;
    }
    void pushAnnounce(parsed.data.title, parsed.data.body, parsed.data.link).catch(() => {});
    // Email leg runs after the response (an announcement to a few thousand
    // inboxes outlives a request), but every outcome is logged with Brevo's
    // own reason and the final tally: "sent X/Y".
    const emailIt = parsed.data.email !== false;
    if (emailIt) void (async () => {
      try {
        const { sendSimpleEmail } = await import("../lib/email");
        const base = (process.env.CORS_ORIGIN || "").split(",")[0].trim() || "https://unifylearn.app";
        const html = brandEmail({
          eyebrow: "Announcement",
          title: parsed.data.title,
          pose: "teaching",
          body: `<p style="margin:0;">${textHtml(parsed.data.body)}</p>`,
          cta: { url: `${base}${parsed.data.link || "/home"}`, label: "Open Unify Learn" },
          note: "You get this because you have a Unify Learn account. Important updates only.",
        });
        let sent = 0;
        for (let i = 0; i < inboxes.length; i += 50) {
          const chunk = inboxes.slice(i, i + 50);
          sent += await sendSimpleEmail({
            to: chunk,
            subject: `Unify Learn: ${parsed.data.title}`,
            html,
            priority: "update",
          }).catch((e: unknown) => {
            console.warn("[email] announce chunk failed", e instanceof Error ? e.message : e);
            return 0;
          });
        }
        console.info(`[email] announce "${parsed.data.title}": ${sent}/${inboxes.length} delivered`);
      } catch (e) {
        console.warn("[email] announce leg failed", e instanceof Error ? e.message : e);
      }
    })();
    res.json({ ok: true, reached: ids.length, emailTo: emailIt ? inboxes.length : 0 });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// ---- Admin: prove the Brevo wiring end-to-end (returns Brevo's own answer) ----
router.post("/admin/email/test", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireAdminUser(req, res);
  if (!adminId) return;
  const parsed = z.object({ to: z.string().email() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Enter a valid recipient email." });
    return;
  }
  try {
    const { probeEmail } = await import("../lib/email");
    const result = await probeEmail(parsed.data.to);
    const { emailBudgetStatus } = await import("../lib/emailBudget");
    res.json({ ...result, budget: await emailBudgetStatus() });
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : "Test email failed." });
  }
});

// Authed: record a completed quiz attempt (feeds stats: taken + average).
const quizSchema = z.object({
  course: z.string().min(1).max(20),
  week: z.number().int().min(1).max(52),
  score: z.number().int().min(0).max(100),
  total: z.number().int().min(1).max(100),
  // Positions in the week's quiz that were asked / got wrong (most-missed report).
  asked: z.array(z.number().int().min(0).max(199)).max(200).optional(),
  wrong: z.array(z.number().int().min(0).max(199)).max(200).optional(),
});

// Authed: daily-activity heartbeat. Streak = days with qualifying activity:
// topic completions, passed quizzes, or simply showing up and engaging
// (one ping per day, client-throttled). Amount 0: streak fuel, not XP —
// lifetime XP totals never move on heartbeats.
// Authed: left a game or a topic midway (after "Leave anyway"). Costs 5 XP at
// once, even below zero. Students only; at most one charge per 10 seconds so a
// double tap can't charge twice.
const LEAVE_COST = 5;
router.post("/xp/left", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  const parsed = z.object({ kind: z.enum(["game", "topic"]), course: z.string().trim().min(1).max(20), week: z.number().int().min(1).max(52), what: z.string().trim().max(40).default("") }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body" });
    return;
  }
  try {
    const sb = supabaseAdmin();
    const { data: prof } = await sb.from("profiles").select("role").eq("id", userId).single();
    if ((prof as { role?: string } | null)?.role && (prof as { role?: string }).role !== "student") {
      res.json({ ok: true, xp: 0, charged: 0 });
      return;
    }
    const { data: recent } = await sb.from("xp_events").select("id").eq("user_id", userId).like("reason", "left_midway:%").gt("created_at", new Date(Date.now() - 10000).toISOString()).limit(1);
    if (!((recent ?? []) as unknown[]).length) {
      const d = parsed.data;
      const { error } = await sb.from("xp_events").insert({ user_id: userId, amount: -LEAVE_COST, reason: `left_midway:${d.kind}:${cleanCode(d.course) || d.course}:w${d.week}:${d.what}`.slice(0, 200) });
      if (error) throw error;
    }
    const { data: rows } = await sb.from("xp_events").select("amount").eq("user_id", userId).limit(5000);
    res.json({ ok: true, xp: ((rows ?? []) as { amount: number }[]).reduce((s, r) => s + (r.amount || 0), 0), charged: LEAVE_COST });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

router.post("/ping", requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthedRequest).userId as string;
  try {
    const sb = supabaseAdmin();
    const day = new Date().toISOString().slice(0, 10);
    const { data: existing } = await sb
      .from("xp_events")
      .select("id")
      .eq("user_id", userId)
      .eq("reason", "daily_active")
      .gte("created_at", `${day}T00:00:00.000Z`)
      .limit(1);
    const first = !((existing ?? []) as unknown[]).length;
    if (first) {
      const { error } = await sb.from("xp_events").insert({
        user_id: userId,
        amount: 0,
        reason: "daily_active",
      });
      if (error) throw error;
    }
    // The streak screens (C5/C13/C14) show on the day's first open.
    const since = new Date(Date.now() - 120 * 86400000).toISOString();
    const { data: recent } = await sb.from("xp_events").select("created_at").eq("user_id", userId).gt("created_at", since).order("created_at", { ascending: false }).limit(1000);
    const dates = ((recent ?? []) as { created_at: string }[]).map((r) => r.created_at);
    res.json({ ok: true, first, streak: calcStreak(dates) });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

router.post("/quiz/attempt", requireAuth, async (req: Request, res: Response) => {
  const parsed = quizSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  if (parsed.data.score > parsed.data.total) {
    res.status(400).json({ error: "Invalid body" });
    return;
  }
  const userId = (req as AuthedRequest).userId as string;
  const course = cleanCode(parsed.data.course);
  if (!course) {
    res.status(400).json({ error: "Invalid course" });
    return;
  }
  try {
    // Quiz stats are student metrics — authors/admins testing a quiz
    // record nothing.
    const { data: prof } = await supabaseAdmin().from("profiles").select("role").eq("id", userId).single();
    if ((prof as { role?: string } | null)?.role && (prof as { role?: string }).role !== "student") {
      res.json({ ok: true, recorded: false });
      return;
    }
    const { error } = await supabaseAdmin().from("quiz_attempts").insert({
      user_id: userId,
      course,
      week: parsed.data.week,
      score: parsed.data.score,
      total: parsed.data.total,
      ...(parsed.data.asked ? { asked: parsed.data.asked, wrong: parsed.data.wrong || [] } : {}),
    });
    if (error) throw error;
    // Passed quizzes extend the streak (amount 0: streak fuel, not XP).
    if (parsed.data.total > 0 && parsed.data.score / parsed.data.total >= 0.6) {
      await supabaseAdmin().from("xp_events").insert({
        user_id: userId,
        amount: 0,
        reason: `quiz_pass:${course}:w${parsed.data.week}`,
      }).then(() => {}, () => {});
    }
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

// ---- Admin: AI model registry health ----
router.get("/admin/models", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireAdminUser(req, res);
  if (!adminId) return;
  try {
    if (req.query.refresh) {
      const { syncModelsOnce } = await import("../lib/ai");
      await syncModelsOnce().catch(() => {});
    }
    const { data, error } = await supabaseAdmin()
      .from("ai_models")
      .select("model,failures,last_ok")
      .order("failures")
      .order("model");
    if (error) throw error;
    res.json({
      provider: (process.env.AI_PROVIDER || "gemini").toLowerCase(),
      default: process.env.GEMINI_MODEL || "gemini-3.6-flash",
      models: data ?? [],
    });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

router.post("/admin/models/reset", requireAuth, async (req: Request, res: Response) => {
  const adminId = await requireAdminUser(req, res);
  if (!adminId) return;
  const parsed = z.object({ model: z.string().max(120).optional() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body" });
    return;
  }
  try {
    const sb = supabaseAdmin();
    if (parsed.data.model) {
      const { error } = await sb.from("ai_models").update({ failures: 0 }).eq("model", parsed.data.model);
      if (error) throw error;
    } else {
      const { error } = await sb.from("ai_models").update({ failures: 0 }).neq("model", "");
      if (error) throw error;
    }
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json(dbError(e));
  }
});

export default router;
