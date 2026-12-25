import { useEffect, useState } from 'react';
import { CGPA_TARGET } from '../lib/features';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { api } from '../lib/api';
import { errorToast } from '../lib/errors';
import { toastSuccess } from '../lib/toast';
import { pushSupported, pushState, enablePush, disablePush, type PushState } from '../lib/push';
import { ROUTES } from '../lib/routes';
import { APP_VERSION } from '../lib/version';
import { useTheme } from '../hooks/useTheme';
import BackButton from '../components/BackButton';
import { setSpokenWelcome, speakWelcome, spokenWelcomeOn, spokenWelcomeSupported } from '../lib/welcomeVoice';
import { play, setSoundsOn, soundsOn } from '../lib/sound';
import { GOALS, getGoal, setGoal, type GoalKey } from '../lib/goal';

// S48 Settings and S49 Notification settings, in the Me page's plain list style.
const card: React.CSSProperties = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, overflow: 'hidden', marginBottom: 16 };
const rowStyle: React.CSSProperties = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '13px 16px', color: 'var(--text)', textDecoration: 'none', borderTop: '1px solid var(--border)' };
const head: React.CSSProperties = { fontSize: 11, fontWeight: 800, letterSpacing: 1, color: 'var(--text2)', margin: '4px 0 6px' };

function Row({ to, title, sub, first }: { to: string; title: string; sub?: string; first?: boolean }) {
  return (
    <Link to={to} style={{ ...rowStyle, borderTop: first ? 'none' : rowStyle.borderTop }}>
      <span>
        <span style={{ display: 'block', fontSize: 14, fontWeight: 700 }}>{title}</span>
        {sub && <span style={{ display: 'block', fontSize: 12, color: 'var(--text2)', marginTop: 2 }}>{sub}</span>}
      </span>
      <ChevronRight size={16} color="var(--text3)" />
    </Link>
  );
}

// Spoken welcome: off by default; "Hear it" plays it now (a tap lets the page speak).
function SpokenWelcomeRow({ name }: { name: string }) {
  const [on, setOn] = useState(spokenWelcomeOn);
  if (!spokenWelcomeSupported()) return null;
  return (
    <div style={rowStyle}>
      <span style={{ flex: 1 }}>
        <span style={{ display: 'block', fontSize: 14, fontWeight: 700 }}>Voice: welcome and cheers</span>
        <span style={{ display: 'block', fontSize: 12, color: 'var(--text2)', marginTop: 2 }}>
          Once a day, when you first tap the app, a voice welcomes you by name and says what's new. It also cheers you on when you finish a topic, get a perfect score, meet your daily goal or finish a game. Never during quiet hours.{' '}
          <button className="hit44" onClick={() => void speakWelcome(name)} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--u-good)', fontWeight: 700, fontSize: 12 }}>Hear it</button>
        </span>
      </span>
      <input type="checkbox" className="hit-check" aria-label="Voice: welcome and cheers" checked={on} onChange={(e) => { setOn(e.target.checked); setSpokenWelcome(e.target.checked); toastSuccess(e.target.checked ? 'Voice on.' : 'Voice off.'); }} />
    </div>
  );
}

// Sound effects: on by default; turning them on plays one so you hear it.
function SoundsRow() {
  const [on, setOn] = useState(soundsOn);
  return (
    <div style={rowStyle}>
      <span style={{ flex: 1 }}>
        <span style={{ display: 'block', fontSize: 14, fontWeight: 700 }}>Sound effects</span>
        <span style={{ display: 'block', fontSize: 12, color: 'var(--text2)', marginTop: 2 }}>A chime for right answers and finished topics, a soft bump for a wrong one, and a fanfare when you finish.</span>
      </span>
      <input type="checkbox" className="hit-check" aria-label="Sound effects" checked={on} onChange={(e) => { setOn(e.target.checked); setSoundsOn(e.target.checked); if (e.target.checked) play('correct'); }} />
    </div>
  );
}

// Daily goal: how much study a day, in XP (Home shows the ring).
function GoalCard() {
  const [goal, setG] = useState<GoalKey>(getGoal().key);
  return (
    <div id="goal" style={card}>
      {GOALS.map((g, i) => (
        <button key={g.key} onClick={() => { setG(g.key); setGoal(g.key); }} aria-pressed={goal === g.key}
          style={{ ...rowStyle, width: '100%', background: goal === g.key ? 'var(--u-good-tint)' : 'none', border: 'none', borderTop: i ? rowStyle.borderTop : 'none', textAlign: 'left' }}>
          <span>
            <span style={{ display: 'block', fontSize: 14, fontWeight: 700 }}>{g.label} · {g.xp} XP a day</span>
            <span style={{ display: 'block', fontSize: 12, color: 'var(--text2)', marginTop: 2 }}>{g.sub}</span>
          </span>
          <span aria-hidden="true" style={{ fontWeight: 800, color: 'var(--u-good)' }}>{goal === g.key ? '✓' : ''}</span>
        </button>
      ))}
    </div>
  );
}

