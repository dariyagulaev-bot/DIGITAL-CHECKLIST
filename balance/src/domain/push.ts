import type { Profile, PushSettings, Settings } from '../data/types';
import { MEAL_LABEL, mealTypeFor } from './nutrition';
import { minutesOf } from '../lib/dates';

/** What the push server receives: times only, never food, weight or health data. */
export interface PushItem { key: string; kind: 'quote' | 'meal' | 'water' | 'workout' | 'summary' | 'goal'; time: string; label?: string }
export interface PushConfig { tz: string; quiet?: { from: string; to: string }; items: PushItem[] }

const hhmm = (m: number) => { const x = ((m % 1440) + 1440) % 1440; return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };

export function defaultPush(server = ''): PushSettings {
  return { enabled: false, id: '', server, quote: { on: true, time: '09:00' }, meals: { on: true, after: 30 } };
}

export function mealReminderTimes(p: Pick<Profile, 'mealTimes' | 'mealsPerDay'>, after: number) {
  return p.mealTimes.slice(0, p.mealsPerDay).map((t, i) => ({ key: `meal-${i}`, base: t, time: hhmm(minutesOf(t) + after) }));
}

export function buildPushConfig(s: Settings, p: Profile, tz: string): PushConfig {
  const push = s.push ?? defaultPush();
  const items: PushItem[] = [];
  if (push.quote.on && s.motivation) items.push({ key: 'quote', kind: 'quote', time: push.quote.time });
  if (push.meals.on) for (const m of mealReminderTimes(p, push.meals.after))
    items.push({ key: m.key, kind: 'meal', time: m.time, label: MEAL_LABEL[mealTypeFor(m.base)] });
  if (s.reminders.morningWater.on) items.push({ key: 'water', kind: 'water', time: s.reminders.morningWater.time });
  if (s.reminders.workout.on) items.push({ key: 'workout', kind: 'workout', time: s.reminders.workout.time });
  if (s.reminders.daySummary.on) items.push({ key: 'summary', kind: 'summary', time: s.reminders.daySummary.time });
  if (s.reminders.goal.on) items.push({ key: 'goal', kind: 'goal', time: s.reminders.goal.time });
  return { tz, quiet: s.quiet ? { from: s.quietFrom, to: s.quietTo } : undefined, items };
}

/** A meal logged at `time` covers the meal reminder whose usual time is closest (within 2 hours). */
export function mealSkipKeys(p: Pick<Profile, 'mealTimes' | 'mealsPerDay'>, time: string): string[] {
  const t = minutesOf(time);
  let best: { key: string; d: number } | undefined;
  p.mealTimes.slice(0, p.mealsPerDay).forEach((m, i) => {
    const d = Math.abs(minutesOf(m) - t);
    if (d <= 120 && (!best || d < best.d)) best = { key: `meal-${i}`, d };
  });
  return best ? [best.key] : [];
}
