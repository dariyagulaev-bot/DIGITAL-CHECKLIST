import { db } from '@/data/db';
import { cmpDate, dots } from './dates';
import { getFormBundle } from './forms';
import { listTasks } from './treatmentTasks';
import { listRca } from './rca';
import type {
  CompletedForm,
  CompletedTask,
  CompletedBlock,
  Signature,
  AuditEntry,
  RankCertification,
  Certificate,
  UserSystemRank,
  TreatmentTask,
  RcaCase,
  CalibrationEntry,
} from '@/types';
import { SignerType } from '@/types';

/**
 * ----------------------------------------------------------------------------
 * AUDIT PACKAGE (חבילת ביקורת) — Stage 4.
 *
 * Read-only reconstruction of everything an external auditor (מבקר) needs to
 * confirm that an approved בד״ח was carried out correctly, assembled entirely
 * from data VERO already froze. It NEVER writes to the DB and NEVER changes a
 * historical result — it only READS the immutable snapshots and the append-only
 * certification/audit records, and reconstructs the state AS OF the inspection
 * date.
 *
 * The one piece not frozen onto the form itself — each person's qualification
 * validity at the time — is reconstructed from the append-only
 * `rank_certifications` records (which are never deleted on expiry), so the
 * package shows whether the performers were certified ON the inspection date,
 * not merely today.
 * ----------------------------------------------------------------------------
 */

// ---------------------------------------------------------------------------
// Qualification-at-time (pure)
// ---------------------------------------------------------------------------

/** Reconstructed qualification status of one person as of a reference date. */
export type QualAtTimeStatus =
  | 'valid' // certified AND inside validity window on the date
  | 'expired' // certified but the certification had expired by the date
  | 'not_yet' // certified only AFTER the date (no cert effective on the date)
  | 'none' // no certification record found for (system, rank)
  | 'unknown'; // cannot determine (missing system/rank context)

export interface QualAtTime {
  status: QualAtTimeStatus;
  /** The certification record effective on the date, if any. */
  issued_at?: string;
  expires_at?: string;
  certifier_name?: string;
  action_type?: 'initial' | 'renewal';
}

/**
 * Pure: pick the certification that was effective on `asOf` from the full set
 * of a user's dated certification records for one (system, rank), and classify
 * its validity on that date. Records are append-only history, so "effective on
 * the date" = the latest one whose `issued_at` is on/before the date. A record
 * issued only after the date means the person was not yet certified then.
 */
export function qualificationAt(
  records: Pick<RankCertification, 'issued_at' | 'expires_at' | 'certifier_name_snapshot' | 'action_type'>[],
  asOf: string,
): QualAtTime {
  if (!records.length) return { status: 'none' };
  const sorted = [...records].sort((a, b) => cmpDate(a.issued_at, b.issued_at));
  // The record effective on the date: latest issued_at <= asOf.
  let effective: (typeof sorted)[number] | null = null;
  for (const r of sorted) {
    if (cmpDate(r.issued_at, asOf) <= 0) effective = r;
  }
  if (!effective) {
    // Everything was issued after the inspection — not yet certified then.
    return { status: 'not_yet' };
  }
  const status: QualAtTimeStatus =
    cmpDate(asOf, effective.expires_at) <= 0 ? 'valid' : 'expired';
  return {
    status,
    issued_at: effective.issued_at,
    expires_at: effective.expires_at,
    certifier_name: effective.certifier_name_snapshot,
    action_type: effective.action_type,
  };
}

export function qualStatusLabel(s: QualAtTimeStatus): string {
  switch (s) {
    case 'valid':
      return 'מוסמך ובתוקף במועד הבדיקה';
    case 'expired':
      return 'ההסמכה פגה לפני מועד הבדיקה';
    case 'not_yet':
      return 'הוסמך רק לאחר מועד הבדיקה';
    case 'none':
      return 'לא נמצאה הסמכה לדרג/מערכת זו';
    default:
      return 'לא ניתן לקבוע';
  }
}

// ---------------------------------------------------------------------------
// Calibration-at-time (pure) — reads the frozen per-task entries
// ---------------------------------------------------------------------------

export interface CalibrationCheck {
  item: string;
  serial_number?: string;
  expiry?: string;
  state: 'valid' | 'expired' | 'missing';
}

/**
 * Pure: for one task, evaluate the calibration state of every item that
 * REQUIRED calibration (per the frozen admin requirement), against the
 * inspection date — using ONLY the frozen snapshots on the task.
 */
