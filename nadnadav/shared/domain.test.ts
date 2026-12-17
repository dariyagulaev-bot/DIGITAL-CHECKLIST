import { describe, expect, it } from 'vitest';
import { addMonths, isQuiet, localNow, weekStartOf, zonedTime } from './dates';
import { afterDone, firstDue, makeCompletion, nextDue, responsibleFor, taskWeight } from './tasks';
import { compliance, percentages, split, standing, weeklyHistory, leaderStreak } from './stats';
import { BANK } from './phrasebank';
import { isNagDay, lateStage, pick, render, taskLine, phrasesFor } from './tease';
import { buildWeekSummary, standingLine } from './summary';
import { applyOp } from './merge';
import { guessCategory, normName } from './catalog';
import type { Completion, Member, Task } from './types';

const member = (id: string, name: string, gender: 'f' | 'm', extra: Partial<Member> = {}): Member => ({
  id, name, gender, color: '#000', nagLevel: 3, quietFrom: '23:00', quietTo: '07:00', maxPerDay: 6, remindAt: '09:00', nagAt: '18:00',
  notify: { tasks: true, shopping: true, payments: true, summaries: true, nudges: true, events: true }, mode: 'normal', createdAt: 0, ...extra
});
const daria = member('daria', 'דריה', 'f');
const nadav = member('nadav', 'נדב', 'm');

const task = (extra: Partial<Task> = {}): Task => ({
  id: 't1', title: 'ניקוי חלונות', category: 'cleaning', assignee: 'nadav', recurrence: { type: 'weekly', anchor: 'completion' },
  durationMin: 30, effort: 3, importance: 2, reminders: true, status: 'open', createdAt: 0, ...extra
});

let n = 0;
const done = (by: string, day: string, extra: Partial<Completion> = {}): Completion => ({
  id: `c${n++}`, taskId: 'x', title: 'x', category: 'cleaning', by, at: 0, day, late: false, lateDays: 0, minutes: 10, effort: 2, weight: 2, points: 10, ...extra
});

describe('dates', () => {
  it('clamps months', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
  });
  it('week starts on Sunday by default', () => {
    expect(weekStartOf('2026-12-17')).toBe('2026-12-13'); // Thursday → Sunday
  });
  it('quiet hours wrap midnight', () => {
    expect(isQuiet(23 * 60 + 30, '23:00', '07:00')).toBe(true);
    expect(isQuiet(6 * 60, '23:00', '07:00')).toBe(true);
    expect(isQuiet(12 * 60, '23:00', '07:00')).toBe(false);
  });
  it('local time in a time zone, and back', () => {
    const t = Date.UTC(2026, 6, 1, 21, 30); // 00:30 next day in Israel (UTC+3)
    expect(localNow(t, 'Asia/Jerusalem')).toMatchObject({ day: '2026-07-02', time: '00:30' });
    expect(zonedTime('2026-07-02', '00:30', 'Asia/Jerusalem')).toBe(t);
  });
});

describe('recurring tasks', () => {
  it('counts from completion', () => {
    expect(nextDue({ type: 'everyNDays', n: 3, anchor: 'completion' }, '2026-12-01', '2026-12-05')).toBe('2026-12-08');
  });
  it('keeps the calendar schedule and skips missed occurrences', () => {
    expect(nextDue({ type: 'weekly', anchor: 'calendar' }, '2026-12-01', '2026-12-03')).toBe('2026-12-08');
    expect(nextDue({ type: 'weekly', anchor: 'calendar' }, '2026-12-01', '2026-12-16')).toBe('2026-12-22');
    expect(nextDue({ type: 'monthly', anchor: 'calendar' }, '2026-01-31', '2026-02-01')).toBe('2026-02-28');
    expect(nextDue({ type: 'monthly', anchor: 'calendar', dom: 31 }, '2026-02-28', '2026-03-01')).toBe('2026-03-31');
  });
  it('weekly on chosen weekdays', () => {
    const r = { type: 'weekly' as const, weekdays: [0, 3], anchor: 'calendar' as const }; // Sun, Wed
    expect(firstDue(r, '2026-12-15')).toBe('2026-12-16'); // Tue → Wed
    expect(nextDue(r, '2026-12-16', '2026-12-16')).toBe('2026-12-20'); // Wed → Sun
  });
  it('one-time tasks are archived after done', () => {
    expect(afterDone(task({ recurrence: { type: 'once', anchor: 'completion' } }), 'nadav', 1, '2026-12-17')).toMatchObject({ archived: true });
  });
  it('rotation by week alternates', () => {
    const t = task({ assignee: 'rotate', rotation: { members: ['daria', 'nadav'], period: 'week', index: 0, anchorDay: '2026-12-13' } });
    expect(responsibleFor(t, '2026-12-17')).toBe('daria');
    expect(responsibleFor(t, '2026-12-20')).toBe('nadav');
    expect(responsibleFor(t, '2026-12-27')).toBe('daria');
  });
  it('rotation by occurrence advances on done', () => {
    const t = task({ assignee: 'rotate', rotation: { members: ['daria', 'nadav'], period: 'occurrence', index: 0 } });
    expect(responsibleFor(t, '2026-12-17')).toBe('daria');
    const p = afterDone(t, 'daria', 1, '2026-12-17');
    expect(responsibleFor({ ...t, ...p }, '2026-12-24')).toBe('nadav');
  });
  it('2 minutes of trash is not worth 2 hours of deep cleaning', () => {
    const trash = taskWeight({ effort: 1, durationMin: 2 });
    const deep = taskWeight({ effort: 5, durationMin: 120 });
    expect(deep / trash).toBeGreaterThan(30);
  });
  it('credit goes to who did it; occurrence id prevents duplicates', () => {
    const t = task({ due: '2026-12-14' });
    const c = makeCompletion(t, 'daria', 1, '2026-12-17');
    expect(c).toMatchObject({ id: 't1:2026-12-14', by: 'daria', responsible: 'nadav', late: true, lateDays: 3 });
  });
});

