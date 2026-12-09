import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from '@/test/helpers';
import { createTemplate } from './templates';
import { addBlock } from './blocks';
import { createSubsystem, setSubsystemInspection } from './subsystems';
import { installItem } from './installedItems';
import { upsertSchedule } from './inspectionSchedule';
import { collectMaintenanceOverview } from './maintenanceDashboard';
import type { TrackedItemConfig } from '@/types';

const actor = { id: 'admin1', full_name: 'מנהל' };
const REF = '2026-12-09';

function trackedCfg(over: Partial<TrackedItemConfig>): TrackedItemConfig {
  return {
    name: 'פריט',
    date_fields: ['install'],
    require_serial: false,
    replacement_cycle: { value: 1, unit: 'years' },
    replacement_anchor: 'install',
    alert_lead_days: 30,
    overdue_policy: 'warn',
    ...over,
  };
}

async function subsystemTemplate(systemId: string) {
  const tpl = await createTemplate({ name: 'תחזוקת תת-מערכת', system_id: systemId, rank_id: null, kind: 'subsystem' });
  const batt = await addBlock(
    tpl.id,
    'tracked_item',
    trackedCfg({ name: 'מצבר', replacement_cycle: { value: 5, unit: 'years' }, alert_lead_days: 30, overdue_policy: 'block' })
  );
  const filter = await addBlock(
    tpl.id,
    'tracked_item',
    trackedCfg({ name: 'מסנן', replacement_cycle: { value: 1, unit: 'years' }, alert_lead_days: 90, overdue_policy: 'warn' })
  );
  return { tpl, battReq: batt.id, filterReq: filter.id };
}

