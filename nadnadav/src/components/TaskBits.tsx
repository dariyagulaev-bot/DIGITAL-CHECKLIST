import { useMemo, useState } from 'react';
import { Icon } from './Icon';
import { Avatar, Field, MemberChips, Seg, Sheet, Stepper, Toggle, DemoTag, PhotoView } from './ui';
import { useHome } from '../data/hooks';
import { answerTransfer, completeTask, requestTransfer, saveTask, taskPatch } from '../data/actions';
import { mutate, newId, useKind, useOne } from '../data/store';
import { closeSheet, openSheet } from '../lib/bus';
import { pickPhoto } from '../lib/image';
import { daysWord, g, relDay, minutesLabel, DAYS_SHORT } from '../lib/format';
import { TASK_CATS, TASK_LIBRARY, taskCat } from '../../shared/catalog';
import { dueState, intervalDays, responsibleFor, taskWeight } from '../../shared/tasks';
import { addDays } from '../../shared/dates';
import type { Assignee, RecurType, Recurrence, Task } from '../../shared/types';
import { toast } from '../router';

export const RECUR_LABEL: Record<RecurType, string> = {
  once: 'חד-פעמית', daily: 'כל יום', everyNDays: 'כל כמה ימים', weekly: 'כל שבוע', biweekly: 'כל שבועיים', monthly: 'כל חודש', quarterly: 'כל 3 חודשים', yearly: 'כל שנה', custom: 'מותאם אישית'
};

export function recurText(r: Recurrence): string {
  if (r.type === 'everyNDays') return `כל ${r.n ?? 2} ימים`;
  if (r.type === 'custom') return `כל ${r.n ?? 1} ${r.unit === 'month' ? 'חודשים' : r.unit === 'week' ? 'שבועות' : 'ימים'}`;
  if ((r.type === 'weekly' || r.type === 'biweekly') && r.weekdays?.length) return `${RECUR_LABEL[r.type]} · ${r.weekdays.map(d => DAYS_SHORT[d]).join(' ')}`;
  return RECUR_LABEL[r.type];
}

export function TaskRow({ t, showWho = true }: { t: Task; showWho?: boolean }) {
  const { today, byId, me, weekStart } = useHome();
  const ds = dueState(t, today);
  const resp = responsibleFor(t, t.due, weekStart);
  const who = resp ? byId(resp) : undefined;
  const [busy, setBusy] = useState(false);
  const done = async () => {
    if (busy) return;
    setBusy(true);
    if (t.photoOnDone) {
      const ph = await pickPhoto({ camera: true });
      let photo: string | undefined;
      if (ph) { photo = newId('ph'); await mutate([{ kind: 'photo', id: photo, type: 'put', data: { data: ph, by: me.id, at: Date.now() } }]); }
      await completeTask(t, { photo });
    } else await completeTask(t);
    setBusy(false);
  };
  return (
    <div className="task">
      <button className="check" style={who ? { borderColor: who.color } : undefined} aria-label="סימון כבוצע" onClick={done}><Icon name="check" size={16} stroke={2.6} /></button>
      <button className="body" style={{ border: 0, background: 'none', padding: 0, textAlign: 'right' }} onClick={() => openSheet({ kind: 'task', id: t.id })}>
        <div className="title">{t.title} <DemoTag show={t.demo} /></div>
        <div className="meta">
          {ds.state === 'late' && <span className="pill late">{daysWord(ds.days)} באיחור</span>}
          {ds.state === 'today' && <span className="pill warn">היום{t.dueTime ? ` ${t.dueTime}` : ''}</span>}
          {(ds.state === 'soon' || ds.state === 'ok') && <span>{relDay(t.due!, today)}</span>}
          {t.status === 'in_progress' && <span className="pill ok">בביצוע</span>}
          {t.status === 'postponed' && <span className="pill">נדחה</span>}
          {t.status === 'transfer_requested' && <span className="pill warn">⇄ ממתין להעברה</span>}
          {t.status === 'pending_approval' && <span className="pill">ממתין לאישור</span>}
          {t.recurrence.type !== 'once' && <span>· {recurText(t.recurrence)}</span>}
          {t.durationMin ? <span>· {minutesLabel(t.durationMin)}</span> : null}
        </div>
      </button>
      {showWho && (who ? <Avatar m={who} size="sm" /> : <span className="pill">{t.assignee === 'both' ? 'שנינו' : 'מתחלף'}</span>)}
      <span className="emoji" aria-hidden>{t.emoji ?? taskCat(t.category).emoji}</span>
    </div>
  );
}

