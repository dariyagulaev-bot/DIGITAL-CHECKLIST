import { describe, expect, it } from 'vitest';
import { collectFormColumns } from './excel';
import type { CompletedBlock, InstalledItem, TrackedItemConfig } from '@/types';

const REF = '2026-12-09';

function trackedBlock(templateBlockId: string, cfg: Partial<TrackedItemConfig>): CompletedBlock {
  return {
    id: 'cb-' + templateBlockId,
    completed_form_id: 'f1',
    template_block_id: templateBlockId,
    type: 'tracked_item',
    sort_order: 1,
    config_snapshot: {
      req_id: templateBlockId, // requirement key = template block id here
      name: 'מצבר',
      date_fields: ['install'],
      overdue_policy: 'warn',
      alert_lead_days: 30,
      ...cfg,
    } as TrackedItemConfig,
  };
}

function item(reqKey: string, over: Partial<InstalledItem>): InstalledItem {
  return {
    id: 'it-' + reqKey,
    device_id: 'd',
    subsystem_instance_id: 's1',
    requirement_block_id: reqKey,
    requirement_name_snapshot: 'מצבר',
    entered_at: '2024-01-01T00:00:00.000Z',
    status: 'active',
    previous_item_id: null,
    created_at: '2024-01-01T00:00:00.000Z',
    updated_at: '2024-01-01T00:00:00.000Z',
    ...over,
  };
}

describe('consolidated Excel — maintenance (tracked_item) columns', () => {
  it('adds serial + replacement-due(+validity) columns per installed item', () => {
    const block = trackedBlock('battReq', { name: 'מצבר ראשי', replacement_cycle: { value: 5, unit: 'years' } });
    const installed = new Map<string, InstalledItem>([
      ['battReq', item('battReq', { serial_number: 'BAT-77', install_date: '2019-01-01', replacement_due: '2024-01-01' })],
    ]);
    const registry = new Map();
    const { values } = collectFormColumns([], [block], registry, installed, REF);

    const serialKey = 'mnt|מצבר ראשי · מספר סידורי';
    const dueKey = 'mnt|מצבר ראשי · מועד החלפה (תוקף)';
    expect(registry.has(serialKey)).toBe(true);
    expect(registry.has(dueKey)).toBe(true);
    expect(values.get(serialKey)).toBe('BAT-77');
    // overdue (due 2024-01-01, ref 2026) → validity label present
    expect(values.get(dueKey)).toContain('עבר מועד החלפה');
  });

  it('marks a requirement with no installed item as "לא מותקן"', () => {
    const block = trackedBlock('filtReq', { name: 'מסנן' });
    const registry = new Map();
    const { values } = collectFormColumns([], [block], registry, new Map(), REF);
    expect(values.get('mnt|מסנן · מספר סידורי')).toBe('לא מותקן');
    expect(values.get('mnt|מסנן · מועד החלפה (תוקף)')).toBe('לא מותקן');
  });
});