describe('maintenance dashboard — proactive alerts', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('collects item alerts with per-requirement lead + block policy; ranks by severity', async () => {
    const { tpl, battReq, filterReq } = await subsystemTemplate('sysA');
    const sub = await createSubsystem({ system_id: 'sysA', unit_id: null, template_id: tpl.id, name: 'תת-מערכת 1', actor });

    // Battery: due 2024-01-01 → OVERDUE (policy block)
    await installItem({
      subsystem_instance_id: sub.id, requirement_block_id: battReq, requirement_name: 'מצבר',
      install_date: '2019-01-01', replacement_cycle: { value: 5, unit: 'years' }, replacement_anchor: 'install', actor,
    });
    // Filter: due 2027-02-08 (~61 days out) → APPROACHING only because lead=90
    await installItem({
      subsystem_instance_id: sub.id, requirement_block_id: filterReq, requirement_name: 'מסנן',
      install_date: '2026-02-08', replacement_cycle: { value: 1, unit: 'years' }, replacement_anchor: 'install', actor,
    });

    const ov = await collectMaintenanceOverview({ systemId: 'sysA', ref: REF });

    expect(ov.counts.items_overdue).toBe(1);
    expect(ov.counts.items_blocking).toBe(1); // battery overdue + policy=block
    expect(ov.counts.items_due_soon).toBe(1); // filter approaching
    expect(ov.counts.subsystems_attention).toBe(1);

    const items = ov.alerts.filter((a) => a.kind === 'item');
    expect(items.length).toBe(2);
    // overdue ranks before approaching
    expect(items[0].severity).toBe('overdue');
    expect(items[0].kind === 'item' && items[0].requirement_name).toBe('מצבר');
    expect(items[1].severity).toBe('approaching');
    expect(items[1].kind === 'item' && items[1].requirement_name).toBe('מסנן');
  });

  it('per-requirement lead is honored (same date, different window)', async () => {
    // A filter due in ~61 days is VALID at the default 30-day lead, but
    // APPROACHING at this requirement's 90-day lead.
    const { tpl, filterReq } = await subsystemTemplate('sysLead');
    const sub = await createSubsystem({ system_id: 'sysLead', unit_id: null, template_id: tpl.id, name: 'ת1', actor });
    await installItem({
      subsystem_instance_id: sub.id, requirement_block_id: filterReq, requirement_name: 'מסנן',
      install_date: '2026-02-08', replacement_cycle: { value: 1, unit: 'years' }, replacement_anchor: 'install', actor,
    });
    const ov = await collectMaintenanceOverview({ systemId: 'sysLead', ref: REF });
    const filterAlert = ov.alerts.find((a) => a.kind === 'item');
    expect(filterAlert?.severity).toBe('approaching'); // honored 90-day lead
  });

  it('a valid item produces no alert', async () => {
    const { tpl, battReq } = await subsystemTemplate('sysOk');
    const sub = await createSubsystem({ system_id: 'sysOk', unit_id: null, template_id: tpl.id, name: 'ת1', actor });
    await installItem({
      subsystem_instance_id: sub.id, requirement_block_id: battReq, requirement_name: 'מצבר',
      install_date: '2026-01-01', replacement_cycle: { value: 50, unit: 'years' }, replacement_anchor: 'install', actor,
    });
    const ov = await collectMaintenanceOverview({ systemId: 'sysOk', ref: REF });
    expect(ov.alerts.length).toBe(0);
    expect(ov.counts.subsystems_attention).toBe(0);
  });

  it('inspection cadence alert from last-inspection + schedule', async () => {
    const { tpl } = await subsystemTemplate('sysInsp');
    const sub = await createSubsystem({ system_id: 'sysInsp', unit_id: null, template_id: tpl.id, name: 'ת1', actor });
    // 12-month cadence; last inspected 2025-01-01 → next due 2026-01-01 → overdue at REF
    await upsertSchedule({ system_id: 'sysInsp', rank_id: null, frequency: { value: 12, unit: 'months' }, lead_days: 30 }, actor);
    await setSubsystemInspection(sub.id, { last_inspection_at: '2025-01-01' });

    const ov = await collectMaintenanceOverview({ systemId: 'sysInsp', ref: REF });
    const insp = ov.alerts.find((a) => a.kind === 'inspection');
    expect(insp).toBeTruthy();
    expect(insp?.severity).toBe('overdue');
    expect(insp?.kind === 'inspection' && insp.next_due).toBe('2026-01-01');
    expect(ov.counts.inspections_overdue).toBe(1);
  });

  it('cached next_inspection_at overrides the computed one', async () => {
    const { tpl } = await subsystemTemplate('sysCache');
    const sub = await createSubsystem({ system_id: 'sysCache', unit_id: null, template_id: tpl.id, name: 'ת1', actor });
    await upsertSchedule({ system_id: 'sysCache', rank_id: null, frequency: { value: 12, unit: 'months' }, lead_days: 30 }, actor);
    await setSubsystemInspection(sub.id, { last_inspection_at: '2025-01-01', next_inspection_at: '2099-01-01' });
    const ov = await collectMaintenanceOverview({ systemId: 'sysCache', ref: REF });
    expect(ov.alerts.find((a) => a.kind === 'inspection')).toBeUndefined(); // far future → no alert
  });

  it('system filter scopes the overview', async () => {
    const a = await subsystemTemplate('sysF1');
    const b = await subsystemTemplate('sysF2');
    const subA = await createSubsystem({ system_id: 'sysF1', unit_id: null, template_id: a.tpl.id, name: 'A', actor });
    const subB = await createSubsystem({ system_id: 'sysF2', unit_id: null, template_id: b.tpl.id, name: 'B', actor });
    await installItem({ subsystem_instance_id: subA.id, requirement_block_id: a.battReq, requirement_name: 'מצבר',
      install_date: '2019-01-01', replacement_cycle: { value: 5, unit: 'years' }, actor });
    await installItem({ subsystem_instance_id: subB.id, requirement_block_id: b.battReq, requirement_name: 'מצבר',
      install_date: '2019-01-01', replacement_cycle: { value: 5, unit: 'years' }, actor });

    const onlyF1 = await collectMaintenanceOverview({ systemId: 'sysF1', ref: REF });
    expect(onlyF1.counts.subsystems_total).toBe(1);
    expect(onlyF1.alerts.every((al) => al.subsystem.system_id === 'sysF1')).toBe(true);

    const all = await collectMaintenanceOverview({ ref: REF });
    expect(all.counts.subsystems_total).toBe(2);
    expect(all.counts.items_overdue).toBe(2);
  });
});
