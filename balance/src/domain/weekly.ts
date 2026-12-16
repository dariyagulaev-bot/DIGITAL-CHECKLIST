import type { Checkin, Craving, Meal, Profile, Targets, WaterLog, Workout, DayKey } from '../data/types';
import { addDays, daysOf } from '../lib/dates';
import { dayTotals } from './nutrition';

export interface WeekData {
  start: DayKey;
  meals: Meal[];
  water: WaterLog[];
  checkins: Checkin[];
  workouts: Workout[];
  cravings: Craving[];
  prevCheckins: Checkin[];
}

const avg = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : undefined);

export function weightAvg(checkins: Checkin[]) {
  return avg(checkins.filter(c => c.weight).map(c => c.weight!));
}

/** 7-day trailing average per day, to soften daily fluctuations. */
export function rollingWeights(checkins: Checkin[]) {
  const w = checkins.filter(c => c.weight).sort((a, b) => a.date.localeCompare(b.date));
  return w.map(c => {
    const from = addDays(c.date, -6);
    const win = w.filter(x => x.date >= from && x.date <= c.date).map(x => x.weight!);
    return { date: c.date, weight: c.weight!, avg: avg(win)! };
  });
}

export interface Mission { code: string; text: string; target: number; unit: string }

export const MISSIONS: Record<string, Mission> = {
  water: { code: 'water', text: 'לשתות עוד שתי כוסות מים ביום', target: 5, unit: 'ימים עם יעד המים' },
  veg: { code: 'veg', text: 'להוסיף ירק לארוחת הצהריים', target: 5, unit: 'ימים עם 5 מנות ירק ופרי' },
  protein: { code: 'protein', text: 'להגיע ליעד החלבון בארבעה ימים השבוע', target: 4, unit: 'ימים עם יעד חלבון' },
  sweet: { code: 'sweet', text: 'לתכנן מראש את המתוק היומי', target: 5, unit: 'ימים שבהם המתוק תועד' },
  strength: { code: 'strength', text: 'לבצע שלושה אימוני כוח', target: 3, unit: 'אימוני כוח' },
  log: { code: 'log', text: 'לתעד לפחות שתי ארוחות בכל יום', target: 6, unit: 'ימים מתועדים' }
};

export function summarizeWeek(w: WeekData, t: Targets, p: Profile) {
  const days = daysOf(w.start, 7);
  const perDay = days.map(d => {
    const meals = w.meals.filter(m => m.date === d);
    const tot = dayTotals(meals);
    const water = w.water.filter(x => x.date === d).reduce((s, x) => s + x.ml, 0);
    return { d, logged: meals.length >= 2, tot, water, sweetLogged: meals.some(m => m.items.some(i => i.sweet)) };
  });
  const logged = perDay.filter(x => x.logged);
  const strength = w.workouts.filter(x => x.type === 'strength').length;
  const r = {
    daysLogged: logged.length,
    workouts: w.workouts.length,
    strength,
    avgProtein: avg(logged.map(x => x.tot.protein)),
    avgKcal: avg(logged.map(x => x.tot.kcal)),
    avgWater: avg(perDay.filter(x => x.water > 0).map(x => x.water)),
    proteinDays: perDay.filter(x => x.tot.protein >= t.protein * 0.9).length,
    waterDays: perDay.filter(x => x.water >= t.waterMl).length,
    produceDays: perDay.filter(x => x.tot.produce >= t.produce).length,
    sweetDays: perDay.filter(x => x.sweetLogged).length,
    cravings: w.cravings.length,
    weightAvg: weightAvg(w.checkins),
    prevWeightAvg: weightAvg(w.prevCheckins)
  };
  // Ratios for strengths / improvement
  const ratios: { key: string; v: number; good: string; improve: string }[] = [
    { key: 'log', v: r.daysLogged / 7, good: `תיעדת ${r.daysLogged} ימים השבוע. ההתמדה הזאת היא הבסיס להכל.`, improve: 'לתעד קצת יותר ימים, גם בקצרה.' },
    { key: 'protein', v: r.proteinDays / 7, good: `הגעת ליעד החלבון ב־${r.proteinDays} ימים.`, improve: 'להגיע ליעד החלבון ביותר ימים.' },
    { key: 'water', v: r.waterDays / 7, good: `שתית מספיק מים ב־${r.waterDays} ימים.`, improve: 'לשתות קצת יותר מים במהלך היום.' },
    { key: 'veg', v: r.produceDays / 7, good: `אכלת 5 מנות ירק ופרי ב־${r.produceDays} ימים.`, improve: 'להוסיף ירקות לארוחות.' },
    { key: 'strength', v: Math.min(1, strength / Math.max(1, p.strengthPerWeek)), good: `ביצעת ${strength} אימוני כוח, כמו שתכננת.`, improve: 'לשמור על אימוני הכוח שתכננת.' }
  ];
  const sorted = [...ratios].sort((a, b) => b.v - a.v);
  const best = sorted[0].v > 0 ? sorted[0] : undefined;
  const worst = sorted[sorted.length - 1];
  let mission: Mission;
  if (r.cravings >= 5 && worst.v > 0.5) mission = MISSIONS.sweet;
  else mission = MISSIONS[worst.key] ?? MISSIONS.log;
  return { ...r, perDay, best: best?.good, improve: worst.improve, mission };
}

export function missionProgress(code: string, s: ReturnType<typeof summarizeWeek>): number {
  switch (code) {
    case 'water': return s.waterDays;
    case 'veg': return s.produceDays;
    case 'protein': return s.proteinDays;
    case 'sweet': return s.sweetDays;
    case 'strength': return s.strength;
    default: return s.daysLogged;
  }
}
