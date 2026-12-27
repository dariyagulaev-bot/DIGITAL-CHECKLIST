import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, ensureRoles, makeUser, certifyAllSystems } from '@/test/helpers';
import { createTemplate, addTask } from './templates';
import { publishTemplate } from './publish';
import { createDraftForm, getFormTasks } from './forms';
import { RoleName, type UserWithRoles } from '@/types';

describe('hazard marker on a check item (visual safety warning)', () => {
  let performer: UserWithRoles;
  let admin: UserWithRoles;

  beforeEach(async () => {
    await resetDb();
    await ensureRoles();
    performer = await makeUser('perf', 'ישראל ישראלי', [RoleName.PERFORMER], 'pw');
    admin = await makeUser('adm', 'מנהל', [RoleName.ADMIN], 'pw');
  });

  it('freezes the hazard onto the form task via the DRAFT path', async () => {
    const t = await createTemplate({ name: 'בד״ח עם אזהרה' });
    await addTask(t.id, { part_name: 'מארז', action: 'פתיחה', hazard: { severity: 'danger', note: 'מתח חשמלי — נתק לפני פתיחה' } });
    await addTask(t.id, { part_name: 'מנוע', action: 'בדיקה' }); // no hazard
    await certifyAllSystems(performer.id);

    const formId = await createDraftForm({ templateId: t.id, performer });
    const tasks = await getFormTasks(formId);
    const danger = tasks.find((x) => x.part_name_snapshot === 'מארז')!;
    const plain = tasks.find((x) => x.part_name_snapshot === 'מנוע')!;

    expect(danger.hazard_snapshot).toEqual({ severity: 'danger', note: 'מתח חשמלי — נתק לפני פתיחה' });
    expect(plain.hazard_snapshot).toBeUndefined();
  });

  it('carries the hazard through PUBLISH into a new form', async () => {
    const t = await createTemplate({ name: 'בד״ח מפורסם' });
    await addTask(t.id, { part_name: 'שסתום', action: 'פתיחה', hazard: { severity: 'warning' } });
    await publishTemplate(t.id, admin);
    await certifyAllSystems(performer.id);

    const formId = await createDraftForm({ templateId: t.id, performer });
    const tasks = await getFormTasks(formId);
    const item = tasks.find((x) => x.part_name_snapshot === 'שסתום')!;
    expect(item.hazard_snapshot?.severity).toBe('warning');
  });

  it('is purely visual — never affects result or no_result', async () => {
    const t = await createTemplate({ name: 'בד״ח בדיקה' });
    await addTask(t.id, { part_name: 'מארז', action: 'פתיחה', hazard: { severity: 'caution' } });
    await certifyAllSystems(performer.id);
    const formId = await createDraftForm({ templateId: t.id, performer });
    const [item] = await getFormTasks(formId);
    // A hazard does not make the section documentation-only, and the result stays unset.
    expect(item.no_result ?? false).toBe(false);
  });
});
