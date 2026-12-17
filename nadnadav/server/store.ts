import { applyOp, MAX_RECORD_BYTES } from '../shared/merge';
import { normName } from '../shared/catalog';
import { KINDS, type Kind, type MemberId, type Op, type SyncRecord } from '../shared/types';

/**
 * The household's database. One SQLite database per household (inside its Durable Object).
 * Works with any SQL engine that has `exec(sql, ...params) -> rows` (Durable Object SQL in
 * production, node:sqlite in tests).
 */

export interface Sql {
  exec<T = Record<string, unknown>>(query: string, ...params: unknown[]): T[];
}

export interface Applied {
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  op: Op;
  rec: SyncRecord;
}

export class Store {
  constructor(private sql: Sql) {
    sql.exec(`CREATE TABLE IF NOT EXISTS rec (kind TEXT NOT NULL, id TEXT NOT NULL, data TEXT, v INTEGER NOT NULL, at INTEGER NOT NULL, by TEXT, PRIMARY KEY (kind, id))`);
    sql.exec(`CREATE INDEX IF NOT EXISTS rec_v ON rec (v)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS seen (op TEXT PRIMARY KEY, at INTEGER NOT NULL)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS alias (kind TEXT NOT NULL, id TEXT NOT NULL, target TEXT NOT NULL, PRIMARY KEY (kind, id))`);
    sql.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS auth (hash TEXT PRIMARY KEY, member TEXT NOT NULL, at INTEGER NOT NULL, label TEXT)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS subs (endpoint TEXT PRIMARY KEY, member TEXT NOT NULL, json TEXT NOT NULL, at INTEGER NOT NULL)`);
    sql.exec(`CREATE TABLE IF NOT EXISTS sent (k TEXT PRIMARY KEY, at INTEGER NOT NULL)`);
  }

  // ---------- meta ----------
  meta(k: string): string | undefined {
    return this.sql.exec<{ v: string }>(`SELECT v FROM meta WHERE k = ?`, k)[0]?.v;
  }
  setMeta(k: string, v: string) {
    this.sql.exec(`INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v`, k, v);
  }
  metaJson<T>(k: string, fallback: T): T {
    const v = this.meta(k);
    try { return v ? JSON.parse(v) as T : fallback; } catch { return fallback; }
  }
  get seq(): number { return Number(this.meta('seq') ?? 0); }
  private nextSeq(): number { const n = this.seq + 1; this.setMeta('seq', String(n)); return n; }

  get initialized(): boolean { return this.meta('init') === '1'; }

  // ---------- auth ----------
  addToken(hash: string, member: MemberId, label = '', now = Date.now()) {
    this.sql.exec(`INSERT INTO auth (hash, member, at, label) VALUES (?, ?, ?, ?) ON CONFLICT(hash) DO UPDATE SET member = excluded.member`, hash, member, now, label);
  }
  memberForToken(hash: string): MemberId | undefined {
    return this.sql.exec<{ member: string }>(`SELECT member FROM auth WHERE hash = ?`, hash)[0]?.member;
  }
  devices(): { member: string; at: number; label: string }[] {
    return this.sql.exec(`SELECT member, at, label FROM auth ORDER BY at`);
  }

  // ---------- records ----------
  get(kind: Kind, id: string): Record<string, unknown> | null {
    const row = this.sql.exec<{ data: string | null }>(`SELECT data FROM rec WHERE kind = ? AND id = ?`, kind, id)[0];
    return row?.data ? JSON.parse(row.data) : null;
  }

  all<T = Record<string, unknown>>(kind: Kind): T[] {
    return this.sql.exec<{ data: string }>(`SELECT data FROM rec WHERE kind = ? AND data IS NOT NULL`, kind).map(r => JSON.parse(r.data) as T);
  }

  private write(kind: Kind, id: string, data: Record<string, unknown> | null, by: string | undefined, now: number): SyncRecord {
    const v = this.nextSeq();
    const json = data ? JSON.stringify(data) : null;
    this.sql.exec(
      `INSERT INTO rec (kind, id, data, v, at, by) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(kind, id) DO UPDATE SET data = excluded.data, v = excluded.v, at = excluded.at, by = excluded.by`,
      kind, id, json, v, now, by ?? null
    );
    return { kind, id, data, v, at: now, by };
  }

  /** Server-side writes (notices, summaries, actions from notifications). */
  put(kind: Kind, id: string, data: Record<string, unknown>, by?: string, now = Date.now()): SyncRecord {
    return this.write(kind, id, { ...data, id }, by, now);
  }
  patch(kind: Kind, id: string, data: Record<string, unknown>, by?: string, now = Date.now()): SyncRecord | null {
    const cur = this.get(kind, id);
    const next = applyOp(cur, { type: 'patch', id, data });
    return next ? this.write(kind, id, next, by, now) : null;
  }

  private target(kind: Kind, id: string): string {
    return this.sql.exec<{ target: string }>(`SELECT target FROM alias WHERE kind = ? AND id = ?`, kind, id)[0]?.target ?? id;
  }

  /**
   * Applies a batch of operations from a member's device, in order. Idempotent: an op id that was
   * already applied is skipped (retries after a lost response are safe).
   */
  applyOps(ops: Op[], member: MemberId, now = Date.now()): Applied[] {
    const out: Applied[] = [];
    for (const raw of ops) {
      if (!raw || typeof raw.opId !== 'string' || !KINDS.includes(raw.kind) || typeof raw.id !== 'string' || !raw.id || raw.id.length > 120) continue;
      if (!['put', 'patch', 'del', 'create'].includes(raw.type)) continue;
      if (this.sql.exec(`SELECT 1 AS x FROM seen WHERE op = ?`, raw.opId).length) continue;
      this.sql.exec(`INSERT INTO seen (op, at) VALUES (?, ?)`, raw.opId, now);
      const op: Op = { ...raw, by: member, id: this.target(raw.kind, raw.id) };
      if (op.data && JSON.stringify(op.data).length > MAX_RECORD_BYTES) continue;
      const before = this.get(op.kind, op.id);

      // Shopping list: never two open items with the same name. A second "eggs" merges into the first.
      if (op.kind === 'shop' && (op.type === 'put' || op.type === 'create') && !before && op.data) {
        const key = String(op.data.key ?? normName(String(op.data.name ?? '')));
        const dup = key && this.all<Record<string, unknown>>('shop').find(s => !s.bought && s.key === key && s.id !== op.id);
        if (dup) {
          const merged = applyOp(dup, { type: 'patch', id: String(dup.id), data: { urgent: dup.urgent || op.data.urgent || null, note: dup.note ?? op.data.note ?? null, qty: Math.max(Number(dup.qty ?? 1), Number(op.data.qty ?? 1)) } })!;
          const rec = this.write('shop', String(dup.id), merged, member, now);
          out.push({ before: dup, after: merged, op: { ...op, id: String(dup.id), type: 'patch' }, rec });
          this.sql.exec(`INSERT OR REPLACE INTO alias (kind, id, target) VALUES (?, ?, ?)`, 'shop', op.id, String(dup.id));
          // tell devices to drop the duplicate they created
          const tomb = this.write('shop', op.id, null, member, now);
          out.push({ before: null, after: null, op: { ...op, type: 'del' }, rec: tomb });
          continue;
        }
      }

      const after = applyOp(before, op);
      if (after === undefined) continue;
      const rec = this.write(op.kind, op.id, after, member, now);
      out.push({ before, after, op, rec });
    }
    return out;
  }

  changesSince(v: number, limit = 2000): { records: SyncRecord[]; v: number; more: boolean } {
    const rows = this.sql.exec<{ kind: Kind; id: string; data: string | null; v: number; at: number; by: string | null }>(
      `SELECT kind, id, data, v, at, by FROM rec WHERE v > ? ORDER BY v LIMIT ?`, v, limit + 1
    );
    const more = rows.length > limit;
    const records = rows.slice(0, limit).map(r => ({ kind: r.kind, id: r.id, data: r.data ? JSON.parse(r.data) : null, v: r.v, at: r.at, by: r.by ?? undefined }));
    return { records, v: records.length ? records[records.length - 1].v : Math.max(v, this.seq), more };
  }

  exportAll(): Record<string, unknown[]> {
    const out: Record<string, unknown[]> = {};
    for (const k of KINDS) out[k] = this.all(k);
    return out;
  }

  // ---------- push subscriptions ----------
  addSub(member: MemberId, sub: { endpoint: string }, now = Date.now()) {
    this.sql.exec(`INSERT INTO subs (endpoint, member, json, at) VALUES (?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET member = excluded.member, json = excluded.json, at = excluded.at`, sub.endpoint, member, JSON.stringify(sub), now);
  }
  removeSub(endpoint: string) { this.sql.exec(`DELETE FROM subs WHERE endpoint = ?`, endpoint); }
  subsFor(member: MemberId): { endpoint: string; keys: { p256dh: string; auth: string } }[] {
    return this.sql.exec<{ json: string }>(`SELECT json FROM subs WHERE member = ?`, member).map(r => JSON.parse(r.json));
  }
  hasSubs(): boolean { return this.sql.exec(`SELECT 1 AS x FROM subs LIMIT 1`).length > 0; }

  // ---------- "already sent" markers for reminders ----------
  wasSent(k: string): boolean { return this.sql.exec(`SELECT 1 AS x FROM sent WHERE k = ?`, k).length > 0; }
  markSent(k: string, now = Date.now()) { this.sql.exec(`INSERT OR REPLACE INTO sent (k, at) VALUES (?, ?)`, k, now); }
  sentKeys(): Set<string> { return new Set(this.sql.exec<{ k: string }>(`SELECT k FROM sent`).map(r => r.k)); }

  /** Housekeeping: forget op ids and sent markers older than 60 days. */
  prune(now = Date.now()) {
    const cutoff = now - 60 * 86400000;
    this.sql.exec(`DELETE FROM seen WHERE at < ?`, cutoff);
    this.sql.exec(`DELETE FROM sent WHERE at < ?`, cutoff);
  }
}