export default function SettingsRoute() {
  const { theme, toggle } = useTheme();
  const [isHoc, setIsHoc] = useState(false);
  const [isStudent, setIsStudent] = useState(true);
  const [name, setName] = useState('');
  // Home's "Change" on the daily goal lands on the goal picker.
  useEffect(() => {
    if (window.location.hash !== '#goal') return;
    const t = window.setTimeout(() => document.getElementById('goal')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 300);
    return () => window.clearTimeout(t);
  }, [isStudent]);
  useEffect(() => {
    api.me().then((m) => {
      setName((m.profile?.first_name || '').split(' ')[0]);
      setIsHoc(!!(m.profile as unknown as { is_hoc?: boolean } | null)?.is_hoc);
      setIsStudent((m.profile?.role || 'student') === 'student');
    }).catch(() => {});
  }, []);
  return (
    <div style={{ maxWidth: 'var(--shell, 480px)', margin: '0 auto', padding: '24px 16px 80px' }}>
      <BackButton to={ROUTES.me} />
      <h1 style={{ fontFamily: 'var(--fd)', fontWeight: 800, fontSize: 28, marginBottom: 16 }}>Settings</h1>

      <div style={head}>ACCOUNT</div>
      <div style={card}>
        <Row first to={`${ROUTES.me}?edit=1`} title="Edit profile" sub="Name, university, department, level" />
        <Row to={ROUTES.me} title="Your picture" sub="Tap your picture on Me to change it" />
        {isStudent && <Row to={ROUTES.attendanceSetup} title="Attendance details" sub="Your entry on the class list" />}
        {isStudent && <Row to={isHoc ? ROUTES.classList : ROUTES.hocRequest} title={isHoc ? 'Class list' : 'Are you your class rep?'} />}
        {isStudent && CGPA_TARGET && <Row to="/cgpa-planner" title="CGPA plan" sub="Your target and what it takes" />}
      </div>

      <div style={head}>APP</div>
      <div style={card}>
        <Row first to="/settings/notifications" title="Notifications" sub="Push, email and quiet hours" />
        <button onClick={toggle} style={{ ...rowStyle, width: '100%', background: 'none', border: 'none', borderTop: rowStyle.borderTop, textAlign: 'left' }}>
          <span style={{ fontSize: 14, fontWeight: 700 }}>Theme</span>
          <span style={{ fontSize: 13, color: 'var(--text2)' }}>{theme === 'dark' ? 'Dark' : 'Light'}</span>
        </button>
        <SoundsRow />
        <SpokenWelcomeRow name={name} />
      </div>

      {isStudent && (
        <>
          <div style={head}>DAILY GOAL</div>
          <GoalCard />
        </>
      )}

      <div style={head}>ABOUT</div>
      <div style={card}>
        <div style={{ ...rowStyle, borderTop: 'none' }}>
          <span style={{ fontSize: 14, fontWeight: 700 }}>Version</span>
          <span style={{ fontSize: 13, color: 'var(--text2)' }}>{APP_VERSION}</span>
        </div>
        <Row to={ROUTES.me} title="Help, or delete my account" sub="At the bottom of Me" />
      </div>
    </div>
  );
}

