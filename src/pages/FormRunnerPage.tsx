import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useUnsavedGuard } from '@/context/NavGuardContext';
import {
  addSignature,
  deleteDraft,
  getFormBundle,
  isEditableByPerformer,
  reportRepair,
  setBlockData,
  setBlockTimer,
  setTaskComment,
  setTaskFaultImage,
  setTaskCalibration,
  setTaskResult,
  setFormPhase,
  submitForApproval,
  updateFormMeta,
  validateForSubmit,
  type FormBundle,
} from '@/services/forms';
import { fileToManagedDataUrl } from '@/services/images';
import { listCertifiedPerformerUsers } from '@/services/certifications';
import { FormStatus, SignerType, TaskResult, type CompletedTask, type Signature } from '@/types';
import { equipmentItemsOf, formatDateDots, formatDateTime, formatStamp, faultTreatmentStatus, formHasDisablingFault, severityChipClass } from '@/exports/labels';
import { EquipmentCalibrationLine } from '@/components/EquipmentCalibrationLine';
import { calibrationState, taskCalibrationViews } from '@/services/calibration';
import { faultSeverityLabel } from '@/types';
import { PerformerSelect } from '@/components/PerformerSelect';
import { SignaturePad, type SignaturePadHandle } from '@/components/SignaturePad';
import { Modal, Spinner, StatusBadge } from '@/components/ui';
import { FaultModal } from '@/components/FaultModal';
import { RepairModal } from '@/components/RepairModal';
import { FaultTimeline } from '@/components/FaultTimeline';
import { BlockContent } from '@/components/BlockContent';
import { HazardMark } from '@/components/HazardMark';
import { TrackedItemRunnerCard } from '@/components/TrackedItemRunnerCard';
import { Icon } from '@/components/Icon';
import { ApprovalSection } from './ApprovalSection';
import { TreatmentSection } from './TreatmentSection';
import { currentItems } from '@/services/installedItems';
import type { CompletedBlock, InstalledItem } from '@/types';

interface PerfSigHandle {
  isDirty: () => boolean;
  save: () => Promise<void>;
}

