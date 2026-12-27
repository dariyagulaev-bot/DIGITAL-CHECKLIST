import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  getTemplate,
  getTemplateTasks,
  updateTask,
  updateTemplate,
} from '@/services/templates';
import {
  addBlock,
  addCheckBlock,
  defaultSubsystemGrid,
  deleteBlock,
  duplicateBlock,
  ensureBlocks,
  getTemplateBlocks,
  moveBlock,
  reorderBlocks,
  updateBlockConfig,
  checkTaskId,
} from '@/services/blocks';
import { newId } from '@/services/ids';
import { fileToManagedDataUrl } from '@/services/images';
import { listSystems } from '@/services/systems';
import { listRanks } from '@/services/ranks';
import { publishTemplate, validateTemplate, buildDraftContent } from '@/services/publish';
import {
  setUsesStages,
  addStage,
  renameStage,
  setStageActive,
  removeStage,
  reorderStages,
} from '@/services/stages';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { Modal, Spinner } from '@/components/ui';
import { Icon, type IconName } from '@/components/Icon';
import { equipmentItemsOf } from '@/exports/labels';
import { BlockContent } from '@/components/BlockContent';
import { TableBlockEditor } from './TableBlockEditor';
import { SubsystemGridEditor } from './SubsystemGridEditor';
import { isSubsystemGrid } from '@/services/measurements';
import type { CompletedBlock, PublishedBlock, PublishedCheckConfig } from '@/types';
import type {
  BlockType,
  EquipmentCalibration,
  EquipmentConfig,
  CustomField,
  FieldsConfig,
  ImageConfig,
  Rank,
  SectionConfig,
  Stage,
  System,
  TableConfig,
  Template,
  TemplateBlock,
  TemplateTask,
  TextConfig,
  TrackedItemConfig,
  ItemDateField,
  TimeUnit,
  OverduePolicy,
  LifeCondition,
  LifeConditionKind,
  HazardSeverity,
} from '@/types';
import { HazardMark } from '@/components/HazardMark';

/** Block-type presentation (label + icon) for the add menu and the list. */
const BLOCK_META: Record<BlockType, { label: string; icon: IconName }> = {
  check: { label: 'סעיף בדיקה', icon: 'clipboard-check' },
  section: { label: 'כותרת / Section', icon: 'file' },
  text: { label: 'טקסט / הוראה', icon: 'pen' },
  table: { label: 'טבלת מדידה', icon: 'layers' },
  fields: { label: 'תת־מערכת / שדות', icon: 'database' },
  image: { label: 'תמונה', icon: 'image' },
  equipment: { label: 'ציוד נדרש', icon: 'settings' },
  tracked_item: { label: 'פריט במעקב', icon: 'clock' },
  divider: { label: 'מפריד', icon: 'grip' },
};
// Blocks available in a classic FORM template.
const ADDABLE_FORM: BlockType[] = ['check', 'section', 'text', 'table', 'fields', 'image', 'equipment', 'divider'];
// A subsystem-maintenance template (kind='subsystem') also offers the
// 'tracked_item' block — a persistent installed item (battery etc.) tracked
// across inspections — in addition to all the form blocks.
const ADDABLE_SUBSYSTEM: BlockType[] = ['check', 'section', 'text', 'table', 'tracked_item', 'fields', 'image', 'equipment', 'divider'];

const UNIT_LABEL: Record<TimeUnit, string> = { days: 'ימים', months: 'חודשים', years: 'שנים' };
const DATE_FIELD_LABEL: Record<ItemDateField, string> = {
  install: 'תאריך התקנה',
  manufacture: 'תאריך ייצור',
  expiry: 'תאריך תפוגה',
  in_service: 'תאריך כניסה לשירות',
  custom: 'תאריך מותאם',
};
const DATE_FIELD_ORDER: ItemDateField[] = ['install', 'manufacture', 'expiry', 'in_service', 'custom'];

type Editing =
  | { kind: 'new-check' }
  | { kind: 'block'; block: TemplateBlock }
  | null;