/** Task details with every action: done (by me / by partner), in progress, postpone, transfer, snooze, nudge. */
export function TaskSheet({ id }: { id: string }) {
  const t = useOne('task', id);
  const { me, partner, members, byId, today, weekStart } = useHome();
  const history = useKind('done').filter(d => d.taskId === id).sort((a, b) => b.at - a.at);
  const [minutes, setMinutes] = useState<number | null>(null);
  if (!t) return <Sheet open onClose={closeSheet} title="המטלה נמחקה"><p className="muted">אולי נמחקה בטלפון השני.</p></Sheet>;
  const ds = dueState(t, today);
  const resp = responsibleFor(t, t.due, weekStart);
  const respM = byId(resp);
  const close = closeSheet;
  const doneBy = async (by: string) => { await completeTask(t, { by, minutes: minutes ?? undefined }); close(); };
  const transferToMe = t.status === 'transfer_requested' && t.transferTo === me.id;

  return (
    <Sheet open onClose={close} title={<span>{t.emoji ?? taskCat(t.category).emoji} {t.title}</span>} actions={<button className="icon-btn flat sm" onClick={() => openSheet({ kind: 'editTask', id: t.id })} aria-label="עריכה"><Icon name="edit" size={19} /></button>}>
      <div className="stack">
        <div className="row wrap s">
          {respM ? <span className="pill" style={{ background: respM.color, color: '#fff' }}>{respM.name}</span> : <span className="pill">{t.assignee === 'both' ? 'שנינו' : 'מתחלף'}</span>}
          {t.due && <span className={`pill ${ds.state === 'late' ? 'late' : ds.state === 'today' ? 'warn' : ''}`}>{ds.state === 'late' ? `${daysWord(ds.days)} באיחור` : relDay(t.due, today)}</span>}
          <span className="pill">{recurText(t.recurrence)}</span>
          <span className="pill">{minutesLabel(t.durationMin)} · מאמץ {t.effort}/5</span>
          {t.mental && <span className="pill">עבודה מנטלית</span>}
        </div>
        {t.instructions && <div className="card flat tight pre small">{t.instructions}</div>}
        {t.notes && <div className="muted small pre">{t.notes}</div>}

        {transferToMe && (
          <div className="banner warn">
            <span className="grow">{byId(t.statusBy)?.name} {g(byId(t.statusBy), 'מבקשת', 'מבקש')} להעביר אלייך את המטלה.</span>
            <button className="btn sm primary" onClick={() => { void answerTransfer(t, true); close(); }}>אישור</button>
            <button className="btn sm" onClick={() => { void answerTransfer(t, false); close(); }}>לא עכשיו</button>
          </div>
        )}

        <div className="row between">
          <span className="small muted">זמן בפועל (לא חובה)</span>
          <Stepper value={minutes ?? t.durationMin} step={5} min={1} onChange={setMinutes} />
        </div>
        <button className="btn primary block" onClick={() => doneBy(me.id)}><Icon name="check" size={18} /> {g(me, 'ביצעתי', 'ביצעתי')}</button>
        {partner && <button className="btn block soft" onClick={() => doneBy(partner.id)}>{partner.name} {g(partner, 'ביצעה', 'ביצע')} את זה</button>}

        <div className="grid2">
          <button className="btn soft sm" onClick={() => { void taskPatch(t, { status: t.status === 'in_progress' ? 'open' : 'in_progress', inProgressBy: me.id }, t.status === 'in_progress' ? undefined : 'סומן בביצוע'); close(); }}>{t.status === 'in_progress' ? 'הפסקתי' : '▶ בביצוע'}</button>
          <button className="btn soft sm" onClick={() => { void taskPatch(t, { due: addDays(today, 1), status: 'postponed', statusBy: me.id }, 'נדחה למחר'); close(); }}>דחייה למחר</button>
          <button className="btn soft sm" onClick={() => { void taskPatch(t, { snoozedUntil: Date.now() + 3600000 }, 'ההתראות מושתקות לשעה'); close(); }}>⏰ בעוד שעה</button>
          <button className="btn soft sm" onClick={() => { void taskPatch(t, { mutedUntil: addDays(today, 6) }, 'מושתק לשבוע'); close(); }}>השתקה לשבוע</button>
          {partner && resp === me.id && t.status !== 'transfer_requested' && <button className="btn soft sm" onClick={() => { void requestTransfer(t, partner.id); close(); }}><Icon name="swap" size={16} /> בקשה להעביר</button>}
          {partner && resp !== me.id && <button className="btn soft sm" onClick={() => openSheet({ kind: 'nudge', to: resp ?? partner.id, taskId: t.id })}><Icon name="poke" size={16} /> נדנוד</button>}
        </div>

        {history.length > 0 && (
          <div className="card pad0">
            <div className="li"><span className="t grow">היסטוריה</span><span className="s">{history.length} ביצועים</span></div>
            <div className="list">
              {history.slice(0, 8).map(h => (
                <div key={h.id} className="li">
                  <Avatar m={members.find(m => m.id === h.by)} size="xs" />
                  <span className="grow small">{relDay(h.day, today)}{h.late ? ` · ${daysWord(h.lateDays)} באיחור` : ' · בזמן'}{h.responsible && h.responsible !== h.by ? ` · במקום ${byId(h.responsible)?.name}` : ''}</span>
                  <span className="s">+{h.points}</span>
                </div>
              ))}
            </div>
            {history[0]?.photo && <div style={{ padding: 10 }}><PhotoView id={history[0].photo} /></div>}
          </div>
        )}
      </div>
    </Sheet>
  );
}

