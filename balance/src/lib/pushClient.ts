import { db } from '../data/db';
import type { PushSettings } from '../data/types';
import { buildPushConfig, defaultPush, mealSkipKeys } from '../domain/push';
import { dayKey } from './dates';

/**
 * Lock-screen notifications (Web Push). The push server only stores this device's push address,
 * time zone and reminder times. Everything else stays on the device.
 */

export const DEFAULT_PUSH_SERVER = (import.meta.env.VITE_PUSH_SERVER ?? '').replace(/\/$/, '');

export function pushSupport(): { ok: boolean; reason?: string } {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone;
  if (ios && !standalone) return { ok: false, reason: 'ב־iPhone התראות למסך הנעילה עובדות רק אחרי הוספה למסך הבית, ופתיחה מהאייקון (iOS 16.4 ומעלה).' };
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window))
    return { ok: false, reason: ios ? 'צריך iOS 16.4 ומעלה, ולפתוח את האפליקציה מהאייקון במסך הבית.' : 'הדפדפן הזה לא תומך בהתראות Push.' };
  return { ok: true };
}

async function current(): Promise<PushSettings> {
  const s = await db.settings.get('app');
  return { ...defaultPush(DEFAULT_PUSH_SERVER), ...(s?.push ?? {}) };
}

async function patch(p: Partial<PushSettings>) {
  const s = await db.settings.get('app');
  if (s) await db.settings.update('app', { push: { ...(await current()), ...p } });
}

function randomId() {
  const a = new Uint8Array(24);
  crypto.getRandomValues(a);
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function keyBytes(b64u: string) {
  const p = b64u.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64u.length + 3) % 4);
  return Uint8Array.from(atob(p), c => c.charCodeAt(0));
}

async function api(server: string, path: string, method: string, body?: unknown) {
  const res = await fetch(server + path, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  if (!res.ok) throw new Error(`השרת החזיר ${res.status}`);
  return res.json();
}

/** Must be called from a tap (iOS requires a user gesture for the permission prompt). */
export async function enablePush(server: string): Promise<void> {
  const support = pushSupport();
  if (!support.ok) throw new Error(support.reason);
  if (!server) throw new Error('עוד לא הוגדר שרת התראות.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('ההרשאה להתראות לא ניתנה. אפשר לאשר בהגדרות הטלפון ← התראות ← BALANCE.');
  const { key } = await api(server, '/vapid-public-key', 'GET');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub) {
    const cur = sub.options.applicationServerKey;
    const same = cur && new Uint8Array(cur).join() === keyBytes(key).join();
    if (!same) { await sub.unsubscribe(); sub = null; }
  }
  try {
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
  } catch (e) {
    throw new Error(`ההרשמה להתראות נכשלה במכשיר הזה (${(e as Error).message}). נסי שוב, או בדקי בהגדרות הטלפון שההתראות של BALANCE מותרות.`);
  }
  const p = await current();
  await patch({ enabled: true, server, id: p.id || randomId(), error: undefined });
  await syncPush();
}

export async function syncPush(): Promise<void> {
  const p = await current();
  if (!p.enabled || !p.server || !p.id) return;
  const [s, profile] = await Promise.all([db.settings.get('app'), db.profile.get('me')]);
  if (!s || !profile) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (!sub) { await patch({ enabled: false, error: 'ההרשמה להתראות בוטלה במכשיר. אפשר להפעיל מחדש.' }); return; }
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Jerusalem';
    await api(p.server, `/sub/${p.id}`, 'PUT', { subscription: sub.toJSON(), config: buildPushConfig(s, profile, tz) });
    await patch({ lastSyncAt: Date.now(), error: undefined });
  } catch (e) {
    await patch({ error: navigator.onLine ? (e as Error).message : 'אין חיבור לאינטרנט. השינויים יישלחו בפעם הבאה.' });
  }
}

export async function disablePush(): Promise<void> {
  const p = await current();
  try { if (p.server && p.id) await api(p.server, `/sub/${p.id}`, 'DELETE'); } catch { /* offline: the server drops it when push fails */ }
  try { const reg = await navigator.serviceWorker.ready; await (await reg.pushManager.getSubscription())?.unsubscribe(); } catch { /* ignore */ }
  await patch({ enabled: false });
}

export async function testPush(): Promise<void> {
  const p = await current();
  await syncPush();
  const r = await api(p.server, `/sub/${p.id}/test`, 'POST');
  if (!r.ok) throw new Error(`שליחת הבדיקה נכשלה (${r.status})`);
}

/** Tell the server she already did something today, so it won't remind her. Fire-and-forget. */
export async function pushDone(what: { meal?: string; water?: boolean; workout?: boolean }, date: string) {
  try {
    if (date !== dayKey()) return;
    const p = await current();
    if (!p.enabled || !p.server || !p.id) return;
    const keys: string[] = [];
    if (what.meal) { const prof = await db.profile.get('me'); if (prof) keys.push(...mealSkipKeys(prof, what.meal)); }
    if (what.water) keys.push('water');
    if (what.workout) keys.push('workout');
    if (keys.length) await api(p.server, `/sub/${p.id}/skip`, 'POST', { date, keys });
  } catch { /* offline: worst case one extra reminder */ }
}
