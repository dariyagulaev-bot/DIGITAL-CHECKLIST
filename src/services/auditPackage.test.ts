import { describe, it, expect } from 'vitest';
import {
  qualificationAt,
  taskCalibrationChecks,
  deriveIntegrity,
  integrityVerdict,
  type QualAtTime,
} from './auditPackage';
import { SignerType } from '@/types';
import type { CompletedForm, Signature } from '@/types';

const cert = (issued_at: string, expires_at: string, action: 'initial' | 'renewal' = 'initial') => ({
  issued_at,
  expires_at,
  certifier_name_snapshot: 'מסמיך',
  action_type: action,
});

describe('qualificationAt (pure, qualification-at-time)', () => {
  it('returns none when there are no records', () => {
    expect(qualificationAt([], '2025-01-01').status).toBe('none');
  });

  it('is valid when the inspection date is inside the effective window', () => {
    const q = qualificationAt([cert('2024-01-01', '2026-01-01')], '2025-06-01');
    expect(q.status).toBe('valid');
    expect(q.issued_at).toBe('2024-01-01');
  });

  it('is expired when the effective certification had lapsed by the date', () => {
    const q = qualificationAt([cert('2022-01-01', '2024-01-01')], '2025-06-01');
    expect(q.status).toBe('expired');
  });

  it('is not_yet when every record was issued after the inspection date', () => {
    const q = qualificationAt([cert('2026-01-01', '2028-01-01')], '2025-06-01');
    expect(q.status).toBe('not_yet');
  });

  it('picks the latest record effective on the date, not the newest overall', () => {
    const q = qualificationAt(
      [
        cert('2020-01-01', '2022-01-01'),
        cert('2023-01-01', '2025-01-01', 'renewal'), // effective on 2024-06
        cert('2026-01-01', '2028-01-01', 'renewal'), // issued later — ignored
      ],
      '2024-06-01',
    );
    expect(q.status).toBe('valid');
    expect(q.issued_at).toBe('2023-01-01');
    expect(q.action_type).toBe('renewal');
  });
});

describe('taskCalibrationChecks (pure)', () => {
  const base = {
    equipment_items_snapshot: ['מד לחץ', 'מפתח רגיל'],
    equipment_calibration_snapshot: [{ requires_calibration: true }, { requires_calibration: false }],
  };

  it('only evaluates items that required calibration', () => {
    const checks = taskCalibrationChecks(
      {
        ...base,
        equipment_calibration_entries: [
          { serial_number: 'S1', calibration_expiry: '2026-01-01', entered_by_id: 'u', entered_by_name: 'U', entered_at: '2025-01-01T00:00:00Z' },
          null,
        ],
      },
      '2025-06-01',
    );
    expect(checks).toHaveLength(1);
    expect(checks[0].item).toBe('מד לחץ');
    expect(checks[0].state).toBe('valid');
  });

  it('flags expired and missing calibration against the inspection date', () => {
    const expired = taskCalibrationChecks(
      {
        ...base,
        equipment_calibration_entries: [
          { serial_number: 'S1', calibration_expiry: '2025-01-01', entered_by_id: 'u', entered_by_name: 'U', entered_at: '2024-01-01T00:00:00Z' },
          null,
        ],
      },
      '2025-06-01',
    );
    expect(expired[0].state).toBe('expired');

    const missing = taskCalibrationChecks(
      { ...base, equipment_calibration_entries: [null, null] },
      '2025-06-01',
    );
    expect(missing[0].state).toBe('missing');
  });
});

describe('deriveIntegrity + verdict (pure)', () => {
  const form = {
    template_snapshot: { tasks: [{}], snapshot_at: '2024-01-01' },
    template_version_snapshot: 3,
    approver_user_id: 'appr',
    approver_name: 'מאשר',
    performer_user_id: 'p1',
    performer2_id: 'p2',
    system_id: 'sys',
    rank_id: 'r1',
    date: '2025-06-01',
  } as unknown as CompletedForm;

  const sigs: Signature[] = [
    { signer_type: SignerType.PERFORMER } as Signature,
    { signer_type: SignerType.APPROVER } as Signature,
  ];

  const okQual: QualAtTime = { status: 'valid', issued_at: '2024-01-01', expires_at: '2026-01-01' };

  it('passes a clean, well-controlled form', () => {
    const findings = deriveIntegrity({
      form,
      signatures: sigs,
      performerQuals: [{ name: 'א', qual: okQual }],
      calibrationChecks: [{ item: 'מד', state: 'valid' }],
      faultsUngraded: 0,
    });
    expect(integrityVerdict(findings)).toBe('ok');
    expect(findings.find((f) => f.key === 'no_self_approval')?.level).toBe('ok');
  });

  it('fails on self-approval and expired performer qualification', () => {
    const selfForm = { ...form, approver_user_id: 'p1' } as CompletedForm;
    const findings = deriveIntegrity({
      form: selfForm,
      signatures: sigs,
      performerQuals: [{ name: 'א', qual: { status: 'expired' } }],
      calibrationChecks: [],
      faultsUngraded: 0,
    });
    expect(findings.find((f) => f.key === 'no_self_approval')?.level).toBe('fail');
    expect(integrityVerdict(findings)).toBe('fail');
  });

  it('warns on ungraded faults and missing calibration', () => {
    const findings = deriveIntegrity({
      form,
      signatures: sigs,
      performerQuals: [{ name: 'א', qual: okQual }],
      calibrationChecks: [{ item: 'מד', state: 'missing' }],
      faultsUngraded: 2,
    });
    expect(integrityVerdict(findings)).toBe('warn');
    expect(findings.find((f) => f.key === 'faults_graded')?.level).toBe('warn');
    expect(findings.find((f) => f.key === 'calibration')?.level).toBe('warn');
  });
});
