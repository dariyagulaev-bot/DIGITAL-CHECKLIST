import { useState } from 'react';
import { itemLifeStatus, itemValidityLabel, type LifeStatus } from '@/services/maintenance';
import { updateCounters } from '@/services/installedItems';
import { todayStr } from '@/services/dates';
import { Modal } from '@/components/ui';
import { Icon } from '@/components/Icon';
import type { InstalledItem, ItemValidity } from '@/types';

type Actor = { id: string; full_name: string };

function barCls(v: ItemValidity): string {
  switch (v) {
    case 'overdue':
      return 'bg-fault-500';
    case 'due_today':
    case 'approaching':
      return 'bg-pending-500';
    case 'valid':
      return 'bg-ok-500';
    default:
      return 'bg-slate-300';
  }
}
function textCls(v: ItemValidity): string {
  switch (v) {
    case 'overdue':
      return 'text-fault-700';
    case 'due_today':
    case 'approaching':
      return 'text-pending-700';
    case 'valid':
      return 'text-ok-700';
    default:
      return 'text-ink-400';
  }
}

function ConditionRow({ s, limiting }: { s: LifeStatus; limiting: boolean }) {
  const pct = s.percent === null ? null : Math.max(0, Math.min(100, Math.round(s.percent * 100)));
  const isTime = s.condition.kind === 'time';
  const usedTxt =
    s.used === null
      ? 'אין קריאה'
      : isTime
        ? `${s.used} / ${s.limit} ${s.unit_label}`
        : `${s.used} / ${s.limit} ${s.unit_label}`.trim();
  const remainTxt =
    s.remaining === null ? '' : isTime ? `נותרו ${s.remaining} ${s.unit_label}` : `נותרו ${s.remaining} ${s.unit_label}`.trim();
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2 text-[12.5px]">
        <span className="flex items-center gap-1.5 text-ink-700">
          {limiting && <Icon name="clock" size={12} />}
          <b className={limiting ? 'text-ink-900' : ''}>{s.label}</b>
          {limiting && <span className="badge border-brand-200 bg-brand-50 text-brand-700">תנאי מגביל</span>}
        </span>
        <span className={textCls(s.validity)}>{itemValidityLabel(s.validity)}</span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
        {pct !== null && <div className={`h-full ${barCls(s.validity)}`} style={{ width: `${pct}%` }} />}
      </div>
      <div className="flex items-center justify-between text-[11.5px] text-ink-500">
        <span>
          {usedTxt}
          {pct !== null ? ` · ${pct}% מנוצל` : ''}
        </span>
        <span>{remainTxt}</span>
      </div>
    </div>
  );
}

/**
 * Read-only life status of one installed item (Phase 2): a progress bar per
 * condition (time + counters), the limiting condition highlighted, and — when the
 * item has counter conditions — a small "update reading" action. Never blocks.
 */
export default function ItemLifeView({
  item,
  actor,
  onUpdated,
  notify,
}: {
  item: InstalledItem;
  actor?: Actor;
  onUpdated?: () => void;
  notify?: (m: string, k?: 'ok' | 'error' | 'info') => void;
}) {
  const life = itemLifeStatus(item);
  const counterConds = life.statuses.filter((s) => s.condition.kind !== 'time');
  const [open, setOpen] = useState(false);
  const [vals, setVals] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const s of counterConds) {
      const v = item.counter_current?.[s.condition.id];
      init[s.condition.id] = v === undefined ? '' : String(v);
    }
    return init;
  });
  const [busy, setBusy] = useState(false);

  if (life.statuses.length === 0) return null;

  const save = async () => {
    if (!actor) return;
    const readings: Record<string, number> = {};
    for (const s of counterConds) {
      const raw = vals[s.condition.id]?.trim();
      if (raw !== undefined && raw !== '' && Number.isFinite(Number(raw))) readings[s.condition.id] = Number(raw);
    }
    if (!Object.keys(readings).length) {
      setOpen(false);
      return;
    }
    setBusy(true);
    try {
      await updateCounters(item.id, readings, actor, todayStr());
      notify?.('קריאת המונה עודכנה', 'ok');
      setOpen(false);
      onUpdated?.();
    } catch (e) {
      notify?.((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2 space-y-2.5">
      {life.statuses.map((s) => (
        <ConditionRow key={s.condition.id} s={s} limiting={life.limiting?.condition.id === s.condition.id} />
      ))}
      {counterConds.length > 0 && actor && item.status === 'active' && (
        <div className="flex items-center justify-between pt-0.5">
          <span className="text-[11px] text-ink-400">
            {item.counter_as_of ? `קריאה אחרונה: ${item.counter_as_of}` : 'טרם נרשמה קריאת מונה'}
          </span>
          <button type="button" className="btn-secondary btn-sm gap-1.5" onClick={() => setOpen(true)}>
            <Icon name="clock" size={13} /> עדכון קריאת מונה
          </button>
        </div>
      )}

      {open && (
        <Modal open title="עדכון קריאת מונה" onClose={() => setOpen(false)}>
          <div className="space-y-3">
            {counterConds.map((s) => (
              <div key={s.condition.id}>
                <label className="label">
                  {s.label}
                  {s.limit ? ` (מגבלה ${s.limit} ${s.unit_label})` : ''}
                </label>
                <input
                  type="number"
                  className="input"
                  value={vals[s.condition.id] ?? ''}
                  onChange={(e) => setVals((p) => ({ ...p, [s.condition.id]: e.target.value }))}
                  placeholder="קריאה נוכחית"
                />
              </div>
            ))}
            <div className="flex justify-end gap-2 pt-1">
              <button className="btn-secondary" onClick={() => setOpen(false)} disabled={busy}>
                ביטול
              </button>
              <button className="btn-primary" onClick={save} disabled={busy}>
                שמירה
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
