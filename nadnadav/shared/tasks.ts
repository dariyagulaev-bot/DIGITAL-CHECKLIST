import { addDays, addMonths, diffDays, weekStartOf, weekday } from './dates';
import type { Completion, Day, MemberId, Recurrence, Task } from './types';

/** Recurring tasks: next due date, whose turn it is, fairness weight, points. */

/** Nominal interval in days (used for "time since" colours and calendar anchoring). */
export function intervalDays(r: Recurrence): number | null {
  switch (r.type) {
    case 'once': return null;
    case 'daily': return 1;
    case 'everyNDays': return Math.max(1, r.n ?? 1);
    case 'weekly': return r.weekdays && r.weekdays.length > 1 ? Math.ceil(7 / r.weekdays.length) : 7;
    case 'biweekly': return 14;
    case 'monthly': return 30;
    case 'quarterly': return 91;
    case 'yearly': return 365;
    case 'custom': {
      const n = Math.max(1, r.n ?? 1);
      return r.unit === 'month' ? n * 30 : r.unit === 'week' ? n * 7 : n;
    }
  }
}

/** One step forward from `day` according to the recurrence. */
function step(r: Recurrence, day: Day, preferDom?: number): Day {
  switch (r.type) {
    case 'daily': return addDays(day, 1);
    case 'everyNDays': return addDays(day, Math.max(1, r.n ?? 1));
    case 'weekly':
    case 'biweekly': {
      const wds = r.weekdays?.length ? [...r.weekdays].sort() : null;
      if (!wds) return addDays(day, r.type === 'weekly' ? 7 : 14);
      // next listed weekday after `day`; biweekly skips a week after the last weekday of the set
      for (let i = 1; i <= 7; i++) {
        const d = addDays(day, i);
        if (wds.includes(weekday(d))) {
          const wrapped = weekday(d) <= weekday(day);
          return r.type === 'biweekly' && wrapped ? addDays(d, 7) : d;
        }
      }
      return addDays(day, 7);
    }
    case 'monthly': return addMonths(day, 1, preferDom);
    case 'quarterly': return addMonths(day, 3, preferDom);
    case 'yearly': return addMonths(day, 12, preferDom);
    case 'custom': {
      const n = Math.max(1, r.n ?? 1);
      if (r.unit === 'month') return addMonths(day, n, preferDom);
      return addDays(day, r.unit === 'week' ? n * 7 : n);
    }
    case 'once': return day;
  }
}

/**
 * Next due date after completing the occurrence `due` on `doneDay`.
 * - anchor 'completion': counted from the day it was actually done.
 * - anchor 'calendar': keeps the fixed schedule; skips occurrences already in the past.
 * Returns undefined for one-time tasks.
 */
export function nextDue(r: Recurrence, due: Day | undefined, doneDay: Day): Day | undefined {
  if (r.type === 'once') return undefined;
  if (r.anchor === 'completion' || !due) {
    // weekday-based schedules still land on a listed weekday
    return step(r, doneDay);
  }
  const dom = r.dom ?? Number(due.slice(8, 10));
  let next = step(r, due, dom);
  let guard = 0;
  while (next <= doneDay && guard++ < 1000) next = step(r, next, dom);
  return next;
}

/** First due date for a new task created on `day`. */
export function firstDue(r: Recurrence, day: Day): Day {
  if ((r.type === 'weekly' || r.type === 'biweekly') && r.weekdays?.length) {
    for (let i = 0; i < 7; i++) {
      const d = addDays(day, i);
      if (r.weekdays.includes(weekday(d))) return d;
    }
  }
  return day;
}

/** Who is responsible for the occurrence due on `day` (undefined = shared by both). */
export function responsibleFor(task: Pick<Task, 'assignee' | 'rotation'>, day: Day | undefined, weekStart = 0): MemberId | undefined {
  if (task.assignee === 'both') return undefined;
  if (task.assignee !== 'rotate') return task.assignee;
  const rot = task.rotation;
  if (!rot || !rot.members.length) return undefined;
  const n = rot.members.length;
  if (rot.period === 'occurrence' || !day) return rot.members[((rot.index % n) + n) % n];
  const anchor = rot.anchorDay ?? day;
  const units = rot.period === 'day'
    ? diffDays(anchor, day)
    : Math.floor(diffDays(weekStartOf(anchor, weekStart), weekStartOf(day, weekStart)) / 7);
  return rot.members[(((units + rot.index) % n) + n) % n];
}

