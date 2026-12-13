import { addSpan, diffDays, todayStr } from './dates';
import type {
  InstalledItem,
  InspectionSchedule,
  ItemValidity,
  LifeCondition,
  OverduePolicy,
  ReplacementAnchor,
  ScheduleStatus,
  TimeSpan,
  TrackedItemConfig,
} from '@/types';

/**
 * Stable key tying persistent installed items to a tracked_item requirement.
 * Prefers the requirement's own `req_id` (survives publishing, which drops
 * block ids), falling back to the block id for legacy/test blocks.
 */
export function requirementKey(
  blockId: string,
  cfg: Pick<TrackedItemConfig, 'req_id'> | undefined | null
): string {
  return cfg?.req_id ?? blockId;
}

/**
 * Pure, offline maintenance-lifecycle calculations — the single source of truth
 * for replacement dates, item validity, inspection next-due and status. No DB,
 * no network: everything derives from local dates, so it is trivially testable
 * and identical on every device. These mirror the certification-validity model
 * ({@link certStatus}) and the calibration warn/block policy, by design.
 */

const TIME_UNIT_LABEL: Record<TimeSpan['unit'], [one: string, many: string]> = {
  days: ['יום', 'ימים'],
  months: ['חודש', 'חודשים'],
  years: ['שנה', 'שנים'],
};

/** "6 חודשים" / "5 שנים" — human label for a flexible span. */
export function spanLabel(span: TimeSpan | null | undefined): string {
  if (!span || span.value <= 0) return 'ללא';
  const [one, many] = TIME_UNIT_LABEL[span.unit];
  return `${span.value} ${span.value === 1 ? one : many}`;
}

/** The real-world date a replacement cycle counts from, per the anchor. */
export function anchorDate(
  item: Pick<InstalledItem, 'install_date' | 'manufacture_date' | 'in_service_date'>,
  anchor: ReplacementAnchor = 'install'
): string | undefined {
  if (anchor === 'manufacture') return item.manufacture_date;
  if (anchor === 'in_service') return item.in_service_date;
  return item.install_date;
}

/**
 * Compute an item's replacement/expiry due date (ISO). Prefers the replacement
 * cycle applied to its anchor date; falls back to an explicit expiry date. Null
 * when neither is known (validity will be 'unknown').
 */
export function computeReplacementDue(
  item: Pick<
    InstalledItem,
    'install_date' | 'manufacture_date' | 'in_service_date' | 'expiry_date' | 'replacement_cycle' | 'replacement_anchor'
  >
): string | null {
  const cycle = item.replacement_cycle;
  if (cycle && cycle.value > 0) {
    const base = anchorDate(item, item.replacement_anchor);
    if (base) return addSpan(base, cycle);
  }
  return item.expiry_date ?? null;
}

/**
 * Validity of a dated obligation relative to a reference date, with a lead
 * window: overdue (past) · due_today · approaching (within lead) · valid ·
 * unknown (no date). This is DISTINCT from a בד״ח pass/fail.
 */
export function validityFromDue(
  due: string | null | undefined,
  leadDays = 30,
  ref: string = todayStr()
): ItemValidity {
  if (!due) return 'unknown';
  const d = diffDays(ref, due);
  if (d < 0) return 'overdue';
  if (d === 0) return 'due_today';
  if (d <= Math.max(0, leadDays)) return 'approaching';
  return 'valid';
}

/** Validity of a specific installed item (uses its stored/!computed due date). */
export function itemValidity(
  item: Pick<
    InstalledItem,
    | 'install_date'
    | 'manufacture_date'
    | 'in_service_date'
    | 'expiry_date'
    | 'replacement_cycle'
    | 'replacement_anchor'
    | 'replacement_due'
  >,
  leadDays = 30,
  ref: string = todayStr()
): ItemValidity {
  const due = item.replacement_due ?? computeReplacementDue(item);
  return validityFromDue(due, leadDays, ref);
}

/** An item past its replacement date (strictly overdue — not merely due today). */
export function isItemOverdue(v: ItemValidity): boolean {
  return v === 'overdue';
}

/**
 * Whether an overdue item must BLOCK closing the section (policy='block' + past
 * due). 'warn' never blocks — it only surfaces a warning. Mirrors the existing
 * calibration warn/block policy; an item being overdue never auto-disables the
 * whole system unless the policy says so.
 */
export function itemBlocksClose(v: ItemValidity, policy: OverduePolicy): boolean {
  return policy === 'block' && isItemOverdue(v);
}

/**
 * Next inspection due date = last APPROVED inspection date + the schedule's
 * frequency. Null when there is no cadence or no prior inspection.
 */
export function computeNextInspection(
  lastApprovedDate: string | null | undefined,
  schedule: Pick<InspectionSchedule, 'frequency'> | null | undefined
): string | null {
  const freq = schedule?.frequency;
  if (!lastApprovedDate || !freq || freq.value <= 0) return null;
  return addSpan(lastApprovedDate, freq);
}

/** Inspection status for a subsystem from its next-due date + schedule lead. */
export function scheduleStatus(
  nextDue: string | null | undefined,
  leadDays = 30,
  ref: string = todayStr()
): ScheduleStatus {
  if (!nextDue) return 'none';
  const v = validityFromDue(nextDue, leadDays, ref);
  return v === 'unknown' ? 'none' : v;
}

// ---- Hebrew labels ---------------------------------------------------------

export function itemValidityLabel(v: ItemValidity): string {
  switch (v) {
    case 'valid':
      return 'בתוקף';
    case 'approaching':
      return 'מתקרב להחלפה';
    case 'due_today':
      return 'החלפה היום';
    case 'overdue':
      return 'עבר מועד החלפה';
    default:
      return 'לא ידוע';
  }
}

