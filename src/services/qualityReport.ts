import { db } from '@/data/db';
import { dots, todayStr } from './dates';
import { listAllForms, getFormTasks } from './forms';
import { listTasks, isOverdue } from './treatmentTasks';
import { getFlaggedRepeatFaults } from './repeatFaults';
import { collectMaintenanceOverview } from './maintenanceDashboard';
import { itemValidityLabel, scheduleStatusLabel } from './maintenance';
import { isResolvedFault } from '@/exports/labels';
import { FormStatus, TaskResult, faultSeverityLabel, treatmentTaskStatusLabel } from '@/types';
import type { CompletedForm, CompletedTask, FaultSeverity } from '@/types';

/**
 * ----------------------------------------------------------------------------
 * QUALITY REPORTS (דוחות איכות) — Stage 5+. Turns any quality CATEGORY into a
 * polished, printable PDF. It only READS and composes the existing collectors
 * (forms, treatment tasks, repeat faults, maintenance alerts) into a neutral,
 * render-agnostic structure; the A4 document component draws it and the shared
 * elementToPdf() produces the file. No data is changed.
 * ----------------------------------------------------------------------------
 */

export type ReportKind =
  | 'systems_with_faults'
  | 'severe_open'
  | 'resolved_faults'
  | 'repeat_faults'
  | 'inspections_done'
  | 'clean_systems'
  | 'overdue_tasks'
  | 'overdue_inspections'
  | 'upcoming_inspections'
  | 'component_life';

export const REPORT_KINDS: { kind: ReportKind; label: string; desc: string }[] = [
  { kind: 'systems_with_faults', label: 'מערכות עם תקלות', desc: 'כל התקלות, מקובצות לפי מערכת, עם פירוט לכל ממצא' },
  { kind: 'severe_open', label: 'תקלות משביתות פתוחות', desc: 'תקלות משביתות שטרם טופלו ואומתו' },
  { kind: 'resolved_faults', label: 'תקלות שטופלו ואומתו', desc: 'סגירת מעגל — תקלות שטופלו ואומתו בתקופה' },
  { kind: 'repeat_faults', label: 'תקלות חוזרות', desc: 'מקטעים שחוזרים ונכשלים לפי כלל התקלה החוזרת' },
  { kind: 'inspections_done', label: 'מערכות שעברו דרג', desc: 'בד״חים שהושלמו בתקופה — מקובצים לפי מערכת ודרג' },
  { kind: 'clean_systems', label: 'מערכות תקינות (ללא תקלות)', desc: 'בד״חים שהושלמו ללא אף תקלה' },
  { kind: 'overdue_tasks', label: 'משימות טיפול באיחור', desc: 'משימות טיפול שעברו את תאריך היעד' },
  { kind: 'overdue_inspections', label: 'בדיקות באיחור', desc: 'תתי־מערכת שבדיקתן עברה את מועדה' },
  { kind: 'upcoming_inspections', label: 'בדיקות מתקרבות למועד', desc: 'בדיקות שמועדן מתקרב (טרם עברו את הזמן)' },
  { kind: 'component_life', label: 'רכיבים בחריגת/סוף חיים', desc: 'רכיבים בחריגה או מתקרבים לסוף חייהם' },
];

export function reportKindLabel(kind: ReportKind): string {
  return REPORT_KINDS.find((r) => r.kind === kind)?.label ?? 'דוח איכות';
}

export type ReportStatusFilter = 'open' | 'resolved';

export interface ReportFilter {
  systemId?: string;
  rankId?: string;
  severity?: FaultSeverity; // 'light' | 'medium' | 'severe'
  status?: ReportStatusFilter; // fault status cut
  from?: string; // date >= from (YYYY-MM-DD)
  to?: string; // date <= to
}