export function taskCalibrationChecks(
  task: Pick<
    CompletedTask,
    'equipment_items_snapshot' | 'equipment_calibration_snapshot' | 'equipment_calibration_entries'
  >,
  asOf: string,
): CalibrationCheck[] {
  const items = task.equipment_items_snapshot ?? [];
  const reqs = task.equipment_calibration_snapshot ?? [];
  const entries = task.equipment_calibration_entries ?? [];
  const out: CalibrationCheck[] = [];
  items.forEach((item, i) => {
    if (!reqs[i]?.requires_calibration) return; // not a calibrated item
    const entry: CalibrationEntry | null = entries[i] ?? null;
    if (!entry || !entry.calibration_expiry) {
      out.push({ item, state: 'missing' });
      return;
    }
    out.push({
      item,
      serial_number: entry.serial_number,
      expiry: entry.calibration_expiry,
      state: cmpDate(asOf, entry.calibration_expiry) <= 0 ? 'valid' : 'expired',
    });
  });
  return out;
}

// ---------------------------------------------------------------------------
// Integrity findings (pure)
// ---------------------------------------------------------------------------

export type FindingLevel = 'ok' | 'warn' | 'fail';
export interface IntegrityFinding {
  key: string;
  level: FindingLevel;
  label: string;
  detail?: string;
}

/**
 * Pure: derive the integrity findings from the already-assembled pieces. This
 * is the heart of "audit mode" — it confirms the controls that make the
 * document trustworthy actually held (frozen template, qualified performers,
 * valid calibration, no self-approval, signatures present).
 */
export function deriveIntegrity(input: {
  form: CompletedForm;
  signatures: Signature[];
  performerQuals: { name: string; qual: QualAtTime }[];
  calibrationChecks: CalibrationCheck[];
  faultsUngraded: number;
}): IntegrityFinding[] {
  const { form, signatures, performerQuals, calibrationChecks, faultsUngraded } = input;
  const out: IntegrityFinding[] = [];

  // 1. Frozen template snapshot present.
  const hasSnapshot = !!form.template_snapshot && (form.template_snapshot.tasks?.length ?? 0) >= 0;
  out.push({
    key: 'snapshot',
    level: hasSnapshot ? 'ok' : 'fail',
    label: 'תבנית מוקפאת (Snapshot)',
    detail: hasSnapshot
      ? `גרסה ${form.template_version_snapshot} · הוקפאה ${dots(form.template_snapshot.snapshot_at)}`
      : 'לא נמצאה תבנית מוקפאת על הבד״ח',
  });

  // 2. No self-approval (approver is neither performer).
  const approver = form.approver_user_id;
  const selfApproved =
    !!approver && (approver === form.performer_user_id || approver === form.performer2_id);
  out.push({
    key: 'no_self_approval',
    level: approver ? (selfApproved ? 'fail' : 'ok') : 'warn',
    label: 'הפרדת מאשר/מבצע',
    detail: !approver
      ? 'הבד״ח לא אושר'
      : selfApproved
        ? 'המאשר הוא גם המבצע — הפרה של אי־אישור עצמי'
        : `אושר ע״י ${form.approver_name} (שונה מהמבצעים)`,
  });

  // 3. Performer qualification at the inspection date.
  for (const pq of performerQuals) {
    const level: FindingLevel =
      pq.qual.status === 'valid' ? 'ok' : pq.qual.status === 'unknown' ? 'warn' : 'fail';
    out.push({
      key: `qual:${pq.name}`,
      level,
      label: `הסמכת מבצע — ${pq.name}`,
      detail:
        qualStatusLabel(pq.qual.status) +
        (pq.qual.issued_at
          ? ` · הוסמך ${dots(pq.qual.issued_at)}, תוקף עד ${dots(pq.qual.expires_at)}`
          : ''),
    });
  }

  // 4. Calibration of required equipment, as of the date.
  const expired = calibrationChecks.filter((c) => c.state === 'expired');
  const missing = calibrationChecks.filter((c) => c.state === 'missing');
  if (calibrationChecks.length) {
    out.push({
      key: 'calibration',
      level: expired.length ? 'fail' : missing.length ? 'warn' : 'ok',
      label: 'כיול ציוד במועד הבדיקה',
      detail: expired.length
        ? `${expired.length} פריטים בכיול פג תוקף: ${expired.map((c) => c.item).join(', ')}`
        : missing.length
          ? `${missing.length} פריטים ללא נתוני כיול: ${missing.map((c) => c.item).join(', ')}`
          : `כל ${calibrationChecks.length} הפריטים שדורשים כיול היו בתוקף`,
    });
  }

  // 5. Signatures present.
  const hasPerformerSig = signatures.some(
    (s) => s.signer_type === SignerType.PERFORMER || s.signer_type === SignerType.PERFORMER2,
  );
  const hasApproverSig = signatures.some((s) => s.signer_type === SignerType.APPROVER);
  out.push({
    key: 'signatures',
    level: hasApproverSig ? 'ok' : approver ? 'warn' : 'ok',
    label: 'חתימות',
    detail: `מבצע: ${hasPerformerSig ? 'יש' : 'אין'} · מאשר: ${hasApproverSig ? 'יש' : 'אין'}`,
  });

  // 6. All reported faults graded by the approver.
  if (faultsUngraded > 0) {
    out.push({
      key: 'faults_graded',
      level: 'warn',
      label: 'דירוג חומרת תקלות',
      detail: `${faultsUngraded} תקלות לא דורגו ע״י המאשר`,
    });
  }

  return out;
}

