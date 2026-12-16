import type { DayKey, Food, Meal, MealItem, MealType, Nutrients, SavedMeal, TemplateKind } from '../data/types';
import { itemFromFood, mealTypeFor } from './nutrition';
import { uid } from '../lib/id';
import { diffDays } from '../lib/dates';

/**
 * Fixed meals are templates. Logging one creates an independent COPY (new item ids, no shared
 * references), so editing or deleting the template never changes past diary entries.
 */

export const KIND_LABEL: Record<TemplateKind, string> = { breakfast: 'בוקר', lunch: 'צהריים', dinner: 'ערב', snack: 'נשנוש' };

export const PORTIONS: [number, string][] = [[0.5, 'חצי מנה'], [1, 'מנה רגילה'], [1.5, 'מנה וחצי']];

const r1 = (n: number) => Math.round(n * 10) / 10;

export function scaleItem(i: MealItem, k: number): MealItem {
  return {
    ...i,
    qty: Math.round(i.qty * k * 100) / 100,
    grams: r1(i.grams * k),
    produceServings: r1(i.produceServings * k),
    n: Object.fromEntries(Object.entries(i.n).map(([key, v]) => [key, v === undefined ? v : key === 'kcal' || key === 'sodium' ? Math.round(v * k) : r1(v * k)])) as unknown as Nutrients
  };
}

export const scaleItems = (items: MealItem[], k: number) => items.map(i => scaleItem(i, k));

/** One portion of the template (a recipe's items are for the whole pot). */
export function basePortion(t: Pick<SavedMeal, 'items' | 'servings'>): MealItem[] {
  return scaleItems(t.items, 1 / Math.max(1, t.servings));
}

/** Back from one portion to the template's stored quantities. */
export function toTemplateItems(onePortion: MealItem[], servings: number): MealItem[] {
  return scaleItems(onePortion, Math.max(1, servings));
}

/** Copy for the diary: fresh ids so nothing is shared with the template. */
export function copyItems(items: MealItem[]): MealItem[] {
  return items.map(i => ({ ...i, n: { ...i.n }, id: uid() }));
}

/** Replace an ingredient, keeping the same weight when the new food can be measured in grams/ml. */
export function swapItem(old: MealItem, food: Food): MealItem {
  const base = food.units[0];
  const item = base && (base.key === 'g' || base.key === 'ml')
    ? itemFromFood(food, Math.round(old.grams), base.key)
    : itemFromFood(food);
  return { ...item, id: old.id };
}

/** Did she change the ingredients (not just the portion size)? */
export function ingredientsChanged(a: MealItem[], b: MealItem[]): boolean {
  if (a.length !== b.length) return true;
  return a.some((x, i) => {
    const y = b[i];
    return x.foodId !== y.foodId || x.name !== y.name || Math.abs(x.grams - y.grams) > 0.5 || x.unit !== y.unit || Math.abs(x.n.kcal - y.n.kcal) > 0.5;
  });
}

export function defaultMealType(kind: TemplateKind, time: string): MealType {
  if (kind !== 'snack') return kind;
  const t = mealTypeFor(time);
  return t === 'snack1' || t === 'snack2' || t === 'night' ? t : 'snack2';
}

export function kindForTime(time: string): TemplateKind {
  const t = mealTypeFor(time);
  return t === 'breakfast' || t === 'lunch' || t === 'dinner' ? t : 'snack';
}

/** Last time each template was eaten, from diary entries that were copied from it. */
export function lastEaten(meals: Pick<Meal, 'templateId' | 'date' | 'time'>[]): Map<string, { date: DayKey; time: string }> {
  const m = new Map<string, { date: DayKey; time: string }>();
  for (const x of meals) {
    if (!x.templateId) continue;
    const cur = m.get(x.templateId);
    if (!cur || `${x.date} ${x.time}` > `${cur.date} ${cur.time}`) m.set(x.templateId, { date: x.date, time: x.time });
  }
  return m;
}

export function lastEatenLabel(l: { date: DayKey } | undefined, today: DayKey): string {
  if (!l) return 'עוד לא נאכלה';
  const d = diffDays(today, l.date);
  if (d <= 0) return 'נאכלה היום';
  if (d === 1) return 'נאכלה אתמול';
  if (d < 7) return `נאכלה לפני ${d} ימים`;
  if (d < 14) return 'נאכלה לפני שבוע';
  return `נאכלה לפני ${Math.round(d / 7)} שבועות`;
}

/** Sort: favorites, then most recently eaten, then name. */
export function sortTemplates(list: SavedMeal[], last: Map<string, { date: DayKey; time: string }>): SavedMeal[] {
  const key = (s: SavedMeal) => { const l = last.get(s.id); return l ? `${l.date} ${l.time}` : ''; };
  return [...list].sort((a, b) =>
    Number(b.favorite) - Number(a.favorite) || key(b).localeCompare(key(a)) || a.name.localeCompare(b.name, 'he'));
}

export function matchesQuery(s: SavedMeal, q: string): boolean {
  const t = q.trim();
  if (!t) return true;
  return s.name.includes(t) || s.items.some(i => i.name.includes(t));
}
