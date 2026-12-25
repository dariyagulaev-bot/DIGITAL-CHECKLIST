/**
 * שרת הסנכרון: אותו קוד בדיוק רץ בתוך תוכנת Windows (רשת ביתית) וב־Cloudflare (מכל מקום).
 * השרת מחזיק רק מידע מוצפן. הוא לא יכול לקרוא, למזג או לזייף רשומות.
 * עדכון מתקבל רק אם השולח ראה את הגרסה האחרונה (base), אחרת הוא חייב למזג קודם – כך אין דריסה.
 */
export interface Vault { user: string; account: string; salt: string; iter: number; authKey: string; syncKey: string; rev: number; epoch: string }
export interface Change { k: string; seq: number; d: string }
export interface ServerStore {
  vault(): Promise<Vault | null>;
  setVault(v: Vault): Promise<void>;
  /** פעולה אטומית: כותב רק אם מספר הגרסה הנוכחי שווה ל־base. מחזיר את המספר החדש, או null בהתנגשות. */
  putIf(k: string, base: number, d: string): Promise<number | null>;
  since(cursor: number, limit: number): Promise<Change[]>;
  current(keys: string[]): Promise<Change[]>;
  hasBlobs(keys: string[]): Promise<boolean[]>;
  getBlob(key: string): Promise<string | null>;
  putBlob(key: string, d: string): Promise<void>;
  delBlobs(keys: string[]): Promise<void>;
}
export interface Req { path: string; body: string; mac?: string; ts?: string; ip?: string }
export interface Res { status: number; body: any }

const te = new TextEncoder();
const b64 = (b: Uint8Array) => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
async function mac(key: string, msg: string) {
  const k = await crypto.subtle.importKey('raw', unb64(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64(new Uint8Array(await crypto.subtle.sign('HMAC', k, te.encode(msg))));
}
const eq = (a: string, b: string) => { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; };
const norm = (u: unknown) => String(u ?? '').trim().toLowerCase();
export const WINDOW = 10 * 60_000;
const err = (status: number, error: string): Res => ({ status, body: { error, now: Date.now() } });
const strs = (v: unknown, max: number): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length < 200).slice(0, max) : []);

export class SyncServer {
  private fails = new Map<string, { n: number; until: number }>();
  /** setupCode: אם הוגדר, נדרש כדי ליצור את הכספת הראשונה (מומלץ בענן). */
  constructor(private store: ServerStore, private setupCode = '') {}

