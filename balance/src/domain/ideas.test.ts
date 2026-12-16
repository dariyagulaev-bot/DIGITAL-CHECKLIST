import { describe, expect, it } from 'vitest';
import { IDEAS } from '../data/ideas';
import { BUILTIN_FOODS } from '../data/foods';
import { haveScore, ideaTotals, isVegetarian, pickIdeas } from './ideas';

const foods = new Map(BUILTIN_FOODS.map(f => [f.id, f]));

describe('built-in meal ideas', () => {
  it('every ingredient is a known food, in a unit it supports', () => {
    for (const d of IDEAS) for (const [id, qty, unit] of d.ingredients) {
      const f = foods.get('b:' + id);
      expect(f, `${d.id}: ${id}`).toBeTruthy();
      expect(f!.units.some(u => u.key === unit), `${d.id}: ${id} ${unit}`).toBe(true);
      expect(qty).toBeGreaterThan(0);
    }
  });
  it('has 12 ideas per meal type, unique ids, with steps', () => {
    for (const k of ['breakfast', 'lunch', 'dinner', 'snack'] as const) expect(IDEAS.filter(d => d.kind === k)).toHaveLength(12);
    expect(new Set(IDEAS.map(d => d.id)).size).toBe(IDEAS.length);
    expect(IDEAS.every(d => d.steps.length > 0 && d.description)).toBe(true);
  });
  it('portions are sensible: meals 250–750 kcal, snacks 80–350', () => {
    for (const d of IDEAS) {
      const t = ideaTotals(d, foods);
      const [lo, hi] = d.kind === 'snack' ? [80, 350] : [250, 750];
      expect(t.kcal, `${d.id} = ${t.kcal}`).toBeGreaterThanOrEqual(lo);
      expect(t.kcal, `${d.id} = ${t.kcal}`).toBeLessThanOrEqual(hi);
    }
  });
  it('filters by preferences and what is at home', () => {
    const none = { highProtein: false, quick: false, vegetarian: false, sweet: false };
    const veg = pickIdeas({ kind: 'lunch', prefs: { ...none, vegetarian: true }, foods });
    expect(veg.length).toBeGreaterThan(0);
    expect(veg.every(p => isVegetarian(p.def))).toBe(true);
    const protein = pickIdeas({ kind: 'dinner', prefs: { ...none, highProtein: true }, foods });
    expect(protein.every(p => p.protein >= 25)).toBe(true);
    const eggs = pickIdeas({ kind: 'breakfast', prefs: none, have: 'ביצים, תרד', foods });
    expect(eggs[0].def.ingredients.some(([id]) => id === 'egg' || id === 'spinach')).toBe(true);
    expect(haveScore(IDEAS.find(d => d.id === 'b-green-shakshuka')!, 'ביצים, תרד, קישוא', foods)).toBe(3);
  });
});
