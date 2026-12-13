import { todayStr } from './dates';
import { taskCounts } from './treatmentTasks';
import { openRcaCount } from './rca';
import { getFlaggedRepeatFaults } from './repeatFaults';
import { collectMaintenanceOverview } from './maintenanceDashboard';
import { getDashboardBreakdowns } from './forms';

/**
 * ----------------------------------------------------------------------------
 * QUALITY & OPERATIONS SNAPSHOT (לוח איכות ותפעול) — Stage 5.
 *
 * A single read-only roll-up of the quality signals built in Stages 1–4, each
 * with a drill-down target. It does NOT re-implement any aggregation — it
 * composes the EXISTING collectors (treatment tasks, RCA, repeat faults,
 * maintenance life/inspection alerts, fault severity) so there is one source of
 * truth per number and the dashboard can never drift from the centers it links
 * to.
 * ----------------------------------------------------------------------------
 */

export type KpiTone = 'ok' | 'info' | 'warn' | 'fault';

export interface QualityKpi {
  key: string;
  label: string;
  value: number;
  tone: KpiTone;
  /** Route to drill into, if any. */
  to?: string;
  hint?: string;
}

export interface QualitySnapshot {
  kpis: QualityKpi[];
  generated_at: string;
}

/**
 * Assemble the operational KPIs. All counts come from the canonical collectors;
 * this only chooses tone, label and drill-down.
 */
export async function collectQualitySnapshot(ref: string = todayStr()): Promise<QualitySnapshot> {
  const [tasks, rcaOpen, repeats, maint, breakdowns] = await Promise.all([
    taskCounts(ref),
    openRcaCount(),
    getFlaggedRepeatFaults({}, ref),
    collectMaintenanceOverview({ ref }),
    getDashboardBreakdowns(),
  ]);

  const kpis: QualityKpi[] = [
    {
      key: 'open_tasks',
      label: 'משימות טיפול פתוחות',
      value: tasks.open + tasks.in_progress + tasks.fixed + tasks.awaiting_verification,
      tone: tasks.open + tasks.in_progress > 0 ? 'warn' : 'ok',
      to: '/admin/treatment',
    },
    {
      key: 'overdue_tasks',
      label: 'משימות באיחור',
      value: tasks.overdue,
      tone: tasks.overdue > 0 ? 'fault' : 'ok',
      to: '/admin/treatment',
    },
    {
      key: 'awaiting_verification',
      label: 'ממתינות לאימות',
      value: tasks.awaiting_verification,
      tone: tasks.awaiting_verification > 0 ? 'warn' : 'ok',
      to: '/admin/treatment',
    },
    {
      key: 'open_rca',
      label: 'חקרי תקלה פתוחים',
      value: rcaOpen,
      tone: rcaOpen > 0 ? 'info' : 'ok',
      to: '/admin/treatment',
    },
    {
      key: 'severe_open',
      label: 'תקלות משביתות פתוחות',
      value: breakdowns.severity.severeOpen,
      tone: breakdowns.severity.severeOpen > 0 ? 'fault' : 'ok',
      hint: 'חומרה משביתה שטרם טופלה ואומתה',
    },
    {
      key: 'repeat_sections',
      label: 'מקטעים בתקלה חוזרת',
      value: repeats.length,
      tone: repeats.length > 0 ? 'warn' : 'ok',
      hint: 'לפי זהות מקטע יציבה — כלל התקלה החוזרת',
    },
    {
      key: 'items_overdue',
      label: 'רכיבים בחריגת חיים',
      value: maint.counts.items_overdue,
      tone: maint.counts.items_overdue > 0 ? 'fault' : 'ok',
      to: '/admin/maintenance',
    },
    {
      key: 'items_due_soon',
      label: 'רכיבים מתקרבים לסוף חיים',
      value: maint.counts.items_due_soon,
      tone: maint.counts.items_due_soon > 0 ? 'warn' : 'ok',
      to: '/admin/maintenance',
    },
    {
      key: 'inspections_overdue',
      label: 'בדיקות באיחור',
      value: maint.counts.inspections_overdue,
      tone: maint.counts.inspections_overdue > 0 ? 'fault' : 'ok',
      to: '/admin/maintenance',
    },
  ];

  return { kpis, generated_at: new Date().toISOString() };
}
