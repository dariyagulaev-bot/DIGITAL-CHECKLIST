import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { BUILTIN_FOODS } from '../data/foods';
import { itemFromFood } from './nutrition';
import { basePortion, copyItems, ingredientsChanged, lastEaten, lastEatenLabel, scaleItems, swapItem, toTemplateItems } from './templates';
import type { SavedMeal } from '../data/types';
import { db } from '../data/db';
import { repo } from '../data/repo';

const food = (id: string) => BUILTIN_FOODS.find(f => f.id === 'b:' + id)!;
const salmonRice = (): SavedMeal => ({
  id: 't1', name: 'סלמון טריאקי עם אורז', kind: 'dinner', servings: 1, favorite: true, createdAt: 0,
  items: [itemFromFood(food('salmon'), 120, 'g'), itemFromFood(food('rice'), 150, 'g'), itemFromFood(food('teriyaki'), 1, 'tbsp'), itemFromFood(food('honey'), 1, 'tsp')]
});

describe('fixed meal templates', () => {
  it('scales portions and recalculates values', () => {
    const t = salmonRice();
    const half = scaleItems(basePortion(t), 0.5);
    expect(half[0].grams).toBe(60);
    expect(half[0].n.kcal).toBe(Math.round(t.items[0].n.kcal * 0.5));
  });
  it('recipes are stored for the whole pot and logged per portion', () => {
    const t = { ...salmonRice(), servings: 4 };
    expect(basePortion(t)[1].grams).toBe(37.5);
    expect(toTemplateItems(basePortion(t), 4)[1].grams).toBe(150);
  });
  it('detects ingredient changes but not portion size', () => {
    const t = salmonRice();
    const base = basePortion(t);
    expect(ingredientsChanged(base, base)).toBe(false);
    expect(ingredientsChanged(base, base.slice(0, 3))).toBe(true); // without honey
    const swapped = base.map((i, k) => (k === 1 ? swapItem(i, food('potato')) : i));
    expect(swapped[1].foodId).toBe('b:potato');
    expect(swapped[1].grams).toBe(150); // same weight
    expect(ingredientsChanged(base, swapped)).toBe(true);
  });
  it('copies have fresh ids and no shared objects', () => {
    const t = salmonRice();
    const c = copyItems(t.items);
    expect(c[0].id).not.toBe(t.items[0].id);
    c[0].n.kcal = 1;
    expect(t.items[0].n.kcal).not.toBe(1);
  });
  it('finds when a template was last eaten', () => {
    const l = lastEaten([{ templateId: 't1', date: '2026-12-10', time: '13:00' }, { templateId: 't1', date: '2026-12-12', time: '08:00' }, { date: '2026-12-13', time: '09:00' }]);
    expect(l.get('t1')).toEqual({ date: '2026-12-12', time: '08:00' });
    expect(lastEatenLabel(l.get('t1'), '2026-12-15')).toBe('נאכלה לפני 3 ימים');
    expect(lastEatenLabel(undefined, '2026-12-15')).toBe('עוד לא נאכלה');
  });
  it('logging creates a copy: editing the template later does not change the diary', async () => {
    await db.delete(); await db.open();
    const t = salmonRice();
    await repo.saveSaved(t);
    const m = await repo.logTemplate(t, { date: '2026-12-15', time: '19:00' });
    expect(m.templateId).toBe('t1');
    expect(m.type).toBe('dinner');
    await repo.saveSaved({ ...t, items: [itemFromFood(food('salmon'), 100, 'g')] });
    const logged = await db.meals.get(m.id);
    expect(logged!.items).toHaveLength(4);
    expect(logged!.items[0].grams).toBe(120);
    await repo.deleteSaved('t1');
    expect(await db.meals.get(m.id)).toBeTruthy();
  });
});
