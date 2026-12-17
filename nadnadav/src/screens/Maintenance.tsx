import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { Empty, Field, SectionTitle, Sheet, Top, DemoTag, PhotoView } from '../components/ui';
import { TaskRow } from '../components/TaskBits';
import { useHome } from '../data/hooks';
import { del, newId, patch, put, useKind } from '../data/store';
import { openSheet } from '../lib/bus';
import { pickPhoto } from '../lib/image';
import { money, relDay } from '../lib/format';
import { TASK_LIBRARY } from '../../shared/catalog';
import { diffDays } from '../../shared/dates';
import type { Appliance } from '../../shared/types';
import { toast } from '../router';

export function Maintenance() {
  const { today } = useHome();
  const appliances = useKind('appliance');
  const tasks = useKind('task').filter(t => !t.archived && t.category === 'maintenance');
  const [edit, setEdit] = useState<Partial<Appliance> | null>(null);
  const lib = TASK_LIBRARY.filter(l => l.category === 'maintenance' && !tasks.some(t => t.title === l.title));
  return (
    <div className="stack">
      <Top title="תחזוקת הבית" sub="מה שנוטים לשכוח" back="#/more">
        <button className="icon-btn" onClick={() => setEdit({ history: [] })} aria-label="מכשיר חדש"><Icon name="plus" size={20} /></button>
      </Top>
      <SectionTitle title="טיפולים תקופתיים" action={<button onClick={() => openSheet({ kind: 'editTask', preset: { category: 'maintenance', recurrence: { type: 'quarterly', anchor: 'completion' } } })}>+ טיפול</button>} />
      <div className="card pad0 list">{tasks.length ? [...tasks].sort((a, b) => (a.due ?? '').localeCompare(b.due ?? '')).map(t => <TaskRow key={t.id} t={t} />) : <Empty emoji="🔧" title="אין טיפולים מתוזמנים" />}</div>
      {lib.length > 0 && <div className="chips">{lib.map(l => <button key={l.title} className="chip" onClick={() => openSheet({ kind: 'editTask', preset: { ...l } })}>{l.emoji} {l.title} +</button>)}</div>}

      <SectionTitle title="מכשירים ופריטים" action={<button onClick={() => setEdit({ history: [] })}>+ מכשיר</button>} />
      {appliances.length === 0 && <div className="card"><Empty emoji="🔌" title="עוד לא נוספו מכשירים">שומרים דגם, אחריות, חשבונית ובעל מקצוע. נדנדב תזכיר לפני שהאחריות נגמרת.</Empty></div>}
      {appliances.map(a => {
        const w = a.warrantyUntil ? diffDays(today, a.warrantyUntil) : null;
        const linked = tasks.filter(t => t.applianceId === a.id);
        return (
          <button key={a.id} className="card stack s" style={{ textAlign: 'right', width: '100%' }} onClick={() => setEdit(a)}>
            <div className="row"><b className="grow">{a.name} <DemoTag show={a.demo} /></b>{w !== null && <span className={`pill ${w < 0 ? '' : w <= 30 ? 'warn' : 'ok'}`}>{w < 0 ? 'אחריות הסתיימה' : `אחריות עוד ${w} ימים`}</span>}</div>
            <div className="small muted">{[a.model, a.purchaseDate ? `נקנה ${relDay(a.purchaseDate, today)}` : null, a.price ? money(a.price) : null].filter(Boolean).join(' · ')}</div>
            {a.history.length > 0 && <div className="small">🛠 אחרון: {a.history[a.history.length - 1].text} ({relDay(a.history[a.history.length - 1].day, today)})</div>}
            {linked.length > 0 && <div className="small">📅 טיפול הבא: {linked[0].title} {linked[0].due ? relDay(linked[0].due, today) : ''}</div>}
          </button>
        );
      })}
      <Editor value={edit} onClose={() => setEdit(null)} />
    </div>
  );
}