  async handle(r: Req): Promise<Res> {
    let body: any;
    try { body = JSON.parse(r.body || '{}'); } catch { return err(400, 'bad-json'); }
    if (!body || typeof body !== 'object') return err(400, 'bad-json');
    const v = await this.store.vault(), now = Date.now();
    if (r.path === '/v1/hello') return { status: 200, body: { app: 'hozit', api: 1, ready: !!v, setupCode: !!this.setupCode && !v, now } };
    if (r.path === '/v1/register') {
      if (v) return err(409, 'exists');
      if (this.setupCode && !eq(String(body.code ?? ''), this.setupCode)) return err(403, 'setup-code');
      for (const k of ['user', 'account', 'salt', 'authKey', 'syncKey']) if (typeof body[k] !== 'string' || !body[k] || body[k].length > 5000) return err(400, 'bad-request');
      const nv: Vault = { user: norm(body.user), account: body.account, salt: body.salt, iter: +body.iter || 0, authKey: body.authKey, syncKey: body.syncKey, rev: 1, epoch: hex(crypto.getRandomValues(new Uint8Array(8)).buffer) };
      await this.store.setVault(nv);
      return { status: 200, body: { ok: true, epoch: nv.epoch, now } };
    }
    if (!v) return err(404, 'empty');
    if (r.path === '/v1/prelogin') {
      const same = norm(body.user) === v.user;
      // למשתמש לא קיים מוחזר salt מדומה קבוע, כדי לא לחשוף אם השם קיים
      const salt = same ? v.salt : b64(unb64(await mac(v.syncKey, `salt|${norm(body.user)}`)).slice(0, 16));
      return { status: 200, body: { salt, iter: v.iter, now } };
    }
    if (r.path === '/v1/login') {
      const ip = r.ip ?? '', f = this.fails.get(ip);
      if (f && f.until > now) return err(429, 'locked');
      const ts = +body.ts, ok = norm(body.user) === v.user && Math.abs(now - ts) < WINDOW && typeof body.mac === 'string' && eq(body.mac, await mac(v.authKey, `login|${norm(body.user)}|${body.ts}`));
      if (!ok) { const n = (f?.n ?? 0) + 1; if (this.fails.size > 5000) this.fails.clear(); this.fails.set(ip, { n, until: n >= 5 ? now + Math.min(3600_000, 30_000 * 2 ** (n - 5)) : 0 }); return err(401, 'bad-login'); }
      this.fails.delete(ip);
      return { status: 200, body: { account: v.account, epoch: v.epoch, now } };
    }
    // מכאן והלאה: כל בקשה חתומה במפתח שנגזר ממפתח הנתונים
    if (!r.ts || !r.mac || Math.abs(now - +r.ts) > WINDOW) return err(401, 'clock');
    if (!eq(r.mac, await mac(v.syncKey, `${r.path}|${r.ts}|${hex(await crypto.subtle.digest('SHA-256', te.encode(r.body)))}`))) return err(401, 'bad-mac');

    switch (r.path) {
      case '/v1/sync': {
        const ok: Record<string, number> = {}, bad: string[] = [];
        for (const p of (Array.isArray(body.push) ? body.push : []).slice(0, 500)) {
          if (typeof p?.k !== 'string' || typeof p?.d !== 'string' || p.k.length > 200 || p.d.length > 1_500_000) return err(400, 'bad-request');
          const seq = await this.store.putIf(p.k, +p.base || 0, p.d);
          if (seq === null) bad.push(p.k); else ok[p.k] = seq;
        }
        const limit = Math.min(500, Math.max(1, +body.limit || 300)), cursor = Math.max(0, +body.cursor || 0);
        const page = await this.store.since(cursor, limit), more = page.length === limit;
        const next = page.length ? page[page.length - 1].seq : cursor;
        const changes = page.filter(c => ok[c.k] !== c.seq), have = new Set(changes.map(c => c.k));
        const conflicts = await this.store.current(bad.filter(k => !have.has(k)));
        return { status: 200, body: { ok, changes, conflicts, cursor: next, more, epoch: v.epoch, rev: v.rev, now } };
      }
      case '/v1/account': return { status: 200, body: { account: v.account, rev: v.rev, now } };
      case '/v1/account/set': {
        if (body.rev !== v.rev) return err(409, 'account-rev');
        for (const k of ['account', 'salt', 'authKey']) if (typeof body[k] !== 'string' || body[k].length > 5000) return err(400, 'bad-request');
        await this.store.setVault({ ...v, account: body.account, salt: body.salt, iter: +body.iter, authKey: body.authKey, rev: v.rev + 1 });
        return { status: 200, body: { rev: v.rev + 1, now } };
      }
      case '/v1/blob/has': return { status: 200, body: { has: await this.store.hasBlobs(strs(body.keys, 1000)), now } };
      case '/v1/blob/get': { const d = await this.store.getBlob(String(body.key)); return d === null ? err(404, 'no-blob') : { status: 200, body: { d, now } }; }
      case '/v1/blob/put': {
        if (typeof body.key !== 'string' || !/^[0-9a-f]+\.\d+\/\d+$/.test(body.key) || typeof body.d !== 'string' || body.d.length > 1_000_000) return err(400, 'bad-request');
        await this.store.putBlob(body.key, body.d); return { status: 200, body: { ok: true, now } };
      }
      case '/v1/blob/del': await this.store.delBlobs(strs(body.keys, 1000)); return { status: 200, body: { ok: true, now } };
    }
    return err(404, 'not-found');
  }
}
export function memoryStore(): ServerStore & { data: Map<string, Change>; blobs: Map<string, string> } {
  let v: Vault | null = null, seq = 0; const data = new Map<string, Change>(), blobs = new Map<string, string>();
  return {
    data, blobs, vault: async () => v, setVault: async x => { v = x; },
    putIf: async (k, base, d) => { if ((data.get(k)?.seq ?? 0) !== base) return null; data.set(k, { k, seq: ++seq, d }); return seq; },
    since: async (c, l) => [...data.values()].filter(x => x.seq > c).sort((a, b) => a.seq - b.seq).slice(0, l), current: async ks => ks.flatMap(k => data.get(k) ?? []),
    hasBlobs: async ks => ks.map(k => blobs.has(k)), getBlob: async k => blobs.get(k) ?? null, putBlob: async (k, d) => { blobs.set(k, d); }, delBlobs: async ks => { ks.forEach(k => blobs.delete(k)); },
  };
}
