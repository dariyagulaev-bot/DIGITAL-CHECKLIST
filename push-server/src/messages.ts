import { quoteOfDay } from '../../balance/src/domain/motivation';
import type { ScheduleItem } from './schedule';

export interface Notice { title: string; body: string; url: string; tag: string }

/** Notification text. Only generic reminders: the server never knows what she ate or weighs. */
export function noticeFor(i: ScheduleItem, localDate: string): Notice {
  switch (i.kind) {
    case 'quote': return { title: 'BALANCE · משפט להיום', body: quoteOfDay(localDate), url: './#/', tag: 'quote' };
    case 'meal': return { title: i.label ? `מה אכלת ב${i.label}?` : 'מה אכלת?', body: 'לחיצה כאן, ותיעוד בשתי לחיצות. ארוחה קבועה נכנסת מיד.', url: './#/add', tag: i.key };
    case 'water': return { title: 'בוקר טוב', body: 'נתחיל בכוס מים?', url: './#/water', tag: 'water' };
    case 'workout': return { title: 'איך היה האימון היום?', body: 'אפשר לתעד בקצרה. גם הליכה נחשבת.', url: './#/activity', tag: 'workout' };
    case 'summary': return { title: 'זמן לסיכום קטן של היום', body: 'הצצה ביומן ובמה שהצליח היום.', url: './#/journal', tag: 'summary' };
    case 'goal': return { title: 'BALANCE', body: 'אל תשכחי את המטרה שלך, ותיהני מהדרך.', url: './#/', tag: 'goal' };
  }
}
