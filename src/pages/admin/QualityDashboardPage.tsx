import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { Icon } from '@/components/Icon';
import { Spinner, EmptyState } from '@/components/ui';
import { QualityReportPanel } from '@/components/QualityReportPanel';
import { isAdmin } from '@/services/rbac';
import { dots } from '@/services/dates';
import {
  collectQualitySnapshot,
  type QualityKpi,
  type QualitySnapshot,
  type KpiTone,
} from '@/services/qualityDashboard';
import {
  collectTimeStats,
  humanizeHours,
  type TimeStats,
  type DurationStat,
} from '@/services/opsStats';

function toneCls(t: KpiTone): string {
  switch (t) {
    case 'fault':
      return 'border-fault-200 bg-fault-50 text-fault-700';
    case 'warn':
      return 'border-pending-200 bg-pending-50 text-pending-800';
    case 'info':
      return 'border-brand-200 bg-brand-50 text-brand-700';
    default:
      return 'border-ok-200 bg-ok-50 text-ok-700';
  }
}

function KpiCard({ kpi, onClick }: { kpi: QualityKpi; onClick?: () => void }) {
  const clickable = !!kpi.to && !!onClick;
  const Tag = clickable ? 'button' : 'div';
  return (
    <Tag
      onClick={clickable ? onClick : undefined}
      className={`flex flex-col rounded-2xl border p-4 text-start transition ${toneCls(kpi.tone)} ${
        clickable ? 'cursor-pointer hover:brightness-95' : ''
      }`}
    >
      <span className="text-3xl font-bold tabular-nums">{kpi.value}</span>
      <span className="mt-1 text-sm font-medium">{kpi.label}</span>
      {kpi.hint && <span className="mt-0.5 text-xs opacity-70">{kpi.hint}</span>}
      {clickable && (
        <span className="mt-2 inline-flex items-center gap-1 text-xs opacity-80">
          פירוט <Icon name="chevron-start" className="h-3 w-3" />
        </span>
      )}
    </Tag>
  );
}

function StatCard({
  title,
  stat,
  hint,
}: {
  title: string;
  stat: DurationStat;
  hint: string;
}) {
  return (
    <div className="rounded-2xl border border-ink-100 bg-white p-4">
      <h3 className="text-sm font-bold text-ink-700">{title}</h3>
      <p className="mb-3 text-xs text-ink-400">{hint}</p>
      {stat.count === 0 ? (
        <p className="py-3 text-sm text-ink-400">אין נתונים בתקופה.</p>
      ) : (
        <dl className="grid grid-cols-3 gap-2 text-center">
          <div>
            <dt className="text-xs text-ink-400">חציון</dt>
            <dd className="text-lg font-bold text-ink-800">{humanizeHours(stat.median_h)}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-400">ממוצע</dt>
            <dd className="text-lg font-semibold text-ink-700">{humanizeHours(stat.avg_h)}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-400">אחוזון 90</dt>
            <dd className="text-lg font-semibold text-ink-700">{humanizeHours(stat.p90_h)}</dd>
          </div>
        </dl>
      )}
      {stat.count > 0 && (
        <p className="mt-2 text-center text-xs text-ink-400">מבוסס על {stat.count} מדידות</p>
      )}
    </div>
  );
}

export default function QualityDashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const admin = isAdmin(user);

  const [snap, setSnap] = useState<QualitySnapshot | null>(null);
  const [time, setTime] = useState<TimeStats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!admin) return;
    (async () => {
      const [s, t] = await Promise.all([collectQualitySnapshot(), collectTimeStats()]);
      setSnap(s);
      setTime(t);
      setLoading(false);
    })();
  }, [admin]);

  if (!admin) {
    return (
      <div className="p-6">
        <EmptyState icon="lock" title="אין הרשאה" hint="לוח האיכות והתפעול זמין למנהלי מערכת בלבד." />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl p-4 sm:p-6">
      <header className="mb-4 flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
          <Icon name="clipboard-check" className="h-6 w-6" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-ink-900">לוח איכות ותפעול</h1>
          <p className="text-sm text-ink-500">
            ריכוז אותות האיכות מכל שכבות המערכת — עם קישור ישיר למקור כל נתון.
          </p>
        </div>
      </header>

      {loading || !snap ? (
        <Spinner label="טוען נתוני איכות…" />
      ) : (
        <div className="space-y-6">
          {/* Operational KPIs */}
          <section>
            <h2 className="mb-2 text-sm font-bold text-ink-700">מצב תפעולי</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {snap.kpis.map((kpi) => (
                <KpiCard
                  key={kpi.key}
                  kpi={kpi}
                  onClick={kpi.to ? () => navigate(kpi.to!) : undefined}
                />
              ))}
            </div>
          </section>

          {/* Time statistics — ADMIN only, management view */}
          {time && (
            <section>
              <div className="mb-2 flex items-center gap-2">
                <h2 className="text-sm font-bold text-ink-700">סטטיסטיקות זמן</h2>
                <span className="rounded-full bg-ink-100 px-2 py-0.5 text-xs text-ink-500">
                  לניהול בלבד
                </span>
              </div>
              <div className="mb-3 flex items-start gap-2 rounded-xl border border-ink-100 bg-ink-50 px-3 py-2 text-xs text-ink-500">
                <Icon name="shield-check" className="mt-0.5 h-4 w-4 shrink-0 text-ink-400" />
                <span>
                  נתוני זמן הם מצרפיים לצורכי ניהול בלבד — אין דירוג עובדים, אין מדידת זמן אישית ואין
                  שעון עצר המוצג למבצע.
                </span>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <StatCard
                  title="זמן מילוי בד״ח"
                  stat={time.fill}
                  hint="מפתיחת הבד״ח ועד ההגשה לאישור"
                />
                <StatCard
                  title="זמן עד אישור"
                  stat={time.approval}
                  hint="מהגשה לאישור ועד האישור בפועל"
                />
                <StatCard
                  title="מחזור טיפול בתקלה"
                  stat={time.resolution}
                  hint="מדיווח התקלה ועד אימות התיקון"
                />
              </div>
            </section>
          )}

          {/* PDF reports by category */}
          <QualityReportPanel />

          <p className="text-center text-xs text-ink-400">
            עודכן {dots(snap.generated_at)} · כל מספר מקושר למרכז המקור שלו — אין חישוב כפול.
          </p>
        </div>
      )}
    </div>
  );
}