export default function FormRunnerPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();

  const [bundle, setBundle] = useState<FormBundle | null>(null);
  const [installedItems, setInstalledItems] = useState<Map<string, InstalledItem>>(new Map());
  const [loading, setLoading] = useState(true);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const performer2Ref = useRef<HTMLButtonElement>(null);
  const [performers, setPerformers] = useState<Array<{ id: string; full_name: string }>>([]);
  const [faultTaskId, setFaultTaskId] = useState<string | null>(null);
  const [repairTaskId, setRepairTaskId] = useState<string | null>(null);
  const [checkedTools, setCheckedTools] = useState<Set<string>>(new Set());
  // Local, responsive overlay of measurement-table cells (keeps typing smooth);
  // persisted to the DB (autosave) via a short debounce per block.
  const [tableCells, setTableCells] = useState<Record<string, Record<string, string>>>({});
  const saveTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  // Live overlay of performer-entered calibration (serial/expiry) per
  // `${taskId}|${itemIndex}`, autosaved to the DB with a short debounce.
  const [calDraft, setCalDraft] = useState<Record<string, { serial: string; expiry: string }>>({});
  const calTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const sig1 = useRef<PerfSigHandle>(null);
  const sig2 = useRef<PerfSigHandle>(null);

  const load = useCallback(async () => {
    if (!id) return;
    const b = await getFormBundle(id);
    setBundle(b);
    // Maintenance בд״ח: resolve the physical subsystem's current installed
    // items (keyed by requirement) so tracked_item blocks render live state.
    if (b?.form.subsystem_instance_id) {
      const items = await currentItems(b.form.subsystem_instance_id);
      setInstalledItems(new Map(items.map((it) => [it.requirement_block_id, it])));
    } else {
      setInstalledItems(new Map());
    }
    // Seed the local cell overlay from the persisted block data.
    const seed: Record<string, Record<string, string>> = {};
    for (const blk of b?.blocks ?? []) {
      if (blk.type === 'table') seed[blk.id] = { ...(blk.data?.cells ?? {}) };
    }
    setTableCells(seed);
    // Seed the calibration overlay from the stored performer entries.
    const calSeed: Record<string, { serial: string; expiry: string }> = {};
    for (const t of b?.tasks ?? []) {
      const req = t.equipment_calibration_snapshot ?? [];
      const entries = t.equipment_calibration_entries ?? [];
      (t.equipment_items_snapshot ?? []).forEach((_, i) => {
        if (req[i]?.requires_calibration) {
          const e = entries[i];
          calSeed[`${t.id}|${i}`] = { serial: e?.serial_number ?? '', expiry: e?.calibration_expiry ?? '' };
        }
      });
    }
    setCalDraft(calSeed);
    setLoading(false);
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  // מבצע 2 options: active PERFORMER users CERTIFIED for this form's system +
  // rank (hierarchical), excluding performer 1. Enforced again on save.
  useEffect(() => {
    const f = bundle?.form;
    if (!f) return;
    listCertifiedPerformerUsers(f.system_id, f.rank_id, f.performer_user_id)
      .then(setPerformers)
      .catch(() => setPerformers([]));
  }, [bundle?.form]);

  // Guard back-navigation while either performer has drawn but not saved a signature.
  useUnsavedGuard(
    () => !!(sig1.current?.isDirty() || sig2.current?.isDirty()),
    async () => {
      await sig1.current?.save();
      await sig2.current?.save();
    }
  );

  if (loading) return <Spinner label="טוען בד״ח…" />;
  if (!bundle || !user) return <div className="card p-6">הבד״ח לא נמצא.</div>;

  const { form, tasks, blocks, signatures } = bundle;
  const editable = isEditableByPerformer(form) && form.performer_user_id === user.id;
  const perf1Sig = signatures.find((s) => s.signer_type === SignerType.PERFORMER);
  const perf2Sig = signatures.find((s) => s.signer_type === SignerType.PERFORMER2);

  const total = tasks.length;
  const marked = tasks.filter((t) => t.result !== TaskResult.UNSET).length;
  const faultCount = tasks.filter((t) => t.result === TaskResult.FAULT).length;
  const progress = total ? Math.round((marked / total) * 100) : 0;

  // Consolidated shopping-list of all unique equipment across the whole בד״ח —
  // a pre-work aid for the performer only (never shown in view / PDF / print).
  const toolList: string[] = [];
  const seenTool = new Set<string>();
  const addTool = (it: string) => {
    if (it && !seenTool.has(it)) {
      seenTool.add(it);
      toolList.push(it);
    }
  };
  for (const t of tasks) {
    for (const it of equipmentItemsOf(t.equipment_items_snapshot, t.equipment_snapshot)) addTool(it);
  }
  for (const b of blocks) {
    if (b.type === 'equipment') {
      for (const it of (b.config_snapshot as { items?: string[] }).items ?? []) addTool(it);
    }
  }

  const onPickPerformer2 = async (sel: { id: string; name: string }) => {
    try {
      await updateFormMeta(form.id, user.id, { performer2_id: sel.id, performer2_name: sel.name });
      await load();
    } catch (e) {
      notify((e as Error).message, 'error');
    }
  };

  const onResult = async (task: CompletedTask, result: TaskResult) => {
    const next = task.result === result ? TaskResult.UNSET : result;
    if (
      task.result === TaskResult.FAULT &&
      next !== TaskResult.FAULT &&
      (task.comment.trim() || task.fault_image)
    ) {
      const ok = confirm(
        'קיים פירוט אי-תקינות עבור שורה זו. שינוי הסימון ימחק את הפירוט והתמונה. להמשיך?'
      );
      if (!ok) return;
    }
    try {
      await setTaskResult(form.id, user.id, task.id, next);
      await load();
      if (next === TaskResult.FAULT) setFaultTaskId(task.id);
    } catch (e) {
      notify((e as Error).message, 'error');
    }
  };

  const openFault = (task: CompletedTask) => setFaultTaskId(task.id);
  const onComment = async (task: CompletedTask, comment: string) => {
    try {
      await setTaskComment(form.id, user.id, task.id, comment);
    } catch (e) {
      notify((e as Error).message, 'error');
    }
  };
  const onFaultImage = async (task: CompletedTask, file: File | null) => {
    try {
      const data = file ? await fileToManagedDataUrl(file) : null;
      await setTaskFaultImage(form.id, user.id, task.id, data);
      await load();
    } catch (e) {
      notify((e as Error).message, 'error');
    }
  };

  const onSubmitRepair = async (r: { done: boolean; description: string; image: string | null }) => {
    if (!repairTaskId) return;
    await reportRepair({ formId: form.id, userId: user.id, taskId: repairTaskId, ...r });
    notify('הדיווח על הטיפול נשמר', 'ok');
    await load();
  };

  // Measurement-table edit: update the local overlay immediately (smooth typing)
  // and debounce-persist to the DB (autosave, survives restart).
  const onTableChange = (blockId: string, cells: Record<string, string>) => {
    setTableCells((prev) => ({ ...prev, [blockId]: cells }));
    if (saveTimers.current[blockId]) clearTimeout(saveTimers.current[blockId]);
    saveTimers.current[blockId] = setTimeout(() => {
      setBlockData(form.id, user.id, blockId, cells).catch((e) => notify((e as Error).message, 'error'));
    }, 250);
  };

  // Measurement-duration timer: stamp the device clock on Start/Stop (or reset),
  // persist, then reload so the computed duration + result refresh immediately.
  const onTableTimer = async (blockId: string, action: 'start' | 'stop' | 'reset') => {
    try {
      // Flush any pending cell autosave first so it isn't lost on reload.
      if (saveTimers.current[blockId]) {
        clearTimeout(saveTimers.current[blockId]);
        delete saveTimers.current[blockId];
        if (tableCells[blockId]) await setBlockData(form.id, user.id, blockId, tableCells[blockId]);
      }
      await setBlockTimer(form.id, user.id, blockId, action);
      await load();
    } catch (e) {
      notify((e as Error).message, 'error');
    }
  };

  // Performer enters calibration (serial/expiry) for a required item. Live overlay
  // + debounced persist (who/when stamped in the service). No reload — the badge
  // updates from the live draft so typing stays smooth.
  const onCalChange = (taskId: string, index: number, patch: Partial<{ serial: string; expiry: string }>) => {
    const key = `${taskId}|${index}`;
    setCalDraft((prev) => {
      const next = { ...(prev[key] ?? { serial: '', expiry: '' }), ...patch };
      if (calTimers.current[key]) clearTimeout(calTimers.current[key]);
      calTimers.current[key] = setTimeout(() => {
        setTaskCalibration(form.id, user.id, taskId, index, {
          serial_number: next.serial,
          calibration_expiry: next.expiry,
        }).catch((e) => notify((e as Error).message, 'error'));
      }, 400);
      return { ...prev, [key]: next };
    });
  };

  const saveSig = async (type: SignerType, signer: { id: string; full_name: string }, dataUrl: string) => {
    try {
      await addSignature({ formId: form.id, signer, type, signatureData: dataUrl });
      notify('החתימה נשמרה', 'ok');
      await load();
    } catch (e) {
      notify((e as Error).message, 'error');
    }
  };

  const submit = async () => {
    if (!form.performer2_name?.trim()) {
      notify('יש לבחור מבצע שני. הבדיקה מחייבת שני מבצעים.', 'error');
      performer2Ref.current?.focus();
      performer2Ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setErrors(['יש לבחור מבצע שני. הבדיקה מחייבת שני מבצעים.']);
      return;
    }
    const v = await validateForSubmit(form.id);
    if (!v.ok) {
      setErrors(v.errors);
      notify('הבד״ח אינו שלם', 'error');
      return;
    }
    try {
      await submitForApproval(form.id, user.id);
      setErrors([]);
      notify('הועבר לגורם מאשר', 'ok');
      await load();
    } catch (e) {
      notify((e as Error).message, 'error');
    }
  };

  const removeDraft = async () => {
    if (!confirm('למחוק את הטיוטה? פעולה זו אינה הפיכה.')) return;
    try {
      await deleteDraft(form.id, user.id);
      notify('הטיוטה נמחקה', 'ok');
      navigate('/my');
    } catch (e) {
      notify((e as Error).message, 'error');
    }
  };

  const returned = form.status === FormStatus.REJECTED;
  const inTreatment = form.status === FormStatus.IN_TREATMENT;

  return (
    <div className="space-y-4 pb-24">
      {/* Header — fixed, non-editable identity: system | system number | date */}
      <section className="card">
        <div className="panel-head">
          <div className="min-w-0">
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <StatusBadge status={form.status} />
              {form.status === FormStatus.APPROVED && (
                <span className="badge border-slate-200 bg-slate-100 text-slate-600">
                  <Icon name="lock" size={12} /> נעול
                </span>
              )}
              {formHasDisablingFault(tasks) && (
                <span className="badge border-fault-200 bg-fault-100 text-fault-700">
                  <Icon name="alert" size={12} /> קיימת תקלה משביתה
                </span>
              )}
            </div>
            {/* Fixed, automatic title: system name · system number · date.
                Each field is bidi-isolated so numbers/date never bleed between
                boxes in the RTL layout. */}
            <h1
              dir="rtl"
              className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[18px] font-extrabold leading-snug text-ink-900"
            >
              {form.system_name_snapshot && <bdi>{form.system_name_snapshot}</bdi>}
              {form.unit_name_snapshot && (
                <>
                  <span className="font-normal text-ink-300">|</span>
                  <span>
                    מספר מערכת <bdi>{form.unit_name_snapshot}</bdi>
                  </span>
                </>
              )}
              <span className="font-normal text-ink-300">|</span>
              <bdi>{formatDateDots(form.date)}</bdi>
            </h1>
            {form.rank_name_snapshot && (
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]">
                <span className="inline-flex items-center gap-1 text-ink-500">
                  <Icon name="shield-check" size={13} /> {form.rank_name_snapshot}
                </span>
              </div>
            )}
          </div>
          <div className="flex gap-2">
            <Link to={`/view/${form.id}`} className="btn-secondary btn-sm gap-1.5">
              <Icon name="eye" size={16} /> צפייה / הדפסה
            </Link>
            {editable && (
              <button className="btn-danger btn-sm gap-1.5" onClick={removeDraft}>
                <Icon name="trash" size={16} /> מחק
              </button>
            )}
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="mb-2 flex items-center justify-between text-[13px]">
            <span className="font-semibold text-ink-600">התקדמות הבדיקה</span>
            <span className="nums font-medium text-ink-500">
              {marked}/{total} סעיפים
              {faultCount > 0 && <span className="text-fault-600"> · {faultCount} תקלות</span>}
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-brand-600 transition-all duration-500"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      </section>

      {/* Tracking faults (תקלה במעקב) — a persistent, gentle banner shown ONLY
          when this unit had active tracking faults at creation (from the frozen
          snapshot). Click to expand details; never a popup. */}
      {(form.tracking_faults_snapshot?.length ?? 0) > 0 && (
        <details className="card border-r-2 border-r-pending-500 bg-pending-50/60 p-0 open:pb-3">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-[14px] font-bold text-pending-800">
            <Icon name="alert" size={17} className="text-pending-600" />
            {form.tracking_faults_snapshot!.length === 1
              ? 'קיימת תקלה במעקב למערכת זו'
              : `מעקב תקלות: ${form.tracking_faults_snapshot!.length}`}
            <span className="mr-auto text-[12.5px] font-medium text-pending-600">הצג פרטים</span>
          </summary>
          <div className="space-y-2 px-4">
            {form.tracking_faults_snapshot!.map((t) => (
              <div key={t.id} className="rounded-lg border border-pending-200 bg-white px-3 py-2 text-[13px]">
                <div className="font-semibold text-ink-800">{t.description}</div>
                <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[12px] text-ink-500">
                  <span>בד״ח מקור: <bdi>{t.source_form_number}</bdi></span>
                  <span>מקור: {t.source_rank_name}</span>
                  <span>נפתחה: {formatDateDots(t.opened_at.slice(0, 10))}</span>
                  <span className={t.repair_status === 'not_repaired' ? 'font-semibold text-fault-600' : 'font-semibold text-ok-600'}>
                    {t.repair_status === 'not_repaired' ? '✕ טרם תוקנה' : t.repair_status === 'repair_approved' ? '✓ תוקנה ואושרה' : '✓ תוקנה'} · 🟠 במעקב
                  </span>
                </div>
              </div>
            ))}
          </div>
        </details>
      )}

      {/* Returned-for-fix banner + approver note (performer must see it clearly) */}
      {returned && (
        <section className="card border-r-2 border-r-fault-500 bg-fault-50/60 p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-fault-100 text-fault-600">
              <Icon name="alert" size={20} />
            </span>
            <div className="min-w-0">
              <div className="text-[15px] font-extrabold text-fault-700">הבד״ח הוחזר לתיקון</div>
              {form.rejection_note && (
                <div className="mt-1 rounded-md border border-fault-200 bg-white px-3 py-2 text-[14px] text-ink-800">
                  {form.rejection_note}
                </div>
              )}
              <div className="mt-1.5 text-[12.5px] text-ink-500">
                {form.rejected_by_name ? `מאת: ${form.rejected_by_name}` : ''}
                {form.rejected_at ? ` · ${formatDateTime(form.rejected_at)}` : ''}
              </div>
              <div className="mt-2 text-[13px] font-medium text-ink-600">
                בצע את התיקונים הנדרשים, חתום מחדש (שני המבצעים) ושלח שוב לאישור.
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Transferred-to-treating-rank banner */}
      {inTreatment && (
        <section className="card border-r-2 border-r-pending-500 bg-pending-50/50 p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-pending-100 text-pending-600">
              <Icon name="shield-check" size={20} />
            </span>
            <div className="min-w-0">
              <div className="text-[15px] font-extrabold text-pending-700">
                הבד״ח הועבר לטיפול {form.treatment_rank_name || 'דרג מטפל'}
              </div>
              {form.transfer_note && (
                <div className="mt-1 rounded-md border border-pending-200 bg-white px-3 py-2 text-[14px] text-ink-800">
                  {form.transfer_note}
                </div>
              )}
              <div className="mt-1.5 text-[12.5px] text-ink-500">
                {form.transferred_by_name ? `מאת: ${form.transferred_by_name}` : ''}
                {form.transferred_at ? ` · ${formatDateTime(form.transferred_at)}` : ''}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Consolidated equipment checklist — a pre-work aid for the performer only,
          shown while the בד״ח is still editable. Once it is submitted for approval
          it disappears, so the approver (and any later viewer) never sees it.
          Deliberately NOT part of the report / PDF / print / view either. */}
      {editable && toolList.length > 0 && (
        <section className="card no-print">
          <div className="panel-head">
            <span className="panel-title">ציוד נדרש לבדיקה</span>
            <span className="text-[12.5px] font-medium text-ink-400">רשימת ריכוז — לוודא לפני התחלה</span>
          </div>
          <div className="grid gap-x-6 gap-y-1.5 px-5 py-4 sm:grid-cols-2">
            {toolList.map((tool) => {
              const on = checkedTools.has(tool);
              return (
                <button
                  key={tool}
                  type="button"
                  onClick={() =>
                    setCheckedTools((prev) => {
                      const next = new Set(prev);
                      next.has(tool) ? next.delete(tool) : next.add(tool);
                      return next;
                    })
                  }
                  className="flex items-center gap-2.5 py-1 text-right text-[14px]"
                >
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] border-2 transition-colors ${
                      on ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300'
                    }`}
                  >
                    {on && <Icon name="check" size={13} />}
                  </span>
                  <span className={on ? 'text-ink-400 line-through' : 'text-ink-800'}>{tool}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Details — the only editable field is מבצע 2 (name/date are set by the system) */}
      <section className="card">
        <div className="panel-head">
          <span className="panel-title">פרטי הבד״ח</span>
        </div>
        <div className="grid gap-4 px-5 py-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="label">מבצע 1</label>
            <div className="flex min-h-[42px] items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3">
              <Icon name="users" size={16} className="text-ink-400" />
              <span className="truncate text-[14px] font-semibold text-ink-800">
                {form.performer_name}
              </span>
            </div>
          </div>
          <div>
            <label className="label">מבצע 2</label>
            <PerformerSelect
              ref={performer2Ref}
              options={performers}
              value={form.performer2_id}
              valueName={form.performer2_name}
              excludeId={form.performer_user_id}
              excludeName={form.performer_name}
              disabled={!editable}
              onChange={onPickPerformer2}
            />
          </div>
          <div>
            <label className="label">סיווג</label>
            <div className="flex min-h-[42px] items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3">
              <Icon name="lock" size={15} className="text-ink-400" />
              <span className="truncate text-[14px] font-semibold text-ink-800">
                {form.classification ?? 'בלמ״ס'}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* שלב הבד״ח — single-select classification (e.g. לפני הכנה / אחרי הכנה).
          One choice; the בד״ח is filled once. Required before submit. */}
      {form.template_snapshot.uses_stages && (form.template_snapshot.stages?.length ?? 0) > 0 && (
        <section className="card">
          <div className="panel-head">
            <span className="panel-title">שלב הבד״ח {!form.phase_id && <span className="text-fault-600">*</span>}</span>
          </div>
          <div className="flex flex-wrap gap-2.5 px-5 py-4">
            {(form.template_snapshot.stages ?? []).map((s) => {
              const sel = form.phase_id === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  disabled={!editable}
                  onClick={async () => { try { await setFormPhase(form.id, user.id, s.id); await load(); } catch (e) { notify((e as Error).message, 'error'); } }}
                  className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-[15px] font-semibold transition-colors ${
                    sel ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-200 bg-white text-ink-600 hover:bg-slate-50'
                  } ${editable ? '' : 'opacity-70'}`}
                >
                  <span className={`flex h-5 w-5 items-center justify-center rounded-full border-2 ${sel ? 'border-brand-500' : 'border-slate-300'}`}>
                    {sel && <span className="h-2.5 w-2.5 rounded-full bg-brand-500" />}
                  </span>
                  {s.name}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Unified בד״ח content — checks, sections, instructions, images,
          equipment and measurement tables, in the exact order the admin
          designed. Consecutive check rows are grouped into one table. */}
      {(() => {
        type Item =
          | { sort: number; kind: 'check'; task: CompletedTask }
          | { sort: number; kind: 'block'; block: CompletedBlock };
        const items: Item[] = [
          ...tasks.map((t) => ({ sort: t.sort_order, kind: 'check' as const, task: t })),
          ...blocks.map((b) => ({ sort: b.sort_order, kind: 'block' as const, block: b })),
        ].sort((a, b) => a.sort - b.sort);

        const nodes: React.ReactNode[] = [];
        let buf: CompletedTask[] = [];
        const flush = (keyId: string) => {
          if (!buf.length) return;
          const group = buf;
          buf = [];
          nodes.push(
            <section key={`checks-${keyId}`} className="card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="tbl">
                  <thead>
                    <tr>
                      <th>שם האזור</th>
                      <th>פעולה</th>
                      <th>ציוד נדרש</th>
                      <th className="text-center">תמונה</th>
                      <th className="whitespace-nowrap text-center">תוצאה</th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.map((task) => (
                      <TaskRow
                        key={task.id}
                        task={task}
                        editable={editable}
                        resultsLocked={returned}
                        canReport={editable && returned}
                        formDate={form.date}
                        calDraft={calDraft}
                        onCalChange={onCalChange}
                        onResult={(r) => onResult(task, r)}
                        onOpenFault={() => openFault(task)}
                        onReportRepair={() => setRepairTaskId(task.id)}
                        onViewImage={(src) => setLightbox(src)}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          );
        };

        items.forEach((it, i) => {
          if (it.kind === 'check') {
            buf.push(it.task);
          } else {
            flush(`b${i}`);
            // Maintenance tracked_item blocks are interactive in the runner
            // (verify / replace / install); every other block renders via the
            // shared, read-only BlockContent used by the report/PDF too.
            if (it.block.type === 'tracked_item' && form.subsystem_instance_id) {
              const cfg = it.block.config_snapshot as import('@/types').TrackedItemConfig;
              const key = (cfg.req_id ?? it.block.template_block_id) as string;
              nodes.push(
                <TrackedItemRunnerCard
                  key={it.block.id}
                  block={it.block}
                  subsystemInstanceId={form.subsystem_instance_id}
                  item={installedItems.get(key)}
                  editable={editable}
                  actor={{ id: user.id, full_name: user.full_name }}
                  onChanged={load}
                  notify={notify}
                />
              );
              return;
            }
            const blk =
              it.block.type === 'table' || it.block.type === 'fields'
                ? { ...it.block, data: { ...it.block.data, cells: tableCells[it.block.id] ?? it.block.data?.cells ?? {} } }
                : it.block;
            nodes.push(
              <BlockContent
                key={it.block.id}
                block={blk as CompletedBlock}
                context="execution"
                editable={editable}
                onTableChange={onTableChange}
                onTableTimer={onTableTimer}
                onViewImage={(src) => setLightbox(src)}
                installedItems={installedItems}
              />
            );
          }
        });
        flush('end');
        if (nodes.length === 0) {
          nodes.push(
            <section key="empty" className="card p-10 text-center text-ink-400">
              אין תוכן בבד״ח זה
            </section>
          );
        }
        return <div className="space-y-4">{nodes}</div>;
      })()}

      {/* Two performer signatures (drawn on the touch screen; no manual fields) */}
      <div className="grid gap-4 sm:grid-cols-2">
        <PerformerSignature
          ref={sig1}
          title="חתימת מבצע 1"
          signerName={form.performer_name}
          existing={perf1Sig}
          editable={editable}
          notify={notify}
          onSave={(dataUrl) =>
            saveSig(SignerType.PERFORMER, { id: form.performer_user_id, full_name: form.performer_name }, dataUrl)
          }
        />
        <PerformerSignature
          ref={sig2}
          title="חתימת מבצע 2"
          signerName={form.performer2_name}
          existing={perf2Sig}
          editable={editable && !!form.performer2_id}
          disabledHint={!form.performer2_id ? 'יש לבחור תחילה מבצע 2' : undefined}
          notify={notify}
          onSave={(dataUrl) =>
            saveSig(
              SignerType.PERFORMER2,
              { id: form.performer2_id ?? '', full_name: form.performer2_name },
              dataUrl
            )
          }
        />
      </div>

      {/* Treatment area (דרג מטפל) */}
      {inTreatment && <TreatmentSection bundle={bundle} onChanged={load} />}

      {/* Approval area */}
      {(form.status === FormStatus.PENDING_APPROVAL || form.status === FormStatus.APPROVED) && (
        <ApprovalSection bundle={bundle} onChanged={load} />
      )}

      {errors.length > 0 && (
        <div className="card border-fault-200 bg-fault-50 p-4 text-[13.5px] text-fault-700">
          <div className="flex items-center gap-1.5 font-bold">
            <Icon name="alert" size={16} /> לא ניתן להעביר לאישור:
          </div>
          <ul className="mt-1 list-disc pr-6">
            {errors.map((er, i) => (
              <li key={i}>{er}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Sticky submit */}
      {editable && (
        <div className="fixed inset-x-0 bottom-0 z-20 no-print border-t border-slate-200 bg-white/95 backdrop-blur">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="flex items-center gap-1.5 text-[13px]">
              {marked === total && total > 0 ? (
                <span className="flex items-center gap-1.5 font-semibold text-ok-600">
                  <Icon name="check" size={16} /> כל הסעיפים סומנו
                </span>
              ) : (
                <span className="flex items-center gap-1.5 font-medium text-ink-500">
                  <Icon name="clock" size={16} /> נותרו {total - marked} סעיפים לסימון
                </span>
              )}
            </div>
            <button className="btn-primary btn-lg gap-2" onClick={submit}>
              סיום והעברה לאישור
              <Icon name="arrow-start" size={17} />
            </button>
          </div>
        </div>
      )}

      <FaultModal
        open={!!faultTaskId}
        task={tasks.find((t) => t.id === faultTaskId) ?? null}
        editable={editable && !returned}
        onClose={() => setFaultTaskId(null)}
        onSaveDetail={async (text) => {
          const t = tasks.find((x) => x.id === faultTaskId);
          if (t) await onComment(t, text);
          await load();
        }}
        onSetImage={async (file) => {
          const t = tasks.find((x) => x.id === faultTaskId);
          if (t) await onFaultImage(t, file);
        }}
        onViewImage={(src) => setLightbox(src)}
        notifyError={(m) => notify(m, 'error')}
      />

      <RepairModal
        open={!!repairTaskId}
        task={tasks.find((t) => t.id === repairTaskId) ?? null}
        onClose={() => setRepairTaskId(null)}
        onSubmit={onSubmitRepair}
        onViewImage={(src) => setLightbox(src)}
        notifyError={(m) => notify(m, 'error')}
      />

      <Modal
        open={!!lightbox}
        onClose={() => setLightbox(null)}
        title="תמונה מתארת"
        maxWidth="max-w-3xl"
        tone="neutral"
        icon="image"
      >
        {lightbox && <img src={lightbox} alt="" className="w-full rounded-md" />}
      </Modal>
    </div>
  );
}

/**
 * One performer signature block. Draws on the touch screen; the signer identity
 * (name) is loaded from the system, never typed. Exposes dirty/save so the page
 * can auto-save a drawn-but-unsaved signature on back-navigation.
 */
const PerformerSignature = forwardRef<
  PerfSigHandle,
  {
    title: string;
    signerName: string;
    existing: Signature | undefined;
    editable: boolean;
    disabledHint?: string;
    notify: (m: string, k?: 'ok' | 'error' | 'info') => void;
    onSave: (dataUrl: string) => Promise<void>;
  }
>(function PerformerSignature({ title, signerName, existing, editable, disabledHint, notify, onSave }, ref) {
  const padRef = useRef<SignaturePadHandle>(null);
  const [empty, setEmpty] = useState(true);
  const [resign, setResign] = useState(false);
  const showPad = editable && (!existing || resign);

  const save = async () => {
    if (!padRef.current || padRef.current.isEmpty()) {
      notify('יש לחתום לפני השמירה', 'error');
      return;
    }
    await onSave(padRef.current.toDataURL());
    setResign(false);
  };

  useImperativeHandle(ref, () => ({
    isDirty: () => showPad && !empty,
    save: async () => {
      if (showPad && !empty) await save();
    },
  }));

  return (
    <section className="card">
      <div className="panel-head">
        <span className="panel-title">{title}</span>
        <span className="text-[13px] font-medium text-ink-500">{signerName || '—'}</span>
      </div>
      <div className="px-5 py-4">
        {existing && !resign ? (
          <div className="rounded-md border border-slate-200 bg-slate-50 p-4">
            <div className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-ok-600">
              <Icon name="check" size={15} /> נחתם
            </div>
            <img
              src={existing.signature_data}
              alt="חתימה"
              className="max-h-36 rounded border border-slate-200 bg-white"
            />
            <div className="mt-2 text-[13px] text-ink-500">
              {existing.signer_name} · {formatDateTime(existing.signed_at)}
            </div>
            {editable && (
              <button className="btn-secondary btn-sm mt-3 gap-1.5" onClick={() => setResign(true)}>
                <Icon name="refresh" size={15} /> חתום מחדש
              </button>
            )}
          </div>
        ) : editable ? (
          <div className="space-y-3">
            <SignaturePad ref={padRef} onChange={setEmpty} />
            <button className="btn-primary btn-sm gap-1.5" onClick={save} disabled={empty}>
              <Icon name="check" size={16} /> שמור חתימה
            </button>
          </div>
        ) : (
          <div className="text-[14px] text-ink-400">{disabledHint ?? 'לא נמצאה חתימה'}</div>
        )}
      </div>
    </section>
  );
});

/** Equipment list inside the "ציוד נדרש" cell. For any item the admin flagged
 *  "דורש כיול", the performer enters the physical item's serial number + expiry
 *  here (required), with a live validity badge against the inspection date. */
function EquipmentCell({
  task,
  formDate,
  editable,
  calDraft,
  onCalChange,
}: {
  task: CompletedTask;
  formDate: string;
  editable: boolean;
  calDraft: Record<string, { serial: string; expiry: string }>;
  onCalChange: (taskId: string, index: number, patch: Partial<{ serial: string; expiry: string }>) => void;
}) {
  const list = equipmentItemsOf(task.equipment_items_snapshot, task.equipment_snapshot);
  const req = task.equipment_calibration_snapshot ?? [];
  const views = taskCalibrationViews(task, formDate);
  if (list.length === 0) return <span className="text-ink-400">ללא</span>;
  return (
    <ul className="space-y-1.5">
      {list.map((it, i) => {
        const required = !!req[i]?.requires_calibration;
        const key = `${task.id}|${i}`;
        const draft = calDraft[key] ?? { serial: views[i]?.serial ?? '', expiry: views[i]?.expiry ?? '' };
        const state = required ? calibrationState(draft.expiry, formDate) : 'unknown';
        return (
          <li key={i} className={list.length > 1 ? 'flex gap-1.5' : ''}>
            {list.length > 1 && <span className="mt-[1px] shrink-0 text-ink-300">•</span>}
            <span className="min-w-0 flex-1">
              <span className="font-medium text-ink-800">{it}</span>
              {required && (
                <span className="mr-1.5 align-middle text-[10.5px] font-semibold text-brand-600">· דורש כיול</span>
              )}
              {required && editable ? (
                <div className="mt-1 rounded-md border border-slate-200 bg-slate-50/70 p-1.5">
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    <input
                      className="input !min-h-0 !py-1 text-[12.5px]"
                      value={draft.serial}
                      placeholder="מספר סידורי"
                      onChange={(e) => onCalChange(task.id, i, { serial: e.target.value })}
                    />
                    <input
                      type="date"
                      className="input !min-h-0 !py-1 text-[12.5px]"
                      value={draft.expiry}
                      title="תוקף כיול"
                      onChange={(e) => onCalChange(task.id, i, { expiry: e.target.value })}
                    />
                  </div>
                  {draft.expiry && (
                    <div
                      className={`mt-1 flex items-center gap-1 text-[11px] font-semibold ${
                        state === 'expired' ? 'text-fault-700' : 'text-ok-700'
                      }`}
                    >
                      {state === 'expired' ? <Icon name="alert" size={12} /> : <Icon name="check" size={12} />}
                      {state === 'expired' ? 'תוקף הכיול פג' : 'כיול בתוקף'}
                    </div>
                  )}
                </div>
              ) : (
                <EquipmentCalibrationLine view={views[i]} />
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function TaskRow({
  task,
  editable,
  resultsLocked,
  canReport,
  formDate,
  calDraft,
  onCalChange,
  onResult,
  onOpenFault,
  onReportRepair,
  onViewImage,
}: {
  task: CompletedTask;
  editable: boolean;
  resultsLocked: boolean;
  canReport: boolean;
  formDate: string;
  calDraft: Record<string, { serial: string; expiry: string }>;
  onCalChange: (taskId: string, index: number, patch: Partial<{ serial: string; expiry: string }>) => void;
  onResult: (r: TaskResult) => void;
  onOpenFault: () => void;
  onReportRepair: () => void;
  onViewImage: (src: string) => void;
}) {
  const isOk = task.result === TaskResult.OK;
  const isFault = task.result === TaskResult.FAULT;
  const hasDetail = !!(task.comment.trim() || task.fault_image);
  const canToggle = editable && !resultsLocked;
  const returned = !!task.returned_for_fix;
  const transferred = !!task.transferred_for_treatment;
  const inFlow = returned || transferred;

  return (
    <>
      <tr className={`row-hover ${isFault ? 'bg-fault-50/40' : isOk ? 'bg-ok-50/30' : ''}`}>
        <td className="align-top font-semibold text-ink-900">
          {task.part_name_snapshot}
          {task.hazard_snapshot && <HazardMark hazard={task.hazard_snapshot} />}
        </td>
        <td className="align-top text-ink-700">{task.action_snapshot}</td>
        <td className="align-top text-ink-600">
          <EquipmentCell
            task={task}
            formDate={formDate}
            editable={editable}
            calDraft={calDraft}
            onCalChange={onCalChange}
          />
        </td>
        <td className="text-center align-top">
          {task.image_snapshot ? (
            <button
              className="group relative mx-auto block h-11 w-11"
              onClick={() => onViewImage(task.image_snapshot!)}
              title="הצג תמונה מתארת"
            >
              <img
                src={task.image_snapshot}
                alt="תמונה מתארת"
                className="h-11 w-11 rounded border border-slate-200 object-cover"
              />
              <span className="absolute inset-0 flex items-center justify-center rounded bg-ink-950/0 text-white opacity-0 transition-all group-hover:bg-ink-950/45 group-hover:opacity-100">
                <Icon name="search" size={15} />
              </span>
            </button>
          ) : (
            <span className="text-ink-300">—</span>
          )}
        </td>
        <td className="whitespace-nowrap text-center align-top">
          {task.no_result ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-[12px] font-medium text-ink-500" title="סעיף תיעוד בלבד — ללא תקין/לא תקין">
              <Icon name="file" size={13} /> תיעוד בלבד
            </span>
          ) : (
            <div className="inline-flex">
              <div className="seg">
                <button
                  type="button"
                  className={`seg-btn ${isOk ? 'seg-on-ok' : ''}`}
                  onClick={() => canToggle && onResult(TaskResult.OK)}
                  disabled={!canToggle}
                >
                  <Icon name="check" size={16} /> תקין
                </button>
                <button
                  type="button"
                  className={`seg-btn ${isFault ? 'seg-on-fault' : ''}`}
                  onClick={() => canToggle && onResult(TaskResult.FAULT)}
                  disabled={!canToggle}
                >
                  <Icon name="x" size={16} /> לא תקין
                </button>
              </div>
            </div>
          )}
        </td>
      </tr>
      {isFault && !inFlow && (
        <tr className="bg-fault-50/40">
          <td colSpan={5} className="border-r-2 border-r-fault-500 !py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onOpenFault}
                className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-fault-700 hover:underline"
              >
                <Icon name={hasDetail ? 'file' : 'alert'} size={15} />
                {hasDetail ? 'יש פירוט תקלה' : 'הוסף פירוט אי-תקינות'}
                {hasDetail && task.fault_image && <Icon name="camera" size={15} />}
              </button>
              {task.fault_severity && (
                <span className={`badge ${severityChipClass(task.fault_severity)}`}>
                  חומרה: {faultSeverityLabel(task.fault_severity)}
                </span>
              )}
              {hasDetail && task.comment.trim() && (
                <span className="truncate text-[13px] text-ink-600">— {task.comment}</span>
              )}
            </div>
          </td>
        </tr>
      )}

      {isFault && inFlow && (
        <tr className="bg-pending-50/50">
          <td colSpan={5} className="border-r-2 border-r-pending-500 !py-3">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="badge border-pending-200 bg-pending-100 text-pending-700">
                  <Icon name="alert" size={12} /> {transferred ? 'טיפול דרג מטפל' : 'נדרש תיקון'}
                </span>
                <span className="text-[12.5px] font-semibold text-ink-500">
                  {faultTreatmentStatus(task)}
                </span>
              </div>

              {/* Original fault + approver note (always visible for continuity) */}
              {task.comment.trim() && (
                <div className="text-[13px] text-ink-700">
                  <span className="font-semibold text-fault-700">התקלה: </span>
                  {task.comment}
                </div>
              )}
              {(task.return_note || task.transfer_section_note) && (
                <div className="rounded-md border border-pending-200 bg-white px-3 py-1.5 text-[13px] text-ink-800">
                  <span className="font-semibold text-pending-700">הערת המאשר: </span>
                  {task.return_note || task.transfer_section_note}
                </div>
              )}

              {/* Treatment report (if already documented) */}
              {task.repair_reported && (
                <div className="text-[13px] text-ink-700">
                  <span className="font-semibold text-brand-700">טיפול שבוצע: </span>
                  {task.repair_done
                    ? task.repair_description || '—'
                    : 'התקלה לא תוקנה' + (task.repair_description ? ` — ${task.repair_description}` : '')}
                  {task.repaired_by_name && (
                    <span className="text-ink-500">
                      {' '}· {task.repaired_by_name} · {formatStamp(task.repaired_at)}
                    </span>
                  )}
                  {task.repair_image && (
                    <button type="button" className="mr-2 align-middle" onClick={() => onViewImage(task.repair_image!)}>
                      <img src={task.repair_image} alt="לאחר תיקון" className="inline h-9 w-9 rounded border border-slate-200 object-cover" />
                    </button>
                  )}
                </div>
              )}
              {task.verified && (
                <div className="text-[13px] font-medium text-ok-700">
                  <Icon name="check" size={13} /> אומת ע״י {task.verified_by_name} · {formatStamp(task.verified_at)}
                </div>
              )}

              {/* Performer action */}
              {canReport && (
                <button type="button" className="btn-primary btn-sm gap-1.5" onClick={onReportRepair}>
                  <Icon name="clipboard-check" size={15} />
                  {task.repair_reported ? 'עדכן דיווח תיקון' : 'דווח על ביצוע תיקון'}
                </button>
              )}

              <FaultTimeline events={task.fault_events} repairDone={task.repair_done} className="no-print pt-0.5" />
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
