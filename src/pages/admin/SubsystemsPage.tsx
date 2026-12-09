import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { listSystems } from '@/services/systems';
import { listUnitsBySystem } from '@/services/units';
import { listSubsystemTemplates } from '@/services/templates';
import { getTemplateBlocks } from '@/services/blocks';
import {
  listSubsystems,
  createSubsystem,
  updateSubsystem,
  reorderSubsystems,
  resolveSubsystem,
  type ResolvedSubsystem,
} from '@/services/subsystems';
import { itemHistory, currentItems } from '@/services/installedItems';
import { itemValidity, itemValidityLabel, scheduleStatusLabel, spanLabel, requirementKey } from '@/services/maintenance';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { Modal, Spinner } from '@/components/ui';
import { Icon } from '@/components/Icon';
import { InstalledItemFormModal } from '@/components/InstalledItemForm';
import type {
  InstalledItem,
  ItemValidity,
  ScheduleStatus,
  SubsystemStatus,
  System,
  Template,
  TemplateBlock,
  TrackedItemConfig,
  Unit,
} from '@/types';

type Actor = { id: string; full_name: string };

// ---- small presentation helpers -------------------------------------------

const STATUS_BADGE: Record<SubsystemStatus, { label: string; cls: string }> = {
  ok: { label: 'תקין', cls: 'border-ok-200 bg-ok-50 text-ok-700' },
  attention: { label: 'דורש התייחסות', cls: 'border-pending-200 bg-pending-50 text-pending-700' },
  fault: { label: 'תקלה', cls: 'border-fault-200 bg-fault-50 text-fault-700' },
};

function validityCls(v: ItemValidity): string {
  switch (v) {
    case 'valid':
      return 'border-ok-200 bg-ok-50 text-ok-700';
    case 'approaching':
      return 'border-pending-200 bg-pending-50 text-pending-700';
    case 'due_today':
      return 'border-pending-300 bg-pending-100 text-pending-800';
    case 'overdue':
      return 'border-fault-200 bg-fault-50 text-fault-700';
    default:
      return 'border-slate-200 bg-slate-100 text-slate-500';
  }
}

function scheduleCls(s: ScheduleStatus): string {
  switch (s) {
    case 'valid':
      return 'text-ok-700';
    case 'approaching':
    case 'due_today':
      return 'text-pending-700';
    case 'overdue':
      return 'text-fault-700';
    default:
      return 'text-ink-400';
  }
}

