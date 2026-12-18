import { describe, expect, it } from 'vitest';
import { NUDGE_CATS, QUICK_REPLIES } from './nudgebank';
import { availableLines, buildContext, fits, nextNudgeAt, nudgeStep, nudgeTitle, nudgeVars, quickReplyText, replyPatch, suggestCats, surprise, type NudgeContext } from './nudges';
import { render, seeded } from './tease';
import { zonedTime } from './dates';
import type { Completion, Member, Nudge, Product, Task } from './types';

const mem = (id: string, name: string, gender: 'f' | 'm', extra: Partial<Member> = {}): Member => ({
  id, name, gender, color: '#000', nagLevel: 4, quietFrom: '23:00', quietTo: '07:00', maxPerDay: 6, remindAt: '09:00', nagAt: '18:00',
  notify: { tasks: true, shopping: true, payments: true, summaries: true, nudges: true, events: true }, mode: 'normal', createdAt: 0, tz: 'Asia/Jerusalem', ...extra
});
const daria = mem('daria', 'דריה', 'f');
const nadav = mem('nadav', 'נדב', 'm');
const windows: Task = { id: 'w', title: 'ניקוי חלונות', emoji: '🪟', category: 'cleaning', assignee: 'nadav', recurrence: { type: 'monthly', anchor: 'completion' }, due: '2026-12-10', durationMin: 60, effort: 4, importance: 2, reminders: true, status: 'open', createdAt: 0 };
const eggs: Product = { id: 'eggs', name: 'ביצים', category: 'dairy', qty: 0, desiredQty: 1, status: 'out', createdAt: 0 };
let k = 0;
const done = (by: string, day: string): Completion => ({ id: `c${k++}`, taskId: 'x', title: 'x', category: 'cleaning', by, at: 0, day, late: false, lateDays: 0, minutes: 10, effort: 2, weight: 2, points: 10 });
const history = () => {
  const d: Completion[] = [];
  for (const day of ['2026-11-30', '2026-12-07', '2026-12-14']) {
    for (let i = 0; i < 8; i++) d.push(done('daria', day));
    for (let i = 0; i < 2; i++) d.push(done('nadav', day));
  }
  return d;
};
const at = (day: string, t: string) => zonedTime(day, t, 'Asia/Jerusalem');

describe('nudge phrase bank', () => {
  it('has 300+ lines in the 17 requested categories', () => {
    expect(NUDGE_CATS.map(c => c.id)).toEqual(['clean', 'laundry', 'dishes', 'shopping', 'cooking', 'trash', 'shower', 'windows', 'late', 'unfair', 'procrastination', 'general', 'weekly', 'monthly', 'motivation', 'comeback', 'praise']);
    expect(NUDGE_CATS.reduce((a, c) => a + c.lines.length, 0)).toBeGreaterThanOrEqual(300);
    for (const c of NUDGE_CATS) expect(c.lines.length, c.id).toBeGreaterThanOrEqual(17);
  });
  it('no duplicate lines', () => {
    const all = NUDGE_CATS.flatMap(c => c.lines.map(l => l.t));
    expect(new Set(all).size).toBe(all.length);
  });
  it('every line and title renders cleanly for every gender combination', () => {
    const vars = { name: 'נדב', me: 'דריה', sender: 'דריה', task: '״כביסה״', taskb: 'כביסה', days: 4, item: 'ביצים', pct: 25, opct: 75, gap: 50, c: 2, oc: 6, weeks: 3, open: 4, daysLeft: 3, mpct: 30, mopct: 70, mc: 9, moc: 21 };
    for (const c of NUDGE_CATS) for (const t of [...c.lines.map(l => l.t), ...c.titles]) for (const to of ['f', 'm'] as const) for (const S of ['f', 'm'] as const) {
      const out = render(t, { vars, genders: { to, S } });
      expect(out, t).not.toMatch(/[{}[\]|]/);
      expect(out, t).not.toMatch(/\S\/[הת]\b/);
    }
  });
  it('quick replies, gendered by who replies and who nudged', () => {
    expect(QUICK_REPLIES).toHaveLength(8);
    expect(quickReplyText('right', nadav, daria)).toBe('הפעם דריה צודקת');
    expect(quickReplyText('mercy', nadav, daria)).toBe('מבקש רחמים 🙏');
    expect(quickReplyText('mercy', daria, nadav)).toBe('מבקשת רחמים 🙏');
  });
});

