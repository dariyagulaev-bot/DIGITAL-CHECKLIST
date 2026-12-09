import { listSubsystems } from './subsystems';
import { currentItems } from './installedItems';
import { getSchedule } from './inspectionSchedule';
import { getTemplate } from './templates';
import { getTemplateBlocks } from './blocks';
import { listSystems } from './systems';
import { listUnits } from './units';
import { itemValidity, validityFromDue, computeNextInspection, scheduleStatus, requirementKey } from './maintenance';
import { diffDays, todayStr } from './dates';
import type {
  InstalledItem,
  ItemValidity,
  OverduePolicy,
  ScheduleStatus,
  SubsystemInstance,
  TrackedItemConfig,
} from '@/types';

/**
 * PHASE 2 — proactive maintenance overview. Pure aggregation over the Phase 1
 * data (physical subsystems, installed items, inspection schedules) producing a
 * flat, severity-ranked alert list and summary counts. Fully offline: every
 * due/validity is re-derived locally from stored dates, so the dashboard is
 * identical on every device and needs no background job.
 *
 * Two alert sources:
 *  1) Installed items approaching / past their replacement date (per the
 *     requirement's own alert_lead_days + warn/block policy).
 *  2) Subsystems approaching / past their next inspection (from the effective
 *     (system, rank) schedule applied to the last inspection date).
 */

const DEFAULT_LEAD = 30;

export type AlertSeverity = 'overdue' | 'due_today' | 'approaching';

export interface ItemAlert {
  kind: 'item';
  id: string;
  subsystem: SubsystemInstance;
  system_name: string;
  unit_name: string | null;
  item: InstalledItem;
  requirement_name: string;
  validity: ItemValidity;
  policy: OverduePolicy;
  due_date: string | null;
  days_remaining: number | null;
  severity: AlertSeverity;
}

export interface InspectionAlert {
  kind: 'inspection';
  id: string;
  subsystem: SubsystemInstance;
  system_name: string;
  unit_name: string | null;
  status: ScheduleStatus;
  next_due: string | null;
  days_remaining: number | null;
  lead_days: number;
  severity: AlertSeverity;
}

export type MaintenanceAlert = ItemAlert | InspectionAlert;

export interface MaintenanceCounts {
  subsystems_total: number;
  subsystems_attention: number;
  items_overdue: number;
  items_due_soon: number; // approaching + due_today
  items_blocking: number; // overdue AND policy='block'
  inspections_overdue: number;
  inspections_due_soon: number;
}

export interface MaintenanceOverview {
  alerts: MaintenanceAlert[];
  counts: MaintenanceCounts;
  generated_at: string;
}

const SEVERITY_RANK: Record<AlertSeverity, number> = { overdue: 0, due_today: 1, approaching: 2 };

function severityOf(v: ItemValidity | ScheduleStatus): AlertSeverity | null {
  if (v === 'overdue') return 'overdue';
  if (v === 'due_today') return 'due_today';
  if (v === 'approaching') return 'approaching';
  return null; // 'valid' | 'unknown' | 'none' → not actionable
}

/** Per-requirement alert settings extracted from a template's tracked_item blocks. */
async function requirementSettings(
  templateId: string,
  cache: Map<string, Map<string, TrackedItemConfig>>
): Promise<Map<string, TrackedItemConfig>> {
  const hit = cache.get(templateId);
  if (hit) return hit;
  const blocks = await getTemplateBlocks(templateId);
  const map = new Map<string, TrackedItemConfig>();
  for (const b of blocks) {
    if (b.type === 'tracked_item') {
      const cfg = b.config as TrackedItemConfig;
      map.set(requirementKey(b.id, cfg), cfg);
    }
  }
  cache.set(templateId, map);
  return map;
}

/**
 * Build the maintenance overview. `opts.systemId` narrows to one system;
 * `opts.ref` overrides "today" (for tests / what-if).
 */
