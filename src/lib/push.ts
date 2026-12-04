import { supabase } from './supabase';

/** Web Push: this phone gets the notification even when the app is closed. */
export const pushSupported = (): boolean => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const pushPermission = (): NotificationPermission | 'unsupported' => (pushSupported() ? Notification.permission : 'unsupported');

function key(b64: string): Uint8Array {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4), raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** asks permission, subscribes this browser and returns the subscription keys (throws push_unsupported / push_denied / push_unavailable) */
async function subscribe(): Promise<{ endpoint: string; p256dh: string; auth: string }> {
  if (!pushSupported()) throw new Error('push_unsupported');
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('push_denied');
  const { data: pub, error } = await supabase.rpc('push_public_key');
  if (error) throw error;
  if (!pub) throw new Error('push_unavailable');
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key(pub as string) as BufferSource }));
  const j = sub.toJSON();
  if (!j.endpoint || !j.keys?.p256dh || !j.keys?.auth) throw new Error('push_unavailable');
  return { endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth };
}

/** signed-in user (business team or platform admin) */
export async function enablePush(): Promise<void> {
  const s = await subscribe();
  const { error } = await supabase.rpc('push_subscribe', { p_endpoint: s.endpoint, p_p256dh: s.p256dh, p_auth: s.auth });
  if (error) throw error;
}

/** a client on their personal link page (no account) */
export async function enablePortalPush(token: string): Promise<void> {
  const s = await subscribe();
  const { error } = await supabase.rpc('portal_push_subscribe', { p_token: token, p_endpoint: s.endpoint, p_p256dh: s.p256dh, p_auth: s.auth, p_open_url: location.href.slice(0, 300) });
  if (error) throw error;
}

/** this phone already receives notifications? */
export async function pushActive(): Promise<boolean> {
  if (!pushSupported() || Notification.permission !== 'granted') return false;
  const reg = await navigator.serviceWorker.getRegistration();
  return !!(await reg?.pushManager.getSubscription());
}

/** stop on this phone (sign-out): the server forgets this endpoint */
export async function disablePush(): Promise<void> {
  if (!pushSupported()) return;
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await supabase.rpc('push_unsubscribe', { p_endpoint: sub.endpoint });
  await sub.unsubscribe();
}
