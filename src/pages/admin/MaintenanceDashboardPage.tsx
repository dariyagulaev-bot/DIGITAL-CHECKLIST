import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { listSystems } from '@/services/systems';
import {
  collectMaintenanceOverview,
  type AlertSeverity,
  type MaintenanceAlert,
  type MaintenanceOverview,
} from '@/services/maintenanceDashboard';
import { itemValidityLabel, scheduleStatusLabel } from '@/services/maintenance';
import { daysRemainingLabel } from '@/services/dates';
import { Spinner } from '@/components/ui';
import { Icon, type IconName } from '@/components/Icon';
import type { System } from '@/types';

const SEV_META: Record<AlertSeverity, { label: string; cls: string; dot: string }> = {
  overdue: { label: 'באיחור', cls: 'border-fault-200 bg-fault-50 text-fault-700', dot: 'bg-fault-500' },
  due_today: { label: 'היום', cls: 'border-pending-300 bg-pending-100 text-pending-800', dot: 'bg-pending-500' },
  approaching: { label: 'מתקרב', cls: 'border-pending-200 bg-pending-50 text-pending-700', dot: 'bg-pending-400' },
};

function StatTile({ icon, label, value, tone }: { icon: IconName; label: string; value: number; tone: 'fault' | 'pending' | 'ok' | 'brand' }) {
  const toneCls =
    tone === 'fault' ? 'text-fault-700' : tone === 'pending' ? 'text-pending-700' : tone === 'ok' ? 'text-ok-700' : 'text-brand-700';
  return (
    <div className="card flex items-center gap-3 p-4">
      <div className={`flex h-10 w-10 items-center justify-center rounded-xl bg-slate-50 ${toneCls}`}>
        <Icon name={icon} size={20} />
      </div>
      <div>
        <div className={`text-[22px] font-extrabold leading-none ${toneCls}`}>{value}</div>
        <div className="mt-0.5 text-[12.5px] text-ink-500">{label}</div>
      </div>
    </div>
  );
}

