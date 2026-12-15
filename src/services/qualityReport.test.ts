import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/data/db';
import { resetDb } from '@/test/helpers';
import { buildQualityReport, REPORT_KINDS, reportKindLabel } from './qualityReport';
import { FormStatus, TaskResult, type CompletedForm, type CompletedTask, type TreatmentTask } from '@/types';

function form(id: string, systemId: string, systemName: string, status = FormStatus.APPROVED): CompletedForm {
  return {
    id,
    status,
    system_id: systemId,
    system_name_snapshot: systemName,
    unit_name_snapshot: 'יחידה 1',
    rank_name_snapshot: 'דרג א',
    number: id.toUpperCase(),
    date: '2026-06-01',
    created_at: '2026-06-01T08:00:00.000Z',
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

  it('every report kind has a label', () => {
    for (const k of REPORT_KINDS) expect(reportKindLabel(k.kind)).toBe(k.label);
  });
});