function Editor({ value, onClose }: { value: Partial<Appliance> | null; onClose: () => void }) {
  const { today, me } = useHome();
  const [a, setA] = useState<Partial<Appliance> | null>(value);
  const [note, setNote] = useState('');
  const [cost, setCost] = useState('');
  useEffect(() => setA(value), [value]);
  if (!value || !a) return null;
  const set = (p: Partial<Appliance>) => setA({ ...a, ...p });
  const isNew = !value.id;
  const save = async () => {
    if (!a.name?.trim()) { toast('צריך שם'); return; }
    const data = { history: [], ...a, name: a.name.trim() };
    if (isNew) await put('appliance', newId('ap'), { ...data, createdAt: Date.now() });
    else { const { id, ...rest } = data; await patch('appliance', id!, rest); }
    onClose();
  };
  const photo = async (field: 'photo' | 'invoice') => { const ph = await pickPhoto({ camera: true, maxSide: 1200 }); if (ph) { const id = newId('ph'); await put('photo', id, { data: ph, at: Date.now() }); set({ [field]: id }); } };
  return (
    <Sheet open onClose={onClose} title={isNew ? 'מכשיר חדש' : a.name}>
      <div className="stack">
        <input className="input big" placeholder="שם (מזגן סלון, מקרר…)" value={a.name ?? ''} onChange={e => set({ name: e.target.value })} />
        <div className="grid2">
          <Field label="דגם"><input className="input" value={a.model ?? ''} onChange={e => set({ model: e.target.value })} /></Field>
          <Field label="מחיר"><input className="input" type="number" value={a.price ?? ''} onChange={e => set({ price: e.target.value ? Number(e.target.value) : undefined })} /></Field>
          <Field label="תאריך רכישה"><input className="input" type="date" value={a.purchaseDate ?? ''} onChange={e => set({ purchaseDate: e.target.value || undefined })} /></Field>
          <Field label="סיום אחריות"><input className="input" type="date" value={a.warrantyUntil ?? ''} onChange={e => set({ warrantyUntil: e.target.value || undefined, warrantyReminded: false })} /></Field>
        </div>
        <Field label="הוראות שימוש (קישור)"><input className="input" dir="ltr" value={a.manualUrl ?? ''} onChange={e => set({ manualUrl: e.target.value })} /></Field>
        <div className="grid2">
          <Field label="בעל מקצוע"><input className="input" value={a.pro?.name ?? ''} onChange={e => set({ pro: { ...a.pro, name: e.target.value } })} /></Field>
          <Field label="טלפון"><input className="input" dir="ltr" type="tel" value={a.pro?.phone ?? ''} onChange={e => set({ pro: { ...a.pro, phone: e.target.value } })} /></Field>
        </div>
        {a.pro?.phone && <a className="btn soft sm" href={`tel:${a.pro.phone}`}>📞 התקשרות ל{a.pro.name || 'בעל המקצוע'}</a>}
        {a.manualUrl && <a className="btn soft sm" href={a.manualUrl} target="_blank" rel="noreferrer">📖 הוראות שימוש</a>}
        <div className="grid2">
          <button className="btn soft sm" onClick={() => photo('photo')}><Icon name="camera" size={16} /> תמונה</button>
          <button className="btn soft sm" onClick={() => photo('invoice')}><Icon name="receipt" size={16} /> חשבונית</button>
        </div>
        <PhotoView id={a.photo} />
        <PhotoView id={a.invoice} />
        <Field label="הערות"><input className="input" value={a.notes ?? ''} onChange={e => set({ notes: e.target.value })} /></Field>
        <div className="card flat tight stack s">
          <b className="small">היסטוריית תקלות ותיקונים</b>
          {(a.history ?? []).map((h, i) => <div key={i} className="small">{relDay(h.day, today)} · {h.text}{h.cost ? ` · ${money(h.cost)}` : ''}</div>)}
          <div className="row s"><input className="input grow" placeholder="מה קרה / מה תוקן" value={note} onChange={e => setNote(e.target.value)} /><input className="input" style={{ width: 80 }} type="number" placeholder="₪" value={cost} onChange={e => setCost(e.target.value)} /></div>
          <button className="btn sm soft" disabled={!note.trim()} onClick={() => { set({ history: [...(a.history ?? []), { day: today, text: note.trim(), cost: cost ? Number(cost) : undefined, by: me.id }] }); setNote(''); setCost(''); }}>הוספה להיסטוריה</button>
        </div>
        {!isNew && <button className="btn soft" onClick={() => openSheet({ kind: 'editTask', preset: { title: `טיפול: ${a.name}`, emoji: '🔧', category: 'maintenance', applianceId: a.id, recurrence: { type: 'quarterly', anchor: 'completion' }, durationMin: 30, effort: 2 } })}>+ טיפול תקופתי למכשיר</button>}
        <button className="btn primary block" onClick={save}>שמירה</button>
        {!isNew && <button className="btn danger block" onClick={async () => { if (!confirm('למחוק?')) return; await del('appliance', a.id!); onClose(); }}>מחיקה</button>}
      </div>
    </Sheet>
  );
}
