import type { Meal, Nutrients, Targets } from '../data/types';
import { dayTotals, mealTotals } from './nutrition';

/**
 * Non-judgmental feedback. Never "bad", never "failed", never a penalty for dessert.
 * Desserts and chocolate are not part of any score.
 */

export interface Note { tone: 'good' | 'tip' | 'info' | 'care'; text: string }

export function mealFeedback(meal: Pick<Meal, 'items'>, dayMeals: Meal[], t: Targets): Note[] {
  const n = mealTotals(meal);
  const produce = meal.items.reduce((s, i) => s + i.produceServings, 0);
  const notes: Note[] = [];
  if (n.protein >= 25) notes.push({ tone: 'good', text: 'הארוחה עשירה בחלבון ומתאימה לשמירה על מסת השריר.' });
  else if (n.kcal >= 250 && n.protein < 12) notes.push({ tone: 'tip', text: 'אפשר להוסיף לארוחה מקור חלבון קטן: ביצה, יוגורט, קוטג׳, טונה או קטניות. זה גם עוזר לשובע.' });
  if (produce >= 1.5) notes.push({ tone: 'good', text: 'יש בארוחה ירקות או פירות. זה מוסיף נפח, סיבים וויטמינים.' });
  else if (n.kcal >= 300 && produce < 0.5) notes.push({ tone: 'tip', text: 'כדי שהארוחה תהיה משביעה יותר, אפשר להוסיף ירקות.' });
  if (n.fiber >= 8) notes.push({ tone: 'good', text: 'ארוחה עשירה בסיבים, טוב לשובע ולעיכול.' });
  if (meal.items.some(i => i.sweet)) notes.push({ tone: 'info', text: 'נהנית ממשהו מתוק. זה חלק לגיטימי מאכילה מאוזנת, ותיעוד שלו הוא בדיוק מה שעושה את ההבדל.' });

  const day = dayTotals(dayMeals);
  const leftProtein = Math.round(t.protein - day.protein);
  if (leftProtein >= 15) notes.push({ tone: 'info', text: `נשארו לך היום בערך ${leftProtein} גרם חלבון.` });
  else if (leftProtein < 15 && day.protein >= t.protein * 0.9) notes.push({ tone: 'good', text: 'הגעת ליעד החלבון של היום.' });
  if (day.kcal > t.kcal * 1.1) notes.push({ tone: 'care', text: 'חרגת מעט מהיעד, וזה בסדר. אין צורך לפצות בצום או לדלג על ארוחות. ממשיכים כרגיל בארוחה הבאה.' });
  return notes;
}

export interface DayInput {
  meals: Meal[];
  waterMl: number;
  targets: Targets;
  /** Whether the day is over (past day, or after 20:00 today). */
  closed: boolean;
}

export type DayGrade = 'excellent' | 'balanced' | 'small-step' | 'missing';

export const GRADE_LABEL: Record<DayGrade, string> = {
  excellent: 'מצוין',
  balanced: 'יום מאוזן',
  'small-step': 'יש מקום לשיפור קטן',
  missing: 'חסרים נתונים'
};

export interface DayScore {
  grade: DayGrade;
  score: number;
  parts: { key: string; label: string; value: number }[];
  totals: Nutrients & { produce: number; meals: number };
}

const clamp = (n: number) => Math.max(0, Math.min(1, n));

export function kcalFit(kcal: number, target: number) {
  const r = kcal / target;
  if (r >= 0.85 && r <= 1.1) return 1;
  if (r >= 0.75 && r <= 1.2) return 0.65;
  return 0.35;
}

export function scoreDay(d: DayInput): DayScore {
  const totals = dayTotals(d.meals);
  const t = d.targets;
  const parts = [
    { key: 'protein', label: 'חלבון', value: clamp(totals.protein / t.protein) },
    { key: 'produce', label: 'ירקות ופירות', value: clamp(totals.produce / t.produce) },
    { key: 'water', label: 'מים', value: clamp(d.waterMl / t.waterMl) },
    { key: 'fiber', label: 'סיבים', value: clamp(totals.fiber / t.fiber) },
    { key: 'kcal', label: 'התאמה ליעד', value: totals.meals ? kcalFit(totals.kcal, t.kcal) : 0 },
    { key: 'log', label: 'תיעוד', value: clamp(totals.meals / 3) }
  ];
  const w: Record<string, number> = { protein: 0.22, produce: 0.18, water: 0.15, fiber: 0.15, kcal: 0.15, log: 0.15 };
  const score = parts.reduce((s, p) => s + p.value * w[p.key], 0);
  let grade: DayGrade;
  if (totals.meals < 2) grade = 'missing';
  else if (score >= 0.85) grade = 'excellent';
  else if (score >= 0.65) grade = 'balanced';
  else grade = 'small-step';
  return { grade, score, parts, totals };
}

export function dayNotes(d: DayInput): Note[] {
  const { totals } = scoreDay(d);
  const t = d.targets;
  const notes: Note[] = [];
  if (!totals.meals) return [{ tone: 'info', text: 'עוד לא תיעדת היום. גם ארוחה אחת היא התחלה טובה.' }];
  if (totals.kcal > t.kcal * 1.1) notes.push({ tone: 'care', text: 'חרגת מעט מהיעד, וזה בסדר. אין צורך לפצות בצום או לדלג על ארוחות.' });
  if (d.closed && totals.meals >= 2 && totals.kcal < t.kcal * 0.7)
    notes.push({ tone: 'care', text: 'אכלת פחות מדי ביחס ליעד. כדאי לוודא שאת מקבלת מספיק אנרגיה, במיוחד בימי אימון.' });
  if (d.closed && totals.fiber < t.fiber * 0.6)
    notes.push({ tone: 'tip', text: 'היום היה מעט סיבים. מחר אפשר לשלב פרי, ירקות או שיבולת שועל.' });
  if (totals.protein >= t.protein * 0.9) notes.push({ tone: 'good', text: 'הגעת ליעד החלבון. זה בדיוק מה ששומר על השריר בזמן ירידה.' });
  else if (!d.closed) notes.push({ tone: 'info', text: `נשארו לך היום בערך ${Math.round(t.protein - totals.protein)} גרם חלבון.` });
  if (totals.produce >= t.produce) notes.push({ tone: 'good', text: `${totals.produce} מנות ירק ופרי היום. מעולה.` });
  if (d.waterMl >= t.waterMl) notes.push({ tone: 'good', text: 'הגעת ליעד המים.' });
  return notes;
}

export const WEIGHT_NOTE = 'המשקל לא תמיד יורד באופן רציף, במיוחד בעקבות נוזלים, מחזור ואימוני כוח. הממוצע השבועי הוא מה שחשוב.';
