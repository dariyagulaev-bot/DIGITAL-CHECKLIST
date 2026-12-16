import type { Settings } from './types';

export function defaultSettings(): Settings {
  return {
    id: 'app',
    theme: 'auto',
    motivation: true,
    notifications: false,
    quiet: true,
    quietFrom: '22:00',
    quietTo: '07:30',
    reminders: {
      morningWater: { on: true, time: '08:30' },
      waterGap: { on: true, time: '10:00' },
      lunchLog: { on: true, time: '15:00' },
      goal: { on: false, time: '12:00' },
      workout: { on: false, time: '19:30' },
      protein: { on: true, time: '18:00' },
      daySummary: { on: true, time: '21:00' }
    },
    lastFired: {},
    missions: {},
    onboarded: false
  };
}
