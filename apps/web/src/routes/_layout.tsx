import PushHelp from '../components/PushHelp';
import { appPath, OPEN_FROM_PUSH } from '../lib/openLink';
import type { GuideKind } from '../lib/pushHelp';
import { useEffect, useState } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { LayoutDashboard, CalendarDays, ClipboardCheck, User, PenTool, Bell, Users, Menu } from 'lucide-react';
import { supabaseBrowser } from '../lib/supabase';
import { pushSupported, enablePush, syncPush } from '../lib/push';
import ConfirmModal from '../components/ConfirmModal';
import Wordmark from '../components/Wordmark';
import GetSetUp from '../components/GetSetUp';
import { api, NOTIFS_CHANGED, type Profile } from '../lib/api';
import { PICTURE_EVENT, resolvePicture } from '../lib/picture';
import { recordNav } from '../lib/navHistory';
import { ROLE_EVENT } from '../lib/joinIntent';
import { armSpokenWelcome } from '../lib/welcomeVoice';
import { rememberLastName } from '../lib/lastName';
import { useFocusMode } from '../lib/focus';
import { useImmersiveRequested } from '../lib/immersive';
import OfflineBanner from '../components/OfflineBanner';

type Tab = {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  match: string[];
  external?: boolean;
};

import { GROUPS as ADMIN_GROUPS } from '../lib/adminNav';

const STUDENT_TABS: Tab[] = [
  // Review: the menu is Home · Timetable · Class · Me; courses open from the course cards on Home.
  { to: '/home', label: 'Home', icon: LayoutDashboard, match: ['/home', '/courses', '/learn', '/course', '/streak', '/revision'] },
  { to: '/timetable', label: 'Timetable', icon: CalendarDays, match: ['/timetable'] },
  { to: '/class', label: 'Class', icon: Users, match: ['/class', '/hoc', '/attendance/my', '/attendance/pass', '/class-list'] },
  { to: '/me', label: 'Me', icon: User, match: ['/me'] },
];

const AUTHOR_TABS: Tab[] = [
  { to: '/home', label: 'Home', icon: LayoutDashboard, match: ['/home', '/browse', '/my-classes', '/course', '/learn'] },
  { to: '/studio', label: 'Studio', icon: PenTool, match: ['/studio'] },
  { to: '/me', label: 'Me', icon: User, match: ['/me'] },
];

// Lecturers: Home · Timetable · Classroom · Me (decided 13 Nov). Home is the
// design L07 view, Classroom the former Classroom page plus Send a PDF. No
// Studio: lecturers don't publish notes.
const LECTURER_TABS: Tab[] = [
  { to: '/home', label: 'Home', icon: LayoutDashboard, match: ['/home', '/course', '/learn'] },
  { to: '/timetable', label: 'Timetable', icon: CalendarDays, match: ['/timetable', '/my-classes'] },
  { to: '/lecturer', label: 'Classroom', icon: ClipboardCheck, match: ['/lecturer', '/attendance', '/browse', '/content-reports', '/messages', '/studio'] },
  { to: '/me', label: 'Me', icon: User, match: ['/me'] },
];

// Admin role: manage, never learn. No Learn tab — the admin reads
// everything through All content; learning paths are students-only.
// /browse + /classes light the Studio tab (the working area).
const ADMIN_TABS: Tab[] = [
  { to: '/admin', label: 'Home', icon: LayoutDashboard, match: ['/admin', '/home', '/browse', '/my-classes', '/course', '/learn'] },
  { to: '/studio', label: 'Studio', icon: PenTool, match: ['/studio'] },
  { to: '/me', label: 'Me', icon: User, match: ['/me'] },
];

// Review 4: bars that sit on the tab bar (Ask your class rep) read its real
// height from --nav-h, so they touch it on every phone (safe area included).
let navObserver: ResizeObserver | null = null;
const trackNavHeight = (el: HTMLElement | null) => {
  navObserver?.disconnect();
  navObserver = null;
  const root = document.documentElement.style;
  if (!el) { root.setProperty('--nav-h', '0px'); return; }
  const set = () => root.setProperty('--nav-h', `${el.offsetHeight}px`);
  set();
  if (typeof ResizeObserver !== 'undefined') { navObserver = new ResizeObserver(set); navObserver.observe(el); }
};

