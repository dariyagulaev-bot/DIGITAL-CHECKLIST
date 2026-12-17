import { addDays, diffDays, monthStartOf, weekStartOf, yearStartOf } from './dates';
import { responsibleFor } from './tasks';
import type { Completion, Day, MemberId, Task } from './types';

/** Who really keeps the house: splits, personal compliance, weekly history, standings. */

export type SplitMode = 'count' | 'time' | 'effort';
export type RangeKey = 'today' | 'week' | 'month' | 'year' | 'custom';

export interface Range { from: Day; to: Day }

export function rangeFor(key: RangeKey, today: Day, weekStart = 0, custom?: Range): Range {
  switch (key) {
    case 'today': return { from: today, to: today };
    case 'week': return { from: weekStartOf(today, weekStart), to: today };
    case 'month': return { from: monthStartOf(today), to: today };
    case 'year': return { from: yearStartOf(today), to: today };
    case 'custom': return custom ?? { from: today, to: today };
  }
}

/** The same-length period just before `r` (for "compared with last week"). */
export function previousRange(key: RangeKey, r: Range, weekStart = 0): Range {
  if (key === 'week') { const from = addDays(weekStartOf(r.from, weekStart), -7); return { from, to: addDays(from, diffDays(r.from, r.to)) }; }
  if (key === 'month') {
    const d = new Date(r.from + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 1);
    const from = d.toISOString().slice(0, 10);
    return { from, to: addDays(from, diffDays(r.from, r.to)) };
  }
  if (key === 'year') { const y = Number(r.from.slice(0, 4)) - 1; return { from: `${y}-01-01`, to: `${y}${r.to.slice(4)}` }; }
  const len = diffDays(r.from, r.to) + 1;
  return { from: addDays(r.from, -len), to: addDays(r.from, -1) };
}

export function valueOf(c: Completion, mode: SplitMode): number {
  return mode === 'count' ? 1 : mode === 'time' ? Math.max(0, c.minutes) : Math.max(0, c.weight);
}

