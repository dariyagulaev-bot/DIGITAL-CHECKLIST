import { useState } from 'react';
import { installItem, replaceItem, updateItem } from '@/services/installedItems';
import { spanLabel } from '@/services/maintenance';
import { Modal } from '@/components/ui';
import type { InstalledItem, ItemDateField, LifeCondition, TrackedItemConfig } from '@/types';

const COUNTER_FALLBACK: Record<string, string> = { hours: 'שעות', cycles: 'מחזורים', custom: 'יחידות' };
const counterLabel = (c: LifeCondition): string =>
  c.label || (c.kind === 'hours' ? 'שעות הפעלה' : c.kind === 'cycles' ? 'מחזורים' : 'מונה');

type Actor = { id: string; full_name: string };

/** A tracked_item requirement: its stable key + the admin-defined config. */
export interface ItemRequirement {
  blockId: string; // requirement key (req_id ?? block id)
  config: TrackedItemConfig;
}

/**
 * Install / replace / edit the physical item fulfilling a tracked_item
 * requirement inside one subsystem instance. Shared by the admin subsystems
 * manager, the life-file, and the בд״ח runner so the exact same validation and
 * audited service calls run everywhere. `replacing` = replace the given item;
 * `existing` = edit it; neither = fresh install.
 */
export function InstalledItemFormModal({
  instanceId,
  req,
  existing,
  replacing,
  actor,
  onClose,
  onSaved,
  notify,
}: {
  instanceId: string;
  req: ItemRequirement;
  existing?: InstalledItem;
  replacing?: InstalledItem;
  actor: Actor;
  onClose: () => void;
  onSaved: () => void;
  notify: (m: string, k?: 'ok' | 'error' | 'info') => void;
}) {
  const cfg = req.config;
  const mode: 'install' | 'replace' | 'edit' = replacing ? 'replace' : existing ? 'edit' : 'install';
  const src = mode === 'edit' ? existing : undefined;

  const [serial, setSerial] = useState(src?.serial_number ?? '');
  const [part, setPart] = useState(src?.part_number ?? '');
  const [install, setInstall] = useState(src?.install_date ?? '');
  const [manufacture, setManufacture] = useState(src?.manufacture_date ?? '');
  const [expiry, setExpiry] = useState(src?.expiry_date ?? '');
  const [inService, setInService] = useState(src?.in_service_date ?? '');
  const [custom, setCustom] = useState(src?.custom_date ?? '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  // Phase 2 — counter life conditions (hours / cycles / custom). The reading at
  // install is the baseline; usage is measured from it. Optional.
  const counterConds = (cfg.life_conditions ?? []).filter((c) => c.kind !== 'time');
  const [readings, setReadings] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const c of counterConds) {
      const v = (mode === 'edit' ? src?.counter_current?.[c.id] : undefined) ?? undefined;
      init[c.id] = v === undefined ? '' : String(v);
    }
    return init;
  });

  const showDate = (f: ItemDateField) => cfg.date_fields.includes(f);

  const save = async () => {
    if (cfg.require_serial && !serial.trim()) {
      notify('מספר סידורי הוא שדה חובה עבור פריט זה', 'error');
      return;
    }
    if (cfg.require_part_no && !part.trim()) {
      notify('מק״ט הוא שדה חובה עבור פריט זה', 'error');
      return;
    }
    setBusy(true);
    try {
      const dates = {
        serial_number: serial.trim() || undefined,
        part_number: part.trim() || undefined,
        install_date: showDate('install') ? install || undefined : undefined,
        manufacture_date: showDate('manufacture') ? manufacture || undefined : undefined,
        expiry_date: showDate('expiry') ? expiry || undefined : undefined,
        in_service_date: showDate('in_service') ? inService || undefined : undefined,
        custom_date: showDate('custom') ? custom || undefined : undefined,
      };
      // Collect counter baseline readings (empty = not recorded).
      const baseline: Record<string, number> = {};
      for (const c of counterConds) {
        const raw = readings[c.id]?.trim();
        if (raw !== undefined && raw !== '' && Number.isFinite(Number(raw))) baseline[c.id] = Number(raw);
      }
      const life = cfg.life_conditions?.length ? cfg.life_conditions : undefined;
      const counters = Object.keys(baseline).length
        ? { counter_baseline: baseline, counter_current: { ...baseline } }
        : {};
      if (mode === 'edit' && existing) {
        await updateItem(existing.id, dates, actor);
        notify('הפריט עודכן', 'ok');
      } else if (mode === 'replace' && replacing) {
        await replaceItem(
          replacing.id,
          { ...dates, replacement_cycle: cfg.replacement_cycle ?? null, replacement_anchor: cfg.replacement_anchor, life_conditions: life, ...counters, actor },
          reason.trim() || undefined
        );
        notify('הפריט הוחלף — הישן נשמר בהיסטוריה', 'ok');
      } else {
        await installItem({
          subsystem_instance_id: instanceId,
          requirement_block_id: req.blockId,
          requirement_name: cfg.name,
          ...dates,
          replacement_cycle: cfg.replacement_cycle ?? null,
          replacement_anchor: cfg.replacement_anchor,
          life_conditions: life,
          ...counters,
          actor,
        });
        notify('הפריט הותקן', 'ok');
      }
      onSaved();
    } catch (e) {
      notify((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const title = mode === 'install' ? `התקנת ${cfg.name}` : mode === 'replace' ? `החלפת ${cfg.name}` : `עריכת ${cfg.name}`;

  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      icon="clock"
      footer={
        <div className="flex gap-3">
          <button className="btn-primary flex-1" disabled={busy} onClick={save}>שמור</button>
          <button className="btn-ghost" onClick={onClose}>ביטול</button>
        </div>
      }
    >
      <div className="space-y-4">
        {mode === 'replace' && replacing && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[12.5px] text-ink-600">
            הפריט הקודם ({replacing.serial_number || 'ללא מספר סידורי'}) ייסגר ויישמר בהיסטוריה; פריט חדש ייכנס במקומו.
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label">מספר סידורי{cfg.require_serial ? ' *' : ''}</label>
            <input className="input" value={serial} onChange={(e) => setSerial(e.target.value)} autoFocus />
          </div>
          <div>
            <label className="label">מק״ט{cfg.require_part_no ? ' *' : ''}</label>
            <input className="input" value={part} onChange={(e) => setPart(e.target.value)} />
          </div>
          {showDate('install') && (
            <div>
              <label className="label">תאריך התקנה</label>
              <input type="date" className="input" value={install} onChange={(e) => setInstall(e.target.value)} />
            </div>
          )}
          {showDate('manufacture') && (
            <div>
              <label className="label">תאריך ייצור</label>
              <input type="date" className="input" value={manufacture} onChange={(e) => setManufacture(e.target.value)} />
            </div>
          )}
          {showDate('in_service') && (
            <div>
              <label className="label">כניסה לשירות</label>
              <input type="date" className="input" value={inService} onChange={(e) => setInService(e.target.value)} />
            </div>
          )}
          {showDate('expiry') && (
            <div>
              <label className="label">תאריך תפוגה</label>
              <input type="date" className="input" value={expiry} onChange={(e) => setExpiry(e.target.value)} />
            </div>
          )}
          {showDate('custom') && (
            <div>
              <label className="label">{cfg.custom_date_label || 'תאריך'}</label>
              <input type="date" className="input" value={custom} onChange={(e) => setCustom(e.target.value)} />
            </div>
          )}
        </div>
        {counterConds.length > 0 && mode !== 'edit' && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="mb-1 text-[13px] font-medium text-ink-700">קריאת מונה בעת ההתקנה (רשות)</div>
            <p className="mb-2 text-[11.5px] text-ink-400">
              הערך שמוזן כאן הוא נקודת ההתחלה. ניצול החיים נמדד ממנו. ניתן לעדכן את הקריאה בהמשך בתיק החיים.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              {counterConds.map((c) => (
                <div key={c.id}>
                  <label className="label">
                    {counterLabel(c)}
                    {c.limit ? ` (מגבלה ${c.limit} ${c.unit_label || COUNTER_FALLBACK[c.kind]})` : ''}
                  </label>
                  <input
                    type="number"
                    className="input"
                    value={readings[c.id] ?? ''}
                    onChange={(e) => setReadings((p) => ({ ...p, [c.id]: e.target.value }))}
                    placeholder="קריאה נוכחית"
                  />
                </div>
              ))}
            </div>
          </div>
        )}
        {mode === 'replace' && (
          <div>
            <label className="label">סיבת ההחלפה (רשות)</label>
            <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="למשל: הגיע לסוף חיים / תקלה" />
          </div>
        )}
        {cfg.replacement_cycle && (
          <p className="text-[12px] text-ink-400">
            מועד ההחלפה יחושב אוטומטית: {spanLabel(cfg.replacement_cycle)} מתאריך ההתקנה.
          </p>
        )}
      </div>
    </Modal>
  );
}
