import { describe, expect, it } from 'vitest';
import { calcTargets, checkManualKcal, KCAL_AUTO_MIN } from './targets';
import { parseMealText } from './parse';
import { BUILTIN_FOODS } from '../data/foods';
import { mealFeedback, scoreDay } from './feedback';
import { itemFromFood, portionItems } from './nutrition';
import { suggest } from './cravings';
import { dueReminder, inQuiet } from './reminders';
import { defaultSettings } from '../data/defaults';
import { streak } from './streak';
import type { Meal } from '../data/types';

const me = { age: 22, heightCm: 167, weight: 70, activity: 'light' as const, strengthPerWeek: 3, pace: 'gentle' as const };
const food = (id: string) => BUILTIN_FOODS.find(f => f.id === 'b:' + id)!;

describe('targets', () => {
  it('gives a moderate, safe target for the initial profile', () => {
    const t = calcTargets(me);
    expect(t.kcal).toBeGreaterThanOrEqual(1600);
    expect(t.kcal).toBeLessThanOrEqual(1900);
    expect(t.protein).toBeGreaterThanOrEqual(110);
    expect(t.weeklyLossKg).toBeLessThanOrEqual(0.5);
    expect(t.fiber).toBeGreaterThanOrEqual(25);
  });
  it('never drops below the safety floor', () => {
    const t = calcTargets({ ...me, weight: 45, heightCm: 150, age: 60, activity: 'low', strengthPerWeek: 0, pace: 'steady' });
    expect(t.kcal).toBeGreaterThanOrEqual(KCAL_AUTO_MIN);
  });
  it('caps the deficit at 20% of expenditure', () => {
    const t = calcTargets({ ...me, pace: 'steady' });
    expect(t.deficit).toBeLessThanOrEqual(t.tdee * 0.2 + 1);
  });
  it('refuses dangerous manual targets and requires approval for low ones', () => {
    const calc = calcTargets(me);
    expect(checkManualKcal(1000, { calculated: calc, bmr: calc.bmr }).ok).toBe(false);
    const low = checkManualKcal(1400, { calculated: calc, bmr: calc.bmr });
    expect(low.ok && low.needsPro).toBe(true);
    const fine = checkManualKcal(1700, { calculated: calc, bmr: calc.bmr });
    expect(fine.ok && !fine.needsPro).toBe(true);
  });
});

describe('free-text parser', () => {
  it('parses the example sentence', () => {
    const r = parseMealText('חתיכת סלמון, כוס אורז וסלט חסה', BUILTIN_FOODS);
    expect(r.map(x => x.item?.foodId)).toEqual(['b:salmon', 'b:rice', 'b:lettuce']);
    expect(r[1].item!.grams).toBe(160);
  });
  it('reads numbers, units and Hebrew number words', () => {
    const r = parseMealText('200 גרם חזה עוף, שתי פרוסות לחם מלא, 3 ביצים, חצי אבוקדו', BUILTIN_FOODS);
    expect(r[0].item).toMatchObject({ foodId: 'b:chicken-breast', grams: 200 });
    expect(r[1].item).toMatchObject({ foodId: 'b:bread-whole', qty: 2, unit: 'slice' });
    expect(r[2].item).toMatchObject({ foodId: 'b:egg', qty: 3 });
    expect(r[3].item).toMatchObject({ foodId: 'b:avocado', qty: 0.5 });
  });
  it('does not guess unknown foods', () => {
    const r = parseMealText('קובה סלק, כוס אורז', BUILTIN_FOODS);
    expect(r[1].item?.foodId).toBe('b:rice');
    const unknown = parseMealText('קובה עיראקית', BUILTIN_FOODS);
    expect(unknown[0].unknown).toBe(true);
  });
  it('never attaches unknown text to her own custom foods', () => {
    const gnocchi = { ...BUILTIN_FOODS[0], id: 'c:1', name: 'ניוקי מבושל', aliases: [], custom: true };
    const foods = [gnocchi, ...BUILTIN_FOODS];
    expect(parseMealText('20 גרם קובה עיראקית', foods)[0].unknown).toBe(true);
    expect(parseMealText('ניוקי מבושל', foods)[0].item?.foodId).toBe('c:1');
    expect(parseMealText('20 גרם איולי כמהין', foods)[0].item).toMatchObject({ foodId: 'b:aioli', grams: 20 });
  });
  it('keeps foods that start with ו', () => {
    const r = parseMealText('קפה וופל', BUILTIN_FOODS);
    expect(r.map(x => x.item?.foodId)).toEqual(['b:coffee', 'b:wafer']);
  });
});

