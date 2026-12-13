import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { Icon } from '@/components/Icon';
import { Modal, Spinner } from '@/components/ui';
import { listUsersWithRoles } from '@/services/auth';
import { fileToManagedDataUrl } from '@/services/images';
import {
  addTaskNote,
  attentionReason,
  isOverdue,
  listTasks,
  nextStatuses,
  setAfterImage,
  setOwner,
  setStatus,
  setTargetDate,
  taskCounts,
  type TaskCounts,
} from '@/services/treatmentTasks';
import { listRca, updateRca } from '@/services/rca';
import {
  faultSeverityLabel,
  rcaStatusLabel,
  treatmentTaskStatusLabel,
  type FaultSeverity,
  type RcaCase,
  type RcaStatus,
  type TreatmentTask,
  type TreatmentTaskStatus,
  type UserWithRoles,
} from '@/types';

function sevCls(s: FaultSeverity | undefined): string {
  if (s === 'severe') return 'border-fault-300 bg-fault-100 text-fault-700';
  if (s === 'medium') return 'border-pending-300 bg-pending-100 text-pending-800';
  if (s === 'light') return 'border-slate-300 bg-slate-100 text-slate-600';
  return 'border-slate-200 bg-slate-50 text-slate-400';
}
function statusCls(s: TreatmentTaskStatus): string {
  switch (s) {
    case 'open':
      return 'border-fault-200 bg-fault-50 text-fault-700';
    case 'in_progress':
      return 'border-brand-200 bg-brand-50 text-brand-700';
    case 'fixed':
    case 'awaiting_verification':
      return 'border-pending-200 bg-pending-50 text-pending-800';
    case 'closed':
      return 'border-ok-200 bg-ok-50 text-ok-700';
  }
}

export default function TreatmentCenterPage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const actor = useMemo(() => ({ id: user?.id ?? '', full_name: user?.full_name ?? '' }), [user]);
  const [tab, setTab] = useState<'tasks' | 'rca'>('tasks');
  const [loading, setLoading] = useState(true);
  const [tasks, setTasks] = useState<TreatmentTask[]>([]);
  const [rca, setRca] = useState<RcaCase[]>([]);
  const [counts, setCounts] = useState<TaskCounts | null>(null);
  const [users, setUsers] = useState<UserWithRoles[]>([]);
  const [statusFilter, setStatusFilter] = useState<TreatmentTaskStatus | 'open_all' | 'all'>('open_all');
  const [editingRca, setEditingRca] = useState<RcaCase | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [ts, rs, c, us] = await Promise.all([
        listTasks(statusFilter === 'all' ? {} : { status: statusFilter }),
        listRca(),
        taskCounts(),
        listUsersWithRoles(),
      ]);
      setTasks(ts);
      setRca(rs);
      setCounts(c);
      setUsers(us);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  if (loading && !counts) return <Spinner />;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-[20px] font-extrabold text-ink-900">מרכז טיפול וחקר תקלות</h2>
        <p className="text-[13px] text-ink-400">משימות טיפול וחקרי תקלה — נוצרים מתקלות קיימות, ללא הקלדה חוזרת.</p>
      </div>

      {/* Attention center */}
      {counts && (counts.attention > 0 || counts.overdue > 0) && (
        <section className="rounded-xl border border-fault-200 bg-fault-50 p-4">
          <div className="flex items-center gap-2 text-fault-800">
            <Icon name="alert" size={18} />
            <span className="text-[15px] font-bold">דורש טיפול</span>
          </div>
          <div className="mt-2 flex flex-wrap gap-4 text-[13px] text-ink-700">
            <span>באיחור: <b className="text-fault-700">{counts.overdue}</b></span>
            <span>ממתינות לאימות: <b>{counts.awaiting_verification}</b></span>
            <span>סה״כ פתוחות: <b>{counts.open + counts.in_progress + counts.fixed + counts.awaiting_verification}</b></span>
          </div>
        </section>
      )}

      <div className="flex gap-2 border-b border-slate-200">
        <button
          className={`px-4 py-2 text-[14px] font-semibold ${tab === 'tasks' ? 'border-b-2 border-brand-500 text-brand-700' : 'text-ink-500'}`}
          onClick={() => setTab('tasks')}
        >
          משימות טיפול ({tasks.length})
        </button>
        <button
          className={`px-4 py-2 text-[14px] font-semibold ${tab === 'rca' ? 'border-b-2 border-brand-500 text-brand-700' : 'text-ink-500'}`}
          onClick={() => setTab('rca')}
        >
          חקר תקלה ({rca.length})
        </button>
      </div>

      {tab === 'tasks' && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <label className="text-[13px] text-ink-500">סינון:</label>
            <select className="input w-48" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}>
              <option value="open_all">כל הפתוחות</option>
              <option value="open">פתוחה</option>
              <option value="in_progress">בטיפול</option>
              <option value="fixed">תוקנה</option>
              <option value="awaiting_verification">ממתינה לאימות</option>
              <option value="closed">נסגרה</option>
              <option value="all">הכול</option>
            </select>
          </div>
          {tasks.length === 0 ? (
            <div className="card p-6 text-center text-ink-500">אין משימות טיפול.</div>
          ) : (
            tasks.map((t) => (
              <TaskCard key={t.id} task={t} users={users} actor={actor} notify={notify} onChanged={load} />
            ))
          )}
        </div>
      )}

      {tab === 'rca' && (
        <div className="space-y-3">
          {rca.length === 0 ? (
            <div className="card p-6 text-center text-ink-500">אין חקרי תקלה.</div>
          ) : (
            rca.map((r) => (
              <div key={r.id} className="card p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`badge ${r.status === 'closed' ? 'border-ok-200 bg-ok-50 text-ok-700' : 'border-pending-200 bg-pending-50 text-pending-800'}`}>
                      {rcaStatusLabel(r.status)}
                    </span>
                    <span className="text-[15px] font-semibold text-ink-900">{r.part_name}</span>
                    {r.severity && <span className={`badge ${sevCls(r.severity)}`}>{faultSeverityLabel(r.severity)}</span>}
                    <span className="text-[12px] text-ink-400">{r.system_name} · {r.unit_name} · בד״ח {r.source_form_number}</span>
                  </div>
                  <button className="btn-secondary btn-sm" onClick={() => setEditingRca(r)}>פתח / ערוך</button>
                </div>
                {r.root_cause && <div className="mt-2 text-[13px] text-ink-600">סיבת שורש: {r.root_cause}</div>}
              </div>
            ))
          )}
        </div>
      )}

      {editingRca && (
        <RcaEditorModal
          rca={editingRca}
          users={users}
          actor={actor}
          onClose={() => setEditingRca(null)}
          onSaved={() => {
            setEditingRca(null);
            notify('חקר התקלה נשמר', 'ok');
            void load();
          }}
        />
      )}
    </div>
  );
}

