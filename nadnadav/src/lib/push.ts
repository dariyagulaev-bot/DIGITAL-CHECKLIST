import { getSession } from '../data/session';
import { serverApi } from '../data/sync';

/** Lock-screen notifications (Web Push). Works on Android, and on iPhone from the home-screen icon (iOS 16.4+). */

export function pushSupport(): { ok: boolean; reason?: string } {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone;
  if (ios && !standalone) return { ok: false, reason: 'ב-iPhone התראות עובדות רק אחרי ״הוספה למסך הבית״ ופתיחה מהאייקון (iOS 16.4 ומעלה).' };
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return { ok: false, reason: 'הדפדפן הזה לא תומך בהתראות Push.' };
  return { ok: true };
}

function keyBytes(b64u: string) {
  const p = b64u.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64u.length + 3) % 4);
  return Uint8Array.from(atob(p), c => c.charCodeAt(0));
}

export async function pushState(): Promise<'on' | 'off' | 'denied' | 'unsupported'> {
  if (!pushSupport().ok) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub && localStorage.getItem('nadnadav.push') === getSession()?.hid ? 'on' : 'off';
}

/** Must run from a tap (iOS asks for permission only on a user gesture). */
export async function enablePush(): Promise<void> {
  const s = pushSupport();
  if (!s.ok) throw new Error(s.reason);
  if (!getSession()?.server) throw new Error('צריך קודם להגדיר שרת סנכרון.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('ההרשאה להתראות לא ניתנה. אפשר לאשר בהגדרות הטלפון ← התראות ← נדנדב.');
  const { key } = await serverApi('/vapid');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub) {
    const cur = sub.options.applicationServerKey;
    if (!cur || new Uint8Array(cur).join() !== keyBytes(key).join()) { await sub.unsubscribe(); sub = null; }
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
  await serverApi('/push', { method: 'PUT', body: JSON.stringify({ subscription: sub.toJSON() }) });
  localStorage.setItem('nadnadav.push', getSession()!.hid);
}

/** Re-send the subscription (browsers rotate them). Quiet. */
export async function refreshPush() {
  try {
    if ((await pushState()) !== 'on') return;
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) await serverApi('/push', { method: 'PUT', body: JSON.stringify({ subscription: sub.toJSON() }) });
  } catch { /* offline */ }
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    try { await serverApi('/push', { method: 'DELETE', body: JSON.stringify({ endpoint: sub.endpoint }) }); } catch { /* the server drops it when push fails */ }
    await sub.unsubscribe();
  }
  localStorage.removeItem('nadnadav.push');
}

export async function testPush(): Promise<void> {
  const r = await serverApi('/push/test', { method: 'POST' });
  if (!r.sent) throw new Error('השרת לא הצליח לשלוח לטלפון הזה. נסו לכבות ולהפעיל מחדש.');
}
