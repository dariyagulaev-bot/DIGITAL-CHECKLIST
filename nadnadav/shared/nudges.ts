import { NUDGE_CATS, QUICK_REPLIES, nudgeCat } from './nudgebank';
import { render, flavourOf, levelFilter, type Candidate } from './tease';
import { addDays, diffDays, isQuiet, localNow, minutesOf, monthStartOf, weekStartOf, zonedTime } from './dates';
import { leaderStreak, split, weeklyHistory } from './stats';
import { responsibleFor } from './tasks';
import type { Completion, Day, Member, NagLevel, Nudge, PhraseOverride, Product, Task } from './types';

/**
 * "שגר נדנוד": fitting phrases to the real situation, "surprise me", and the rules the server uses
 * to send, defer, repeat and stop a nudge.
 */

// ---------------- context: the real numbers behind a nudge ----------------

export interface NudgeContext {
  receiver: Member;
  sender: Member;
  task?: Task;
  lateDays: number;
  product?: Product;
  week: { pct: number; opct: number; c: number; oc: number } | null; // null = nothing done this week yet
  month: { pct: number; opct: number; c: number; oc: number } | null;
  weeks: number; // weeks in a row the sender leads (0 if not leading)
  open: number; // receiver's open tasks due by today
  daysLeft: number; // days left in the week, today included
}

export function buildContext(input: {
  receiver: Member; sender: Member; done: Completion[]; tasks: Task[]; today: Day; weekStart?: number; task?: Task; product?: Product;
}): NudgeContext {
  const { receiver, sender, done, tasks, today, task, product } = input;
  const ws = input.weekStart ?? 0;
  const ids = [receiver.id, sender.id];
  const shares = (from: Day) => {
    const s = split(done, ids, { from, to: today }, 'count');
    if (s.empty) return null;
    const r = s.members[0], o = s.members[1];
    return { pct: r.pct, opct: o.pct, c: r.count, oc: o.count };
  };
  const rows = weeklyHistory(done, ids, today, ws, 8);
  const st = leaderStreak(rows);
  const weekStart = weekStartOf(today, ws);
  return {
    receiver, sender, task, product,
    lateDays: task?.due ? Math.max(0, diffDays(task.due, today)) : 0,
    week: shares(weekStart),
    month: shares(monthStartOf(today)),
    weeks: st.leader === sender.id ? st.weeks : 0,
    open: tasks.filter(t => !t.archived && t.due && t.due <= today && responsibleFor(t, t.due, ws) === receiver.id).length,
    daysLeft: Math.max(1, 7 - diffDays(weekStart, today))
  };
}

/** Variables a line may use. A variable is only defined when it is meaningful (so lines that need it are offered). */
export function nudgeVars(c: NudgeContext): Record<string, string | number | undefined> {
  const v: Record<string, string | number | undefined> = { name: c.receiver.name, me: c.sender.name, sender: c.sender.name, daysLeft: c.daysLeft };
  if (c.task) { v.task = `״${c.task.title}״`; v.taskb = c.task.title; }
  if (c.lateDays >= 1) v.days = c.lateDays;
  if (c.product) v.item = c.product.name;
  if (c.week && c.week.c + c.week.oc > 0) {
    Object.assign(v, { pct: c.week.pct, opct: c.week.opct, c: c.week.c, oc: c.week.oc });
    if (c.week.opct - c.week.pct >= 10) v.gap = c.week.opct - c.week.pct;
  }
  if (c.month && c.month.c + c.month.oc > 0) Object.assign(v, { mpct: c.month.pct, mopct: c.month.opct, mc: c.month.c, moc: c.month.oc });
  if (c.weeks >= 2) v.weeks = c.weeks;
  if (c.open >= 1) v.open = c.open;
  return v;
}

const needs = (t: string) => [...t.matchAll(/\{(\w+)\}/g)].map(m => m[1]);

export function fits(t: string, vars: Record<string, unknown>): boolean {
  return needs(t).every(k => vars[k] !== undefined && vars[k] !== '');
}

export function renderNudge(t: string, c: NudgeContext): string {
  return render(t, { vars: nudgeVars(c), genders: { to: c.receiver.gender, S: c.sender.gender } });
}

