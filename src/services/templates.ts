import { db } from '@/data/db';
import { newId, nowIso } from './ids';
import { ensureDefaultSystem } from './systems';
import { ensureDefaultRank } from './ranks';
import { equipmentItemsOf } from '@/exports/labels';
import type {
  CheckRefConfig,
  EquipmentCalibration,
  TableConfig,
  Template,
  TemplateBlock,
  TemplateTask,
} from '@/types';

/** Normalize equipment input into a clean list + a joined legacy string. */
function normalizeEquipment(items?: string[], text?: string): { items: string[]; text: string } {
  const list = equipmentItemsOf(items, text);
  return { items: list, text: list.join(', ') };
}

/**
 * Normalize equipment items TOGETHER with their per-item calibration, so the two
 * arrays stay index-aligned after empty items are dropped. Calibration is kept
 * only for items that require it (cleaned of blanks); returns undefined when no
 * item needs calibration, so templates without calibration carry no extra data.
 */
function normalizeEquipmentWithCal(
  items?: string[],
  calibration?: (EquipmentCalibration | null)[],
  text?: string
): { items: string[]; text: string; calibration?: (EquipmentCalibration | null)[] } {
  // No structured items → fall back to the legacy text split (no calibration).
  if (!items || items.length === 0) {
    const base = normalizeEquipment(items, text);
    return { ...base, calibration: undefined };
  }
  const outItems: string[] = [];
  const outCal: (EquipmentCalibration | null)[] = [];
  items.forEach((raw, i) => {
    const name = (raw ?? '').trim();
    if (!name) return; // drop blank rows; keep calibration aligned
    outItems.push(name);
    // Admin only declares the REQUIREMENT; serial/expiry are entered by the
    // performer at execution time (never stored on the template).
    const c = calibration?.[i] ?? null;
    outCal.push(c && c.requires_calibration ? { requires_calibration: true } : null);
  });
  const anyCal = outCal.some((c) => c);
  return { items: outItems, text: outItems.join(', '), calibration: anyCal ? outCal : undefined };
}

/** Bump a template's version + updated_at whenever its structure changes. */
async function touchTemplate(templateId: string): Promise<void> {
  const t = await db.templates.get(templateId);
  await db.templates.update(templateId, {
    updated_at: nowIso(),
    version: (t?.version ?? 1) + 1,
    // Any structural edit makes the draft differ from the published version.
    has_unpublished_changes: true,
  });
}

export async function listTemplatesBy(
  systemId: string,
  rankId: string,
  includeInactive = false
): Promise<Template[]> {
  const all = await db.templates.where('system_id').equals(systemId).toArray();
  return all
    .filter((t) => t.rank_id === rankId && (includeInactive || t.active))
    .sort((a, b) => a.name.localeCompare(b.name, 'he'));
}

/**
 * Template management. Templates (בד״חים) are data-driven (never hard-coded),
 * belong to a system (מערכת), and are fully managed by the admin.
 */

export async function listTemplates(includeInactive = false): Promise<Template[]> {
  const all = await db.templates.toArray();
  const filtered = includeInactive ? all : all.filter((t) => t.active);
  return filtered.sort((a, b) => a.name.localeCompare(b.name, 'he'));
}

/** Templates belonging to a given system. */
export async function listTemplatesBySystem(
  systemId: string,
  includeInactive = false
): Promise<Template[]> {
  const all = await db.templates.where('system_id').equals(systemId).toArray();
  const filtered = includeInactive ? all : all.filter((t) => t.active);
  return filtered.sort((a, b) => a.name.localeCompare(b.name, 'he'));
}

export async function getTemplate(id: string): Promise<Template | undefined> {
  return db.templates.get(id);
}

export async function getTemplateTasks(templateId: string): Promise<TemplateTask[]> {
  const tasks = await db.template_tasks.where('template_id').equals(templateId).toArray();
  return tasks.sort((a, b) => a.sort_order - b.sort_order);
}

