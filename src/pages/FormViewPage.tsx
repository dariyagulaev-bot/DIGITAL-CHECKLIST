import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getFormBundle, type FormBundle } from '@/services/forms';
import { currentItems } from '@/services/installedItems';
import { exportFormToExcel } from '@/exports/excel';
import { elementToPdf } from '@/exports/pdf';
import { Spinner } from '@/components/ui';
import { BackButton } from '@/components/Layout';
import { BlockContent } from '@/components/BlockContent';
import { Icon } from '@/components/Icon';
import { VeroLogo } from '@/components/VeroLogo';
import { useToast } from '@/context/ToastContext';
import {
  formatDate,
  formatDateTime,
  formatDateDots,
  formatTimeHM,
  formatStamp,
  faultTreatmentStatus,
  currentResult,
  formDocumentTitle,
  formFooterNumber,
  statusLabel,
  equipmentItemsOf,
  formHasDisablingFault,
  severityChipClass,
} from '@/exports/labels';
import { FaultTimeline } from '@/components/FaultTimeline';
import FaultQualityActions from '@/components/FaultQualityActions';
import { EquipmentCalibrationLine } from '@/components/EquipmentCalibrationLine';
import { HazardMark } from '@/components/HazardMark';
import { taskCalibrationViews } from '@/services/calibration';
import { FormStatus, SignerType, TaskResult, faultSeverityLabel, type Signature, type CompletedTask, type InstalledItem } from '@/types';

