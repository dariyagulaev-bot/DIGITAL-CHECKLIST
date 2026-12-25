/** מנהל את ההפעלה: כניסה, נעילה, סנכרון אוטומטי, תזמון התראות וגיבוי יומי. */
import { useSyncExternalStore } from 'react';
import { platform, DEMO } from '../platform';
import { alertSettings, pushPlan, type Push } from '../domain/alerts';
import { addDays, localISO } from '../domain/dates';
import { handleAlert, seedBasics, snoozeAlert } from './actions';
import { backupRows, makeBackup, readBackup, restoreBlobs, type Backup } from './backup';
import { b64, changePassword as rewrap, createAccount, keysFrom, openJson, sealJson, uid, unb64, unlock, unlockWithRecovery, type Account, type Keys } from './crypto';
import { seedDemo } from './demo';
import { chunkKey, chunksOf } from './files';
import { openKV, type KV } from './idb';
import { Store } from './store';
import { cleanUrl, Remote, SyncError, type RemoteState } from './sync';

export interface RemoteInfo { url: string; label: string; ok?: boolean; error?: string; last?: number }
interface State { phase: 'loading' | 'setup' | 'locked' | 'ready'; account?: Account; user?: string; recovery?: string; syncing: boolean; remotes: RemoteInfo[]; lastBackup?: number; backupError?: string; scheduled: number; target?: Push['route']; bio: boolean }
export let kv: KV, store: Store;
let state: State = { phase: 'loading', syncing: false, remotes: [], scheduled: 0, bio: false }, device = '', clients: Remote[] = [], lockTimer: any;
const subs = new Set<() => void>();
const set = (p: Partial<State>) => { state = { ...state, ...p }; subs.forEach(f => f()); };
export const session = () => state;
export const useSession = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f); }; }, () => state);
export const deviceId = () => device;
const meta = { get: (k: string) => kv.get('meta', k), put: (k: string, v: any) => kv.put('meta', [[k, v]]) };

const pendingActions: { action: string; key: string; route: Push['route'] }[] = [];
function act(a: { action: string; key: string; route: Push['route'] }) {
  if (state.phase !== 'ready') { pendingActions.push(a); return; }
  if (a.action === 'handled' && a.key) handleAlert(store, a.key); else if (a.action === 'snooze' && a.key) snoozeAlert(store, a.key, addDays(localISO(), 1));
  set({ target: a.route });
}
export const clearTarget = () => set({ target: undefined });

export async function boot() {
  kv = await openKV(DEMO ? 'hozit-demo-1' : 'hozit');
  void navigator.storage?.persist?.().catch(() => {});
  device = (await meta.get('device')) ?? ''; if (!device) { device = uid().slice(0, 8); await meta.put('device', device); }
  platform.onAlertAction(act); platform.onResume(() => { if (state.phase === 'ready') { store.bump(); void syncNow(); planSoon(); } });
  window.addEventListener('online', () => void syncNow());
  const account = (await meta.get('account')) as Account | undefined;
  if (DEMO) {
    const saved = await meta.get('demo-dek'); const keys = saved ? await keysFrom(saved) : null;
    if (account && keys) return start(account, keys);
    const n = await createAccount('demo', uid(), 1000); await meta.put('account', n.account); await meta.put('demo-dek', n.keys.dek); return start(n.account, n.keys, seedDemo);
  }
  if (!account) return set({ phase: 'setup' });
  set({ phase: 'locked', account, user: account.user, bio: (await platform.biometric?.enabled().catch(() => false)) ?? false });
}
async function start(account: Account, keys: Keys, init?: (s: Store) => void, pullFirst = false) {
  store = new Store(kv, keys, device); await store.load(); init?.(store);
  const list = ((await meta.get('remotes')) ?? []) as RemoteInfo[]; clients = [];
  for (const r of list) clients.push(await client(r.url, keys));
  // מכשיר חדש: מורידים הכול לפני שמציגים, אחרת תשלומים ששולמו ייראו לרגע באיחור
  if (pullFirst) for (const c of clients) { await c.sync(store); await store.flush(); await saveClient(c); }
  store.onLocalChange(() => { syncSoon(); planSoon(); }); let v = -1; store.subscribe(() => { if (store.version !== v) { v = store.version; planSoon(); } });
  set({ phase: 'ready', account, user: account.user, remotes: list.map(r => ({ ...r, ok: undefined, error: undefined })), lastBackup: await meta.get('lastBackup') });
  if (!DEMO) { const old = store.get('device', device); if (!old || old.name !== platform.deviceName) store.put('device', device, { name: platform.deviceName, kind: platform.kind }, { silent: true }); }
  planSoon(); void syncNow().then(() => autoBackup());
  pendingActions.splice(0).forEach(act); armLock();
}
async function client(url: string, keys: Keys) { const c = new Remote(url, platform.http, keys); const st = await meta.get(`sync:${url}`); if (st) c.st = await openJson(keys.aes, st, `sync:${url}`) as RemoteState; return c; }
const saveClient = async (c: Remote) => meta.put(`sync:${c.url}`, await sealJson(store.keys.aes, c.st, `sync:${c.url}`));

