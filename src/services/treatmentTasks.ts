import { db } from '@/data/db';
import { newId, nowIso, getDeviceId } from './ids';
import { logAudit } from './audit';
import { todayStr } from './dates';
import type { CompletedForm, CompletedTask, TreatmentTask, TreatmentTaskStatus } from '@/types';

/**
 * ============================================================================
 * TREATMENT TASKS (משימות טיפול) — Phase 3.
 * ============================================================================
 * A managed work-order created FROM a fault. It copies the fault context once
 * (no re-typing) and tracks owner / target date / workflow across בд״חים. It is
 * ADDITIVE and sits on TOP of the existing in-בד״ח return/transfer+repair+verify
 * pipeline (treatment.ts) — never replacing it. Verification still happens
 * through that flow; this layer is for cross-form tracking and the attention
 * center. All mutations are audited.
 */

type Actor = { id: string; full_name: string };

// ---- pure workflow helpers -------------------------------------------------

/** Natural forward (and reopen) transitions for the UI. */
export function nextStatuses(s: TreatmentTaskStatus): TreatmentTaskStatus[] {
  switch (s) {
    case 'open':
      return ['in_progress'];
    case 'in_progress':
      return ['fixed'];
    case 'fixed':
      return ['awaiting_verification', 'in_progress'];
    case 'awaiting_verification':
      return ['closed', 'in_progress'];
    case 'closed':
      return ['in_progress'];
  }
}

/** Overdue = still open past its target date. */
export function isOverdue(task: Pick<TreatmentTask, 'status' | 'target_date'>, ref: string = todayStr()): boolean {
  return task.status !== 'closed' && !!task.target_date && task.target_date < ref;
}

export type AttentionReason = 'overdue' | 'unassigned' | 'awaiting_verification' | null;

/** Why a task needs attention (null = none). Overdue is the strongest signal. */
export function attentionReason(
  task: Pick<TreatmentTask, 'status' | 'target_date' | 'owner_id'>,
  ref: string = todayStr()
): AttentionReason {
  if (task.status === 'closed') return null;
  if (isOverdue(task, ref)) return 'overdue';
  if (task.status === 'awaiting_verification') return 'awaiting_verification';
  if (!task.owner_id) return 'unassigned';
  return null;
}

// ---- creation from a fault (no re-typing) ----------------------------------

/** True when an OPEN (non-closed) treatment task already exists for this fault. */
export async function hasOpenTaskForFault(sourceTaskId: string): Promise<boolean> {
  const rows = await db.treatment_tasks.where('source_task_id').equals(sourceTaskId).toArray();
  return rows.some((t) => t.status !== 'closed');
}

/**
 * Create a treatment task from a completed_task fault, copying its full context
 * from the task and its form. Throws if the task is not a recorded fault.
 */
export async function createTaskFromFault(completedTaskId: string, actor: Actor): Promise<TreatmentTask> {
  const task: CompletedTask | undefined = await db.completed_tasks.get(completedTaskId);
  if (!task) throw new Error('הסעיף לא נמצא');
  const form: CompletedForm | undefined = await db.completed_forms.get(task.completed_form_id);
  if (!form) throw new Error('הבד״ח לא נמצא');
  const now = nowIso();
  const t: TreatmentTask = {
    id: newId(),
    device_id: getDeviceId(),
    source_form_id: form.id,
    source_form_number: form.number,
    source_task_id: task.id,
    section_key: task.section_key,
    system_id: form.system_id,
    system_name: form.system_name_snapshot,
    unit_id: form.unit_id,
    unit_name: form.unit_name_snapshot,
    subsystem_instance_id: form.subsystem_instance_id ?? null,
    part_name: task.part_name_snapshot,
    description: task.comment || '',
    severity: task.fault_severity,
    fault_image: task.fault_image ?? null,
    reported_by_id: task.fault_reported_by_id,
    reported_by_name: task.fault_reported_by_name,
    reported_at: task.fault_reported_at,
    status: 'open',
    owner_id: null,
    owner_name: null,
    target_date: null,
    events: [{ kind: 'created', at: now, by_id: actor.id, by_name: actor.full_name }],
    created_at: now,
    updated_at: now,
  };
  await db.treatment_tasks.add(t);
  await logAudit({
    user_id: actor.id,
    user_name: actor.full_name,
    action: 'TREATMENT_TASK_CREATE',
    entity_type: 'treatment_task',
    entity_id: t.id,
    field: form.id,
    new_value: `part=${t.part_name};severity=${t.severity ?? ''};from_task=${task.id}`,
  });
  return t;
}

// ---- mutations -------------------------------------------------------------

async function patch(id: string, p: Partial<TreatmentTask>): Promise<void> {
  await db.treatment_tasks.update(id, { ...p, updated_at: nowIso() });
}

