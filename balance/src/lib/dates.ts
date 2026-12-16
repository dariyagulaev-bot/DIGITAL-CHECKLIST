import type { DayKey } from '../data/types';

const pad = (n: number) => String(n).padStart(2, '0');

export function dayKey(d: Date = new Date()): DayKey {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseDay(k: DayKey): Date {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}

export function addDays(k: DayKey, n: number): DayKey {
  const d = parseDay(k);
  d.setDate(d.getDate() + n);
  return dayKey(d);
}

export function diffDays(a: DayKey, b: DayKey): number {
  return Math.round((parseDay(a).getTime() - parseDay(b).getTime()) / 86400000);
}

/** Weeks start on Sunday, as in Israel. */
export function weekStart(k: DayKey): DayKey {
  return addDays(k, -parseDay(k).getDay());
}

export function daysOf(start: DayKey, count: number): DayKey[] {
  return Array.from({ length: count }, (_, i) => addDays(start, i));
}

export function nowTime(d: Date = new Date()): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function minutesOf(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + (m || 0);
}

const WEEKDAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const WEEKDAYS_SHORT = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];

export const weekdayName = (k: DayKey) => WEEKDAYS[parseDay(k).getDay()];
export const weekdayShort = (k: DayKey) => WEEKDAYS_SHORT[parseDay(k).getDay()];
export const weekdayByIndex = (i: number) => WEEKDAYS_SHORT[i];

export function dayLabel(k: DayKey, today: DayKey = dayKey()): string {
  const diff = diffDays(today, k);
  if (diff === 0) return 'היום';
  if (diff === 1) return 'אתמול';
  const d = parseDay(k);
  return `יום ${WEEKDAYS[d.getDay()]}, ${d.getDate()} ב${MONTHS[d.getMonth()]}`;
}

export function shortDate(k: DayKey): string {
  const d = parseDay(k);
  return `${d.getDate()}.${d.getMonth() + 1}`;
}

export function greeting(d: Date = new Date()): string {
  const h = d.getHours();
  if (h >= 5 && h < 12) return 'בוקר טוב';
  if (h >= 12 && h < 17) return 'צהריים טובים';
  if (h >= 17 && h < 21) return 'ערב טוב';
  return 'לילה טוב';
}
