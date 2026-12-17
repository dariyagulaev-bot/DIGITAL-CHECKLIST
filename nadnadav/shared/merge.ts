import type { Op } from './types';

/**
 * How one operation changes a record. Same rules on the server (authoritative) and on the device
 * (optimistic view = server copy + pending operations replayed in order).
 * - put: replace the record
 * - create: only if it does not exist yet (first writer wins: a task occurrence done on both phones counts once)
 * - patch: shallow field merge, later writes win per field; null removes a field
 * - del: tombstone
 * Returns `undefined` when the op does nothing.
 */
export function applyOp(existing: Record<string, unknown> | null | undefined, op: Pick<Op, 'type' | 'data' | 'id'>): Record<string, unknown> | null | undefined {
  switch (op.type) {
    case 'put':
      return clean({ ...(op.data ?? {}), id: op.id });
    case 'create':
      if (existing) return undefined;
      return clean({ ...(op.data ?? {}), id: op.id });
    case 'patch': {
      if (!existing) return undefined;
      return clean({ ...existing, ...(op.data ?? {}), id: op.id });
    }
    case 'del':
      return existing ? null : undefined;
  }
}

function clean(o: Record<string, unknown>): Record<string, unknown> {
  for (const k of Object.keys(o)) if (o[k] === null || o[k] === undefined) delete o[k];
  return o;
}

/** Turn `undefined` into `null` so "remove this field" survives JSON. */
export function forWire(patch: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) out[k] = v === undefined ? null : v;
  return out;
}

export const MAX_RECORD_BYTES = 900_000;
export const MAX_OPS_PER_BATCH = 500;