/** Which optional filters are meaningful for a given report category. */
export function filterCapabilities(kind: ReportKind): {
  system: boolean;
  rank: boolean;
  severity: boolean;
  status: boolean;
  dates: boolean;
} {
  switch (kind) {
    case 'systems_with_faults':
      return { system: true, rank: true, severity: true, status: true, dates: true };
    case 'resolved_faults':
      // status is fixed (resolved); severity is still a useful cut.
      return { system: true, rank: true, severity: true, status: false, dates: true };
    case 'severe_open':
      // severity + status are fixed by the category itself.
      return { system: true, rank: true, severity: false, status: false, dates: true };
    case 'inspections_done':
    case 'clean_systems':
      // inspection (בד״ח) based — filter by system, rank and date.
      return { system: true, rank: true, severity: false, status: false, dates: true };
    case 'overdue_tasks':
    case 'overdue_inspections':
    case 'upcoming_inspections':
    case 'component_life':
      return { system: true, rank: false, severity: false, status: false, dates: true };
    case 'repeat_faults':
      return { system: true, rank: false, severity: false, status: false, dates: false };
  }
}

/** Drop filter fields that don't apply to the chosen category, so the report
 * and its "active filters" line never claim a cut that wasn't actually made. */
function effectiveFilter(kind: ReportKind, flt: ReportFilter): ReportFilter {
  const cap = filterCapabilities(kind);
  return {
    systemId: cap.system ? flt.systemId : undefined,
    rankId: cap.rank ? flt.rankId : undefined,
    severity: cap.severity ? flt.severity : undefined,
    status: cap.status ? flt.status : undefined,
    from: cap.dates ? flt.from : undefined,
    to: cap.dates ? flt.to : undefined,
  };
}

function inDateRange(d: string | null | undefined, flt: ReportFilter): boolean {
  if (!flt.from && !flt.to) return true;
  if (!d) return false; // a date filter is set but this row has no date
  if (flt.from && d < flt.from) return false;
  if (flt.to && d > flt.to) return false;
  return true;
}

export type RowTone = 'neutral' | 'info' | 'warn' | 'fault' | 'ok';

export interface ReportBadge {
  text: string;
  tone: RowTone;
}
export interface ReportRow {
  primary: string;
  secondary?: string;
  badges?: ReportBadge[];
  date?: string; // already formatted (dd.mm.yyyy)
}
export interface ReportGroup {
  heading: string;
  meta?: string;
  rows: ReportRow[];
}
export interface ReportSummaryStat {
  label: string;
  value: number | string;
  tone: RowTone;
}
export interface QualityReport {
  kind: ReportKind;
  title: string;
  subtitle: string;
  range_label: string;
  filters_label?: string; // active non-date filters, e.g. "מערכת: מיזוג · חומרה: משביתה"
  generated_at: string;
  summary: ReportSummaryStat[];
  groups: ReportGroup[];
  total_rows: number;
}

function matches(f: CompletedForm, flt: ReportFilter): boolean {
  if (flt.systemId && (f.system_id ?? '') !== flt.systemId) return false;
  if (flt.rankId && (f.rank_id ?? '') !== flt.rankId) return false;
  if (!inDateRange(f.date, flt)) return false;
  return true;
}

function sevTone(sev: string | undefined): RowTone {
  return sev === 'severe' ? 'fault' : sev === 'medium' ? 'warn' : 'info';
}

function rangeLabel(flt: ReportFilter): string {
  if (flt.from && flt.to) {
    return flt.from === flt.to ? dots(flt.from) : `${dots(flt.from)} – ${dots(flt.to)}`;
  }
  if (flt.from) return `מ־${dots(flt.from)}`;
  if (flt.to) return `עד ${dots(flt.to)}`;
  return 'כל התקופה';
}

/** Human-readable summary of the active NON-date filters, for the PDF header. */
async function filtersLabel(flt: ReportFilter): Promise<string | undefined> {
  const parts: string[] = [];
  if (flt.systemId) {
    const name = (await reportSystemsOptions()).find((s) => s.id === flt.systemId)?.name;
    parts.push(`מערכת: ${name ?? flt.systemId}`);
  }
  if (flt.rankId) {
    const name = (await reportRanksOptions()).find((r) => r.id === flt.rankId)?.name;
    parts.push(`דרג: ${name ?? flt.rankId}`);
  }
  if (flt.severity) parts.push(`חומרה: ${faultSeverityLabel(flt.severity)}`);
  if (flt.status) parts.push(`סטטוס: ${flt.status === 'open' ? 'פתוחות' : 'טופלו ואומתו'}`);
  return parts.length ? parts.join(' · ') : undefined;
}

