import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, ensureRoles, makeUser, certifyAllSystems } from '@/test/helpers';
import { db } from '@/data/db';
import {
  addSignature,
  createDraftForm,
  getForm,
  getFormBlocks,
  getFormTasks,
  setTaskResult,
  submitForApproval,
  updateFormMeta,
} from './forms';
import { addTask, createTemplate } from './templates';
import { addBlock } from './blocks';
import { finalizeApproval } from './approval';
import { createSubsystem } from './subsystems';
import { installItem } from './installedItems';
import { upsertSchedule } from './inspectionSchedule';
import { addSpan } from './dates';
import { FormStatus, RoleName, SignerType, TaskResult, type TrackedItemConfig, type UserWithRoles } from '@/types';

const SIG = 'data:image/png;base64,AAAA';
const actor = { id: 'admin1', full_name: 'מנהל' };

describe('maintenance בд״ח — per-instance execution + auto inspection', () => {
  let performer: UserWithRoles;
  let perf2: UserWithRoles;
  let approver: UserWithRoles;

  beforeEach(async () => {
    await resetDb();
    await ensureRoles();
    performer = await makeUser('perf', 'ישראל ישראלי', [RoleName.PERFORMER], 'pw');
    perf2 = await makeUser('perf2', 'דוד כהן', [RoleName.PERFORMER], 'pw');
    approver = await makeUser('appr', 'דנה כהן', [RoleName.APPROVER], 'pw');
  });

  // Certify both performers for every system that exists NOW (after the
  // template's system was created).
  async function certifyBoth() {
    await certifyAllSystems(performer.id);
    await certifyAllSystems(perf2.id);
  }

  async function subsystemTemplate() {
    // Default rank (mirrors the classic certified path); schedule is keyed to it.
    const t = await createTemplate({ name: 'תחזוקת תת-מערכת', kind: 'subsystem' });
    await addTask(t.id, { part_name: 'מנוע', action: 'בדיקה', equipment: 'כפפות' });
    const blk = await addBlock(t.id, 'tracked_item');
    const reqId = (blk.config as TrackedItemConfig).req_id!;
    await certifyBoth();
    return { template: t, reqId };
  }

  it('createDraftForm ties the form AND its blocks to the subsystem instance', async () => {
    const { template, reqId } = await subsystemTemplate();
    const sub = await createSubsystem({
      system_id: template.system_id!, unit_id: null, template_id: template.id, name: 'משאבה A', actor,
    });
    await installItem({
      subsystem_instance_id: sub.id, requirement_block_id: reqId, requirement_name: 'מצבר',
      serial_number: 'SN-1', install_date: '2024-01-01', replacement_cycle: { value: 5, unit: 'years' }, actor,
    });

    const formId = await createDraftForm({
      templateId: template.id, performer, subsystemInstanceId: sub.id,
    });
    const form = await getForm(formId);
    expect(form!.subsystem_instance_id).toBe(sub.id);

    const blocks = await getFormBlocks(formId);
    const tracked = blocks.find((b) => b.type === 'tracked_item');
    expect(tracked).toBeTruthy();
    expect(tracked!.subsystem_instance_id).toBe(sub.id);
    // the requirement key is preserved through the snapshot so items resolve
    expect((tracked!.config_snapshot as TrackedItemConfig).req_id).toBe(reqId);
  });

  it('classic forms are unaffected (no subsystem id leaks in)', async () => {
    const t = await createTemplate({ name: 'בדיקה יומית' });
    await addTask(t.id, { part_name: 'מנוע', action: 'שמן', equipment: 'כפפות' });
    await certifyBoth();
    const formId = await createDraftForm({ templateId: t.id, performer });
    const form = await getForm(formId);
    expect(form!.subsystem_instance_id ?? null).toBeNull();
    const blocks = await getFormBlocks(formId);
    for (const b of blocks) expect(b.subsystem_instance_id ?? null).toBeNull();
  });

  it('approving a maintenance בд״ח records the inspection and recomputes next-due', async () => {
    const { template } = await subsystemTemplate();
    await upsertSchedule(
      { system_id: template.system_id!, rank_id: template.rank_id, frequency: { value: 6, unit: 'months' }, lead_days: 30 },
      actor
    );
    const sub = await createSubsystem({
      system_id: template.system_id!, unit_id: null, template_id: template.id, name: 'משאבה B', actor,
    });

    const formId = await createDraftForm({ templateId: template.id, performer, subsystemInstanceId: sub.id });
    const tasks = await getFormTasks(formId);
    await setTaskResult(formId, performer.id, tasks[0].id, TaskResult.OK);
    await addSignature({ formId, signer: performer, type: SignerType.PERFORMER, signatureData: SIG });
    await updateFormMeta(formId, performer.id, { performer2_id: perf2.id, performer2_name: perf2.full_name });
    await addSignature({ formId, signer: { id: perf2.id, full_name: perf2.full_name }, type: SignerType.PERFORMER2, signatureData: SIG });
    await submitForApproval(formId, performer.id);

    await addSignature({ formId, signer: approver, type: SignerType.APPROVER, signatureData: SIG });
    await finalizeApproval(formId, approver);

    const form = await getForm(formId);
    expect(form!.status).toBe(FormStatus.APPROVED);

    const inst = await db.subsystem_instances.get(sub.id);
    expect(inst!.last_inspection_at).toBe(form!.date);
    expect(inst!.next_inspection_at).toBe(addSpan(form!.date, { value: 6, unit: 'months' }));
  });
});
