import { db } from '@/data/db';
import {
  FormStatus,
  TaskResult,
  type CompletedForm,
  type CompletedTask,
  type FaultSeverity,
  type RepeatFaultRule,
} from '@/types';
import { addMonths, cmpDate, todayStr } from './dates';
import { getRepeatFaultRule } from './settings';

/**
 * ============================================================================
 * QUALITY LAYER — repeat-fault detection (תקלה חוזרת) (Phase 1).
 * ============================================================================
 * Groups a section's history by its STABLE `section_key` (Phase 0) — a REAL id,
 * never text — across approved בד״חים of the same unit/subsystem, and applies
 * the ADMIN-configurable {@link RepeatFaultRule}. Read-only: it flags a pattern
 * for attention and never alters any historical result.
 */

/** One decisive appearance of a section on an approved בד״ח. */
export interface SectionOccurrence {
  form_id: string;
  form_number: string;
  date: string; // inspection date
  result: TaskResult;
  severity?: FaultSeverity;
  comment?: string;
}

export interface RepeatFaultResult {
  flagged: boolean;
  rule: RepeatFaultRule;
  fault_count: number; // faults the rule counted
  considered: number; // denominator: faults-in-window total, or inspections-in-last-N
  /** Fault occurrences the rule counted, oldest → newest (the timeline to show). */
  timeline: SectionOccurrence[];
}

/**
 * Pure evaluation of the repeat-fault rule over one section's occurrences.
 * - 'count_in_window': ≥ threshold faults within the last `window_months`.
 * - 'count_in_last_n': ≥ threshold faults among the last `last_n` DECISIVE
 *   inspections (UNSET / documentation-only sections are ignored).
 */
export function evaluateRepeatFault(
  occurrences: SectionOccurrence[],
  rule: RepeatFaultRule,
  ref: string = todayStr()
): RepeatFaultResult {
  const ordered = [...occurrences].sort((a, b) => (a.date + a.form_number).localeCompare(b.date + b.form_number));
  const faults = ordered.filter((o) => o.result === TaskResult.FAULT);

  if (rule.mode === 'count_in_last_n') {
    const lastN = Math.max(1, rule.last_n ?? 5);
    const decisive = ordered.filter((o) => o.result === TaskResult.OK || o.result === TaskResult.FAULT);
    const window = decisive.slice(-lastN);
    const windowFaults = window.filter((o) => o.result === TaskResult.FAULT);
    return {
      flagged: windowFaults.length >= rule.threshold,
      rule,
      fault_count: windowFaults.length,
      considered: window.length,
      timeline: windowFaults,
    };
  }

  // default: count_in_window
  const months = Math.max(1, rule.window_months ?? 6);
  const cutoff = addMonths(ref, -months);
  const inWindow = faults.filter((o) => cmpDate(o.date, cutoff) >= 0);
  return {
    flagged: inWindow.length >= rule.threshold,
    rule,
    fault_count: inWindow.length,
    considered: inWindow.length,
    timeline: inWindow,
  };
}

// ---------------------------------------------------------------------------
// DB gathering
// ---------------------------------------------------------------------------

/** Scope a section's history to the same physical thing it was found on. */
export interface FaultScope {
  subsystem_instance_id?: string | null;
  system_id?: string | null;
  unit_id?: string | null;
}

function formMatchesScope(f: CompletedForm, scope: FaultScope): boolean {
  if (scope.subsystem_instance_id) return f.subsystem_instance_id === scope.subsystem_instance_id;
  if (scope.unit_id) return !f.subsystem_instance_id && f.unit_id === scope.unit_id;
  if (scope.system_id) return !f.subsystem_instance_id && f.system_id === scope.system_id;
  return true;
}

/**
 * Gather the decisive occurrences of one section (by stable `section_key`)
 * across approved בד״חים in the given scope, oldest → newest.
 */
export async function getSectionOccurrences(sectionKey: string, scope: FaultScope): Promise<SectionOccurrence[]> {
  const forms = (await db.completed_forms.where('status').equals(FormStatus.APPROVED).toArray()).filter((f) =>
    formMatchesScope(f, scope)
  );
  if (!forms.length) return [];
  const formById = new Map(forms.map((f) => [f.id, f]));
  const ids = [...formById.keys()];
  const tasks = await db.completed_tasks.where('completed_form_id').anyOf(ids).toArray();
  const occ: SectionOccurrence[] = [];
  for (const t of tasks as CompletedTask[]) {
    if (t.section_key !== sectionKey) continue;
    if (t.no_result) continue; // documentation-only sections never count
    const f = formById.get(t.completed_form_id);
    if (!f) continue;
    occ.push({
      form_id: f.id,
      form_number: f.number,
      date: f.date,
      result: t.result,
      severity: t.fault_severity,
      comment: t.comment || undefined,
    });
  }
  return occ.sort((a, b) => (a.date + a.form_number).localeCompare(b.date + b.form_number));
}

/** Convenience: gather + evaluate with the admin-configured rule. */
export async function detectRepeatFault(
  sectionKey: string,
  scope: FaultScope,
  ref: string = todayStr()
): Promise<RepeatFaultResult> {
  const [occ, rule] = await Promise.all([getSectionOccurrences(sectionKey, scope), getRepeatFaultRule()]);
  return evaluateRepeatFault(occ, rule, ref);
}

/** A section flagged as a repeat fault, with a human label for display. */
export interface FlaggedRepeatSection {
  section_key: string;
  part_name: string;
  result: RepeatFaultResult;
}

/**
 * Scan every section in a scope and return the ones the rule flags as repeat
 * faults, each with the latest part name, worst-first (by fault_count). One DB
 * pass; read-only. Used by the quality insights panel and (later) dashboards.
 */
export async function getFlaggedRepeatFaults(scope: FaultScope, ref: string = todayStr()): Promise<FlaggedRepeatSection[]> {
  const forms = (await db.completed_forms.where('status').equals(FormStatus.APPROVED).toArray()).filter((f) =>
    formMatchesScope(f, scope)
  );
  if (!forms.length) return [];
  const formById = new Map(forms.map((f) => [f.id, f]));
  const tasks = await db.completed_tasks.where('completed_form_id').anyOf([...formById.keys()]).toArray();
  const rule = await getRepeatFaultRule();

  const bySection = new Map<string, { part_name: string; latest: string; occ: SectionOccurrence[] }>();
  for (const t of tasks as CompletedTask[]) {
    if (!t.section_key || t.no_result) continue;
    const f = formById.get(t.completed_form_id);
    if (!f) continue;
    const g = bySection.get(t.section_key) ?? { part_name: t.part_name_snapshot, latest: '', occ: [] };
    g.occ.push({
      form_id: f.id,
      form_number: f.number,
      date: f.date,
      result: t.result,
      severity: t.fault_severity,
      comment: t.comment || undefined,
    });
    // Keep the part name from the most recent appearance.
    if (f.date >= g.latest) {
      g.latest = f.date;
      g.part_name = t.part_name_snapshot;
    }
    bySection.set(t.section_key, g);
  }

  const flagged: FlaggedRepeatSection[] = [];
  for (const [section_key, g] of bySection) {
    const result = evaluateRepeatFault(g.occ, rule, ref);
    if (result.flagged) flagged.push({ section_key, part_name: g.part_name, result });
  }
  return flagged.sort((a, b) => b.result.fault_count - a.result.fault_count);
}