/** Overall verdict: fail if any fail, else warn if any warn, else ok. */
export function integrityVerdict(findings: IntegrityFinding[]): FindingLevel {
  if (findings.some((f) => f.level === 'fail')) return 'fail';
  if (findings.some((f) => f.level === 'warn')) return 'warn';
  return 'ok';
}

// ---------------------------------------------------------------------------
// DB assembly
// ---------------------------------------------------------------------------

export interface PersonQual {
  role: 'performer1' | 'performer2' | 'approver';
  user_id: string | null;
  name: string;
  qual: QualAtTime;
}

export interface AuditPackage {
  generated_at: string;
  form: CompletedForm;
  tasks: CompletedTask[];
  blocks: CompletedBlock[];
  signatures: Signature[];
  faults: CompletedTask[];
  people: PersonQual[];
  calibration: { task_id: string; part: string; checks: CalibrationCheck[] }[];
  audit_trail: AuditEntry[];
  treatment_tasks: TreatmentTask[];
  rca_cases: RcaCase[];
  findings: IntegrityFinding[];
  verdict: FindingLevel;
}

async function certRecordsFor(
  userId: string,
  systemId: string | null,
  rankId: string | null,
): Promise<RankCertification[]> {
  if (!systemId) return [];
  const rows = await db.rank_certifications.where('user_id').equals(userId).toArray();
  return rows.filter((r) => r.system_id === systemId && (!rankId || r.rank_id === rankId));
}

/** Fallback to legacy issued certificates when no rank_certifications exist. */
async function certFallbackFor(
  userId: string,
  systemId: string | null,
  rankId: string | null,
): Promise<RankCertification[]> {
  if (!systemId) return [];
  const certs: Certificate[] = await db.certificates.where('user_id').equals(userId).toArray();
  return certs
    .filter((c) => c.system_id === systemId && (!rankId || c.rank_id === rankId))
    .map(
      (c): RankCertification => ({
        id: c.id,
        user_id: c.user_id,
        system_id: c.system_id,
        rank_id: c.rank_id,
        action_type: c.action_type === 'renewal' ? 'renewal' : 'initial',
        issued_at: c.issued_at,
        validity_months: 0,
        expires_at: c.expires_at,
        certifier_user_id: c.certifier_user_id,
        certifier_name_snapshot: c.certifier_name_snapshot,
        created_at: c.created_at,
        updated_at: c.created_at,
      }),
    );
}

/** Last resort: the derived max-rank projection row (date-only). */
async function legacyUsrFor(
  userId: string,
  systemId: string | null,
): Promise<UserSystemRank | undefined> {
  if (!systemId) return undefined;
  const rows = await db.user_system_ranks.where('user_id').equals(userId).toArray();
  return rows.find((r) => r.system_id === systemId);
}

