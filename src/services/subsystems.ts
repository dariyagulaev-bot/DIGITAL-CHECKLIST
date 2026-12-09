import { db } from '@/data/db';
import { newId, nowIso, getDeviceId } from './ids';
import { logAudit } from './audit';
import { currentItems } from './installedItems';
import { itemValidity, scheduleStatus } from './maintenance';
import type {
  InstalledItem,
  ItemValidity,
  ScheduleStatus,
  SubsystemInstance,
  SubsystemStatus,
} from '@/types';

/**
 * PHYSICAL subsystem instances (תתי-מערכות פיזיות). Each is an independent unit
 * with its own installed items, measurements and history — even when several
 * instances share the same maintenance template. CRUD + ordering + a resolved
 * "card" view (status + items validity + schedule). All audited, fully offline.
 */

export interface CreateSubsystemInput {
  system_id: string;
  unit_id: string | null;
  template_id: string;
  name: string;
  sort_order?: number;
  actor: { id: string; full_name: string };
}

export async function listSubsystems(opts: {
  systemId?: string;
  unitId?: string | null;
  includeInactive?: boolean;
} = {}): Promise<SubsystemInstance[]> {
  let rows: SubsystemInstance[];
  if (opts.unitId != null) {
    rows = await db.subsystem_instances.where('unit_id').equals(opts.unitId).toArray();
  } else if (opts.systemId) {
    rows = await db.subsystem_instances.where('system_id').equals(opts.systemId).toArray();
  } else {
    rows = await db.subsystem_instances.toArray();
  }
  if (opts.systemId) rows = rows.filter((r) => r.system_id === opts.systemId);
  if (!opts.includeInactive) rows = rows.filter((r) => r.active);
  return rows.sort((a, b) => a.sort_order - b.sort_order);
}

export async function getSubsystem(id: string): Promise<SubsystemInstance | undefined> {
  return db.subsystem_instances.get(id);
}

export async function createSubsystem(input: CreateSubsystemInput): Promise<SubsystemInstance> {
  const now = nowIso();
  const siblings = await listSubsystems({ systemId: input.system_id, unitId: input.unit_id, includeInactive: true });
  const row: SubsystemInstance = {
    id: newId(),
    device_id: getDeviceId(),
    system_id: input.system_id,
    unit_id: input.unit_id,
    template_id: input.template_id,
    name: input.name,
    sort_order: input.sort_order ?? siblings.length,
    active: true,
    created_at: now,
    updated_at: now,
  };
  await db.subsystem_instances.add(row);
  await logAudit({
    user_id: input.actor.id,
    user_name: input.actor.full_name,
    action: 'SUBSYSTEM_ADD',
    entity_type: 'subsystem_instance',
    entity_id: row.id,
    field: input.system_id,
    new_value: `${input.name};unit=${input.unit_id ?? ''};template=${input.template_id}`,
  });
  return row;
}

export async function updateSubsystem(
  id: string,
  patch: Partial<Pick<SubsystemInstance, 'name' | 'template_id' | 'active' | 'unit_id'>>,
  actor: { id: string; full_name: string }
): Promise<void> {
  const existing = await db.subsystem_instances.get(id);
  if (!existing) throw new Error('תת-המערכת לא נמצאה');
  await db.subsystem_instances.update(id, { ...patch, updated_at: nowIso() });
  await logAudit({
    user_id: actor.id,
    user_name: actor.full_name,
    action: 'SUBSYSTEM_UPDATE',
    entity_type: 'subsystem_instance',
    entity_id: id,
    field: existing.system_id,
    old_value: `${existing.name};active=${existing.active};template=${existing.template_id}`,
    new_value: `${patch.name ?? existing.name};active=${patch.active ?? existing.active};template=${patch.template_id ?? existing.template_id}`,
  });
}

/** Persist a new display order (array of ids in the desired order). */
export async function reorderSubsystems(orderedIds: string[]): Promise<void> {
  const now = nowIso();
  await db.transaction('rw', db.subsystem_instances, async () => {
    await Promise.all(
      orderedIds.map((id, i) => db.subsystem_instances.update(id, { sort_order: i, updated_at: now }))
    );
  });
}

/** Cache the last/next inspection + rolled-up status onto the instance. Called
 *  after an approved בד״ח (Phase 4) or by the dashboard refresh. */
export async function setSubsystemInspection(
  id: string,
  patch: { last_inspection_at?: string | null; next_inspection_at?: string | null; status_cache?: SubsystemStatus }
): Promise<void> {
  await db.subsystem_instances.update(id, { ...patch, updated_at: nowIso() });
}

// ---- resolved "card" view --------------------------------------------------

export interface ResolvedItem {
  item: InstalledItem;
  validity: ItemValidity;
}
export interface ResolvedSubsystem {
  instance: SubsystemInstance;
  items: ResolvedItem[];
  itemsValidCount: number;
  itemsTotal: number;
  schedule_status: ScheduleStatus;
  status: SubsystemStatus;
}

/**
 * Roll up a subsystem's current operational status from its installed items and
 * inspection schedule. NOTE: per the spec, an overdue item / approaching date is
 * an "attention", never automatically a full "fault" — disabling faults & failed
 * measurements (which raise it to 'fault') are wired in a later phase.
 */
export async function resolveSubsystem(instance: SubsystemInstance): Promise<ResolvedSubsystem> {
  const items = await currentItems(instance.id);
  const resolvedItems: ResolvedItem[] = items.map((item) => ({ item, validity: itemValidity(item) }));
  const itemsValidCount = resolvedItems.filter((r) => r.validity === 'valid' || r.validity === 'unknown').length;
  const sched = scheduleStatus(instance.next_inspection_at ?? null, 30);

  const anyItemOverdue = resolvedItems.some((r) => r.validity === 'overdue');
  const anyAttention =
    resolvedItems.some((r) => r.validity === 'approaching' || r.validity === 'due_today' || r.validity === 'overdue') ||
    sched === 'approaching' ||
    sched === 'due_today' ||
    sched === 'overdue';

  // Phase 1: items+schedule only. 'fault' is reserved for disabling faults /
  // failed measurements (added when execution is integrated).
  const status: SubsystemStatus = anyItemOverdue || anyAttention ? 'attention' : 'ok';

  return {
    instance,
    items: resolvedItems,
    itemsValidCount,
    itemsTotal: resolvedItems.length,
    schedule_status: sched,
    status,
  };
}
