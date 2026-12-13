import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from '@/test/helpers';
import { db } from '@/data/db';
import { FormStatus, TaskResult, type CompletedForm, type CompletedTask } from '@/types';
import {
  attentionReason,
  attentionTasks,
  createTaskFromFault,
  hasOpenTaskForFault,
  isOverdue,
  listTasks,
  nextStatuses,
  setOwner,
  setStatus,
  setTargetDate,
  taskCounts,
} from '@/services/treatmentTasks';
import { createRcaFromFault, hasRcaForFault, listRca, updateRca } from '@/services/rca';
import { getRcaRequiredSeverities, rcaRequiredFor, setRcaRequiredSeverities } from '@/services/settings';

const actor = { id: 'u1', full_name: 'ישראל ישראלי' };

const seedFault = async (opts: { taskId?: string; severity?: 'light' | 'medium' | 'severe' } = {}) => {
  const formId = 'F1';
  const form = {
    id: formId,
    device_id: 'd',
    template_id: 't',
    template_snapshot: { template_id: 't', template_name: '', description: '', tasks: [], snapshot_at: '2026-01-01' },
    system_id: 'sys',
    system_name_snapshot: 'מערכת א׳',
    unit_id: 'u',
    unit_name_snapshot: 'יחידה 1',
    rank_id: null,
    rank_name_snapshot: '',
    template_name_snapshot: 'בדיקה',
    template_version_snapshot: 1,
    name: 'בד״ח',
    number: 'N-100',
    subsystem_instance_id: 'SS1',
    performer_user_id: 'p',
    performer_name: '',
    performer2_id: null,
    performer2_name: '',
    approver_user_id: 'a',
    approver_name: '',
    date: '2026-06-01',
    status: FormStatus.APPROVED,
    created_at: '2026-06-01',
    completed_at: '2026-06-01',
    approved_at: '2026-06-01',
  } as CompletedForm;
  const taskId = opts.taskId ?? 'T1';
  const task = {
    id: taskId,
    completed_form_id: formId,
    section_key: 'SEC-A',
    part_name_snapshot: 'ברז ניקוז',
    action_snapshot: 'בדיקת אטימות',
    equipment_snapshot: '',
    image_snapshot: null,
    result: TaskResult.FAULT,
    comment: 'דליפה בברז',
    fault_image: null,
    sort_order: 0,
    fault_severity: opts.severity,
    fault_reported_by_id: 'p',
    fault_reported_by_name: 'מבצע',
    fault_reported_at: '2026-06-01T10:00:00',
  } as CompletedTask;
  await db.completed_forms.put(form);
  await db.completed_tasks.put(task);
  return { formId, taskId };
};

describe('Phase 3 — treatment task workflow (pure)', () => {
  it('nextStatuses follows the pipeline and allows reopen', () => {
    expect(nextStatuses('open')).toEqual(['in_progress']);
    expect(nextStatuses('in_progress')).toEqual(['fixed']);
    expect(nextStatuses('awaiting_verification')).toEqual(['closed', 'in_progress']);
    expect(nextStatuses('closed')).toEqual(['in_progress']);
  });

  it('isOverdue / attentionReason classify correctly', () => {
    expect(isOverdue({ status: 'open', target_date: '2026-01-01' }, '2026-06-01')).toBe(true);
    expect(isOverdue({ status: 'closed', target_date: '2026-01-01' }, '2026-06-01')).toBe(false);
    expect(attentionReason({ status: 'open', target_date: '2026-01-01', owner_id: 'x' }, '2026-06-01')).toBe('overdue');
    expect(attentionReason({ status: 'awaiting_verification', target_date: null, owner_id: 'x' }, '2026-06-01')).toBe('awaiting_verification');
    expect(attentionReason({ status: 'open', target_date: null, owner_id: null }, '2026-06-01')).toBe('unassigned');
    expect(attentionReason({ status: 'in_progress', target_date: '2027-01-01', owner_id: 'x' }, '2026-06-01')).toBeNull();
  });
});

describe('Phase 3 — treatment task creation + mutations', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('copies the full fault context from the task and its form (no re-typing)', async () => {
    const { taskId } = await seedFault({ severity: 'severe' });
    const t = await createTaskFromFault(taskId, actor);
    expect(t.part_name).toBe('ברז ניקוז');
    expect(t.description).toBe('דליפה בברז');
    expect(t.severity).toBe('severe');
    expect(t.section_key).toBe('SEC-A');
    expect(t.system_name).toBe('מערכת א׳');
    expect(t.unit_name).toBe('יחידה 1');
    expect(t.subsystem_instance_id).toBe('SS1');
    expect(t.source_form_number).toBe('N-100');
    expect(t.reported_by_name).toBe('מבצע');
    expect(t.status).toBe('open');
    expect(await hasOpenTaskForFault(taskId)).toBe(true);
  });

  it('advances status, stamps closed_at, and records owner/target', async () => {
    const { taskId } = await seedFault();
    const t = await createTaskFromFault(taskId, actor);
    await setOwner(t.id, { id: 'tech', full_name: 'טכנאי' }, actor);
    await setTargetDate(t.id, '2026-07-01', actor);
    await setStatus(t.id, 'in_progress', actor);
    await setStatus(t.id, 'fixed', actor);
    await setStatus(t.id, 'closed', actor, 'אומת ונסגר');
    const saved = (await listTasks())[0];
    expect(saved.status).toBe('closed');
    expect(saved.closed_at).toBeTruthy();
    expect(saved.owner_name).toBe('טכנאי');
    expect(saved.target_date).toBe('2026-07-01');
    // created + owner + status×3 events
    expect(saved.events.filter((e) => e.kind === 'status')).toHaveLength(3);
  });

  it('counts and attention-tasks reflect overdue/open state', async () => {
    const a = await seedFault({ taskId: 'TA' });
    const t1 = await createTaskFromFault(a.taskId, actor);
    await setTargetDate(t1.id, '2000-01-01', actor); // overdue
    await seedFault({ taskId: 'TB' });
    await createTaskFromFault('TB', actor); // open, unassigned

    const counts = await taskCounts('2026-06-01');
    expect(counts.open).toBe(2);
    expect(counts.overdue).toBe(1);
    expect(counts.attention).toBe(2);

    const attention = await attentionTasks('2026-06-01');
    expect(attention).toHaveLength(2);
    expect(attention[0].id).toBe(t1.id); // overdue first
  });
});

describe('Phase 3 — RCA', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('default required severities is disabling-only; configurable', async () => {
    expect(await getRcaRequiredSeverities()).toEqual(['severe']);
    expect(await rcaRequiredFor('severe')).toBe(true);
    expect(await rcaRequiredFor('light')).toBe(false);
    await setRcaRequiredSeverities(['medium', 'severe']);
    expect(await rcaRequiredFor('medium')).toBe(true);
  });

  it('creates an RCA case from a fault and closes it with a timestamp', async () => {
    const { taskId } = await seedFault({ severity: 'severe' });
    const rca = await createRcaFromFault(taskId, actor);
    expect(rca.part_name).toBe('ברז ניקוז');
    expect(rca.event_description).toBe('דליפה בברז');
    expect(rca.severity).toBe('severe');
    expect(rca.status).toBe('open');
    expect(await hasRcaForFault(taskId)).toBe(true);

    await updateRca(rca.id, { root_cause: 'אטם בלוי', corrective_action: 'החלפת אטם', status: 'closed' }, actor);
    const saved = (await listRca())[0];
    expect(saved.root_cause).toBe('אטם בלוי');
    expect(saved.status).toBe('closed');
    expect(saved.closed_at).toBeTruthy();
  });
});
