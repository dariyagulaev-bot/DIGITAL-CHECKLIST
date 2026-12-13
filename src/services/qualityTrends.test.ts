import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from '@/test/helpers';
import { db } from '@/data/db';
import {
  FormStatus,
  TaskResult,
  type CompletedBlock,
  type CompletedForm,
  type RepeatFaultRule,
  type TableConfig,
} from '@/types';
import {
  detectApproachTrend,
  latestComparison,
  getSubsystemMeasurementSeries,
  type MeasurementSample,
} from '@/services/qualityTrends';
import { evaluateRepeatFault, getSectionOccurrences, type SectionOccurrence } from '@/services/repeatFaults';

const sample = (date: string, value: number, allowed = 10, passed: boolean | null = true): MeasurementSample => ({
  form_id: 'f-' + date,
  form_number: 'n-' + date,
  date,
  value,
  allowed,
  passed,
});

describe('Phase 1 — approaching-limit trend (pure)', () => {
  it('flags a monotone rise that nears the bound while still passing', () => {
    const r = detectApproachTrend([
      sample('2026-01-01', 3),
      sample('2026-02-01', 6),
      sample('2026-03-01', 8), // 80% of ±10, still passing
    ]);
    expect(r.reason).toBe('approaching');
    expect(r.flagged).toBe(true);
    expect(r.latest_ratio).toBeCloseTo(0.8);
  });

  it('does NOT flag when values stay far from the bound', () => {
    const r = detectApproachTrend([sample('2026-01-01', 1), sample('2026-02-01', 2), sample('2026-03-01', 3)]);
    expect(r.flagged).toBe(false);
    expect(r.reason).toBe('not_near');
  });

  it('does NOT flag a non-monotone series even if the latest is near', () => {
    const r = detectApproachTrend([sample('2026-01-01', 9), sample('2026-02-01', 2), sample('2026-03-01', 8)]);
    expect(r.flagged).toBe(false);
    expect(r.reason).toBe('not_monotone');
  });

  it('does NOT flag with too few points', () => {
    const r = detectApproachTrend([sample('2026-01-01', 7), sample('2026-02-01', 9)]);
    expect(r.flagged).toBe(false);
    expect(r.reason).toBe('insufficient_data');
  });

  it('reports exceeded (already failing) rather than a trend', () => {
    const r = detectApproachTrend([
      sample('2026-01-01', 8),
      sample('2026-02-01', 9),
      sample('2026-03-01', 12, 10, false), // 120% — past the bound
    ]);
    expect(r.flagged).toBe(false);
    expect(r.reason).toBe('exceeded');
  });

  it('no bound (allowed = 0) is never a trend', () => {
    const r = detectApproachTrend([sample('2026-01-01', 1, 0), sample('2026-02-01', 2, 0), sample('2026-03-01', 3, 0)]);
    expect(r.flagged).toBe(false);
    expect(r.reason).toBe('no_bound');
  });

  it('latestComparison gives current / previous / signed delta', () => {
    const c = latestComparison([sample('2026-01-01', 4), sample('2026-02-01', 7)]);
    expect(c).toEqual({ current: 7, previous: 4, delta: 3, allowed: 10 });
  });
});

describe('Phase 1 — repeat-fault rule (pure)', () => {
  const occ = (date: string, result: TaskResult): SectionOccurrence => ({
    form_id: 'f' + date,
    form_number: date,
    date,
    result,
  });

  it('count_in_window flags ≥ threshold faults inside the window', () => {
    const rule: RepeatFaultRule = { mode: 'count_in_window', threshold: 3, window_months: 6 };
    const r = evaluateRepeatFault(
      [
        occ('2026-07-01', TaskResult.FAULT),
        occ('2026-08-01', TaskResult.FAULT),
        occ('2026-09-01', TaskResult.FAULT),
      ],
      rule,
      '2026-12-01'
    );
    expect(r.flagged).toBe(true);
    expect(r.fault_count).toBe(3);
    expect(r.timeline).toHaveLength(3);
  });

  it('count_in_window ignores faults older than the window', () => {
    const rule: RepeatFaultRule = { mode: 'count_in_window', threshold: 3, window_months: 6 };
    const r = evaluateRepeatFault(
      [
        occ('2025-01-01', TaskResult.FAULT), // too old
        occ('2026-10-01', TaskResult.FAULT),
        occ('2026-11-01', TaskResult.FAULT),
      ],
      rule,
      '2026-12-01'
    );
    expect(r.flagged).toBe(false);
    expect(r.fault_count).toBe(2);
  });

  it('count_in_last_n looks only at the last N decisive inspections', () => {
    const rule: RepeatFaultRule = { mode: 'count_in_last_n', threshold: 3, last_n: 5 };
    const r = evaluateRepeatFault(
      [
        occ('2026-01-01', TaskResult.FAULT), // outside the last 5
        occ('2026-02-01', TaskResult.OK),
        occ('2026-03-01', TaskResult.FAULT),
        occ('2026-04-01', TaskResult.FAULT),
        occ('2026-05-01', TaskResult.OK),
        occ('2026-06-01', TaskResult.FAULT),
      ],
      rule,
      '2026-12-01'
    );
    expect(r.considered).toBe(5);
    expect(r.fault_count).toBe(3);
    expect(r.flagged).toBe(true);
  });
});

