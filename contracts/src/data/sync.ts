import { authKeyFor, b64, hmac, normUser, openJson, sealJson, sha, unb64, type Account, type Keys } from './crypto';
import { chunkKey, chunksOf, referencedFiles } from './files';
import { mergeRows, version, type Row } from './row';
import type { Store } from './store';

/** שכבת התעבורה מוחלפת לפי פלטפורמה: fetch במחשב, HTTP מקורי באנדרואיד. */
export type Http = (url: string, body: string, headers: Record<string, string>, timeout: number) => Promise<{ status: number; data: any }>;
export const fetchHttp: Http = async (url, body, headers, timeout) => {
  const r = await fetch(url, { method: 'POST', body, headers: { 'content-type': 'application/json', ...headers }, signal: AbortSignal.timeout(timeout) });
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
export class SyncError extends Error { constructor(public code: string, msg: string) { super(msg); } }
const MSG: Record<string, string> = {
  offline: 'אין חיבור לשרת הסנכרון', 'bad-login': 'שם המשתמש או הסיסמה שגויים', locked: 'יותר מדי ניסיונות. יש להמתין מעט ולנסות שוב', exists: 'בשרת הזה כבר קיים חשבון. יש לבחור "התחברות לחשבון קיים"', empty: 'בשרת הזה עדיין אין חשבון',
  'setup-code': 'קוד ההקמה שגוי', 'setup-code-missing': 'השרת בענן עלה, אבל לא הוגדר בו SETUP_CODE', clock: 'השעון במכשיר אינו מדויק', 'bad-mac': 'החשבון בשרת אינו תואם לחשבון במכשיר הזה',
};
const fail = (code: string) => new SyncError(code, MSG[code] ?? `שגיאת סנכרון (${code})`);
export function cleanUrl(u: string, port = 47615): string {
  let s = u.trim().replace(/\/+$/, ''); if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = (/^(\d{1,3}\.){3}\d{1,3}|^localhost/i.test(s) ? 'http://' : 'https://') + s;
  if (/^http:\/\/[^/:]+$/i.test(s)) s += `:${port}`;
  return s;
}
export interface RemoteState { epoch: string; cursor: number; seqs: Record<string, number>; sent: Record<string, string>; base: Record<string, string>; rev: number }
const fresh = (): RemoteState => ({ epoch: '', cursor: 0, seqs: {}, sent: {}, base: {}, rev: 0 });

export class Remote {
  st: RemoteState = fresh();
  private offset = 0;
  constructor(public url: string, private http: Http, private keys?: Keys) {}
  private async raw(path: string, body: any, headers: Record<string, string> = {}, timeout = 20_000): Promise<any> {
    let r; try { r = await this.http(this.url + path, typeof body === 'string' ? body : JSON.stringify(body), headers, timeout); } catch (e) { console.warn(`sync ${path}: ${(e as Error)?.message ?? e}`); throw fail('offline'); }
    if (typeof r.data?.now === 'number') this.offset = r.data.now - Date.now();
    if (r.status !== 200) throw fail(r.data?.error ?? (r.status >= 500 || r.status === 0 ? 'offline' : String(r.status)));
    return r.data;
  }
  private async signed(path: string, body: any): Promise<any> {
    const text = JSON.stringify(body), go = async () => { const ts = String(Date.now() + this.offset); return this.raw(path, text, { 'x-ts': ts, 'x-mac': await hmac(this.keys!.sync, `${path}|${ts}|${await sha(text)}`) }, 45_000); };
    try { return await go(); } catch (e) { if ((e as SyncError).code === 'clock') return go(); throw e; }
  }
  hello = (timeout = 6000) => this.raw('/v1/hello', {}, {}, timeout) as Promise<{ app: string; ready: boolean; setupCode: boolean }>;
  register = (a: Account, authKey: string, keys: Keys, code = '') => this.raw('/v1/register', { user: normUser(a.user), account: JSON.stringify(a), salt: a.salt, iter: a.iter, authKey, syncKey: keys.sync, code });
  /** הסיסמה עצמה לעולם אינה נשלחת, רק חתימה שמוכיחה שהיא ידועה. */
  async login(user: string, password: string): Promise<Account> {
    const pre = await this.raw('/v1/prelogin', { user: normUser(user) }), ts = Date.now() + this.offset;
    if (!(pre.iter >= 1000 && pre.iter <= 5_000_000)) throw fail('bad-login');
    const r = await this.raw('/v1/login', { user: normUser(user), ts, mac: await hmac(await authKeyFor(password, pre.salt, pre.iter), `login|${normUser(user)}|${ts}`) });
    return JSON.parse(r.account);
  }
  async pushAccount(a: Account, authKey: string) { const cur = await this.signed('/v1/account', {}); const r = await this.signed('/v1/account/set', { rev: cur.rev, account: JSON.stringify(a), salt: a.salt, iter: a.iter, authKey }); this.st.rev = r.rev; }
  fetchAccount = async (): Promise<Account> => JSON.parse((await this.signed('/v1/account', {})).account);

  /** סבב סנכרון מלא. מחזיר כמה רשומות נשלחו והתקבלו. */
  async sync(s: Store, onAccount?: (rev: number) => Promise<void>): Promise<{ sent: number; got: number }> {
    let sent = 0, got = 0; const key = this.keys!.aes;
    for (let round = 0; round < 500; round++) {
      const batch: { row: Row; k: string; v: string }[] = [];
      for (const [k, row] of s.rows) { const v = version(row); if (this.st.sent[k] !== v) { batch.push({ row, k, v }); if (batch.length >= 200) break; } }
      const push = await Promise.all(batch.map(async b => ({ k: b.k, base: this.st.seqs[b.k] ?? 0, d: b64(await sealJson(key, b.row, b.k)) })));
      const r = await this.signed('/v1/sync', { cursor: this.st.cursor, push, limit: 300 });
      if (this.st.epoch && r.epoch !== this.st.epoch) { this.st = fresh(); this.st.epoch = r.epoch; continue; }
      this.st.epoch = r.epoch;
      for (const b of batch) if (r.ok[b.k]) { this.st.seqs[b.k] = r.ok[b.k]; this.st.sent[b.k] = b.v; this.st.base[b.k] = maxStamp(b.row); sent++; }
      const incoming: { row: Row; k: string; seq: number }[] = [];
      for (const c of [...r.changes, ...r.conflicts]) {
        if ((this.st.seqs[c.k] ?? 0) >= c.seq) continue;
        const row = await openJson(key, unb64(c.d), c.k) as Row; incoming.push({ row, k: c.k, seq: c.seq });
      }
      if (incoming.length) {
        // רק מה שבאמת חדש עבורנו עובר למיזוג
        const news = incoming.filter(i => { const m = s.rows.get(i.k); return !m || version(mergeRows(m, i.row)) !== version(m); });
        const clash = incoming.filter(i => !news.includes(i));
        s.applyRemote([...news, ...clash].map(i => i.row), (k, mine, theirs) => { const b = this.st.base[k]; return !!b && mine > b && theirs > b; });
        got += news.length;
        for (const i of incoming) { this.st.seqs[i.k] = i.seq; this.st.sent[i.k] = version(i.row); this.st.base[i.k] = maxStamp(i.row); }
      }
      this.st.cursor = r.cursor;
      if (r.rev !== this.st.rev) { if (this.st.rev && onAccount) await onAccount(r.rev); this.st.rev = r.rev; }
      if (!r.more && !this.hasDirty(s)) break;
    }
    return { sent, got };
  }
  private hasDirty(s: Store) { for (const [k, row] of s.rows) if (this.st.sent[k] !== version(row)) return true; return false; }

  /** מסמכים: מעלה מקטעים שחסרים בשרת ומוריד מקטעים שחסרים כאן. */
  async syncFiles(s: Store): Promise<number> {
    const want = referencedFiles(s).flatMap(id => Array.from({ length: chunksOf(id) }, (_, i) => chunkKey(id, i))); if (!want.length) return 0;
    const local = new Set(await s.kv.keys('blobs')); let moved = 0;
    for (let i = 0; i < want.length; i += 500) {
      const part = want.slice(i, i + 500), { has } = await this.signed('/v1/blob/has', { keys: part });
      for (let j = 0; j < part.length; j++) {
        const k = part[j];
        if (local.has(k) && !has[j]) { await this.signed('/v1/blob/put', { key: k, d: b64(await s.kv.get('blobs', k)) }); moved++; }
        else if (!local.has(k) && has[j]) { const { d } = await this.signed('/v1/blob/get', { key: k }); await s.kv.put('blobs', [[k, unb64(d)]]); moved++; }
      }
    }
    return moved;
  }
  dropFiles = (keys: string[]) => this.signed('/v1/blob/del', { keys });
}
const maxStamp = (r: Row) => Object.values(r.c).reduce((a, b) => (a > b ? a : b), '');