export async function createTemplate(params: {
  name: string;
  description?: string;
  active?: boolean;
  system_id?: string;
  /** Explicit `null` means "applies to all ranks"; omit to default to the first rank. */
  rank_id?: string | null;
  /** 'subsystem' = a shared maintenance template for physical subsystems. */
  kind?: 'form' | 'subsystem';
}): Promise<Template> {
  const systemId = params.system_id ?? (await ensureDefaultSystem());
  const rankId = params.rank_id === undefined ? await ensureDefaultRank() : params.rank_id;
  const t: Template = {
    id: newId(),
    system_id: systemId,
    rank_id: rankId,
    kind: params.kind ?? 'form',
    name: params.name.trim(),
    description: (params.description ?? '').trim(),
    active: params.active ?? true,
    version: 1,
    created_at: nowIso(),
    updated_at: nowIso(),
  };
  await db.templates.add(t);
  return t;
}

/** Subsystem-maintenance templates for a system (kind='subsystem'), active-first. */
export async function listSubsystemTemplates(systemId?: string): Promise<Template[]> {
  const rows = (await db.templates.toArray()).filter((t) => t.kind === 'subsystem');
  const scoped = systemId ? rows.filter((t) => t.system_id === systemId) : rows;
  return scoped.sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'he'));
}

export async function updateTemplate(
  id: string,
  patch: Partial<Pick<Template, 'name' | 'description' | 'active' | 'system_id' | 'rank_id'>>
): Promise<void> {
  await db.templates.update(id, { ...patch, updated_at: nowIso() });
}

export async function setTemplateActive(id: string, active: boolean): Promise<void> {
  await db.templates.update(id, { active, updated_at: nowIso() });
}

export async function deleteTemplate(id: string): Promise<void> {
  const tasks = await db.template_tasks.where('template_id').equals(id).toArray();
  await db.template_tasks.bulkDelete(tasks.map((t) => t.id));
  const blocks = await db.template_blocks.where('template_id').equals(id).toArray();
  await db.template_blocks.bulkDelete(blocks.map((b) => b.id));
  await db.templates.delete(id);
}

/** Deep-duplicate a template and all its tasks. */
export async function duplicateTemplate(id: string): Promise<Template> {
  const src = await db.templates.get(id);
  if (!src) throw new Error('התבנית לא נמצאה');
  const tasks = await getTemplateTasks(id);
  const copy: Template = {
    ...src,
    id: newId(),
    name: `${src.name} (העתק)`,
    version: 1,
    created_at: nowIso(),
    updated_at: nowIso(),
  };
  await db.templates.add(copy);
  // Copy tasks with fresh ids, keeping a map old→new so check blocks can be
  // repointed to the duplicated tasks.
  const taskIdMap = new Map<string, string>();
  const taskCopies: TemplateTask[] = tasks.map((t) => {
    const id = newId();
    taskIdMap.set(t.id, id);
    return { ...t, id, template_id: copy.id };
  });
  if (taskCopies.length) await db.template_tasks.bulkAdd(taskCopies);

  // Copy the block list (ordered). Check blocks repoint to the copied tasks;
  // table blocks get fresh row/column/rule ids so their cell refs stay valid.
  const blocks = (await db.template_blocks.where('template_id').equals(id).toArray()).sort(
    (a, b) => a.sort_order - b.sort_order
  );
  if (blocks.length) {
    const blockCopies: TemplateBlock[] = blocks.map((b, i) => {
      let config = JSON.parse(JSON.stringify(b.config));
      if (b.type === 'check') {
        const old = (b.config as CheckRefConfig).task_id;
        config = { task_id: taskIdMap.get(old) ?? old };
      } else if (b.type === 'table') {
        config = cloneTableIds(config as TableConfig);
      }
      return {
        id: newId(),
        template_id: copy.id,
        type: b.type,
        sort_order: i,
        config,
        created_at: nowIso(),
        updated_at: nowIso(),
      };
    });
    await db.template_blocks.bulkAdd(blockCopies);
  }
  return copy;
}

/** Give a table config fresh row/column/rule ids (keeps rule cell refs valid). */
function cloneTableIds(cfg: TableConfig): TableConfig {
  const colMap = new Map<string, string>();
  const rowMap = new Map<string, string>();
  const columns = cfg.columns.map((c) => {
    const nid = newId();
    colMap.set(c.id, nid);
    return { ...c, id: nid };
  });
  const rows = cfg.rows.map((r) => {
    const nid = newId();
    rowMap.set(r.id, nid);
    return { ...r, id: nid };
  });
  const rules = (cfg.rules ?? []).map((rule) => ({
    ...rule,
    id: newId(),
    initial: {
      row_id: rowMap.get(rule.initial.row_id) ?? rule.initial.row_id,
      col_id: colMap.get(rule.initial.col_id) ?? rule.initial.col_id,
    },
    final: {
      row_id: rowMap.get(rule.final.row_id) ?? rule.final.row_id,
      col_id: colMap.get(rule.final.col_id) ?? rule.final.col_id,
    },
  }));
  return { ...cfg, columns, rows, rules };
}

