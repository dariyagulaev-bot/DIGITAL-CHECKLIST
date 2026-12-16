import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@/components/Icon';
import { useToast } from '@/context/ToastContext';
import { dots, todayStr } from '@/services/dates';
import { elementToPdf } from '@/exports/pdf';
import { QualityReportDocument } from '@/components/QualityReportDocument';
import {
  buildQualityReport,
  filterCapabilities,
  reportKindLabel,
  reportSystemsOptions,
  reportRanksOptions,
  REPORT_KINDS,
  SEVERITY_FILTER_OPTIONS,
  STATUS_FILTER_OPTIONS,
  type QualityReport,
  type ReportKind,
  type ReportStatusFilter,
} from '@/services/qualityReport';
import type { FaultSeverity } from '@/types';

/**
 * Admin panel: pick a quality CATEGORY, then narrow it with any combination of
 * optional filters (system, rank, severity, status, date range). Only the
 * filters that are meaningful for the chosen category are shown. The A4
 * document is rendered off-screen during export and captured by elementToPdf().
 */
export function QualityReportPanel() {
  const { notify } = useToast();
  const docRef = useRef<HTMLDivElement>(null);

  const [kind, setKind] = useState<ReportKind>('systems_with_faults');
  const [systemId, setSystemId] = useState('');
  const [rankId, setRankId] = useState('');
  const [severity, setSeverity] = useState<FaultSeverity | ''>('');
  const [status, setStatus] = useState<ReportStatusFilter | ''>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const [systems, setSystems] = useState<{ id: string; name: string }[]>([]);
  const [ranks, setRanks] = useState<{ id: string; name: string }[]>([]);
  const [exporting, setExporting] = useState(false);
  const [report, setReport] = useState<QualityReport | null>(null);

  useEffect(() => {
    reportSystemsOptions().then(setSystems).catch(() => {});
    reportRanksOptions().then(setRanks).catch(() => {});
  }, []);

  const current = REPORT_KINDS.find((r) => r.kind === kind);
  const cap = useMemo(() => filterCapabilities(kind), [kind]);

  const activeCount =
    (cap.system && systemId ? 1 : 0) +
    (cap.rank && rankId ? 1 : 0) +
    (cap.severity && severity ? 1 : 0) +
    (cap.status && status ? 1 : 0) +
    (cap.dates && (from || to) ? 1 : 0);

  function clearFilters() {
    setSystemId('');
    setRankId('');
    setSeverity('');
    setStatus('');
    setFrom('');
    setTo('');
  }

  const iso = (d: Date) => d.toISOString().slice(0, 10);
  function setThisYear() {
    const now = new Date();
    setFrom(`${now.getFullYear()}-01-01`);
    setTo(iso(now));
  }
  function setThisMonth() {
    const now = new Date();
    setFrom(iso(new Date(now.getFullYear(), now.getMonth(), 1)));
    setTo(iso(now));
  }

  const selectCls =
    'w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm outline-none focus:border-brand-400';
  const labelCls = 'mb-1 block text-xs font-semibold text-ink-600';

  async function onExport() {
    if (exporting) return;
    setExporting(true);
    try {
      const r = await buildQualityReport(kind, {
        systemId: systemId || undefined,
        rankId: rankId || undefined,
        severity: severity || undefined,
        status: status || undefined,
        from: from || undefined,
        to: to || undefined,
      });
      setReport(r);
      // Let the off-screen document paint, then make sure fonts are ready.
      await new Promise((res) => setTimeout(res, 80));
      try {
        await (document as Document).fonts?.ready;
      } catch {
        /* fonts API optional */
      }
      if (!docRef.current) throw new Error('מסמך הדוח לא נוצר');
      const now = new Date();
      const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      await elementToPdf(docRef.current, `${reportKindLabel(kind)}-${todayStr()}.pdf`, {
        number: '',
        date: dots(todayStr()),
        time,
        title: r.title,
      });
      notify(r.total_rows ? 'הדוח הופק בהצלחה' : 'הדוח הופק — אין נתונים בסינון שנבחר', 'ok');
    } catch (e) {
      notify((e as Error).message || 'שגיאה בהפקת הדוח', 'error');
    } finally {
      setExporting(false);
      setReport(null);
    }
  }

  return (
    <section>
      <div className="mb-2 flex items-center gap-2">
        <h2 className="text-sm font-bold text-ink-700">הפקת דוח PDF</h2>
        <span className="rounded-full bg-ink-100 px-2 py-0.5 text-xs text-ink-500">
          סינון חופשי — לפי מערכת, דרג, חומרה, סטטוס ותאריך
        </span>
      </div>

      <div className="rounded-2xl border border-ink-100 bg-white p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {/* Category */}
          <label className="block">
            <span className={labelCls}>קטגוריה</span>
            <select value={kind} onChange={(e) => setKind(e.target.value as ReportKind)} className={selectCls}>
              {REPORT_KINDS.map((r) => (
                <option key={r.kind} value={r.kind}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>

          {/* System */}
          {cap.system && (
            <label className="block">
              <span className={labelCls}>מערכת</span>
              <select value={systemId} onChange={(e) => setSystemId(e.target.value)} className={selectCls}>
                <option value="">כל המערכות</option>
                {systems.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {/* Rank */}
          {cap.rank && (
            <label className="block">
              <span className={labelCls}>דרג בדיקה</span>
              <select value={rankId} onChange={(e) => setRankId(e.target.value)} className={selectCls}>
                <option value="">כל הדרגים</option>
                {ranks.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {/* Severity */}
          {cap.severity && (
            <label className="block">
              <span className={labelCls}>חומרה</span>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value as FaultSeverity | '')}
                className={selectCls}
              >
                <option value="">כל החומרות</option>
                {SEVERITY_FILTER_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          )}

          {/* Status */}
          {cap.status && (
            <label className="block">
              <span className={labelCls}>סטטוס</span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ReportStatusFilter | '')}
                className={selectCls}
              >
                <option value="">כל הסטטוסים</option>
                {STATUS_FILTER_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          )}

          {/* Date range */}
          {cap.dates && (
            <>
              <label className="block">
                <span className={labelCls}>מתאריך</span>
                <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={selectCls} />
              </label>
              <label className="block">
                <span className={labelCls}>עד תאריך</span>
                <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={selectCls} />
              </label>
            </>
          )}
        </div>

        {cap.dates && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-ink-600">תקופה מהירה:</span>
            <button type="button" onClick={setThisYear} className="rounded-full border border-ink-200 px-3 py-1 text-xs font-medium text-ink-600 hover:border-brand-400 hover:text-brand-700">
              השנה
            </button>
            <button type="button" onClick={setThisMonth} className="rounded-full border border-ink-200 px-3 py-1 text-xs font-medium text-ink-600 hover:border-brand-400 hover:text-brand-700">
              החודש
            </button>
            <button type="button" onClick={() => { setFrom(''); setTo(''); }} className="rounded-full border border-ink-200 px-3 py-1 text-xs font-medium text-ink-600 hover:border-brand-400 hover:text-brand-700">
              כל התקופה
            </button>
          </div>
        )}

        {current && <p className="mt-3 text-xs text-ink-500">{current.desc}</p>}

        <div className="mt-4 flex items-center justify-between gap-3">
          <div className="text-xs text-ink-500">
            {activeCount > 0 ? (
              <button type="button" onClick={clearFilters} className="inline-flex items-center gap-1 text-ink-500 hover:text-ink-700">
                <Icon name="x" className="h-3.5 w-3.5" />
                ניקוי סינון ({activeCount})
              </button>
            ) : (
              <span>ללא סינון — הדוח יכלול את כל הנתונים בקטגוריה</span>
            )}
          </div>
          <button
            onClick={onExport}
            disabled={exporting}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-60"
          >
            <Icon name={exporting ? 'refresh' : 'download'} className={`h-4 w-4 ${exporting ? 'animate-spin' : ''}`} />
            {exporting ? 'מפיק דוח…' : 'ייצוא PDF'}
          </button>
        </div>
      </div>

      {/* Off-screen A4 document — rendered only during export so html2canvas can capture it. */}
      {report && (
        <div style={{ position: 'fixed', left: -10000, top: 0, zIndex: -1 }} aria-hidden="true">
          <QualityReportDocument ref={docRef} report={report} />
        </div>
      )}
    </section>
  );
}