// Study reminders (migration 0050): push at the person's own times, Lagos
// time. Untouched, they follow the study time picked at sign-up.
function RemindersCard({ pushOn }: { pushOn: boolean }) {
  const [on, setOn] = useState(true);
  const [times, setTimes] = useState<string[]>([]);
  const [custom, setCustom] = useState(false);
  const [lateNight, setLateNight] = useState(false);
  const [adding, setAdding] = useState('12:00');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    api.myReminders().then((r) => { setOn(r.on); setTimes(r.times); setCustom(r.custom); setLateNight(!!r.lateNight); }).catch(() => {}).finally(() => setLoaded(true));
  }, []);
  const save = async (patch: { on?: boolean; times?: string[] | null; lateNight?: boolean }, done: string) => {
    setBusy(true);
    try {
      await api.saveMyReminders(patch);
      if (patch.times !== undefined) {
        const r = await api.myReminders();
        setTimes(r.times); setCustom(r.custom);
      }
      toastSuccess(done);
    } catch (e) { errorToast(e, 'save your reminders'); }
    finally { setBusy(false); }
  };
  const fmt = (t: string) => { const [h, m] = t.split(':').map(Number); return new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); };
  const field: React.CSSProperties = { padding: 8, minHeight: 44, boxSizing: 'border-box', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', fontSize: 14 };
  return (
    <div style={card}>
      <div style={{ ...rowStyle, borderTop: 'none' }}>
        <span>
          <span style={{ display: 'block', fontSize: 14, fontWeight: 700 }}>Study reminders</span>
          <span style={{ display: 'block', fontSize: 12, color: 'var(--text2)', marginTop: 2 }}>
            {pushOn ? 'A short nudge at these times, and at most one follow-up later if you still haven’t studied. Never more than 3 a day, and skipped on days you have already studied.' : 'Turn on push above so reminders can reach this phone.'}
          </span>
        </span>
        <input type="checkbox" className="hit-check" aria-label="Study reminders" checked={on} disabled={busy || !loaded} onChange={(e) => { setOn(e.target.checked); void save({ on: e.target.checked }, e.target.checked ? 'Reminders on.' : 'Reminders off.'); }} />
      </div>
      {on && loaded && (
        <>
          <div style={{ ...rowStyle, justifyContent: 'flex-start', flexWrap: 'wrap', gap: 8 }}>
            {times.map((t) => (
              <span key={t} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 6px 6px 12px', borderRadius: 9999, background: 'var(--u-good-tint)', color: 'var(--u-good)', fontSize: 13, fontWeight: 800 }}>
                {fmt(t)}
                <button className="hit44" aria-label={`Remove ${fmt(t)}`} disabled={busy || times.length <= 1} onClick={() => void save({ times: times.filter((x) => x !== t) }, 'Reminder removed.')} style={{ border: 'none', background: 'none', color: 'inherit', cursor: 'pointer', padding: '0 4px', fontWeight: 800, opacity: times.length <= 1 ? 0.4 : 1 }}>×</button>
              </span>
            ))}
            {!custom && <span style={{ fontSize: 12, color: 'var(--text2)' }}>From your study time</span>}
          </div>
          <div style={rowStyle}>
            <span>
              <span style={{ display: 'block', fontSize: 14, fontWeight: 700 }}>Late-night reminders</span>
              <span style={{ display: 'block', fontSize: 12, color: 'var(--text2)', marginTop: 2 }}>Study reminders between 10 PM and 6 AM. Off unless you turn it on.</span>
            </span>
            <input type="checkbox" className="hit-check" aria-label="Late-night reminders" checked={lateNight} disabled={busy} onChange={(e) => { setLateNight(e.target.checked); void save({ lateNight: e.target.checked }, e.target.checked ? 'Late-night reminders on.' : 'No reminders between 10 PM and 6 AM.'); }} />
          </div>
          <div style={{ ...rowStyle, justifyContent: 'flex-start', flexWrap: 'wrap' }}>
            {times.length < 4 && (
              <>
                <input type="time" aria-label="New reminder time" value={adding} onChange={(e) => setAdding(e.target.value)} style={field} />
                <button className="btn btn--amber btn--sm" disabled={busy || !adding || times.includes(adding)} onClick={() => void save({ times: [...times, adding] }, `Reminder at ${fmt(adding)} added.`)}>Add time</button>
              </>
            )}
            {custom && <button className="btn btn--white btn--sm" disabled={busy} onClick={() => void save({ times: null }, 'Back to your study time.')}>Reset</button>}
            {pushOn && (
              <button className="btn btn--white btn--sm" disabled={busy} onClick={() => { setBusy(true); api.testMyReminder().then((r) => {
                if (r.vapid === false) errorToast(new Error('Phone notifications are not set up on the server yet.'), 'send a test');
                else if (r.sent === 0) errorToast(new Error(r.devices ? 'This phone could not be reached. Turn notifications off and on again here.' : 'This phone is not registered for notifications. Turn them off and on again here.'), 'send a test');
                else toastSuccess('Sent. It should land in a few seconds.');
              }).catch((e) => errorToast(e, 'send a test')).finally(() => setBusy(false)); }}>
                Send me one now
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export function NotificationSettingsRoute() {
  const [pushSt, setPushSt] = useState<PushState>('off');
  const [busy, setBusy] = useState(false);
  const [emails, setEmails] = useState(true);
  const [updates, setUpdates] = useState(true);
  const [quiet, setQuiet] = useState(false);
  const [from, setFrom] = useState('22:00');
  const [to, setTo] = useState('07:00');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!pushSupported()) setPushSt('unsupported');
    else void pushState().then(setPushSt).catch(() => {});
    api.me().then((m) => {
      const p = m.profile;
      setEmails(p?.notify_new_notes !== false);
      setUpdates(p?.email_updates !== false);
      if (p?.quiet_start && p?.quiet_end) { setQuiet(true); setFrom(p.quiet_start); setTo(p.quiet_end); }
    }).catch(() => {}).finally(() => setLoaded(true));
  }, []);

  const save = async (patch: Record<string, unknown>, done: string) => {
    setBusy(true);
    try { await api.updateMe(patch); toastSuccess(done); }
    catch (e) { errorToast(e, 'save that'); }
    finally { setBusy(false); }
  };
  const flipPush = async () => {
    setBusy(true);
    try {
      if (pushSt === 'on') { await disablePush(); setPushSt('off'); }
      else {
        const r = await enablePush();
        if (r.ok) setPushSt('on');
        else { if (r.kind === 'blocked') setPushSt('denied'); errorToast(new Error(r.reason || 'Could not turn on push.'), 'turn on push'); }
      }
    } finally { setBusy(false); }
  };
  const field: React.CSSProperties = { padding: 8, minHeight: 44, boxSizing: 'border-box', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', fontSize: 14 };

  return (
    <div style={{ maxWidth: 'var(--shell, 480px)', margin: '0 auto', padding: '24px 16px 80px' }}>
      <BackButton to="/settings" />
      <h1 style={{ fontFamily: 'var(--fd)', fontWeight: 800, fontSize: 28, marginBottom: 16 }}>Notifications</h1>
      <div style={card}>
        <div style={{ ...rowStyle, borderTop: 'none' }}>
          <span>
            <span style={{ display: 'block', fontSize: 14, fontWeight: 700 }}>Push on this phone</span>
            <span style={{ display: 'block', fontSize: 12, color: 'var(--text2)', marginTop: 2 }}>
              {pushSt === 'unsupported' ? "This browser can't do push. Install the app from the browser menu." : pushSt === 'denied' ? 'Blocked in your phone settings for this site.' : 'New notes, class changes and messages from your class rep.'}
            </span>
          </span>
          <input type="checkbox" className="hit-check" aria-label="Push on this phone" checked={pushSt === 'on'} disabled={busy || pushSt === 'unsupported' || pushSt === 'denied'} onChange={() => void flipPush()} />
        </div>
        <div style={rowStyle}>
          <span>
            <span style={{ display: 'block', fontSize: 14, fontWeight: 700 }}>Email me when new notes land</span>
            <span style={{ display: 'block', fontSize: 12, color: 'var(--text2)', marginTop: 2 }}>For courses you take. Account and security emails always come.</span>
          </span>
          <input type="checkbox" className="hit-check" aria-label="Email me when new notes land" checked={emails} disabled={busy || !loaded} onChange={(e) => { setEmails(e.target.checked); void save({ notifyNewNotes: e.target.checked }, e.target.checked ? 'New-note emails on.' : 'New-note emails off.'); }} />
        </div>
        <div style={rowStyle}>
          <span>
            <span style={{ display: 'block', fontSize: 14, fontWeight: 700 }}>Class updates and a weekly summary by email</span>
            <span style={{ display: 'block', fontSize: 12, color: 'var(--text2)', marginTop: 2 }}>Class cancelled or moved, live wires and your class board, by email only when push can't reach you. Plus one summary a week.</span>
          </span>
          <input type="checkbox" className="hit-check" aria-label="Class updates and a weekly summary by email" checked={updates} disabled={busy || !loaded} onChange={(e) => { setUpdates(e.target.checked); void save({ emailUpdates: e.target.checked }, e.target.checked ? 'Class update emails on.' : 'Class update emails off.'); }} />
        </div>
      </div>

      <RemindersCard pushOn={pushSt === 'on'} />

      <div style={card}>
        <div style={{ ...rowStyle, borderTop: 'none' }}>
          <span>
            <span style={{ display: 'block', fontSize: 14, fontWeight: 700 }}>Quiet hours</span>
            <span style={{ display: 'block', fontSize: 12, color: 'var(--text2)', marginTop: 2 }}>No push in these hours. Everything still waits in Notifications, and a class going live always comes through.</span>
          </span>
          <input type="checkbox" className="hit-check" aria-label="Quiet hours" checked={quiet} disabled={busy || !loaded} onChange={(e) => { setQuiet(e.target.checked); void save(e.target.checked ? { quietStart: from, quietEnd: to } : { quietStart: null, quietEnd: null }, e.target.checked ? `Quiet from ${from} to ${to}.` : 'Quiet hours off.'); }} />
        </div>
        {quiet && (
          <div style={{ ...rowStyle, justifyContent: 'flex-start', flexWrap: 'wrap' }}>
            <label style={{ fontSize: 13, fontWeight: 700 }}>From <input type="time" value={from} onChange={(e) => setFrom(e.target.value)} style={field} /></label>
            <label style={{ fontSize: 13, fontWeight: 700 }}>To <input type="time" value={to} onChange={(e) => setTo(e.target.value)} style={field} /></label>
            <button className="btn btn--amber btn--sm" disabled={busy || from === to} onClick={() => void save({ quietStart: from, quietEnd: to }, `Quiet from ${from} to ${to}.`)}>Save</button>
          </div>
        )}
      </div>
    </div>
  );
}
