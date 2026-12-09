import { useState } from 'react';
import { Icon } from '@/components/Icon';
import { InstalledItemFormModal } from '@/components/InstalledItemForm';
import { verifyItem } from '@/services/installedItems';
import { itemValidity, itemValidityLabel, requirementKey, spanLabel } from '@/services/maintenance';
import type { CompletedBlock, InstalledItem, ItemValidity, TrackedItemConfig } from '@/types';

type Actor = { id: string; full_name: string };

function cls(v: ItemValidity): string {
  switch (v) {
    case 'valid': return 'border-ok-200 bg-ok-50 text-ok-700';
    case 'approaching': return 'border-pending-200 bg-pending-50 text-pending-700';
    case 'due_today': return 'border-pending-300 bg-pending-100 text-pending-800';
    case 'overdue': return 'border-fault-200 bg-fault-50 text-fault-700';
    default: return 'border-slate-200 bg-slate-100 text-slate-500';
  }
}

/**
 * Interactive tracked_item block for the בд״ח RUNNER: shows the installed item
 * with its validity and (while the form is editable) lets the performer verify,
 * replace, or install it in place — reusing the shared installed-item form and
 * the audited services. Read-only contexts (report/PDF) use BlockContent.
 */
export function TrackedItemRunnerCard({
  block,
  subsystemInstanceId,
  item,
  editable,
  actor,
  onChanged,
  notify,
}: {
  block: CompletedBlock;
  subsystemInstanceId: string;
  item?: InstalledItem;
  editable: boolean;
  actor: Actor;
  onChanged: () => void;
  notify: (m: string, k?: 'ok' | 'error' | 'info') => void;
}) {
  const cfg = block.config_snapshot as TrackedItemConfig;
  const req = { blockId: requirementKey(block.template_block_id, cfg), config: cfg };
  const v: ItemValidity = item ? itemValidity(item, cfg.alert_lead_days ?? 30) : 'unknown';
  const overdueBlocking = v === 'overdue' && cfg.overdue_policy === 'block';
  const [form, setForm] = useState<null | { mode: 'install' | 'replace' }>(null);
  const [busy, setBusy] = useState(false);

  const verify = async () => {
    if (!item) return;
    setBusy(true);
    try {
      await verifyItem(item.id, actor);
      notify('הפריט אומת', 'ok');
      onChanged();
    } catch (e) {
      notify((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={`rounded-xl border bg-white p-4 ${overdueBlocking ? 'border-fault-300' : 'border-slate-200'}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[14px] font-bold text-ink-800">
            <Icon name="clock" size={15} className="text-ink-400" /> {cfg.name}
          </div>
          <div className="text-[12px] text-ink-400">
            {cfg.replacement_cycle ? `מחזור החלפה: ${spanLabel(cfg.replacement_cycle)}` : 'פריט במעקב'}
          </div>
        </div>
        <span className={`badge ${item ? cls(v) : 'border-slate-200 bg-slate-100 text-slate-500'}`}>
          {item ? itemValidityLabel(v) : 'לא מותקן'}
        </span>
      </div>

      {item ? (
        <div className="mt-2 grid gap-x-4 gap-y-0.5 text-[12.5px] text-ink-600 sm:grid-cols-2">
          {item.serial_number && <div>מספר סידורי: <b>{item.serial_number}</b></div>}
          {item.part_number && <div>מק״ט: <b>{item.part_number}</b></div>}
          {item.install_date && <div>הותקן: {item.install_date}</div>}
          {item.replacement_due && <div>מועד החלפה: {item.replacement_due}</div>}
        </div>
      ) : (
        <div className="mt-2 text-[12.5px] text-ink-500">לא מותקן פריט.</div>
      )}

      {overdueBlocking && (
        <div className="mt-2 flex items-center gap-1.5 text-[12px] font-semibold text-fault-700">
          <Icon name="alert" size={13} /> הפריט עבר מועד החלפה — חוסם סגירה עד טיפול.
        </div>
      )}

      {editable && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5">
          {item ? (
            <>
              <button className="btn-secondary btn-sm gap-1.5" disabled={busy} onClick={verify}>
                <Icon name="check" size={14} /> אמת קיום
              </button>
              <button className="btn-ghost btn-sm gap-1.5" onClick={() => setForm({ mode: 'replace' })}>
                <Icon name="refresh" size={14} /> החלף
              </button>
            </>
          ) : (
            <button className="btn-primary btn-sm gap-1.5" onClick={() => setForm({ mode: 'install' })}>
              <Icon name="plus" size={14} /> התקן פריט
            </button>
          )}
        </div>
      )}

      {form && (
        <InstalledItemFormModal
          instanceId={subsystemInstanceId}
          req={req}
          replacing={form.mode === 'replace' ? item : undefined}
          actor={actor}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            onChanged();
          }}
          notify={notify}
        />
      )}
    </section>
  );
}