describe('fitting lines to the real data', () => {
  const base = (extra: Partial<Parameters<typeof buildContext>[0]> = {}) =>
    buildContext({ receiver: nadav, sender: daria, done: history(), tasks: [windows], today: '2026-12-17', ...extra });

  it('computes shares, streak, lateness and open tasks', () => {
    const c = base({ task: windows });
    expect(c.week).toMatchObject({ pct: 20, opct: 80 });
    expect(c.weeks).toBe(3);
    expect(c.lateDays).toBe(7);
    expect(c.open).toBe(1);
    expect(nudgeVars(c)).toMatchObject({ name: 'נדב', me: 'דריה', days: 7, weeks: 3, gap: 60, task: '״ניקוי חלונות״' });
  });
  it('a line is offered only when its data exists', () => {
    const noTask = base();
    expect(fits('{name}, {task} באיחור', nudgeVars(noTask))).toBe(false);
    expect(availableLines('late', noTask).every(l => !/\{task\}|\{days\}/.test(l.t))).toBe(true);
    expect(availableLines('shopping', noTask).some(l => l.t.includes('{item}'))).toBe(false);
    expect(availableLines('shopping', base({ product: eggs })).some(l => l.text.includes('ביצים'))).toBe(true);
    const fresh = buildContext({ receiver: nadav, sender: daria, done: [], tasks: [], today: '2026-12-17' });
    expect(availableLines('unfair', fresh).every(l => !/\{(pct|opct|weeks|gap)\}/.test(l.t))).toBe(true);
  });
  it('suggests categories from the situation', () => {
    expect(suggestCats(base({ task: windows })).slice(0, 2)).toEqual(['late', 'windows']);
    expect(suggestCats(base({ product: eggs }))[0]).toBe('shopping');
    expect(suggestCats(base())).toContain('unfair');
  });
  it('"surprise me" fills real numbers, respects the level and avoids recent lines', () => {
    const c: NudgeContext = base({ task: windows });
    const seen = new Set<string>();
    const rand = seeded('surprise');
    for (let i = 0; i < 30; i++) {
      const s = surprise(c, { rand, maxLevel: 3, recent: [...seen] });
      expect(s).toBeTruthy();
      expect(s!.l).toBeLessThanOrEqual(3);
      expect(s!.text).not.toMatch(/[{}[\]]/);
      seen.add(s!.id);
    }
    expect(seen.size).toBeGreaterThan(20); // no frequent repeats
  });
});

const nudge = (extra: Partial<Nudge> = {}): Nudge => ({ id: 'n', from: 'daria', to: 'nadav', kind: 'custom', text: 'נו', at: at('2026-12-17', '10:00'), status: 'pending', sentCount: 0, ...extra });
const step = (n: Nudge, now: number, extra: Partial<Parameters<typeof nudgeStep>[1]> = {}) => nudgeStep(n, { now, receiver: nadav, householdTz: 'Asia/Jerusalem', sentToday: 0, ...extra });