const blank = (me: string): Partial<Task> => ({ title: '', category: 'cleaning', assignee: me, recurrence: { type: 'weekly', anchor: 'completion' }, durationMin: 15, effort: 2, importance: 2, reminders: true });

export function TaskEditor({ id, preset }: { id?: string; preset?: Partial<Task> }) {
  const existing = useOne('task', id);
  const { me, members, today } = useHome();
  const [t, setT] = useState<Partial<Task>>(() => ({ ...blank(me.id), ...(preset ?? {}) }));
  const [loaded, setLoaded] = useState(!id);
  const [lib, setLib] = useState(!id && !preset);
  if (id && existing && !loaded) { setT(existing); setLoaded(true); }
  const set = (p: Partial<Task>) => setT(x => ({ ...x, ...p }));
  const r = t.recurrence ?? { type: 'weekly', anchor: 'completion' };
  const setR = (p: Partial<Recurrence>) => set({ recurrence: { ...r, ...p } });
  const weight = taskWeight({ effort: t.effort ?? 2, durationMin: t.durationMin ?? 15, weight: t.weight });

  async function save() {
    if (!t.title?.trim()) { toast('צריך שם למטלה'); return; }
    const data = { ...t, title: t.title.trim() } as Task;
    if (data.assignee === 'rotate' && !data.rotation) data.rotation = { members: members.map(m => m.id), period: 'week', index: 0, anchorDay: today };
    await saveTask(data, !id);
    closeSheet();
  }

  async function remove() {
    if (!id || !confirm('למחוק את המטלה? ההיסטוריה והסטטיסטיקות נשמרות.')) return;
    await mutate([{ kind: 'task', id, type: 'patch', data: { archived: true } }]);
    toast('המטלה הוסרה', { label: 'ביטול', run: () => { void mutate([{ kind: 'task', id, type: 'patch', data: { archived: false } }]); } });
    closeSheet();
  }

  if (lib) return <LibraryPicker onPick={p => { setT({ ...blank(me.id), ...p }); setLib(false); }} onCustom={() => setLib(false)} />;

  return (
    <Sheet open onClose={closeSheet} title={id ? 'עריכת מטלה' : 'מטלה חדשה'}>
      <div className="stack">
        <div className="row">
          <input className="input" style={{ width: 64, textAlign: 'center', fontSize: 24 }} value={t.emoji ?? ''} placeholder="✨" onChange={e => set({ emoji: e.target.value.slice(0, 4) })} aria-label="אימוג׳י" />
          <input className="input big grow" autoFocus={!id} placeholder="מה צריך לעשות?" value={t.title ?? ''} onChange={e => set({ title: e.target.value })} />
        </div>
        <Field label="מי אחראי/ת?"><MemberChips members={members} value={String(t.assignee)} onChange={v => set({ assignee: v as Assignee })} allowBoth allowRotate /></Field>
        {t.assignee === 'rotate' && (
          <Field label="החלפה בין בני הזוג">
            <Seg value={t.rotation?.period ?? 'week'} options={[{ v: 'occurrence', label: 'כל ביצוע' }, { v: 'day', label: 'כל יום' }, { v: 'week', label: 'כל שבוע' }]} onChange={v => set({ rotation: { members: members.map(m => m.id), index: 0, anchorDay: today, ...(t.rotation ?? {}), period: v } })} />
          </Field>
        )}
        <Field label="קטגוריה">
          <div className="chips">{TASK_CATS.map(c => <button key={c.id} type="button" className={`chip ${t.category === c.id ? 'on' : ''}`} onClick={() => set({ category: c.id, mental: c.id === 'admin' ? true : t.mental })}>{c.emoji} {c.name}</button>)}</div>
        </Field>
        <Field label="תדירות">
          <select className="select" value={r.type} onChange={e => setR({ type: e.target.value as RecurType, n: e.target.value === 'everyNDays' ? 3 : e.target.value === 'custom' ? 2 : undefined })}>
            {Object.entries(RECUR_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        {(r.type === 'everyNDays' || r.type === 'custom') && (
          <div className="row">
            <span>כל</span><Stepper value={r.n ?? 2} min={1} onChange={n => setR({ n })} />
            {r.type === 'custom' ? <Seg value={r.unit ?? 'day'} options={[{ v: 'day', label: 'ימים' }, { v: 'week', label: 'שבועות' }, { v: 'month', label: 'חודשים' }]} onChange={unit => setR({ unit })} /> : <span>ימים</span>}
          </div>
        )}
        {(r.type === 'weekly' || r.type === 'biweekly') && (
          <div className="chips">{DAYS_SHORT.map((d, i) => <button key={i} type="button" className={`chip ${r.weekdays?.includes(i) ? 'on' : ''}`} onClick={() => setR({ weekdays: r.weekdays?.includes(i) ? r.weekdays.filter(x => x !== i) : [...(r.weekdays ?? []), i].sort() })}>{d}</button>)}</div>
        )}
        {r.type !== 'once' && (
          <Field label="המועד הבא מחושב לפי">
            <Seg value={r.anchor} options={[{ v: 'completion', label: 'מתי שבוצע בפועל' }, { v: 'calendar', label: 'לוח שנה קבוע' }]} onChange={anchor => setR({ anchor })} />
          </Field>
        )}
        <div className="grid2">
          <Field label={r.type === 'once' ? 'תאריך יעד' : 'המועד הבא'}><input className="input" type="date" value={t.due ?? ''} onChange={e => set({ due: e.target.value || undefined })} /></Field>
          <Field label="שעה (לא חובה)"><input className="input" type="time" value={t.dueTime ?? ''} onChange={e => set({ dueTime: e.target.value || undefined })} /></Field>
        </div>
        <div className="grid2">
          <Field label="משך משוער (דק׳)"><input className="input" type="number" inputMode="numeric" min={1} value={t.durationMin ?? 15} onChange={e => set({ durationMin: Math.max(1, Number(e.target.value) || 1) })} /></Field>
          <Field label="חשיבות"><Seg value={t.importance ?? 2} options={[{ v: 1, label: 'נמוכה' }, { v: 2, label: 'רגילה' }, { v: 3, label: 'גבוהה' }]} onChange={importance => set({ importance })} /></Field>
        </div>
        <Field label={`רמת מאמץ: ${['', 'קליל', 'קל', 'בינוני', 'מאמץ', 'קשה'][t.effort ?? 2]}`}>
          <input type="range" min={1} max={5} value={t.effort ?? 2} onChange={e => set({ effort: Number(e.target.value) as Task['effort'] })} />
        </Field>
        <div className="small muted">משקל בחלוקת האחריות: <b className="num">{weight}</b> {t.weight ? '(ידני)' : '(מאמץ × זמן)'}{' '}
          <button className="btn xs ghost" onClick={() => { const w = prompt('משקל ידני (ריק = אוטומטי)', t.weight ? String(t.weight) : ''); if (w !== null) set({ weight: Number(w) > 0 ? Number(w) : undefined }); }}>שינוי</button>
        </div>
        <Field label="הוראות ביצוע"><textarea className="input" value={t.instructions ?? ''} onChange={e => set({ instructions: e.target.value })} /></Field>
        <Field label="הערות"><input className="input" value={t.notes ?? ''} onChange={e => set({ notes: e.target.value })} /></Field>
        <div className="card flat tight">
          <Toggle label="תזכורות והתראות" checked={t.reminders ?? true} onChange={reminders => set({ reminders })} />
          <Toggle label="עבודה מנטלית (תכנון, תיאום, ניהול)" checked={!!t.mental} onChange={mental => set({ mental })} />
          <Toggle label="דורש אישור של בן/בת הזוג" checked={!!t.requiresApproval} onChange={requiresApproval => set({ requiresApproval })} />
          <Toggle label="לצרף תמונה בסיום" checked={!!t.photoOnDone} onChange={photoOnDone => set({ photoOnDone })} />
        </div>
        <button className="btn primary block" onClick={save}>{id ? 'שמירה' : 'הוספה'}</button>
        {id && <button className="btn danger block" onClick={remove}><Icon name="trash" size={18} /> מחיקה</button>}
      </div>
    </Sheet>
  );
}

function LibraryPicker({ onPick, onCustom }: { onPick: (t: Partial<Task>) => void; onCustom: () => void }) {
  const tasks = useKind('task');
  const [q, setQ] = useState('');
  const have = useMemo(() => new Set(tasks.filter(t => !t.archived).map(t => t.title)), [tasks]);
  const list = TASK_LIBRARY.filter(l => !q || l.title.includes(q));
  return (
    <Sheet open onClose={closeSheet} title="מטלה חדשה">
      <div className="stack">
        <button className="btn primary block" onClick={onCustom}><Icon name="plus" size={18} /> מטלה משלי</button>
        <input className="input" placeholder="חיפוש במטלות מוכנות…" value={q} onChange={e => setQ(e.target.value)} />
        {TASK_CATS.map(c => {
          const items = list.filter(l => l.category === c.id);
          if (!items.length) return null;
          return (
            <div key={c.id}>
              <div className="label" style={{ margin: '6px 4px' }}>{c.emoji} {c.name}</div>
              <div className="chips" style={{ flexWrap: 'wrap' }}>
                {items.map(l => (
                  <button key={l.title} className="chip" style={{ opacity: have.has(l.title) ? 0.45 : 1 }} onClick={() => onPick({ ...l })}>{l.emoji} {l.title} <span className="muted tiny">· {intervalDays(l.recurrence) === 1 ? 'יומי' : recurText(l.recurrence)}</span></button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </Sheet>
  );
}