/** Fairness weight: effort × time. A 2-minute trash run ≈ 1, two hours of deep cleaning ≈ 45. */
export function taskWeight(t: Pick<Task, 'effort' | 'durationMin' | 'weight'>, minutes?: number): number {
  if (t.weight && t.weight > 0) return t.weight;
  const m = Math.max(1, minutes ?? t.durationMin ?? 10);
  return Math.round(t.effort * (1 + m / 15) * 10) / 10;
}

export function pointsFor(weight: number, lateDays: number, streakBonus = 0): number {
  const base = Math.max(5, Math.round(weight * 10));
  const onTime = lateDays <= 0 ? Math.round(base * 0.2) : 0;
  return base + onTime + streakBonus;
}

export type DueState = 'none' | 'ok' | 'soon' | 'today' | 'late';

export function dueState(task: Pick<Task, 'due'>, today: Day): { state: DueState; days: number } {
  if (!task.due) return { state: 'none', days: 0 };
  const d = diffDays(today, task.due);
  if (d < 0) return { state: 'late', days: -d };
  if (d === 0) return { state: 'today', days: 0 };
  if (d <= 2) return { state: 'soon', days: d };
  return { state: 'ok', days: d };
}

/** Colour state for the "how long since" screen. */
export function sinceState(task: Task, today: Day): { color: 'green' | 'orange' | 'red' | 'gray'; days: number | null } {
  if (!task.lastDoneAt) return { color: 'gray', days: null };
  const ds = dueState(task, today);
  const days = task.lastDoneDay ? diffDays(task.lastDoneDay, today) : null;
  if (ds.state === 'late') return { color: 'red', days };
  if (ds.state === 'today' || ds.state === 'soon') return { color: 'orange', days };
  return { color: 'green', days };
}

/** Builds the completion record for doing `task` now. Deterministic id per occurrence (no duplicates). */
export function makeCompletion(task: Task, by: MemberId, now: number, today: Day, opts: { minutes?: number; photo?: string; weekStart?: number } = {}): Completion {
  const due = task.due;
  const lateDays = due ? Math.max(0, diffDays(due, today)) : 0;
  const minutes = opts.minutes ?? task.durationMin;
  const weight = taskWeight(task, opts.minutes);
  const occ = due ?? today;
  return {
    id: `${task.id}:${occ}`,
    taskId: task.id,
    title: task.title,
    emoji: task.emoji,
    category: task.category,
    by,
    responsible: responsibleFor(task, due, opts.weekStart ?? 0),
    at: now,
    day: today,
    due,
    late: lateDays > 0,
    lateDays,
    minutes,
    effort: task.effort,
    weight,
    mental: task.mental,
    photo: opts.photo,
    approved: task.requiresApproval ? false : undefined,
    points: pointsFor(weight, lateDays)
  };
}

/** The patch to apply to a task after it was done (next due, rotation, status reset). */
export function afterDone(task: Task, by: MemberId, now: number, today: Day): Partial<Task> {
  const patch: Partial<Task> = {
    lastDoneAt: now,
    lastDoneBy: by,
    lastDoneDay: today,
    status: 'open',
    statusBy: undefined,
    transferTo: undefined,
    inProgressBy: undefined,
    snoozedUntil: undefined
  };
  if (task.recurrence.type === 'once') {
    patch.archived = true;
    patch.due = undefined;
  } else {
    patch.due = nextDue(task.recurrence, task.due, today);
  }
  if (task.assignee === 'rotate' && task.rotation?.period === 'occurrence') {
    patch.rotation = { ...task.rotation, index: task.rotation.index + 1 };
  }
  return patch;
}