describe('sending, scheduling and repeating', () => {
  it('sends a new nudge right away', () => {
    const s = step(nudge(), at('2026-12-17', '10:00'));
    expect(s).toMatchObject({ send: true, patch: { status: 'sent', sentCount: 1 } });
  });
  it('waits for a scheduled time', () => {
    const n = nudge({ status: 'scheduled', sendAt: at('2026-12-17', '18:00') });
    expect(step(n, at('2026-12-17', '17:59'))).toBeNull();
    expect(step(n, at('2026-12-17', '18:00'))?.send).toBe(true);
    expect(nextNudgeAt([n])).toBe(at('2026-12-17', '18:00'));
  });
  it('defers to the end of the receiver\'s quiet hours, and to the end of a mute', () => {
    expect(step(nudge(), at('2026-12-17', '23:30'))).toEqual({ send: false, patch: { nextAt: at('2026-12-18', '07:00') } });
    expect(step(nudge(), at('2026-12-18', '05:00'))).toEqual({ send: false, patch: { nextAt: at('2026-12-18', '07:00') } });
    const mute = at('2026-12-17', '12:00');
    expect(step(nudge(), at('2026-12-17', '10:00'), { receiver: { ...nadav, muteUntil: mute } })).toEqual({ send: false, patch: { nextAt: mute } });
  });
  it('repeats while the task is open, and stops by itself when it is done', () => {
    let n = nudge({ taskId: 'w', repeat: { everyMin: 120, max: 3 } });
    const t0 = at('2026-12-17', '10:00');
    const s1 = step(n, t0, { task: windows })!;
    expect(s1.patch).toMatchObject({ status: 'active', sentCount: 1, nextAt: t0 + 120 * 60000 });
    n = { ...n, ...s1.patch };
    expect(step(n, t0 + 60 * 60000, { task: windows })).toBeNull();
    const s2 = step(n, t0 + 120 * 60000, { task: windows })!;
    expect(s2.patch.sentCount).toBe(2);
    n = { ...n, ...s2.patch };
    expect(nudgeTitle(n)).toContain('תזכורת 3');
    // task done → stopped, nothing sent
    expect(step(n, t0 + 240 * 60000, { task: { ...windows, lastDoneAt: t0 + 200 * 60000 } })).toEqual({ send: false, patch: { status: 'stopped', stopReason: 'done', nextAt: undefined } });
    // or the maximum is reached
    const s3 = step(n, t0 + 240 * 60000, { task: windows })!;
    expect(s3.patch).toMatchObject({ status: 'stopped', stopReason: 'max', sentCount: 3 });
  });
  it('repeats respect the receiver\'s daily limit and vacation mode', () => {
    const n = nudge({ taskId: 'w', repeat: { everyMin: 60, max: 5 }, status: 'active', sentCount: 2, nextAt: at('2026-12-17', '12:00') });
    expect(step(n, at('2026-12-17', '12:00'), { task: windows, sentToday: 6 })).toEqual({ send: false, patch: { nextAt: at('2026-12-18', '09:00') } });
    expect(step(n, at('2026-12-17', '12:00'), { task: windows, receiver: { ...nadav, mode: 'vacation' } })?.send).toBe(false);
  });
  it('a product nudge stops when the product is bought; canceled nudges are ignored', () => {
    const n = nudge({ productId: 'eggs', repeat: { everyMin: 240, max: 4 } });
    expect(step(n, at('2026-12-17', '11:00'), { product: { ...eggs, status: 'bought', lastBought: at('2026-12-17', '10:30') } })?.patch).toMatchObject({ status: 'stopped', stopReason: 'bought' });
    expect(step(nudge({ status: 'canceled' }), at('2026-12-17', '11:00'))).toBeNull();
    expect(step(nudge({ status: undefined }), at('2026-12-17', '11:00'))).toBeNull(); // legacy, already sent
  });
  it('quick replies: "done" stops repeats, "5 minutes" delays the next one', () => {
    const n = nudge({ status: 'active', repeat: { everyMin: 60, max: 5 }, sentCount: 1 });
    const now = at('2026-12-17', '12:00');
    expect(replyPatch(n, 'done', 'כבר ביצעתי ✓', now)).toMatchObject({ status: 'stopped', stopReason: 'done', replyKey: 'done', openedAt: now });
    expect(replyPatch(n, '5min', 'עוד חמש דקות', now)).toMatchObject({ nextAt: now + 20 * 60000, plannedAt: now + 5 * 60000 });
  });
});