/* ── כניסה והקמה ── */
export const checkPassword = (p: string) => (p.length < 8 ? 'הסיסמה צריכה להכיל לפחות 8 תווים' : '');
export async function setupNew(user: string, password: string, demo: boolean) {
  const n = await createAccount(user, password); await kv.clear(); await meta.put('device', device); await meta.put('account', n.account);
  await start(n.account, n.keys, s => (demo ? seedDemo(s) : seedBasics(s))); set({ recovery: n.recovery });
  if (platform.server) { await platform.server.set(true).catch(() => null); await linkOwnServer(n.authKey).catch(e => console.warn(e)); }
}
/** חיבור מכשיר חדש לחשבון קיים */
export async function setupJoin(address: string, user: string, password: string) {
  const url = cleanUrl(address), r = new Remote(url, platform.http), account = await r.login(user, password), { keys } = await unlock(account, password);
  await kv.clear(); await meta.put('device', device); await meta.put('account', account); await meta.put('remotes', [{ url, label: labelOf(url) }]);
  await start(account, keys, undefined, true); await syncNow();
}
export async function setupRestore(b: Backup, secret: string, byCode: boolean) {
  const keys = byCode ? await unlockWithRecovery(b.account, secret) : (await unlock(b.account, secret)).keys, rows = await backupRows(b, keys);
  await kv.clear(); await meta.put('device', device); await meta.put('account', b.account); await start(b.account, keys, s => { s.applyRemote(rows); }); await restoreBlobs(store, b, keys); await store.flush();
  if (platform.server && !byCode) { await platform.server.set(true).catch(() => null); await linkOwnServer((await unlock(b.account, secret)).authKey).catch(e => console.warn(e)); }
  if (byCode) set({ recovery: 'reset' });
}
export async function login(password: string) { const { keys } = await unlock(state.account!, password); await start(state.account!, keys); }
export async function loginRecovery(code: string) { await start(state.account!, await unlockWithRecovery(state.account!, code)); set({ recovery: 'reset' }); }
export async function loginBio() { const s = await platform.biometric!.load(); if (!s) throw new Error('יש להיכנס עם סיסמה'); await start(state.account!, await keysFrom(unb64(s))); }
export async function setBio(on: boolean) { if (on) await platform.biometric!.save(b64(store.keys.dek)); else await platform.biometric!.clear(); set({ bio: on }); }
export const ackRecovery = () => set({ recovery: undefined });
export async function lock() { await store.flush(); location.reload(); }
function armLock() {
  const min = () => +(localStorage.getItem('hozit-lock') ?? (platform.kind === 'android' ? 5 : 30)); let last = Date.now();
  const poke = () => { const now = Date.now(); if (min() && now - last > min() * 60_000 && !DEMO) void lock(); last = now; };
  for (const e of ['pointerdown', 'keydown']) window.addEventListener(e, poke, true); platform.onResume(poke);
  clearInterval(lockTimer); lockTimer = setInterval(() => { if (min() && !DEMO && Date.now() - last > min() * 60_000) void lock(); }, 30_000);
}
export async function changePassword(oldP: string | null, next: string) {
  if (oldP !== null) await unlock(state.account!, oldP);
  const n = await rewrap(state.account!, store.keys.dek, next); await meta.put('account', n.account); set({ account: n.account, recovery: undefined }); const failed: string[] = [];
  for (const c of clients) try { await c.pushAccount(n.account, n.authKey); await saveClient(c); } catch { failed.push(labelOf(c.url)); }
  if (failed.length) await meta.put('pendingAccount', { account: n.account, authKey: n.authKey }); return failed;
}

