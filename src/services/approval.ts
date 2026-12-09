import { db } from '@/data/db';
import { nowIso } from './ids';
import { login } from './auth';
import { canApprove, assert } from './rbac';
import { logAudit } from './audit';
import { getApprovalMode, getSetting, SettingKeys } from './settings';
import { verifyPassword } from './auth';
import {
  FormStatus,
  SignerType,
  TaskResult,
  faultSeverityLabel,
  type CompletedForm,
  type FaultEvent,
  type FaultSeverity,
  type UserWithRoles,
} from '@/types';
import { getForm, getFormSignatures, getFormTasks } from './forms';

export const SELF_APPROVAL_MESSAGE =
  'לא ניתן לאשר בד״ח שביצעת בעצמך. נדרש מאשר אחר.';

/**
 * Authenticate a user who wishes to approve a specific form.
 *
 * This is the security gate. It enforces — in the business layer, not the UI —
 * all of the following, in order:
 *   1. Valid credentials.
 *   2. The user actually holds APPROVER (or ADMIN) permission.
 *   3. approver_user_id !== performer_user_id (no self-approval), checked by ID.
 *   4. The form is in a state that can be approved.
 *
 * Returns the authenticated approver identity on success; throws otherwise.
 */
export async function authenticateApprover(
  form: CompletedForm,
  username: string,
  password: string
): Promise<UserWithRoles> {
  assert(
    form.status === FormStatus.PENDING_APPROVAL,
    'הבד״ח אינו במצב הממתין לאישור'
  );

  const mode = await getApprovalMode();
  const approver = await login(username, password);
  assert(!!approver, 'אימות נכשל — שם משתמש או סיסמה שגויים');

  // In shared-password mode, additionally require the shared approval password.
  if (mode === 'shared_password') {
    // (Kept for forward-compat; personal accounts is the default/recommended mode.)
    const sharedHash = await getSetting(SettingKeys.APPROVER_SHARED_HASH);
    assert(!!sharedHash, 'סיסמת המאשר המשותפת לא הוגדרה. פנה למנהל.');
  }

  assert(canApprove(approver!), 'למשתמש אין הרשאת מאשר (APPROVER).');

  // Core self-approval prevention — by user id, never by typed name.
  assert(approver!.id !== form.performer_user_id, SELF_APPROVAL_MESSAGE);

  return approver!;
}

/**
 * Verify the shared approval password (only relevant in shared-password mode).
 */
export async function verifySharedApprovalPassword(password: string): Promise<boolean> {
  const hash = await getSetting(SettingKeys.APPROVER_SHARED_HASH);
  if (!hash) return false;
  return verifyPassword(password, hash);
}

/**
 * Finalize approval: re-checks every rule server-side, confirms an approver
 * signature is present, then locks the form as APPROVED.
 */
