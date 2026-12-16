import type { Food, MealItem, TemplateKind } from '../data/types';
import { IDEAS, type IdeaDef } from '../data/ideas';
import { itemFromFood, sum } from './nutrition';

/** Picking built-in ideas: by meal type, preferences, what's at home and what's left today. */

export interface IdeaPrefs { highProtein: boolean; quick: boolean; vegetarian: boolean; sweet: boolean }

const MEAT_FISH = new Set(['chicken-breast', 'pargit', 'schnitzel', 'turkey-slices', 'salmon', 'white-fish', 'tuna-water', 'tuna-oil', 'ground-beef', 'steak', 'shawarma', 'meatballs', 'burger-bun', 'shawarma-pita', 'chicken-soup']);

export function isVegetarian(d: IdeaDef) {
  return d.ingredients.every(([id]) => !MEAT_FISH.has(id));
}

/** Items for one portion (recipes are stored for all servings). */
export function ideaItems(d: IdeaDef, foods: Map<string, Food>, portions = 1): MealItem[] {
  const k = portions / Math.max(1, d.servings);
  return d.ingredients.flatMap(([id, qty, unit]) => {
    const f = foods.get('b:' + id);
    return f ? [itemFromFood(f, qty * k, unit)] : [];
  });
}

export function ideaTotals(d: IdeaDef, foods: Map<string, Food>) {
  return sum(ideaItems(d, foods).map(i => i.n));
}

const norm = (s: string) => s.replace(/[\u0591-\u05C7׳״'"]/g, '').trim();

/** How many of the things she has at home appear in the idea. */
export function haveScore(d: IdeaDef, have: string, foods: Map<string, Food>) {
  const words = have.split(/[,،\n]|\s+ו|\s+/).map(norm).filter(w => w.length >= 2);
  if (!words.length) return 0;
  const names = d.ingredients.map(([id]) => {
    const f = foods.get('b:' + id);
    return f ? [f.name, ...f.aliases].map(norm).join(' ') : '';
  });
  return words.filter(w => names.some(n => n.includes(w) || n.includes(w.replace(/(ים|ות)$/, '')))).length;
}

export interface Pick { def: IdeaDef; kcal: number; protein: number; fits: boolean; haveHits: number }

export function pickIdeas(o: {
  kind: TemplateKind; prefs: IdeaPrefs; have?: string; budget?: { kcal: number; protein: number };
  foods: Map<string, Food>; ideas?: IdeaDef[];
}): Pick[] {
  const list = (o.ideas ?? IDEAS).filter(d => d.kind === o.kind);
  const minProtein = o.kind === 'snack' ? 12 : 25;
  return list
    .map(def => {
      const t = ideaTotals(def, o.foods);
      return {
        def, kcal: t.kcal, protein: t.protein,
        fits: !o.budget || t.kcal <= Math.max(o.budget.kcal, 0) + 50,
        haveHits: o.have ? haveScore(def, o.have, o.foods) : 0
      };
    })
    .filter(p => !o.prefs.highProtein || p.protein >= minProtein)
    .filter(p => !o.prefs.quick || p.def.prepMinutes <= 15)
    .filter(p => !o.prefs.vegetarian || isVegetarian(p.def))
    .filter(p => !o.prefs.sweet || p.def.sweet)
    .sort((a, b) => b.haveHits - a.haveHits || Number(b.fits) - Number(a.fits) || b.protein - a.protein);
}