/** Percentages that add up to exactly 100 (largest remainder). */
export function percentages(values: number[]): number[] {
  const total = values.reduce((a, b) => a + b, 0);
  if (total <= 0) return values.map(() => 0);
  const raw = values.map(v => (v / total) * 100);
  const floor = raw.map(Math.floor);
  let left = 100 - floor.reduce((a, b) => a + b, 0);
  const order = raw.map((v, i) => [v - Math.floor(v), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) { if (left <= 0) break; floor[i]++; left--; }
  return floor;
}

export interface Split {
  empty: boolean;
  totalCount: number;
  totalValue: number;
  members: { id: MemberId; value: number; count: number; minutes: number; pct: number; items: Completion[] }[];
}

export function split(done: Completion[], memberIds: MemberId[], r: Range, mode: SplitMode): Split {
  const inR = done.filter(c => c.day >= r.from && c.day <= r.to && c.approved !== false);
  const rows = memberIds.map(id => {
    const items = inR.filter(c => c.by === id).sort((a, b) => b.at - a.at);
    return { id, items, count: items.length, minutes: items.reduce((a, c) => a + c.minutes, 0), value: items.reduce((a, c) => a + valueOf(c, mode), 0) };
  });
  const pcts = percentages(rows.map(r => r.value));
  const totalValue = rows.reduce((a, r) => a + r.value, 0);
  return {
    empty: totalValue === 0,
    totalCount: rows.reduce((a, r) => a + r.count, 0),
    totalValue,
    members: rows.map((row, i) => ({ ...row, value: Math.round(row.value * 10) / 10, pct: pcts[i] }))
  };
}

export interface Compliance {
  pct: number | null; // null = nothing was assigned
  assigned: number;
  doneSelf: number;
  doneByOther: number;
  late: number;
  missed: number;
}

/** How well a member keeps up with the tasks that were theirs in the range. */
export function compliance(member: MemberId, done: Completion[], tasks: Task[], r: Range, today: Day, weekStart = 0): Compliance {
  const mine = done.filter(c => c.responsible === member && (c.due ?? c.day) >= r.from && (c.due ?? c.day) <= r.to);
  const doneSelf = mine.filter(c => c.by === member).length;
  const late = mine.filter(c => c.by === member && c.late).length;
  const yesterday = addDays(today, -1);
  const missed = tasks.filter(t => !t.archived && t.due && t.due >= r.from && t.due <= r.to && t.due <= yesterday && responsibleFor(t, t.due, weekStart) === member).length;
  const assigned = mine.length + missed;
  return { pct: assigned ? Math.round((doneSelf / assigned) * 100) : null, assigned, doneSelf, doneByOther: mine.length - doneSelf, late, missed };
}

export interface WeekRow {
  week: Day;
  values: Record<MemberId, number>;
  counts: Record<MemberId, number>;
  minutes: Record<MemberId, number>;
  late: Record<MemberId, number>;
  shares: Record<MemberId, number>;
  total: number;
  leader?: MemberId; // undefined when the week was even (or empty)
}

/** Weekly rows, oldest first, ending with the week of `today`. */
export function weeklyHistory(done: Completion[], memberIds: MemberId[], today: Day, weekStart = 0, weeks = 8, mode: SplitMode = 'count'): WeekRow[] {
  const current = weekStartOf(today, weekStart);
  const out: WeekRow[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const week = addDays(current, -7 * i);
    const end = addDays(week, 6);
    const s = split(done, memberIds, { from: week, to: end }, mode);
    const rec = (f: (m: Split['members'][number]) => number) => Object.fromEntries(s.members.map(m => [m.id, f(m)]));
    out.push({
      week,
      values: rec(m => m.value),
      counts: rec(m => m.count),
      minutes: rec(m => m.minutes),
      late: rec(m => m.items.filter(c => c.late).length),
      shares: rec(m => m.pct),
      total: s.totalCount,
      leader: leaderOf(s)
    });
  }
  return out;
}

/** The member clearly ahead (≥ 10 points over everyone else), else undefined. */
export function leaderOf(s: Split): MemberId | undefined {
  if (s.empty) return undefined;
  const sorted = [...s.members].sort((a, b) => b.pct - a.pct);
  if (sorted.length < 2) return sorted[0]?.id;
  return sorted[0].pct - sorted[1].pct >= 10 ? sorted[0].id : undefined;
}

/** How many weeks in a row (ending with the last row) the same member led. */
export function leaderStreak(rows: WeekRow[]): { leader?: MemberId; weeks: number } {
  const last = rows[rows.length - 1];
  if (!last?.leader) return { weeks: 0 };
  let n = 0;
  for (let i = rows.length - 1; i >= 0 && rows[i].leader === last.leader; i--) n++;
  return { leader: last.leader, weeks: n };
}

export type Scenario = 'none' | 'zero' | 'tie' | 'comeback' | 'flip' | 'improve' | 'lead1' | 'lead2' | 'lead3';

export interface Standing {
  scenario: Scenario;
  leader?: MemberId;
  lagger?: MemberId;
  target?: MemberId; // who the line is mostly about
  vars: Record<string, string | number>;
}

/**
 * Reads the week so far and the history and decides which story to tell.
 * `rows` = weeklyHistory(...) ending with the current week. `midweek` = split up to two days ago (for comebacks).
 */
export function standing(rows: WeekRow[], memberIds: MemberId[], names: Record<MemberId, string>, midweek?: Split): Standing {
  const cur = rows[rows.length - 1];
  const prev = rows[rows.length - 2];
  if (!cur || memberIds.length < 2) return { scenario: 'none', vars: {} };
  const byShare = [...memberIds].sort((a, b) => (cur.shares[b] ?? 0) - (cur.shares[a] ?? 0));
  const top = byShare[0], bottom = byShare[byShare.length - 1];
  const vars: Record<string, string | number> = {
    leader: names[top], lagger: names[bottom],
    lp: cur.shares[top] ?? 0, gp: cur.shares[bottom] ?? 0,
    lc: cur.counts[top] ?? 0, gc: cur.counts[bottom] ?? 0,
    total: cur.total, gap: (cur.shares[top] ?? 0) - (cur.shares[bottom] ?? 0),
    gprev: prev ? prev.shares[bottom] ?? 0 : 0,
    lprev: prev ? prev.shares[top] ?? 0 : 0,
    weeks: 1
  };
  const base = { leader: top, lagger: bottom };
  if (cur.total === 0) return { scenario: 'none', vars };
  if ((cur.counts[bottom] ?? 0) === 0) return { scenario: 'zero', ...base, target: bottom, vars };
  if (!cur.leader) return { scenario: 'tie', ...base, vars };

  // Comeback: someone was far behind two days ago and is now level or ahead.
  if (midweek && !midweek.empty) {
    for (const m of memberIds) {
      const before = midweek.members.find(x => x.id === m)?.pct ?? 0;
      const now = cur.shares[m] ?? 0;
      if (before <= 30 && now >= 48 && now - before >= 18) {
        return { scenario: 'comeback', leader: top, lagger: bottom, target: m, vars: { ...vars, hero: names[m], before, now } };
      }
    }
  }

  // Flip: the member who usually trails is the one leading now.
  const past = rows.slice(0, -1).filter(r => r.leader);
  const ledBefore = (m: MemberId) => past.slice(-6).filter(r => r.leader === m).length;
  if (past.length >= 2 && ledBefore(bottom) > ledBefore(top) && ledBefore(top) <= 1) {
    return { scenario: 'flip', ...base, target: bottom, vars };
  }

  // Improve: the trailing member gained ≥ 10 points over last week.
  if (prev && prev.total > 0 && (cur.shares[bottom] ?? 0) - (prev.shares[bottom] ?? 0) >= 10) {
    return { scenario: 'improve', ...base, target: bottom, vars };
  }

  const st = leaderStreak(rows);
  vars.weeks = st.weeks;
  const scenario: Scenario = st.weeks >= 3 ? 'lead3' : st.weeks === 2 ? 'lead2' : 'lead1';
  return { scenario, ...base, target: bottom, vars };
}
