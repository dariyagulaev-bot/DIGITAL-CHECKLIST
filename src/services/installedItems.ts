import { db } from '@/data/db';
import { newId, nowIso, getDeviceId } from './ids';
import { logAudit } from './audit';
import { computeReplacementDue } from './maintenance';
import type { InstalledItem, LifeCondition, ReplacementAnchor, TimeSpan } from '@/types';

/**
 * PERSISTENT installed items (פריטים מתחלפים / בעלי תוקף). An item lives inside a
 * physical SubsystemInstance and survives between בד״חים — the next inspection
 * already knows what is installed and does not re-enter it. Replacing an item is
 * NON-DESTRUCTIVE: the old row is closed (status='replaced') and a new 'active'
 * row is chained via previous_item_id, building a life history. All audited.
 */

export interface InstallItemInput {
  subsystem_instance_id: string;
  requirement_block_id: string;
  requirement_name: string;
  serial_number?: string;
  part_number?: string;
  install_date?: string;
  manufacture_date?: string;
  expiry_date?: string;
  in_service_date?: string;
  custom_date?: string;
  replacement_cycle?: TimeSpan | null;
  replacement_anchor?: ReplacementAnchor;
  // Phase 2 — life conditions (counters) snapshot + initial readings.
  life_conditions?: LifeCondition[];
  counter_baseline?: Record<string, number>;
  counter_current?: Record<string, number>;
  actor: { id: string; full_name: string };
}

function buildItem(input: InstallItemInput, previousItemId: string | null): InstalledItem {
  const now = nowIso();
  const base = {
    install_date: input.install_date,
    manufacture_date: input.manufacture_date,
    in_service_date: input.in_service_date,
    expiry_date: input.expiry_date,
    replacement_cycle: input.replacement_cycle ?? null,
    replacement_anchor: input.replacement_anchor,
  };
  return {
    id: newId(),
    device_id: getDeviceId(),
    subsystem_instance_id: input.subsystem_instance_id,
    requirement_block_id: input.requirement_block_id,
    requirement_name_snapshot: input.requirement_name,
    serial_number: input.serial_number,
    part_number: input.part_number,
    install_date: input.install_date,
    manufacture_date: input.manufacture_date,
    expiry_date: input.expiry_date,
    in_service_date: input.in_service_date,
    custom_date: input.custom_date,
    entered_at: now, // תאריך הזנה ל-VERO — auto; never equals install_date
    entered_by_id: input.actor.id,
    entered_by_name: input.actor.full_name,
    replacement_cycle: input.replacement_cycle ?? null,
    replacement_anchor: input.replacement_anchor,
    replacement_due: computeReplacementDue(base),
    // Phase 2: freeze life conditions + initial counter readings. Current
    // defaults to the baseline (0 usage) when not provided.
    life_conditions: input.life_conditions?.length ? input.life_conditions : undefined,
    counter_baseline: input.counter_baseline,
    counter_current: input.counter_current ?? input.counter_baseline,
    counter_as_of: input.counter_current || input.counter_baseline ? (input.install_date ?? now) : undefined,
    status: 'active',
    previous_item_id: previousItemId,
    created_at: now,
    updated_at: now,
  };
}

/** Install an item into a subsystem (initial install — no predecessor). */
export async function installItem(input: InstallItemInput): Promise<InstalledItem> {
  const item = buildItem(input, null);
  await db.installed_items.add(item);
  await logAudit({
    user_id: input.actor.id,
    user_name: input.actor.full_name,
    action: 'ITEM_INSTALL',
    entity_type: 'installed_item',
    entity_id: item.id,
    field: input.subsystem_instance_id,
    new_value: `${item.requirement_name_snapshot};serial=${item.serial_number ?? ''};install=${item.install_date ?? ''};due=${item.replacement_due ?? ''}`,
  });
  return item;
}

/**
 * Replace the item currently fulfilling a requirement: close the old row and
 * install a new one chained to it. The old record is never deleted.
 */
export async function replaceItem(
  oldItemId: string,
  input: Omit<InstallItemInput, 'subsystem_instance_id' | 'requirement_block_id' | 'requirement_name'>,
  reason?: string
): Promise<InstalledItem> {
  const old = await db.installed_items.get(oldItemId);
  if (!old) throw new Error('הפריט להחלפה לא נמצא');
  const now = nowIso();
  const newItem = buildItem(
    {
      ...input,
      subsystem_instance_id: old.subsystem_instance_id,
      requirement_block_id: old.requirement_block_id,
      requirement_name: old.requirement_name_snapshot,
    },
    old.id
  );
  await db.transaction('rw', db.installed_items, async () => {
    await db.installed_items.update(old.id, {
      status: 'replaced',
      replaced_at: now,
      replaced_by_id: input.actor.id,
      replaced_by_name: input.actor.full_name,
      replaced_reason: reason,
      updated_at: now,
    });
    await db.installed_items.add(newItem);
  });
  await logAudit({
    user_id: input.actor.id,
    user_name: input.actor.full_name,
    action: 'ITEM_REPLACE',
    entity_type: 'installed_item',
    entity_id: newItem.id,
    field: old.subsystem_instance_id,
    old_value: `prev=${old.id};serial=${old.serial_number ?? ''};install=${old.install_date ?? ''}`,
    new_value: `serial=${newItem.serial_number ?? ''};install=${newItem.install_date ?? ''};due=${newItem.replacement_due ?? ''};reason=${reason ?? ''}`,
  });
  return newItem;
}

