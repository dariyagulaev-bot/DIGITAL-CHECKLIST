import { describe, expect, it } from 'vitest';
import { itemLifeStatus, normalizeLifeConditions } from '@/services/maintenance';
import type { InstalledItem, LifeCondition } from '@/types';

const base = (over: Partial<InstalledItem>): InstalledItem =>
  ({
    id: 'i',
    device_id: 'd',
    subsystem_instance_id: 'ss',
    requirement_block_id: 'r',
    requirement_name_snapshot: 'מצבר',
    entered_at: '2026-01-01',
    status: 'active',
    created_at: '2026-01-01',
    updated_at: '2026-01-01',
    ...over,
  }) as InstalledItem;

describe('Phase 2 — normalizeLifeConditions', () => {
  it('derives an implicit time condition from the legacy replacement cycle', () => {
    const conds = normalizeLifeConditions({
      install_date: '2024-01-01',
      replacement_cycle: { value: 5, unit: 'years' },
      replacement_anchor: 'install',
      alert_lead_days: 30,
    });
    expect(conds).toHaveLength(1);
    expect(conds[0]).toMatchObject({ id: 'time', kind: 'time', lead: 30 });
  });

  it('combines the date cycle with explicit counter conditions, dropping empty ones', () => {
    const life: LifeCondition[] = [
      { id: 'c1', kind: 'cycles', limit: 1000 },
      { id: 'c0', kind: 'hours', limit: 0 }, // invalid → dropped
    ];
    const conds = normalizeLifeConditions({
      replacement_cycle: { value: 5, unit: 'years' },
      life_conditions: life,
    });
    expect(conds.map((c) => c.id)).toEqual(['time', 'c1']);
  });
});

describe('Phase 2 — itemLifeStatus', () => {
  it('time condition: used/remaining/percent and approaching near the due date', () => {
    const item = base({
      install_date: '2024-01-01',
      replacement_cycle: { value: 5, unit: 'years' }, // due 2029-01-01
      replacement_anchor: 'install',
    });
    const s = itemLifeStatus(item, '2028-12-20'); // ~12 days before due, lead 30 → approaching
    expect(s.statuses).toHaveLength(1);
    expect(s.overall).toBe('approaching');
    expect(s.limiting?.due_date).toBe('2029-01-01');
    expect(s.limiting?.percent).toBeGreaterThan(0.9);
  });

  it('counter condition: usage = current − baseline, overdue when at/over the limit', () => {
    const item = base({
      install_date: '2026-01-01',
      life_conditions: [{ id: 'cyc', kind: 'cycles', limit: 1000, lead: 100 }],
      counter_baseline: { cyc: 200 },
      counter_current: { cyc: 1250 }, // used 1050 ≥ 1000
    });
    const s = itemLifeStatus(item, '2026-06-01');
    expect(s.overall).toBe('overdue');
    expect(s.limiting?.used).toBe(1050);
    expect(s.limiting?.remaining).toBe(-50);
  });

  it('counter condition is unknown until a reading exists', () => {
    const item = base({
      install_date: '2026-01-01',
      life_conditions: [{ id: 'h', kind: 'hours', limit: 500 }],
    });
    const s = itemLifeStatus(item, '2026-06-01');
    expect(s.overall).toBe('unknown');
    expect(s.limiting?.used).toBeNull();
  });

  it('earliest wins: the most-severe / most-used condition is the limiting one', () => {
    const item = base({
      install_date: '2025-01-01',
      replacement_cycle: { value: 10, unit: 'years' }, // time far away → valid
      replacement_anchor: 'install',
      life_conditions: [{ id: 'cyc', kind: 'cycles', limit: 1000, lead: 100 }],
      counter_baseline: { cyc: 0 },
      counter_current: { cyc: 1000 }, // cycles exhausted → overdue
    });
    const s = itemLifeStatus(item, '2026-01-01');
    expect(s.statuses).toHaveLength(2);
    expect(s.overall).toBe('overdue');
    expect(s.limiting?.condition.id).toBe('cyc'); // the cycles limit governs
  });
});
