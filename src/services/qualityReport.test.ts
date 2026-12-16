import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/data/db';
import { resetDb } from '@/test/helpers';
import { buildQualityReport, REPORT_KINDS, reportKindLabel } from './qualityReport';
import { FormStatus, TaskResult, type CompletedForm, type CompletedTask, type TreatmentTask } from '@/types';

function form(
  id: string,
  systemId: string,
  systemName: string,
  status = FormStatus.APPROVED,
  rankId = 'r1',
  date = '2026-06-01',
): CompletedForm {
  return {
    id,
    status,
    system_id: systemId,
    system_name_snapshot: systemName,
    unit_name_snapshot: 'יחידה 1',
    rank_id: rankId,
    rank_name_snapshot: rankId === 'r1' ? 'דרג א' : 'דרג ב',
    number: id.toUpperCase(),
    date,
    created_at: `${date}T08:00:00.000Z`,
  } as unknown as CompletedForm;
}

function fault(
  id: string,
  formId: string,
  part: string,
  severity: 'light' | 'medium' | 'severe',
  resolved = false,
): CompletedTask {
  return {
    id,
    completed_form_id: formId,
    result: TaskResult.FAULT,
    no_result: false,
    part_name_snapshot: part,
    comment: 'תיאור',
    fault_severity: severity,
    sort_order: 0,
    returned_for_fix: resolved,
    repair_done: resolved,
    verified: resolved,
  } as unknown as CompletedTask;
}