function AlertCard({ alert, onOpen }: { alert: MaintenanceAlert; onOpen: () => void }) {
  const sev = SEV_META[alert.severity];
  const where = [alert.system_name, alert.unit_name].filter(Boolean).join(' · ');
  const title =
    alert.kind === 'item'
      ? `${alert.requirement_name} — ${alert.subsystem.name}`
      : `בדיקה תקופתית — ${alert.subsystem.name}`;
  const statusText =
    alert.kind === 'item' ? itemValidityLabel(alert.validity) : scheduleStatusLabel(alert.status);
  const due = alert.kind === 'item' ? alert.due_date : alert.next_due;

  return (
    <button
      onClick={onOpen}
      className={`w-full rounded-xl border p-3 text-right transition-colors hover:bg-slate-50 ${
        alert.severity === 'overdue' ? 'border-fault-200' : 'border-slate-200'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className={`inline-block h-2 w-2 rounded-full ${sev.dot}`} />
            <span className="truncate font-semibold text-ink-900">{title}</span>
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-ink-500">
            <span className="inline-flex items-center gap-1">
              <Icon name={alert.kind === 'item' ? 'clock' : 'refresh'} size={12} /> {statusText}
            </span>
            {where && <span className="text-ink-400">· {where}</span>}
            {alert.kind === 'item' && alert.policy === 'block' && alert.severity === 'overdue' && (
              <span className="text-fault-600">· חוסם סגירה</span>
            )}
          </div>
        </div>
        <div className="flex flex-col items-end gap-1 whitespace-nowrap">
          <span className={`badge ${sev.cls}`}>{sev.label}</span>
          {due && <span className="text-[11.5px] text-ink-400">{daysRemainingLabel(due)}</span>}
        </div>
      </div>
    </button>
  );
}

export default function MaintenanceDashboardPage() {
  const navigate = useNavigate();
  const [systems, setSystems] = useState<System[]>([]);
  const [systemId, setSystemId] = useState<string>('ALL');
  const [ov, setOv] = useState<MaintenanceOverview | null>(null);
  const [tab, setTab] = useState<'all' | 'items' | 'inspections'>('all');

  useEffect(() => {
    listSystems(true).then(setSystems);
  }, []);

  const load = async () => {
    setOv(null);
    setOv(await collectMaintenanceOverview({ systemId: systemId === 'ALL' ? undefined : systemId }));
  };
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [systemId]);

  const shown = useMemo(() => {
    const list = ov?.alerts ?? [];
    if (tab === 'items') return list.filter((a) => a.kind === 'item');
    if (tab === 'inspections') return list.filter((a) => a.kind === 'inspection');
    return list;
  }, [ov, tab]);

  const c = ov?.counts;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-bold text-ink-900">לוח בקרת תחזוקה</h2>
          <p className="text-[13px] text-ink-500">
            התראות יזומות על פריטים מתקרבים/עברו מועד החלפה ובדיקות תקופתיות — מחושב מקומית, ללא אינטרנט.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {systems.length > 1 && (
            <select
              className="input !min-h-[36px] !py-1.5 text-[13px]"
              value={systemId}
              onChange={(e) => setSystemId(e.target.value)}
            >
              <option value="ALL">כל המערכות</option>
              {systems.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
          <button className="btn-secondary btn-sm gap-1.5" onClick={load}>
            <Icon name="refresh" size={15} /> רענן
          </button>
        </div>
      </div>

      {ov === null || !c ? (
        <Spinner />
      ) : (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile icon="alert" label="פריטים עברו מועד החלפה" value={c.items_overdue} tone="fault" />
            <StatTile icon="clock" label="פריטים מתקרבים להחלפה" value={c.items_due_soon} tone="pending" />
            <StatTile icon="refresh" label="בדיקות באיחור / מתקרבות" value={c.inspections_overdue + c.inspections_due_soon} tone="pending" />
            <StatTile icon="grip" label="תתי־מערכת דורשות טיפול" value={c.subsystems_attention} tone="brand" />
          </div>

          {c.items_blocking > 0 && (
            <div className="mb-4 flex items-center gap-2 rounded-xl border border-fault-200 bg-fault-50 p-3 text-[13px] text-fault-700">
              <Icon name="alert" size={16} />
              <span>
                {c.items_blocking} פריט/ים בפיגור במדיניות <b>חוסם סגירה</b> — לא ניתן לסגור סעיף עד טיפול.
              </span>
            </div>
          )}

          {/* filter tabs */}
          <div className="mb-3 inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-[13px]">
            {([
              { v: 'all', label: `הכל (${ov.alerts.length})` },
              { v: 'items', label: `פריטים (${ov.alerts.filter((a) => a.kind === 'item').length})` },
              { v: 'inspections', label: `בדיקות (${ov.alerts.filter((a) => a.kind === 'inspection').length})` },
            ] as const).map((t) => (
              <button
                key={t.v}
                onClick={() => setTab(t.v)}
                className={`rounded-lg px-3 py-1.5 font-medium ${tab === t.v ? 'bg-white text-brand-700 shadow-sm' : 'text-ink-500'}`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {shown.length === 0 ? (
            <div className="card flex flex-col items-center gap-2 p-10 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-ok-50 text-ok-600">
                <Icon name="check" size={24} />
              </div>
              <div className="font-semibold text-ink-800">אין התראות תחזוקה</div>
              <div className="text-[13px] text-ink-500">כל הפריטים בתוקף וכל הבדיקות במסגרת הזמן.</div>
            </div>
          ) : (
            <div className="space-y-2">
              {shown.map((a) => (
                <AlertCard key={a.id} alert={a} onOpen={() => navigate('/admin/subsystems')} />
              ))}
            </div>
          )}

          <div className="mt-4 text-[11.5px] text-ink-400">עודכן: {ov.generated_at}</div>
        </>
      )}
    </div>
  );
}