async function resolveQual(
  userId: string | null,
  systemId: string | null,
  rankId: string | null,
  asOf: string,
): Promise<QualAtTime> {
  if (!userId || !systemId) return { status: 'unknown' };
  let records = await certRecordsFor(userId, systemId, rankId);
  if (!records.length) records = await certFallbackFor(userId, systemId, rankId);
  if (records.length) return qualificationAt(records, asOf);
  // Legacy single-row projection with only current validity dates.
  const usr = await legacyUsrFor(userId, systemId);
  if (usr?.issued_at && usr?.expires_at) {
    return qualificationAt(
      [
        {
          issued_at: usr.issued_at,
          expires_at: usr.expires_at,
          certifier_name_snapshot: '',
          action_type: 'initial',
        },
      ],
      asOf,
    );
  }
  return { status: 'none' };
}

/**
 * Assemble the full read-only audit package for one approved בד״ח. Pure reads
 * only; reconstructs qualification-at-time and the integrity findings.
 */
export async function buildAuditPackage(formId: string): Promise<AuditPackage | null> {
  const bundle = await getFormBundle(formId);
  if (!bundle) return null;
  const { form, tasks, blocks, signatures } = bundle;
  const asOf = form.date;

  const faults = tasks.filter((t) => t.result === 'FAULT' && !t.no_result);

  // People + qualification-at-time.
  const people: PersonQual[] = [];
  people.push({
    role: 'performer1',
    user_id: form.performer_user_id,
    name: form.performer_name,
    qual: await resolveQual(form.performer_user_id, form.system_id, form.rank_id, asOf),
  });
  if (form.performer2_id) {
    people.push({
      role: 'performer2',
      user_id: form.performer2_id,
      name: form.performer2_name,
      qual: await resolveQual(form.performer2_id, form.system_id, form.rank_id, asOf),
    });
  }
  if (form.approver_user_id) {
    people.push({
      role: 'approver',
      user_id: form.approver_user_id,
      name: form.approver_name ?? '',
      // Approval is an RBAC capability, not a rank-gated qualification; we still
      // surface the approver's standing for the same (system, rank) when present.
      qual: await resolveQual(form.approver_user_id, form.system_id, form.rank_id, asOf),
    });
  }

  // Calibration checks per task (only tasks with required-calibration items).
  const calibration: AuditPackage['calibration'] = [];
  const allChecks: CalibrationCheck[] = [];
  for (const t of tasks) {
    const checks = taskCalibrationChecks(t, asOf);
    if (checks.length) {
      calibration.push({ task_id: t.id, part: t.part_name_snapshot, checks });
      allChecks.push(...checks);
    }
  }

  // Audit trail touching this form (and its tasks).
  const taskIds = new Set(tasks.map((t) => t.id));
  const allAudit = await db.audit_log.toArray();
  const audit_trail = allAudit
    .filter((a) => a.entity_id === formId || taskIds.has(a.entity_id))
    .sort((a, b) => cmpDate(a.timestamp, b.timestamp));

  // Quality layer links (Stage 3) — filtered to this form's own faults.
  const treatment_tasks = (await listTasks()).filter((t) => t.source_form_id === formId);
  const rca_cases = (await listRca()).filter((r) => r.source_form_id === formId);

  const performerQuals = people
    .filter((p) => p.role !== 'approver')
    .map((p) => ({ name: p.name, qual: p.qual }));
  const faultsUngraded = faults.filter((f) => !f.fault_severity).length;

  const findings = deriveIntegrity({
    form,
    signatures,
    performerQuals,
    calibrationChecks: allChecks,
    faultsUngraded,
  });

  return {
    generated_at: new Date().toISOString(),
    form,
    tasks,
    blocks,
    signatures,
    faults,
    people,
    calibration,
    audit_trail,
    treatment_tasks,
    rca_cases,
    findings,
    verdict: integrityVerdict(findings),
  };
}

/**
 * Serialize a package to a self-contained JSON bundle (offline, file-safe).
 * Images/signatures are already data URLs on the snapshots, so the single file
 * carries everything an auditor needs.
 */
export function auditPackageToBundle(pkg: AuditPackage): string {
  return JSON.stringify(
    {
      type: 'vero-audit-package',
      version: 1,
      generated_at: pkg.generated_at,
      verdict: pkg.verdict,
      form: pkg.form,
      tasks: pkg.tasks,
      blocks: pkg.blocks,
      signatures: pkg.signatures,
      people: pkg.people,
      calibration: pkg.calibration,
      audit_trail: pkg.audit_trail,
      treatment_tasks: pkg.treatment_tasks,
      rca_cases: pkg.rca_cases,
      findings: pkg.findings,
    },
    null,
    2,
  );
}
