import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { Empty, Field, MemberChips, SectionTitle, Seg, Sheet, Top } from '../components/ui';
import { TaskRow } from '../components/TaskBits';
import { useHome } from '../data/hooks';
import { del, newId, patch, put, useKind } from '../data/store';
import { DAYS_SHORT, MONTHS, longDate, money } from '../lib/format';
import { EVENT_TYPES, eventType } from '../../shared/catalog';
import { addDays, addMonths, monthStartOf, parseDay, weekStartOf } from '../../shared/dates';
import { occurrenceOn } from '../../shared/notify';
import type { CalEvent, Day } from '../../shared/types';
import { toast, type Route } from '../router';

export function Calendar({ route }: { route: Route }) {
  const { today, weekStart, members } = useHome();
  const [sel, setSel] = useState<Day>(route.q.get('day') ?? today);
  const [month, setMonth] = useState(monthStartOf(sel));
  const [view, setView] = useState<'month' | 'week' | 'day'>('month');
  const [edit, setEdit] = useState<Partial<CalEvent> | null>(route.q.get('add') ? { date: sel } : null);
  const tasks = useKind('task').filter(t => !t.archived);
  const events = useKind('event');
  const expenses = useKind('expense');
  const meals = useKind('meal');
  useEffect(() => { const d = route.q.get('day'); if (d) { setSel(d); setMonth(monthStartOf(d)); } }, [route.q.get('day')]);

  const dotsFor = (d: Day) => {
    const dots: string[] = [];
    events.filter(e => occurrenceOn(e, d)).slice(0, 2).forEach(e => dots.push(eventType(e.type).color));
    if (tasks.some(t => t.due === d)) dots.push('var(--ink-3)');
    if (expenses.some(e => e.dueDate === d && !e.paid)) dots.push('#C9A15A');
    if (meals.some(m => m.day === d)) dots.push('#8FB573');
    return dots.slice(0, 4);
  };

  const gridStart = weekStartOf(month, weekStart);
  const days = [...Array(42)].map((_, i) => addDays(gridStart, i));
  const weekDays = [...Array(7)].map((_, i) => addDays(weekStartOf(sel, weekStart), i));
  const monthIdx = parseDay(month).getUTCMonth();

  return (
    <div className="stack">
      <Top title="לוח שנה" sub="משותף לשניכם">
        <button className="icon-btn" aria-label="ייצוא ליומן הטלפון" onClick={() => exportIcs(events)}><Icon name="download" size={19} /></button>
        <button className="icon-btn" aria-label="אירוע חדש" onClick={() => setEdit({ date: sel, type: 'other', member: 'both', repeat: 'none', remindMin: 60 })}><Icon name="plus" size={20} /></button>
      </Top>
      <Seg value={view} onChange={setView} options={[{ v: 'month', label: 'חודש' }, { v: 'week', label: 'שבוע' }, { v: 'day', label: 'יום' }]} />

      {view === 'month' && (
        <div className="card">
          <div className="row between" style={{ marginBottom: 8 }}>
            <button className="icon-btn flat sm" onClick={() => setMonth(addMonths(month, -1))} aria-label="חודש קודם"><Icon name="back" size={18} /></button>
            <b className="display" style={{ fontSize: 20 }}>{MONTHS[monthIdx]} {month.slice(0, 4)}</b>
            <button className="icon-btn flat sm" onClick={() => setMonth(addMonths(month, 1))} aria-label="חודש הבא" style={{ transform: 'scaleX(-1)' }}><Icon name="back" size={18} /></button>
          </div>
          <div className="cal">
            {[...Array(7)].map((_, i) => <div key={i} className="dow">{DAYS_SHORT[(weekStart + i) % 7]}</div>)}
            {days.map(d => (
              <button key={d} className={`${d === sel ? 'sel' : d === today ? 'today' : ''} ${parseDay(d).getUTCMonth() !== monthIdx ? 'other' : ''}`} onClick={() => setSel(d)}>
                <span>{Number(d.slice(8))}</span>
                <span className="dots">{dotsFor(d).map((c, i) => <i key={i} style={{ background: c }} />)}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {view === 'week' && (
        <div className="card pad0 list">
          {weekDays.map(d => <DayBlock key={d} day={d} compact onPick={() => { setSel(d); setView('day'); }} />)}
        </div>
      )}
      {view !== 'week' && (
        <>
          <SectionTitle title={longDate(sel)} action={<button onClick={() => setEdit({ date: sel, type: 'other', member: 'both', repeat: 'none', remindMin: 60 })}>+ אירוע</button>} />
          <DayBlock day={sel} onEdit={setEdit} />
        </>
      )}
      <div className="row wrap s">{EVENT_TYPES.slice(0, 8).map(t => <span key={t.id} className="pill" style={{ background: 'var(--surface)' }}><i style={{ width: 8, height: 8, borderRadius: 4, background: t.color, display: 'inline-block' }} /> {t.name}</span>)}</div>
      <EventEditor value={edit} onClose={() => setEdit(null)} members={members} />
      <p className="muted tiny center">ייצוא ליומן הטלפון: הכפתור למעלה יוצר קובץ יומן שאפשר לפתוח ביומן של iPhone או Google.</p>
    </div>
  );
}

function DayBlock({ day, compact, onPick, onEdit }: { day: Day; compact?: boolean; onPick?: () => void; onEdit?: (e: CalEvent) => void }) {
  const { today, members } = useHome();
  const tasks = useKind('task').filter(t => !t.archived && t.due === day);
  const events = useKind('event').filter(e => occurrenceOn(e, day));
  const bills = useKind('expense').filter(e => e.dueDate === day);
  const meals = useKind('meal').filter(m => m.day === day);
  const recipes = useKind('recipe');
  const empty = !tasks.length && !events.length && !bills.length && !meals.length;
  if (compact) {
    return (
      <button className="li tappable" onClick={onPick}>
        <div style={{ minWidth: 44, textAlign: 'center' }}><div className="tiny muted">{DAYS_SHORT[parseDay(day).getUTCDay()]}</div><div className={`display ${day === today ? '' : ''}`} style={{ fontSize: 22, color: day === today ? 'var(--late)' : undefined }}>{Number(day.slice(8))}</div></div>
        <div className="grow small" style={{ display: 'grid', gap: 2 }}>
          {events.map(e => <span key={e.id}>{eventType(e.type).emoji} {e.time ? `${e.time} ` : ''}{e.title}</span>)}
          {tasks.length > 0 && <span className="muted">✅ {tasks.length} מטלות</span>}
          {bills.map(b => <span key={b.id}>💳 {b.title}</span>)}
          {meals.map(m => <span key={m.id} className="muted">🍽️ {recipes.find(r => r.id === m.recipeId)?.name ?? m.text}</span>)}
          {empty && <span className="muted">—</span>}
        </div>
      </button>
    );
  }
  return (
    <div className="stack s">
      {empty && <div className="card"><Empty emoji="🗓️" title="יום פנוי" /></div>}
      {events.length > 0 && (
        <div className="card pad0 list">
          {events.map(e => {
            const t = eventType(e.type);
            const m = members.find(x => x.id === e.member);
            return (
              <button key={e.id} className="li tappable" onClick={() => onEdit?.(e)}>
                <i style={{ width: 4, alignSelf: 'stretch', borderRadius: 2, background: t.color }} />
                <span style={{ fontSize: 20 }}>{t.emoji}</span>
                <span className="grow"><div className="t">{e.title}</div><div className="s">{[e.time, t.name, m?.name ?? (e.member === 'both' ? 'שנינו' : ''), e.repeat && e.repeat !== 'none' ? { weekly: 'כל שבוע', monthly: 'כל חודש', yearly: 'כל שנה' }[e.repeat] : ''].filter(Boolean).join(' · ')}</div></span>
              </button>
            );
          })}
        </div>
      )}
      {bills.length > 0 && <div className="card pad0 list">{bills.map(b => <a key={b.id} className="li tappable" href="#/expenses"><span>💳</span><span className="grow">{b.title}</span><b className="num">{money(b.amount)}</b>{b.paid && <span className="pill ok">שולם</span>}</a>)}</div>}
      {meals.length > 0 && <div className="card pad0 list">{meals.map(m => <a key={m.id} className="li tappable" href={`#/meals?day=${day}`}><span>🍽️</span><span className="grow">{recipes.find(r => r.id === m.recipeId)?.name ?? m.text}</span><span className="s">{{ breakfast: 'בוקר', lunch: 'צהריים', dinner: 'ערב', prep: 'הכנה מראש' }[m.slot]}</span></a>)}</div>}
      {tasks.length > 0 && <div className="card pad0 list">{tasks.map(t => <TaskRow key={t.id} t={t} />)}</div>}
    </div>
  );
}

function EventEditor({ value, onClose, members }: { value: Partial<CalEvent> | null; onClose: () => void; members: ReturnType<typeof useHome>['members'] }) {
  const [e, setE] = useState<Partial<CalEvent> | null>(value);
  useEffect(() => setE(value), [value]);
  if (!value || !e) return null;
  const set = (p: Partial<CalEvent>) => setE({ ...e, ...p });
  const isNew = !value.id;
  const save = async () => {
    if (!e.title?.trim() || !e.date) { toast('צריך שם ותאריך'); return; }
    const data = { type: 'other' as const, repeat: 'none' as const, ...e, title: e.title.trim() };
    if (isNew) await put('event', newId('v'), { ...data, createdAt: Date.now() });
    else { const { id, ...rest } = data; await patch('event', id!, rest); }
    toast('נשמר ביומן');
    onClose();
  };
  return (
    <Sheet open onClose={onClose} title={isNew ? 'אירוע חדש' : 'עריכת אירוע'}>
      <div className="stack">
        <input className="input big" autoFocus={isNew} placeholder="מה קורה?" value={e.title ?? ''} onChange={x => set({ title: x.target.value })} />
        <div className="chips" style={{ flexWrap: 'wrap' }}>{EVENT_TYPES.map(t => <button key={t.id} className={`chip ${e.type === t.id ? 'on' : ''}`} onClick={() => set({ type: t.id, repeat: t.id === 'birthday' || t.id === 'anniversary' ? 'yearly' : e.repeat })}>{t.emoji} {t.name}</button>)}</div>
        <div className="grid2">
          <Field label="תאריך"><input className="input" type="date" value={e.date ?? ''} onChange={x => set({ date: x.target.value })} /></Field>
          <Field label="שעה"><input className="input" type="time" value={e.time ?? ''} onChange={x => set({ time: x.target.value || undefined })} /></Field>
          <Field label="עד תאריך"><input className="input" type="date" value={e.endDate ?? ''} onChange={x => set({ endDate: x.target.value || undefined })} /></Field>
          <Field label="חוזר"><select className="select" value={e.repeat ?? 'none'} onChange={x => set({ repeat: x.target.value as CalEvent['repeat'] })}><option value="none">לא חוזר</option><option value="weekly">כל שבוע</option><option value="monthly">כל חודש</option><option value="yearly">כל שנה</option></select></Field>
        </div>
        <Field label="של מי?"><MemberChips members={members} value={String(e.member ?? 'both')} onChange={v => set({ member: v })} allowBoth /></Field>
        <Field label="תזכורת"><select className="select" value={e.remindMin ?? 60} onChange={x => set({ remindMin: Number(x.target.value) })}><option value={0}>בזמן האירוע / בבוקר</option><option value={30}>חצי שעה לפני</option><option value={60}>שעה לפני</option><option value={180}>3 שעות לפני</option><option value={1440}>יום לפני</option></select></Field>
        <Field label="הערות"><input className="input" value={e.notes ?? ''} onChange={x => set({ notes: x.target.value })} /></Field>
        <button className="btn primary block" onClick={save}>שמירה</button>
        {!isNew && <button className="btn danger block" onClick={async () => { const undo = await del('event', e.id!); toast('נמחק', { label: 'ביטול', run: () => { void undo(); } }); onClose(); }}>מחיקה</button>}
      </div>
    </Sheet>
  );
}

function exportIcs(events: CalEvent[]) {
  const esc = (s: string) => s.replace(/[\\;,]/g, m => '\\' + m).replace(/\n/g, '\\n');
  const d = (day: string) => day.replace(/-/g, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Nadnadav//HE', 'CALSCALE:GREGORIAN'];
  for (const e of events) {
    lines.push('BEGIN:VEVENT', `UID:${e.id}@nadnadav`, `SUMMARY:${esc(e.title)}`);
    if (e.time) {
      const [h, m] = e.time.split(':');
      lines.push(`DTSTART:${d(e.date)}T${h}${m}00`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${d(e.date)}`, `DTEND;VALUE=DATE:${d(addDays(e.endDate ?? e.date, 1))}`);
    }
    if (e.repeat && e.repeat !== 'none') lines.push(`RRULE:FREQ=${e.repeat.toUpperCase()}`);
    if (e.notes) lines.push(`DESCRIPTION:${esc(e.notes)}`);
    if (e.remindMin) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(e.title)}`, `TRIGGER:-PT${e.remindMin}M`, 'END:VALARM');
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'nadnadav.ics';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
