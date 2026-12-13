import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, ensureRoles, makeUser, certifyAllSystems } from '@/test/helpers';
import { createTemplate, addTask } from './templates';
import { createDraftForm, getFormTasks, setTaskResult, validateForSubmit } from './forms';
import { RoleName, TaskResult, type UserWithRoles } from '@/types';

describe('documentation-only check section (no_result)', () => {
  let performer: UserWithRoles;

  beforeEach(async () => {
    await resetDb();
    await ensureRoles();
    performer = await makeUser('perf', 'ישראל ישראלי', [RoleName.PERFORMER], 'pw');
  });

  it('does not require תקין/לא תקין and never counts as unmarked/fault', async () => {
    const t = await createTemplate({ name: 'בד״ח עם תיעוד' });
    await addTask(t.id, { part_name: 'מנוע', action: 'בדיקה' }); // normal
    await addTask(t.id, { part_name: 'כננת', action: 'כיול', no_result: true }); // documentation-only
    await certifyAllSystems(performer.id);

    const formId = await createDraftForm({ templateId: t.id, performer });
    const tasks = await getFormTasks(formId);
    const normal = tasks.find((x) => x.part_name_snapshot === 'מנוע')!;
    const doc = tasks.find((x) => x.part_name_snapshot === 'כננת')!;

    // The flag is carried onto the frozen completed task.
    expect(doc.no_result).toBe(true);
    expect(normal.no_result ?? false).toBe(false);

    // Mark ONLY the normal section; leave the documentation section unmarked.
    await setTaskResult(formId, performer.id, normal.id, TaskResult.OK);

    const v = await validateForSubmit(formId);
    // No "unmarked sections" error despite the doc section having no result.
    expect(v.errors.some((e) => e.includes('שלא סומנו'))).toBe(false);
  });

  it('a normal unmarked section still blocks submit', async () => {
    const t = await createTemplate({ name: 'בד״ח רגיל' });
    await addTask(t.id, { part_name: 'מנוע', action: 'בדיקה' });
    await certifyAllSystems(performer.id);
    const formId = await createDraftForm({ templateId: t.id, performer });
    const v = await validateForSubmit(formId);
    expect(v.errors.some((e) => e.includes('שלא סומנו'))).toBe(true);
  });
});
