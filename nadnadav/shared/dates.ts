import type { Day } from './types';

/** Calendar math on YYYY-MM-DD strings (no time zone surprises) + local time in a time zone. */

const pad = (n: number) => String(n).padStart(2, '0');

export function toDay(d: Date): Day {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function parseDay(day: Day): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function addDays(day: Day, n: number): Day {
  const d = parseDay(day);
  d.setUTCDate(d.getUTCDate() + n);
  return toDay(d);
}

/** b - a in days. */
export function diffDays(a: Day, b: Day): number {
  return Math.round((parseDay(b).getTime() - parseDay(a).getTime()) / 86400000);
}

export function weekday(day: Day): number {
  return parseDay(day).getUTCDay();
}

/** Adds months, clamping the day (Jan 31 + 1 month = Feb 28/29). Keeps `preferDay` when possible. */
export function addMonths(day: Day, n: number, preferDay?: number): Day {
  const d = parseDay(day);
  const want = preferDay ?? d.getUTCDate();
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + n;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return toDay(new Date(Date.UTC(y, m, Math.min(want, last))));
}

export function weekStartOf(day: Day, weekStart = 0): Day {
  const wd = weekday(day);
  return addDays(day, -((wd - weekStart + 7) % 7));
}

export function monthStartOf(day: Day): Day {
  return day.slice(0, 8) + '01';
}

export function yearStartOf(day: Day): Day {
  return day.slice(0, 5) + '01-01';
}

export function inRange(day: Day, from: Day, to: Day) {
  return day >= from && day <= to;
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string) {
  let f = fmtCache.get(tz);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    } catch {
      f = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    }
    fmtCache.set(tz, f);
  }
  return f;
}

/** Local date and time (HH:MM) of an instant in a time zone. */
export function localNow(ts: number, tz: string): { day: Day; time: string; minutes: number } {
  const parts = Object.fromEntries(fmt(tz).formatToParts(new Date(ts)).map(p => [p.type, p.value]));
  const hour = parts.hour === '24' ? '00' : parts.hour;
  const day = `${parts.year}-${parts.month}-${parts.day}`;
  const time = `${hour}:${parts.minute}`;
  return { day, time, minutes: Number(hour) * 60 + Number(parts.minute) };
}

export function deviceTz(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Jerusalem'; } catch { return 'Asia/Jerusalem'; }
}

export function today(tz = deviceTz(), now = Date.now()): Day {
  return localNow(now, tz).day;
}

export function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

/** Is local time (minutes since midnight) within quiet hours from..to (may wrap midnight)? */
export function isQuiet(minutes: number, from: string, to: string): boolean {
  const f = minutesOf(from), t = minutesOf(to);
  if (f === t) return false;
  return f < t ? minutes >= f && minutes < t : minutes >= f || minutes < t;
}

/** Epoch ms of a local date+time in a time zone (iterative, handles DST). */
export function zonedTime(day: Day, hhmm: string, tz: string): number {
  const [y, mo, d] = day.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  let guess = Date.UTC(y, mo - 1, d, h, mi);
  for (let i = 0; i < 3; i++) {
    const l = localNow(guess, tz);
    const asUtc = Date.UTC(+l.day.slice(0, 4), +l.day.slice(5, 7) - 1, +l.day.slice(8, 10), Math.floor(l.minutes / 60), l.minutes % 60);
    const want = Date.UTC(y, mo - 1, d, h, mi);
    guess += want - asUtc;
  }
  return guess;
}