const targets = { kcal: 1700, protein: 120, carbs: 180, fat: 55, fiber: 25, waterMl: 2500, produce: 5 };
const meal = (ids: [string, number][], date = '2026-12-01'): Meal => ({
  id: Math.random().toString(), date, time: '13:00', type: 'lunch', createdAt: 0,
  items: ids.map(([id, q]) => itemFromFood(food(id), q))
});

describe('feedback', () => {
  it('praises protein and never judges dessert', () => {
    const m = meal([['salmon', 1], ['rice', 1], ['salad', 1]]);
    const notes = mealFeedback(m, [m], targets).map(n => n.text).join(' ');
    expect(notes).toContain('עשירה בחלבון');
    expect(notes).not.toMatch(/רע|נכשל/);
    const sweet = meal([['dark-choc', 3]]);
    const sn = mealFeedback(sweet, [sweet], targets);
    expect(sn.every(n => n.tone !== 'care' || n.text.includes('בסדר'))).toBe(true);
  });
  it('rates a day with missing data as missing, and chocolate does not lower the score', () => {
    const one = meal([['salmon', 1]]);
    expect(scoreDay({ meals: [one], waterMl: 0, targets, closed: true }).grade).toBe('missing');
    const day = [meal([['oats', 6], ['yogurt-protein', 1], ['banana', 1]]), meal([['chicken-breast', 1.5], ['rice', 1], ['salad', 1], ['tahini', 1]]),
      meal([['egg', 2], ['bread-whole', 2], ['cucumber', 1], ['tomato', 1], ['cottage', 3]]), meal([['apple', 1], ['almonds', 1]])];
    const base = scoreDay({ meals: day, waterMl: 2500, targets, closed: true });
    const withChoc = scoreDay({ meals: [...day, meal([['dark-choc', 2]])], waterMl: 2500, targets, closed: true });
    expect(['excellent', 'balanced']).toContain(base.grade);
    expect(withChoc.score).toBeGreaterThanOrEqual(base.score - 0.01);
  });
  it('divides recipes into portions', () => {
    const items = [itemFromFood(food('lentils'), 4)];
    expect(portionItems(items, 4, 1)[0].n.kcal).toBe(Math.round(items[0].n.kcal / 4 * 10) / 10);
  });
});

describe('cravings', () => {
  it('suggests a real meal when hungry for a long time', () => {
    expect(suggest({ intensity: 6, hungry: 'yes', hoursSinceMeal: 5, feelings: [] })[0].code).toBe('meal');
  });
  it('suggests waiting with a warm drink for emotional, moderate cravings', () => {
    expect(suggest({ intensity: 5, hungry: 'no', hoursSinceMeal: 1, feelings: ['bored'] })[0].code).toBe('tea');
  });
  it('suggests a measured portion for strong cravings', () => {
    expect(suggest({ intensity: 9, hungry: 'no', hoursSinceMeal: 1, feelings: [] })[0].code).toBe('portion');
  });
});

describe('reminders', () => {
  const s = defaultSettings();
  it('respects quiet hours across midnight', () => {
    expect(inQuiet(s, '23:00')).toBe(true);
    expect(inQuiet(s, '06:00')).toBe(true);
    expect(inQuiet(s, '12:00')).toBe(false);
  });
  it('fires the morning water reminder once', () => {
    const at = new Date(2026, 11, 1, 9, 0);
    const ctx = { mealsToday: [], proteinLeft: 100, workoutToday: false };
    const f = dueReminder(s, ctx, at);
    expect(f?.kind).toBe('morningWater');
    const later = dueReminder({ ...s, lastFired: { morningWater: at.getTime() } }, ctx, new Date(2026, 11, 1, 9, 30));
    expect(later).toBeUndefined();
  });
});

describe('streak', () => {
  it('counts consecutive days ending today or yesterday', () => {
    expect(streak(new Set(['2026-12-01', '2026-12-02', '2026-12-03']), '2026-12-04')).toBe(3);
    expect(streak(new Set(['2026-12-01', '2026-12-03']), '2026-12-03')).toBe(1);
  });
});
