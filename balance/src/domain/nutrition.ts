import type { Food, Meal, MealItem, MealType, Nutrients, UnitKey } from '../data/types';
import { UNIT_LABEL } from '../data/foods';
import { uid } from '../lib/id';

export const ZERO: Nutrients = { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium: 0 };

export function gramsFor(food: Food, qty: number, unit: UnitKey): number {
  const u = food.units.find(x => x.key === unit) ?? food.units[0];
  return Math.round(qty * u.grams * 10) / 10;
}

export function scale(per100: Nutrients, grams: number): Nutrients {
  const f = grams / 100;
  const r = (n: number) => Math.round(n * f * 10) / 10;
  return {
    kcal: Math.round(per100.kcal * f), protein: r(per100.protein), carbs: r(per100.carbs), fat: r(per100.fat),
    fiber: r(per100.fiber), sugar: r(per100.sugar), sodium: per100.sodium === undefined ? undefined : Math.round(per100.sodium * f)
  };
}

export function itemFromFood(food: Food, qty = 1, unit: UnitKey = food.defaultUnit): MealItem {
  const grams = gramsFor(food, qty, unit);
  return {
    id: uid(), foodId: food.id, name: food.name, qty, unit, grams, n: scale(food.per100, grams),
    produceServings: food.produce ? Math.round((grams / 80) * 10) / 10 : 0,
    estimate: food.estimate, sweet: food.sweet
  };
}

export function rescaleItem(item: MealItem, food: Food | undefined, qty: number, unit: UnitKey): MealItem {
  if (!food) {
    const k = item.qty ? qty / item.qty : 1;
    const n = Object.fromEntries(Object.entries(item.n).map(([key, v]) => [key, v === undefined ? v : Math.round(v * k * 10) / 10])) as unknown as Nutrients;
    return { ...item, qty, unit, grams: Math.round(item.grams * k), n, produceServings: item.produceServings * k };
  }
  return { ...itemFromFood(food, qty, unit), id: item.id };
}

export function sum(list: Nutrients[]): Nutrients {
  const out = { ...ZERO };
  let hasSodium = false;
  for (const n of list) {
    out.kcal += n.kcal; out.protein += n.protein; out.carbs += n.carbs; out.fat += n.fat;
    out.fiber += n.fiber; out.sugar += n.sugar;
    if (n.sodium !== undefined) { out.sodium = (out.sodium ?? 0) + n.sodium; hasSodium = true; }
  }
  if (!hasSodium) out.sodium = undefined;
  return out;
}

export const mealTotals = (m: Pick<Meal, 'items'>) => sum(m.items.map(i => i.n));
export const produceOf = (meals: Pick<Meal, 'items'>[]) =>
  Math.round(meals.flatMap(m => m.items).reduce((s, i) => s + i.produceServings, 0) * 10) / 10;

export function dayTotals(meals: Meal[]) {
  return { ...sum(meals.map(mealTotals)), produce: produceOf(meals), meals: meals.length };
}

/** Portion of a recipe: divide every item by the number of portions. */
export function portionItems(items: MealItem[], servings: number, portions = 1): MealItem[] {
  const k = portions / Math.max(1, servings);
  return items.map(i => ({
    ...i, id: uid(), qty: Math.round(i.qty * k * 100) / 100, grams: Math.round(i.grams * k),
    produceServings: Math.round(i.produceServings * k * 10) / 10,
    n: Object.fromEntries(Object.entries(i.n).map(([key, v]) => [key, v === undefined ? v : Math.round(v * k * 10) / 10])) as unknown as Nutrients
  }));
}

export function qtyLabel(i: Pick<MealItem, 'qty' | 'unit'>, food?: Food) {
  const custom = food?.units.find(u => u.key === i.unit)?.label;
  const q = Math.round(i.qty * 100) / 100;
  const half = q === 0.5 ? 'חצי' : String(q);
  return `${half} ${custom ?? UNIT_LABEL[i.unit]}`;
}

export const MEAL_LABEL: Record<MealType, string> = {
  breakfast: 'ארוחת בוקר', snack1: 'ביניים', lunch: 'ארוחת צהריים', snack2: 'ארוחת ארבע', dinner: 'ארוחת ערב', night: 'לילה'
};

export function mealTypeFor(time: string): MealType {
  const h = Number(time.slice(0, 2));
  if (h < 5) return 'night';
  if (h < 10.5) return 'breakfast';
  if (h < 12) return 'snack1';
  if (h < 15) return 'lunch';
  if (h < 18) return 'snack2';
  if (h < 22) return 'dinner';
  return 'night';
}