export default function Layout() {
  // Tri-state: null = session not yet resolved. The header auth slot and
  // nav render neutral placeholders until then, so a signed-in user never
  // flashes the logged-out "Sign in" chrome after login.
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [initial, setInitial] = useState('');
  const [avatar, setAvatar] = useState('');
  const [role, setRole] = useState<string | null>(null);
  // Role starts unknown: while authed-but-unknown the nav renders skeleton
  // placeholders so authors/admins never flash the student tabs first.
  const [roleLoaded, setRoleLoaded] = useState(false);
  // Review 4: signed up from the lecturer link and not approved yet: no tabs,
  // and only Home (the waiting screen), Me, Settings and the bell open.
  const [pendingLecturer, setPendingLecturer] = useState(false);
  const [roleCheck, setRoleCheck] = useState(0);
  useEffect(() => {
    const again = () => setRoleCheck((n) => n + 1);
    window.addEventListener(ROLE_EVENT, again);
    return () => window.removeEventListener(ROLE_EVENT, again);
  }, []);
  // Skeleton count follows the last-known role on THIS device (authors and
  // admins get 3 pills, everyone else 4) so the loader matches the real nav.
  const [skelCount] = useState(() => {
    try {
      const r = localStorage.getItem('unify.role.v1');
      return r === 'lecturer' || r === 'contributor' || r === 'admin' ? 3 : 4;
    } catch {
      return 4;
    }
  });
  const [unread, setUnread] = useState(0);
  const [isDesktop, setIsDesktop] = useState(false);
  const { pathname, key: locKey } = useLocation();
  // Focus (reading) mode: the note reader owns the whole screen — both
  // chrome bars stay out of the way (mobile included). The flag persists
  // per device, but the bars are only hidden ON note readers: the rest of
  // the app always renders normally, so focus never leaks elsewhere.
  const focus = useFocusMode();
  const focusOnReader = focus && /^\/learn\/[^/]+\/week\/\d+/.test(pathname);
  // Immersive screens own the whole viewport: no header, no bottom bar on
  // phones, no sidebar on desktop. Today that is the note reader in focus mode
  // and any chat screen.
  // Studio's notes and assessment pages ask for it too (lib/immersive.ts).
  const requested = useImmersiveRequested();
  const immersive = focusOnReader || requested || /^\/chat(\/|$)/.test(pathname);
  // Term of the Day has its own on-screen keyboard at the bottom: the tab bar
  // would sit on top of it (Enter and Delete), so it's hidden there.
  const keyboardGame = /^\/games\/daily(\/|$)/.test(pathname);
  const navigate = useNavigate();
  // Return memory for every Back button (pathname only — tab switches
  // don't pollute the trail).
  useEffect(() => {
    recordNav(pathname);
  }, [pathname, locKey]);
  // Push permission prompt: once per device per 7 days, only while the
  // browser permission is still undecided. Profile toggle covers the rest.
  const [pushPrompt, setPushPrompt] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  // Desktop nav auto-collapse: 10s without pointer/keyboard activity hides
  // the bar to a sliver; hovering the sliver brings it back. Touch devices
  // and phones never collapse (no hover to resurface with).
  const [navHidden, setNavHidden] = useState(false);

  useEffect(() => {
    let mq: MediaQueryList | null = null;
    try {
      mq = window.matchMedia('(hover: hover) and (min-width: 768px)');
    } catch {
      return;
    }
    if (!mq) return;
    let timer = 0;
    const arm = () => {
      window.clearTimeout(timer);
      setNavHidden(false);
      timer = window.setTimeout(() => setNavHidden(true), 10000);
    };
    const onActivity = () => {
      if (mq && mq.matches) arm();
      else {
        window.clearTimeout(timer);
        setNavHidden(false);
      }
    };
    const onMode = () => onActivity();
    arm();
    window.addEventListener('pointerdown', onActivity);
    window.addEventListener('keydown', onActivity);
    window.addEventListener('wheel', onActivity, { passive: true });
    if (mq.addEventListener) mq.addEventListener('change', onMode);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', onActivity);
      window.removeEventListener('keydown', onActivity);
      window.removeEventListener('wheel', onActivity);
      if (mq && mq.removeEventListener) mq.removeEventListener('change', onMode);
    };
  }, []);

  useEffect(() => {
    const check = () => setIsDesktop(window.innerWidth >= 1024);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);
  // Shown once when the browser reports "denied" — the fix lives in
  // browser settings, so plain retry would just fail again.
  const [pushGuideKind, setPushGuideKind] = useState<GuideKind | null>(null);

  const dismissPushPrompt = () => {
    setPushPrompt(false);
    try {
      localStorage.setItem('unify.pushprompt.v1', String(Date.now()));
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (!authed) return;
    try {
      if (!pushSupported() || Notification.permission !== 'default') return;
      const last = Number(localStorage.getItem('unify.pushprompt.v1') || 0);
      if (last && Date.now() - last < 7 * 86400000) return;
    } catch {
      return;
    }
    // Let the app settle first — never on the first paint.
    const t = setTimeout(() => setPushPrompt(true), 3000);
    return () => clearTimeout(t);
  }, [authed]);

  const acceptPush = async () => {
    setPushBusy(true);
    try {
      const res = await enablePush();
      if (!res.ok) setPushGuideKind(res.kind ?? 'failed');
    } finally {
      setPushBusy(false);
      dismissPushPrompt();
    }
  };

  useEffect(() => {
    const sb = supabaseBrowser();
    if (!sb) return;
    sb.auth.getSession().then(({ data }) => {
      setAuthed(!!data.session);
      setInitial((data.session?.user.email || '').charAt(0).toUpperCase());
      // Make sure the server can reach this phone (lib/push.ts syncPush).
      if (data.session) void syncPush(data.session.user.id);
    });
    const { data: sub } = sb.auth.onAuthStateChange((_event, session) => {
      setAuthed(!!session);
      setInitial((session?.user.email || '').charAt(0).toUpperCase());
      if (session) void syncPush(session.user.id);
    });
    return () => {
      sub.subscription.unsubscribe();
    };
  }, []);

  // Live picture refresh: an upload or a new Box Boy broadcasts so the header
  // chip updates without a reload (the URL itself cache-busts server-side).
  const [picProfile, setPicProfile] = useState<Pick<Profile, 'avatar_url' | 'box_boy_persona'> | null>(null);
  useEffect(() => {
    const onAvatar = (e: Event) => {
      const url = (e as CustomEvent<string>).detail || '';
      setAvatar(url);
      setPicProfile((p) => ({ ...(p || {}), avatar_url: url }));
    };
    const refresh = () => {
      api.me().then((m) => {
        setAvatar(m.avatar || '');
        setPicProfile({ avatar_url: m.profile?.avatar_url, box_boy_persona: m.profile?.box_boy_persona });
      }).catch(() => {});
    };
    window.addEventListener('unify:avatar', onAvatar);
    window.addEventListener(PICTURE_EVENT, refresh);
    return () => {
      window.removeEventListener('unify:avatar', onAvatar);
      window.removeEventListener(PICTURE_EVENT, refresh);
    };
  }, []);

  useEffect(() => {
    if (!authed) {
      setRole(null);
      setAvatar('');
      setRoleLoaded(false);
      setUnread(0);
      return;
    }
    setRoleLoaded(false);
    api
      .me()
      .then((me) => {
        const r = me.profile?.role || 'student';
        setRole(r);
        setPendingLecturer(me.pendingRole === 'lecturer' && r === 'student');
        setAvatar(me.avatar || '');
        setPicProfile({ avatar_url: me.profile?.avatar_url, box_boy_persona: me.profile?.box_boy_persona });
        // Spoken welcome (opt-in in Settings): speaks on the first tap, once a day.
        armSpokenWelcome(me.profile ?? null);
        rememberLastName(me.profile?.first_name);
        try {
          localStorage.setItem('unify.role.v1', r);
        } catch {
          // hint only — skeleton falls back to 4
        }
        setRoleLoaded(true);
      })
      .catch(() => {
        // Profile check flaked: fall back to student tabs rather than
        // hanging on skeletons (fail-open, same as content gates).
        setRoleLoaded(true);
      });
  }, [authed, roleCheck]);
  useEffect(() => {
    if (!pendingLecturer) return;
    const open = ['/home', '/me', '/settings', '/notifications', '/report-bug'];
    if (!open.some((p) => pathname === p || pathname.startsWith(p + '/'))) navigate('/home', { replace: true });
  }, [pendingLecturer, pathname, navigate]);

  // Bell badge: push-driven (SW postMessage on every push) with a slow
  // 5-minute fallback poll + refresh on navigation and tab refocus. The old
  // 30s poll per open tab is gone — at pilot scale it was pure waste.
  useEffect(() => {
    if (!authed) return;
    let cancelled = false;
    const load = () => {
      api
        .notifications(1)
        .then((res) => {
          if (cancelled) return;
          const n = res.unread || 0;
          setUnread(n);
          // Installed app: unread count on the home-screen icon (where supported).
          try {
            const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
            if (n > 0) void nav.setAppBadge?.(n).catch(() => {});
            else void nav.clearAppBadge?.().catch(() => {});
          } catch {
            // badges unsupported
          }
        })
        .catch(() => {});
    };
    load();
    const t = setInterval(load, 300000);
    const onPush = (e: MessageEvent) => {
      const d = (e && e.data) as { type?: string; url?: string } | undefined;
      if (d?.type === 'unify-notif') load();
      // A notification was tapped while the app was open: go to its page.
      if (d?.type === OPEN_FROM_PUSH && d.url) {
        const to = appPath(d.url);
        if ('path' in to) navigate(to.path);
        else window.open(to.href, '_blank', 'noopener');
        load();
      }
    };
    const onFocus = () => load();
    // Phones reopening the installed app fire visibilitychange, not always focus.
    const onVisible = () => {
      if (!document.hidden) load();
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onFocus);
    window.addEventListener(NOTIFS_CHANGED, onFocus);
    document.addEventListener('visibilitychange', onVisible);
    try {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.addEventListener('message', onPush as EventListener);
      }
    } catch {
      // message events unsupported — poll + focus carry the badge
    }
    return () => {
      cancelled = true;
      clearInterval(t);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onFocus);
      window.removeEventListener(NOTIFS_CHANGED, onFocus);
      document.removeEventListener('visibilitychange', onVisible);
      try {
        if ('serviceWorker' in navigator) {
          navigator.serviceWorker.removeEventListener('message', onPush as EventListener);
        }
      } catch {
        // ignore
      }
    };
  }, [authed, pathname]);

  const isAuthor = role === 'lecturer' || role === 'contributor';
  const tabs: Tab[] = role === 'lecturer' ? LECTURER_TABS : isAuthor ? AUTHOR_TABS : role === 'admin' ? ADMIN_TABS : STUDENT_TABS;
  useEffect(() => {
    const on = isDesktop && authed === true && !immersive;
    document.documentElement.dataset.rail = on ? '1' : '';
    return () => { document.documentElement.dataset.rail = ''; };
  }, [isDesktop, authed, immersive]);
  const pic = resolvePicture(picProfile, avatar);
  const showSkeletonNav = authed === null || (authed && !roleLoaded);

  return (
    <div style={{ fontFamily: 'var(--font-body)' }}>
      {!immersive && !(isDesktop && authed) && (
      <header className="app-head" style={{ display: 'flex', gap: 12, padding: '0 16px', minHeight: 64, boxSizing: 'border-box', borderBottom: '1px solid var(--border)', position: 'sticky', top: 0, background: 'var(--surface)', zIndex: 10, alignItems: 'center' }}>
        {role === 'admin' && pathname.startsWith('/admin') && (
          <button
            type="button"
            aria-label="Admin sections"
            onClick={() => window.dispatchEvent(new Event('unify:admin-menu'))}
            style={{ width: 36, height: 36, marginRight: -4, borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 }}
          >
            <Menu size={18} />
          </button>
        )}
        <Link to="/home" className="app-head-brand" style={{ textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }} aria-label="Unify Learn home">
          <img src="/icons/v5/icon-192.png" alt="" width={40} height={40} style={{ borderRadius: 12, display: 'block', flexShrink: 0 }} />
          <Wordmark size={24} />
        </Link>
        <span style={{ flex: 1 }} />
        {authed === null ? (
          <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span className="skel" style={{ width: 44, height: 44, borderRadius: 9999 }} />
            <span className="skel" style={{ width: 44, height: 44, borderRadius: 9999 }} />
          </span>
        ) : authed ? (
          <>
            <Link
              to="/notifications"
              aria-label="Notifications"
              style={{ position: 'relative', width: 44, height: 44, flexShrink: 0, borderRadius: 9999, background: 'var(--u-good-tint)', color: 'var(--text)', display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none' }}
            >
              <Bell size={20} />
              {unread > 0 && (
                <span style={{ position: 'absolute', top: -4, right: -4, minWidth: 18, height: 18, borderRadius: 9999, background: '#dc2626', color: '#fff', fontSize: 10, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 4px' }}>
                  {unread > 99 ? '99+' : unread}
                </span>
              )}
            </Link>
            <Link
              to="/me"
              aria-label="Profile"
            style={{
              width: 44,
              height: 44,
              borderRadius: 9999,
              background: pic.src ? 'transparent' : 'var(--u-amber)',
              color: 'var(--u-black)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 800,
              fontSize: 18,
              textDecoration: 'none',
              overflow: 'hidden',
              flexShrink: 0,
            }}
          >
            {pic.src ? <img src={pic.src} alt="" style={{ width: 44, height: 44, objectFit: 'cover' }} /> : (initial || 'U')}
          </Link>
          </>
        ) : (
          <Link
            to="/auth"
            style={{
              fontSize: 12,
              fontWeight: 800,
              textDecoration: 'none',
              color: 'var(--u-black)',
              background: 'var(--u-amber)',
              borderBottom: '3px solid #c69a1a',
              padding: '8px 16px',
              borderRadius: 9999,
            }}
          >
            Sign in
          </Link>
        )}
      </header>
      )}
      <OfflineBanner />
      {authed === true && !immersive && <GetSetUp />}
      {/* Content column. Reader zoom is NOT applied here: it targets only
          the note body (.reader-zoom in learn/week.tsx), desktop only. */}
      <div style={{ display: isDesktop ? 'flex' : 'block', alignItems: 'flex-start', minHeight: isDesktop ? 'calc(calc(100vh / var(--ui-scale, 1)) - 56px)' : 'auto' }}>
        {isDesktop && authed && !immersive && !pendingLecturer && (
          <aside className="side-pills" aria-label="Main">
            {/* Collapsed icon rail; opens on hover or keyboard focus, closes when left. */}
            <div className="side-rail">
              <Link to="/home" className="side-logo" aria-label="Unify Learn home">
                <span className="side-mark">U</span>
                <span className="side-label side-brand"><Wordmark size={18} /></span>
              </Link>
              {showSkeletonNav
                ? Array.from({ length: skelCount }).map((_, i) => (
                    <div key={i} className="side-pill"><div className="skel" style={{ width: 24, height: 24, borderRadius: 6 }} /></div>
                  ))
                : role === 'admin'
                ? (
                  <>
                    {ADMIN_GROUPS.map((g) => (
                      <div key={g.label || 'top'} className="side-group">
                        {g.label && <div className="side-grouplabel">{g.label}</div>}
                        {g.items.map((it) => {
                          const to = it.id === 'overview' ? '/admin' : '/admin/' + it.id;
                          const active = it.id === 'overview' ? (pathname === '/admin' || pathname === '/home') : pathname === to;
                          const Icon = it.icon;
                          return (
                            <Link key={it.id} to={to} className={'side-pill' + (active ? ' is-active' : '')} aria-current={active ? 'page' : undefined} aria-label={it.title}>
                              <span className="side-ico"><Icon size={20} /></span>
                              <span className="side-label">{it.id === 'overview' ? 'Home' : it.title}</span>
                            </Link>
                          );
                        })}
                      </div>
                    ))}
                    <div className="side-group">
                      <div className="side-grouplabel">Create</div>
                      <Link to="/studio" className={'side-pill' + (pathname.startsWith('/studio') ? ' is-active' : '')} aria-label="Studio">
                        <span className="side-ico"><PenTool size={20} /></span>
                        <span className="side-label">Studio</span>
                      </Link>
                    </div>
                  </>
                )
                : tabs.filter((t) => t.to !== '/me').map((t) => {
                    const active = t.match.some((m) => pathname === m || pathname.startsWith(m + '/'));
                    const Icon = t.icon;
                    return (
                      <Link key={t.to} to={t.to} className={`side-pill${active ? ' is-active' : ''}`} aria-current={active ? 'page' : undefined} aria-label={t.label}>
                        <span className="side-ico"><Icon size={22} /></span>
                        <span className="side-label">{t.label}</span>
                      </Link>
                    );
                  })}
              <span className="side-spacer" />
              <Link to="/notifications" className="side-pill" aria-label="Notifications">
                <span className="side-ico">
                  <Bell size={20} />
                  {unread > 0 && <span className="side-badge">{unread > 9 ? '9+' : unread}</span>}
                </span>
                <span className="side-label">Notifications</span>
              </Link>
              <Link to="/me" className={'side-pill side-me' + (pathname === '/me' || pathname.startsWith('/me/') ? ' is-active' : '')} aria-current={pathname === '/me' ? 'page' : undefined} aria-label="Me">
                <span className="side-ico side-avatar">{pic.src ? <img src={pic.src} alt="" /> : (initial || 'U')}</span>
                <span className="side-label">Me</span>
              </Link>
            </div>
          </aside>
        )}
        <main id="unify-content" style={{ flex: 1, minWidth: 0 }}>
          <div key={pathname} className="page-enter">
            <Outlet />
          </div>
        </main>
      </div>
      {!immersive && !keyboardGame && !isDesktop && !pendingLecturer && (
      <nav ref={trackNavHeight} className="bottomnav" onMouseEnter={() => setNavHidden(false)} style={{ zIndex: 50, position: 'fixed', bottom: 0, left: '50%', transform: `translateX(-50%)${navHidden ? ' translateY(calc(100% - 14px))' : ''}`, transition: 'transform .3s ease', width: '100%', maxWidth: 'var(--shell, 480px)', display: 'flex', gap: 8, minHeight: 56, boxSizing: 'border-box', background: 'var(--surface)', borderTop: '1px solid var(--border)', padding: '4px 8px calc(4px + env(safe-area-inset-bottom))' }}>
        {showSkeletonNav
          ? Array.from({ length: skelCount }).map((_, i) => (
              <div key={i} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                <div className="skel" style={{ width: 20, height: 20, borderRadius: 6 }} />
                <div className="skel" style={{ width: 44, height: 10, borderRadius: 5 }} />
              </div>
            ))
          : tabs.map((t) => {
          const active = t.match.some((m) => pathname === m || pathname.startsWith(m + '/'));
          const Icon = t.icon;
          // Brand-kit active state: the lit tab sits in a green-tint pill.
          const style = {
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 2,
            // Bug handoff (26 Dec): a 56 px bar (49 px on a 360 px phone),
            // 20 px icons, 11 px labels; each tab fills the bar's full height.
            minHeight: 48,
            alignSelf: 'stretch',
            textDecoration: 'none',
            color: active ? 'var(--text)' : 'var(--text2)',
            background: active ? 'var(--green-bg)' : 'transparent',
            borderRadius: 24,
            fontSize: 11,
            lineHeight: '14px',
            fontWeight: 700,
          } as const;
          return t.external ? (
            <a key={t.to} href={t.to} target="_blank" rel="noreferrer" style={style}>
              <Icon size={20} strokeWidth={1.75} />
              {t.label}
            </a>
          ) : (
            <Link key={t.to} to={t.to} style={style} aria-current={active ? "page" : undefined}>
              <Icon size={20} strokeWidth={1.75} />
              {t.label}
            </Link>
          );
          })}
      </nav>
      )}
      {pushPrompt && (
        <ConfirmModal
          title="Get nudged for new notes?"
          body="Unify Learn can buzz this device the moment your authors publish — weeks, announcements and role updates, even with the app closed. You can switch it off anytime in Profile."
          confirmLabel="Allow"
          cancelLabel="Not now"
          tone="go"
          icon="bell"
          busy={pushBusy}
          onConfirm={() => void acceptPush()}
          onCancel={dismissPushPrompt}
        />
      )}
      {pushGuideKind && <PushHelp kind={pushGuideKind} onClose={() => setPushGuideKind(null)} />}
    </div>
  );
}

