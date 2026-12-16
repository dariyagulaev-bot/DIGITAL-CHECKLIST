import type { Checkin, Meal, Targets } from '../data/types';
import { dayTotals } from './nutrition';

/**
 * Gentle safety signals. When they appear the app suggests talking to a professional.
 * - 3+ of the last 7 days with very low intake (≥2 meals logged but < 60% of target or < 1000 kcal)
 * - dizziness / weakness reported in the last 7 days
 * - average weight dropping more than ~1% a week
 */
export function safetySignals(days: string[], meals: Meal[], checkins: Checkin[], t: Targets) {
  const reasons: string[] = [];
  const low = days.filter(d => {
    const tot = dayTotals(meals.filter(m => m.date === d));
    return tot.meals >= 2 && tot.kcal < Math.max(1000, t.kcal * 0.6);
  }).length;
  if (low >= 3) reasons.push('בכמה ימים השבוע האכילה הייתה נמוכה מאוד ביחס לצורך שלך.');
  if (checkins.some(c => days.includes(c.date) && c.dizzy)) reasons.push('דיווחת על סחרחורת או חולשה.');
  return reasons;
}

export function fastLoss(prevAvg?: number, curAvg?: number) {
  if (!prevAvg || !curAvg) return false;
  return prevAvg - curAvg > prevAvg * 0.01;
}

export const PRO_TEXT = 'בגלל לופוס או טיפול תרופתי, שינויים תזונתיים משמעותיים כדאי לעשות בליווי רופאה או דיאטנית. החישובים באפליקציה הם הערכה בלבד.';