/* ── סנכרון ── */
const labelOf = (u: string) => (/127\.0\.0\.1|localhost/.test(u) ? 'המחשב הזה' : /^http:/.test(u) ? 'מחשב ברשת הביתית' : 'שרת בענן');
let again = false, running: Promise<void> | null = null, st: any, pt: any, poll: any, retry = 0;
const syncSoon = () => { clearTimeout(st); st = setTimeout(() => void syncNow(), 1200); };
export function syncNow(): Promise<void> {
  if (state.phase !== 'ready' || !clients.length) return Promise.resolve();
  if (running) { again = true; return running; }
  running = (async () => {
    set({ syncing: true }); let anyFail = false;
    do {
      again = false;
      for (const c of [...clients]) {
        try {
          const pend = await meta.get('pendingAccount'); if (pend) await c.pushAccount(pend.account, pend.authKey).catch(() => {});
          await c.sync(store, async () => { const a = await c.fetchAccount(); if (a.rev > (state.account?.rev ?? 0)) { await meta.put('account', a); set({ account: a }); } });
          await store.flush(); if (await c.syncFiles(store)) store.bump(); await saveClient(c); mark(c.url, { ok: true, error: undefined, last: Date.now() });
        } catch (e) { anyFail = true; if (!(e instanceof SyncError)) console.error(e); mark(c.url, { ok: false, error: (e as Error).message }); await saveClient(c); }
      }
      if (clients.length > 1 && !anyFail) { /* מה שהגיע משרת אחד עובר לשני */ for (const c of clients) try { await c.sync(store); await saveClient(c); } catch { anyFail = true; } }
    } while (again);
    if (!anyFail && await meta.get('pendingAccount')) await kv.del('meta', ['pendingAccount']);
    retry = anyFail ? Math.min(retry + 1, 6) : 0; clearTimeout(poll); poll = setTimeout(() => void syncNow(), anyFail ? 15_000 * 2 ** (retry - 1) : document.hidden ? 60_000 : 12_000);
    set({ syncing: false });
  })().finally(() => { running = null; }); return running;
}
const mark = (url: string, p: Partial<RemoteInfo>) => set({ remotes: state.remotes.map(r => (r.url === url ? { ...r, ...p } : r)) });
const saveRemotes = () => meta.put('remotes', state.remotes.map(({ url, label, last }) => ({ url, label, last })));
async function attach(url: string) { if (clients.some(c => c.url === url)) return; clients.push(await client(url, store.keys)); set({ remotes: [...state.remotes, { url, label: labelOf(url) }] }); await saveRemotes(); }
async function linkOwnServer(authKey: string) {
  const i = await platform.server!.info(); if (!i.on) return; const url = `http://127.0.0.1:${i.port}`, r = new Remote(url, platform.http, store.keys), h = await r.hello();
  if (!h.ready) await r.register(state.account!, authKey, store.keys); await attach(url); void syncNow();
}
/** מפעיל את שרת הסנכרון שבמחשב. הסיסמה נדרשת רק בפעם הראשונה. */
export async function enableOwnServer(password: string) { const { authKey } = await unlock(state.account!, password); const i = await platform.server!.set(true); if (!i.on) throw new Error(i.error || 'הפעלת השרת נכשלה'); await linkOwnServer(authKey); }
export async function disableOwnServer() { await platform.server!.set(false); const own = clients.find(c => /127\.0\.0\.1/.test(c.url)); if (own) await removeRemote(own.url); }
export async function addRemote(address: string, password: string, code = '') {
  const url = cleanUrl(address); if (state.remotes.some(r => r.url === url)) throw new Error('השרת הזה כבר מחובר');
  const r = new Remote(url, platform.http, store.keys), h = await r.hello(), { authKey } = await unlock(state.account!, password);
  if (h.app !== 'hozit') throw new Error('בכתובת הזו אין שרת סנכרון של המערכת');
  if (!h.ready) await r.register(state.account!, authKey, store.keys, code); else { const a = await r.login(state.account!.user, password); const k = await unlock(a, password); if (k.keys.sync !== store.keys.sync) throw new Error('בשרת הזה שמור חשבון אחר. כדי להשתמש בו, יש לאפס את המכשיר ולבחור "חיבור לחשבון קיים".'); }
  await attach(url); await syncNow();
}
export async function removeRemote(url: string) { clients = clients.filter(c => c.url !== url); set({ remotes: state.remotes.filter(r => r.url !== url) }); await saveRemotes(); await kv.del('meta', [`sync:${url}`]); }
/** הכתובת של המחשב התחלפה: מחפש אותו שוב ברשת הביתית */
export async function findOnLan(near?: string, progress?: (p: number) => void): Promise<string | null> {
  const nets = [...new Set([near, ...state.remotes.map(r => r.url), '192.168.1.1', '192.168.0.1', '10.0.0.1', '192.168.68.1'].map(u => u?.match(/(\d+\.\d+\.\d+)\.\d+/)?.[1]).filter(n => n && !n.startsWith('127')))] as string[]; let done = 0, found: string | null = null;
  const q = nets.flatMap(n => Array.from({ length: 254 }, (_, i) => `http://${n}.${i + 1}:47615`));
  await Promise.all(Array.from({ length: 40 }, async () => { while (q.length && !found) { const u = q.shift()!; try { const h = await new Remote(u, platform.http).hello(1500); if (h.app === 'hozit') found = u; } catch { /* אין שם שרת */ } progress?.(++done / (nets.length * 254)); } }));
  return found;
}
export async function relocate(oldUrl: string, address: string) { const url = cleanUrl(address), c = clients.find(x => x.url === oldUrl)!; await new Remote(url, platform.http).hello(); c.url = url; set({ remotes: state.remotes.map(r => (r.url === oldUrl ? { ...r, url, label: labelOf(url) } : r)) }); await saveRemotes(); await saveClient(c); await syncNow(); }
export const purgeFile = (id: string) => { const ks = Array.from({ length: chunksOf(id) }, (_, i) => chunkKey(id, i)); void kv.del('blobs', ks); clients.forEach(c => void c.dropFiles(ks).catch(() => {})); };

