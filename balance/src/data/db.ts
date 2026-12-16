import Dexie, { type EntityTable } from 'dexie';
import type { Checkin, Craving, Food, Meal, Photo, Profile, SavedMeal, Settings, WaterLog, Workout } from './types';

/** Everything lives in IndexedDB on the device. Nothing is sent to a server. */
export class BalanceDB extends Dexie {
  profile!: EntityTable<Profile, 'id'>;
  settings!: EntityTable<Settings, 'id'>;
  foods!: EntityTable<Food, 'id'>;
  meals!: EntityTable<Meal, 'id'>;
  savedMeals!: EntityTable<SavedMeal, 'id'>;
  water!: EntityTable<WaterLog, 'id'>;
  checkins!: EntityTable<Checkin, 'id'>;
  workouts!: EntityTable<Workout, 'id'>;
  cravings!: EntityTable<Craving, 'id'>;
  photos!: EntityTable<Photo, 'id'>;

  constructor(name = 'balance') {
    super(name);
    this.version(1).stores({
      profile: 'id',
      settings: 'id',
      foods: 'id, name, category',
      meals: 'id, date, createdAt',
      savedMeals: 'id, name',
      water: 'id, date',
      checkins: 'id, date',
      workouts: 'id, date',
      cravings: 'id, date',
      photos: 'id, kind, date'
    });
    // v2: fixed meals become templates with a type; diary entries remember their template.
    this.version(2).stores({
      meals: 'id, date, createdAt, templateId',
      savedMeals: 'id, name, kind'
    }).upgrade(tx => tx.table('savedMeals').toCollection().modify((s: SavedMeal) => { if (!s.kind) s.kind = 'lunch'; }));
  }
}

export const db = new BalanceDB();

export const TABLES = ['profile', 'settings', 'foods', 'meals', 'savedMeals', 'water', 'checkins', 'workouts', 'cravings', 'photos'] as const;
