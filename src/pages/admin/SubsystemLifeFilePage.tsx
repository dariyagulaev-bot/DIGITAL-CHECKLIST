import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { getSubsystem, recordInspection } from '@/services/subsystems';
import { createDraftForm } from '@/services/forms';
import { getTemplate } from '@/services/templates';
import { getTemplateBlocks } from '@/services/blocks';
import { currentItemForRequirement, itemHistory } from '@/services/installedItems';
import { getSchedule } from '@/services/inspectionSchedule';
import { getSystem } from '@/services/systems';
import { getUnit } from '@/services/units';
import { listAudit } from '@/services/audit';
import {
  itemLifeStatus,
  itemValidityLabel,
  requirementKey,
  scheduleStatus,
  scheduleStatusLabel,
  spanLabel,
} from '@/services/maintenance';
import { daysRemainingLabel, todayStr } from '@/services/dates';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { Modal, Spinner } from '@/components/ui';
import { Icon } from '@/components/Icon';
import QualityInsightsPanel from '@/components/QualityInsightsPanel';
import ItemLifeView from '@/components/ItemLifeView';
import type {
  AuditEntry,
  InstalledItem,
  ItemValidity,
  ScheduleStatus,
  SubsystemInstance,
  TrackedItemConfig,
} from '@/types';

function validityCls(v: ItemValidity): string {
  switch (v) {
    case 'valid': return 'border-ok-200 bg-ok-50 text-ok-700';
    case 'approaching': return 'border-pending-200 bg-pending-50 text-pending-700';
    case 'due_today': return 'border-pending-300 bg-pending-100 text-pending-800';
    case 'overdue': return 'border-fault-200 bg-fault-50 text-fault-700';
    default: return 'border-slate-200 bg-slate-100 text-slate-500';
  }
}
function scheduleCls(s: ScheduleStatus): string {
  if (s === 'overdue') return 'text-fault-700';
  if (s === 'approaching' || s === 'due_today') return 'text-pending-700';
  if (s === 'valid') return 'text-ok-700';
  return 'text-ink-400';
}

// Compact Hebrew labels for the maintenance activity feed.
const ACTION_LABEL: Record<string, string> = {
  SUBSYSTEM_ADD: 'תת-המערכת נוצרה',
  SUBSYSTEM_UPDATE: 'עדכון תת-מערכת',
  SUBSYSTEM_INSPECTION_SET: 'נרשמה בדיקה',
  ITEM_INSTALL: 'התקנת פריט',
  ITEM_REPLACE: 'החלפת פריט',
  ITEM_EDIT: 'עריכת פריט',
  ITEM_VERIFY: 'אימות פריט',
};

interface Requirement {
  blockId: string;
  config: TrackedItemConfig;
}
interface ReqView {
  req: Requirement;
  current?: InstalledItem;
  history: InstalledItem[];
}