export default function SubsystemsPage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const actor: Actor = { id: user?.id ?? '', full_name: user?.full_name ?? '' };

  const [systems, setSystems] = useState<System[]>([]);
  const [systemId, setSystemId] = useState('');
  const [units, setUnits] = useState<Unit[]>([]);
  const [unitFilter, setUnitFilter] = useState<string>('ALL'); // 'ALL' | 'NONE' | unitId
  const [templates, setTemplates] = useState<Template[]>([]);
  const [resolved, setResolved] = useState<ResolvedSubsystem[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<ResolvedSubsystem | null>(null);
  const [managing, setManaging] = useState<ResolvedSubsystem | null>(null);

  // Load systems once.
  useEffect(() => {
    listSystems(true).then((sys) => {
      setSystems(sys);
      if (sys.length) setSystemId(sys.find((s) => s.active)?.id ?? sys[0].id);
    });
  }, []);

  // When the system changes, load its units + subsystem templates.
  useEffect(() => {
    if (!systemId) return;
    Promise.all([listUnitsBySystem(systemId, true), listSubsystemTemplates(systemId)]).then(([u, t]) => {
      setUnits(u);
      setTemplates(t);
    });
    setUnitFilter('ALL');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [systemId]);

  const load = async () => {
    if (!systemId) {
      setResolved([]);
      return;
    }
    setResolved(null);
    const list = await listSubsystems({ systemId, includeInactive: true });
    const res = await Promise.all(list.map((s) => resolveSubsystem(s)));
    setResolved(res);
  };
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [systemId]);

  const unitName = useMemo(() => new Map(units.map((u) => [u.id, u.name])), [units]);
  const tplName = useMemo(() => new Map(templates.map((t) => [t.id, t.name])), [templates]);

  const visible = useMemo(() => {
    const list = resolved ?? [];
    if (unitFilter === 'ALL') return list;
    if (unitFilter === 'NONE') return list.filter((r) => r.instance.unit_id == null);
    return list.filter((r) => r.instance.unit_id === unitFilter);
  }, [resolved, unitFilter]);

  const toggleActive = async (r: ResolvedSubsystem) => {
    await updateSubsystem(r.instance.id, { active: !r.instance.active }, actor);
    load();
  };

  const move = async (index: number, dir: -1 | 1) => {
    const ids = (resolved ?? []).map((r) => r.instance.id);
    const j = index + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[index], ids[j]] = [ids[j], ids[index]];
    await reorderSubsystems(ids);
    load();
  };

  const noTemplates = templates.length === 0;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-bold text-ink-900">תתי־מערכת פיזיות</h2>
          <p className="text-[13px] text-ink-500">
            ניהול תתי־מערכת פיזיות אמיתיות — כל אחת עם פריטים מותקנים, תוקף והיסטוריה משלה, הנשמרים בין בד״חים.
          </p>
        </div>
        <button
          className="btn-primary btn-sm gap-1.5"
          onClick={() => setCreating(true)}
          disabled={!systemId || noTemplates}
          title={noTemplates ? 'יש ליצור קודם תבנית תת־מערכת' : undefined}
        >
          <Icon name="plus" size={16} /> תת־מערכת חדשה
        </button>
      </div>

      {/* System + unit filters */}
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <div>
          <label className="label">מערכת</label>
          <select className="input !min-h-[38px] !py-1.5" value={systemId} onChange={(e) => setSystemId(e.target.value)}>
            {systems.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.active ? '' : ' (מושבתת)'}
              </option>
            ))}
          </select>
        </div>
        {units.length > 0 && (
          <div>
            <label className="label">יחידה</label>
            <select className="input !min-h-[38px] !py-1.5" value={unitFilter} onChange={(e) => setUnitFilter(e.target.value)}>
              <option value="ALL">כל היחידות</option>
              <option value="NONE">ללא שיוך ליחידה</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                  {u.active ? '' : ' (מושבתת)'}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {noTemplates && systemId && (
        <div className="card mb-4 border-r-2 border-r-pending-500 p-4 text-[13.5px] text-ink-600">
          למערכת זו אין תבנית תת־מערכת. צור תבנית (סעיפי בדיקה + פריטים במעקב) בלשונית
          <b className="mx-1">תבניות תת־מערכת</b>
          שבמסך ניהול הבד״חים.
        </div>
      )}

      {resolved === null ? (
        <Spinner />
      ) : visible.length === 0 ? (
        <div className="card p-8 text-center text-ink-500">אין תתי־מערכת להצגה.</div>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {visible.map((r) => {
            const idx = (resolved ?? []).findIndex((x) => x.instance.id === r.instance.id);
            const badge = STATUS_BADGE[r.status];
            return (
              <div key={r.instance.id} className={`card p-4 ${r.instance.active ? '' : 'opacity-60'}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="mb-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] font-semibold text-brand-700">
                      <span className="inline-flex items-center gap-1">
                        <Icon name="database" size={12} /> {tplName.get(r.instance.template_id) ?? 'תבנית חסרה'}
                      </span>
                      {r.instance.unit_id && (
                        <span className="inline-flex items-center gap-1 text-ink-400">
                          <Icon name="layers" size={12} /> {unitName.get(r.instance.unit_id) ?? '—'}
                        </span>
                      )}
                    </div>
                    <Link to={`/admin/subsystems/${r.instance.id}`} className="text-[15px] font-bold text-ink-900 hover:text-brand-700 hover:underline">
                      {r.instance.name}
                    </Link>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12.5px]">
                      <span className="text-ink-500">
                        פריטים: {r.itemsValidCount}/{r.itemsTotal} בתוקף
                      </span>
                      <span className={scheduleCls(r.schedule_status)}>
                        בדיקה: {scheduleStatusLabel(r.schedule_status)}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <span className={`badge ${badge.cls}`}>{badge.label}</span>
                    {!r.instance.active && (
                      <span className="badge border-slate-200 bg-slate-100 text-slate-500">מושבתת</span>
                    )}
                  </div>
                </div>

                {/* current items quick view */}
                {r.items.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {r.items.map((ri) => (
                      <span key={ri.item.id} className={`badge ${validityCls(ri.validity)}`} title={ri.item.serial_number || undefined}>
                        {ri.item.requirement_name_snapshot}: {itemValidityLabel(ri.validity)}
                      </span>
                    ))}
                  </div>
                )}

                <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3 text-[13px]">
                  <Link to={`/admin/subsystems/${r.instance.id}`} className="link">
                    תיק תת־מערכת
                  </Link>
                  <button className="link" onClick={() => setManaging(r)}>
                    פריטים מותקנים
                  </button>
                  <button className="link" onClick={() => setEditing(r)}>
                    עריכה
                  </button>
                  <button className="link" onClick={() => toggleActive(r)}>
                    {r.instance.active ? 'השבת' : 'הפעל'}
                  </button>
                  <div className="ms-auto flex items-center gap-1">
                    <button className="btn-ghost !p-1.5" disabled={idx <= 0} onClick={() => move(idx, -1)} title="העלה">
                      <Icon name="up" size={15} />
                    </button>
                    <button className="btn-ghost !p-1.5" disabled={idx >= (resolved?.length ?? 0) - 1} onClick={() => move(idx, 1)} title="הורד">
                      <Icon name="down" size={15} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {creating && (
        <SubsystemEditModal
          mode="create"
          systemId={systemId}
          units={units}
          templates={templates}
          actor={actor}
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            load();
          }}
          notify={notify}
        />
      )}
      {editing && (
        <SubsystemEditModal
          mode="edit"
          systemId={systemId}
          units={units}
          templates={templates}
          actor={actor}
          existing={editing.instance}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
          notify={notify}
        />
      )}
      {managing && (
        <ItemsManagerModal
          resolved={managing}
          actor={actor}
          onClose={() => setManaging(null)}
          onChanged={load}
          notify={notify}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Create / edit a physical subsystem instance
// ---------------------------------------------------------------------------

function SubsystemEditModal({
  mode,
  systemId,
  units,
  templates,
  actor,
  existing,
  onClose,
  onSaved,
  notify,
}: {
  mode: 'create' | 'edit';
  systemId: string;
  units: Unit[];
  templates: Template[];
  actor: Actor;
  existing?: import('@/types').SubsystemInstance;
  onClose: () => void;
  onSaved: () => void;
  notify: (m: string, k?: 'ok' | 'error' | 'info') => void;
}) {
  const [name, setName] = useState(existing?.name ?? '');
  const [templateId, setTemplateId] = useState(existing?.template_id ?? templates[0]?.id ?? '');
  const [unitId, setUnitId] = useState<string>(existing?.unit_id ?? '');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!name.trim()) {
      notify('יש להזין שם לתת־המערכת', 'error');
      return;
    }
    if (!templateId) {
      notify('יש לבחור תבנית', 'error');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'create') {
        await createSubsystem({
          system_id: systemId,
          unit_id: unitId || null,
          template_id: templateId,
          name: name.trim(),
          actor,
        });
        notify('תת־המערכת נוצרה', 'ok');
      } else if (existing) {
        await updateSubsystem(existing.id, { name: name.trim(), template_id: templateId, unit_id: unitId || null }, actor);
        notify('נשמר', 'ok');
      }
      onSaved();
    } catch (e) {
      notify((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={mode === 'create' ? 'תת־מערכת חדשה' : 'עריכת תת־מערכת'}
      icon="database"
      footer={
        <div className="flex gap-3">
          <button className="btn-primary flex-1" disabled={busy} onClick={save}>
            שמור
          </button>
          <button className="btn-ghost" onClick={onClose}>
            ביטול
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="label">שם תת־המערכת</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="למשל: משאבה A / מצברים ראשיים" autoFocus />
        </div>
        <div>
          <label className="label">תבנית תחזוקה</label>
          <select className="input" value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
            {templates.length === 0 && <option value="">— אין תבניות —</option>}
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
                {t.active ? '' : ' (טיוטה)'}
              </option>
            ))}
          </select>
          <p className="mt-1 text-[11.5px] text-ink-400">התבנית מגדירה מה לבדוק; הנתונים של תת־המערכת הזו נשמרים בנפרד.</p>
        </div>
        {units.length > 0 && (
          <div>
            <label className="label">יחידה (רשות)</label>
            <select className="input" value={unitId} onChange={(e) => setUnitId(e.target.value)}>
              <option value="">ללא שיוך ליחידה</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Installed-items manager — per tracked_item requirement of the template
// ---------------------------------------------------------------------------

interface Requirement {
  blockId: string;
  config: TrackedItemConfig;
}

function ItemsManagerModal({
  resolved,
  actor,
  onClose,
  onChanged,
  notify,
}: {
  resolved: ResolvedSubsystem;
  actor: Actor;
  onClose: () => void;
  onChanged: () => void;
  notify: (m: string, k?: 'ok' | 'error' | 'info') => void;
}) {
  const instance = resolved.instance;
  const [reqs, setReqs] = useState<Requirement[] | null>(null);
  const [current, setCurrent] = useState<Map<string, InstalledItem>>(new Map());
  const [form, setForm] = useState<{ req: Requirement; replacing?: InstalledItem } | null>(null);
  const [history, setHistory] = useState<{ req: Requirement; rows: InstalledItem[] } | null>(null);

  const load = async () => {
    const blocks = await getTemplateBlocks(instance.template_id);
    const r: Requirement[] = blocks
      .filter((b: TemplateBlock) => b.type === 'tracked_item')
      .map((b) => {
        const config = b.config as TrackedItemConfig;
        return { blockId: requirementKey(b.id, config), config };
      });
    setReqs(r);
    // Current active items keyed by requirement_block_id.
    const items = await currentItems(instance.id);
    setCurrent(new Map(items.map((it) => [it.requirement_block_id, it])));
  };
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [instance.id]);

  const openHistory = async (req: Requirement) => {
    const rows = await itemHistory(instance.id, req.blockId);
    setHistory({ req, rows });
  };

  return (
    <Modal open onClose={onClose} title={`פריטים מותקנים — ${instance.name}`} icon="clock" maxWidth="max-w-2xl">
      {reqs === null ? (
        <Spinner />
      ) : reqs.length === 0 ? (
        <div className="py-6 text-center text-ink-500">
          התבנית של תת־מערכת זו אינה כוללת פריטים במעקב.
        </div>
      ) : (
        <div className="space-y-3">
          {reqs.map((req) => {
            const item = current.get(req.blockId);
            return (
              <ItemRow
                key={req.blockId}
                req={req}
                item={item}
                onInstall={() => setForm({ req })}
                onReplace={() => item && setForm({ req, replacing: item })}
                onEdit={() => item && setForm({ req, replacing: undefined })}
                onHistory={() => openHistory(req)}
              />
            );
          })}
        </div>
      )}

      {form && (
        <InstalledItemFormModal
          instanceId={instance.id}
          req={form.req}
          existing={form.replacing === undefined ? current.get(form.req.blockId) : undefined}
          replacing={form.replacing}
          actor={actor}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            load();
            onChanged();
          }}
          notify={notify}
        />
      )}
      {history && (
        <HistoryModal req={history.req} rows={history.rows} onClose={() => setHistory(null)} />
      )}
    </Modal>
  );
}

function ItemRow({
  req,
  item,
  onInstall,
  onReplace,
  onEdit,
  onHistory,
}: {
  req: Requirement;
  item?: InstalledItem;
  onInstall: () => void;
  onReplace: () => void;
  onEdit: () => void;
  onHistory: () => void;
}) {
  const validity: ItemValidity = item ? itemValidity(item) : 'unknown';
  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-semibold text-ink-900">{req.config.name}</div>
          <div className="text-[12px] text-ink-400">
            {req.config.replacement_cycle ? `מחזור החלפה: ${spanLabel(req.config.replacement_cycle)}` : 'ללא מחזור החלפה'}
            {req.config.overdue_policy === 'block' && <span className="text-fault-600"> · חוסם סגירה בפיגור</span>}
          </div>
        </div>
        {item ? (
          <span className={`badge ${validityCls(validity)}`}>{itemValidityLabel(validity)}</span>
        ) : (
          <span className="badge border-slate-200 bg-slate-100 text-slate-500">לא מותקן</span>
        )}
      </div>

      {item && (
        <div className="mt-2 grid gap-x-4 gap-y-0.5 text-[12.5px] text-ink-600 sm:grid-cols-2">
          {item.serial_number && <div>מספר סידורי: <b>{item.serial_number}</b></div>}
          {item.part_number && <div>מק״ט: <b>{item.part_number}</b></div>}
          {item.install_date && <div>הותקן: {item.install_date}</div>}
          {item.replacement_due && <div>מועד החלפה: {item.replacement_due}</div>}
          <div className="text-ink-400">נרשם ל-VERO: {item.entered_at.slice(0, 10)}</div>
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-3 text-[13px]">
        {!item ? (
          <button className="link" onClick={onInstall}>התקן פריט</button>
        ) : (
          <>
            <button className="link" onClick={onReplace}>החלף</button>
            <button className="link" onClick={onEdit}>ערוך</button>
          </>
        )}
        <button className="link text-ink-500" onClick={onHistory}>היסטוריה</button>
      </div>
    </div>
  );
}


function HistoryModal({ req, rows, onClose }: { req: Requirement; rows: InstalledItem[]; onClose: () => void }) {
  return (
    <Modal open onClose={onClose} title={`היסטוריית ${req.config.name}`} icon="clock" maxWidth="max-w-xl">
      {rows.length === 0 ? (
        <div className="py-6 text-center text-ink-500">אין היסטוריה לפריט זה.</div>
      ) : (
        <div className="space-y-2">
          {rows.map((it) => (
            <div key={it.id} className={`rounded-lg border p-3 text-[13px] ${it.status === 'active' ? 'border-ok-200 bg-ok-50/40' : 'border-slate-200 bg-slate-50'}`}>
              <div className="flex items-center justify-between">
                <span className="font-semibold text-ink-800">{it.serial_number || 'ללא מספר סידורי'}</span>
                <span className={`badge ${it.status === 'active' ? 'border-ok-200 bg-ok-50 text-ok-700' : 'border-slate-200 bg-slate-100 text-slate-500'}`}>
                  {it.status === 'active' ? 'מותקן כעת' : 'הוחלף'}
                </span>
              </div>
              <div className="mt-1 grid gap-x-4 gap-y-0.5 text-[12px] text-ink-600 sm:grid-cols-2">
                {it.install_date && <div>הותקן: {it.install_date}</div>}
                {it.replacement_due && <div>מועד החלפה: {it.replacement_due}</div>}
                <div className="text-ink-400">נרשם: {it.entered_at.slice(0, 10)}</div>
                {it.replaced_at && <div className="text-ink-400">הוחלף: {it.replaced_at.slice(0, 10)}</div>}
                {it.replaced_reason && <div className="sm:col-span-2">סיבה: {it.replaced_reason}</div>}
              </div>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
