import type { ActivityLevel, Pace, Profile, Targets } from '../data/types';

/**
 * Conservative, safety-first targets (lupus: no aggressive deficits).
 * - BMR: Mifflin-St Jeor (female).
 * - Deficit: 300 (gentle) or 450 (steady) kcal, never more than 20% of estimated expenditure.
 * - Floor: never below max(BMR, 1500) automatically.
 * - Weight-loss pace is capped at ~0.5 kg/week.
 * Exercise calories are NOT added back.
 */
export const KCAL_HARD_MIN = 1200;
export const KCAL_AUTO_MIN = 1500;
export const MAX_DEFICIT_RATIO = 0.2;
export const MAX_WEEKLY_LOSS_KG = 0.5;

const ACTIVITY_FACTOR: Record<ActivityLevel, number> = { low: 1.25, light: 1.375, moderate: 1.5, high: 1.65 };
const PACE_DEFICIT: Record<Pace, number> = { gentle: 300, steady: 450 };

export interface TargetInput {
  age: number;
  heightCm: number;
  weight: number;
  activity: ActivityLevel;
  strengthPerWeek: number;
  pace: Pace;
  waterGoalMl?: number;
}

export interface TargetResult extends Targets {
  bmr: number;
  tdee: number;
  deficit: number;
  floor: number;
  weeklyLossKg: number;
}

const r5 = (n: number) => Math.round(n / 5) * 5;
const r10 = (n: number) => Math.round(n / 10) * 10;

export function bmrFemale(weight: number, heightCm: number, age: number) {
  return 10 * weight + 6.25 * heightCm - 5 * age - 161;
}

export function calcTargets(i: TargetInput): TargetResult {
  const bmr = bmrFemale(i.weight, i.heightCm, i.age);
  const factor = ACTIVITY_FACTOR[i.activity] + Math.min(Math.max(i.strengthPerWeek, 0), 5) * 0.015;
  const tdee = bmr * factor;
  const floor = Math.max(bmr, KCAL_AUTO_MIN);
  const maxDeficitByPace = (MAX_WEEKLY_LOSS_KG * 7700) / 7;
  let deficit = Math.min(PACE_DEFICIT[i.pace], tdee * MAX_DEFICIT_RATIO, maxDeficitByPace);
  let kcal = tdee - deficit;
  if (kcal < floor) { kcal = floor; deficit = Math.max(0, tdee - floor); }
  kcal = r10(kcal);

  const protein = r5(Math.min(Math.max(1.7 * i.weight, 90), 150));
  const fat = r5(Math.max(0.8 * i.weight, (0.28 * kcal) / 9));
  const carbs = r5(Math.max(100, (kcal - protein * 4 - fat * 9) / 4));
  const fiber = Math.max(25, r5((14 * kcal) / 1000));
  const waterMl = i.waterGoalMl ?? Math.round((35 * i.weight) / 250) * 250;

  return {
    kcal, protein, carbs, fat, fiber, waterMl, produce: 5,
    bmr: Math.round(bmr), tdee: Math.round(tdee), deficit: Math.round(deficit), floor: Math.round(floor),
    weeklyLossKg: Math.round(((deficit * 7) / 7700) * 100) / 100
  };
}

/** Effective targets: manual values override calculated ones (if they passed validation). */
export function effectiveTargets(p: Profile): Targets {
  const m = p.manual ?? {};
  return {
    kcal: m.kcal ?? p.calculated.kcal,
    protein: m.protein ?? p.calculated.protein,
    carbs: m.carbs ?? p.calculated.carbs,
    fat: m.fat ?? p.calculated.fat,
    fiber: m.fiber ?? p.calculated.fiber,
    waterMl: p.waterGoalMl || p.calculated.waterMl,
    produce: m.produce ?? p.calculated.produce
  };
}

export type ManualCheck = { ok: true; needsPro: boolean; warning?: string } | { ok: false; error: string };

/** Validate a manual calorie target. Dangerous values are refused; unusual ones need professional approval. */
export function checkManualKcal(kcal: number, p: Pick<Profile, 'calculated'> & { bmr?: number }): ManualCheck {
  if (!Number.isFinite(kcal) || kcal <= 0) return { ok: false, error: 'יש להזין מספר תקין' };
  if (kcal < KCAL_HARD_MIN) return { ok: false, error: `יעד מתחת ל־${KCAL_HARD_MIN} קק״ל אינו בטוח ולא ניתן לשמור אותו באפליקציה.` };
  const floor = Math.max(p.bmr ?? 0, KCAL_AUTO_MIN);
  if (kcal < floor) return { ok: true, needsPro: true, warning: `היעד נמוך מ־${floor} קק״ל, הרצפה הבטוחה שחושבה עבורך. אפשר לשמור רק באישור רופאה או דיאטנית.` };
  if (kcal > p.calculated.kcal * 1.35) return { ok: true, needsPro: false, warning: 'היעד גבוה משמעותית מההערכה. זה בסדר אם זו המלצה מקצועית.' };
  return { ok: true, needsPro: false };
}

export function weeksToGoal(current: number, goal: number, weeklyLossKg: number): [number, number] | null {
  const diff = current - goal;
  if (diff <= 0 || weeklyLossKg <= 0) return null;
  // Real progress is slower and non-linear; present a range.
  return [Math.ceil(diff / weeklyLossKg), Math.ceil(diff / (weeklyLossKg * 0.7))];
}

export const ACTIVITY_LABEL: Record<ActivityLevel, string> = {
  low: 'רוב היום בישיבה',
  light: 'הליכות קלות במהלך היום',
  moderate: 'הרבה תנועה ביום',
  high: 'עבודה פיזית / פעילות גבוהה'
};
export const PACE_LABEL: Record<Pace, string> = {
  gentle: 'עדין · כ־0.3 ק״ג בשבוע',
  steady: 'יציב · עד 0.5 ק״ג בשבוע'
};
