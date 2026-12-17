import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';
import { getSession } from './session';
import { syncSoon } from './sync';
import { applyOp, forWire } from '../../shared/merge';
import type { Kind, KindMap, Op, OpType } from '../../shared/types';

/** Reading (live, offline-first) and writing (optimistic, queued, undoable) household records. */

type Data = Record<string, unknown>;

function overlay(base: Map<string, Data | null>, ops: Op[]): Map<string, Data | null> {
  for (const op of ops) {
    const next = applyOp(base.get(op.id) ?? null, op);
    if (next !== undefined) base.set(op.id, next);
  }
  return base;
}

export async function readKind<K extends Kind>(kind: K): Promise<KindMap[K][]> {
  const [rows, ops] = await Promise.all([db.rec.where('kind').equals(kind).toArray(), db.outbox.where('kind').equals(kind).sortBy('seq')]);
  const m = overlay(new Map(rows.map(r => [r.id, r.data])), ops);
  return [...m.values()].filter(Boolean) as unknown as KindMap[K][];
}

export async function readOne<K extends Kind>(kind: K, id: string): Promise<KindMap[K] | undefined> {
  const [row, ops] = await Promise.all([db.rec.get(`${kind}:${id}`), db.outbox.where('kind').equals(kind).sortBy('seq')]);
  const m = overlay(new Map([[id, row?.data ?? null]]), ops.filter(o => o.id === id));
  return (m.get(id) ?? undefined) as unknown as KindMap[K] | undefined;
}

const EMPTY: never[] = [];

export function useKind<K extends Kind>(kind: K): KindMap[K][] {
  return useLiveQuery(() => readKind(kind), [kind]) ?? (EMPTY as KindMap[K][]);
}

/** undefined while loading */
export function useKindLoaded<K extends Kind>(kind: K): KindMap[K][] | undefined {
  return useLiveQuery(() => readKind(kind), [kind]);
}

export function useOne<K extends Kind>(kind: K, id: string | undefined): KindMap[K] | undefined {
  return useLiveQuery(() => (id ? readOne(kind, id) : undefined), [kind, id]);
}

// ---------------- writes ----------------

export interface Change { kind: Kind; id: string; type: OpType; data?: Data }

let opCounter = 0;
export function newId(prefix = ''): string {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** Apply changes now (optimistically) and queue them for the server. Returns an undo function. */
export async function mutate(changes: Change[]): Promise<() => Promise<void>> {
  const me = getSession()?.me ?? 'unknown';
  const inverse: Change[] = [];
  await db.transaction('rw', db.rec, db.outbox, async () => {
    for (const c of changes) {
      const before = (await readOne(c.kind, c.id)) as Data | undefined;
      if (c.type === 'patch') {
        if (!before) continue;
        const prev: Data = {};
        for (const k of Object.keys(c.data ?? {})) prev[k] = before[k] ?? null;
        inverse.unshift({ kind: c.kind, id: c.id, type: 'patch', data: prev });
      } else if (c.type === 'del') {
        if (before) inverse.unshift({ kind: c.kind, id: c.id, type: 'put', data: before });
      } else if (c.type === 'create' && before) {
        continue;
      } else {
        inverse.unshift(before ? { kind: c.kind, id: c.id, type: 'put', data: before } : { kind: c.kind, id: c.id, type: 'del' });
      }
      await db.outbox.add({
        opId: `${me}-${Date.now().toString(36)}-${(opCounter++).toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        kind: c.kind, id: c.id, type: c.type, data: c.data ? forWire(c.data) : undefined, ts: Date.now(), by: me
      });
    }
  });
  syncSoon();
  return async () => { if (inverse.length) await mutate(inverse); };
}

export const put = <K extends Kind>(kind: K, id: string, data: Partial<KindMap[K]>) => mutate([{ kind, id, type: 'put', data: data as Data }]);
export const create = <K extends Kind>(kind: K, id: string, data: Partial<KindMap[K]>) => mutate([{ kind, id, type: 'create', data: data as Data }]);
export const patch = <K extends Kind>(kind: K, id: string, data: Partial<KindMap[K]>) => mutate([{ kind, id, type: 'patch', data: data as Data }]);
export const del = (kind: Kind, id: string) => mutate([{ kind, id, type: 'del' }]);

/** Per-member synced preferences (home card order, theme). Creates the record on first use. */
export async function savePrefs(memberId: string, data: Partial<KindMap['prefs']>) {
  const cur = await readOne('prefs', memberId);
  return cur ? patch('prefs', memberId, data) : put('prefs', memberId, { id: memberId, ...data });
}