export async function finalizeApproval(
  formId: string,
  approver: UserWithRoles
): Promise<void> {
  const form = await getForm(formId);
  assert(!!form, 'הבד״ח לא נמצא');
  assert(
    form!.status === FormStatus.PENDING_APPROVAL,
    'הבד״ח אינו במצב הממתין לאישור'
  );
  assert(canApprove(approver), 'למשתמש אין הרשאת מאשר (APPROVER).');
  // Re-check self-approval at finalize time (defense in depth).
  assert(approver.id !== form!.performer_user_id, SELF_APPROVAL_MESSAGE);

  const signatures = await getFormSignatures(formId);
  const approverSig = signatures.find(
    (s) => s.signer_type === SignerType.APPROVER && s.signer_user_id === approver.id
  );
  assert(!!approverSig, 'חסרה חתימת מאשר. יש לחתום לפני האישור.');

  const now = nowIso();
  // Final approval also VERIFIES every section that had been returned and
  // treated — stamping who verified and when onto each such section.
  const tasks = await getFormTasks(formId);
  // The approver must grade the severity (קלה/בינונית/חמורה–משביתה) of EVERY
  // fault before the בד״ח can be approved.
  const ungraded = tasks.filter((t) => t.result === TaskResult.FAULT && !t.fault_severity);
  assert(
    ungraded.length === 0,
    `יש לקבוע חומרת אי-תקינות לכל הסעיפים הלא תקינים לפני האישור (נותרו ${ungraded.length}).`
  );
  await Promise.all(
    tasks
      .filter((t) => (t.returned_for_fix || t.transferred_for_treatment) && t.repair_reported)
      .map((t) =>
        db.completed_tasks.update(t.id, {
          verified: true,
          verified_by_name: approver.full_name,
          verified_at: now,
          fault_events: [
            ...(t.fault_events ?? []),
            { type: 'verified', at: now, by_id: approver.id, by_name: approver.full_name },
          ],
        })
      )
  );

  await db.completed_forms.update(formId, {
    status: FormStatus.APPROVED,
    approver_user_id: approver.id,
    approver_name: approver.full_name,
    approved_at: now,
  });

  await logAudit({
    user_id: approver.id,
    user_name: approver.full_name,
    action: 'APPROVE_FORM',
    entity_type: 'completed_form',
    entity_id: formId,
    new_value: FormStatus.APPROVED,
  });

  // Maintenance בд״ח: approving it records the inspection on the physical
  // subsystem and recomputes its next-due date. Failure-safe — a problem here
  // must never undo a valid approval (mirrors the certificate-issuance policy).
  if (form!.subsystem_instance_id) {
    try {
      const { recordInspection } = await import('./subsystems');
      await recordInspection(form!.subsystem_instance_id, form!.date, {
        id: approver.id,
        full_name: approver.full_name,
      });
    } catch (e) {
      console.error('recordInspection after approval failed (approval kept):', e);
    }
  }
}

/** One section the approver is returning, with its own reason. */
export interface ReturnSection {
  taskId: string;
  note: string;
}

/**
 * Return specific section(s) of a form to the performer for correction, each
 * with a mandatory reason. Records — per section — who returned it, when, and
 * the note, and stamps a "returned" event onto the section's timeline. An
 * optional general note is kept at form level for the banner.
 *
 * Because the content will change, existing performer signatures are
 * invalidated (deleted) — an old signature must never vouch for content altered
 * after it was signed. The performer documents the treatment, re-signs, and
 * re-submits. Nothing here erases the original result or the fault history.
 */
