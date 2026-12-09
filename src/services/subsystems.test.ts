import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from '@/test/helpers';
import { db } from '@/data/db';
import {
  installItem,
  replaceItem,
  listItems,
  currentItems,
  currentItemForRequirement,
  itemHistory,
  updateItem,
} from './installedItems';
import {
  createSubsystem,
  listSubsystems,
  reorderSubsystems,
  updateSubsystem,
  resolveSubsystem,
  setSubsystemInspection,
  recordInspection,
} from './subsystems';
import { upsertSchedule, getSchedule, nextDueFor } from './inspectionSchedule';

const actor = { id: 'admin1', full_name: 'מנהל' };
const SYS = 'sysX';
const UNIT = 'unitA';

async function makeSub(name: string, order?: number) {
  return createSubsystem({ system_id: SYS, unit_id: UNIT, template_id: 'tmplA', name, sort_order: order, actor });
}

describe('subsystem instances — persistent & independent', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('creates independent instances under a system/unit and orders them', async () => {
    const s1 = await makeSub('תת-מערכת 1');
    const s2 = await makeSub('תת-מערכת 2');
    const list = await listSubsystems({ systemId: SYS, unitId: UNIT });
    expect(list.map((s) => s.name)).toEqual(['תת-מערכת 1', 'תת-מערכת 2']);
    // reorder
    await reorderSubsystems([s2.id, s1.id]);
    const reordered = await listSubsystems({ systemId: SYS, unitId: UNIT });
    expect(reordered.map((s) => s.name)).toEqual(['תת-מערכת 2', 'תת-מערכת 1']);
    // disable hides from default list, kept with includeInactive
    await updateSubsystem(s1.id, { active: false }, actor);
    expect((await listSubsystems({ systemId: SYS })).length).toBe(1);
    expect((await listSubsystems({ systemId: SYS, includeInactive: true })).length).toBe(2);
  });

  it('installed items are PERSISTENT per instance and do not leak between instances', async () => {
    const s3 = await makeSub('תת-מערכת 3');
    const s4 = await makeSub('תת-מערכת 4');
    await installItem({
      subsystem_instance_id: s3.id, requirement_block_id: 'reqBatt', requirement_name: 'מצבר',
      serial_number: '45821', install_date: '2024-03-15',
      replacement_cycle: { value: 5, unit: 'years' }, actor,
    });
    await installItem({
      subsystem_instance_id: s4.id, requirement_block_id: 'reqBatt', requirement_name: 'מצבר',
      serial_number: '99999', install_date: '2022-08-20',
      replacement_cycle: { value: 5, unit: 'years' }, actor,
    });
    const i3 = await currentItemForRequirement(s3.id, 'reqBatt');
    const i4 = await currentItemForRequirement(s4.id, 'reqBatt');
    expect(i3!.serial_number).toBe('45821');
    expect(i3!.replacement_due).toBe('2029-03-15');
    expect(i4!.serial_number).toBe('99999');
    expect(i4!.replacement_due).toBe('2027-08-20'); // different data, no leak
    // entry date is auto and distinct from install date
    expect(i3!.entered_at).not.toBe(i3!.install_date);
    expect(i3!.entered_at.slice(0, 4)).toMatch(/^\d{4}$/);
  });

  it('replacing an item keeps full history (old closed, new chained)', async () => {
    const s = await makeSub('תת-מערכת 5');
    const first = await installItem({
      subsystem_instance_id: s.id, requirement_block_id: 'reqBatt', requirement_name: 'מצבר',
      serial_number: 'OLD', install_date: '2019-03-15', replacement_cycle: { value: 5, unit: 'years' }, actor,
    });
    const second = await replaceItem(first.id, {
      serial_number: 'NEW', install_date: '2024-03-15', replacement_cycle: { value: 5, unit: 'years' }, actor,
    }, 'הגיע מועד החלפה');

    const current = await currentItemForRequirement(s.id, 'reqBatt');
    expect(current!.id).toBe(second.id);
    expect(current!.serial_number).toBe('NEW');
    expect(current!.previous_item_id).toBe(first.id);
    expect(current!.replacement_due).toBe('2029-03-15');

    const old = await db.installed_items.get(first.id);
    expect(old!.status).toBe('replaced');
    expect(old!.replaced_at).toBeTruthy();
    expect(old!.replaced_reason).toBe('הגיע מועד החלפה');

    // history holds both; current list holds only the active one
    expect((await itemHistory(s.id, 'reqBatt')).length).toBe(2);
    expect((await currentItems(s.id)).length).toBe(1);
    expect((await listItems(s.id)).length).toBe(2);
  });

  it('editing an active item recomputes the due date; replaced items are immutable', async () => {
    const s = await makeSub('תת-מערכת 6');
    const it = await installItem({
      subsystem_instance_id: s.id, requirement_block_id: 'reqBatt', requirement_name: 'מצבר',
      install_date: '2024-01-01', replacement_cycle: { value: 2, unit: 'years' }, actor,
    });
    expect(it.replacement_due).toBe('2026-01-01');
    await updateItem(it.id, { replacement_cycle: { value: 3, unit: 'years' } }, actor);
    expect((await db.installed_items.get(it.id))!.replacement_due).toBe('2027-01-01');
    // replace, then editing the old (historical) row must be refused
    const n = await replaceItem(it.id, { install_date: '2025-01-01', replacement_cycle: { value: 3, unit: 'years' }, actor });
    await expect(updateItem(it.id, { serial_number: 'X' }, actor)).rejects.toThrow(/היסטורי/);
    expect(n.status).toBe('active');
  });

  it('resolved card: items valid-count + status attention when overdue', async () => {
    const s = await makeSub('תת-מערכת 7');
    await installItem({ subsystem_instance_id: s.id, requirement_block_id: 'r1', requirement_name: 'מצבר',
      install_date: '2019-01-01', replacement_cycle: { value: 5, unit: 'years' }, actor }); // overdue
    await installItem({ subsystem_instance_id: s.id, requirement_block_id: 'r2', requirement_name: 'רכיב',
      install_date: '2026-01-01', replacement_cycle: { value: 50, unit: 'years' }, actor }); // valid
    const inst = (await listSubsystems({ systemId: SYS }))!.find((x) => x.id === s.id)!;
    const resolved = await resolveSubsystem(inst);
    expect(resolved.itemsTotal).toBe(2);
    expect(resolved.itemsValidCount).toBe(1);
    expect(resolved.status).toBe('attention'); // overdue item → attention (never auto-fault)
  });
});

