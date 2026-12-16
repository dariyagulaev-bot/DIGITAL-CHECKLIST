import { describe, expect, it } from 'vitest';
import { buildPushConfig, defaultPush, mealSkipKeys } from './push';
import { defaultSettings } from '../data/defaults';
import type { Profile } from '../data/types';

const profile = { mealTimes: ['08:30', '13:00', '16:30', '19:30'], mealsPerDay: 4 } as Profile;

describe('push config', () => {
  it('sends only times, with meal reminders 30 minutes after her meals', () => {
    const s = { ...defaultSettings(), push: { ...defaultPush('https://x'), enabled: true, id: 'abc' } };
    const c = buildPushConfig(s, profile, 'Asia/Jerusalem');
    expect(c.items.filter(i => i.kind === 'meal').map(i => i.time)).toEqual(['09:00', '13:30', '17:00', '20:00']);
    expect(c.items.find(i => i.key === 'meal-1')?.label).toBe('ארוחת צהריים');
    expect(c.items.some(i => i.kind === 'quote')).toBe(true);
    expect(JSON.stringify(c)).not.toMatch(/kcal|weight|protein/);
    expect(c.quiet).toEqual({ from: '22:00', to: '07:30' });
  });
  it('a logged meal cancels the closest meal reminder', () => {
    expect(mealSkipKeys(profile, '12:40')).toEqual(['meal-1']);
    expect(mealSkipKeys(profile, '08:00')).toEqual(['meal-0']);
    expect(mealSkipKeys(profile, '03:00')).toEqual([]);
  });
});
