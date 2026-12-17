import Dexie, { type EntityTable } from 'dexie';
import type { Kind, Op } from '../../shared/types';

/**
 * The phone's copy of the household. `rec` mirrors the server (last known state), `outbox` holds
 * changes made on this phone that the server has not confirmed yet. What the app shows is
 * rec + outbox replayed in order, so it works offline and never loses a change.
 */

export interface LocalRec {
  key: string; // `${kind}:${id}`
  kind: Kind;
  id: string;
  data: Record<string, unknown> | null;
  v: number;
}

export interface OutboxOp extends Op { seq?: number }

export interface MetaRow { k: string; v: unknown }

export class NadDB extends Dexie {
  rec!: EntityTable<LocalRec, 'key'>;
  outbox!: EntityTable<OutboxOp, 'seq'>;
  meta!: EntityTable<MetaRow, 'k'>;

  constructor(name = 'nadnadav') {
    super(name);
    this.version(1).stores({
      rec: 'key, kind',
      outbox: '++seq, kind, opId',
      meta: 'k'
    });
  }
}

export const db = new NadDB();
