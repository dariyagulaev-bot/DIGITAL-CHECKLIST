import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, ensureRoles, makeUser, certifyAllSystems } from '@/test/helpers';
import { RoleName, defaultRepeatFaultRule, type UserWithRoles, type TemplateBlock } from '@/types';
import { createTemplate } from '@/services/templates';
import { addCheckBlock } from '@/services/blocks';
import { resolveSectionKey } from '@/services/sectionIdentity';
import type { CompletedForm } from '@/types';
import { publishTemplate } from '@/services/publish';
import { createDraftForm, getFormTasks } from '@/services/forms';
import {
  getTrendDetectionEnabled,
  setTrendDetectionEnabled,
  isTrendEnabledFor,
  setTrendDetectionOverride,
  getRepeatFaultRule,
  setRepeatFaultRule,
} from '@/services/settings';

/**
 * Phase 0 (Quality layer) — the ONLY structural addition: a stable `section_key`
 * baked onto every check task at form creation. It must be a REAL id (the source
 * block id), identical for "the same section" across different בד״חים and across
 * template versions, and never a positional `pub-N` key. This is the foundation
 * for repeat-fault detection and measurement trends by id (not text).
 */
describe('Phase 0 — stable section identity', () => {
  let admin: UserWithRoles;
  let perf: UserWithRoles;
  let templateId: string;
  let blockA: TemplateBlock;

  const keyOf = async (formId: string, partName: string) =>
    (await getFormTasks(formId)).find((t) => t.part_name_snapshot === partName)?.section_key;

  beforeEach(async () => {
    await resetDb();
    await ensureRoles();
    admin = await makeUser('admin', 'מנהל', [RoleName.ADMIN]);
    perf = await makeUser('perf', 'ישראל', [RoleName.PERFORMER]);
    const t = await createTemplate({ name: 'תבנית' });
    templateId = t.id;
    blockA = await addCheckBlock(templateId, { part_name: 'אזור A', action: 'בדיקה', equipment_items: [] });
    await certifyAllSystems(perf.id);
  });

  it('bakes a real block-id section_key shared across בד״חים (published template)', async () => {
    await publishTemplate(templateId, admin);
    const f1 = await createDraftForm({ templateId, performer: perf });
    const f2 = await createDraftForm({ templateId, performer: perf });
    const k1 = await keyOf(f1, 'אזור A');
    const k2 = await keyOf(f2, 'אזור A');
    expect(k1).toBe(blockA.id);
    expect(k2).toBe(blockA.id); // SAME identity across two separate forms
    expect(k1).not.toMatch(/^pub-/); // a real id, never positional
  });

  it('section_key survives a re-publish / new version for an unchanged section', async () => {
    await publishTemplate(templateId, admin); // v1.0
    const before = await keyOf(await createDraftForm({ templateId, performer: perf }), 'אזור A');
    // Add a second section and re-publish → v1.1 (blocks reordered by count).
    await addCheckBlock(templateId, { part_name: 'אזור B', action: 'בדיקה', equipment_items: [] });
    await publishTemplate(templateId, admin, { bump: 'minor' });
    const after = await keyOf(await createDraftForm({ templateId, performer: perf }), 'אזור A');
    expect(after).toBe(before); // identity stable across versions
    expect(after).toBe(blockA.id);
  });

  it('unpublished (legacy) template still yields a stable block-id section_key', async () => {
    const f = await createDraftForm({ templateId, performer: perf });
    expect(await keyOf(f, 'אזור A')).toBe(blockA.id);
  });
});

describe('Phase 0 — resolveSectionKey (historical backfill core)', () => {
  const form = (blocks: unknown): Pick<CompletedForm, 'template_id' | 'template_snapshot'> =>
    ({ template_id: 'tpl-1', template_snapshot: { blocks } } as unknown as Pick<
      CompletedForm,
      'template_id' | 'template_snapshot'
    >);

  it('takes template_block_id from the block snapshot sharing the task sort_order', () => {
    const f = form([
      { template_block_id: 'blk-a', type: 'check', sort_order: 0 },
      { template_block_id: 'blk-tbl', type: 'table', sort_order: 1 },
      { template_block_id: 'blk-b', type: 'check', sort_order: 2 },
    ]);
    expect(resolveSectionKey(f, { sort_order: 0 })).toBe('blk-a');
    expect(resolveSectionKey(f, { sort_order: 2 })).toBe('blk-b');
  });

  it('falls back to a stable per-template positional key when no block snapshot matches', () => {
    expect(resolveSectionKey(form(undefined), { sort_order: 4 })).toBe('legacy:tpl-1:4');
    expect(resolveSectionKey(form([]), { sort_order: 1 })).toBe('legacy:tpl-1:1');
    expect(resolveSectionKey(undefined, { sort_order: 0 })).toBe('legacy:unknown:0');
  });
});

describe('Phase 0 — quality settings (no behavior change until opted in)', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('trend detection defaults OFF and overrides win over the global switch', async () => {
    expect(await getTrendDetectionEnabled()).toBe(false);
    expect(await isTrendEnabledFor('typeX')).toBe(false);

    await setTrendDetectionEnabled(true);
    expect(await isTrendEnabledFor('typeX')).toBe(true); // global on

    await setTrendDetectionOverride('typeX', false);
    expect(await isTrendEnabledFor('typeX')).toBe(false); // override wins
    expect(await isTrendEnabledFor('typeY')).toBe(true); // others fall back to global

    await setTrendDetectionOverride('typeX', null);
    expect(await isTrendEnabledFor('typeX')).toBe(true); // cleared → back to global
  });

  it('repeat-fault rule defaults to the VERO default and round-trips a valid rule', async () => {
    expect(await getRepeatFaultRule()).toEqual(defaultRepeatFaultRule());

    await setRepeatFaultRule({ mode: 'count_in_last_n', threshold: 3, last_n: 5 });
    const r = await getRepeatFaultRule();
    expect(r.mode).toBe('count_in_last_n');
    expect(r.threshold).toBe(3);
    expect(r.last_n).toBe(5);
  });
});
