import { addDays, weekStartOf } from './dates';
import { compliance, split, standing, weeklyHistory, type SplitMode, type Standing } from './stats';
import { pick, render } from './tease';
import type { Completion, Day, Expense, Member, MemberId, NagLevel, PhraseOverride, Task, WeekSummary } from './types';

/** Lines about the week's standings, and the end-of-week summary. */

export function standingNow(done: Completion[], members: Member[], today: Day, weekStart = 0, mode: SplitMode = 'count'): Standing {
  const ids = members.map(m => m.id);
  const names = Object.fromEntries(members.map(m => [m.id, m.name]));
  const rows = weeklyHistory(done, ids, today, weekStart, 8, mode);
  const ws = weekStartOf(today, weekStart);
  const mid = addDays(today, -2);
  const midweek = mid >= ws ? split(done, ids, { from: ws, to: mid }, mode) : undefined;
  return standing(rows, ids, names, midweek);
}

/** The line a member sees (or gets pushed) about the current standings. */
export function standingLine(st: Standing, viewer: Member, members: Member[], opts: { level?: NagLevel; overrides?: PhraseOverride[]; recent?: string[]; rand?: () => number } = {}): { id: string; text: string } | null {
  if (st.scenario === 'none') return null;
  const byId = (id?: MemberId) => members.find(m => m.id === id);
  const L = byId(st.leader), G = byId(st.lagger), H = byId(st.target);
  const role: 'G' | 'L' | undefined = viewer.id === st.lagger ? 'G' : viewer.id === st.leader ? 'L' : undefined;
  const c = pick(st.scenario, { level: opts.level ?? viewer.nagLevel, role: st.scenario === 'tie' || st.scenario === 'comeback' ? undefined : role, overrides: opts.overrides, recent: opts.recent, rand: opts.rand });
  if (!c) return null;
  const to = c.to === 'L' ? L : c.to === 'G' ? G : viewer;
  const text = render(c.t, {
    vars: { ...st.vars, L: L?.name, G: G?.name, H: H?.name, name: viewer.name },
    genders: { to: to?.gender, L: L?.gender, G: G?.gender, H: H?.gender }
  });
  return { id: c.id, text };
}

const fem = (m: Member | undefined, f: string, ma: string) => (m?.gender === 'f' ? f : ma);

/** End-of-week summary (stored as a record and pushed to both members). */
export function buildWeekSummary(input: {
  members: Member[];
  done: Completion[];
  tasks: Task[];
  expenses: Expense[];
  missingProducts: number;
  overrides?: PhraseOverride[];
  recent?: Record<MemberId, string[]>;
  today: Day;
  weekStart?: number;
  rand?: () => number;
  now?: number;
}): WeekSummary {
  const { members, done, tasks, today } = input;
  const ws = input.weekStart ?? 0;
  const ids = members.map(m => m.id);
  const week = weekStartOf(today, ws);
  const end = addDays(week, 6);
  const r = { from: week, to: end };
  const rows = weeklyHistory(done, ids, today, ws, 8, 'count');
  const cur = rows[rows.length - 1];
  const st = standingNow(done, members, today, ws);
  const s = split(done, ids, r, 'count');
  const rec = <T,>(f: (id: MemberId) => T) => Object.fromEntries(ids.map(id => [id, f(id)])) as Record<MemberId, T>;
  const comp = rec(id => compliance(id, done, tasks, r, addDays(end, 1), ws));
  const open = rec(id => tasks.filter(t => !t.archived && t.due && t.due <= addDays(end, 7) && (t.assignee === id || t.assignee === 'both')).length);
  const spent = input.expenses.filter(e => e.date >= week && e.date <= end).reduce((a, e) => a + e.amount, 0);
  const byId = (id?: MemberId) => members.find(m => m.id === id);
  const L = byId(st.leader);

  const lines: WeekSummary['lines'] = {};
  for (const m of members) {
    const line = standingLine(st, m, members, { overrides: input.overrides, recent: input.recent?.[m.id], rand: input.rand });
    const mine = s.members.find(x => x.id === m.id)!;
    let title: string;
    if (st.scenario === 'none') title = 'סיכום שבועי · שבוע שקט';
    else if (st.scenario === 'tie') title = 'סיכום שבועי · 50/50 🤝';
    else if (m.id === st.lagger && ['lead2', 'lead3', 'zero'].includes(st.scenario)) title = `${m.name}, אנחנו צריכים לדבר… 👀`;
    else if (m.id === st.leader) title = `${m.name}, ${fem(m, 'את מובילה', 'אתה מוביל')} השבוע 🏆`;
    else title = `סיכום שבועי · ${m.name}`;

    const parts: string[] = [];
    if (L && st.scenario.startsWith('lead') && Number(st.vars.weeks) >= 2) parts.push(`${L.name} ${fem(L, 'מובילה', 'מוביל')} כבר ${st.vars.weeks} שבועות ברציפות.`);
    const hist = rows.slice(-3).filter(w => w.total > 0);
    if (hist.length >= 2) parts.push(hist.map((w, i) => `${i === hist.length - 1 ? 'השבוע' : i === hist.length - 2 ? 'שבוע שעבר' : 'לפני שבועיים'}: ${ids.map(id => `${byId(id)?.name} ${w.shares[id]}%`).join(', ')}`).join(' · '));
    else parts.push(`${m.name}: ${mine.count} מטלות (${mine.pct}%).`);
    if (line) parts.push(`״${line.text}״`);
    const c = comp[m.id];
    if (c.pct !== null) parts.push(`עמידה במטלות ${'שלך'}: ${c.pct}%.`);
    if (open[m.id] > 0) parts.push(`נותרו ${open[m.id]} מטלות פתוחות לשבוע הבא.`);
    lines[m.id] = { title, body: parts.join('\n'), phraseId: line?.id };
  }

  return {
    id: week,
    week,
    counts: cur?.counts ?? {},
    shares: cur?.shares ?? {},
    minutes: cur?.minutes ?? {},
    compliance: rec(id => comp[id].pct),
    late: cur?.late ?? {},
    open,
    leader: st.leader && st.scenario !== 'tie' ? st.leader : undefined,
    streak: Number(st.vars.weeks ?? 0),
    scenario: st.scenario,
    lines,
    spent,
    createdAt: input.now ?? Date.now()
  };
}

