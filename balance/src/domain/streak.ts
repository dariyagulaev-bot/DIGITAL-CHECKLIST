import type { DayKey } from '../data/types';
import { addDays } from '../lib/dates';

/** Consecutive days with any tracking (meal, water, weight or workout), ending today or yesterday. */
export function streak(trackedDays: Set<DayKey>, today: DayKey): number {
  let d = trackedDays.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (trackedDays.has(d)) { n++; d = addDays(d, -1); }
  return n;
}
