import { db, type LocalRec } from './db';
import { getSession, patchSession, sha256 } from './session';
import type { SyncRecord } from '../../shared/types';

/**
 * Sync engine. Sends the outbox, pulls changes since the last known version, and keeps a
 * WebSocket open so the partner's changes appear within a second. Falls back to polling.
 */

export type SyncStatus = 'idle' | 'syncing' | 'live' | 'offline' | 'error' | 'unconfigured';

interface State { status: SyncStatus; error?: string; lastSyncAt?: number; pending: number }

let state: State = { status: 'idle', pending: 0 };
const subs = new Set<() => void>();
const set = (p: Partial<State>) => { state = { ...state, ...p }; subs.forEach(f => f()); };
export const syncState = () => state;
export const onSync = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

async function localV(): Promise<number> {
  return Number((await db.meta.get('v'))?.v ?? 0);
}

/** Store records from the server (only newer than what we have). */
export async function applyRecords(records: SyncRecord[], v?: number) {
  if (!records.length && v === undefined) return;
  await db.transaction('rw', db.rec, db.meta, async () => {
    const keys = records.map(r => `${r.kind}:${r.id}`);
    const existing = await db.rec.bulkGet(keys);
    const rows: LocalRec[] = [];
    records.forEach((r, i) => {
      const cur = existing[i];
      if (cur && cur.v >= r.v) return;
      rows.push({ key: keys[i], kind: r.kind, id: r.id, data: r.data, v: r.v });
    });
    if (rows.length) await db.rec.bulkPut(rows);
    if (v !== undefined && v > (await localV())) await db.meta.put({ k: 'v', v });
  });
}

async function api(path: string, init: RequestInit = {}) {
  const s = getSession();
  if (!s?.server) throw Object.assign(new Error('אין שרת מוגדר'), { code: 'unconfigured' });
  const res = await fetch(`${s.server}/api/h/${s.hid}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.token}`, ...(init.headers ?? {}) }
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error ?? `שגיאת שרת ${res.status}`), { code: body.error, status: res.status });
  return body;
}
export { api as serverApi };

/** First sync of a household created on this phone: register it on the server. */
async function register() {
  const s = getSession();
  if (!s) return;
  await api('/init', {
    method: 'POST',
    body: JSON.stringify({ tokenHash: await sha256(s.token), inviteHash: await sha256(s.invite ?? ''), member: s.me, label: navigator.userAgent.slice(0, 80), tz: Intl.DateTimeFormat().resolvedOptions().timeZone })
  });
  patchSession({ registered: true });
}

let running: Promise<void> | null = null;
let again = false;

export function syncSoon(delay = 250) {
  clearTimeout(timer);
  timer = setTimeout(() => { void syncNow(); }, delay);
}
let timer: ReturnType<typeof setTimeout> | undefined;

export async function syncNow(): Promise<void> {
  if (running) { again = true; return running; }
  running = (async () => {
    try {
      do {
        again = false;
        await syncOnce();
      } while (again);
    } finally { running = null; }
  })();
  return running;
}

async function syncOnce() {
  const s = getSession();
  if (!s) return;
  if (!s.server) { set({ status: 'unconfigured', pending: await db.outbox.count() }); return; }
  if (!navigator.onLine) { set({ status: 'offline', pending: await db.outbox.count() }); return; }
  set({ status: state.status === 'live' ? 'live' : 'syncing' });
  try {
    if (s.creator && !s.registered) await register();
    for (let guard = 0; guard < 50; guard++) {
      const batch = await db.outbox.orderBy('seq').limit(200).toArray();
      const since = await localV();
      const res = batch.length
        ? await api('/ops', { method: 'POST', body: JSON.stringify({ ops: batch.map(({ seq: _s, ...o }) => o), since }) })
        : await api(`/sync?since=${since}`);
      await db.transaction('rw', db.outbox, db.rec, db.meta, async () => {
        if (batch.length) await db.outbox.bulkDelete(batch.map(b => b.seq!));
        await applyRecords(res.records, res.v);
      });
      if (!res.more && batch.length < 200) break;
    }
    set({ status: ws?.readyState === WebSocket.OPEN ? 'live' : 'idle', lastSyncAt: Date.now(), error: undefined, pending: await db.outbox.count() });
  } catch (e) {
    const err = e as Error & { code?: string; status?: number };
    if (err.code === 'no_household' && s.creator) patchSession({ registered: false });
    set({ status: navigator.onLine ? 'error' : 'offline', error: err.status === 401 ? 'הטלפון הזה כבר לא מחובר למשק הבית. צריך להצטרף מחדש.' : err.message, pending: await db.outbox.count() });
  }
}

// ---------------- live connection ----------------

let ws: WebSocket | null = null;
let backoff = 1000;
let ping: ReturnType<typeof setInterval> | undefined;
let poll: ReturnType<typeof setInterval> | undefined;

function connect() {
  const s = getSession();
  if (!s?.server || !navigator.onLine || (s.creator && !s.registered)) return;
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  const url = `${s.server.replace(/^http/, 'ws')}/api/h/${s.hid}/ws?token=${encodeURIComponent(s.token)}`;
  try { ws = new WebSocket(url); } catch { return; }
  ws.onopen = () => {
    backoff = 1000;
    set({ status: 'live' });
    clearInterval(ping);
    ping = setInterval(() => { try { ws?.send('ping'); } catch { /* reconnect below */ } }, 25000);
    void syncNow();
  };
  ws.onmessage = ev => {
    if (ev.data === 'pong') return;
    try {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'changes') void applyRecords(msg.records).then(() => syncSoon(50));
    } catch { /* ignore */ }
  };
  ws.onclose = () => {
    clearInterval(ping);
    ws = null;
    if (state.status === 'live') set({ status: navigator.onLine ? 'idle' : 'offline' });
    setTimeout(connect, backoff);
    backoff = Math.min(backoff * 2, 60000);
  };
  ws.onerror = () => { try { ws?.close(); } catch { /* ignore */ } };
}

export function startSync() {
  void syncNow().then(connect);
  window.addEventListener('online', () => { void syncNow().then(connect); });
  window.addEventListener('offline', () => set({ status: 'offline' }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { void syncNow().then(connect); }
  });
  clearInterval(poll);
  poll = setInterval(() => { if (ws?.readyState !== WebSocket.OPEN) void syncNow().then(connect); }, 60000);
}

export function restartSync() {
  try { ws?.close(); } catch { /* ignore */ }
  ws = null;
  void syncNow().then(connect);
}