/** Built-in + custom lines of a nudge category, with edits / favourites / removals applied. */
export function nudgeLines(cat: string, overrides: PhraseOverride[] = []): (Candidate & { off?: boolean })[] {
  const ov = new Map(overrides.map(o => [o.id, o]));
  const scenario = `nb_${cat}`;
  const builtIn = (nudgeCat(cat).id === cat ? nudgeCat(cat).lines : []).map((p, i) => {
    const id = `${scenario}.${i}`;
    const o = ov.get(id);
    return { id, l: (o?.level ?? p.l) as NagLevel, to: 'G' as const, t: o?.text ?? p.t, favorite: o?.favorite, custom: false, off: o?.disabled || o?.deleted };
  });
  const custom = overrides
    .filter(o => o.custom && o.scenario === scenario && o.text && !o.deleted)
    .map(o => ({ id: o.id, l: (o.level ?? 3) as NagLevel, to: 'G' as const, t: o.text!, favorite: o.favorite, custom: true, off: o.disabled }));
  return [...custom, ...builtIn];
}

/** Lines of a category that fit the current data, rendered. */
export function availableLines(cat: string, c: NudgeContext, overrides: PhraseOverride[] = []) {
  const vars = nudgeVars(c);
  return nudgeLines(cat, overrides).filter(x => !x.off && fits(x.t, vars)).map(x => ({ ...x, cat, text: renderNudge(x.t, c) }));
}

const TASK_FLAVOUR_CAT: Record<string, string> = {
  windows: 'windows', laundry: 'laundry', trash: 'trash', bathroom: 'shower', dishes: 'dishes', floor: 'clean',
  cleaning: 'clean', kitchen: 'cooking', shopping: 'shopping', bed: 'laundry', plants: 'general', maintenance: 'general'
};

/** Categories that fit the situation, most relevant first. */
export function suggestCats(c: NudgeContext): string[] {
  const out: string[] = [];
  if (c.task) {
    const f = flavourOf(c.task);
    if (c.lateDays >= 1) out.push('late');
    if (f && TASK_FLAVOUR_CAT[f]) out.push(TASK_FLAVOUR_CAT[f]);
    if (/בישול|אוכל|ארוחה/.test(c.task.title)) out.push('cooking');
    if (c.lateDays >= 3) out.push('procrastination');
  }
  if (c.product) out.push('shopping');
  if (c.week && c.week.opct - c.week.pct >= 20) out.push('unfair', 'comeback');
  if (c.weeks >= 2) out.push('weekly', 'unfair');
  if (c.week && c.week.pct >= 45 && c.week.c >= 3) out.push('praise');
  if (c.open >= 3) out.push('procrastination');
  out.push('general', 'motivation');
  return [...new Set(out)];
}

/** "תפתיעי אותי עם עקיצה": a fitting, not-recently-used line from a relevant category. */
export function surprise(c: NudgeContext, opts: { overrides?: PhraseOverride[]; recent?: string[]; rand?: () => number; maxLevel?: NagLevel; cat?: string } = {}) {
  const rand = opts.rand ?? Math.random;
  const cats = opts.cat ? [opts.cat] : suggestCats(c);
  // prefer the most relevant categories, but keep some variety
  const weighted = cats.flatMap((cat, i) => Array(Math.max(1, 4 - i)).fill(cat) as string[]);
  const recent = new Set(opts.recent ?? []);
  for (let attempt = 0; attempt < 8; attempt++) {
    const cat = weighted[Math.floor(rand() * weighted.length)];
    let lines = availableLines(cat, c, opts.overrides);
    if (opts.maxLevel) lines = levelFilter(lines, opts.maxLevel).filter(x => x.l <= opts.maxLevel!) as typeof lines;
    const fresh = lines.filter(x => !recent.has(x.id));
    const pool = fresh.length ? fresh : attempt >= 6 ? lines : [];
    if (!pool.length) continue;
    const w = pool.map(x => (x.favorite ? 3 : 1));
    let r = rand() * w.reduce((a, b) => a + b, 0);
    let pickIdx = pool.length - 1;
    for (let i = 0; i < pool.length; i++) { r -= w[i]; if (r <= 0) { pickIdx = i; break; } }
    const line = pool[pickIdx];
    return { ...line, title: titleFor(cat, c, rand) };
  }
  return null;
}

export function titleFor(cat: string, c: NudgeContext, rand: () => number = Math.random): string {
  const titles = nudgeCat(cat).titles;
  return renderNudge(titles[Math.floor(rand() * titles.length)], c);
}

export function quickReplyText(key: string, replier: Member, sender: Member): string {
  const q = QUICK_REPLIES.find(x => x.key === key);
  if (!q) return key;
  return render(q.t, { vars: { sender: sender.name }, genders: { to: replier.gender, S: sender.gender } });
}

export { NUDGE_CATS, QUICK_REPLIES };

