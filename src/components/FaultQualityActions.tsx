import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { canApprove } from '@/services/rbac';
import { Icon } from '@/components/Icon';
import { createTaskFromFault, hasOpenTaskForFault } from '@/services/treatmentTasks';
import { createRcaFromFault, hasRcaForFault } from '@/services/rca';
import { rcaRequiredFor } from '@/services/settings';
import { faultSeverityLabel, type CompletedTask } from '@/types';

/**
 * SCREEN-ONLY quality actions on an approved בд״ח: one-click creation of a
 * treatment task and (for severities that require it) a root-cause investigation
 * from each fault — copying the fault context with no re-typing. Excluded from
 * print/PDF. Only approvers/admins see it.
 */
export default function FaultQualityActions({ faults }: { faults: CompletedTask[] }) {
  const { user } = useAuth();
  const { notify } = useToast();
  const actor = useMemo(() => ({ id: user?.id ?? '', full_name: user?.full_name ?? '' }), [user]);
  const [state, setState] = useState<Record<string, { task: boolean; rca: boolean; rcaReq: boolean }>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const allowed = canApprove(user);

  useEffect(() => {
    if (!allowed || faults.length === 0) return;
    let alive = true;
    (async () => {
      const next: Record<string, { task: boolean; rca: boolean; rcaReq: boolean }> = {};
      for (const f of faults) {
        const [task, rca, rcaReq] = await Promise.all([
          hasOpenTaskForFault(f.id),
          hasRcaForFault(f.id),
          rcaRequiredFor(f.fault_severity),
        ]);
        next[f.id] = { task, rca, rcaReq };
      }
      if (alive) setState(next);
    })();
    return () => {
      alive = false;
    };
  }, [faults, allowed]);

  if (!allowed || faults.length === 0) return null;

  const mkTask = async (f: CompletedTask) => {
    setBusy(f.id + 't');
    try {
      await createTaskFromFault(f.id, actor);
      setState((s) => ({ ...s, [f.id]: { ...s[f.id], task: true } }));
      notify('נפתחה משימת טיפול', 'ok');
    } catch (e) {
      notify((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };
  const mkRca = async (f: CompletedTask) => {
    setBusy(f.id + 'r');
    try {
      await createRcaFromFault(f.id, actor);
      setState((s) => ({ ...s, [f.id]: { ...s[f.id], rca: true } }));
      notify('נפתח חקר תקלה', 'ok');
    } catch (e) {
      notify((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="no-print pdf-ignore mt-5 rounded-xl border border-brand-100 bg-brand-50/50 p-4">
      <div className="mb-2 flex items-center gap-2 text-brand-800">
        <Icon name="clipboard-check" size={16} />
        <span className="text-[14px] font-bold">פעולות איכות</span>
        <Link to="/admin/treatment" className="link mr-auto text-[12px]">מרכז טיפול וחקר ←</Link>
      </div>
      <div className="space-y-2">
        {faults.map((f) => {
          const s = state[f.id] ?? { task: false, rca: false, rcaReq: false };
          return (
            <div key={f.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
              <span className="text-[13px] font-semibold text-ink-800">{f.part_name_snapshot}</span>
              {f.fault_severity && <span className="text-[11px] text-ink-400">({faultSeverityLabel(f.fault_severity)})</span>}
              <div className="mr-auto flex items-center gap-2">
                {s.task ? (
                  <span className="badge border-ok-200 bg-ok-50 text-ok-700">משימת טיפול קיימת</span>
                ) : (
                  <button className="btn-secondary btn-sm" disabled={busy === f.id + 't'} onClick={() => mkTask(f)}>
                    פתח משימת טיפול
                  </button>
                )}
                {s.rcaReq &&
                  (s.rca ? (
                    <span className="badge border-ok-200 bg-ok-50 text-ok-700">חקר תקלה קיים</span>
                  ) : (
                    <button className="btn-secondary btn-sm text-fault-600" disabled={busy === f.id + 'r'} onClick={() => mkRca(f)}>
                      פתח חקר תקלה
                    </button>
                  ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
