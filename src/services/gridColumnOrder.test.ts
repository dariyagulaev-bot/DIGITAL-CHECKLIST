import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, ensureRoles, makeUser, certifyAllSystems } from '@/test/helpers';
import { createTemplate } from './templates';
import { addBlock, updateBlockConfig, defaultSubsystemGrid, getTemplateBlocks } from './blocks';
import { publishTemplate } from './publish';
import { createDraftForm, getFormBlocks } from './forms';
import { newId } from './ids';
import { RoleName, type TableConfig, type UserWithRoles } from '@/types';

const actor = { id: 'admin1', full_name: 'מנהל' };

/** A subsystem grid with a serial column appended LAST (as the editor's
 *  "add column" does), to reproduce the user's starting state. */
function gridWithSerialLast(): TableConfig {
  const g = defaultSubsystemGrid();
  const serial = { id: newId(), label: 'מספר סידורי', field_type: 'short_text' as const };
  // insert before the last (result) column — mirrors addColumn()
  g.columns = [...g.columns.slice(0, g.columns.length - 1), serial, ...g.columns.slice(g.columns.length - 1)];
  g.title = 'בדיקת מדידה — תתי־מערכות';
  return g;
}

describe('subsystem grid — column reorder reaches new forms', () => {
  let performer: UserWithRoles;

  beforeEach(async () => {
    await resetDb();
    await ensureRoles();
    performer = await makeUser('perf', 'ישראל ישראלי', [RoleName.PERFORMER], 'pw');
  });

  it('moving מספר סידורי to the front is carried into a newly created בд״ח snapshot', async () => {
    const t = await createTemplate({ name: 'בד״ח מדידה' });
    const block = await addBlock(t.id, 'table', gridWithSerialLast());

    // sanity: serial starts NOT first
    const before = block.config as TableConfig;
    expect(before.columns[0].label).not.toBe('מספר סידורי');

    // Reorder: move the serial column to index 0 (what the editor's ▲ does).
    const cols = [...before.columns];
    const si = cols.findIndex((c) => c.label === 'מספר סידורי');
    const [serial] = cols.splice(si, 1);
    cols.unshift(serial);
    await updateBlockConfig(block.id, { ...before, columns: cols });

    // The DRAFT now has serial first.
    const draftBlocks = await getTemplateBlocks(t.id);
    const draftGrid = draftBlocks.find((b) => b.type === 'table')!.config as TableConfig;
    expect(draftGrid.columns[0].label).toBe('מספר סידורי');

    // Publish, then start a NEW form — its frozen snapshot must keep the order.
    await certifyAllSystems(performer.id);
    await publishTemplate(t.id, actor, { bump: 'minor' });
    const formId = await createDraftForm({ templateId: t.id, performer });
    const formBlocks = await getFormBlocks(formId);
    const snap = formBlocks.find((b) => b.type === 'table')!.config_snapshot as TableConfig;
    expect(snap.columns[0].label).toBe('מספר סידורי'); // ← serial is first, next to the row header
  });
});