/** The approved forms in scope, with their tasks, as a flat list. */
async function faultTasksInScope(
  flt: ReportFilter,
  onlyOpen: boolean,
  onlySevere: boolean,
): Promise<{ form: CompletedForm; task: CompletedTask }[]> {
  const forms = (await listAllForms()).filter(
    (f) => f.status === FormStatus.APPROVED && matches(f, flt),
  );
  const out: { form: CompletedForm; task: CompletedTask }[] = [];
  for (const form of forms) {
    const tasks = await getFormTasks(form.id);
    for (const task of tasks) {
      if (task.result !== TaskResult.FAULT || task.no_result) continue;
      if (onlySevere && task.fault_severity !== 'severe') continue;
      if (onlyOpen && isResolvedFault(task)) continue;
      // Composable filters (applied on top of the category's own rules).
      if (flt.severity && task.fault_severity !== flt.severity) continue;
      if (flt.status === 'open' && isResolvedFault(task)) continue;
      if (flt.status === 'resolved' && !isResolvedFault(task)) continue;
      out.push({ form, task });
    }
  }
  return out;
}

function faultStatusBadge(task: CompletedTask): ReportBadge {
  if (isResolvedFault(task)) return { text: 'טופל ואומת', tone: 'ok' };
  if (task.repair_reported) return { text: 'בטיפול', tone: 'warn' };
  if (task.returned_for_fix || task.transferred_for_treatment)
    return { text: 'הועבר לטיפול', tone: 'warn' };
  return { text: 'פתוח', tone: 'fault' };
}

/** Group fault tasks by system into report groups. */
function groupFaultsBySystem(
  rows: { form: CompletedForm; task: CompletedTask }[],
): ReportGroup[] {
  const bySystem = new Map<string, { name: string; rows: ReportRow[] }>();
  for (const { form, task } of rows) {
    const key = form.system_id ?? '—';
    const g = bySystem.get(key) ?? { name: form.system_name_snapshot || 'ללא מערכת', rows: [] };
    g.rows.push({
      primary: task.part_name_snapshot,
      secondary:
        [form.unit_name_snapshot, form.rank_name_snapshot, task.comment]
          .filter(Boolean)
          .join(' · ') + (form.number ? ` · בד״ח ${form.number}` : ''),
      date: dots(form.date),
      badges: [
        // Only show a severity chip when a real severity was set — never "—".
        ...(task.fault_severity
          ? [{ text: faultSeverityLabel(task.fault_severity), tone: sevTone(task.fault_severity) }]
          : []),
        faultStatusBadge(task),
      ],
    });
    bySystem.set(key, g);
  }
  return [...bySystem.values()]
    .sort((a, b) => b.rows.length - a.rows.length)
    .map((g) => ({ heading: g.name, meta: `${g.rows.length} ממצאים`, rows: g.rows }));
}