export default function SubsystemLifeFilePage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { notify } = useToast();
  const actor = { id: user?.id ?? '', full_name: user?.full_name ?? '' };

  const [loading, setLoading] = useState(true);
  const [sub, setSub] = useState<SubsystemInstance | null>(null);
  const [systemName, setSystemName] = useState('');
  const [unitName, setUnitName] = useState<string | null>(null);
  const [templateName, setTemplateName] = useState('');
  const [freqLabel, setFreqLabel] = useState('ללא תדירות');
  const [leadDays, setLeadDays] = useState(30);
  const [reqViews, setReqViews] = useState<ReqView[]>([]);
  const [events, setEvents] = useState<AuditEntry[]>([]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [recordOpen, setRecordOpen] = useState(false);
  const [starting, setStarting] = useState(false);

  const startInspection = async () => {
    if (!sub || !user) return;
    setStarting(true);
    try {
      const formId = await createDraftForm({
        templateId: sub.template_id,
        performer: user,
        unitId: sub.unit_id ?? undefined,
        subsystemInstanceId: sub.id,
      });
      navigate(`/form/${formId}`);
    } catch (err) {
      notify((err as Error).message, 'error');
      setStarting(false);
    }
  };

  const load = async () => {
    if (!id) return;
    setLoading(true);
    const inst = await getSubsystem(id);
    if (!inst) {
      setSub(null);
      setLoading(false);
      return;
    }
    const [tpl, system, unit, blocks, audit] = await Promise.all([
      getTemplate(inst.template_id),
      getSystem(inst.system_id),
      inst.unit_id ? getUnit(inst.unit_id) : Promise.resolve(undefined),
      getTemplateBlocks(inst.template_id),
      listAudit(800),
    ]);
    const schedule = await getSchedule(inst.system_id, tpl?.rank_id ?? null);

    setSub(inst);
    setSystemName(system?.name ?? '—');
    setUnitName(unit?.name ?? null);
    setTemplateName(tpl?.name ?? 'תבנית חסרה');
    setFreqLabel(schedule?.frequency ? spanLabel(schedule.frequency) : 'ללא תדירות קבועה');
    setLeadDays(schedule?.lead_days ?? 30);

    const reqs: Requirement[] = blocks
      .filter((b) => b.type === 'tracked_item')
      .map((b) => {
        const config = b.config as TrackedItemConfig;
        return { blockId: requirementKey(b.id, config), config };
      });
    const views = await Promise.all(
      reqs.map(async (req) => ({
        req,
        current: await currentItemForRequirement(inst.id, req.blockId),
        history: await itemHistory(inst.id, req.blockId),
      }))
    );
    setReqViews(views);

    setEvents(
      audit.filter(
        (e) =>
          (e.entity_type === 'subsystem_instance' && e.entity_id === inst.id) ||
          (e.entity_type === 'installed_item' && e.field === inst.id)
      )
    );
    setLoading(false);
  };
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const nextStatus = useMemo<ScheduleStatus>(
    () => (sub ? scheduleStatus(sub.next_inspection_at ?? null, leadDays) : 'none'),
    [sub, leadDays]
  );

  const toggle = (blockId: string) =>
    setExpanded((prev) => {
      const n = new Set(prev);
      n.has(blockId) ? n.delete(blockId) : n.add(blockId);
      return n;
    });

  if (loading) return <Spinner />;
  if (!sub) return <div className="card p-6">תת-המערכת לא נמצאה.</div>;

  return (
    <div className="space-y-5">
      <div>
        <Link to="/admin/subsystems" className="link text-[13px]">
          <Icon name="back" size={13} /> חזרה לתתי־מערכת
        </Link>
      </div>

      {/* header */}
      <section className="card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="mb-1 flex flex-wrap items-center gap-x-2 text-[12px] font-semibold text-brand-700">
              <span className="inline-flex items-center gap-1"><Icon name="database" size={13} /> {systemName}</span>
              {unitName && <span className="inline-flex items-center gap-1 text-ink-400"><Icon name="layers" size={13} /> {unitName}</span>}
              <span className="text-ink-400">· {templateName}</span>
            </div>
            <h2 className="text-[20px] font-extrabold text-ink-900">{sub.name}</h2>
          </div>
          <div className="flex items-center gap-2">
            {!sub.active && <span className="badge border-slate-200 bg-slate-100 text-slate-500">מושבתת</span>}
            <button className="btn-secondary btn-sm gap-1.5" onClick={() => navigate('/admin/subsystems')}>
              <Icon name="settings" size={15} /> ניהול פריטים
            </button>
            <button className="btn-primary btn-sm gap-1.5" onClick={startInspection} disabled={starting}>
              <Icon name="clipboard-check" size={15} /> התחל בדיקה
            </button>
          </div>
        </div>
      </section>

      {/* inspection cadence */}
      <section className="card p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-[15px] font-bold text-ink-800">בדיקה תקופתית</h3>
          <button className="btn-primary btn-sm gap-1.5" onClick={() => setRecordOpen(true)}>
            <Icon name="check" size={15} /> רשום בדיקה
          </button>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-slate-200 p-3">
            <div className="text-[12px] text-ink-400">תדירות</div>
            <div className="text-[15px] font-semibold text-ink-800">{freqLabel}</div>
            <div className="text-[11.5px] text-ink-400">התראה {leadDays} ימים מראש</div>
          </div>
          <div className="rounded-lg border border-slate-200 p-3">
            <div className="text-[12px] text-ink-400">בדיקה אחרונה</div>
            <div className="text-[15px] font-semibold text-ink-800">{sub.last_inspection_at ?? '—'}</div>
          </div>
          <div className="rounded-lg border border-slate-200 p-3">
            <div className="text-[12px] text-ink-400">בדיקה הבאה</div>
            <div className={`text-[15px] font-semibold ${scheduleCls(nextStatus)}`}>
              {sub.next_inspection_at ?? '—'}
            </div>
            <div className={`text-[11.5px] ${scheduleCls(nextStatus)}`}>
              {scheduleStatusLabel(nextStatus)}
              {sub.next_inspection_at ? ` · ${daysRemainingLabel(sub.next_inspection_at)}` : ''}
            </div>
          </div>
        </div>
      </section>

      {/* Quality insights (read-only): measurement trends + repeat faults */}
      <QualityInsightsPanel subsystemInstanceId={sub.id} />

      {/* installed items + history */}
      <section className="card p-5">
        <h3 className="mb-3 text-[15px] font-bold text-ink-800">פריטים מותקנים והיסטוריה</h3>
        {reqViews.length === 0 ? (
          <div className="py-4 text-center text-ink-500">התבנית אינה כוללת פריטים במעקב.</div>
        ) : (
          <div className="space-y-3">
            {reqViews.map(({ req, current, history }) => {
              const v = current ? itemLifeStatus(current).overall : 'unknown';
              const open = expanded.has(req.blockId);
              const past = history.filter((h) => h.status !== 'active');
              return (
                <div key={req.blockId} className="rounded-xl border border-slate-200 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-ink-900">{req.config.name}</div>
                      <div className="text-[12px] text-ink-400">
                        {req.config.replacement_cycle ? `מחזור: ${spanLabel(req.config.replacement_cycle)}` : 'ללא מחזור'}
                      </div>
                    </div>
                    <span className={`badge ${current ? validityCls(v) : 'border-slate-200 bg-slate-100 text-slate-500'}`}>
                      {current ? itemValidityLabel(v) : 'לא מותקן'}
                    </span>
                  </div>
                  {current && (
                    <div className="mt-2 grid gap-x-4 gap-y-0.5 text-[12.5px] text-ink-600 sm:grid-cols-2">
                      {current.serial_number && <div>מספר סידורי: <b>{current.serial_number}</b></div>}
                      {current.part_number && <div>מק״ט: <b>{current.part_number}</b></div>}
                      {current.install_date && <div>הותקן: {current.install_date}</div>}
                      {current.replacement_due && <div>מועד החלפה: {current.replacement_due}</div>}
                    </div>
                  )}
                  {current && <ItemLifeView item={current} actor={actor} notify={notify} onUpdated={load} />}
                  {past.length > 0 && (
                    <div className="mt-2">
                      <button className="link text-[12.5px]" onClick={() => toggle(req.blockId)}>
                        {open ? 'הסתר' : 'הצג'} היסטוריית החלפות ({past.length})
                      </button>
                      {open && (
                        <ol className="mt-2 space-y-1.5 border-r-2 border-slate-200 pr-3">
                          {past.map((h) => (
                            <li key={h.id} className="text-[12px] text-ink-600">
                              <span className="font-semibold text-ink-800">{h.serial_number || 'ללא מס׳ סידורי'}</span>
                              {h.install_date && <> · הותקן {h.install_date}</>}
                              {h.replaced_at && <> · הוחלף {h.replaced_at.slice(0, 10)}</>}
                              {h.replaced_reason && <> · {h.replaced_reason}</>}
                            </li>
                          ))}
                        </ol>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* maintenance activity */}
      <section className="card p-5">
        <h3 className="mb-3 text-[15px] font-bold text-ink-800">יומן פעילות תחזוקה</h3>
        {events.length === 0 ? (
          <div className="py-4 text-center text-ink-500">אין פעילות מתועדת.</div>
        ) : (
          <div className="space-y-1.5">
            {events.slice(0, 50).map((e) => (
              <div key={e.id} className="flex items-start gap-2 border-b border-slate-50 pb-1.5 text-[12.5px] last:border-0">
                <Icon name="history" size={13} className="mt-0.5 shrink-0 text-ink-300" />
                <div className="min-w-0 flex-1">
                  <span className="font-semibold text-ink-800">{ACTION_LABEL[e.action] ?? e.action}</span>
                  {e.new_value && <span className="text-ink-500"> · {e.new_value}</span>}
                </div>
                <span className="whitespace-nowrap text-[11px] text-ink-400">
                  {e.timestamp.slice(0, 16).replace('T', ' ')} · {e.user_name}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {recordOpen && (
        <RecordInspectionModal
          onClose={() => setRecordOpen(false)}
          onSave={async (date) => {
            try {
              await recordInspection(sub.id, date, actor);
              notify('הבדיקה נרשמה; מועד הבדיקה הבאה חושב מחדש', 'ok');
              setRecordOpen(false);
              load();
            } catch (err) {
              notify((err as Error).message, 'error');
            }
          }}
        />
      )}
    </div>
  );
}

function RecordInspectionModal({ onClose, onSave }: { onClose: () => void; onSave: (date: string) => void }) {
  const [date, setDate] = useState(todayStr());
  return (
    <Modal
      open
      onClose={onClose}
      title="רישום בדיקה שבוצעה"
      icon="check"
      footer={
        <div className="flex gap-3">
          <button className="btn-primary flex-1" disabled={!date} onClick={() => onSave(date)}>שמור</button>
          <button className="btn-ghost" onClick={onClose}>ביטול</button>
        </div>
      }
    >
      <div className="space-y-3">
        <p className="text-[12.5px] text-ink-500">
          רישום ידני של מועד בדיקה שבוצעה. מועד הבדיקה הבאה יחושב אוטומטית לפי תדירות הבדיקה של המערכת.
          (לאחר שילוב ביצוע בד״ח — שלב הבא — הרישום יתבצע אוטומטית עם אישור הבד״ח.)
        </p>
        <div>
          <label className="label">תאריך הבדיקה</label>
          <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} autoFocus />
        </div>
      </div>
    </Modal>
  );
}