/** Record that the performer verified the installed item still exists (no data
 *  change) — audited so the document shows who confirmed it and when. */
export async function verifyItem(
  itemId: string,
  actor: { id: string; full_name: string },
  formId?: string
): Promise<void> {
  const item = await db.installed_items.get(itemId);
  if (!item) return;
  await logAudit({
    user_id: actor.id,
    user_name: actor.full_name,
    action: 'ITEM_VERIFY',
    entity_type: 'installed_item',
    entity_id: itemId,
    field: item.subsystem_instance_id,
    new_value: formId ? `form=${formId}` : 'verified',
  });
}

/** Edit an item's stored fields (dates/serial/cycle); recomputes the due date
 *  and audits the before/after. Historical (replaced) items stay immutable. */
export async function updateItem(
  itemId: string,
  patch: Partial<Pick<InstalledItem, 'serial_number' | 'part_number' | 'install_date' | 'manufacture_date' | 'expiry_date' | 'in_service_date' | 'custom_date' | 'replacement_cycle' | 'replacement_anchor'>>,
  actor: { id: string; full_name: string }
): Promise<void> {
  const item = await db.installed_items.get(itemId);
  if (!item) throw new Error('הפריט לא נמצא');
  if (item.status !== 'active') throw new Error('לא ניתן לערוך פריט שהוחלף (היסטורי).');
  const merged = { ...item, ...patch };
  const replacement_due = computeReplacementDue(merged);
  await db.installed_items.update(itemId, { ...patch, replacement_due, updated_at: nowIso() });
  await logAudit({
    user_id: actor.id,
    user_name: actor.full_name,
    action: 'ITEM_EDIT',
    entity_type: 'installed_item',
    entity_id: itemId,
    field: item.subsystem_instance_id,
    old_value: `install=${item.install_date ?? ''};due=${item.replacement_due ?? ''}`,
    new_value: `install=${merged.install_date ?? ''};due=${replacement_due ?? ''}`,
  });
}

/**
 * Record the latest counter reading(s) for an active item (Phase 2). Merges into
 * the existing readings and stamps the as-of date; audited. This is the ONLY
 * ongoing data entry for counter life-limits, and it is optional — nothing here
 * is required to run or submit a בד״ח.
 */
export async function updateCounters(
  itemId: string,
  readings: Record<string, number>,
  actor: { id: string; full_name: string },
  asOf?: string
): Promise<void> {
  const item = await db.installed_items.get(itemId);
  if (!item) throw new Error('הפריט לא נמצא');
  if (item.status !== 'active') throw new Error('לא ניתן לעדכן מונה של פריט שהוחלף (היסטורי).');
  const merged = { ...(item.counter_current ?? {}), ...readings };
  const when = asOf || nowIso().slice(0, 10);
  await db.installed_items.update(itemId, { counter_current: merged, counter_as_of: when, updated_at: nowIso() });
  await logAudit({
    user_id: actor.id,
    user_name: actor.full_name,
    action: 'ITEM_COUNTER_UPDATE',
    entity_type: 'installed_item',
    entity_id: itemId,
    field: item.subsystem_instance_id,
    old_value: JSON.stringify(item.counter_current ?? {}),
    new_value: `${JSON.stringify(merged)};as_of=${when}`,
  });
}

// ---- queries ---------------------------------------------------------------

/** Every item row (current + historical) for a subsystem, newest first. */
export async function listItems(subsystemInstanceId: string): Promise<InstalledItem[]> {
  return (
    await db.installed_items.where('subsystem_instance_id').equals(subsystemInstanceId).toArray()
  ).sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/** The item CURRENTLY installed per requirement (status='active'). */
export async function currentItems(subsystemInstanceId: string): Promise<InstalledItem[]> {
  return db.installed_items
    .where('[subsystem_instance_id+status]')
    .equals([subsystemInstanceId, 'active'])
    .toArray();
}

/** The active item for one requirement, if any. */
export async function currentItemForRequirement(
  subsystemInstanceId: string,
  requirementBlockId: string
): Promise<InstalledItem | undefined> {
  return (
    await db.installed_items
      .where('[subsystem_instance_id+requirement_block_id]')
      .equals([subsystemInstanceId, requirementBlockId])
      .toArray()
  ).find((i) => i.status === 'active');
}

/** Full life history for one requirement (active + replaced), newest first. */
export async function itemHistory(
  subsystemInstanceId: string,
  requirementBlockId: string
): Promise<InstalledItem[]> {
  return (
    await db.installed_items
      .where('[subsystem_instance_id+requirement_block_id]')
      .equals([subsystemInstanceId, requirementBlockId])
      .toArray()
  ).sort((a, b) => b.created_at.localeCompare(a.created_at));
}
