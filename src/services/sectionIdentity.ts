import type { CompletedForm, CompletedTask } from '@/types';

/**
 * Quality layer — stable section identity (Phase 0).
 *
 * Resolve the durable `section_key` of a completed check task from its OWN
 * form's frozen template_snapshot. The key is a REAL id, never text:
 *  - preferred: the block snapshot that shares the task's `sort_order` carries
 *    `template_block_id` (for published forms this is the source block id baked
 *    in at publish time; for legacy forms it is the live block id) — an exact,
 *    in-form match;
 *  - fallback (flat/old forms with no block snapshot): a per-template positional
 *    key, still identical across that template's forms.
 *
 * Pure and dependency-free (types only) so it is shared by the DB backfill
 * (db.ts v22) and unit-tested directly.
 */
export function resolveSectionKey(
  form: Pick<CompletedForm, 'template_id' | 'template_snapshot'> | undefined,
  task: Pick<CompletedTask, 'sort_order'>
): string {
  const blocks = form?.template_snapshot?.blocks;
  if (Array.isArray(blocks)) {
    const match = blocks.find(
      (b) => b?.type === 'check' && b.sort_order === task.sort_order && b.template_block_id
    );
    if (match?.template_block_id) return match.template_block_id;
  }
  return `legacy:${form?.template_id ?? 'unknown'}:${task.sort_order}`;
}
