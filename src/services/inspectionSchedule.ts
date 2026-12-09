import { db } from '@/data/db';
import { newId, nowIso } from './ids';
import { logAudit } from './audit';
import { computeNextInspection, scheduleStatus, spanLabel } from './maintenance';
import type { InspectionSchedule, ScheduleStatus, TimeSpan } from '@/types';

/**
 * ADMIN-defined inspection FREQUENCY per (system, rank). Drives the automatic
 * "בדיקה הבאה" date and the proactive dashboard alerts. Flexible value+unit (not
 * a hard-coded list); null frequency = ללא תדירות קבועה. Fully offline — the
 * next-due date is always re-computed locally from the last approved בד״ח.
 */

const DEFAULT_LEAD_DAYS = 30;

export async function listSchedules(systemId?: string): Promise<InspectionSchedule[]> {
  const rows = systemId
    ? await db.inspection_schedules.where('system_id').equals(systemId).toArray()
    : await db.inspection_schedules.toArray();
  return rows.sort((a, b) => a.system_id.localeCompare(b.system_id));
}

/**
 * The effective schedule for a (system, rank): an exact rank match wins, else a
 * system-wide schedule (rank_id = null). Undefined when none is configured.
 */
export async function getSchedule(
  systemId: string,
  rankId: string | null
): Promise<InspectionSchedule | undefined> {
  const rows = (await db.inspection_schedules.where('system_id').equals(systemId).toArray()).filter(
    (s) => s.active
  );
  return rows.find((s) => rankId != null && s.rank_id === rankId) ?? rows.find((s) => s.rank_id == null);
}

export async function upsertSchedule(
  params: {
    id?: string;
    system_id: string;
    rank_id: string | null;
    frequency: TimeSpan | null;
    lead_days?: number;
    active?: boolean;
  },
  actor: { id: string; full_name: string }
): Promise<InspectionSchedule> {
  const now = nowIso();
  const lead = params.lead_days ?? DEFAULT_LEAD_DAYS;
  // One schedule per (system, rank) — reuse an existing row if present.
  const existing =
    (params.id && (await db.inspection_schedules.get(params.id))) ||
    (await db.inspection_schedules.where('system_id').equals(params.system_id).toArray()).find(
      (s) => (s.rank_id ?? null) === (params.rank_id ?? null)
    );
  const row: InspectionSchedule = {
    id: existing?.id ?? newId(),
    system_id: params.system_id,
    rank_id: params.rank_id,
    frequency: params.frequency,
    lead_days: lead,
    active: params.active ?? true,
    created_at: existing?.created_at ?? now,
    updated_at: now,
  };
  await db.inspection_schedules.put(row);
  await logAudit({
    user_id: actor.id,
    user_name: actor.full_name,
    action: existing ? 'INSPECTION_SCHEDULE_UPDATE' : 'INSPECTION_SCHEDULE_ADD',
    entity_type: 'inspection_schedule',
    entity_id: row.id,
    field: `${params.system_id}|${params.rank_id ?? 'any'}`,
    new_value: `freq=${spanLabel(params.frequency)};lead=${lead}`,
  });
  return row;
}

export async function deleteSchedule(id: string, actor: { id: string; full_name: string }): Promise<void> {
  await db.inspection_schedules.delete(id);
  await logAudit({
    user_id: actor.id,
    user_name: actor.full_name,
    action: 'INSPECTION_SCHEDULE_REMOVE',
    entity_type: 'inspection_schedule',
    entity_id: id,
  });
}

/** Next-due date for a (system, rank) given the last approved inspection date. */
export async function nextDueFor(
  systemId: string,
  rankId: string | null,
  lastApprovedDate: string | null | undefined
): Promise<{ next_due: string | null; status: ScheduleStatus; lead_days: number }> {
  const schedule = await getSchedule(systemId, rankId);
  const lead = schedule?.lead_days ?? DEFAULT_LEAD_DAYS;
  const next = computeNextInspection(lastApprovedDate, schedule ?? null);
  return { next_due: next, status: scheduleStatus(next, lead), lead_days: lead };
}
