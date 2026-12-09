import { useEffect, useMemo, useState } from 'react';
import { listSystems } from '@/services/systems';
import { listRanks } from '@/services/ranks';
import { listSchedules, upsertSchedule, deleteSchedule } from '@/services/inspectionSchedule';
import { spanLabel } from '@/services/maintenance';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { Spinner } from '@/components/ui';
import { Icon } from '@/components/Icon';
import type { InspectionSchedule, Rank, System, TimeUnit } from '@/types';

type Actor = { id: string; full_name: string };
const UNIT_LABEL: Record<TimeUnit, string> = { days: 'ימים', months: 'חודשים', years: 'שנים' };

/** One editable (system, rank) cadence row. rank_id = null → ברירת מחדל לכל הדרגים. */
function ScheduleRow({
  systemId,
  rankId,
  rankLabel,
  existing,
  actor,
  onChanged,
  notify,
}: {
  systemId: string;
  rankId: string | null;
  rankLabel: string;
  existing?: InspectionSchedule;
  actor: Actor;
  onChanged: () => void;
  notify: (m: string, k?: 'ok' | 'error' | 'info') => void;
}) {
  const [hasFreq, setHasFreq] = useState(!!existing?.frequency);
  const [val, setVal] = useState<number>(existing?.frequency?.value ?? 6);
  const [unit, setUnit] = useState<TimeUnit>(existing?.frequency?.unit ?? 'months');
  const [lead, setLead] = useState<number>(existing?.lead_days ?? 30);
  const [busy, setBusy] = useState(false);

  // Re-seed when the underlying row changes (e.g. after reload).
  useEffect(() => {
    setHasFreq(!!existing?.frequency);
    setVal(existing?.frequency?.value ?? 6);
    setUnit(existing?.frequency?.unit ?? 'months');
    setLead(existing?.lead_days ?? 30);
  }, [existing?.id, existing?.frequency?.value, existing?.frequency?.unit, existing?.lead_days]);

  const save = async () => {
    setBusy(true);
    try {
      await upsertSchedule(
        {
          system_id: systemId,
          rank_id: rankId,
          frequency: hasFreq ? { value: Math.max(1, val), unit } : null,
          lead_days: Math.max(0, lead),
          active: true,
        },
        actor
      );
      notify('תדירות הבדיקה נשמרה', 'ok');
      onChanged();
    } catch (e) {
      notify((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const removeOverride = async () => {
    if (!existing) return;
    if (!confirm('להסיר הגדרת תדירות זו?')) return;
    await deleteSchedule(existing.id, actor);
    notify('ההגדרה הוסרה', 'ok');
    onChanged();
  };

  return (
    <div className={`rounded-xl border p-3 ${rankId == null ? 'border-brand-200 bg-brand-50/40' : 'border-slate-200'}`}>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[130px]">
          <div className="text-[13px] font-bold text-ink-800">{rankLabel}</div>
          <div className="text-[11.5px] text-ink-400">
            {existing ? `נוכחי: ${spanLabel(existing.frequency)}` : 'לא מוגדר'}
          </div>
        </div>

        <label className="flex items-center gap-2 text-[13px] text-ink-700">
          <input type="checkbox" className="h-5 w-5" checked={hasFreq} onChange={(e) => setHasFreq(e.target.checked)} />
          תדירות קבועה
        </label>

        {hasFreq && (
          <>
            <div>
              <label className="label">כל</label>
              <input type="number" min={1} className="input !min-h-[38px] w-20 !py-1.5" value={val} onChange={(e) => setVal(Number(e.target.value))} />
            </div>
            <div>
              <label className="label">יחידה</label>
              <select className="input !min-h-[38px] w-28 !py-1.5" value={unit} onChange={(e) => setUnit(e.target.value as TimeUnit)}>
                {(['days', 'months', 'years'] as TimeUnit[]).map((u) => (
                  <option key={u} value={u}>{UNIT_LABEL[u]}</option>
                ))}
              </select>
            </div>
          </>
        )}

        <div>
          <label className="label">התראה מראש (ימים)</label>
          <input type="number" min={0} className="input !min-h-[38px] w-28 !py-1.5" value={lead} onChange={(e) => setLead(Number(e.target.value))} />
        </div>

        <div className="ms-auto flex items-center gap-2">
          {existing && rankId != null && (
            <button className="btn-ghost btn-sm text-fault-600" onClick={removeOverride}>הסר</button>
          )}
          <button className="btn-primary btn-sm" disabled={busy} onClick={save}>שמור</button>
        </div>
      </div>
    </div>
  );
}

export default function InspectionSchedulesPage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const actor: Actor = { id: user?.id ?? '', full_name: user?.full_name ?? '' };

  const [systems, setSystems] = useState<System[]>([]);
  const [systemId, setSystemId] = useState('');
  const [ranks, setRanks] = useState<Rank[]>([]);
  const [schedules, setSchedules] = useState<InspectionSchedule[] | null>(null);

  useEffect(() => {
    Promise.all([listSystems(true), listRanks(true)]).then(([sys, rnk]) => {
      setSystems(sys);
      setRanks(rnk);
      if (sys.length) setSystemId(sys.find((s) => s.active)?.id ?? sys[0].id);
    });
  }, []);

  const load = async () => {
    if (!systemId) return;
    setSchedules(null);
    setSchedules(await listSchedules(systemId));
  };
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [systemId]);

  const byRank = useMemo(() => {
    const m = new Map<string, InspectionSchedule>();
    (schedules ?? []).forEach((s) => m.set(s.rank_id ?? '__ALL__', s));
    return m;
  }, [schedules]);

  return (
    <div>
      <div className="mb-4">
        <h2 className="text-[16px] font-bold text-ink-900">תדירות בדיקות</h2>
        <p className="text-[13px] text-ink-500">
          הגדרת מחזוריות הבדיקה למערכת (וניתן לדרוס לכל דרג). מועד הבדיקה הבאה מחושב אוטומטית לאחר אישור בד״ח; ההתראה מראש קובעת מתי להתחיל להתריע.
        </p>
      </div>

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
      </div>

      {schedules === null ? (
        <Spinner />
      ) : (
        <div className="space-y-3">
          <ScheduleRow
            systemId={systemId}
            rankId={null}
            rankLabel="ברירת מחדל — כל הדרגים"
            existing={byRank.get('__ALL__')}
            actor={actor}
            onChanged={load}
            notify={notify}
          />
          {ranks.length > 0 && (
            <div className="pt-1 text-[12.5px] font-semibold text-ink-500">דריסה לפי דרג (רשות)</div>
          )}
          {ranks.map((r) => (
            <ScheduleRow
              key={r.id}
              systemId={systemId}
              rankId={r.id}
              rankLabel={r.name + (r.active ? '' : ' (מושבת)')}
              existing={byRank.get(r.id)}
              actor={actor}
              onChanged={load}
              notify={notify}
            />
          ))}
        </div>
      )}

      <div className="mt-4 flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-[12.5px] text-ink-500">
        <Icon name="alert" size={15} className="mt-0.5 text-ink-400" />
        <span>דריסה לפי דרג גוברת על ברירת המחדל. ללא תדירות קבועה — לא תחושב בדיקה הבאה ולא יופקו התראות.</span>
      </div>
    </div>
  );
}