/* ── התראות ── */
function planSoon() { clearTimeout(pt); pt = setTimeout(() => void planNow(), 1500); }
export async function planNow() {
  if (state.phase !== 'ready' || !platform.notify.supported) return 0; const off = localStorage.getItem('hozit-push') === 'off';
  try { const n = await platform.notify.schedule(off ? [] : pushPlan(store), alertSettings(store).hideSensitive); if (n !== state.scheduled) set({ scheduled: n }); return n; } catch (e) { console.error('schedule', e); return 0; }
}

/* ── גיבוי ── */
const KEEP = 14;
export const backupName = () => { const d = new Date(), p = (n: number) => String(n).padStart(2, '0'); return `hozit-${localISO(d)}-${p(d.getHours())}${p(d.getMinutes())}.hozit`; };
export async function autoBackup(force = false) {
  if (!platform.backups || state.phase !== 'ready') return; if (!force && (localStorage.getItem('hozit-autobackup') === 'off' || Date.now() - (state.lastBackup ?? 0) < 20 * 36e5)) return;
  try { await platform.backups.write(backupName(), await makeBackup(store, state.account!)); const at = Date.now(); await meta.put('lastBackup', at); set({ lastBackup: at, backupError: undefined }); const all = (await platform.backups.list()).map(f => f.name).sort(); for (const n of all.slice(0, Math.max(0, all.length - KEEP))) await platform.backups.remove(n); }
  catch (e) { set({ backupError: `הגיבוי האוטומטי נכשל: ${(e as Error).message ?? e}` }); if (force) throw e; }
}
setInterval(() => void autoBackup(), 36e5);
export const manualBackup = async () => platform.saveFile(backupName(), await makeBackup(store, state.account!), 'application/octet-stream');
export async function restoreInto(data: Uint8Array, secret: string) {
  const b = readBackup(data); let keys = store.keys, rows; try { rows = await backupRows(b, keys); } catch { keys = (await unlock(b.account, secret)).keys; rows = await backupRows(b, keys); }
  if (platform.backups) await autoBackup(true).catch(() => {}); await restoreBlobs(store, b, keys); store.restoreFrom(rows); await store.flush(); return rows.length;
}
export async function wipe() { if (platform.biometric) await platform.biometric.clear().catch(() => {}); if (platform.notify.supported) await platform.notify.schedule([], false).catch(() => {}); await kv.clear(); location.reload(); }
