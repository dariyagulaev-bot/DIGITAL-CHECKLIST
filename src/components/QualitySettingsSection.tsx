import { useEffect, useState } from 'react';
import { useToast } from '@/context/ToastContext';
import {
  getRcaRequiredSeverities,
  setRcaRequiredSeverities,
  getRepeatFaultRule,
  setRepeatFaultRule,
  getTrendDetectionEnabled,
  setTrendDetectionEnabled,
} from '@/services/settings';
import { FAULT_SEVERITIES, faultSeverityLabel, type FaultSeverity, type RepeatFaultRule } from '@/types';

/**
 * Admin controls for the quality layer (Phases 1 & 3): trend detection toggle,
 * the repeat-fault rule, and which fault severities require an RCA. Self-contained
 * — loads and saves on its own.
 */
export default function QualitySettingsSection() {
  const { notify } = useToast();
  const [loading, setLoading] = useState(true);
  const [trend, setTrend] = useState(false);
  const [rule, setRule] = useState<RepeatFaultRule>({ mode: 'count_in_window', threshold: 3, window_months: 6 });
  const [rcaSev, setRcaSev] = useState<FaultSeverity[]>(['severe']);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      setTrend(await getTrendDetectionEnabled());
      setRule(await getRepeatFaultRule());
      setRcaSev(await getRcaRequiredSeverities());
      setLoading(false);
    })();
  }, []);

  const toggleSev = (s: FaultSeverity) =>
    setRcaSev((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));

  const save = async () => {
    setBusy(true);
    try {
      await setTrendDetectionEnabled(trend);
      await setRepeatFaultRule(rule);
      await setRcaRequiredSeverities(rcaSev);
      notify('הגדרות האיכות נשמרו', 'ok');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return null;

  return (
    <section className="card p-5">
      <h2 className="mb-1 text-lg font-bold text-slate-700">איכות ותחזוקה</h2>
      <p className="mb-4 text-[12.5px] text-ink-400">זיהוי מגמות, תקלות חוזרות וחקר תקלה — פועלים ברקע על נתונים קיימים.</p>

      <div className="space-y-5">
        {/* Trend detection */}
        <label className="flex cursor-pointer items-center gap-2">
          <input type="checkbox" className="h-5 w-5" checked={trend} onChange={(e) => setTrend(e.target.checked)} />
          <span className="text-sm text-ink-700">זיהוי מגמת התקרבות לגבול במדידות (מוצג בתיק החיים)</span>
        </label>

        {/* Repeat-fault rule */}
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="mb-2 text-sm font-medium text-ink-700">כלל תקלה חוזרת</div>
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label className="label">שיטה</label>
              <select
                className="input w-56"
                value={rule.mode}
                onChange={(e) =>
                  setRule((r) => ({ ...r, mode: e.target.value as RepeatFaultRule['mode'] }))
                }
              >
                <option value="count_in_window">מספר תקלות בחלון זמן</option>
                <option value="count_in_last_n">מספר תקלות מתוך N בדיקות אחרונות</option>
              </select>
            </div>
            <div>
              <label className="label">סף (מספר תקלות)</label>
              <input
                type="number"
                min={1}
                className="input w-24"
                value={rule.threshold}
                onChange={(e) => setRule((r) => ({ ...r, threshold: Number(e.target.value) }))}
              />
            </div>
            {rule.mode === 'count_in_window' ? (
              <div>
                <label className="label">חלון (חודשים)</label>
                <input
                  type="number"
                  min={1}
                  className="input w-24"
                  value={rule.window_months ?? 6}
                  onChange={(e) => setRule((r) => ({ ...r, window_months: Number(e.target.value) }))}
                />
              </div>
            ) : (
              <div>
                <label className="label">N בדיקות אחרונות</label>
                <input
                  type="number"
                  min={1}
                  className="input w-24"
                  value={rule.last_n ?? 5}
                  onChange={(e) => setRule((r) => ({ ...r, last_n: Number(e.target.value) }))}
                />
              </div>
            )}
          </div>
        </div>

        {/* RCA required severities */}
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="mb-2 text-sm font-medium text-ink-700">חומרות הדורשות חקר תקלה (RCA)</div>
          <div className="flex flex-wrap gap-2">
            {FAULT_SEVERITIES.map((s) => {
              const on = rcaSev.includes(s);
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => toggleSev(s)}
                  className={`rounded-lg border px-3 py-1.5 text-[13px] ${on ? 'border-brand-400 bg-brand-50 text-brand-700' : 'border-slate-300 text-ink-600'}`}
                >
                  {on ? '✓ ' : ''}
                  {faultSeverityLabel(s)}
                </button>
              );
            })}
          </div>
        </div>

        <button className="btn-primary" onClick={save} disabled={busy}>
          שמירת הגדרות איכות
        </button>
      </div>
    </section>
  );
}