export async function buildQualityReport(
  kind: ReportKind,
  rawFilter: ReportFilter = {},
  ref: string = todayStr(),
): Promise<QualityReport> {
  const filter = effectiveFilter(kind, rawFilter);
  const base = {
    kind,
    title: reportKindLabel(kind),
    range_label: rangeLabel(filter),
    filters_label: await filtersLabel(filter),
    generated_at: dots(new Date().toISOString()),
  };

  if (kind === 'systems_with_faults' || kind === 'severe_open') {
    const severe = kind === 'severe_open';
    const rows = await faultTasksInScope(filter, severe, severe);
    const groups = groupFaultsBySystem(rows);
    const open = rows.filter((r) => !isResolvedFault(r.task)).length;
    return {
      ...base,
      subtitle: severe
        ? 'תקלות משביתות פתוחות, מקובצות לפי מערכת'
        : 'כל התקלות בתקופה, מקובצות לפי מערכת',
      summary: [
        { label: 'סה״כ תקלות', value: rows.length, tone: 'neutral' },
        { label: 'מערכות מושפעות', value: groups.length, tone: 'info' },
        { label: 'פתוחות', value: open, tone: open ? 'fault' : 'ok' },
      ],
      groups,
      total_rows: rows.length,
    };
  }

  if (kind === 'resolved_faults') {
    const rows = (await faultTasksInScope(filter, false, false)).filter((r) =>
      isResolvedFault(r.task),
    );
    const groups = groupFaultsBySystem(rows);
    return {
      ...base,
      subtitle: 'תקלות שטופלו ואומתו בתקופה, מקובצות לפי מערכת',
      summary: [
        { label: 'תקלות שנסגרו', value: rows.length, tone: rows.length ? 'ok' : 'neutral' },
        { label: 'מערכות', value: groups.length, tone: 'info' },
      ],
      groups,
      total_rows: rows.length,
    };
  }

  if (kind === 'inspections_done' || kind === 'clean_systems') {
    const onlyClean = kind === 'clean_systems';
    const forms = (await listAllForms()).filter(
      (f) => f.status === FormStatus.APPROVED && matches(f, filter),
    );
    const bySystem = new Map<string, { name: string; rows: ReportRow[] }>();
    let total = 0;
    let clean = 0;
    for (const form of forms) {
      const tasks = await getFormTasks(form.id);
      const faults = tasks.filter((t) => t.result === TaskResult.FAULT && !t.no_result).length;
      const isClean = faults === 0;
      if (onlyClean && !isClean) continue;
      total += 1;
      if (isClean) clean += 1;
      const key = form.system_id ?? '—';
      const g = bySystem.get(key) ?? { name: form.system_name_snapshot || 'ללא מערכת', rows: [] };
      g.rows.push({
        primary: `דרג ${form.rank_name_snapshot || '—'}${form.number ? ` · בד״ח ${form.number}` : ''}`,
        secondary: form.unit_name_snapshot || undefined,
        date: dots(form.date),
        badges: [
          isClean
            ? { text: 'ללא תקלות', tone: 'ok' }
            : { text: `${faults} תקלות`, tone: 'fault' },
        ],
      });
      bySystem.set(key, g);
    }
    const groups = [...bySystem.values()]
      .sort((a, b) => b.rows.length - a.rows.length)
      .map((g) => ({ heading: g.name, meta: `${g.rows.length} בד״חים`, rows: g.rows }));
    return {
      ...base,
      subtitle: onlyClean
        ? 'בד״חים שהושלמו ללא אף תקלה, מקובצים לפי מערכת'
        : 'בד״חים שהושלמו בתקופה, מקובצים לפי מערכת ודרג',
      summary: onlyClean
        ? [
            { label: 'בד״חים תקינים', value: total, tone: total ? 'ok' : 'neutral' },
            { label: 'מערכות', value: groups.length, tone: 'info' },
          ]
        : [
            { label: 'בד״חים שהושלמו', value: total, tone: 'neutral' },
            { label: 'מערכות', value: groups.length, tone: 'info' },
            { label: 'ללא תקלות', value: clean, tone: clean ? 'ok' : 'neutral' },
          ],
      groups,
      total_rows: total,
    };
  }

  if (kind === 'upcoming_inspections') {
    const overview = await collectMaintenanceOverview({ ref, systemId: filter.systemId });
    const alerts = overview.alerts.filter(
      (a) =>
        a.kind === 'inspection' &&
        a.severity !== 'overdue' &&
        inDateRange(a.next_due ?? null, filter),
    );
    const bySystem = new Map<string, ReportRow[]>();
    for (const a of alerts) {
      if (a.kind !== 'inspection') continue;
      const rows = bySystem.get(a.system_name) ?? [];
      const soon = a.days_remaining != null && a.days_remaining >= 0;
      rows.push({
        primary: a.subsystem.name,
        secondary: a.unit_name ? `יחידה: ${a.unit_name}` : undefined,
        date: a.next_due ? `מועד: ${dots(a.next_due)}` : undefined,
        badges: [
          { text: scheduleStatusLabel(a.status), tone: a.severity === 'due_today' ? 'warn' : 'info' },
          ...(soon ? [{ text: `בעוד ${a.days_remaining} ימים`, tone: 'neutral' as RowTone }] : []),
        ],
      });
      bySystem.set(a.system_name, rows);
    }
    const groups = [...bySystem.entries()].map(([name, rows]) => ({
      heading: name,
      meta: `${rows.length} תתי־מערכת`,
      rows,
    }));
    return {
      ...base,
      subtitle: 'בדיקות שמועדן מתקרב וטרם עבר',
      summary: [
        { label: 'בדיקות מתקרבות', value: alerts.length, tone: alerts.length ? 'warn' : 'ok' },
        { label: 'מערכות', value: groups.length, tone: 'info' },
      ],
      groups,
      total_rows: alerts.length,
    };
  }

  if (kind === 'overdue_tasks') {
    const tasks = (await listTasks()).filter(
      (t) =>
        t.status !== 'closed' &&
        isOverdue(t, ref) &&
        (!filter.systemId || t.system_id === filter.systemId) &&
        inDateRange(t.target_date ?? null, filter),
    );
    const bySystem = new Map<string, { name: string; rows: ReportRow[] }>();
    for (const t of tasks) {
      const key = t.system_id ?? '—';
      const g = bySystem.get(key) ?? { name: t.system_name || 'ללא מערכת', rows: [] };
      g.rows.push({
        primary: t.part_name || t.description || 'משימת טיפול',
        secondary: [t.unit_name, t.owner_name ? `אחראי: ${t.owner_name}` : 'ללא אחראי']
          .filter(Boolean)
          .join(' · '),
        date: t.target_date ? `יעד: ${dots(t.target_date)}` : undefined,
        badges: [
          { text: treatmentTaskStatusLabel(t.status), tone: 'warn' },
          { text: 'באיחור', tone: 'fault' },
        ],
      });
      bySystem.set(key, g);
    }
    const groups = [...bySystem.values()].map((g) => ({
      heading: g.name,
      meta: `${g.rows.length} משימות`,
      rows: g.rows,
    }));
    return {
      ...base,
      subtitle: 'משימות טיפול שעברו את תאריך היעד',
      summary: [
        { label: 'משימות באיחור', value: tasks.length, tone: tasks.length ? 'fault' : 'ok' },
        { label: 'מערכות', value: groups.length, tone: 'info' },
      ],
      groups,
      total_rows: tasks.length,
    };
  }

  if (kind === 'overdue_inspections') {
    const overview = await collectMaintenanceOverview({ ref, systemId: filter.systemId });
    const alerts = overview.alerts.filter(
      (a) =>
        a.kind === 'inspection' &&
        a.severity === 'overdue' &&
        inDateRange(a.next_due ?? null, filter),
    );
    const bySystem = new Map<string, ReportRow[]>();
    for (const a of alerts) {
      if (a.kind !== 'inspection') continue;
      const rows = bySystem.get(a.system_name) ?? [];
      rows.push({
        primary: a.subsystem.name,
        secondary: a.unit_name ? `יחידה: ${a.unit_name}` : undefined,
        date: a.next_due ? `מועד: ${dots(a.next_due)}` : undefined,
        badges: [
          { text: scheduleStatusLabel(a.status), tone: 'fault' },
          ...(a.days_remaining != null && a.days_remaining < 0
            ? [{ text: `${Math.abs(a.days_remaining)} ימי איחור`, tone: 'fault' as RowTone }]
            : []),
        ],
      });
      bySystem.set(a.system_name, rows);
    }
    const groups = [...bySystem.entries()].map(([name, rows]) => ({
      heading: name,
      meta: `${rows.length} תתי־מערכת`,
      rows,
    }));
    return {
      ...base,
      subtitle: 'תתי־מערכת שבדיקתן עברה את מועדה',
      summary: [
        { label: 'בדיקות באיחור', value: alerts.length, tone: alerts.length ? 'fault' : 'ok' },
        { label: 'מערכות', value: groups.length, tone: 'info' },
      ],
      groups,
      total_rows: alerts.length,
    };
  }

  if (kind === 'component_life') {
    const overview = await collectMaintenanceOverview({ ref, systemId: filter.systemId });
    const alerts = overview.alerts.filter(
      (a) => a.kind === 'item' && inDateRange(a.due_date ?? null, filter),
    );
    const order: Record<string, number> = { overdue: 0, due_today: 1, approaching: 2 };
    const bySystem = new Map<string, ReportRow[]>();
    for (const a of alerts) {
      if (a.kind !== 'item') continue;
      const rows = bySystem.get(a.system_name) ?? [];
      const tone: RowTone = a.severity === 'overdue' ? 'fault' : 'warn';
      rows.push({
        primary: a.requirement_name + (a.item.serial_number ? ` · מס״ד ${a.item.serial_number}` : ''),
        secondary: [a.subsystem.name, a.unit_name].filter(Boolean).join(' · '),
        date: a.due_date ? `עד: ${dots(a.due_date)}` : undefined,
        badges: [{ text: itemValidityLabel(a.validity), tone }],
      });
      bySystem.set(a.system_name, rows);
    }
    const overdue = alerts.filter((a) => a.severity === 'overdue').length;
    const groups = [...bySystem.entries()].map(([name, rows]) => ({
      heading: name,
      meta: `${rows.length} רכיבים`,
      rows: rows.sort(
        (x, y) =>
          (order[x.badges?.[0]?.tone === 'fault' ? 'overdue' : 'approaching'] ?? 9) -
          (order[y.badges?.[0]?.tone === 'fault' ? 'overdue' : 'approaching'] ?? 9),
      ),
    }));
    return {
      ...base,
      subtitle: 'רכיבים בחריגת חיים או מתקרבים לסוף חייהם',
      summary: [
        { label: 'בחריגה', value: overdue, tone: overdue ? 'fault' : 'ok' },
        { label: 'מתקרבים', value: alerts.length - overdue, tone: 'warn' },
        { label: 'סה״כ', value: alerts.length, tone: 'neutral' },
      ],
      groups,
      total_rows: alerts.length,
    };
  }

  // repeat_faults
  const scope = filter.systemId ? { system_id: filter.systemId } : {};
  const flagged = await getFlaggedRepeatFaults(scope, ref);
  const rows: ReportRow[] = flagged.map((f) => ({
    primary: f.part_name,
    secondary: `${f.result.fault_count} תקלות מתוך ${f.result.considered} שנבדקו`,
    badges: [{ text: 'תקלה חוזרת', tone: 'fault' }],
  }));
  return {
    ...base,
    subtitle: 'מקטעים שחוזרים ונכשלים לפי כלל התקלה החוזרת',
    summary: [{ label: 'מקטעים', value: flagged.length, tone: flagged.length ? 'fault' : 'ok' }],
    groups: rows.length ? [{ heading: 'מקטעים בתקלה חוזרת', rows }] : [],
    total_rows: rows.length,
  };
}

