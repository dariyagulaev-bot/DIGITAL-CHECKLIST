import { describe, expect, it } from 'vitest';
import {
  computeReplacementDue,
  validityFromDue,
  itemValidity,
  computeNextInspection,
  scheduleStatus,
  itemBlocksClose,
  isItemOverdue,
  spanLabel,
} from './maintenance';
import type { TimeSpan } from '@/types';

describe('maintenance — replacement due', () => {
  it('cycle in years from install date (calendar months)', () => {
    expect(
      computeReplacementDue({ install_date: '2023-03-15', replacement_cycle: { value: 5, unit: 'years' } })
    ).toBe('2028-03-15');
  });
  it('cycle in months from install date', () => {
    expect(
      computeReplacementDue({ install_date: '2026-12-10', replacement_cycle: { value: 6, unit: 'months' } })
    ).toBe('2027-06-10');
  });
  it('anchor = manufacture date when configured', () => {
    expect(
      computeReplacementDue({
        install_date: '2025-01-01',
        manufacture_date: '2024-01-01',
        replacement_cycle: { value: 2, unit: 'years' },
        replacement_anchor: 'manufacture',
      })
    ).toBe('2026-01-01');
  });
  it('falls back to explicit expiry when no cycle', () => {
    expect(computeReplacementDue({ expiry_date: '2027-05-01', replacement_cycle: null })).toBe('2027-05-01');
  });
  it('null when neither cycle nor expiry', () => {
    expect(computeReplacementDue({})).toBeNull();
  });
});

describe('maintenance — validity (distinct from pass/fail)', () => {
  const ref = '2026-12-09';
  it('valid when far ahead', () => {
    expect(validityFromDue('2028-01-01', 30, ref)).toBe('valid');
  });
  it('approaching inside the lead window', () => {
    expect(validityFromDue('2026-12-30', 30, ref)).toBe('approaching'); // 21 days
  });
  it('due today', () => {
    expect(validityFromDue('2026-12-09', 30, ref)).toBe('due_today');
  });
  it('overdue when past', () => {
    expect(validityFromDue('2026-12-05', 30, ref)).toBe('overdue'); // 4 days late
  });
  it('unknown when no date', () => {
    expect(validityFromDue(null, 30, ref)).toBe('unknown');
  });
  it('itemValidity uses the computed due date', () => {
    expect(
      itemValidity({ install_date: '2019-03-15', replacement_cycle: { value: 5, unit: 'years' } }, 30, ref)
    ).toBe('overdue'); // due 2024-03-15, long past
  });
});

describe('maintenance — warn/block policy', () => {
  it('block policy blocks only when strictly overdue', () => {
    expect(itemBlocksClose('overdue', 'block')).toBe(true);
    expect(itemBlocksClose('due_today', 'block')).toBe(false);
    expect(itemBlocksClose('approaching', 'block')).toBe(false);
  });
  it('warn policy never blocks', () => {
    expect(itemBlocksClose('overdue', 'warn')).toBe(false);
    expect(isItemOverdue('overdue')).toBe(true);
    expect(isItemOverdue('approaching')).toBe(false);
  });
});

describe('maintenance — inspection schedule', () => {
  it('next inspection = last approved + frequency', () => {
    expect(
      computeNextInspection('2026-12-10', { frequency: { value: 6, unit: 'months' } })
    ).toBe('2027-06-10');
  });
  it('null when no cadence or no prior inspection', () => {
    expect(computeNextInspection('2026-12-10', { frequency: null })).toBeNull();
    expect(computeNextInspection(null, { frequency: { value: 6, unit: 'months' } })).toBeNull();
  });
  it('schedule status maps from next-due', () => {
    const ref = '2026-12-09';
    expect(scheduleStatus('2027-06-10', 30, ref)).toBe('valid');
    expect(scheduleStatus('2026-12-21', 30, ref)).toBe('approaching');
    expect(scheduleStatus('2026-12-05', 30, ref)).toBe('overdue');
    expect(scheduleStatus(null, 30, ref)).toBe('none');
  });
});

describe('maintenance — labels', () => {
  it('spanLabel is human + flexible', () => {
    expect(spanLabel({ value: 6, unit: 'months' } as TimeSpan)).toBe('6 חודשים');
    expect(spanLabel({ value: 5, unit: 'years' } as TimeSpan)).toBe('5 שנים');
    expect(spanLabel({ value: 1, unit: 'years' } as TimeSpan)).toBe('1 שנה');
    expect(spanLabel(null)).toBe('ללא');
  });
});
