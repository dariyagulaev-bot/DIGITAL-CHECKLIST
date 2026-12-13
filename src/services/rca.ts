import { db } from '@/data/db';
import { newId, nowIso, getDeviceId } from './ids';
import { logAudit } from './audit';
import type { CompletedForm, CompletedTask, RcaCase, RcaStatus } from '@/types';

/**
 * ============================================================================
 * RCA — חקר תקלה (Phase 3).
 * ============================================================================
 * A root-cause investigation opened for significant faults (severities the admin
 * marks as requiring RCA). It links to the originating fault's full context and
 * holds the structured analysis. Additive; the fault pipeline is untouched.
 */

type Actor = { id: string; full_name: string };

/** True when an RCA case already exists for this fault. */
export async function hasRcaForFault(sourceTaskId: string): Promise<boolean> {
  const rows = await db.rca_cases.where('source_task_id').equals(sourceTaskId).toArray();
  return rows.length > 0;
}

/**
 * Open an RCA case from a completed_task fault, copying its context from the task
 * and its form. Content fields start empty and are filled in by the owner.
 */
export async function createRcaFromFault(completedTaskId: string, actor: Actor): Promise<RcaCase> {
  const task: CompletedTask | undefined = await db.completed_tasks.get(completedTaskId);
  if (!task) throw new Error('הסעיף לא נמצא');
  const form: CompletedForm | undefined = await db.completed_forms.get(task.completed_form_id);
  if (!form) throw new Error('הבד״ח לא נמצא');
  const now = nowIso();
  const rca: RcaCase = {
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
    severity: task.fault_severity,
    event_description: task.comment || '',
    root_cause: '',
    corrective_action: '',
    preventive_action: '',
    owner_id: null,
    owner_name: null,
    target_date: null,
    status: 'open',
    notes: '',
    created_by_id: actor.id,
    created_by_name: actor.full_name,
    created_at: now,
    updated_at: now,
  };
  await db.rca_cases.add(rca);
  await logAudit({
    user_id: actor.id,
    user_name: actor.full_name,
    action: 'RCA_CREATE',
    entity_type: 'rca_case',
    entity_id: rca.id,
    field: form.id,
    new_value: `part=${rca.part_name};severity=${rca.severity ?? ''};from_task=${task.id}`,
  });
  return rca;
}

export type RcaContentPatch = Partial<
  Pick<
    RcaCase,
    | 'event_description'
    | 'root_cause'
    | 'corrective_action'
    | 'preventive_action'
    | 'target_date'
    | 'notes'
    | 'status'
  >
> & { owner?: Actor | null };

export async function updateRca(id: string, p: RcaContentPatch, actor: Actor): Promise<void> {
  const rca = await db.rca_cases.get(id);
  if (!rca) throw new Error('חקר התקלה לא נמצא');
  const now = nowIso();
  const { owner, status, ...rest } = p;
  const next: Partial<RcaCase> = { ...rest, updated_at: now };
  if (owner !== undefined) {
    next.owner_id = owner?.id ?? null;
    next.owner_name = owner?.full_name ?? null;
  }
  if (status) {
    next.status = status;
    next.closed_at = status === 'closed' ? now : null;
  }
  await db.rca_cases.update(id, next);
  await logAudit({
    user_id: actor.id,
    user_name: actor.full_name,
    action: 'RCA_UPDATE',
    entity_type: 'rca_case',
    entity_id: id,
    old_value: rca.status,
    new_value: status ?? rca.status,
  });
}

// ---- queries ---------------------------------------------------------------

export interface RcaFilter {
  status?: RcaStatus | 'open_all';
  system_id?: string;
  subsystem_instance_id?: string;
}

export async function listRca(filter: RcaFilter = {}): Promise<RcaCase[]> {
  let rows = await db.rca_cases.toArray();
  if (filter.status === 'open_all') rows = rows.filter((r) => r.status !== 'closed');
  else if (filter.status) rows = rows.filter((r) => r.status === filter.status);
  if (filter.system_id) rows = rows.filter((r) => r.system_id === filter.system_id);
  if (filter.subsystem_instance_id) rows = rows.filter((r) => r.subsystem_instance_id === filter.subsystem_instance_id);
  return rows.sort((a, b) => (a.status === 'closed' ? 1 : 0) - (b.status === 'closed' ? 1 : 0) || b.created_at.localeCompare(a.created_at));
}

export async function getRca(id: string): Promise<RcaCase | undefined> {
  return db.rca_cases.get(id);
}

export async function openRcaCount(): Promise<number> {
  return (await db.rca_cases.toArray()).filter((r) => r.status !== 'closed').length;
}
