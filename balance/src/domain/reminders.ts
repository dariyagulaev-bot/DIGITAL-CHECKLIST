import type { ReminderKind, Settings } from '../data/types';
import { dayKey, minutesOf, nowTime } from '../lib/dates';

export const REMINDER_LABEL: Record<ReminderKind, string> = {
  morningWater: 'כוס מים של בוקר',
  waterGap: 'הפסקה ארוכה בשתייה',
  lunchLog: 'תיעוד ארוחת צהריים',
  goal: 'תזכורת למטרה',
  workout: 'שאלה על האימון',
  protein: 'חלבון שנשאר להיום',
  daySummary: 'סיכום קטן של היום'
};

export interface ReminderContext {
  lastWaterAt?: number;
  mealsToday: { time: string }[];
  proteinLeft: number;
  workoutToday: boolean;
}

export interface Fired { kind: ReminderKind; text: string; route: string }

const MIN_GAP_MS = 75 * 60 * 1000;

export function inQuiet(s: Settings, t = nowTime()) {
  if (!s.quiet) return false;
  const n = minutesOf(t), a = minutesOf(s.quietFrom), b = minutesOf(s.quietTo);
  return a <= b ? n >= a && n < b : n >= a || n < b;
}

/** Decide which single reminder (if any) is due now. Rare by design: once a day per kind, 75 min apart. */
export function dueReminder(s: Settings, ctx: ReminderContext, now = new Date()): Fired | undefined {
  const t = nowTime(now), today = dayKey(now);
  if (inQuiet(s, t)) return;
  const last = Math.max(0, ...Object.values(s.lastFired).map(v => v ?? 0));
  if (now.getTime() - last < MIN_GAP_MS) return;
  const firedToday = (k: ReminderKind) => { const v = s.lastFired[k]; return v ? dayKey(new Date(v)) === today : false; };
  const due = (k: ReminderKind) => s.reminders[k]?.on && !firedToday(k) && minutesOf(t) >= minutesOf(s.reminders[k].time);
  const m = minutesOf(t);

  if (due('morningWater') && m < 12 * 60 && !ctx.lastWaterAt) return { kind: 'morningWater', text: 'בוקר טוב, נתחיל בכוס מים?', route: 'water' };
  if (due('lunchLog') && !ctx.mealsToday.some(x => minutesOf(x.time) >= 11 * 60 && minutesOf(x.time) <= 16 * 60))
    return { kind: 'lunchLog', text: 'לא תיעדת ארוחת צהריים — רוצה לעדכן?', route: 'add' };
  if (due('waterGap') && m < 20 * 60 && (!ctx.lastWaterAt || now.getTime() - ctx.lastWaterAt > 3 * 3600e3))
    return { kind: 'waterGap', text: 'עבר זמן מאז ששתית מים', route: 'water' };
  if (due('protein') && ctx.proteinLeft >= 20) return { kind: 'protein', text: `נשארו לך ${Math.round(ctx.proteinLeft)} גרם חלבון להיום`, route: 'journal' };
  if (due('workout') && !ctx.workoutToday) return { kind: 'workout', text: 'איך היה האימון היום?', route: 'activity' };
  if (due('goal')) return { kind: 'goal', text: 'אל תשכחי את המטרה שלך', route: '' };
  if (due('daySummary')) return { kind: 'daySummary', text: 'זמן לסיכום קטן של היום', route: 'journal' };
}

export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!('Notification' in window)) return 'unsupported';
  if (Notification.permission !== 'default') return Notification.permission;
  return Notification.requestPermission();
}

export async function showSystemNotification(text: string) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.showNotification('BALANCE', { body: text, icon: './icons/icon-192.png', badge: './icons/icon-192.png', lang: 'he', dir: 'rtl', tag: 'balance' });
    else new Notification('BALANCE', { body: text, lang: 'he', dir: 'rtl' });
  } catch { /* ignore */ }
}
