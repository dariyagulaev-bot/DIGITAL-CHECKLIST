import { db } from '@/data/db';
import { FormStatus, type CompletedBlock, type CompletedForm, type MeasurementRule, type TableConfig } from '@/types';
import { evaluateDeltaRule } from './measurements';

/**
 * ============================================================================
 * QUALITY LAYER — measurement history & approaching-limit TREND (Phase 1).
 * ============================================================================
 * Read-only analytics over data VERO already froze on approved בד״חים. It adds
 * NOTHING for the performer to enter and NEVER changes a historical result.
 *
 * A "measurement type" is one ±X (delta) rule on one table block, identified by
 * the STABLE key `${block_key}|${rule_id}` — a real id (Phase 0), so the same
 * measurement is tracked across בד״חים and template versions, not by text.
 *
 * The TREND is an "approaching the tolerance" signal, explicitly NOT a failure
 * prediction: it only reports that the recent values are monotonically nearing
 * the ±bound and are already close to it — while every one of them still PASSES.
 */

/** One measured value of a measurement type on a single approved בד״ח. */
export interface MeasurementSample {
  form_id: string;
  form_number: string;
  date: string; // inspection date — the time axis
  value: number; // signed difference (final − initial)
  allowed: number; // the ± tolerance bound (≥ 0)
  passed: boolean | null;
}

/** The full time-series of one measurement type (samples oldest → newest). */
export interface MeasurementSeries {
  type_key: string; // `${block_key}|${rule_id}`
  block_key: string;
  rule_id: string;
  label: string; // rule label / table title
  samples: MeasurementSample[];
}

export interface TrendOptions {
  /** How many of the most-recent samples must form the trend (default 3). */
  min_points?: number;
  /** How close to the bound the latest sample must be to flag (ratio, default 0.7). */
  near_threshold?: number;
}

export const TREND_DEFAULTS: Required<TrendOptions> = { min_points: 3, near_threshold: 0.7 };

export type TrendReason =
  | 'approaching'
  | 'insufficient_data'
  | 'no_bound'
  | 'not_near'
  | 'not_monotone'
  | 'exceeded';

export interface TrendPoint {
  date: string;
  value: number;
  ratio: number; // |value| / bound
}

export interface TrendResult {
  flagged: boolean;
  bound: number;
  latest_ratio: number | null;
  points: TrendPoint[];
  reason: TrendReason;
}

/**
 * Pure approaching-limit detector. Flags ONLY when the last `min_points` ratios
 * are non-decreasing with at least one strict rise, the latest is at/above
 * `near_threshold` of the bound, and the latest still passes (ratio ≤ 1). Never
 * predicts a future failure.
 */
export function detectApproachTrend(samples: MeasurementSample[], opts: TrendOptions = {}): TrendResult {
  const minPoints = opts.min_points ?? TREND_DEFAULTS.min_points;
  const near = opts.near_threshold ?? TREND_DEFAULTS.near_threshold;
  const usable = samples.filter((s) => Number.isFinite(s.value) && Number.isFinite(s.allowed));
  const bound = usable.length ? usable[usable.length - 1].allowed : 0;
  const points: TrendPoint[] = usable.map((s) => ({
    date: s.date,
    value: s.value,
    ratio: s.allowed > 0 ? Math.abs(s.value) / s.allowed : Math.abs(s.value) > 0 ? Infinity : 0,
  }));
  const latest = points.length ? points[points.length - 1].ratio : null;
  if (!(bound > 0)) return { flagged: false, bound, latest_ratio: latest, points, reason: 'no_bound' };
  if (usable.length < minPoints)
    return { flagged: false, bound, latest_ratio: latest, points, reason: 'insufficient_data' };
  const lastN = points.slice(-minPoints);
  const latestRatio = lastN[lastN.length - 1].ratio;
  if (latestRatio > 1) return { flagged: false, bound, latest_ratio: latestRatio, points, reason: 'exceeded' };
  let monotone = true;
  let strict = false;
  for (let i = 1; i < lastN.length; i++) {
    if (lastN[i].ratio < lastN[i - 1].ratio - 1e-9) {
      monotone = false;
      break;
    }
    if (lastN[i].ratio > lastN[i - 1].ratio + 1e-9) strict = true;
  }
  if (!monotone || !strict)
    return { flagged: false, bound, latest_ratio: latestRatio, points, reason: 'not_monotone' };
  if (latestRatio < near)
    return { flagged: false, bound, latest_ratio: latestRatio, points, reason: 'not_near' };
  return { flagged: true, bound, latest_ratio: latestRatio, points, reason: 'approaching' };
}