// ---------------- delivery rules (run by the server) ----------------

export const ACTIVE_NUDGE = ['pending', 'scheduled', 'active'] as const;
export const isLiveNudge = (n: Nudge) => (ACTIVE_NUDGE as readonly string[]).includes(n.status ?? '');

export interface StepInput {
  now: number;
  receiver: Member;
  task?: Task | null; // null = the linked task no longer exists
  product?: Product | null;
  householdTz: string;
  sentToday: number; // automatic pushes the receiver already got today
}

export interface Step { patch: Partial<Nudge>; send: boolean }

const inMode = (m: Member, day: Day) => m.mode !== 'normal' && (!m.modeUntil || m.modeUntil >= day);

/**
 * What to do with a nudge right now: stop it (task done / product bought), defer it (quiet hours,
 * mute, receiver's daily limit or vacation mode for repeats), send it, or nothing yet.
 */
export function nudgeStep(n: Nudge, s: StepInput): Step | null {
  if (!isLiveNudge(n)) return null;
  const stop = (reason: Nudge['stopReason']): Step => ({ patch: { status: 'stopped', stopReason: reason, nextAt: undefined }, send: false });
  if (n.taskId) {
    if (s.task === null) return stop('gone');
    if (s.task && (s.task.archived || (s.task.lastDoneAt ?? 0) > n.at)) return stop('done');
  }
  if (n.productId) {
    if (s.product === null) return stop('gone');
    if (s.product && !['out', 'low'].includes(s.product.status) && ((s.product.lastBought ?? 0) > n.at || n.repeat)) return stop('bought');
  }
  const due = n.nextAt ?? n.sendAt ?? n.at;
  if (s.now < due) return null;

  const r = s.receiver;
  const tz = r.tz || s.householdTz;
  const local = localNow(s.now, tz);
  if (r.muteUntil && r.muteUntil > s.now) return { patch: { nextAt: r.muteUntil }, send: false };
  if (isQuiet(local.minutes, r.quietFrom, r.quietTo)) {
    const day = local.minutes < minutesOf(r.quietTo) ? local.day : addDays(local.day, 1);
    return { patch: { nextAt: zonedTime(day, r.quietTo, tz) }, send: false };
  }
  const isRepeat = (n.sentCount ?? 0) > 0;
  if (isRepeat && (inMode(r, local.day) || s.sentToday >= r.maxPerDay)) {
    return { patch: { nextAt: zonedTime(addDays(local.day, 1), r.remindAt, tz) }, send: false };
  }
  const count = (n.sentCount ?? 0) + 1;
  const more = !!n.repeat && count < n.repeat.max;
  return {
    send: true,
    patch: {
      sentCount: count,
      firstSentAt: n.firstSentAt ?? s.now,
      lastSentAt: s.now,
      status: n.repeat ? (more ? 'active' : 'stopped') : 'sent',
      stopReason: n.repeat && !more ? 'max' : undefined,
      nextAt: more ? s.now + Math.max(15, n.repeat!.everyMin) * 60000 : undefined
    }
  };
}

/** What a quick reply does to the nudge (and its repeats). Completing the task is done by the caller. */
export function replyPatch(n: Nudge, key: string, text: string, now: number): Partial<Nudge> {
  const p: Partial<Nudge> = { reply: text, replyKey: key, repliedAt: now };
  if (!n.openedAt) { p.openedAt = now; p.openedVia = 'app'; }
  const active = n.status === 'active';
  if (key === '5min') { p.plannedAt = now + 5 * 60000; if (active) p.nextAt = now + 20 * 60000; }
  if ((key === 'doing' || key === 'otw') && active) p.nextAt = now + 60 * 60000;
  if (key === 'extend' && active) p.nextAt = now + 24 * 3600000;
  if (key === 'done' && isLiveNudge(n)) { p.status = 'stopped'; p.stopReason = 'done'; p.nextAt = undefined; }
  return p;
}

/** The earliest moment a live nudge needs attention (for the server's alarm). */
export function nextNudgeAt(nudges: Nudge[]): number | undefined {
  const t = nudges.filter(isLiveNudge).map(n => n.nextAt ?? n.sendAt ?? n.at);
  return t.length ? Math.min(...t) : undefined;
}

export function nudgeTitle(n: Nudge, sender?: Member): string {
  const base = n.title?.trim() || `נדנוד מ${sender?.name ?? ''} 👉`;
  return (n.sentCount ?? 0) >= 1 ? `${base} · תזכורת ${(n.sentCount ?? 0) + 1}` : base;
}