export async function setStatus(id: string, status: TreatmentTaskStatus, actor: Actor, note?: string): Promise<void> {
  const t = await db.treatment_tasks.get(id);
  if (!t) throw new Error('המשימה לא נמצאה');
  const now = nowIso();
  const event = { kind: 'status' as const, at: now, by_id: actor.id, by_name: actor.full_name, status, note };
  await patch(id, {
    status,
    closed_at: status === 'closed' ? now : t.closed_at ?? null,
    events: [...t.events, event],
  });
  await logAudit({
    user_id: actor.id,
    user_name: actor.full_name,
    action: 'TREATMENT_TASK_STATUS',
    entity_type: 'treatment_task',
    entity_id: id,
    old_value: t.status,
    new_value: status + (note ? `;note=${note}` : ''),
  });
}

export async function setOwner(id: string, owner: Actor | null, actor: Actor): Promise<void> {
  const t = await db.treatment_tasks.get(id);
  if (!t) throw new Error('המשימה לא נמצאה');
  await patch(id, {
    owner_id: owner?.id ?? null,
    owner_name: owner?.full_name ?? null,
    events: [...t.events, { kind: 'owner', at: nowIso(), by_id: actor.id, by_name: actor.full_name, note: owner?.full_name ?? 'ללא אחראי' }],
  });
}

export async function setTargetDate(id: string, date: string | null, actor: Actor): Promise<void> {
  await patch(id, { target_date: date });
  await logAudit({
    user_id: actor.id,
    user_name: actor.full_name,
    action: 'TREATMENT_TASK_TARGET',
    entity_type: 'treatment_task',
    entity_id: id,
    new_value: date ?? '',
  });
}

export async function addTaskNote(id: string, note: string, actor: Actor): Promise<void> {
  const t = await db.treatment_tasks.get(id);
  if (!t || !note.trim()) return;
  await patch(id, {
    notes: [t.notes, note.trim()].filter(Boolean).join('\n'),
    events: [...t.events, { kind: 'note', at: nowIso(), by_id: actor.id, by_name: actor.full_name, note: note.trim() }],
  });
}

export async function setAfterImage(id: string, dataUrl: string | null, actor: Actor): Promise<void> {
  await patch(id, { after_image: dataUrl });
  await logAudit({
    user_id: actor.id,
    user_name: actor.full_name,
    action: 'TREATMENT_TASK_PHOTO',
    entity_type: 'treatment_task',
    entity_id: id,
    new_value: dataUrl ? 'after_photo_set' : 'after_photo_cleared',
  });
}

// ---- queries ---------------------------------------------------------------

export interface TaskFilter {
  status?: TreatmentTaskStatus | 'open_all'; // 'open_all' = every non-closed
  subsystem_instance_id?: string;
  system_id?: string;
  unit_id?: string;
}

export async function listTasks(filter: TaskFilter = {}): Promise<TreatmentTask[]> {
  let rows = await db.treatment_tasks.toArray();
  if (filter.status === 'open_all') rows = rows.filter((t) => t.status !== 'closed');
  else if (filter.status) rows = rows.filter((t) => t.status === filter.status);
  if (filter.subsystem_instance_id) rows = rows.filter((t) => t.subsystem_instance_id === filter.subsystem_instance_id);
  if (filter.system_id) rows = rows.filter((t) => t.system_id === filter.system_id);
  if (filter.unit_id) rows = rows.filter((t) => t.unit_id === filter.unit_id);
  // Newest first; open before closed.
  return rows.sort((a, b) => (a.status === 'closed' ? 1 : 0) - (b.status === 'closed' ? 1 : 0) || b.created_at.localeCompare(a.created_at));
}

export interface TaskCounts {
  open: number;
  in_progress: number;
  fixed: number;
  awaiting_verification: number;
  closed: number;
  overdue: number;
  attention: number;
}

export async function taskCounts(ref: string = todayStr()): Promise<TaskCounts> {
  const rows = await db.treatment_tasks.toArray();
  const c: TaskCounts = { open: 0, in_progress: 0, fixed: 0, awaiting_verification: 0, closed: 0, overdue: 0, attention: 0 };
  for (const t of rows) {
    c[t.status]++;
    if (isOverdue(t, ref)) c.overdue++;
    if (attentionReason(t, ref)) c.attention++;
  }
  return c;
}

/** Tasks needing attention (overdue first), for the dashboard center. */
export async function attentionTasks(ref: string = todayStr()): Promise<TreatmentTask[]> {
  const rows = (await db.treatment_tasks.toArray()).filter((t) => attentionReason(t, ref));
  const rank = (t: TreatmentTask): number => (isOverdue(t, ref) ? 0 : t.status === 'awaiting_verification' ? 1 : 2);
  return rows.sort((a, b) => rank(a) - rank(b) || (a.target_date ?? '9999').localeCompare(b.target_date ?? '9999'));
}