/** List systems that appear on approved forms (for the report filter dropdown). */
export async function reportSystemsOptions(): Promise<{ id: string; name: string }[]> {
  const forms = await db.completed_forms.where('status').equals(FormStatus.APPROVED).toArray();
  const m = new Map<string, string>();
  for (const f of forms) if (f.system_id) m.set(f.system_id, f.system_name_snapshot);
  return [...m.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

/** List inspection ranks (דרגים) that appear on approved forms (filter dropdown). */
export async function reportRanksOptions(): Promise<{ id: string; name: string }[]> {
  const forms = await db.completed_forms.where('status').equals(FormStatus.APPROVED).toArray();
  const m = new Map<string, string>();
  for (const f of forms) if (f.rank_id) m.set(f.rank_id, f.rank_name_snapshot);
  return [...m.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

export const SEVERITY_FILTER_OPTIONS: { value: FaultSeverity; label: string }[] = [
  { value: 'severe', label: 'חמורה – משביתה' },
  { value: 'medium', label: 'בינונית' },
  { value: 'light', label: 'קלה' },
];

export const STATUS_FILTER_OPTIONS: { value: ReportStatusFilter; label: string }[] = [
  { value: 'open', label: 'פתוחות' },
  { value: 'resolved', label: 'טופלו ואומתו' },
];