export async function returnForFix(
  formId: string,
  approver: UserWithRoles,
  sections: ReturnSection[],
  generalNote = ''
): Promise<void> {
  const form = await getForm(formId);
  assert(!!form, 'הבד״ח לא נמצא');
  assert(
    form!.status === FormStatus.PENDING_APPROVAL,
    'ניתן להחזיר לתיקון רק בד״ח הממתין לאישור'
  );
  assert(canApprove(approver), 'למשתמש אין הרשאת מאשר.');
  assert(approver.id !== form!.performer_user_id, SELF_APPROVAL_MESSAGE);

  const now = nowIso();
  const tasks = await getFormTasks(formId);
  const byId = new Map(tasks.map((t) => [t.id, t]));

  // Core business rule — enforced here, not only by hiding a button:
  // a בד״ח may be returned for correction ONLY when it contains at least one
  // section whose ORIGINAL result is "לא תקין" (FAULT), and ONLY such sections
  // may be selected. A fully-passing בד״ח can never be returned, by any path.
  const failIds = new Set(
    tasks.filter((t) => t.result === TaskResult.FAULT).map((t) => t.id)
  );
  assert(
    failIds.size > 0,
    'לא ניתן להחזיר לתיקון בד״ח שכל סעיפיו תקינים — נדרש לפחות סעיף אחד "לא תקין".'
  );

  const picked = sections.filter((s) => s.taskId && s.note.trim());
  assert(
    picked.length > 0,
    'יש לבחור לפחות סעיף אחד (לא תקין) עם הערה להחזרה.'
  );
  assert(
    picked.every((s) => failIds.has(s.taskId)),
    'ניתן להחזיר לתיקון רק סעיפים שתוצאתם המקורית "לא תקין".'
  );

  for (const sel of picked) {
    const t = byId.get(sel.taskId);
    if (!t) continue;
    const ev: FaultEvent = {
      type: 'returned',
      at: now,
      by_id: approver.id,
      by_name: approver.full_name,
      note: sel.note.trim(),
    };
    await db.completed_tasks.update(sel.taskId, {
      returned_for_fix: true,
      return_note: sel.note.trim(),
      returned_by_name: approver.full_name,
      returned_at: now,
      // Returning again after a previous cycle clears the old repair report so a
      // fresh treatment is required, while the event log keeps the full history.
      repair_reported: false,
      fault_events: [...(t.fault_events ?? []), ev],
    });
  }

  // Invalidate every prior signature so the performer must re-sign the corrected
  // content before it can be re-submitted for approval.
  const sigs = await getFormSignatures(formId);
  if (sigs.length) await db.signatures.bulkDelete(sigs.map((s) => s.id));

  const summary =
    generalNote.trim() ||
    (picked.length === 1
      ? picked[0].note.trim()
      : `הוחזרו ${picked.length} סעיפים לתיקון`);

  await db.completed_forms.update(formId, {
    status: FormStatus.REJECTED,
    rejection_note: summary,
    rejected_by_name: approver.full_name,
    rejected_at: now,
    updated_at: now,
  });
  await logAudit({
    user_id: approver.id,
    user_name: approver.full_name,
    action: 'RETURN_FOR_FIX',
    entity_type: 'completed_form',
    entity_id: formId,
    new_value: FormStatus.REJECTED,
    reason: [generalNote.trim(), ...picked.map((p) => p.note.trim())].filter(Boolean).join(' | '),
  });
}

/**
 * Set (or change) the severity of a fault — APPROVER-ONLY. The performer never
 * grades severity. 'severe' marks the fault as disabling (משביתה). Every change
 * is recorded in the audit log (who, when, previous → new). No-ops when the value
 * is unchanged. The בד״ח must be pending approval (severity is graded during the
 * approver's review, before final approval locks the document).
 */
export async function setFaultSeverity(
  formId: string,
  approver: UserWithRoles,
  taskId: string,
  severity: FaultSeverity
): Promise<void> {
  const form = await getForm(formId);
  assert(!!form, 'הבד״ח לא נמצא');
  assert(form!.status === FormStatus.PENDING_APPROVAL, 'ניתן לקבוע חומרה רק בבד״ח הממתין לאישור.');
  assert(canApprove(approver), 'רק מאשר יכול לקבוע חומרת אי-תקינות.');
  assert(approver.id !== form!.performer_user_id, SELF_APPROVAL_MESSAGE);

  const task = await db.completed_tasks.get(taskId);
  assert(!!task && task!.completed_form_id === formId, 'הסעיף לא נמצא');
  assert(task!.result === TaskResult.FAULT, 'ניתן לקבוע חומרה רק לסעיף שסומן "לא תקין".');

  const prev = task!.fault_severity;
  if (prev === severity) return; // no change → no audit noise

  const now = nowIso();
  await db.completed_tasks.update(taskId, {
    fault_severity: severity,
    severity_set_by_id: approver.id,
    severity_set_by_name: approver.full_name,
    severity_set_at: now,
  });
  await logAudit({
    user_id: approver.id,
    user_name: approver.full_name,
    action: 'SET_FAULT_SEVERITY',
    entity_type: 'completed_task',
    entity_id: taskId,
    field: task!.part_name_snapshot,
    old_value: prev ? faultSeverityLabel(prev) : '—',
    new_value: faultSeverityLabel(severity),
  });
  await db.completed_forms.update(formId, { updated_at: now });
}
