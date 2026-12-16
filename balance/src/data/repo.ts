import { db } from './db';
import { BUILTIN_FOODS } from './foods';
import { defaultSettings } from './defaults';
import type { Checkin, Craving, Food, Meal, Profile, SavedMeal, Settings, WaterLog, Workout } from './types';
import { uid } from '../lib/id';
import { dayKey, nowTime } from '../lib/dates';
import { compressImage } from '../lib/image';

/** Data access. Screens call these; only this file and backup.ts write to the DB. */
export const repo = {
  async init() {
    if (!(await db.settings.get('app'))) await db.settings.put(defaultSettings());
    // Upsert built-in foods (keeps her "favorite" flag and edits she made to a built-in).
    const existing = new Map((await db.foods.where('id').startsWith('b:').toArray()).map(f => [f.id, f]));
    const toPut = BUILTIN_FOODS.filter(f => !existing.has(f.id) || !existing.get(f.id)!.edited)
      .map(f => ({ ...f, favorite: existing.get(f.id)?.favorite }));
    if (toPut.length) await db.foods.bulkPut(toPut);
  },

  async settings(): Promise<Settings> {
    return (await db.settings.get('app')) ?? defaultSettings();
  },
  async patchSettings(p: Partial<Settings>) {
    const s = await this.settings();
    await db.settings.put({ ...s, ...p });
  },

  saveProfile: (p: Profile) => db.profile.put(p),

  // Meals
  async saveMeal(m: Omit<Meal, 'id' | 'createdAt'> & { id?: string; createdAt?: number }) {
    const meal: Meal = { ...m, id: m.id ?? uid(), createdAt: m.createdAt ?? Date.now() };
    await db.meals.put(meal);
    return meal;
  },
  async deleteMeal(id: string) {
    const m = await db.meals.get(id);
    if (m?.photoId) await db.photos.delete(m.photoId);
    await db.meals.delete(id);
  },

  // Saved meals & recipes
  saveSaved: (s: SavedMeal) => db.savedMeals.put(s),
  deleteSaved: (id: string) => db.savedMeals.delete(id),

  // Foods
  saveFood: (f: Food) => db.foods.put(f.id.startsWith('b:') ? { ...f, edited: true } : f),
  deleteFood: (id: string) => db.foods.delete(id),
  async toggleFavorite(id: string) {
    const f = await db.foods.get(id);
    if (f) await db.foods.update(id, { favorite: !f.favorite });
  },

  // Water
  addWater: (ml: number, date = dayKey()) => db.water.add({ id: uid(), date, time: nowTime(), ml } as WaterLog),
  deleteWater: (id: string) => db.water.delete(id),

  // Body
  async saveCheckin(c: Omit<Checkin, 'id' | 'createdAt'> & { id?: string }) {
    const rec: Checkin = { ...c, id: c.id ?? uid(), createdAt: Date.now() };
    await db.checkins.put(rec);
    return rec;
  },
  async deleteCheckin(id: string) {
    const c = await db.checkins.get(id);
    if (c?.photoId) await db.photos.delete(c.photoId);
    await db.checkins.delete(id);
  },

  // Workouts
  saveWorkout: (w: Omit<Workout, 'id' | 'createdAt'> & { id?: string }) =>
    db.workouts.put({ ...w, id: w.id ?? uid(), createdAt: Date.now() }),
  deleteWorkout: (id: string) => db.workouts.delete(id),

  // Cravings
  async saveCraving(c: Craving) { await db.cravings.put(c); return c; },
  setCravingOutcome: (id: string, outcome: Craving['outcome']) => db.cravings.update(id, { outcome }),
  deleteCraving: (id: string) => db.cravings.delete(id),

  // Photos stay on the device
  async addPhoto(file: File, kind: 'meal' | 'progress', date = dayKey()) {
    const blob = await compressImage(file);
    const id = uid();
    await db.photos.add({ id, blob, kind, date });
    return id;
  },
  deletePhoto: (id: string) => db.photos.delete(id)
};