export async function addTask(
  templateId: string,
  params: {
    part_name: string;
    action: string;
    equipment?: string;
    equipment_items?: string[];
    equipment_calibration?: (EquipmentCalibration | null)[];
    image_data?: string | null;
    no_result?: boolean;
    hazard?: import('@/types').HazardMarker | null;
  }
): Promise<TemplateTask> {
  const existing = await getTemplateTasks(templateId);
  const eq = normalizeEquipmentWithCal(params.equipment_items, params.equipment_calibration, params.equipment);
  const task: TemplateTask = {
    id: newId(),
    template_id: templateId,
    part_name: params.part_name.trim(),
    action: params.action.trim(),
    equipment: eq.text,
    equipment_items: eq.items,
    equipment_calibration: eq.calibration,
    image_data: params.image_data ?? null,
    no_result: params.no_result ?? false,
    sort_order: existing.length,
  };
  if (params.hazard) task.hazard = params.hazard;
  await db.template_tasks.add(task);
  await touchTemplate(templateId);
  return task;
}

export async function updateTask(
  taskId: string,
  patch: Partial<
    Pick<
      TemplateTask,
      'part_name' | 'action' | 'equipment' | 'equipment_items' | 'equipment_calibration' | 'image_data' | 'no_result'
    >
  > & { hazard?: import('@/types').HazardMarker | null }
): Promise<void> {
  // When equipment is edited, keep the list, the legacy joined string, and the
  // per-item calibration all in sync (calibration stays aligned to the items).
  const { hazard: hazardPatch, ...rest } = patch;
  const finalPatch: Partial<TemplateTask> = { ...rest };
  // Hazard: only touch it when the caller passed the key. A truthy value sets the
  // marker; null/undefined clears it (Dexie deletes a key set to undefined). When
  // the key is absent, leave any existing marker untouched.
  if ('hazard' in patch) finalPatch.hazard = hazardPatch || undefined;
  if (
    patch.equipment_items !== undefined ||
    patch.equipment !== undefined ||
    patch.equipment_calibration !== undefined
  ) {
    const eq = normalizeEquipmentWithCal(patch.equipment_items, patch.equipment_calibration, patch.equipment);
    finalPatch.equipment_items = eq.items;
    finalPatch.equipment = eq.text;
    finalPatch.equipment_calibration = eq.calibration;
  }
  await db.template_tasks.update(taskId, finalPatch);
  const task = await db.template_tasks.get(taskId);
  if (task) await touchTemplate(task.template_id);
}

export async function deleteTask(taskId: string): Promise<void> {
  const task = await db.template_tasks.get(taskId);
  await db.template_tasks.delete(taskId);
  if (task) {
    // Re-pack sort_order to stay contiguous.
    const rest = await getTemplateTasks(task.template_id);
    await Promise.all(rest.map((t, i) => db.template_tasks.update(t.id, { sort_order: i })));
    await touchTemplate(task.template_id);
  }
}

/** Persist a new ordering (array of task ids in desired order). */
export async function reorderTasks(templateId: string, orderedIds: string[]): Promise<void> {
  await Promise.all(
    orderedIds.map((id, index) => db.template_tasks.update(id, { sort_order: index }))
  );
  await touchTemplate(templateId);
}

/** Move a task up or down by one position. */
export async function moveTask(taskId: string, direction: 'up' | 'down'): Promise<void> {
  const task = await db.template_tasks.get(taskId);
  if (!task) return;
  const tasks = await getTemplateTasks(task.template_id);
  const idx = tasks.findIndex((t) => t.id === taskId);
  const swapWith = direction === 'up' ? idx - 1 : idx + 1;
  if (swapWith < 0 || swapWith >= tasks.length) return;
  const ids = tasks.map((t) => t.id);
  [ids[idx], ids[swapWith]] = [ids[swapWith], ids[idx]];
  await reorderTasks(task.template_id, ids);
}