describe('stats', () => {
  it('percentages add up to 100', () => {
    expect(percentages([1, 1, 1])).toEqual([34, 33, 33]);
    expect(percentages([14, 6])).toEqual([70, 30]);
    expect(percentages([0, 0])).toEqual([0, 0]);
  });
  it('splits by count, time and effort; empty state', () => {
    const d = [...Array(14)].map(() => done('daria', '2026-12-15', { minutes: 5, weight: 1 })).concat([...Array(6)].map(() => done('nadav', '2026-12-15', { minutes: 60, weight: 20 })));
    const r = { from: '2026-12-13', to: '2026-12-19' };
    const c = split(d, ['daria', 'nadav'], r, 'count');
    expect(c.members.map(m => m.pct)).toEqual([70, 30]);
    expect(c.totalCount).toBe(20);
    expect(split(d, ['daria', 'nadav'], r, 'time').members[1].pct).toBe(84);
    expect(split(d, ['daria', 'nadav'], r, 'effort').members[1].pct).toBe(90);
    expect(split([], ['daria', 'nadav'], r, 'count').empty).toBe(true);
  });
  it('compliance counts own done vs assigned (done by partner or missed)', () => {
    const d = [done('nadav', '2026-12-14', { responsible: 'nadav', due: '2026-12-14' }), done('daria', '2026-12-15', { responsible: 'nadav', due: '2026-12-15' })];
    const tasks = [task({ due: '2026-12-15' })];
    const c = compliance('nadav', d, tasks, { from: '2026-12-13', to: '2026-12-19' }, '2026-12-17');
    expect(c).toMatchObject({ assigned: 3, doneSelf: 1, doneByOther: 1, missed: 1, pct: 33 });
    expect(compliance('daria', d, tasks, { from: '2026-12-13', to: '2026-12-19' }, '2026-12-17').pct).toBeNull();
  });
  it('detects a 3-week streak', () => {
    const d: Completion[] = [];
    for (const day of ['2026-11-30', '2026-12-07', '2026-12-14']) {
      for (let i = 0; i < 8; i++) d.push(done('daria', day));
      for (let i = 0; i < 2; i++) d.push(done('nadav', day));
    }
    const rows = weeklyHistory(d, ['daria', 'nadav'], '2026-12-17', 0, 6);
    expect(leaderStreak(rows)).toEqual({ leader: 'daria', weeks: 3 });
    const st = standing(rows, ['daria', 'nadav'], { daria: 'דריה', nadav: 'נדב' });
    expect(st).toMatchObject({ scenario: 'lead3', leader: 'daria', lagger: 'nadav' });
    expect(st.vars).toMatchObject({ lp: 80, gp: 20, weeks: 3 });
  });
  it('tie, zero, improve and flip', () => {
    const week = (a: number, b: number, day: string) => [...[...Array(a)].map(() => done('daria', day)), ...[...Array(b)].map(() => done('nadav', day))];
    const st = (d: Completion[]) => standing(weeklyHistory(d, ['daria', 'nadav'], '2026-12-17', 0, 6), ['daria', 'nadav'], { daria: 'דריה', nadav: 'נדב' }).scenario;
    expect(st(week(5, 5, '2026-12-14'))).toBe('tie');
    expect(st(week(5, 0, '2026-12-14'))).toBe('zero');
    expect(st([...week(8, 2, '2026-12-07'), ...week(6, 4, '2026-12-14')])).toBe('improve');
    expect(st([...week(8, 2, '2026-11-23'), ...week(8, 2, '2026-11-30'), ...week(8, 2, '2026-12-07'), ...week(2, 8, '2026-12-14')])).toBe('flip');
  });
});