/** Current / previous / delta of the latest two samples (requirement §2). */
export interface MeasurementComparison {
  current: number | null;
  previous: number | null;
  delta: number | null; // current − previous
  allowed: number;
}

export function latestComparison(samples: MeasurementSample[]): MeasurementComparison {
  const n = samples.length;
  const current = n >= 1 ? samples[n - 1].value : null;
  const previous = n >= 2 ? samples[n - 2].value : null;
  const delta = current !== null && previous !== null ? current - previous : null;
  const allowed = n >= 1 ? samples[n - 1].allowed : 0;
  return { current, previous, delta, allowed };
}

// ---------------------------------------------------------------------------
// DB gathering (approved forms only; scoped)
// ---------------------------------------------------------------------------

const ruleLabel = (rule: MeasurementRule, cfg: TableConfig): string =>
  rule.label?.trim() || cfg.title?.trim() || 'מדידה';

/** Collect every measurement sample contributed by one approved form. */
function samplesFromForm(
  form: Pick<CompletedForm, 'id' | 'number' | 'date'>,
  blocks: CompletedBlock[]
): Map<string, { series: Omit<MeasurementSeries, 'samples'>; sample: MeasurementSample }[]> {
  const out = new Map<string, { series: Omit<MeasurementSeries, 'samples'>; sample: MeasurementSample }[]>();
  for (const b of blocks) {
    if (b.type !== 'table' || !b.data) continue;
    const cfg = b.config_snapshot as TableConfig;
    const rules = cfg.rules ?? [];
    if (!rules.length) continue;
    const blockKey = b.template_block_id;
    for (const rule of rules) {
      // Prefer the frozen result; fall back to a recompute from the frozen cells.
      const frozen = b.data.results?.find((r) => r.rule_id === rule.id);
      const res = frozen ?? evaluateDeltaRule(rule, b.data.cells);
      if (res.difference === null) continue; // not enough data on this form
      const typeKey = `${blockKey}|${rule.id}`;
      const entry = {
        series: { type_key: typeKey, block_key: blockKey, rule_id: rule.id, label: ruleLabel(rule, cfg) },
        sample: {
          form_id: form.id,
          form_number: form.number,
          date: form.date,
          value: res.difference,
          allowed: res.allowed,
          passed: res.passed,
        },
      };
      const arr = out.get(typeKey) ?? [];
      arr.push(entry);
      out.set(typeKey, arr);
    }
  }
  return out;
}

function buildSeries(
  forms: CompletedForm[],
  blocksByForm: Map<string, CompletedBlock[]>
): MeasurementSeries[] {
  const acc = new Map<string, MeasurementSeries>();
  // Oldest → newest by inspection date (stable tie-break on form number).
  const ordered = [...forms].sort((a, b) => (a.date + a.number).localeCompare(b.date + b.number));
  for (const form of ordered) {
    const perType = samplesFromForm(form, blocksByForm.get(form.id) ?? []);
    for (const [typeKey, entries] of perType) {
      for (const { series, sample } of entries) {
        const s = acc.get(typeKey) ?? { ...series, samples: [] };
        s.samples.push(sample);
        acc.set(typeKey, s);
      }
    }
  }
  return [...acc.values()];
}

async function approvedFormsWhere(pred: (f: CompletedForm) => boolean): Promise<MeasurementSeries[]> {
  const forms = (await db.completed_forms.where('status').equals(FormStatus.APPROVED).toArray()).filter(pred);
  if (!forms.length) return [];
  const ids = new Set(forms.map((f) => f.id));
  const allBlocks = await db.completed_blocks.where('completed_form_id').anyOf([...ids]).toArray();
  const blocksByForm = new Map<string, CompletedBlock[]>();
  for (const b of allBlocks) {
    const arr = blocksByForm.get(b.completed_form_id) ?? [];
    arr.push(b);
    blocksByForm.set(b.completed_form_id, arr);
  }
  return buildSeries(forms, blocksByForm);
}

/** Measurement series for one physical subsystem instance (maintenance flow). */
export function getSubsystemMeasurementSeries(subsystemInstanceId: string): Promise<MeasurementSeries[]> {
  return approvedFormsWhere((f) => f.subsystem_instance_id === subsystemInstanceId);
}

/** Measurement series for a flat (non-subsystem) scope: a system + optional unit. */
export function getUnitMeasurementSeries(systemId: string, unitId: string | null): Promise<MeasurementSeries[]> {
  return approvedFormsWhere(
    (f) => !f.subsystem_instance_id && f.system_id === systemId && (unitId === null || f.unit_id === unitId)
  );
}
