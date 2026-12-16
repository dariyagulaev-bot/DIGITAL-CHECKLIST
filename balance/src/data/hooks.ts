import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { db } from './db';
import { defaultSettings } from './defaults';
import type { DayKey } from './types';
import { effectiveTargets } from '../domain/targets';

export const useProfile = () => useLiveQuery(() => db.profile.get('me'), [], null);
export const useSettings = () => useLiveQuery(() => db.settings.get('app'), []) ?? defaultSettings();

export function useTargets() {
  const p = useProfile();
  return p ? effectiveTargets(p) : undefined;
}

export const useMealsOn = (d: DayKey) => useLiveQuery(() => db.meals.where('date').equals(d).sortBy('time'), [d]) ?? [];
export const useMealsRange = (from: DayKey, to: DayKey) =>
  useLiveQuery(() => db.meals.where('date').between(from, to, true, true).toArray(), [from, to]) ?? [];
export const useWaterOn = (d: DayKey) => useLiveQuery(() => db.water.where('date').equals(d).sortBy('time'), [d]) ?? [];
export const useWaterRange = (from: DayKey, to: DayKey) =>
  useLiveQuery(() => db.water.where('date').between(from, to, true, true).toArray(), [from, to]) ?? [];
export const useCheckins = () => useLiveQuery(() => db.checkins.orderBy('date').toArray(), []) ?? [];
export const useWorkouts = () => useLiveQuery(() => db.workouts.orderBy('date').reverse().toArray(), []) ?? [];
export const useCravings = () => useLiveQuery(() => db.cravings.orderBy('date').reverse().toArray(), []) ?? [];
export const useFoods = () => useLiveQuery(() => db.foods.orderBy('name').toArray(), []) ?? [];
export const useSaved = () => useLiveQuery(() => db.savedMeals.orderBy('name').toArray(), []) ?? [];
export const useAllMeals = () => useLiveQuery(() => db.meals.toArray(), []) ?? [];
export const useAllWater = () => useLiveQuery(() => db.water.toArray(), []) ?? [];

export function usePhotoUrl(id?: string) {
  const photo = useLiveQuery(() => (id ? db.photos.get(id) : undefined), [id]);
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!photo) { setUrl(undefined); return; }
    const u = URL.createObjectURL(photo.blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [photo]);
  return url;
}

/** Re-render every minute (greetings, reminders, "today" rollover). */
export function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const i = setInterval(() => setNow(new Date()), 60_000);
    const v = () => document.visibilityState === 'visible' && setNow(new Date());
    document.addEventListener('visibilitychange', v);
    return () => { clearInterval(i); document.removeEventListener('visibilitychange', v); };
  }, []);
  return now;
}
