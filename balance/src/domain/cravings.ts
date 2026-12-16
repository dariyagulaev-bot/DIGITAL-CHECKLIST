import type { Craving, Feeling } from '../data/types';

export interface CravingAnswers {
  intensity: number;
  hungry: 'yes' | 'little' | 'no';
  hoursSinceMeal: number;
  feelings: Feeling[];
}

export interface Suggestion { code: string; title: string; detail: string }

export const SUGGESTIONS: Record<string, Suggestion> = {
  meal: { code: 'meal', title: 'ארוחה אמיתית', detail: 'עבר זמן מאז שאכלת. ייתכן שהגוף מבקש אנרגיה ולא דווקא סוכר. ארוחה עם חלבון ופחמימה תשביע, ואחריה אפשר מתוק קטן אם עדיין בא.' },
  portion: { code: 'portion', title: 'מנה מדודה של המתוק שרצית', detail: 'כשחשק חזק, הכי נכון לאכול את מה שבאמת בא לך, במנה מתוכננת: 2–3 קוביות שוקולד, כדור גלידה או עוגייה אחת. בישיבה, על צלחת, ובהנאה.' },
  yogurt: { code: 'yogurt', title: 'יוגורט או משקה חלבון עם משהו מתוק', detail: 'יוגורט חלבון עם כפית דבש או ממרח, או משקה חלבון בטעם שוקו. מתוק, משביע ומוסיף חלבון.' },
  fruitChoc: { code: 'fruitChoc', title: 'פרי עם שוקולד', detail: 'תותים, בננה או תפוח עם קובייה–שתיים של שוקולד מריר. מתיקות, סיבים ושובע.' },
  tea: { code: 'tea', title: 'שתייה חמה והמתנה של 10 דקות', detail: 'כשהחשק מגיע מעייפות, לחץ או שעמום, לפעמים הוא עובר מעצמו. תה, קפה או שוקו קטן, ולבדוק שוב בעוד 10 דקות.' }
};

/** Pick the most fitting option first; the others are shown as alternatives. */
export function suggest(a: CravingAnswers): Suggestion[] {
  const order: string[] = [];
  const emotional = a.feelings.some(f => f === 'tired' || f === 'stressed' || f === 'bored' || f === 'sad');
  if (a.hungry === 'yes' || a.hoursSinceMeal >= 4) order.push('meal');
  if (a.intensity >= 8) order.push('portion');
  if (emotional && a.intensity <= 7) order.push('tea');
  if (a.hungry === 'little') order.push('yogurt');
  order.push('fruitChoc', 'yogurt', 'portion', 'tea', 'meal');
  return [...new Set(order)].map(c => SUGGESTIONS[c]);
}

export const FEELING_LABEL: Record<Feeling, string> = {
  tired: 'עייפה', stressed: 'לחוצה', bored: 'משועממת', sad: 'עצובה', happy: 'במצב רוח טוב', none: 'שום דבר מיוחד'
};

const BUCKETS = [
  { label: 'בוקר', from: 5, to: 11 },
  { label: 'צהריים', from: 11, to: 15 },
  { label: 'אחה״צ', from: 15, to: 18 },
  { label: 'ערב', from: 18, to: 22 },
  { label: 'לילה', from: 22, to: 29 }
];

export function cravingPatterns(list: Craving[]) {
  const byBucket = BUCKETS.map(b => ({
    label: b.label,
    count: list.filter(c => { const h = c.hour < 5 ? c.hour + 24 : c.hour; return h >= b.from && h < b.to; }).length
  }));
  const byWeekday = Array.from({ length: 7 }, (_, i) => list.filter(c => new Date(c.date + 'T12:00').getDay() === i).length);
  const peak = [...byBucket].sort((a, b) => b.count - a.count)[0];
  const decided = list.filter(c => c.outcome !== 'pending');
  const passed = decided.filter(c => c.outcome === 'passed').length;
  const feelings = new Map<Feeling, number>();
  list.forEach(c => c.feelings.forEach(f => f !== 'none' && feelings.set(f, (feelings.get(f) ?? 0) + 1)));
  const topFeeling = [...feelings.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  return {
    byBucket, byWeekday, total: list.length,
    peak: peak && peak.count > 0 ? peak.label : undefined,
    passedRate: decided.length ? passed / decided.length : undefined,
    avgIntensity: list.length ? list.reduce((s, c) => s + c.intensity, 0) / list.length : undefined,
    topFeeling: topFeeling ? FEELING_LABEL[topFeeling] : undefined
  };
}
