import { addSpan, diffDays, todayStr } from './dates';
import type {
  InstalledItem,
  InspectionSchedule,
  ItemValidity,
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