describe('Phase 1 — DB gathering (approved forms, by stable key)', () => {
  beforeEach(async () => {
    await resetDb();
  });

  const approvedForm = (id: string, date: string, subsystem: string): CompletedForm =>
    ({
      id,
      device_id: 'd',
      template_id: 't',
      template_snapshot: { template_id: 't', template_name: '', description: '', tasks: [], snapshot_at: date },
      system_id: 'sys',
      system_name_snapshot: '',
      unit_id: 'u',
      unit_name_snapshot: '',
      rank_id: null,
      rank_name_snapshot: '',
      template_name_snapshot: '',
      template_version_snapshot: 1,
      name: 'בדיקה',
      number: id,
      subsystem_instance_id: subsystem,
      performer_user_id: 'p',
      performer_name: '',
      performer2_id: null,
      performer2_name: '',
      approver_user_id: 'a',
      approver_name: '',
      date,
      status: FormStatus.APPROVED,
      created_at: date,
      completed_at: date,
      approved_at: date,
    }) as CompletedForm;

  const tableBlock = (formId: string, blockKey: string, initial: number, final: number): CompletedBlock => {
    const cfg: TableConfig = {
      title: 'מתח',
      columns: [
        { id: 'c_i', label: 'התחלתי', field_type: 'decimal' },
        { id: 'c_f', label: 'סופי', field_type: 'decimal' },
      ],
      rows: [{ id: 'r1', label: 'מדידה' }],
      rules: [
        {
          id: 'rule1',
          type: 'delta',
          initial: { row_id: 'r1', col_id: 'c_i' },
          final: { row_id: 'r1', col_id: 'c_f' },
          allowed_difference: 10,
          fail_on_exceed: true,
        },
      ],
    };
    return {
      id: formId + '-blk',
      completed_form_id: formId,
      template_block_id: blockKey,
      type: 'table',
      sort_order: 0,
      config_snapshot: cfg,
      data: { cells: { 'r1|c_i': String(initial), 'r1|c_f': String(final) } },
      subsystem_instance_id: 'SS1',
    };
  };

  it('builds one series across forms sharing the block key, ordered oldest→newest', async () => {
    await db.completed_forms.bulkAdd([
      approvedForm('F1', '2026-01-01', 'SS1'),
      approvedForm('F2', '2026-02-01', 'SS1'),
      approvedForm('F3', '2026-03-01', 'SS1'),
      approvedForm('X1', '2026-02-15', 'OTHER'), // different subsystem — excluded
    ]);
    await db.completed_blocks.bulkAdd([
      tableBlock('F1', 'BLK', 100, 103), // diff 3
      tableBlock('F2', 'BLK', 100, 106), // diff 6
      tableBlock('F3', 'BLK', 100, 108), // diff 8
      tableBlock('X1', 'BLK', 100, 200),
    ]);

    const series = await getSubsystemMeasurementSeries('SS1');
    expect(series).toHaveLength(1);
    expect(series[0].type_key).toBe('BLK|rule1');
    expect(series[0].samples.map((s) => s.value)).toEqual([3, 6, 8]);

    const trend = detectApproachTrend(series[0].samples);
    expect(trend.reason).toBe('approaching');
    expect(trend.flagged).toBe(true);
  });

  it('getSectionOccurrences groups faults by section_key within a subsystem', async () => {
    await db.completed_forms.bulkAdd([
      approvedForm('G1', '2026-05-01', 'SS1'),
      approvedForm('G2', '2026-06-01', 'SS1'),
    ]);
    await db.completed_tasks.bulkAdd([
      {
        id: 'G1-t',
        completed_form_id: 'G1',
        section_key: 'SEC-A',
        part_name_snapshot: 'אזור',
        action_snapshot: '',
        equipment_snapshot: '',
        image_snapshot: null,
        result: TaskResult.FAULT,
        comment: 'דליפה',
        fault_image: null,
        sort_order: 0,
      },
      {
        id: 'G2-t',
        completed_form_id: 'G2',
        section_key: 'SEC-A',
        part_name_snapshot: 'אזור',
        action_snapshot: '',
        equipment_snapshot: '',
        image_snapshot: null,
        result: TaskResult.FAULT,
        comment: 'דליפה שוב',
        fault_image: null,
        sort_order: 0,
      },
    ]);

    const occ = await getSectionOccurrences('SEC-A', { subsystem_instance_id: 'SS1' });
    expect(occ).toHaveLength(2);
    expect(occ.every((o) => o.result === TaskResult.FAULT)).toBe(true);
    expect(occ[0].date).toBe('2026-05-01'); // oldest first
  });
});
