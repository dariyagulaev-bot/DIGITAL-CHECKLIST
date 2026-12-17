import { describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { Store, type Sql } from './store';
import { instantFor, planTick, type Snapshot } from '../shared/notify';
import { zonedTime } from '../shared/dates';
import type { Member, Op, Task } from '../shared/types';

function sqlite(): Sql {
  const db = new DatabaseSync(':memory:');
  return { exec: (q: string, ...p: unknown[]) => (/^\s*(SELECT|INSERT[\s\S]*RETURNING)/i.test(q) ? db.prepare(q).all(...(p as never[])) : (db.prepare(q).run(...(p as never[])), [])) as never };
}

let k = 0;
const op = (o: Partial<Op> & Pick<Op, 'kind' | 'id' | 'type'>): Op => ({ opId: `op${k++}`, ts: 0, by: 'x', ...o });

describe('store: sync between two phones', () => {
  it('applies ops in order and serves changes since a version', () => {
    const s = new Store(sqlite());
    s.applyOps([op({ kind: 'product', id: 'eggs', type: 'put', data: { name: 'ביצים', status: 'ok', qty: 1 } })], 'daria');
    const v1 = s.seq;
    s.applyOps([op({ kind: 'product', id: 'eggs', type: 'patch', data: { status: 'out', qty: 0 } })], 'daria');
    const ch = s.changesSince(v1);
    expect(ch.records).toHaveLength(1);
    expect(ch.records[0].data).toMatchObject({ name: 'ביצים', status: 'out', qty: 0 });
    expect(s.changesSince(0).records).toHaveLength(1); // one row per record (latest state)
  });

  it('is idempotent: a retried batch is not applied twice', () => {
    const s = new Store(sqlite());
    const o = op({ kind: 'nudge', id: 'n1', type: 'create', data: { text: 'hi' } });
    expect(s.applyOps([o], 'daria')).toHaveLength(1);
    expect(s.applyOps([o], 'daria')).toHaveLength(0);
  });

  it('concurrent edits merge per field (later write wins per field)', () => {
    const s = new Store(sqlite());
    s.applyOps([op({ kind: 'task', id: 't', type: 'put', data: { title: 'a', notes: 'x', effort: 2 } })], 'daria');
    // both phones edited offline: Daria changed notes, Nadav changed effort
    s.applyOps([op({ kind: 'task', id: 't', type: 'patch', data: { notes: 'y' } })], 'daria');
    s.applyOps([op({ kind: 'task', id: 't', type: 'patch', data: { effort: 4 } })], 'nadav');
    expect(s.get('task', 't')).toMatchObject({ title: 'a', notes: 'y', effort: 4 });
  });

  it('the same occurrence done on both phones counts once', () => {
    const s = new Store(sqlite());
    s.applyOps([op({ kind: 'done', id: 't:2026-12-17', type: 'create', data: { by: 'daria' } })], 'daria');
    s.applyOps([op({ kind: 'done', id: 't:2026-12-17', type: 'create', data: { by: 'nadav' } })], 'nadav');
    expect(s.all('done')).toHaveLength(1);
    expect(s.get('done', 't:2026-12-17')).toMatchObject({ by: 'daria' });
  });

  it('prevents duplicate shopping items and redirects later edits', () => {
    const s = new Store(sqlite());
    s.applyOps([op({ kind: 'shop', id: 'a', type: 'create', data: { name: 'ביצים', key: 'ביצים', qty: 1 } })], 'daria');
    const res = s.applyOps([op({ kind: 'shop', id: 'b', type: 'create', data: { name: 'ביצים ', key: 'ביצים', qty: 2, urgent: true } })], 'nadav');
    expect(res.map(r => r.rec.id)).toEqual(['a', 'b']);
    expect(res[1].rec.data).toBeNull(); // tombstone for the duplicate
    expect(s.all('shop')).toHaveLength(1);
    expect(s.get('shop', 'a')).toMatchObject({ qty: 2, urgent: true });
    s.applyOps([op({ kind: 'shop', id: 'b', type: 'patch', data: { bought: true } })], 'nadav');
    expect(s.get('shop', 'a')).toMatchObject({ bought: true });
    // once bought, a new "eggs" is a new item
    s.applyOps([op({ kind: 'shop', id: 'c', type: 'create', data: { name: 'ביצים', key: 'ביצים', qty: 1 } })], 'daria');
    expect(s.all('shop')).toHaveLength(2);
  });

  it('deletes are tombstones that sync', () => {
    const s = new Store(sqlite());
    s.applyOps([op({ kind: 'event', id: 'e', type: 'put', data: { title: 'x' } })], 'daria');
    const v = s.seq;
    s.applyOps([op({ kind: 'event', id: 'e', type: 'del' })], 'nadav');
    expect(s.changesSince(v).records[0]).toMatchObject({ id: 'e', data: null });
    expect(s.all('event')).toHaveLength(0);
  });

  it('tokens map to members; unknown kinds are ignored', () => {
    const s = new Store(sqlite());
    s.addToken('h1', 'daria');
    expect(s.memberForToken('h1')).toBe('daria');
    expect(s.memberForToken('nope')).toBeUndefined();
    expect(s.applyOps([op({ kind: 'hack' as never, id: 'x', type: 'put', data: {} })], 'daria')).toHaveLength(0);
  });
});

const mem = (id: string, name: string, gender: 'f' | 'm', extra: Partial<Member> = {}): Member => ({
  id, name, gender, color: '#000', nagLevel: 4, quietFrom: '23:00', quietTo: '07:00', maxPerDay: 6, remindAt: '09:00', nagAt: '18:00',
  notify: { tasks: true, shopping: true, payments: true, summaries: true, nudges: true, events: true }, mode: 'normal', createdAt: 0, tz: 'Asia/Jerusalem', ...extra
});
const daria = mem('daria', 'דריה', 'f');
const nadav = mem('nadav', 'נדב', 'm');
const windows: Task = { id: 'w', title: 'ניקוי חלונות', emoji: '🪟', category: 'cleaning', assignee: 'nadav', recurrence: { type: 'monthly', anchor: 'completion' }, due: '2026-12-10', durationMin: 60, effort: 4, importance: 2, reminders: true, status: 'open', createdAt: 0 };

const snap = (extra: Partial<Snapshot> = {}): Snapshot => ({
  household: { id: 'main', name: 'הבית', tz: 'Asia/Jerusalem', weekStart: 0, gamification: true, shopRemindHours: 48, nudgeLimitPerHour: 3, createdAt: 0 },
  members: [daria, nadav], tasks: [], shop: [], products: [], expenses: [], events: [], appliances: [], done: [], overrides: [],
  sent: new Set(), recent: {}, sentToday: {}, lastAutoAt: {}, ...extra
});
const at = (day: string, time: string) => zonedTime(day, time, 'Asia/Jerusalem');

describe('instant notifications', () => {
  it('"Daria finished the eggs" goes to Nadav', () => {
    const out = instantFor({ kind: 'product', before: { status: 'ok' }, after: { id: 'eggs', name: 'ביצים', emoji: '🥚', status: 'out' }, by: 'daria' }, { members: [daria, nadav] });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ to: 'nadav', kind: 'shopping' });
    expect(out[0].body).toBe('דריה סיימה את הביצים 🥚 צריך לקנות!');
  });
  it('"I am at the supermarket" goes to the partner, gendered', () => {
    const out = instantFor({ kind: 'trip', before: null, after: { id: 't', by: 'nadav', startedAt: 1 }, by: 'nadav' }, { members: [daria, nadav] });
    expect(out[0]).toMatchObject({ to: 'daria' });
    expect(out[0].body).toBe('נדב נמצא עכשיו בסופר. זה הזמן להוסיף דברים שחסרים בבית.');
  });
  it('items added while the partner is shopping are pushed live', () => {
    const out = instantFor({ kind: 'shop', before: null, after: { id: 's', name: 'חלב', qty: 2 }, by: 'daria' }, { members: [daria, nadav], openTrips: [{ id: 't', by: 'nadav', startedAt: 1 }] });
    expect(out[0]).toMatchObject({ to: 'nadav', url: '#/shop?mode=store' });
  });
  it('doing the partner\'s task tells them who got the credit', () => {
    const out = instantFor({ kind: 'done', before: null, after: { id: 'w:1', title: 'ניקוי חלונות', by: 'daria', responsible: 'nadav', taskId: 'w' }, by: 'daria' }, { members: [daria, nadav] });
    expect(out[0].to).toBe('nadav');
    expect(out[0].title).toContain('דריה עשתה');
  });
});