export default function TemplateEditorPage() {
  const { id } = useParams<{ id: string }>();
  const { notify } = useToast();
  const { user: admin } = useAuth();
  const [template, setTemplate] = useState<Template | null>(null);
  const [blocks, setBlocks] = useState<TemplateBlock[]>([]);
  const [tasks, setTasks] = useState<Map<string, TemplateTask>>(new Map());
  const [systems, setSystems] = useState<System[]>([]);
  const [ranks, setRanks] = useState<Rank[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Editing>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [preview, setPreview] = useState<PublishedBlock[] | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);
  const dragId = useRef<string | null>(null);

  const load = async () => {
    if (!id) return;
    const t = await getTemplate(id);
    setTemplate(t ?? null);
    if (t) await ensureBlocks(t.id);
    const [blks, taskList, sys, rnk] = await Promise.all([
      getTemplateBlocks(id),
      getTemplateTasks(id),
      listSystems(true),
      listRanks(true),
    ]);
    setBlocks(blks);
    setTasks(new Map(taskList.map((x) => [x.id, x])));
    setSystems(sys);
    setRanks(rnk);
    setLoading(false);
  };
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (loading) return <Spinner />;
  if (!template) return <div className="card p-6">הבד״ח לא נמצא.</div>;

  const saveMeta = async (patch: Partial<Template>) => {
    await updateTemplate(template.id, patch);
    load();
  };
  // ---- Work-stage handlers (לפני / אחרי …) ----
  const toggleStages = async (on: boolean) => { await setUsesStages(template.id, on); load(); };
  const addStageH = async () => { await addStage(template.id); load(); };
  const renameStageH = async (stageId: string, name: string) => { await renameStage(template.id, stageId, name); load(); };
  const toggleStageActive = async (stageId: string, active: boolean) => { await setStageActive(template.id, stageId, active); load(); };
  const removeStageH = async (stageId: string) => { if (!confirm('למחוק שלב זה? הוא יוסר מכל הסעיפים.')) return; await removeStage(template.id, stageId); load(); };
  const moveStageH = async (stageId: string, dir: 'up' | 'down') => {
    const ids = (template.stages ?? []).slice().sort((a, b) => a.sort_order - b.sort_order).map((s) => s.id);
    const i = ids.indexOf(stageId);
    const j = dir === 'up' ? i - 1 : i + 1;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    await reorderStages(template.id, ids);
    load();
  };
  const move = async (blockId: string, dir: 'up' | 'down') => {
    await moveBlock(blockId, dir);
    load();
  };
  const remove = async (block: TemplateBlock) => {
    if (!confirm('למחוק רכיב זה?')) return;
    await deleteBlock(block.id);
    load();
  };
  const duplicate = async (block: TemplateBlock) => {
    await duplicateBlock(block.id);
    notify('הרכיב שוכפל', 'ok');
    load();
  };
  const onDrop = async (targetId: string) => {
    const sourceId = dragId.current;
    dragId.current = null;
    if (!sourceId || sourceId === targetId) return;
    const ids = blocks.map((b) => b.id);
    const from = ids.indexOf(sourceId);
    const to = ids.indexOf(targetId);
    if (from < 0 || to < 0) return;
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    await reorderBlocks(template.id, ids);
    load();
  };

  const doPreview = async () => {
    setPreview(await buildDraftContent(template.id));
  };
  const openPublish = async () => {
    const errs = await validateTemplate(template.id);
    if (errs.length) {
      notify('לא ניתן לפרסם — יש לתקן שגיאות', 'error');
      setPublishOpen(true);
      return;
    }
    setPublishOpen(true);
  };

  const pickType = async (type: BlockType) => {
    setAddOpen(false);
    if (type === 'check') {
      setEditing({ kind: 'new-check' });
      return;
    }
    const block = await addBlock(template.id, type);
    await load();
    if (type !== 'divider') setEditing({ kind: 'block', block });
  };

  // Add a sub-system measurement GRID (a 'table' block seeded with the grid config).
  const addGridTable = async () => {
    if (!template) return;
    setAddOpen(false);
    const block = await addBlock(template.id, 'table', defaultSubsystemGrid());
    await load();
    setEditing({ kind: 'block', block });
  };

  // Running number for check blocks (display only — never a DB id).
  let checkNo = 0;

  return (
    <div className="space-y-6">
      {/* Publish toolbar */}
      <section className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="badge border-brand-200 bg-brand-50 text-brand-700">
            גרסה שפורסמה: {template.published?.version ?? '— טרם פורסם'}
          </span>
          {template.has_unpublished_changes && (
            <span className="badge border-pending-200 bg-pending-50 text-pending-700">
              <Icon name="alert" size={12} /> יש שינויים שלא פורסמו
            </span>
          )}
          {template.ever_published === false && (
            <span className="badge border-slate-200 bg-slate-100 text-slate-600">טיוטה — אינו זמין למבצעים</span>
          )}
        </div>
        <div className="flex gap-2">
          <button className="btn-secondary btn-sm gap-1.5" onClick={doPreview}>
            <Icon name="eye" size={16} /> תצוגה מקדימה
          </button>
          <button className="btn-primary btn-sm gap-1.5" onClick={openPublish}>
            <Icon name="check" size={16} /> פרסם גרסה
          </button>
        </div>
      </section>

      {/* Template meta */}
      <section className="card p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-700">פרטי הבד״ח</h2>
          <span className="badge border-slate-200 bg-slate-100 text-slate-500">גרסת עריכה {template.version}</span>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="label">סוג מערכת</label>
            <select className="input" value={template.system_id} onChange={(e) => saveMeta({ system_id: e.target.value })}>
              {systems.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.active ? '' : ' (מושבתת)'}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">דרג בדיקה</label>
            <select className="input" value={template.rank_id ?? ''} onChange={(e) => saveMeta({ rank_id: e.target.value || null })}>
              <option value="">כל הדרגים</option>
              {ranks.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                  {r.active ? '' : ' (מושבת)'}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">שם הבד״ח</label>
            <input className="input" defaultValue={template.name} onBlur={(e) => e.target.value !== template.name && saveMeta({ name: e.target.value })} />
          </div>
          <div>
            <label className="label">תיאור</label>
            <input className="input" defaultValue={template.description} onBlur={(e) => e.target.value !== template.description && saveMeta({ description: e.target.value })} />
          </div>
        </div>
        <label className="mt-3 flex cursor-pointer items-center gap-2">
          <input type="checkbox" className="h-5 w-5" checked={template.active} onChange={(e) => saveMeta({ active: e.target.checked })} />
          <span className="text-sm font-medium text-slate-600">מפורסם למשתמשים</span>
        </label>
      </section>

      {/* בד״ח phase (שלב הבד״ח) — single-select classification */}
      <section className="card p-5">
        <div className="mb-1 flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-700">שלב הבד״ח</h2>
          <label className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" className="h-5 w-5" checked={!!template.uses_stages} onChange={(e) => toggleStages(e.target.checked)} />
            <span className="text-sm font-medium text-slate-600">הפעל בחירת שלב</span>
          </label>
        </div>
        <p className="mb-3 text-[13px] text-ink-500">
          מוסיף בראש הבד״ח בחירה יחידה (Radio) — המבצע בוחר אפשרות אחת (למשל "לפני הכנה" / "אחרי הכנה") וממלא בד״ח <b>אחד רגיל</b>. זהו סיווג של הבד״ח ולא חלוקה לשתי בדיקות. השמות ניתנים לעריכה; השם נשמר בארכיון, ב-PDF וב-Excel.
        </p>
        {template.uses_stages && (
          <div className="space-y-2">
            {(template.stages ?? []).slice().sort((a, b) => a.sort_order - b.sort_order).map((s, i, arr) => (
              <div key={s.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                <span className="badge border-slate-200 bg-white text-slate-500">שלב {i + 1}</span>
                <input
                  className="input !min-h-0 flex-1 !py-1.5 text-[14px]"
                  defaultValue={s.name}
                  key={s.name}
                  onBlur={(e) => e.target.value.trim() && e.target.value !== s.name && renameStageH(s.id, e.target.value.trim())}
                  placeholder="שם השלב"
                />
                <label className="flex items-center gap-1.5 text-[12.5px] text-ink-600">
                  <input type="checkbox" className="h-4 w-4" checked={s.active} onChange={(e) => toggleStageActive(s.id, e.target.checked)} /> פעיל
                </label>
                <button className="btn-ghost !p-2" title="העלה" disabled={i === 0} onClick={() => moveStageH(s.id, 'up')}><Icon name="up" size={15} /></button>
                <button className="btn-ghost !p-2" title="הורד" disabled={i === arr.length - 1} onClick={() => moveStageH(s.id, 'down')}><Icon name="down" size={15} /></button>
                <button className="btn-ghost !p-2 text-fault-600" title="מחק" onClick={() => removeStageH(s.id)}><Icon name="trash" size={15} /></button>
              </div>
            ))}
            <button className="btn-secondary btn-sm gap-1.5" onClick={addStageH}><Icon name="plus" size={14} /> הוסף שלב</button>
          </div>
        )}
      </section>

      {/* Blocks */}
      <section className="card p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-700">רכיבי הבד״ח ({blocks.length})</h2>
          <div className="relative">
            <button className="btn-primary btn-sm gap-1.5" onClick={() => setAddOpen((o) => !o)}>
              <Icon name="plus" size={16} /> הוסף רכיב
            </button>
            {addOpen && (
              <>
                <div className="fixed inset-0 z-20" onClick={() => setAddOpen(false)} />
                <div className="absolute left-0 z-30 mt-1 w-56 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
                  {(template.kind === 'subsystem' ? ADDABLE_SUBSYSTEM : ADDABLE_FORM).map((type) => (
                    <button
                      key={type}
                      className="flex w-full items-center gap-2.5 px-3 py-2.5 text-right text-[14px] text-ink-800 hover:bg-brand-50"
                      onClick={() => pickType(type)}
                    >
                      <Icon name={BLOCK_META[type].icon} size={16} className="text-ink-400" />
                      {BLOCK_META[type].label}
                    </button>
                  ))}
                  <button
                    className="flex w-full items-center gap-2.5 border-t border-slate-100 px-3 py-2.5 text-right text-[14px] text-ink-800 hover:bg-brand-50"
                    onClick={addGridTable}
                  >
                    <Icon name="layers" size={16} className="text-ink-400" />
                    טבלת תתי־מערכת (מדידה)
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        <div className="space-y-2">
          {blocks.map((b, i) => {
            if (b.type === 'check') checkNo += 1;
            return (
              <BlockRow
                key={b.id}
                block={b}
                index={i}
                total={blocks.length}
                checkNo={b.type === 'check' ? checkNo : null}
                task={b.type === 'check' ? tasks.get(checkTaskId(b) ?? '') : undefined}
                onDragStart={() => (dragId.current = b.id)}
                onDropOn={() => onDrop(b.id)}
                onEdit={() => setEditing({ kind: 'block', block: b })}
                onMove={(d) => move(b.id, d)}
                onDuplicate={() => duplicate(b)}
                onRemove={() => remove(b)}
                onImage={(src) => setLightbox(src)}
              />
            );
          })}
          {blocks.length === 0 && (
            <div className="py-8 text-center text-slate-400">אין רכיבים. הוסף רכיב ראשון.</div>
          )}
        </div>
      </section>

      {/* Editors */}
      {editing?.kind === 'new-check' && (
        <CheckEditor
          templateId={template.id}
          task={null}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
          notify={notify}
        />
      )}
      {editing?.kind === 'block' && editing.block.type === 'check' && (
        <CheckEditor
          templateId={template.id}
          task={tasks.get(checkTaskId(editing.block) ?? '') ?? null}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
          notify={notify}
        />
      )}
      {editing?.kind === 'block' && editing.block.type === 'section' && (
        <SectionEditor block={editing.block} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />
      )}
      {editing?.kind === 'block' && editing.block.type === 'text' && (
        <TextEditor block={editing.block} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />
      )}
      {editing?.kind === 'block' && editing.block.type === 'equipment' && (
        <EquipmentEditor block={editing.block} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />
      )}
      {editing?.kind === 'block' && editing.block.type === 'fields' && (
        <FieldsEditor block={editing.block} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />
      )}
      {editing?.kind === 'block' && editing.block.type === 'image' && (
        <ImageEditor block={editing.block} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} notify={notify} />
      )}
      {editing?.kind === 'block' && editing.block.type === 'tracked_item' && (
        <TrackedItemEditor block={editing.block} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />
      )}
      {editing?.kind === 'block' && editing.block.type === 'table' && isSubsystemGrid(editing.block.config as TableConfig) && (
        <SubsystemGridEditor
          block={editing.block}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      )}
      {editing?.kind === 'block' && editing.block.type === 'table' && !isSubsystemGrid(editing.block.config as TableConfig) && (
        <TableBlockEditor
          block={editing.block}
          systemId={template.system_id}
          rankId={template.rank_id}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
          notify={notify}
        />
      )}

      {preview && (
        <PreviewModal
          blocks={preview}
          stages={template.uses_stages ? (template.stages ?? []).filter((s) => s.active).slice().sort((a, b) => a.sort_order - b.sort_order) : []}
          onClose={() => setPreview(null)}
        />
      )}
      {publishOpen && admin && (
        <PublishDialog
          templateId={template.id}
          actor={{ id: admin.id, full_name: admin.full_name }}
          firstPublish={!template.published}
          onClose={() => setPublishOpen(false)}
          onPublished={() => { setPublishOpen(false); load(); }}
          notify={notify}
        />
      )}

      <Modal open={!!lightbox} onClose={() => setLightbox(null)} title="תמונה" maxWidth="max-w-3xl">
        {lightbox && <img src={lightbox} alt="" className="w-full rounded-lg" />}
      </Modal>
    </div>
  );
}

/** Preview the draft as the performer would see it (read-only, no real form). */
function PreviewModal({ blocks, stages, onClose }: { blocks: PublishedBlock[]; stages: Stage[]; onClose: () => void }) {
  // Render one list of blocks (checks grouped into a table), reused per stage.
  const renderGroup = (list: PublishedBlock[], keyPrefix: string): React.ReactNode[] => {
    const nodes: React.ReactNode[] = [];
    let checks: PublishedCheckConfig[] = [];
    const flush = (k: string) => {
      if (!checks.length) return;
      const group = checks;
      checks = [];
      nodes.push(
        <div key={`${keyPrefix}-c${k}`} className="overflow-x-auto">
          <table className="w-full min-w-[480px] border-collapse text-right text-sm">
            <thead>
              <tr className="bg-slate-800 text-white">
                <th className="border border-slate-300 p-2">שם האזור</th>
                <th className="border border-slate-300 p-2">פעולה</th>
                <th className="border border-slate-300 p-2">ציוד נדרש</th>
                <th className="border border-slate-300 p-2 text-center">תוצאה</th>
              </tr>
            </thead>
            <tbody>
              {group.map((c, i) => (
                <tr key={i}>
                  <td className="border border-slate-300 p-2 font-medium">{c.part_name}</td>
                  <td className="border border-slate-300 p-2">{c.action}</td>
                  <td className="border border-slate-300 p-2">{(c.equipment_items ?? []).join(', ') || c.equipment || 'ללא'}</td>
                  <td className="border border-slate-300 p-2 text-center text-ink-300">{(c as PublishedCheckConfig).no_result ? 'תיעוד בלבד' : 'תקין / לא תקין'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    };
    list.forEach((b, i) => {
      if (b.type === 'check') checks.push(b.config as PublishedCheckConfig);
      else {
        flush(`b${i}`);
        const pseudo = {
          id: `${keyPrefix}-prev-${i}`,
          completed_form_id: 'preview',
          template_block_id: `${keyPrefix}-prev-${i}`,
          type: b.type,
          sort_order: i,
          config_snapshot: b.config,
        } as CompletedBlock;
        nodes.push(<BlockContent key={`${keyPrefix}-${i}`} block={pseudo} context="execution" editable={false} />);
      }
    });
    flush('end');
    return nodes;
  };

  const nodes: React.ReactNode[] = [];
  // Phase selector (single-select) at the top — read-only in preview.
  if (stages.length > 0) {
    nodes.push(
      <div key="phase" className="rounded-xl border border-slate-200 bg-slate-50 p-3">
        <div className="mb-2 text-[14px] font-bold text-ink-700">שלב הבד״ח <span className="font-normal text-fault-600">*</span></div>
        <div className="flex flex-wrap gap-2">
          {stages.map((s) => (
            <span key={s.id} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[14px] text-ink-600">
              <span className="inline-block h-4 w-4 rounded-full border-2 border-slate-300" /> {s.name}
            </span>
          ))}
        </div>
        <p className="mt-1.5 text-[12px] text-ink-400">המבצע בוחר אפשרות אחת בלבד; הבד״ח ממולא פעם אחת.</p>
      </div>
    );
  }
  nodes.push(...renderGroup(blocks, 'all'));
  return (
    <Modal open onClose={onClose} title="תצוגה מקדימה — כפי שהמבצע יראה" maxWidth="max-w-3xl">
      <div className="space-y-3">{nodes}</div>
      <p className="mt-3 text-[12.5px] text-ink-400">תצוגה מקדימה בלבד — אינה יוצרת בד״ח אמיתי ואינה משפיעה על מספור/סטטיסטיקות.</p>
    </Modal>
  );
}

function PublishDialog({
  templateId,
  actor,
  firstPublish,
  onClose,
  onPublished,
  notify,
}: {
  templateId: string;
  actor: { id: string; full_name: string };
  firstPublish: boolean;
  onClose: () => void;
  onPublished: () => void;
  notify: (m: string, k?: 'ok' | 'error' | 'info') => void;
}) {
  const [errors, setErrors] = useState<string[] | null>(null);
  const [bump, setBump] = useState<'minor' | 'major'>('minor');
  const [summary, setSummary] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    validateTemplate(templateId).then(setErrors).catch(() => setErrors([]));
  }, [templateId]);

  const publish = async () => {
    setBusy(true);
    try {
      const v = await publishTemplate(templateId, actor, { bump, summary });
      notify(`פורסמה גרסה ${v}`, 'ok');
      onPublished();
    } catch (e) {
      notify((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const ok = errors !== null && errors.length === 0;
  return (
    <Modal open onClose={onClose} title="פרסום גרסת תבנית" tone="primary" icon="check" maxWidth="max-w-lg">
      <div className="space-y-4">
        {errors === null ? (
          <Spinner />
        ) : errors.length > 0 ? (
          <div className="rounded-lg border border-fault-200 bg-fault-50 p-3">
            <div className="mb-1 flex items-center gap-1.5 font-bold text-fault-700"><Icon name="alert" size={16} /> יש לתקן לפני פרסום:</div>
            <ul className="list-disc pr-5 text-[13px] text-fault-700">
              {errors.map((er, i) => <li key={i}>{er}</li>)}
            </ul>
          </div>
        ) : (
          <>
            <div className="rounded-lg border border-ok-200 bg-ok-50 px-3 py-2 text-[13px] font-medium text-ok-700">
              התבנית תקינה ומוכנה לפרסום.
            </div>
            {!firstPublish && (
              <div>
                <label className="label">סוג הגרסה</label>
                <div className="flex gap-2">
                  <label className={`flex-1 cursor-pointer rounded-lg border px-3 py-2 text-sm ${bump === 'minor' ? 'border-brand-400 bg-brand-50 text-brand-700' : 'border-slate-300'}`}>
                    <input type="radio" className="hidden" checked={bump === 'minor'} onChange={() => setBump('minor')} /> עדכון משני (x.Y)
                  </label>
                  <label className={`flex-1 cursor-pointer rounded-lg border px-3 py-2 text-sm ${bump === 'major' ? 'border-brand-400 bg-brand-50 text-brand-700' : 'border-slate-300'}`}>
                    <input type="radio" className="hidden" checked={bump === 'major'} onChange={() => setBump('major')} /> גרסה ראשית (X.0)
                  </label>
                </div>
              </div>
            )}
            <div>
              <label className="label">תקציר שינויים (אופציונלי)</label>
              <textarea className="input min-h-[70px]" value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="מה השתנה בגרסה זו…" />
            </div>
          </>
        )}
        <div className="flex gap-3">
          <button className="btn-primary flex-1" disabled={!ok || busy} onClick={publish}>פרסם</button>
          <button className="btn-ghost" onClick={onClose}>סגור</button>
        </div>
      </div>
    </Modal>
  );
}

/** One row in the block list with a type-specific summary + actions. */
function BlockRow({
  block,
  index,
  total,
  checkNo,
  task,
  onDragStart,
  onDropOn,
  onEdit,
  onMove,
  onDuplicate,
  onRemove,
  onImage,
}: {
  block: TemplateBlock;
  index: number;
  total: number;
  checkNo: number | null;
  task?: TemplateTask;
  onDragStart: () => void;
  onDropOn: () => void;
  onEdit: () => void;
  onMove: (d: 'up' | 'down') => void;
  onDuplicate: () => void;
  onRemove: () => void;
  onImage: (src: string) => void;
}) {
  const meta = BLOCK_META[block.type];
  const editable = block.type !== 'divider';
  return (
    <div
      draggable
      onDragStart={onDragStart}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDropOn}
      className={`flex items-center gap-3 rounded-xl border p-3 ${
        block.type === 'section' ? 'border-brand-200 bg-brand-50/50' : 'border-slate-200 bg-white'
      }`}
    >
      <span className="cursor-grab text-slate-400" title="גרור לשינוי סדר">⠿</span>
      <span className="flex h-7 min-w-7 items-center justify-center rounded-full bg-slate-100 px-1.5 text-xs font-bold text-slate-600">
        {checkNo ?? <Icon name={meta.icon} size={14} />}
      </span>
      <div className="min-w-0 flex-1">
        <BlockSummary block={block} task={task} onImage={onImage} />
      </div>
      <div className="flex items-center gap-1">
        <button className="btn-ghost !p-2 text-sm" onClick={() => onMove('up')} disabled={index === 0} title="העלה">▲</button>
        <button className="btn-ghost !p-2 text-sm" onClick={() => onMove('down')} disabled={index === total - 1} title="הורד">▼</button>
        <button className="btn-ghost !p-2" onClick={onDuplicate} title="שכפל"><Icon name="layers" size={15} /></button>
        {editable && <button className="link" onClick={onEdit}>ערוך</button>}
        <button className="link text-fault-700" onClick={onRemove}>מחק</button>
      </div>
    </div>
  );
}

function BlockSummary({ block, task, onImage }: { block: TemplateBlock; task?: TemplateTask; onImage: (src: string) => void }) {
  const meta = BLOCK_META[block.type];
  switch (block.type) {
    case 'check':
      return task ? (
        <div className="flex items-center gap-2">
          {task.image_data && (
            <button type="button" onClick={() => onImage(task.image_data!)} title="הגדל">
              <img src={task.image_data} alt="" className="h-10 w-10 rounded-lg border border-slate-200 object-cover" />
            </button>
          )}
          <div className="min-w-0">
            <div className="font-semibold text-slate-800">{task.part_name}</div>
            <div className="truncate text-sm text-slate-500">{task.action} · ציוד: {task.equipment || 'ללא'}</div>
          </div>
        </div>
      ) : (
        <span className="text-slate-400">סעיף בדיקה</span>
      );
    case 'section':
      return <div className="text-[15px] font-extrabold text-brand-800">{(block.config as SectionConfig).title || 'כותרת'}</div>;
    case 'text':
      return <div className="truncate text-sm text-ink-700"><span className="font-semibold text-ink-500">הוראה: </span>{(block.config as TextConfig).text || '—'}</div>;
    case 'table': {
      const c = block.config as TableConfig;
      return (
        <div>
          <div className="font-semibold text-slate-800">{c.title || 'טבלת מדידה'}</div>
          <div className="text-sm text-slate-500">
            {c.rows.length} שורות × {c.columns.length} עמודות
            {(c.rules?.length ?? 0) > 0 && <span className="text-brand-600"> · {c.rules!.length} חוקי מדידה</span>}
            {c.duration_label && <span> · משך: {c.duration_label}</span>}
          </div>
        </div>
      );
    }
    case 'fields': {
      const c = block.config as FieldsConfig;
      return (
        <div>
          <div className="font-semibold text-slate-800">{c.title || 'תת־מערכת / שדות'}</div>
          <div className="truncate text-sm text-slate-500">
            {c.fields.length ? c.fields.map((f) => f.label).join(' · ') : 'ללא שדות'}
          </div>
        </div>
      );
    }
    case 'image': {
      const c = block.config as ImageConfig;
      return (
        <div className="flex items-center gap-2">
          {c.image_data ? (
            <button type="button" onClick={() => onImage(c.image_data!)} title="הגדל">
              <img src={c.image_data} alt="" className="h-10 w-10 rounded-lg border border-slate-200 object-cover" />
            </button>
          ) : (
            <Icon name="image" size={18} className="text-slate-400" />
          )}
          <div className="min-w-0">
            <div className="font-semibold text-slate-800">{c.title || 'תמונה'}</div>
            {c.description && <div className="truncate text-sm text-slate-500">{c.description}</div>}
          </div>
        </div>
      );
    }
    case 'equipment': {
      const c = block.config as EquipmentConfig;
      return (
        <div>
          <div className="font-semibold text-slate-800">{c.title || 'ציוד נדרש'}</div>
          <div className="truncate text-sm text-slate-500">{c.items.length ? c.items.join(' · ') : 'ללא פריטים'}</div>
        </div>
      );
    }
    case 'tracked_item': {
      const c = block.config as TrackedItemConfig;
      const cyc = c.replacement_cycle ? ` · מחזור ${c.replacement_cycle.value} ${UNIT_LABEL[c.replacement_cycle.unit]}` : '';
      return (
        <div>
          <div className="font-semibold text-slate-800">{c.name || 'פריט במעקב'}</div>
          <div className="truncate text-sm text-slate-500">
            פריט מותקן
            {cyc}
            {c.overdue_policy === 'block' && <span className="text-fault-600"> · חוסם סגירה בפיגור</span>}
          </div>
        </div>
      );
    }
    case 'divider':
      return <div className="text-center text-sm text-slate-400">— מפריד —</div>;
    default:
      return <span>{meta.label}</span>;
  }
}

// ---------------------------------------------------------------------------
// Editors
// ---------------------------------------------------------------------------

function EditorModal({
  title,
  onClose,
  onSubmit,
  busy,
  children,
}: {
  title: string;
  onClose: () => void;
  onSubmit: () => void;
  busy?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Modal
      open
      draggable
      onClose={onClose}
      title={title}
      footer={
        <div className="flex gap-3">
          <button type="button" className="btn-primary flex-1" disabled={busy} onClick={onSubmit}>שמור</button>
          <button type="button" className="btn-ghost" onClick={onClose}>ביטול</button>
        </div>
      }
    >
      {children}
    </Modal>
  );
}

/** Classic check-section editor (area / action / equipment / image). */
function CheckEditor({
  templateId,
  task,
  onClose,
  onSaved,
  notify,
}: {
  templateId: string;
  task: TemplateTask | null;
  onClose: () => void;
  onSaved: () => void;
  notify: (m: string, k?: 'ok' | 'error' | 'info') => void;
}) {
  const [partName, setPartName] = useState(task?.part_name ?? '');
  const [action, setAction] = useState(task?.action ?? '');
  const [equipmentItems, setEquipmentItems] = useState<string[]>(() => {
    const list = equipmentItemsOf(task?.equipment_items, task?.equipment);
    return list.length ? list : [''];
  });
  // Per-item calibration, aligned by index with equipmentItems. null = this item
  // does not require calibration. Seeded from the task's saved calibration.
  const [cal, setCal] = useState<(EquipmentCalibration | null)[]>(() => {
    const list = equipmentItemsOf(task?.equipment_items, task?.equipment);
    const src = task?.equipment_calibration ?? [];
    const n = list.length || 1;
    return Array.from({ length: n }, (_, i) => src[i] ?? null);
  });
  const [image, setImage] = useState<string | null>(task?.image_data ?? null);
  const [noResult, setNoResult] = useState<boolean>(task?.no_result ?? false);
  // Optional safety warning on this item (visual only — never affects the result).
  const [hazardOn, setHazardOn] = useState<boolean>(!!task?.hazard);
  const [hazardSev, setHazardSev] = useState<HazardSeverity>(task?.hazard?.severity ?? 'danger');
  const [hazardNote, setHazardNote] = useState<string>(task?.hazard?.note ?? '');
  const [busy, setBusy] = useState(false);

  const setItem = (i: number, val: string) => setEquipmentItems((prev) => prev.map((v, idx) => (idx === i ? val : v)));
  const patchCal = (i: number, p: Partial<EquipmentCalibration> | null) =>
    setCal((prev) =>
      prev.map((c, idx) =>
        idx !== i ? c : p === null ? null : { ...(c ?? {}), requires_calibration: true, ...p }
      )
    );
  const addItem = () => {
    setEquipmentItems((prev) => [...prev, '']);
    setCal((prev) => [...prev, null]);
  };
  const removeItem = (i: number) => {
    setEquipmentItems((prev) => (prev.length <= 1 ? [''] : prev.filter((_, idx) => idx !== i)));
    setCal((prev) => (prev.length <= 1 ? [null] : prev.filter((_, idx) => idx !== i)));
  };
  const moveItem = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    const swap = <T,>(arr: T[]): T[] => {
      if (j < 0 || j >= arr.length) return arr;
      const next = [...arr];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    };
    setEquipmentItems((prev) => swap(prev));
    setCal((prev) => swap(prev));
  };

  const pickImage = async (file: File | null) => {
    if (!file) return;
    try {
      setImage(await fileToManagedDataUrl(file));
    } catch (e) {
      notify((e as Error).message, 'error');
    }
  };

  const save = async () => {
    if (!partName.trim() || !action.trim()) {
      notify('יש למלא שם אזור ופעולה', 'error');
      return;
    }
    // Pass the raw (index-aligned) items + calibration; the service trims blanks
    // and keeps the calibration aligned, dropping it entirely when unused.
    const hazard = hazardOn ? { severity: hazardSev, note: hazardNote.trim() || undefined } : null;
    setBusy(true);
    try {
      if (task) {
        await updateTask(task.id, { part_name: partName, action, equipment_items: equipmentItems, equipment_calibration: cal, image_data: image, no_result: noResult, hazard });
      } else {
        await addCheckBlock(templateId, { part_name: partName, action, equipment_items: equipmentItems, equipment_calibration: cal, image_data: image, no_result: noResult, hazard });
      }
      onSaved();
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <EditorModal title={task ? 'עריכת סעיף בדיקה' : 'סעיף בדיקה חדש'} onClose={onClose} onSubmit={save} busy={busy}>
      <div className="space-y-4">
        <div>
          <label className="label">שם האזור</label>
          <input className="input" value={partName} onChange={(e) => setPartName(e.target.value)} autoFocus />
        </div>
        <div>
          <label className="label">פעולה</label>
          <input className="input" value={action} onChange={(e) => setAction(e.target.value)} />
        </div>
        <div>
          <label className="label">ציוד נדרש</label>
          <div className="space-y-2">
            {equipmentItems.map((val, i) => {
              const c = cal[i];
              const needsCal = !!c?.requires_calibration;
              return (
                <div key={i} className="rounded-lg border border-slate-200 bg-slate-50/60 p-2">
                  <div className="flex items-center gap-1.5">
                    <input className="input flex-1" value={val} placeholder={`פריט ציוד ${i + 1}`} onChange={(e) => setItem(i, e.target.value)} />
                    <button type="button" className="btn-ghost !min-h-0 !px-1.5 !py-1.5" onClick={() => moveItem(i, -1)} disabled={i === 0}><Icon name="up" size={15} /></button>
                    <button type="button" className="btn-ghost !min-h-0 !px-1.5 !py-1.5" onClick={() => moveItem(i, 1)} disabled={i === equipmentItems.length - 1}><Icon name="down" size={15} /></button>
                    <button type="button" className="btn-ghost !min-h-0 !px-1.5 !py-1.5 text-fault-600" onClick={() => removeItem(i)}><Icon name="trash" size={15} /></button>
                  </div>
                  {/* Calibration — the admin only declares WHETHER this equipment
                      type needs calibration. The performer enters the physical
                      item's serial number + expiry when running the בד״ח. */}
                  <label className="mt-1.5 flex cursor-pointer items-center gap-2 text-[13px] text-ink-700">
                    <input
                      type="checkbox"
                      className="h-4 w-4"
                      checked={needsCal}
                      disabled={!val.trim()}
                      onChange={(e) => patchCal(i, e.target.checked ? { requires_calibration: true } : null)}
                    />
                    <Icon name="shield-check" size={14} className={needsCal ? 'text-brand-600' : 'text-ink-400'} />
                    דורש כיול
                  </label>
                  {needsCal && (
                    <div className="mt-1 pr-6 text-[11.5px] text-ink-400">
                      המבצע יזין מספר סידורי ותוקף כיול בעת ביצוע הבד״ח (שדות חובה).
                    </div>
                  )}
                </div>
              );
            })}
            <button type="button" className="btn-secondary btn-sm gap-1.5" onClick={addItem}><Icon name="plus" size={15} /> הוסף פריט ציוד</button>
          </div>
        </div>
        <div>
          <label className="label">תמונה מתארת (אופציונלי)</label>
          <div className="flex items-center gap-3">
            {image && <img src={image} alt="" className="h-16 w-16 rounded-lg border border-slate-200 object-cover" />}
            <label className="btn-outline cursor-pointer">
              {image ? 'החלף תמונה' : 'בחר תמונה'}
              <input type="file" accept="image/png,image/jpeg,image/jpg,image/webp" className="hidden" onChange={(e) => pickImage(e.target.files?.[0] ?? null)} />
            </label>
            {image && <button type="button" className="btn-ghost text-fault-700" onClick={() => setImage(null)}>הסר</button>}
          </div>
        </div>
        <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 bg-slate-50/60 p-3">
          <input type="checkbox" className="mt-0.5 h-5 w-5" checked={noResult} onChange={(e) => setNoResult(e.target.checked)} />
          <span>
            <span className="text-sm font-medium text-ink-700">סעיף תיעוד בלבד — ללא תקין/לא תקין</span>
            <span className="mt-0.5 block text-[12px] text-ink-500">
              מתאים לרישום ציוד/כיול שאינו דורש הכרעת תקין/לא תקין. המבצע ימלא את הנתונים (מספר סידורי, תוקף כיול…) אך לא יתבקש לסמן תוצאה, והסעיף לא ייחשב כתקלה.
            </span>
          </span>
        </label>

        {/* Optional safety warning (visual only). */}
        <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
          <label className="flex cursor-pointer items-start gap-2">
            <input type="checkbox" className="mt-0.5 h-5 w-5" checked={hazardOn} onChange={(e) => setHazardOn(e.target.checked)} />
            <span>
              <span className="text-sm font-medium text-ink-700">סמן כסעיף מסוכן — אזהרת בטיחות</span>
              <span className="mt-0.5 block text-[12px] text-ink-500">
                מציג סימון אזהרה קטן ובולט על הסעיף (למבצע ובהדפסה). חזותי בלבד — אינו משפיע על תוצאת הבדיקה.
              </span>
            </span>
          </label>
          {hazardOn && (
            <div className="mt-3 space-y-3 pr-7">
              <div>
                <label className="label">דרגת חומרה</label>
                <div className="flex flex-wrap gap-1.5">
                  {([
                    ['danger', 'סכנה'],
                    ['warning', 'אזהרה'],
                    ['caution', 'זהירות'],
                    ['notice', 'הודעה'],
                  ] as [HazardSeverity, string][]).map(([sev, lbl]) => (
                    <button
                      key={sev}
                      type="button"
                      onClick={() => setHazardSev(sev)}
                      className={`rounded-md border px-3 py-1.5 text-[13px] font-semibold transition ${
                        hazardSev === sev ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-200 bg-white text-ink-500'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="label">הערת בטיחות קצרה (אופציונלי)</label>
                <input
                  className="input"
                  value={hazardNote}
                  maxLength={120}
                  placeholder="למשל: מתח חשמלי — נתק ונעל את המפסק לפני פתיחה"
                  onChange={(e) => setHazardNote(e.target.value)}
                />
              </div>
              <div>
                <span className="mb-1 block text-[12px] text-ink-500">תצוגה מקדימה</span>
                <HazardMark hazard={{ severity: hazardSev, note: hazardNote.trim() || undefined }} />
              </div>
            </div>
          )}
        </div>
      </div>
    </EditorModal>
  );
}

function SectionEditor({ block, onClose, onSaved }: { block: TemplateBlock; onClose: () => void; onSaved: () => void }) {
  const cfg = block.config as SectionConfig;
  const [title, setTitle] = useState(cfg.title ?? '');
  const [collapsible, setCollapsible] = useState(!!cfg.collapsible);
  const save = async () => {
    await updateBlockConfig(block.id, { title: title.trim() || 'כותרת', collapsible });
    onSaved();
  };
  return (
    <EditorModal title="כותרת / Section" onClose={onClose} onSubmit={save}>
      <div className="space-y-4">
        <div>
          <label className="label">כותרת</label>
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus placeholder="למשל: בדיקות מקדימות" />
        </div>
        <label className="flex cursor-pointer items-center gap-2">
          <input type="checkbox" className="h-5 w-5" checked={collapsible} onChange={(e) => setCollapsible(e.target.checked)} />
          <span className="text-sm text-ink-600">ניתן לקיפול בזמן ביצוע (בד״ח ארוך)</span>
        </label>
      </div>
    </EditorModal>
  );
}

function TextEditor({ block, onClose, onSaved }: { block: TemplateBlock; onClose: () => void; onSaved: () => void }) {
  const cfg = block.config as TextConfig;
  const [text, setText] = useState(cfg.text ?? '');
  const save = async () => {
    await updateBlockConfig(block.id, { text: text.trim() });
    onSaved();
  };
  return (
    <EditorModal title="טקסט / הוראה" onClose={onClose} onSubmit={save}>
      <div>
        <label className="label">תוכן ההוראה</label>
        <textarea className="input min-h-[130px]" value={text} onChange={(e) => setText(e.target.value)} autoFocus placeholder="למשל: יש לבצע את המדידה לאחר 4 שעות עבודה רצופות." />
      </div>
    </EditorModal>
  );
}

function EquipmentEditor({ block, onClose, onSaved }: { block: TemplateBlock; onClose: () => void; onSaved: () => void }) {
  const cfg = block.config as EquipmentConfig;
  const [title, setTitle] = useState(cfg.title ?? 'ציוד נדרש');
  const [items, setItems] = useState<string[]>(cfg.items.length ? cfg.items : ['']);
  const setItem = (i: number, v: string) => setItems((p) => p.map((x, idx) => (idx === i ? v : x)));
  const add = () => setItems((p) => [...p, '']);
  const removeI = (i: number) => setItems((p) => (p.length <= 1 ? [''] : p.filter((_, idx) => idx !== i)));
  const moveI = (i: number, dir: -1 | 1) => setItems((p) => { const j = i + dir; if (j < 0 || j >= p.length) return p; const n = [...p]; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const save = async () => {
    await updateBlockConfig(block.id, { title: title.trim() || 'ציוד נדרש', items: items.map((s) => s.trim()).filter(Boolean) });
    onSaved();
  };
  return (
    <EditorModal title="ציוד נדרש" onClose={onClose} onSubmit={save}>
      <div className="space-y-4">
        <div>
          <label className="label">כותרת</label>
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div>
          <label className="label">פריטים</label>
          <div className="space-y-2">
            {items.map((val, i) => (
              <div key={i} className="flex items-center gap-1.5">
                <input className="input flex-1" value={val} placeholder={`פריט ${i + 1}`} onChange={(e) => setItem(i, e.target.value)} />
                <button type="button" className="btn-ghost !min-h-0 !px-1.5 !py-1.5" onClick={() => moveI(i, -1)} disabled={i === 0}><Icon name="up" size={15} /></button>
                <button type="button" className="btn-ghost !min-h-0 !px-1.5 !py-1.5" onClick={() => moveI(i, 1)} disabled={i === items.length - 1}><Icon name="down" size={15} /></button>
                <button type="button" className="btn-ghost !min-h-0 !px-1.5 !py-1.5 text-fault-600" onClick={() => removeI(i)}><Icon name="trash" size={15} /></button>
              </div>
            ))}
            <button type="button" className="btn-secondary btn-sm gap-1.5" onClick={add}><Icon name="plus" size={15} /> הוסף פריט</button>
          </div>
        </div>
      </div>
    </EditorModal>
  );
}

const FIELD_TYPES: { v: CustomField['field_type']; label: string }[] = [
  { v: 'short_text', label: 'טקסט' },
  { v: 'long_text', label: 'טקסט ארוך' },
  { v: 'number', label: 'מספר' },
  { v: 'decimal', label: 'מספר עשרוני' },
  { v: 'date', label: 'תאריך' },
  { v: 'time', label: 'שעה' },
  { v: 'bool', label: 'כן / לא' },
  { v: 'select', label: 'רשימת בחירה' },
];

/** Editor for a custom-field group (תת־מערכת): the admin defines its own fields
 *  (name + type + required) — serial number, model, מק״ט … — with no code change. */
function FieldsEditor({ block, onClose, onSaved }: { block: TemplateBlock; onClose: () => void; onSaved: () => void }) {
  const cfg = block.config as FieldsConfig;
  const [title, setTitle] = useState(cfg.title ?? 'תת־מערכת');
  const [description, setDescription] = useState(cfg.description ?? '');
  const [fields, setFields] = useState<CustomField[]>(
    cfg.fields?.length ? cfg.fields.map((f) => ({ ...f })) : [{ id: newId(), label: 'מספר סידורי', field_type: 'short_text', required: true }]
  );
  const patch = (i: number, p: Partial<CustomField>) => setFields((arr) => arr.map((f, idx) => (idx === i ? { ...f, ...p } : f)));
  const add = () => setFields((arr) => [...arr, { id: newId(), label: '', field_type: 'short_text', required: false }]);
  const removeI = (i: number) => setFields((arr) => (arr.length <= 1 ? arr : arr.filter((_, idx) => idx !== i)));
  const moveI = (i: number, dir: -1 | 1) => setFields((arr) => { const j = i + dir; if (j < 0 || j >= arr.length) return arr; const n = [...arr]; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const save = async () => {
    const clean = fields
      .map((f) => ({ ...f, label: f.label.trim(), options: f.field_type === 'select' ? (f.options ?? []).map((o) => o.trim()).filter(Boolean) : undefined, unit: f.unit?.trim() || undefined }))
      .filter((f) => f.label);
    await updateBlockConfig(block.id, { title: title.trim() || 'תת־מערכת', description: description.trim() || undefined, fields: clean } as FieldsConfig);
    onSaved();
  };
  return (
    <EditorModal title="תת־מערכת / שדות מותאמים" onClose={onClose} onSubmit={save}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label">שם הקבוצה / תת־מערכת</label>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="למשל: משאבה A" autoFocus />
          </div>
          <div>
            <label className="label">תיאור (רשות)</label>
            <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
        </div>
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="label !mb-0">שדות</label>
            <button type="button" className="btn-secondary btn-sm gap-1.5" onClick={add}><Icon name="plus" size={14} /> הוסף שדה</button>
          </div>
          <div className="space-y-2">
            {fields.map((f, i) => (
              <div key={f.id} className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <input className="input !min-h-0 min-w-[140px] flex-1 !py-1.5 text-[14px]" value={f.label} onChange={(e) => patch(i, { label: e.target.value })} placeholder="שם השדה (מספר סידורי / דגם / מק״ט…)" />
                  <select className="input !min-h-0 w-36 !py-1.5 text-[14px]" value={f.field_type} onChange={(e) => patch(i, { field_type: e.target.value as CustomField['field_type'] })}>
                    {FIELD_TYPES.map((t) => <option key={t.v} value={t.v}>{t.label}</option>)}
                  </select>
                  <label className="flex items-center gap-1.5 text-[12.5px] text-ink-600">
                    <input type="checkbox" className="h-4 w-4" checked={!!f.required} onChange={(e) => patch(i, { required: e.target.checked })} /> חובה
                  </label>
                  <button type="button" className="btn-ghost !p-1.5" disabled={i === 0} onClick={() => moveI(i, -1)}><Icon name="up" size={14} /></button>
                  <button type="button" className="btn-ghost !p-1.5" disabled={i === fields.length - 1} onClick={() => moveI(i, 1)}><Icon name="down" size={14} /></button>
                  <button type="button" className="btn-ghost !p-1.5 text-fault-600" disabled={fields.length <= 1} onClick={() => removeI(i)}><Icon name="trash" size={14} /></button>
                </div>
                {(f.field_type === 'number' || f.field_type === 'decimal') && (
                  <input className="input !min-h-0 mt-2 w-40 !py-1.5 text-[13px]" value={f.unit ?? ''} onChange={(e) => patch(i, { unit: e.target.value })} placeholder="יחידה (V, A, °C…)" />
                )}
                {f.field_type === 'select' && (
                  <input className="input !min-h-0 mt-2 !py-1.5 text-[13px]" value={(f.options ?? []).join(', ')} onChange={(e) => patch(i, { options: e.target.value.split(',').map((s) => s.trim()) })} placeholder="אפשרויות, מופרדות בפסיק" />
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </EditorModal>
  );
}

function ImageEditor({ block, onClose, onSaved, notify }: { block: TemplateBlock; onClose: () => void; onSaved: () => void; notify: (m: string, k?: 'ok' | 'error' | 'info') => void }) {
  const cfg = block.config as ImageConfig;
  const [image, setImage] = useState<string | null>(cfg.image_data);
  const [title, setTitle] = useState(cfg.title ?? '');
  const [description, setDescription] = useState(cfg.description ?? '');
  const [showExec, setShowExec] = useState(cfg.show_in_execution !== false);
  const [showPdf, setShowPdf] = useState(cfg.show_in_pdf !== false);
  const pick = async (file: File | null) => {
    if (!file) return;
    try { setImage(await fileToManagedDataUrl(file)); } catch (e) { notify((e as Error).message, 'error'); }
  };
  const save = async () => {
    await updateBlockConfig(block.id, { image_data: image, title: title.trim(), description: description.trim(), show_in_execution: showExec, show_in_pdf: showPdf });
    onSaved();
  };
  return (
    <EditorModal title="תמונה" onClose={onClose} onSubmit={save}>
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          {image && <img src={image} alt="" className="h-20 w-20 rounded-lg border border-slate-200 object-cover" />}
          <label className="btn-outline cursor-pointer">
            {image ? 'החלף תמונה' : 'בחר תמונה'}
            <input type="file" accept="image/png,image/jpeg,image/jpg,image/webp" className="hidden" onChange={(e) => pick(e.target.files?.[0] ?? null)} />
          </label>
          {image && <button type="button" className="btn-ghost text-fault-700" onClick={() => setImage(null)}>הסר</button>}
        </div>
        <div>
          <label className="label">כותרת (אופציונלי)</label>
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div>
          <label className="label">תיאור (אופציונלי)</label>
          <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div className="flex flex-wrap gap-4">
          <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={showExec} onChange={(e) => setShowExec(e.target.checked)} /><span className="text-sm text-ink-600">הצג בזמן ביצוע</span></label>
          <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={showPdf} onChange={(e) => setShowPdf(e.target.checked)} /><span className="text-sm text-ink-600">הצג ב-PDF/הדפסה</span></label>
        </div>
      </div>
    </EditorModal>
  );
}

/**
 * Editor for a 'tracked_item' block — the *definition* (requirement) of a
 * persistent installed item inside a physical subsystem (battery, filter…).
 * It declares WHAT item must be installed and its replacement policy; the
 * actual physical item (serial, dates, replacement history) lives in
 * `installed_items`, scoped to each physical subsystem instance.
 */
function TrackedItemEditor({ block, onClose, onSaved }: { block: TemplateBlock; onClose: () => void; onSaved: () => void }) {
  const cfg = block.config as TrackedItemConfig;
  const [name, setName] = useState(cfg.name ?? '');
  const [description, setDescription] = useState(cfg.description ?? '');
  const [dateFields, setDateFields] = useState<ItemDateField[]>(cfg.date_fields?.length ? cfg.date_fields : ['install']);
  const [customLabel, setCustomLabel] = useState(cfg.custom_date_label ?? '');
  const [requireSerial, setRequireSerial] = useState(cfg.require_serial !== false);
  const [requirePart, setRequirePart] = useState(!!cfg.require_part_no);
  const [hasCycle, setHasCycle] = useState(!!cfg.replacement_cycle);
  const [cycleVal, setCycleVal] = useState<number>(cfg.replacement_cycle?.value ?? 5);
  const [cycleUnit, setCycleUnit] = useState<TimeUnit>(cfg.replacement_cycle?.unit ?? 'years');
  const [anchor, setAnchor] = useState(cfg.replacement_anchor ?? 'install');
  const [leadDays, setLeadDays] = useState<number>(cfg.alert_lead_days ?? 30);
  const [policy, setPolicy] = useState<OverduePolicy>(cfg.overdue_policy ?? 'warn');
  // Phase 2 — additional COUNTER life conditions (hours / cycles / custom).
  const [lifeConds, setLifeConds] = useState<LifeCondition[]>(
    (cfg.life_conditions ?? []).filter((c) => c.kind !== 'time').map((c) => ({ ...c }))
  );

  const addLifeCond = (kind: LifeConditionKind) =>
    setLifeConds((prev) => [...prev, { id: newId(), kind, limit: kind === 'hours' ? 500 : 1000, lead: 0 }]);
  const updateLifeCond = (id: string, patch: Partial<LifeCondition>) =>
    setLifeConds((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const removeLifeCond = (id: string) => setLifeConds((prev) => prev.filter((c) => c.id !== id));

  const toggleDate = (f: ItemDateField) =>
    setDateFields((prev) => (prev.includes(f) ? prev.filter((x) => x !== f) : [...prev, f]));

  const save = async () => {
    const ordered = DATE_FIELD_ORDER.filter((f) => dateFields.includes(f));
    const cleanConds = lifeConds
      .filter((c) => (c.limit ?? 0) > 0 && (c.kind !== 'custom' || (c.label ?? '').trim()))
      .map((c) => ({
        id: c.id,
        kind: c.kind,
        label: c.label?.trim() || undefined,
        limit: Math.max(1, Math.round(c.limit ?? 0)),
        unit_label: c.unit_label?.trim() || undefined,
        lead: Math.max(0, Math.round(c.lead ?? 0)),
      }));
    const next: TrackedItemConfig = {
      req_id: cfg.req_id ?? newId(),
      name: name.trim() || 'פריט במעקב',
      description: description.trim() || undefined,
      date_fields: ordered.length ? ordered : ['install'],
      custom_date_label: ordered.includes('custom') ? (customLabel.trim() || 'תאריך') : undefined,
      require_serial: requireSerial,
      require_part_no: requirePart,
      replacement_cycle: hasCycle ? { value: Math.max(1, cycleVal), unit: cycleUnit } : null,
      replacement_anchor: anchor,
      alert_lead_days: Math.max(0, leadDays),
      overdue_policy: policy,
      life_conditions: cleanConds.length ? cleanConds : undefined,
    };
    await updateBlockConfig(block.id, next);
    onSaved();
  };

  const KIND_LABEL: Record<LifeConditionKind, string> = {
    time: 'זמן',
    hours: 'שעות הפעלה',
    cycles: 'מחזורים / הפעלות',
    custom: 'מונה מותאם',
  };

  return (
    <EditorModal title="פריט במעקב (פריט מותקן)" onClose={onClose} onSubmit={save}>
      <div className="space-y-4">
        <div className="rounded-lg border border-brand-100 bg-brand-50/60 px-3 py-2 text-[12.5px] text-ink-600">
          כאן מגדירים <b>סוג</b> הפריט ומדיניות ההחלפה. הפריט הפיזי עצמו (מספר סידורי, תאריכים, היסטוריית החלפות) מנוהל בכל תת־מערכת פיזית בנפרד, ונשמר בין בד״חים.
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label">שם הפריט</label>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="למשל: מצבר / מסנן" autoFocus />
          </div>
          <div>
            <label className="label">תיאור (רשות)</label>
            <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
        </div>

        <div>
          <label className="label">תאריכים שיוזנו עבור הפריט</label>
          <div className="flex flex-wrap gap-2">
            {DATE_FIELD_ORDER.map((f) => {
              const on = dateFields.includes(f);
              return (
                <button
                  type="button"
                  key={f}
                  onClick={() => toggleDate(f)}
                  className={`rounded-lg border px-3 py-1.5 text-[13px] ${on ? 'border-brand-400 bg-brand-50 text-brand-700' : 'border-slate-300 text-ink-600'}`}
                >
                  {on ? '✓ ' : ''}{DATE_FIELD_LABEL[f]}
                </button>
              );
            })}
          </div>
          <p className="mt-1 text-[11.5px] text-ink-400">תאריך הכניסה ל-VERO נרשם אוטומטית בעת ההתקנה ואינו נבחר כאן.</p>
          {dateFields.includes('custom') && (
            <input className="input mt-2" value={customLabel} onChange={(e) => setCustomLabel(e.target.value)} placeholder="שם התאריך המותאם" />
          )}
        </div>

        <div className="flex flex-wrap gap-4">
          <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={requireSerial} onChange={(e) => setRequireSerial(e.target.checked)} /><span className="text-sm text-ink-600">מספר סידורי חובה</span></label>
          <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={requirePart} onChange={(e) => setRequirePart(e.target.checked)} /><span className="text-sm text-ink-600">מק״ט חובה</span></label>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <label className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" className="h-5 w-5" checked={hasCycle} onChange={(e) => setHasCycle(e.target.checked)} />
            <span className="text-sm font-medium text-ink-700">מחזור החלפה</span>
          </label>
          {hasCycle && (
            <div className="mt-3 space-y-3">
              <div className="flex flex-wrap items-end gap-2">
                <div>
                  <label className="label">כל</label>
                  <input type="number" min={1} className="input w-24" value={cycleVal} onChange={(e) => setCycleVal(Number(e.target.value))} />
                </div>
                <div>
                  <label className="label">יחידה</label>
                  <select className="input w-32" value={cycleUnit} onChange={(e) => setCycleUnit(e.target.value as TimeUnit)}>
                    {(['days', 'months', 'years'] as TimeUnit[]).map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}
                  </select>
                </div>
                <div className="flex-1">
                  <label className="label">נספר מ־</label>
                  <select className="input" value={anchor} onChange={(e) => setAnchor(e.target.value as NonNullable<TrackedItemConfig['replacement_anchor']>)}>
                    <option value="install">תאריך התקנה</option>
                    <option value="manufacture">תאריך ייצור</option>
                    <option value="in_service">תאריך כניסה לשירות</option>
                  </select>
                </div>
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label className="label">התראה מראש (ימים)</label>
                  <input type="number" min={0} className="input w-28" value={leadDays} onChange={(e) => setLeadDays(Number(e.target.value))} />
                </div>
                <div className="flex-1">
                  <label className="label">בפיגור החלפה</label>
                  <div className="flex gap-2">
                    <label className={`flex-1 cursor-pointer rounded-lg border px-3 py-2 text-[13px] ${policy === 'warn' ? 'border-brand-400 bg-brand-50 text-brand-700' : 'border-slate-300 text-ink-600'}`}>
                      <input type="radio" className="hidden" checked={policy === 'warn'} onChange={() => setPolicy('warn')} /> אזהרה (ניתן להמשיך)
                    </label>
                    <label className={`flex-1 cursor-pointer rounded-lg border px-3 py-2 text-[13px] ${policy === 'block' ? 'border-fault-400 bg-fault-50 text-fault-700' : 'border-slate-300 text-ink-600'}`}>
                      <input type="radio" className="hidden" checked={policy === 'block'} onChange={() => setPolicy('block')} /> חוסם סגירה
                    </label>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Phase 2 — additional life limits (counters): "earliest wins" */}
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-ink-700">מגבלות חיים נוספות</span>
            <div className="flex gap-1.5">
              {(['hours', 'cycles', 'custom'] as LifeConditionKind[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => addLifeCond(k)}
                  className="rounded-lg border border-slate-300 px-2.5 py-1 text-[12px] text-ink-600 hover:border-brand-400 hover:text-brand-700"
                >
                  + {KIND_LABEL[k]}
                </button>
              ))}
            </div>
          </div>
          <p className="mt-1 text-[11.5px] text-ink-400">
            מעבר למחזור הזמן — הפריט מגיע לסוף חיים גם לפי שעות/מחזורים/מונה. VERO קובע לפי התנאי המוקדם ביותר.
          </p>
          {lifeConds.length > 0 && (
            <div className="mt-3 space-y-2">
              {lifeConds.map((c) => (
                <div key={c.id} className="flex flex-wrap items-end gap-2 rounded-lg border border-slate-200 bg-white p-2.5">
                  <span className="badge border-brand-200 bg-brand-50 text-brand-700">{KIND_LABEL[c.kind]}</span>
                  {c.kind === 'custom' && (
                    <div>
                      <label className="label">שם המונה</label>
                      <input
                        className="input w-40"
                        value={c.label ?? ''}
                        onChange={(e) => updateLifeCond(c.id, { label: e.target.value })}
                        placeholder="למשל: הפעלות משאבה"
                      />
                    </div>
                  )}
                  <div>
                    <label className="label">מגבלה</label>
                    <input
                      type="number"
                      min={1}
                      className="input w-28"
                      value={c.limit ?? 0}
                      onChange={(e) => updateLifeCond(c.id, { limit: Number(e.target.value) })}
                    />
                  </div>
                  <div>
                    <label className="label">יחידה</label>
                    <input
                      className="input w-28"
                      value={c.unit_label ?? ''}
                      onChange={(e) => updateLifeCond(c.id, { unit_label: e.target.value })}
                      placeholder={c.kind === 'hours' ? 'שעות' : c.kind === 'cycles' ? 'מחזורים' : 'יחידות'}
                    />
                  </div>
                  <div>
                    <label className="label">התראה מראש</label>
                    <input
                      type="number"
                      min={0}
                      className="input w-24"
                      value={c.lead ?? 0}
                      onChange={(e) => updateLifeCond(c.id, { lead: Number(e.target.value) })}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => removeLifeCond(c.id)}
                    className="btn-secondary btn-sm text-fault-600"
                  >
                    הסר
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </EditorModal>
  );
}
