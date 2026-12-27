import { startAutoUpdate } from './lib/autoUpdate';
import { startVitals } from './lib/vitals';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import './styles/redesign/index.css';
import './styles/studio-min.css';
import './styles/redesign/boxboy-motion.css';
import './styles/redesign/motion.css';
import './styles/redesign/african.css';
import './styles/redesign/games.css';
import './styles/note-page.css';
import { warmupApi } from './lib/api';
import { bootTheme } from './hooks/useTheme';
import { startUiScale } from './lib/uiScale';
import { log } from './lib/log';

bootTheme();
startUiScale();

// Sentry (free tier): render-crash + failed-request visibility. Env-gated
// (VITE_SENTRY_DSN) — unset means local-only console logging. Loaded from
// the pinned Sentry CDN at runtime (no npm dep, zero bundle cost when off).
declare global {
  interface Window {
    Sentry?: { init: (opts: Record<string, unknown>) => void; captureException: (e: unknown, ctx?: unknown) => void };
  }
}
try {
  const dsn = (import.meta.env.VITE_SENTRY_DSN as string | undefined) || '';
  if (dsn && typeof document !== 'undefined') {
    const s = document.createElement('script');
    s.src = 'https://browser.sentry-cdn.com/11.4.0/bundle.min.js';
    s.crossOrigin = 'anonymous';
    s.onload = () => {
      try {
        window.Sentry?.init({ dsn, tracesSampleRate: 0.1 });
      } catch {
        // ignore — app runs without reporting
      }
    };
    s.onerror = () => {};
    document.head.appendChild(s);
  }
} catch {
  // ignore
}

// Offline support: cache shell + readable content (see public/sw.js).
startAutoUpdate();

// Offline-first: flush any writes banked while offline (progress, quiz
// results, bookmarks) on boot and every reconnect. Never blocks render.
import('./lib/offline').then(({ flushQueue }) => {
  flushQueue().catch(() => {});
  window.addEventListener('online', () => flushQueue().catch(() => {}));
}).catch(() => {});

warmupApi();
// Boot inventory: which connections exist (names only, never values).
// If supabaseUrl/Key is false here, sign-in cannot even attempt —
// that alone explains an empty Network tab beyond the warmup ping.
const _env = import.meta.env as unknown as Record<string, string | undefined>;
const _pick = (...keys: string[]) => keys.map((k) => _env[k]).find(Boolean);
log.info('boot', 'env', {
  supabaseUrl: _pick('VITE_SUPABASE_URL', 'SUPABASE_URL') ? 'env' : 'fallback',
  supabaseKey: _pick(
    'VITE_SUPABASE_ANON_KEY',
    'VITE_SUPABASE_PUBLISHABLE_KEY',
    'SUPABASE_ANON_KEY',
    'SUPABASE_PUBLISHABLE_KEY'
  )
    ? 'env'
    : 'fallback',
  apiUrl: _pick('VITE_API_URL', 'API_URL') ? 'env' : 'fallback',
  backend: (_pick('VITE_USE_BACKEND', 'USE_BACKEND') ?? '1') === '1',
});

startVitals();
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