// ---------------------------------------------------------------------------
// Component LIFE conditions (Phase 2) — multiple limits, "earliest wins"
// ---------------------------------------------------------------------------

/** Status of ONE life condition relative to a reference date. */
export interface LifeStatus {
  condition: LifeCondition;
  label: string;
  unit_label: string; // 'ימים' for time; the counter's unit otherwise
  limit: number | null; // days (time) or max count (counters)
  used: number | null;
  remaining: number | null;
  percent: number | null; // used / limit (0..>1); null when unknown
  validity: ItemValidity;
  due_date?: string | null; // time conditions only
}

/** Combined life status of an item across all its conditions. */
export interface ItemLifeStatus {
  statuses: LifeStatus[];
  limiting: LifeStatus | null; // the governing (earliest / most-used) condition
  overall: ItemValidity;
}

type LifeSource = Pick<
  InstalledItem,
  'install_date' | 'manufacture_date' | 'in_service_date' | 'replacement_cycle' | 'replacement_anchor' | 'life_conditions' | 'counter_baseline' | 'counter_current'
> & { alert_lead_days?: number };

/**
 * Normalize an item (or a requirement config) into the full set of life
 * conditions: the legacy date cycle becomes an implicit 'time' condition, plus
 * any explicit counter conditions. Keeps full backward compatibility — an item
 * with only a replacement_cycle behaves exactly as before.
 */
export function normalizeLifeConditions(src: LifeSource): LifeCondition[] {
  const out: LifeCondition[] = [];
  const cycle = src.replacement_cycle;
  if (cycle && cycle.value > 0) {
    out.push({
      id: 'time',
      kind: 'time',
      cycle,
      anchor: src.replacement_anchor ?? 'install',
      lead: src.alert_lead_days,
    });
  }
  for (const c of src.life_conditions ?? []) {
    if (c.kind === 'time') {
      if (c.cycle && c.cycle.value > 0) out.push(c);
    } else if (c.limit && c.limit > 0) {
      out.push(c);
    }
  }
  return out;
}

const COUNTER_LABEL: Record<Exclude<LifeCondition['kind'], 'time'>, [label: string, unit: string]> = {
  hours: ['שעות הפעלה', 'שעות'],
  cycles: ['מחזורים', 'מחזורים'],
  custom: ['מונה', ''],
};

function lifeConditionStatus(cond: LifeCondition, item: LifeSource, ref: string): LifeStatus {
  if (cond.kind === 'time') {
    const anchor = cond.anchor ?? item.replacement_anchor ?? 'install';
    const base = anchorDate(item, anchor);
    const label = cond.label || 'תוקף (זמן)';
    if (!base || !cond.cycle || cond.cycle.value <= 0) {
      return { condition: cond, label, unit_label: 'ימים', limit: null, used: null, remaining: null, percent: null, validity: 'unknown', due_date: null };
    }
    const due = addSpan(base, cond.cycle);
    const totalDays = diffDays(base, due);
    const usedDays = Math.max(0, diffDays(base, ref));
    const remainingDays = diffDays(ref, due);
    const lead = cond.lead ?? 30;
    const percent = totalDays > 0 ? usedDays / totalDays : null;
    return {
      condition: cond,
      label,
      unit_label: 'ימים',
      limit: totalDays,
      used: Math.min(usedDays, totalDays),
      remaining: remainingDays,
      percent,
      validity: validityFromDue(due, lead, ref),
      due_date: due,
    };
  }
  const [defLabel, defUnit] = COUNTER_LABEL[cond.kind];
  const label = cond.label || defLabel;
  const unit = cond.unit_label || defUnit;
  const limit = cond.limit ?? null;
  const baseline = item.counter_baseline?.[cond.id] ?? 0;
  const current = item.counter_current?.[cond.id];
  if (limit === null || limit <= 0 || current === undefined || current === null) {
    return { condition: cond, label, unit_label: unit, limit, used: null, remaining: null, percent: null, validity: 'unknown' };
  }
  const used = Math.max(0, current - baseline);
  const remaining = limit - used;
  const percent = used / limit;
  const lead = cond.lead ?? 0;
  const validity: ItemValidity = used >= limit ? 'overdue' : lead > 0 && remaining <= lead ? 'approaching' : 'valid';
  return { condition: cond, label, unit_label: unit, limit, used, remaining, percent, validity };
}

const LIFE_SEVERITY: Record<ItemValidity, number> = { overdue: 4, due_today: 3, approaching: 2, valid: 1, unknown: 0 };

/**
 * Full life status of an item across every condition, and the LIMITING one —
 * the condition that governs replacement ("earliest wins"): highest severity,
 * then highest percent used. `overall` is the limiting condition's validity.
 */
export function itemLifeStatus(item: LifeSource, ref: string = todayStr()): ItemLifeStatus {
  const statuses = normalizeLifeConditions(item).map((c) => lifeConditionStatus(c, item, ref));
  let limiting: LifeStatus | null = null;
  for (const s of statuses) {
    if (!limiting) {
      limiting = s;
      continue;
    }
    const a = LIFE_SEVERITY[s.validity];
    const b = LIFE_SEVERITY[limiting.validity];
    if (a > b || (a === b && (s.percent ?? -1) > (limiting.percent ?? -1))) limiting = s;
  }
  return { statuses, limiting, overall: limiting?.validity ?? 'unknown' };
}

export function scheduleStatusLabel(s: ScheduleStatus): string {
  switch (s) {
    case 'valid':
      return 'בתוקף';
    case 'approaching':
      return 'בדיקה מתקרבת';
    case 'due_today':
      return 'בדיקה נדרשת היום';
    case 'overdue':
      return 'בדיקה באיחור';
    default:
      return 'ללא תדירות';
  }
}
