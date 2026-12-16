/** Scheduling in the user's time zone. Pure functions, unit-tested. */

export type ItemKind = 'quote' | 'meal' | 'water' | 'workout' | 'summary' | 'goal';

export interface ScheduleItem {
  key: string;        // unique, e.g. "meal-0", "quote"
  kind: ItemKind;
  time: string;       // HH:MM local
  label?: string;     // e.g. "ארוחת בוקר"
}

export interface Config {
  tz: string;
  quiet?: { from: string; to: string };
  items: ScheduleItem[];
}

export interface State {
  fired: Record<string, string>;   // key -> local date it was sent
  skipped: Record<string, string>; // key -> local date she already did it
  lastSentAt?: number;
}

const minutes = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0); };

function parts(ts: number, tz: string) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const p = Object.fromEntries(f.formatToParts(new Date(ts)).map(x => [x.type, x.value]));
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second };
}

/** Local date (YYYY-MM-DD) and minute of day in a time zone. */
export function localNow(ts: number, tz: string) {
  const p = parts(ts, tz);
  const pad = (n: number) => String(n).padStart(2, '0');
  return { date: `${p.y}-${pad(p.mo)}-${pad(p.d)}`, minute: p.h * 60 + p.mi };
}

function offset(ts: number, tz: string) {
  const p = parts(ts, tz);
  return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - Math.floor(ts / 1000) * 1000;
}

/** UTC instant of a local date + time in a time zone (handles DST). */
export function instantOf(date: string, time: string, tz: string): number {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let t = guess - offset(guess, tz);
  t = guess - offset(t, tz);
  return t;
}

export function addDay(date: string, n: number) {
  const [y, mo, d] = date.split('-').map(Number);
  const x = new Date(Date.UTC(y, mo - 1, d + n));
  return x.toISOString().slice(0, 10);
}

export function inQuiet(c: Config, time: string) {
  if (!c.quiet) return false;
  const n = minutes(time), a = minutes(c.quiet.from), b = minutes(c.quiet.to);
  return a <= b ? n >= a && n < b : n >= a || n < b;
}

/** Items due now: their time has passed today (within 2 hours), not sent, not already done. */
export function dueItems(c: Config, s: State, now: number): ScheduleItem[] {
  const { date, minute } = localNow(now, c.tz);
  return c.items
    .filter(i => !inQuiet(c, i.time))
    .filter(i => minutes(i.time) <= minute && minute - minutes(i.time) < 120)
    .filter(i => s.fired[i.key] !== date && s.skipped[i.key] !== date)
    .sort((a, b) => minutes(a.time) - minutes(b.time));
}

/** Next instant something may need sending (for the Durable Object alarm). */
export function nextAlarm(c: Config, s: State, now: number): number | undefined {
  const { date } = localNow(now, c.tz);
  let best: number | undefined;
  for (const i of c.items) {
    if (inQuiet(c, i.time)) continue;
    for (const day of [date, addDay(date, 1), addDay(date, 2)]) {
      if (day === date && (s.fired[i.key] === date || s.skipped[i.key] === date)) continue;
      const t = instantOf(day, i.time, c.tz);
      if (t > now) { if (best === undefined || t < best) best = t; break; }
    }
  }
  return best;
}

export const MIN_GAP_MS = 20 * 60 * 1000;
