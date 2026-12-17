import { diffDays, parseDay } from '../../shared/dates';
import type { Day, Gender } from '../../shared/types';

export const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
export const DAYS_SHORT = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
export const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];

export function greeting(hour: number, g: Gender): string {
  if (hour < 5) return 'לילה טוב';
  if (hour < 12) return 'בוקר טוב';
  if (hour < 17) return g === 'f' ? 'צהריים טובים' : 'צהריים טובים';
  if (hour < 21) return 'ערב טוב';
  return 'לילה טוב';
}

export function longDate(day: Day): string {
  const d = parseDay(day);
  return `יום ${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ב${MONTHS[d.getUTCMonth()]}`;
}

export function shortDate(day: Day): string {
  const d = parseDay(day);
  return `${d.getUTCDate()}.${d.getUTCMonth() + 1}`;
}

/** "היום", "מחר", "אתמול", "ביום שלישי", "לפני 3 ימים", "12.4" */
export function relDay(day: Day, today: Day): string {
  const d = diffDays(today, day);
  if (d === 0) return 'היום';
  if (d === 1) return 'מחר';
  if (d === -1) return 'אתמול';
  if (d === 2) return 'מחרתיים';
  if (d > 2 && d < 7) return `ביום ${DAYS[parseDay(day).getUTCDay()]}`;
  if (d < -1 && d > -30) return `לפני ${-d} ימים`;
  return shortDate(day);
}

export function daysWord(n: number): string {
  if (n === 1) return 'יום אחד';
  if (n === 2) return 'יומיים';
  return `${n} ימים`;
}

export function time(ts: number): string {
  return new Date(ts).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false });
}

export function ago(ts: number, now = Date.now()): string {
  const m = Math.round((now - ts) / 60000);
  if (m < 1) return 'עכשיו';
  if (m < 60) return m === 1 ? 'לפני דקה' : `לפני ${m} דק׳`;
  const h = Math.round(m / 60);
  if (h < 24) return h === 1 ? 'לפני שעה' : h === 2 ? 'לפני שעתיים' : `לפני ${h} שעות`;
  const d = Math.round(h / 24);
  return d === 1 ? 'אתמול' : d === 2 ? 'לפני יומיים' : `לפני ${d} ימים`;
}

export const money = (n: number) => `₪${Math.round(n).toLocaleString('he-IL')}`;

export function minutesLabel(m: number): string {
  if (m < 60) return `${Math.round(m)} דק׳`;
  const h = Math.floor(m / 60), r = Math.round(m % 60);
  return r ? `${h}:${String(r).padStart(2, '0')} ש׳` : `${h} ש׳`;
}

/** Gendered verb helper: g(member, 'עשתה', 'עשה') */
export const g = (m: { gender: Gender } | undefined, f: string, ma: string) => (m?.gender === 'f' ? f : ma);
