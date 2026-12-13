import { db } from '@/data/db';
import { FormStatus, TaskResult } from '@/types';
import type { CompletedForm } from '@/types';

/**
 * ----------------------------------------------------------------------------
 * OPERATIONS / TIME STATISTICS (סטטיסטיקות זמן) — Stage 5, ADMIN-ONLY.
 *
 * Aggregate timing derived from the timestamps VERO already records on forms
 * and tasks. It is a MANAGEMENT view only:
 *   • No per-employee leaderboard and no personal timing — every number here is
 *     an aggregate across forms, never attributed to an individual performer.
 *   • Nothing is shown to the performer and no stopwatch is ever presented; the
 *     performer workflow is unchanged.
 * Pure helpers (median/percentile/duration) are separated from the DB pass so
 * they can be unit-tested without a database.
 * ----------------------------------------------------------------------------
 */

// ---------------------------------------------------------------------------
// Pure statistics
// ---------------------------------------------------------------------------

/** Milliseconds per hour. */
const MS_PER_HOUR = 3_600_000;

/**
 * Hours between two ISO timestamps, or null when either is missing/unparsable
 * or the span is negative (clock skew / out-of-order stamps are ignored rather
 * than polluting the aggregate).
 */
export function hoursBetween(fromIso?: string | null, toIso?: string | null): number | null {
  if (!fromIso || !toIso) return null;
  const a = Date.parse(fromIso);
  const b = Date.parse(toIso);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  const h = (b - a) / MS_PER_HOUR;
  return h >= 0 ? h : null;
}

/** Median of a numeric array (0 for an empty array). */
export function median(nums: number[]): number {
  if (!nums.length) return 0;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Linear-interpolated percentile (p in 0..100) of a numeric array. */
export function percentile(nums: number[], p: number): number {
  if (!nums.length) return 0;
  const s = [...nums].sort((a, b) => a - b);
  if (s.length === 1) return s[0];
  const rank = (p / 100) * (s.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  if (lo === hi) return s[lo];
  return s[lo] + (s[hi] - s[lo]) * (rank - lo);
}

export interface DurationStat {
  count: number;
  median_h: number;
  avg_h: number;
  p90_h: number;
}

/** Summarize a set of hour-durations. */
export function durationStat(hours: number[]): DurationStat {
  if (!hours.length) return { count: 0, median_h: 0, avg_h: 0, p90_h: 0 };
  const sum = hours.reduce((a, b) => a + b, 0);
  return {
    count: hours.length,
    median_h: median(hours),
    avg_h: sum / hours.length,
    p90_h: percentile(hours, 90),
  };
}

/** Human-friendly Hebrew duration from a span in hours. */
export function humanizeHours(h: number): string {
  if (h <= 0) return '—';
  if (h < 1) {
    const m = Math.round(h * 60);
    return `${m} ד׳`;
  }
  if (h < 48) {
    const whole = Math.floor(h);
    const m = Math.round((h - whole) * 60);
    return m ? `${whole} ש׳ ${m} ד׳` : `${whole} ש׳`;
  }
  const days = h / 24;
  return `${days.toFixed(days < 10 ? 1 : 0)} ימים`;
}

// ---------------------------------------------------------------------------
// DB aggregation
// ---------------------------------------------------------------------------

/** Snapshot-based filter (aligned with the admin dashboard filter). */
export interface TimeStatsFilter {
  systemId?: string;
  unitId?: string;
  rankId?: string;
  templateId?: string;
  from?: string; // inspection date >= from (YYYY-MM-DD)
  to?: string; // inspection date <= to
}

function matches(f: CompletedForm, flt?: TimeStatsFilter): boolean {
  if (!flt) return true;
  if (flt.systemId && (f.system_id ?? '') !== flt.systemId) return false;
  if (flt.unitId && (f.unit_id ?? '') !== flt.unitId) return false;
  if (flt.rankId && (f.rank_id ?? '') !== flt.rankId) return false;
  if (flt.templateId && f.template_id !== flt.templateId) return false;
  if (flt.from && f.date < flt.from) return false;
  if (flt.to && f.date > flt.to) return false;
  return true;
}

export interface TimeStats {
  /** Performer fill time: creation → submitted for approval. */
  fill: DurationStat;
  /** Approval latency: submitted → approved. */
  approval: DurationStat;
  /** Fault resolution cycle: fault reported → verified (or repaired). */
  resolution: DurationStat;
  generated_at: string;
}

/**
 * Aggregate the three timing metrics across all (optionally filtered) forms.
 * Read-only; aggregate-only (never per performer).
 */
export async function collectTimeStats(filter?: TimeStatsFilter): Promise<TimeStats> {
  const forms = (await db.completed_forms.toArray()).filter((f) => matches(f, filter));

  const fill: number[] = [];
  const approval: number[] = [];
  for (const f of forms) {
    const fillH = hoursBetween(f.created_at, f.completed_at);
    if (fillH != null) fill.push(fillH);
    const apprH = hoursBetween(f.completed_at, f.approved_at);
    if (apprH != null) approval.push(apprH);
  }

  // Fault resolution — from the tasks of the in-scope forms.
  const resolution: number[] = [];
  if (forms.length) {
    const ids = forms.map((f) => f.id);
    const tasks = await db.completed_tasks.where('completed_form_id').anyOf(ids).toArray();
    for (const t of tasks) {
      if (t.result !== TaskResult.FAULT) continue;
      const end = t.verified_at ?? t.repaired_at;
      const h = hoursBetween(t.fault_reported_at, end);
      if (h != null) resolution.push(h);
    }
  }

  return {
    fill: durationStat(fill),
    approval: durationStat(approval),
    resolution: durationStat(resolution),
    generated_at: new Date().toISOString(),
  };
}

/** Count approved forms (handy denominator for the dashboard). */
export async function approvedFormCount(): Promise<number> {
  return db.completed_forms.where('status').equals(FormStatus.APPROVED).count();
}
