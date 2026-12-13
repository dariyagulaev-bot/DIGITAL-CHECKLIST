import { useEffect, useMemo, useState } from 'react';
import { Icon } from '@/components/Icon';
import { dots } from '@/services/dates';
import {
  detectApproachTrend,
  getSubsystemMeasurementSeries,
  getUnitMeasurementSeries,
  latestComparison,
  type MeasurementSeries,
  type TrendResult,
} from '@/services/qualityTrends';
import { getFlaggedRepeatFaults, type FlaggedRepeatSection } from '@/services/repeatFaults';
import { isTrendEnabledFor } from '@/services/settings';

/**
 * READ-ONLY quality insights for one subsystem (or flat system+unit): measurement
 * history over time, an approaching-limit trend note (only when the admin enabled
 * trend for that measurement type), and repeat-fault sections. It adds nothing for
 * the performer to do and never changes a result — pure analytics over approved
 * בד״חים. Renders nothing when there is nothing to show.
 */
interface Props {
  subsystemInstanceId?: string;
  systemId?: string;
  unitId?: string | null;
}

interface SeriesView {
  series: MeasurementSeries;
  trend: TrendResult;
  trendEnabled: boolean;
}

/** Tiny inline SVG sparkline with the ±tolerance band and a zero line. */
function Sparkline({ series, flagged }: { series: MeasurementSeries; flagged: boolean }) {
  const pts = series.samples.slice(-10);
  const bound = pts.length ? pts[pts.length - 1].allowed : 0;
  const w = 220;
  const h = 46;
  const pad = 6;
  const maxAbs = Math.max(bound, ...pts.map((p) => Math.abs(p.value)), 1e-9) * 1.12;
  const x = (i: number) => (pts.length <= 1 ? w / 2 : pad + (i * (w - 2 * pad)) / (pts.length - 1));
  const y = (v: number) => h / 2 - (v / maxAbs) * (h / 2 - pad);
  const line = pts.map((p, i) => `${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  const bandTop = y(bound);
  const bandH = Math.max(0, y(-bound) - y(bound));
  return (
    <svg width={w} height={h} className="overflow-visible" role="img" aria-label="מגמת מדידה">
      {bound > 0 && (
        <rect x={0} y={bandTop} width={w} height={bandH} className="text-ok-200" fill="currentColor" opacity={0.35} />
      )}
      <line x1={0} y1={h / 2} x2={w} y2={h / 2} className="text-ink-300" stroke="currentColor" strokeDasharray="3 3" />
      <polyline
        points={line}
        fill="none"
        className={flagged ? 'text-pending-600' : 'text-brand-600'}
        stroke="currentColor"
        strokeWidth={1.75}
      />
      {pts.map((p, i) => (
        <circle
          key={i}
          cx={x(i)}
          cy={y(p.value)}
          r={i === pts.length - 1 ? 3 : 2}
          className={p.passed === false ? 'text-fault-600' : flagged && i === pts.length - 1 ? 'text-pending-600' : 'text-brand-600'}
          fill="currentColor"
        />
      ))}
    </svg>
  );
}

function num(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return '—';
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

export default function QualityInsightsPanel({ subsystemInstanceId, systemId, unitId }: Props) {
  const [loading, setLoading] = useState(true);
  const [views, setViews] = useState<SeriesView[]>([]);
  const [repeats, setRepeats] = useState<FlaggedRepeatSection[]>([]);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      try {
        const scope = subsystemInstanceId
          ? { subsystem_instance_id: subsystemInstanceId }
          : { system_id: systemId ?? null, unit_id: unitId ?? null };
        const series = subsystemInstanceId
          ? await getSubsystemMeasurementSeries(subsystemInstanceId)
          : systemId
            ? await getUnitMeasurementSeries(systemId, unitId ?? null)
            : [];
        const withTrend: SeriesView[] = [];
        for (const s of series) {
          if (s.samples.length < 2) continue;
          const trend = detectApproachTrend(s.samples);
          const trendEnabled = await isTrendEnabledFor(s.type_key);
          withTrend.push({ series: s, trend, trendEnabled });
        }
        const flagged = await getFlaggedRepeatFaults(scope);
        if (!alive) return;
        setViews(withTrend);
        setRepeats(flagged);
      } catch {
        if (alive) {
          setViews([]);
          setRepeats([]);
        }
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [subsystemInstanceId, systemId, unitId]);

  const hasContent = views.length > 0 || repeats.length > 0;
  const windowLabel = useMemo(() => {
    const r = repeats[0]?.result.rule;
    if (!r) return '';
    return r.mode === 'count_in_window'
      ? `${r.threshold}+ תקלות ב-${r.window_months ?? 6} חודשים`
      : `${r.threshold}+ מתוך ${r.last_n ?? 5} בדיקות אחרונות`;
  }, [repeats]);

  if (loading || !hasContent) return null;

  return (
    <section className="card p-5">
      <div className="mb-3 flex items-center gap-2">
        <Icon name="history" size={16} />
        <h3 className="text-[15px] font-bold text-ink-800">תובנות איכות</h3>
        <span className="text-[12px] text-ink-400">מבוסס על בד״חים מאושרים · לקריאה בלבד</span>
      </div>

      {repeats.length > 0 && (
        <div className="mb-4">
          <div className="mb-2 text-[13px] font-semibold text-ink-700">תקלות חוזרות</div>
          <div className="space-y-2">
            {repeats.map((r) => (
              <div
                key={r.section_key}
                className="rounded-lg border border-fault-200 bg-fault-50 p-3 text-fault-800"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="badge border-fault-200 bg-fault-100 text-fault-700">תקלה חוזרת</span>
                  <span className="text-[14px] font-semibold text-ink-900">{r.part_name}</span>
                  <span className="text-[12px] text-ink-500">
                    {r.result.fault_count} תקלות · כלל: {windowLabel}
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {r.result.timeline.map((o) => (
                    <span
                      key={o.form_id}
                      className="inline-flex items-center gap-1 rounded border border-fault-200 bg-white px-1.5 py-0.5 text-[11px] text-ink-600"
                      title={o.comment || ''}
                    >
                      <Icon name="clipboard-check" size={11} /> {dots(o.date)}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {views.length > 0 && (
        <div>
          <div className="mb-2 text-[13px] font-semibold text-ink-700">מדידות לאורך זמן</div>
          <div className="grid gap-3 sm:grid-cols-2">
            {views.map((v) => {
              const cmp = latestComparison(v.series.samples);
              const showTrend = v.trendEnabled && v.trend.flagged;
              return (
                <div key={v.series.type_key} className="rounded-lg border border-slate-200 bg-white p-3">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold text-ink-800">{v.series.label}</span>
                    <span className="text-[11px] text-ink-400">{v.series.samples.length} מדידות</span>
                  </div>
                  <Sparkline series={v.series} flagged={showTrend} />
                  <div className="mt-1 text-[12px] text-ink-600">
                    נוכחי <b className="text-ink-900">{num(cmp.current)}</b>
                    {cmp.previous !== null && (
                      <>
                        {' · '}קודם {num(cmp.previous)}
                        {cmp.delta !== null && (
                          <>
                            {' · '}שינוי{' '}
                            <b className={cmp.delta > 0 ? 'text-fault-600' : cmp.delta < 0 ? 'text-ok-600' : 'text-ink-700'}>
                              {cmp.delta > 0 ? '+' : ''}
                              {num(cmp.delta)}
                            </b>
                          </>
                        )}
                      </>
                    )}
                    {' · '}סבילות ±{num(cmp.allowed)}
                  </div>
                  {showTrend && (
                    <div className="mt-2 rounded-md border border-pending-200 bg-pending-50 px-2.5 py-1.5 text-[12px] text-pending-800">
                      <Icon name="history" size={12} /> מגמת התקרבות לגבול זוהתה
                      {v.trend.latest_ratio !== null && (
                        <span className="text-pending-700"> ({Math.round(v.trend.latest_ratio * 100)}% מהסבילות)</span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