describe('scheduled reminders', () => {
  it('due-day reminder at the member\'s reminder time, once', () => {
    const t = { ...windows, due: '2026-12-17' };
    expect(planTick(snap({ tasks: [t] }), at('2026-12-17', '08:00')).out).toHaveLength(0);
    const r = planTick(snap({ tasks: [t] }), at('2026-12-17', '09:05'));
    expect(r.out).toHaveLength(1);
    expect(r.out[0]).toMatchObject({ to: 'nadav', key: 'due:w:2026-12-17:nadav', taskAct: { taskId: 'w' } });
    expect(planTick(snap({ tasks: [t], sent: new Set(['due:w:2026-12-17:nadav']) }), at('2026-12-17', '09:20')).out).toHaveLength(0);
  });
  it('overdue ladder escalates on day 7 in the evening', () => {
    const r = planTick(snap({ tasks: [windows] }), at('2026-12-17', '18:30'), () => 0.99);
    expect(r.out[0].key).toBe('late:w:2026-12-10:7:nadav');
    expect(r.out[0].title).toContain('7 ימים');
    expect(planTick(snap({ tasks: [windows] }), at('2026-12-18', '18:30')).out).toHaveLength(0); // day 8: no nag
  });
  it('quiet hours, vacation, snooze and the daily cap', () => {
    const t = { ...windows, due: '2026-12-17' };
    expect(planTick(snap({ tasks: [t] }), at('2026-12-17', '23:30')).out).toHaveLength(0);
    expect(planTick(snap({ tasks: [t], members: [daria, { ...nadav, mode: 'vacation' }] }), at('2026-12-17', '10:00')).out).toHaveLength(0);
    expect(planTick(snap({ tasks: [{ ...t, snoozedUntil: at('2026-12-17', '11:00') }] }), at('2026-12-17', '10:00')).out).toHaveLength(0);
    expect(planTick(snap({ tasks: [t], sentToday: { nadav: 6 } }), at('2026-12-17', '10:00')).out).toHaveLength(0);
  });
  it('shared tasks remind both', () => {
    const t = { ...windows, assignee: 'both' as const, due: '2026-12-17' };
    expect(planTick(snap({ tasks: [t] }), at('2026-12-17', '10:00')).out.map(o => o.to).sort()).toEqual(['daria', 'nadav']);
  });
  it('weekly summary on Saturday 20:00, once', () => {
    const r = planTick(snap(), at('2026-12-19', '20:05'));
    expect(r.summary?.week).toBe('2026-12-13');
    expect(planTick(snap({ sent: new Set(['week:2026-12-19']) }), at('2026-12-19', '20:20')).summary).toBeUndefined();
    expect(planTick(snap(), at('2026-12-18', '20:05')).summary).toBeUndefined();
  });
  it('payments: 3 days before and on the day', () => {
    const e = { id: 'e', title: 'חשמל', amount: 420, category: 'electric', date: '2026-12-01', dueDate: '2026-12-20', split: { type: 'equal' as const }, paid: false, createdAt: 0 };
    expect(planTick(snap({ expenses: [e] }), at('2026-12-17', '09:30')).out[0].body).toContain('בעוד 3 ימים');
    expect(planTick(snap({ expenses: [{ ...e, paid: true }] }), at('2026-12-17', '09:30')).out).toHaveLength(0);
  });
  it('shopping items waiting more than 48h remind the partner after 17:00', () => {
    const item = { id: 's', name: 'ביצים', key: 'ביצים', aisle: 'dairy', qty: 1, requestedBy: 'daria', addedAt: at('2026-12-14', '10:00') };
    const out = planTick(snap({ shop: [item] }), at('2026-12-17', '17:30')).out;
    expect(out.map(o => o.to)).toEqual(['nadav']);
  });
});