export async function collectMaintenanceOverview(
  opts: { systemId?: string; ref?: string } = {}
): Promise<MaintenanceOverview> {
  const ref = opts.ref ?? todayStr();
  const [subsystems, systems, units] = await Promise.all([
    listSubsystems({ systemId: opts.systemId, includeInactive: false }),
    listSystems(true),
    listUnits(true),
  ]);
  const systemName = new Map(systems.map((s) => [s.id, s.name]));
  const unitName = new Map(units.map((u) => [u.id, u.name]));

  const reqCache = new Map<string, Map<string, TrackedItemConfig>>();
  const templateRank = new Map<string, string | null>();

  const alerts: MaintenanceAlert[] = [];
  const counts: MaintenanceCounts = {
    subsystems_total: subsystems.length,
    subsystems_attention: 0,
    items_overdue: 0,
    items_due_soon: 0,
    items_blocking: 0,
    inspections_overdue: 0,
    inspections_due_soon: 0,
  };

  for (const sub of subsystems) {
    let attention = false;
    const sName = systemName.get(sub.system_id) ?? '—';
    const uName = sub.unit_id ? unitName.get(sub.unit_id) ?? null : null;

    // ---- installed items ----
    const reqs = await requirementSettings(sub.template_id, reqCache);
    const items = await currentItems(sub.id);
    for (const item of items) {
      const cfg = reqs.get(item.requirement_block_id);
      const lead = cfg?.alert_lead_days ?? DEFAULT_LEAD;
      const policy: OverduePolicy = cfg?.overdue_policy ?? 'warn';
      const validity = itemValidity(item, lead, ref);
      const sev = severityOf(validity);
      if (!sev) continue;
      attention = true;
      const due = item.replacement_due ?? null;
      if (validity === 'overdue') {
        counts.items_overdue += 1;
        if (policy === 'block') counts.items_blocking += 1;
      } else {
        counts.items_due_soon += 1;
      }
      alerts.push({
        kind: 'item',
        id: `item:${item.id}`,
        subsystem: sub,
        system_name: sName,
        unit_name: uName,
        item,
        requirement_name: cfg?.name ?? item.requirement_name_snapshot,
        validity,
        policy,
        due_date: due,
        days_remaining: due ? diffDays(ref, due) : null,
        severity: sev,
      });
    }

    // ---- inspection cadence ----
    let rankId = templateRank.get(sub.template_id);
    if (rankId === undefined) {
      const tpl = await getTemplate(sub.template_id);
      rankId = tpl?.rank_id ?? null;
      templateRank.set(sub.template_id, rankId);
    }
    const schedule = await getSchedule(sub.system_id, rankId ?? null);
    const lead = schedule?.lead_days ?? DEFAULT_LEAD;
    const nextDue =
      sub.next_inspection_at ?? computeNextInspection(sub.last_inspection_at ?? null, schedule ?? null);
    const status = scheduleStatus(nextDue, lead, ref);
    const sev = severityOf(status);
    if (sev) {
      attention = true;
      if (status === 'overdue') counts.inspections_overdue += 1;
      else counts.inspections_due_soon += 1;
      alerts.push({
        kind: 'inspection',
        id: `insp:${sub.id}`,
        subsystem: sub,
        system_name: sName,
        unit_name: uName,
        status,
        next_due: nextDue,
        days_remaining: nextDue ? diffDays(ref, nextDue) : null,
        lead_days: lead,
        severity: sev,
      });
    }

    if (attention) counts.subsystems_attention += 1;
  }

  // Most urgent first: by severity, then soonest due (smallest days_remaining).
  alerts.sort((a, b) => {
    const s = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    if (s !== 0) return s;
    const da = a.days_remaining ?? Number.POSITIVE_INFINITY;
    const db = b.days_remaining ?? Number.POSITIVE_INFINITY;
    return da - db;
  });

  return { alerts, counts, generated_at: ref };
}

// Re-export for callers that want the raw validity of an arbitrary due date.
export { validityFromDue };