export default function FormViewPage() {
  const { id } = useParams<{ id: string }>();
  const { notify } = useToast();
  const [bundle, setBundle] = useState<FormBundle | null>(null);
  const [installedItems, setInstalledItems] = useState<Map<string, InstalledItem>>(new Map());
  const [loading, setLoading] = useState(true);
  const [busyPdf, setBusyPdf] = useState(false);
  const docRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!id) return;
    getFormBundle(id).then(async (b) => {
      setBundle(b);
      if (b?.form.subsystem_instance_id) {
        const items = await currentItems(b.form.subsystem_instance_id);
        setInstalledItems(new Map(items.map((it) => [it.requirement_block_id, it])));
      }
      setLoading(false);
    });
  }, [id]);

  if (loading) return <Spinner label="טוען…" />;
  if (!bundle) return <div className="p-6">הבד״ח לא נמצא.</div>;

  const { form, tasks, blocks, signatures } = bundle;
  const approved = form.status === FormStatus.APPROVED;
  const perf = signatures.find((s) => s.signer_type === SignerType.PERFORMER);
  const perf2 = signatures.find((s) => s.signer_type === SignerType.PERFORMER2);
  const appr = signatures.find((s) => s.signer_type === SignerType.APPROVER);
  const rep1 = signatures.find((s) => s.signer_type === SignerType.REPAIR_PERFORMER);
  const rep2 = signatures.find((s) => s.signer_type === SignerType.REPAIR_PERFORMER2);
  // The treatment section keeps EVERY original fault (traceability); the results
  // table + totals reflect the CURRENT status, where a resolved fault reads תקין.
  const faults = tasks.filter((t) => t.result === TaskResult.FAULT);
  const okCount = tasks.filter((t) => currentResult(t) === TaskResult.OK).length;
  const faultCount = tasks.filter((t) => currentResult(t) === TaskResult.FAULT).length;

  // Report footer identity (number the performer entered + date + time).
  const footerNumber = formFooterNumber(form);
  const footerDate = formatDateDots(form.date);
  const footerTime = formatTimeHM(form.completed_at || form.created_at);

  const doPdf = async () => {
    if (!docRef.current) return;
    setBusyPdf(true);
    try {
      await elementToPdf(docRef.current, `badach_${form.name}_${form.date}.pdf`, {
        number: footerNumber,
        date: footerDate,
        time: footerTime,
      });
      notify('קובץ PDF נוצר', 'ok');
    } catch (e) {
      notify('יצירת ה-PDF נכשלה: ' + (e as Error).message, 'error');
    } finally {
      setBusyPdf(false);
    }
  };

  const doExcel = async () => {
    try {
      await exportFormToExcel(form.id);
      notify('קובץ Excel נוצר', 'ok');
    } catch (e) {
      notify((e as Error).message, 'error');
    }
  };

  return (
    <div className="min-h-full bg-slate-200 py-6 print:bg-white print:py-0">
      {/* Toolbar */}
      <div className="no-print mx-auto mb-4 flex max-w-4xl flex-wrap items-center justify-between gap-2 px-4">
        <div className="flex gap-2">
          <BackButton />
          <Link to="/" className="btn-ghost btn-sm gap-1.5">
            <Icon name="clipboard-check" size={16} /> דף הבית
          </Link>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-outline btn-sm gap-1.5" onClick={() => window.print()}>
            <Icon name="printer" size={16} /> הדפס
          </button>
          <button className="btn-outline btn-sm gap-1.5" onClick={doPdf} disabled={busyPdf}>
            <Icon name="download" size={16} /> {busyPdf ? 'יוצר PDF…' : 'PDF'}
          </button>
          <button className="btn-outline btn-sm gap-1.5" onClick={doExcel}>
            <Icon name="file" size={16} /> Excel
          </button>
        </div>
      </div>

      {/* A4 document */}
      <div
        ref={docRef}
        className="print-page mx-auto max-w-4xl bg-white p-8 shadow-soft"
        style={{ width: '210mm', maxWidth: '100%' }}
      >
        {/* Branded document header — enlarged VERO logo (vector, stays crisp),
            with a tiny discreet development credit tucked directly beneath it. */}
        <div className="mb-4 flex items-start justify-between border-b border-slate-200 pb-4">
          <div className="flex flex-col items-start gap-0.5">
            <VeroLogo variant="compact" tone="light" scale={1.6} />
            <div className="text-[8px] font-normal leading-none text-slate-400">
              פיתוח המערכת: דריה ג.
            </div>
          </div>
          <div className="text-right">
            <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
              דוח בדיקה
            </div>
            <div className="text-[13px] font-semibold text-slate-600">
              {formatDate(form.date)}
              {form.number ? ` · מס' ${form.number}` : ''}
            </div>
          </div>
        </div>

        {/* Status banner */}
        <div
          className={`mb-4 rounded-md px-4 py-2 text-center text-lg font-bold ${
            approved ? 'bg-ok-100 text-ok-700' : 'bg-pending-100 text-pending-700'
          }`}
        >
          סטטוס הבד״ח: {statusLabel(form.status)}
          {approved ? '' : ' — טרם אושר'}
        </div>

        {/* Disabling-fault indicator — clear and prominent in the official document. */}
        {formHasDisablingFault(tasks) && (
          <div className="avoid-break mb-4 flex items-center justify-center gap-2 rounded-md border-2 border-fault-300 bg-fault-50 px-4 py-2 text-[15px] font-bold text-fault-700">
            <Icon name="alert" size={18} /> קיימת תקלה משביתה
          </div>
        )}

        {/* Tracking faults active AT execution (frozen snapshot) — kept in the
            official document even after the tracking is later closed. */}
        {(form.tracking_faults_snapshot?.length ?? 0) > 0 && (
          <div className="avoid-break mb-4 rounded-md border border-pending-300 bg-pending-50 p-3">
            <div className="mb-1.5 text-[14px] font-bold text-pending-800">
              ⚠️ תקלות במעקב בזמן ביצוע הבד״ח: {form.tracking_faults_snapshot!.length}
            </div>
            <ul className="space-y-1 text-[13px] text-slate-700">
              {form.tracking_faults_snapshot!.map((t) => (
                <li key={t.id}>
                  <span className="font-semibold">{t.description}</span>
                  {' · '}בד״ח מקור <bdi>{t.source_form_number}</bdi>
                  {' · '}{t.source_rank_name}
                  {' · '}{t.repair_status === 'not_repaired' ? 'טרם תוקנה' : t.repair_status === 'repair_approved' ? 'תוקנה ואושרה' : 'תוקנה'} · במעקב
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Header */}
        <div className="mb-4 border-b-2 border-slate-800 pb-3">
          <div className="text-sm font-bold text-brand-700">{formDocumentTitle(form)}</div>
          <h1
            dir="rtl"
            className="flex flex-wrap items-center gap-x-2 gap-y-1 text-2xl font-bold text-slate-900"
          >
            {form.system_name_snapshot && <bdi>{form.system_name_snapshot}</bdi>}
            {form.unit_name_snapshot && (
              <>
                <span className="font-normal text-slate-300">|</span>
                <span>
                  מספר מערכת <bdi>{form.unit_name_snapshot}</bdi>
                </span>
              </>
            )}
            <span className="font-normal text-slate-300">|</span>
            <bdi>{formatDateDots(form.date)}</bdi>
          </h1>
          <div className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-sm text-slate-700 sm:grid-cols-3">
            <div>
              <span className="font-semibold">סוג מערכת: </span>
              {form.system_name_snapshot || '—'}
            </div>
            <div>
              <span className="font-semibold">מספר מערכת: </span>
              {form.unit_name_snapshot || '—'}
            </div>
            <div>
              <span className="font-semibold">דרג בדיקה: </span>
              {form.rank_name_snapshot || '—'}
            </div>
            <div>
              <span className="font-semibold">מספר בד״ח: </span>
              {form.number || '—'}
            </div>
            <div>
              <span className="font-semibold">סיווג: </span>
              <span className="font-bold text-slate-900">{form.classification ?? 'בלמ״ס'}</span>
            </div>
            {form.phase_name_snapshot && (
              <div>
                <span className="font-semibold">שלב: </span>
                <span className="font-bold text-slate-900">{form.phase_name_snapshot}</span>
              </div>
            )}
            <div>
              <span className="font-semibold">תאריך: </span>
              {formatDate(form.date)}
            </div>
            <div className="col-span-2 sm:col-span-3">
              <span className="font-semibold">מבצעים: </span>
              1. {form.performer_name}
              {form.performer2_name ? <span> &nbsp;·&nbsp; 2. {form.performer2_name}</span> : null}
            </div>
            <div>
              <span className="font-semibold">מאשר: </span>
              {form.approver_name || '—'}
            </div>
            <div>
              <span className="font-semibold">סטטוס: </span>
              {statusLabel(form.status)}
            </div>
          </div>
        </div>

        {/* Unified content — check rows grouped into tables, with sections,
            instructions, images, equipment and measurement tables interleaved
            in the admin-designed order. Read-only; prints full. */}
        {(() => {
          type Item =
            | { sort: number; kind: 'check'; task: (typeof tasks)[number] }
            | { sort: number; kind: 'block'; block: (typeof blocks)[number] };
          const items: Item[] = [
            ...tasks.map((t) => ({ sort: t.sort_order, kind: 'check' as const, task: t })),
            ...blocks.map((b) => ({ sort: b.sort_order, kind: 'block' as const, block: b })),
          ].sort((a, b) => a.sort - b.sort);
          const nodes: React.ReactNode[] = [];
          let buf: typeof tasks = [];
          const flush = (keyId: string) => {
            if (!buf.length) return;
            const group = buf;
            buf = [];
            nodes.push(
              <div key={`checks-${keyId}`} className="-mx-1 overflow-x-auto">
                <table className="w-full min-w-[520px] border-collapse text-right text-sm">
                  <thead>
                    <tr className="bg-slate-800 text-white">
                      <th className="border border-slate-300 p-2">שם האזור</th>
                      <th className="border border-slate-300 p-2">פעולה</th>
                      <th className="border border-slate-300 p-2">ציוד נדרש</th>
                      <th className="border border-slate-300 p-2 text-center">תקין</th>
                      <th className="border border-slate-300 p-2 text-center">לא תקין</th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.map((t) => {
                      const cur = currentResult(t);
                      const isOk = cur === TaskResult.OK;
                      const isFault = cur === TaskResult.FAULT;
                      return (
                        <tr key={t.id} className={isFault ? 'bg-fault-50' : ''}>
                          <td className="border border-slate-300 p-2 align-top font-medium">
                            {t.part_name_snapshot}
                            {t.hazard_snapshot && <HazardMark hazard={t.hazard_snapshot} print />}
                          </td>
                          <td className="border border-slate-300 p-2 align-top">{t.action_snapshot}</td>
                          <td className="border border-slate-300 p-2 align-top">
                            <ReportEquipment task={t} date={form.date} />
                          </td>
                          {t.no_result ? (
                            <td className="border border-slate-300 p-2 text-center text-[12px] text-ink-400" colSpan={2}>תיעוד בלבד</td>
                          ) : (
                            <>
                              <td className="border border-slate-300 p-2 text-center text-lg font-bold text-ok-600">{isOk ? '✓' : ''}</td>
                              <td className="border border-slate-300 p-2 text-center text-lg font-bold text-fault-600">{isFault ? '✕' : ''}</td>
                            </>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            );
          };
          items.forEach((it, i) => {
            if (it.kind === 'check') buf.push(it.task);
            else {
              flush(`b${i}`);
              nodes.push(
                <div key={it.block.id} className="avoid-break">
                  <BlockContent block={it.block} context="report" installedItems={installedItems} />
                </div>
              );
            }
          });
          flush('end');
          return <div className="space-y-3">{nodes}</div>;
        })()}

        {/* Totals */}
        <div className="mt-3 flex flex-wrap gap-4 text-sm font-semibold text-slate-700">
          <span>סה״כ בדיקות: {tasks.length}</span>
          <span className="text-ok-600">תקין: {okCount}</span>
          <span className="text-fault-600">לא תקין: {faultCount}</span>
        </div>

        {/* Faults, and — where they occurred — the full, continuous treatment.
            An official, compact part of the report (never a bolted-on appendix). */}
        {faults.length > 0 && (
          <div className="mt-5">
            <h3 className="mb-2 font-bold text-fault-700">
              {faults.some((t) => t.returned_for_fix || t.transferred_for_treatment)
                ? 'תקלות וטיפול שבוצע'
                : 'פירוט אי-תקינות'}
            </h3>
            {/* Treating-rank team (shown when sections were routed to a treating
                rank). Original inspection performers stay in the header above. */}
            {form.treatment_rank_id && (
              <div className="mb-2 rounded-md border border-pending-200 bg-pending-50 px-3 py-1.5 text-[12.5px] text-slate-700">
                <span className="font-semibold text-pending-700">טיפול {form.treatment_rank_name}: </span>
                מבצע תיקון 1: {form.treatment_performer1_name || '—'} · מבצע תיקון 2:{' '}
                {form.treatment_performer2_name || '—'}
                {form.transferred_by_name && (
                  <span className="text-slate-500">
                    {' '}· הועבר ע״י {form.transferred_by_name} · {formatStamp(form.transferred_at)}
                  </span>
                )}
                {(rep1 || rep2) && (
                  <div className="mt-1.5 flex flex-wrap gap-4">
                    {rep1 && (
                      <figure className="text-center">
                        <img
                          src={rep1.signature_data}
                          alt="חתימת מבצע תיקון 1"
                          className="h-12 rounded border border-slate-200 bg-white"
                        />
                        <figcaption className="text-[10px] text-slate-500">
                          {rep1.signer_name}
                        </figcaption>
                      </figure>
                    )}
                    {rep2 && (
                      <figure className="text-center">
                        <img
                          src={rep2.signature_data}
                          alt="חתימת מבצע תיקון 2"
                          className="h-12 rounded border border-slate-200 bg-white"
                        />
                        <figcaption className="text-[10px] text-slate-500">
                          {rep2.signer_name}
                        </figcaption>
                      </figure>
                    )}
                  </div>
                )}
              </div>
            )}
            <div className="space-y-2">
              {faults.map((t) => (
                <FaultReportCard key={t.id} task={t} />
              ))}
            </div>
          </div>
        )}

        {/* Quality actions (screen-only): open treatment task / RCA from a fault */}
        {form.status === FormStatus.APPROVED && faults.length > 0 && <FaultQualityActions faults={faults} />}

        {/* Signatures — two performers + approver */}
        <div className="sig-grid mt-8 grid grid-cols-3 gap-4">
          <SignatureBlock title="חתימת מבצע 1" sig={perf} />
          <SignatureBlock title="חתימת מבצע 2" sig={perf2} />
          <SignatureBlock title="מאשר הבדיקה" sig={appr} />
        </div>

        {/* On-screen footer (web view only — excluded from print & PDF, which
            use the repeating per-page footer instead). */}
        <div className="pdf-ignore no-print mt-8 flex items-center justify-between border-t border-slate-200 pt-3">
          <VeroLogo variant="compact" tone="light" />
          <div className="text-left text-[11px] text-slate-400">
            מס' בד״ח: {footerNumber} · מסמך זה הופק ממערכת VERO ·{' '}
            {formatDateTime(new Date().toISOString())}
          </div>
        </div>
      </div>

      {/* Repeating print footer — rendered at the bottom of EVERY printed page
          (fixed position repeats per page in Chromium). Hidden on screen and in
          the PDF raster (.pdf-ignore); the PDF stamps its own per-page footer. */}
      <div className="print-footer pdf-ignore" aria-hidden="true">
        <span className="pf-line">
          מס' בד״ח: {footerNumber} <span className="pf-sep">|</span> תאריך: {footerDate}{' '}
          <span className="pf-sep">|</span> שעה: {footerTime}
        </span>
      </div>
    </div>
  );
}

/**
 * One fault in the report: the fault description reads first and largest; the
 * approver note and the documented treatment follow; the timeline is a single
 * small, muted line at the bottom (secondary). Compact and official — never a
 * bulky card per event.
 */
function FaultReportCard({ task: t }: { task: CompletedTask }) {
  const treated = !!t.returned_for_fix || !!t.transferred_for_treatment;
  const status = faultTreatmentStatus(t);
  return (
    <div className="fault-card rounded-lg border border-fault-200 bg-fault-50 p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold text-slate-800">{t.part_name_snapshot}</span>
            <span className="text-xs text-slate-500">{t.action_snapshot}</span>
            {t.fault_severity && (
              <span className={`rounded border px-1.5 py-0.5 text-[11px] font-bold ${severityChipClass(t.fault_severity)}`}>
                חומרה: {faultSeverityLabel(t.fault_severity)}
              </span>
            )}
            {treated && (
              <span
                className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${
                  status.includes('אומת')
                    ? 'bg-ok-100 text-ok-700'
                    : status.includes('לא תוקן')
                      ? 'bg-fault-100 text-fault-700'
                      : 'bg-pending-100 text-pending-700'
                }`}
              >
                {status}
              </span>
            )}
          </div>
          <div className="mt-1 text-sm text-slate-800">
            <span className="font-semibold text-fault-700">תקלה: </span>
            {t.comment.trim() || '— לא הוזן פירוט —'}
          </div>

          {treated && (
            <div className="mt-1.5 space-y-0.5 text-[12.5px] text-slate-700">
              {(t.return_note || t.transfer_section_note) && (
                <div>
                  <span className="font-semibold text-pending-700">הערת המאשר: </span>
                  {t.return_note || t.transfer_section_note}
                </div>
              )}
              {t.repair_reported && (
                <div>
                  <span className="font-semibold text-brand-700">טיפול שבוצע: </span>
                  {t.repair_done ? t.repair_description || '—' : 'התקלה לא תוקנה'}
                  {t.repair_done && t.repair_description ? '' : ''}
                </div>
              )}
              {t.repaired_by_name && (
                <div className="text-slate-500">
                  טופל ע״י: {t.repaired_by_name} · {formatStamp(t.repaired_at)}
                </div>
              )}
              {t.verified && (
                <div className="text-slate-500">
                  אומת ע״י: {t.verified_by_name} · {formatStamp(t.verified_at)}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Before / after images, compact */}
        <div className="flex shrink-0 gap-1.5">
          {t.fault_image && (
            <figure className="text-center">
              <img src={t.fault_image} alt="לפני" className="h-20 w-20 rounded object-cover" />
              <figcaption className="text-[10px] text-slate-500">לפני</figcaption>
            </figure>
          )}
          {t.repair_image && (
            <figure className="text-center">
              <img src={t.repair_image} alt="אחרי" className="h-20 w-20 rounded object-cover" />
              <figcaption className="text-[10px] text-slate-500">אחרי</figcaption>
            </figure>
          )}
        </div>
      </div>

      {treated && (t.fault_events?.length ?? 0) > 1 && (
        <div className="mt-2 border-t border-fault-200/70 pt-1.5">
          <FaultTimeline events={t.fault_events} repairDone={t.repair_done} />
        </div>
      )}
    </div>
  );
}

/** Equipment rendered as an orderly list inside the report's "ציוד נדרש" column
 *  (wraps and grows the row automatically; never breaks the table). */
function ReportEquipment({ task, date }: { task: CompletedTask; date: string }) {
  const list = equipmentItemsOf(task.equipment_items_snapshot, task.equipment_snapshot);
  const views = taskCalibrationViews(task, date);
  if (list.length === 0) return <span>ללא</span>;
  return (
    <ul className={list.length > 1 ? 'space-y-1' : ''}>
      {list.map((it, i) => (
        <li key={i} className="flex gap-1.5">
          {list.length > 1 && <span className="shrink-0">•</span>}
          <span className="min-w-0">
            {it}
            <EquipmentCalibrationLine view={views[i]} compact />
          </span>
        </li>
      ))}
    </ul>
  );
}

function SignatureBlock({ title, sig }: { title: string; sig: Signature | undefined }) {
  return (
    <div className="rounded-lg border border-slate-300 p-3">
      <div className="mb-2 border-b border-slate-200 pb-1 text-center font-bold text-slate-800">
        {title}
      </div>
      {sig ? (
        <>
          <div className="text-sm text-slate-700">
            <span className="font-semibold">שם: </span>
            {sig.signer_name}
          </div>
          <div className="my-2 flex h-24 items-center justify-center rounded bg-slate-50">
            <img src={sig.signature_data} alt="חתימה" className="max-h-24" />
          </div>
          <div className="text-xs text-slate-500">
            תאריך: {formatDate(sig.signed_at)} · שעה: {formatDateTime(sig.signed_at).split(', ')[1] ?? ''}
          </div>
        </>
      ) : (
        <div className="flex h-32 items-center justify-center text-slate-400">טרם נחתם</div>
      )}
    </div>
  );
}