describe('buildQualityReport (DB-driven)', () => {
  beforeEach(async () => {
    await resetDb();
    await db.completed_forms.bulkAdd([
      form('f1', 'sysA', 'מערכת A'),
      form('f2', 'sysB', 'מערכת B'),
      form('f3', 'sysA', 'מערכת A', FormStatus.PENDING_APPROVAL), // excluded (not approved)
    ]);
    await db.completed_tasks.bulkAdd([
      fault('t1', 'f1', 'רכיב 1', 'severe'), // open severe
      fault('t2', 'f1', 'רכיב 2', 'light', true), // resolved light
      fault('t3', 'f2', 'רכיב 3', 'severe'), // open severe
      { id: 't4', completed_form_id: 'f2', result: TaskResult.OK, no_result: false, sort_order: 1 } as unknown as CompletedTask,
      fault('t5', 'f3', 'רכיב 4', 'severe'), // on a pending form — excluded
    ]);
    await db.treatment_tasks.bulkAdd([
      { id: 'tt1', status: 'open', target_date: '2020-01-01', system_id: 'sysA', system_name: 'מערכת A', part_name: 'רכיב 1', created_at: '2026-06-02T00:00:00Z' } as unknown as TreatmentTask,
      { id: 'tt2', status: 'open', target_date: '2999-01-01', system_id: 'sysB', system_name: 'מערכת B', part_name: 'רכיב 3', created_at: '2026-06-02T00:00:00Z' } as unknown as TreatmentTask,
      { id: 'tt3', status: 'closed', target_date: '2020-01-01', system_id: 'sysA', system_name: 'מערכת A', part_name: 'רכיב x', created_at: '2026-06-02T00:00:00Z' } as unknown as TreatmentTask,
    ]);
  });

  it('systems_with_faults counts every approved fault and groups by system', async () => {
    const r = await buildQualityReport('systems_with_faults');
    expect(r.total_rows).toBe(3); // t1, t2, t3 (t5 pending excluded, t4 is OK)
    expect(r.groups).toHaveLength(2); // sysA + sysB
    const sysA = r.groups.find((g) => g.heading === 'מערכת A');
    expect(sysA?.rows).toHaveLength(2);
  });

  it('severe_open keeps only unresolved disabling faults', async () => {
    const r = await buildQualityReport('severe_open');
    expect(r.total_rows).toBe(2); // t1 + t3 (t2 light/resolved excluded)
  });

  it('respects a system filter', async () => {
    const r = await buildQualityReport('systems_with_faults', { systemId: 'sysB' });
    expect(r.total_rows).toBe(1);
    expect(r.groups).toHaveLength(1);
  });

  it('overdue_tasks returns only past-due, non-closed tasks', async () => {
    const r = await buildQualityReport('overdue_tasks', {}, '2026-06-15');
    expect(r.total_rows).toBe(1); // tt1 only (tt2 future, tt3 closed)
  });

  it('respects a severity filter', async () => {
    const severe = await buildQualityReport('systems_with_faults', { severity: 'severe' });
    expect(severe.total_rows).toBe(2); // t1 + t3
    const light = await buildQualityReport('systems_with_faults', { severity: 'light' });
    expect(light.total_rows).toBe(1); // t2
  });

  it('respects a status filter', async () => {
    const open = await buildQualityReport('systems_with_faults', { status: 'open' });
    expect(open.total_rows).toBe(2); // t1 + t3
    const resolved = await buildQualityReport('systems_with_faults', { status: 'resolved' });
    expect(resolved.total_rows).toBe(1); // t2
  });

  it('respects a rank filter', async () => {
    await db.completed_forms.add(form('f9', 'sysA', 'מערכת A', FormStatus.APPROVED, 'r2'));
    await db.completed_tasks.add(fault('t9', 'f9', 'רכיב דרג ב', 'severe'));
    const r = await buildQualityReport('systems_with_faults', { rankId: 'r2' });
    expect(r.total_rows).toBe(1); // only the r2 fault
    expect(r.filters_label).toContain('דרג');
  });

  it('respects a specific date (from = to) and surfaces it as the range', async () => {
    const hit = await buildQualityReport('systems_with_faults', { from: '2026-06-01', to: '2026-06-01' });
    expect(hit.total_rows).toBe(3);
    expect(hit.range_label).toBe('01.06.2026'); // single day, not a range
    const miss = await buildQualityReport('systems_with_faults', { from: '2026-07-01', to: '2026-07-31' });
    expect(miss.total_rows).toBe(0);
  });

  it('drops filters that do not apply to the category (repeat_faults ignores severity)', async () => {
    const r = await buildQualityReport('repeat_faults', { severity: 'severe', from: '2026-06-01' });
    expect(r.filters_label).toBeUndefined(); // severity/date not meaningful here
  });

  it('inspections_done lists approved forms grouped by system', async () => {
    const r = await buildQualityReport('inspections_done');
    expect(r.total_rows).toBe(2); // f1 + f2 (f3 is pending, excluded)
    expect(r.groups).toHaveLength(2);
  });

  it('inspections_done respects a rank filter', async () => {
    await db.completed_forms.add(form('f7', 'sysA', 'מערכת A', FormStatus.APPROVED, 'r2'));
    await db.completed_tasks.add({ id: 't8', completed_form_id: 'f7', result: TaskResult.OK, no_result: false, sort_order: 0 } as unknown as CompletedTask);
    const r = await buildQualityReport('inspections_done', { rankId: 'r2' });
    expect(r.total_rows).toBe(1);
  });

  it('clean_systems lists only fault-free inspections', async () => {
    await db.completed_forms.add(form('f5', 'sysC', 'מערכת C'));
    await db.completed_tasks.add({ id: 't6', completed_form_id: 'f5', result: TaskResult.OK, no_result: false, sort_order: 0 } as unknown as CompletedTask);
    const r = await buildQualityReport('clean_systems');
    expect(r.total_rows).toBe(1); // only f5 (f1 + f2 have faults)
    expect(r.groups[0].heading).toBe('מערכת C');
  });

  it('resolved_faults keeps only resolved faults', async () => {
    const r = await buildQualityReport('resolved_faults');
    expect(r.total_rows).toBe(1); // t2 (light, resolved)
  });

  it('every report kind has a label', () => {
    for (const k of REPORT_KINDS) expect(reportKindLabel(k.kind)).toBe(k.label);
  });
});