describe('inspection schedule', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('exact rank schedule wins over system-wide; computes next-due', async () => {
    await upsertSchedule({ system_id: SYS, rank_id: null, frequency: { value: 12, unit: 'months' }, lead_days: 30 }, actor);
    await upsertSchedule({ system_id: SYS, rank_id: 'rankB', frequency: { value: 6, unit: 'months' }, lead_days: 45 }, actor);
    const exact = await getSchedule(SYS, 'rankB');
    expect(exact!.frequency).toEqual({ value: 6, unit: 'months' });
    const fallback = await getSchedule(SYS, 'rankZ');
    expect(fallback!.frequency).toEqual({ value: 12, unit: 'months' });

    const due = await nextDueFor(SYS, 'rankB', '2026-12-10');
    expect(due.next_due).toBe('2027-06-10');
    expect(due.lead_days).toBe(45);
  });

  it('upsert replaces the existing (system, rank) row, not duplicates', async () => {
    await upsertSchedule({ system_id: SYS, rank_id: 'rankB', frequency: { value: 6, unit: 'months' } }, actor);
    await upsertSchedule({ system_id: SYS, rank_id: 'rankB', frequency: { value: 3, unit: 'months' } }, actor);
    const all = await db.inspection_schedules.where('system_id').equals(SYS).toArray();
    expect(all.length).toBe(1);
    expect(all[0].frequency).toEqual({ value: 3, unit: 'months' });
  });

  it('subsystem next-inspection cache + status', async () => {
    const s = await createSubsystem({ system_id: SYS, unit_id: UNIT, template_id: 't', name: 'ת1', actor });
    await setSubsystemInspection(s.id, { last_inspection_at: '2026-12-10', next_inspection_at: '2027-06-10' });
    const inst = await db.subsystem_instances.get(s.id);
    expect(inst!.next_inspection_at).toBe('2027-06-10');
  });

  it('recordInspection sets last + recomputes next from the effective schedule', async () => {
    await upsertSchedule({ system_id: SYS, rank_id: null, frequency: { value: 6, unit: 'months' }, lead_days: 30 }, actor);
    const s = await createSubsystem({ system_id: SYS, unit_id: UNIT, template_id: 'tmplA', name: 'ת1', actor });
    const r = await recordInspection(s.id, '2026-06-10', actor);
    expect(r.next_inspection_at).toBe('2026-12-10');
    const inst = await db.subsystem_instances.get(s.id);
    expect(inst!.last_inspection_at).toBe('2026-06-10');
    expect(inst!.next_inspection_at).toBe('2026-12-10');
  });
});
