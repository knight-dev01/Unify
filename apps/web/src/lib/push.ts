import { api } from './api';

// Web Push (browser push notifications) client. Needs the backend VAPID
// keys (Render) + the public key below, which must MATCH the backend pair.
// Override with VITE_VAPID_PUBLIC_KEY if the backend pair ever rotates.
const FALLBACK_VAPID_PUBLIC_KEY =
  'BHKtPADFVrSJRgZfuvBHtut4FCkj_y_9Y8LPlQ040sv1aiiZdtOc7M7MFlsvnzVparxVVxdh2i42gZlEaAs9OkI';

function vapidPublicKey(): string {
  const env = import.meta.env as Record<string, string | undefined>;
  return env.VITE_VAPID_PUBLIC_KEY || FALLBACK_VAPID_PUBLIC_KEY;
}

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const bytes = window.atob(raw);
  const out = new Uint8Array(new ArrayBuffer(bytes.length));
  for (let i = 0; i < bytes.length; i++) out[i] = bytes.charCodeAt(i);
  return out;
}

export function pushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export type PushState = 'unsupported' | 'denied' | 'on' | 'off';

// Current state: needs an awaited service-worker lookup for 'on'.
export async function pushState(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    return sub ? 'on' : 'off';
  } catch {
    return 'off';
  }
}

// Turned off on purpose in Settings: the app-open sync must not turn it back on.
const OFF_KEY = 'unify.push.off.v1';
function setOff(off: boolean) {
  try {
    if (off) localStorage.setItem(OFF_KEY, '1');
    else localStorage.removeItem(OFF_KEY);
  } catch {
    // private mode
  }
}
function isOff(): boolean {
  try {
    return localStorage.getItem(OFF_KEY) === '1';
  } catch {
    return false;
  }
}

function sameKey(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a) return true; // older browsers don't say; assume it matches
  const x = new Uint8Array(a);
  return x.length === b.length && x.every((v, i) => v === b[i]);
}

// This phone's subscription, made with today's key, saved on the server for
// whoever is signed in. Idempotent (the server upserts on the endpoint).
async function subscribeAndRegister(): Promise<void> {
  const reg = await navigator.serviceWorker.ready;
  const key = urlBase64ToUint8Array(vapidPublicKey());
  let sub = await reg.pushManager.getSubscription();
  // A subscription made with an older key can never receive (the push service
  // answers 403), and subscribe() refuses while it exists.
  if (sub && !sameKey(sub.options?.applicationServerKey, key)) {
    await sub.unsubscribe().catch(() => {});
    sub = null;
  }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const json = sub.toJSON();
  await api.pushSubscribe(sub.endpoint, {
    p256dh: json.keys?.p256dh || '',
    auth: json.keys?.auth || '',
  });
}

// Run on every app open once signed in. The phone could show notifications as
// "On" while the server had no row for it: the first save failed (the server
// was waking up), the row was pruned, the browser replaced the subscription,
// or another account signed in on this phone. Reminders then never came.
let syncedFor = '';
export async function syncPush(userId: string): Promise<void> {
  if (!userId || syncedFor === userId) return;
  if (!pushSupported() || Notification.permission !== 'granted' || isOff()) return;
  syncedFor = userId;
  try {
    await subscribeAndRegister();
  } catch {
    syncedFor = ''; // try again on the next open
  }
}

// Enable: permission prompt -> subscribe -> register with backend.
export type EnableResult = { ok: boolean; reason?: string; kind?: 'blocked' | 'unsupported' | 'dismissed' | 'failed' };
export async function enablePush(): Promise<EnableResult> {
  if (!pushSupported()) return { ok: false, kind: 'unsupported', reason: 'This browser cannot do push notifications.' };
  try {
    // Older Safari only supports the callback form; this handles both.
    const perm: NotificationPermission = await new Promise((resolve) => {
      let done = false;
      const finish = (p: NotificationPermission) => {
        if (!done) {
          done = true;
          resolve(p);
        }
      };
      try {
        const r = Notification.requestPermission(finish) as Promise<NotificationPermission> | undefined;
        if (r && typeof r.then === 'function') r.then(finish, () => finish('default'));
      } catch {
        finish(Notification.permission);
      }
    });
    if (perm === 'denied') return { ok: false, kind: 'blocked', reason: 'Notifications are blocked for this site.' };
    if (perm !== 'granted') return { ok: false, kind: 'dismissed', reason: 'The permission box was closed.' };
    setOff(false);
    await subscribeAndRegister();
    return { ok: true };
  } catch (err) {
    return { ok: false, kind: 'failed', reason: err instanceof Error ? err.message : 'Subscribe failed.' };
  }
}

// Disable: unsubscribe locally + drop the server row.
export async function disablePush(): Promise<void> {
  setOff(true);
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    const endpoint = sub?.endpoint;
    if (sub) await sub.unsubscribe().catch(() => {});
    await api.pushUnsubscribe(endpoint || undefined).catch(() => {});
  } catch {
    // best-effort — the toggle still flips
  }
}

