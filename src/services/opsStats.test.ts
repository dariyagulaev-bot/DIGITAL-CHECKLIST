import { describe, it, expect } from 'vitest';
import {
  hoursBetween,
  median,
  percentile,
  durationStat,
  humanizeHours,
} from './opsStats';

describe('hoursBetween (pure)', () => {
  it('computes a positive span in hours', () => {
    expect(hoursBetween('2025-01-01T00:00:00Z', '2025-01-01T06:00:00Z')).toBeCloseTo(6);
  });
  it('returns null for missing or unparsable stamps', () => {
    expect(hoursBetween(null, '2025-01-01T06:00:00Z')).toBeNull();
    expect(hoursBetween('2025-01-01T00:00:00Z', undefined)).toBeNull();
    expect(hoursBetween('not-a-date', '2025-01-01T06:00:00Z')).toBeNull();
  });
  it('ignores negative (out-of-order) spans', () => {
    expect(hoursBetween('2025-01-02T00:00:00Z', '2025-01-01T00:00:00Z')).toBeNull();
  });
});

describe('median + percentile (pure)', () => {
  it('median of odd and even counts', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([])).toBe(0);
  });
  it('p90 interpolates', () => {
    expect(percentile([10, 20, 30, 40, 50], 90)).toBeCloseTo(46);
    expect(percentile([5], 90)).toBe(5);
    expect(percentile([], 90)).toBe(0);
  });
});

describe('durationStat (pure)', () => {
  it('summarizes a set of hours', () => {
    const s = durationStat([2, 4, 6, 8]);
    expect(s.count).toBe(4);
    expect(s.median_h).toBe(5);
    expect(s.avg_h).toBe(5);
    expect(s.p90_h).toBeCloseTo(7.4);
  });
  it('is zeroed for an empty set', () => {
    expect(durationStat([])).toEqual({ count: 0, median_h: 0, avg_h: 0, p90_h: 0 });
  });
});

describe('humanizeHours (pure)', () => {
  it('formats minutes, hours and days', () => {
    expect(humanizeHours(0)).toBe('—');
    expect(humanizeHours(0.5)).toBe('30 ד׳');
    expect(humanizeHours(2)).toBe('2 ש׳');
    expect(humanizeHours(2.5)).toBe('2 ש׳ 30 ד׳');
    expect(humanizeHours(72)).toBe('3.0 ימים');
  });
});