function TaskCard({
  task,
  users,
  actor,
  notify,
  onChanged,
}: {
  task: TreatmentTask;
  users: UserWithRoles[];
  actor: { id: string; full_name: string };
  notify: (m: string, k?: 'ok' | 'error' | 'info') => void;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const overdue = isOverdue(task);
  const reason = attentionReason(task);

  const run = async (fn: () => Promise<void>, ok?: string) => {
    setBusy(true);
    try {
      await fn();
      if (ok) notify(ok, 'ok');
      onChanged();
    } catch (e) {
      notify((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const onPhoto = async (f: File | undefined) => {
    if (!f) return;
    const url = await fileToManagedDataUrl(f);
    await run(() => setAfterImage(task.id, url, actor), 'תמונת לאחר טיפול נשמרה');
  };

  return (
    <div className={`card p-4 ${overdue ? 'border-fault-300' : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`badge ${statusCls(task.status)}`}>{treatmentTaskStatusLabel(task.status)}</span>
            {task.severity && <span className={`badge ${sevCls(task.severity)}`}>{faultSeverityLabel(task.severity)}</span>}
            <span className="text-[15px] font-semibold text-ink-900">{task.part_name}</span>
            {reason === 'overdue' && <span className="badge border-fault-300 bg-fault-100 text-fault-700">באיחור</span>}
            {reason === 'unassigned' && <span className="badge border-slate-300 bg-slate-100 text-slate-600">ללא אחראי</span>}
          </div>
          <div className="mt-1 text-[12.5px] text-ink-500">
            {task.system_name} · {task.unit_name} · בד״ח{' '}
            <Link to={`/form/${task.source_form_id}`} className="link">{task.source_form_number}</Link>
          </div>
          {task.description && <div className="mt-1 text-[13px] text-ink-700">{task.description}</div>}
        </div>
        <button className="btn-secondary btn-sm" onClick={() => setOpen((o) => !o)}>{open ? 'הסתר' : 'פרטים'}</button>
      </div>

      {/* quick workflow actions */}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {nextStatuses(task.status).map((s) => (
          <button key={s} className="btn-primary btn-sm" disabled={busy} onClick={() => run(() => setStatus(task.id, s, actor), 'הסטטוס עודכן')}>
            → {treatmentTaskStatusLabel(s)}
          </button>
        ))}
        <select
          className="input w-40 text-[13px]"
          value={task.owner_id ?? ''}
          disabled={busy}
          onChange={(e) => {
            const u = users.find((x) => x.id === e.target.value);
            void run(() => setOwner(task.id, u ? { id: u.id, full_name: u.full_name } : null, actor));
          }}
        >
          <option value="">— אחראי —</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>{u.full_name}</option>
          ))}
        </select>
        <input
          type="date"
          className="input w-40 text-[13px]"
          value={task.target_date ?? ''}
          disabled={busy}
          onChange={(e) => void run(() => setTargetDate(task.id, e.target.value || null, actor))}
        />
      </div>

      {open && (
        <div className="mt-3 space-y-3 border-t border-slate-100 pt-3">
          <div className="grid gap-3 sm:grid-cols-2">
            {task.fault_image && (
              <div>
                <div className="label">תמונת התקלה</div>
                <img src={task.fault_image} alt="תקלה" className="max-h-40 rounded-lg border border-slate-200" />
              </div>
            )}
            <div>
              <div className="label">תמונה לאחר טיפול</div>
              {task.after_image ? (
                <img src={task.after_image} alt="לאחר טיפול" className="max-h-40 rounded-lg border border-slate-200" />
              ) : (
                <label className="btn-secondary btn-sm cursor-pointer">
                  העלאת תמונה
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => onPhoto(e.target.files?.[0])} />
                </label>
              )}
            </div>
          </div>
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <label className="label">הערה</label>
              <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="הוספת הערה לטיפול" />
            </div>
            <button
              className="btn-secondary"
              disabled={busy || !note.trim()}
              onClick={() => run(async () => { await addTaskNote(task.id, note, actor); setNote(''); }, 'ההערה נוספה')}
            >
              הוסף
            </button>
          </div>
          {task.notes && <div className="whitespace-pre-wrap rounded-lg bg-slate-50 p-2 text-[12.5px] text-ink-600">{task.notes}</div>}
          <div>
            <div className="label">ציר זמן</div>
            <ol className="space-y-1 border-r-2 border-slate-200 pr-3 text-[12px] text-ink-600">
              {task.events.map((e, i) => (
                <li key={i}>
                  {e.at.slice(0, 16).replace('T', ' ')} · {e.by_name} ·{' '}
                  {e.kind === 'created' ? 'נוצרה' : e.kind === 'status' ? `סטטוס: ${treatmentTaskStatusLabel(e.status!)}` : e.kind === 'owner' ? `אחראי: ${e.note}` : `הערה: ${e.note}`}
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </div>
  );
}

function RcaEditorModal({
  rca,
  users,
  actor,
  onClose,
  onSaved,
}: {
  rca: RcaCase;
  users: UserWithRoles[];
  actor: { id: string; full_name: string };
  onClose: () => void;
  onSaved: () => void;
}) {
  const [event, setEvent] = useState(rca.event_description);
  const [root, setRoot] = useState(rca.root_cause);
  const [corrective, setCorrective] = useState(rca.corrective_action);
  const [preventive, setPreventive] = useState(rca.preventive_action);
  const [ownerId, setOwnerId] = useState(rca.owner_id ?? '');
  const [target, setTarget] = useState(rca.target_date ?? '');
  const [status, setStatus] = useState<RcaStatus>(rca.status);
  const [notes, setNotes] = useState(rca.notes ?? '');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const u = users.find((x) => x.id === ownerId);
      await updateRca(
        rca.id,
        {
          event_description: event,
          root_cause: root,
          corrective_action: corrective,
          preventive_action: preventive,
          owner: u ? { id: u.id, full_name: u.full_name } : null,
          target_date: target || null,
          status,
          notes,
        },
        actor
      );
      onSaved();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open title={`חקר תקלה — ${rca.part_name}`} onClose={onClose}>
      <div className="space-y-3">
        <div className="text-[12px] text-ink-400">
          {rca.system_name} · {rca.unit_name} · בד״ח {rca.source_form_number}
          {rca.severity ? ` · חומרה: ${faultSeverityLabel(rca.severity)}` : ''}
        </div>
        <div>
          <label className="label">תיאור האירוע</label>
          <textarea className="input min-h-16" value={event} onChange={(e) => setEvent(e.target.value)} />
        </div>
        <div>
          <label className="label">סיבת שורש</label>
          <textarea className="input min-h-16" value={root} onChange={(e) => setRoot(e.target.value)} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label">פעולה מתקנת</label>
            <textarea className="input min-h-16" value={corrective} onChange={(e) => setCorrective(e.target.value)} />
          </div>
          <div>
            <label className="label">פעולה מונעת</label>
            <textarea className="input min-h-16" value={preventive} onChange={(e) => setPreventive(e.target.value)} />
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="label">אחראי</label>
            <select className="input" value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
              <option value="">— ללא —</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>{u.full_name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">תאריך יעד</label>
            <input type="date" className="input" value={target} onChange={(e) => setTarget(e.target.value)} />
          </div>
          <div>
            <label className="label">סטטוס</label>
            <select className="input" value={status} onChange={(e) => setStatus(e.target.value as RcaStatus)}>
              <option value="open">פתוח</option>
              <option value="in_progress">בבדיקה</option>
              <option value="closed">נסגר</option>
            </select>
          </div>
        </div>
        <div>
          <label className="label">הערות</label>
          <textarea className="input min-h-12" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button className="btn-secondary" onClick={onClose} disabled={busy}>ביטול</button>
          <button className="btn-primary" onClick={save} disabled={busy}>שמירה</button>
        </div>
      </div>
    </Modal>
  );
}
