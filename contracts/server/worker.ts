/// <reference types="node" />
import { SyncServer, type Change, type ServerStore, type Vault } from './core';
/** Cloudflare Worker + Durable Object (SQLite). רץ במסלול החינמי. */
interface Env { VAULT: any; SETUP_CODE?: string }
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type,x-mac,x-ts', 'access-control-allow-methods': 'POST, OPTIONS' };
export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method !== 'POST') return new Response('Hozit sync server', { headers: cors });
    if (!env.SETUP_CODE) return Response.json({ error: 'setup-code-missing' }, { status: 503, headers: cors });
    return env.VAULT.get(env.VAULT.idFromName('main')).fetch(req);
  },
};
export class VaultDO {
  private api: SyncServer;
  constructor(state: any, env: Env) {
    const sql = state.storage.sql, kv = state.storage;
    sql.exec('CREATE TABLE IF NOT EXISTS rec (k TEXT PRIMARY KEY, seq INTEGER NOT NULL, d TEXT NOT NULL); CREATE INDEX IF NOT EXISTS rec_seq ON rec(seq); CREATE TABLE IF NOT EXISTS blob (k TEXT PRIMARY KEY, d TEXT NOT NULL); CREATE TABLE IF NOT EXISTS counter (n INTEGER NOT NULL);');
    if (!sql.exec('SELECT n FROM counter').toArray().length) sql.exec('INSERT INTO counter VALUES (0)');
    const rows = (q: string, ...a: any[]) => sql.exec(q, ...a).toArray() as any[];
    const store: ServerStore = {
      vault: async () => (await kv.get('vault')) as Vault ?? null, setVault: async v => { await kv.put('vault', v); },
      // SQLite ב־Durable Object סינכרוני, ולכן הבדיקה והכתיבה אטומיות
      putIf: async (k, base, d) => { if ((rows('SELECT seq FROM rec WHERE k=?', k)[0]?.seq ?? 0) !== base) return null; const seq = rows('UPDATE counter SET n=n+1 RETURNING n')[0].n; sql.exec('INSERT OR REPLACE INTO rec VALUES (?,?,?)', k, seq, d); return seq; },
      since: async (c, l) => rows('SELECT k,seq,d FROM rec WHERE seq>? ORDER BY seq LIMIT ?', c, l) as Change[],
      current: async ks => ks.flatMap(k => rows('SELECT k,seq,d FROM rec WHERE k=?', k)) as Change[],
      hasBlobs: async ks => ks.map(k => rows('SELECT 1 FROM blob WHERE k=?', k).length > 0), getBlob: async k => rows('SELECT d FROM blob WHERE k=?', k)[0]?.d ?? null,
      putBlob: async (k, d) => { sql.exec('INSERT OR REPLACE INTO blob VALUES (?,?)', k, d); }, delBlobs: async ks => { ks.forEach(k => sql.exec('DELETE FROM blob WHERE k=?', k)); },
    };
    this.api = new SyncServer(store, env.SETUP_CODE);
  }
  async fetch(req: Request): Promise<Response> {
    const r = await this.api.handle({ path: new URL(req.url).pathname, body: await req.text(), mac: req.headers.get('x-mac') ?? undefined, ts: req.headers.get('x-ts') ?? undefined, ip: req.headers.get('cf-connecting-ip') ?? undefined });
    return Response.json(r.body, { status: r.status, headers: cors });
  }
}
