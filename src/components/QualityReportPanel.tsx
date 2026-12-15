import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/Icon';
import { useToast } from '@/context/ToastContext';
import { dots, todayStr } from '@/services/dates';
import { elementToPdf } from '@/exports/pdf';
import { QualityReportDocument } from '@/components/QualityReportDocument';
import {
  buildQualityReport,
  reportKindLabel,
  reportSystemsOptions,
  REPORT_KINDS,
  type QualityReport,
  type ReportKind,
} from '@/services/qualityReport';

/**
 * Admin panel: pick a quality CATEGORY (+ optional system / date range) and
 * export a polished PDF. The A4 document is rendered off-screen only during
 * export and captured by the shared elementToPdf().
 */
export function QualityReportPanel() {
  const { notify } = useToast();
  const docRef = useRef<HTMLDivElement>(null);

  const [kind, setKind] = useState<ReportKind>('systems_with_faults');
  const [systemId, setSystemId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [systems, setSystems] = useState<{ id: string; name: string }[]>([]);
  const [exporting, setExporting] = useState(false);
  const [report, setReport] = useState<QualityReport | null>(null);

  useEffect(() => {
    reportSystemsOptions().then(setSystems).catch(() => {});
  }, []);

  const current = REPORT_KINDS.find((r) => r.kind === kind);

  async function onExport() {
    if (exporting) return;
    setExporting(true);
    try {
      const r = await buildQualityReport(kind, {
        systemId: systemId || undefined,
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
      notify(r.total_rows ? 'הדוח הופק בהצלחה' : 'הדוח הופק — אין נתונים בקטגוריה זו', 'ok');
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
        <span className="rounded-full bg-ink-100 px-2 py-0.5 text-xs text-ink-500">לפי קטגוריה</span>
      </div>

      <div className="rounded-2xl border border-ink-100 bg-white p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          {/* Category */}
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink-600">קטגוריה</span>
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as ReportKind)}
              className="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm outline-none focus:border-brand-400"
            >
              {REPORT_KINDS.map((r) => (
                <option key={r.kind} value={r.kind}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>

          {/* System filter */}
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink-600">מערכת (אופציונלי)</span>
            <select
              value={systemId}
              onChange={(e) => setSystemId(e.target.value)}
              className="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm outline-none focus:border-brand-400"
            >
              <option value="">כל המערכות</option>
              {systems.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>

          {/* Date range */}
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink-600">מתאריך (אופציונלי)</span>
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm outline-none focus:border-brand-400"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink-600">עד תאריך (אופציונלי)</span>
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm outline-none focus:border-brand-400"
            />
          </label>
        </div>

        {current && <p className="mt-3 text-xs text-ink-500">{current.desc}</p>}

        <div className="mt-4 flex justify-end">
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