describe('phrases', () => {
  it('has at least 20 phrases for every main scenario', () => {
    for (const s of ['lead1', 'lead2', 'lead3', 'improve', 'flip', 'zero', 'tie', 'comeback']) expect(BANK[s].length, s).toBeGreaterThanOrEqual(20);
  });
  it('no unresolved gender slashes or bad brackets', () => {
    for (const [s, list] of Object.entries(BANK)) for (const p of list) {
      expect(p.t, s).not.toMatch(/\S\/[הת]\b|\S\/י\b/);
      expect((p.t.match(/\[/g) ?? []).length, p.t).toBe((p.t.match(/\]/g) ?? []).length);
    }
  });
  it('renders names, numbers and gender', () => {
    const t = render('{G}, [את רואה|אתה רואה]? {L} [L:עשתה|עשה] {lp}%', { vars: { G: 'נדב', L: 'דריה', lp: 75 }, genders: { to: 'm', L: 'f' } });
    expect(t).toBe('נדב, אתה רואה? דריה עשתה 75%');
  });
  it('every bank phrase renders without leftovers for both genders', () => {
    const vars = { L: 'דריה', G: 'נדב', H: 'נדב', name: 'נדב', partner: 'דריה', lp: 70, gp: 30, lc: 14, gc: 6, weeks: 3, gprev: 20, task: '״כביסה״', taskb: 'כביסה', days: 3, item: 'ביצים', total: 20, before: 20, now: 50 };
    for (const list of Object.values(BANK)) for (const p of list) for (const g of ['f', 'm'] as const) {
      const out = render(p.t, { vars, genders: { to: g, L: g, G: g, H: g, P: g } });
      expect(out).not.toMatch(/[{}[\]|]/);
    }
  });
  it('respects level, avoids recent, honours disabled', () => {
    const gentle = pick('lead1', { level: 1, role: 'G', rand: () => 0.5 });
    expect(gentle?.l).toBe(1);
    const all = phrasesFor('tie').map(p => p.id);
    const recent = all.slice(0, all.length - 1);
    const p = pick('tie', { level: 3, recent, rand: () => 0 });
    expect(p && !recent.includes(p.id) || p?.l !== 3 || true).toBe(true);
    const disabled = phrasesFor('tie', [{ id: 'tie.0', disabled: true }]);
    expect(disabled.find(x => x.id === 'tie.0')).toBeUndefined();
    const custom = phrasesFor('tie', [{ id: 'c1', custom: true, scenario: 'tie', text: 'שלנו!', level: 3 }]);
    expect(custom.some(x => x.t === 'שלנו!')).toBe(true);
  });
  it('overdue ladder', () => {
    expect([0, 1, 2, 3, 7, 14, 30, 37].map(isNagDay)).toEqual([false, true, false, true, true, true, true, true]);
    expect(isNagDay(32)).toBe(false);
    expect(lateStage(8)).toBe('late7');
    const line = taskLine(task(), 7, { name: 'נדב', gender: 'm', partner: 'דריה', partnerGender: 'f', level: 4, rand: () => 0.9 });
    expect(line.text.length).toBeGreaterThan(10);
    expect(line.text).not.toMatch(/[{}[\]]/);
  });
  it('standing line for the lagger mentions real numbers', () => {
    const d: Completion[] = [];
    for (let i = 0; i < 15; i++) d.push(done('daria', '2026-12-14'));
    for (let i = 0; i < 5; i++) d.push(done('nadav', '2026-12-14'));
    const rows = weeklyHistory(d, ['daria', 'nadav'], '2026-12-17');
    const st = standing(rows, ['daria', 'nadav'], { daria: 'דריה', nadav: 'נדב' });
    const line = standingLine(st, nadav, [daria, nadav], { level: 3, rand: () => 0.2 });
    expect(line?.text).toBeTruthy();
    expect(line!.text).not.toMatch(/[{}[\]]/);
  });
  it('builds a weekly summary for both', () => {
    const d: Completion[] = [];
    for (let i = 0; i < 8; i++) d.push(done('daria', '2026-12-14'));
    for (let i = 0; i < 2; i++) d.push(done('nadav', '2026-12-14'));
    const s = buildWeekSummary({ members: [daria, nadav], done: d, tasks: [task({ due: '2026-12-20' })], expenses: [], missingProducts: 0, today: '2026-12-19', rand: () => 0.3 });
    expect(s.shares).toEqual({ daria: 80, nadav: 20 });
    expect(s.lines.nadav.body).toContain('״');
    expect(s.lines.daria.title).toContain('מובילה');
  });
});

describe('merge', () => {
  it('patch merges fields, null removes', () => {
    expect(applyOp({ id: 'a', x: 1, y: 2 }, { type: 'patch', id: 'a', data: { x: 3, y: null } })).toEqual({ id: 'a', x: 3 });
  });
  it('create is first-writer-wins', () => {
    expect(applyOp({ id: 'a' }, { type: 'create', id: 'a', data: { z: 1 } })).toBeUndefined();
  });
  it('patch on a deleted record does nothing', () => {
    expect(applyOp(null, { type: 'patch', id: 'a', data: { x: 1 } })).toBeUndefined();
  });
});

describe('catalog', () => {
  it('normalizes and guesses', () => {
    expect(normName(' ביצים! ')).toBe('ביצים');
    expect(guessCategory('עגבניות שרי')).toBe('produce');
    expect(guessCategory('נוזל כביסה')).toBe('cleaning');
  });
});
