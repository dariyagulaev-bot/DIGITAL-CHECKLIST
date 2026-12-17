import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../components/Icon';
import { Avatar, Chips, Empty, SectionTitle, Seg, Top } from '../components/ui';
import { TaskRow } from '../components/TaskBits';
import { useHome } from '../data/hooks';
import { approveDone } from '../data/actions';
import { useKind } from '../data/store';
import { openSheet } from '../lib/bus';
import { daysWord, g } from '../lib/format';
import { TASK_CATS, taskCat } from '../../shared/catalog';
import { dueState, responsibleFor, sinceState } from '../../shared/tasks';
import { addDays, diffDays } from '../../shared/dates';
import type { Task } from '../../shared/types';
import type { Route } from '../router';

export function Tasks({ route }: { route: Route }) {
  const { me, partner, members, byId, today, weekStart } = useHome();
  const all = useKind('task').filter(t => !t.archived);
  const done = useKind('done');
  const [tab, setTab] = useState<'today' | 'week' | 'all' | 'approve'>(route.q.get('tab') === 'approve' ? 'approve' : 'today');
  const [who, setWho] = useState<string>('all');
  const [cat, setCat] = useState('all');
  const id = route.q.get('id');
  useEffect(() => { if (id) openSheet({ kind: 'task', id }); }, [id]);

  const resp = (t: Task) => responsibleFor(t, t.due, weekStart);
  const byWho = (t: Task) => who === 'all' || resp(t) === who || (who === 'both' && t.assignee === 'both');
  const filtered = all.filter(byWho).filter(t => cat === 'all' || t.category === cat);
  const late = filtered.filter(t => t.due && t.due < today).sort((a, b) => a.due!.localeCompare(b.due!));
  const todayList = filtered.filter(t => t.due === today);
  const weekEnd = addDays(today, 7);
  const upcoming = filtered.filter(t => t.due && t.due > today && t.due <= weekEnd).sort((a, b) => a.due!.localeCompare(b.due!));
  const pending = done.filter(d => d.approved === false && d.by !== me.id);
  const transfers = all.filter(t => t.status === 'transfer_requested' && t.transferTo === me.id);
  const doneToday = done.filter(d => d.day === today).sort((a, b) => b.at - a.at);

  return (
    <div className="stack">
      <Top title="מטלות" sub={`${late.length ? `${late.length} באיחור · ` : ''}${todayList.length} להיום`}>
        <a className="icon-btn" href="#/since" aria-label="כמה זמן עבר"><Icon name="hourglass" size={20} /></a>
        <button className="icon-btn" onClick={() => openSheet({ kind: 'editTask' })} aria-label="מטלה חדשה"><Icon name="plus" size={20} /></button>
      </Top>
      <Seg value={tab} onChange={setTab} options={[{ v: 'today', label: 'היום' }, { v: 'week', label: 'השבוע' }, { v: 'all', label: 'כל המטלות' }, ...(pending.length ? [{ v: 'approve' as const, label: `לאישור · ${pending.length}` }] : [])]} />
      <Chips value={who} onChange={setWho} options={[{ v: 'all', label: 'כולם' }, ...members.map(m => ({ v: m.id, label: m.id === me.id ? `שלי` : m.name })), { v: 'both', label: 'משותפות' }]} />
      {tab === 'all' && <Chips value={cat} onChange={setCat} options={[{ v: 'all', label: 'כל הקטגוריות' }, ...TASK_CATS.map(c => ({ v: c.id, label: `${c.emoji} ${c.name}` }))]} />}

      {transfers.map(t => (
        <button key={t.id} className="banner warn" style={{ border: 0, textAlign: 'right' }} onClick={() => openSheet({ kind: 'task', id: t.id })}>
          <Icon name="swap" size={18} /><span className="grow">{byId(t.statusBy)?.name} {g(byId(t.statusBy), 'מבקשת', 'מבקש')} להעביר אלייך: <b>{t.title}</b></span><span className="small">לטיפול</span>
        </button>
      ))}

      {tab === 'today' && (
        <>
          {late.length > 0 && <><SectionTitle title={`באיחור · ${late.length}`} /><div className="card pad0 list">{late.map(t => <TaskRow key={t.id} t={t} />)}</div></>}
          <SectionTitle title="היום" />
          <div className="card pad0 list">{todayList.length ? todayList.map(t => <TaskRow key={t.id} t={t} />) : <Empty emoji="🌤️" title="אין מטלות להיום">{upcoming[0] ? `הבאה: ${upcoming[0].title}` : 'אפשר להוסיף מטלות מהספרייה ב-+'}</Empty>}</div>
          {doneToday.length > 0 && (
            <>
              <SectionTitle title={`בוצעו היום · ${doneToday.length}`} />
              <div className="card pad0 list">
                {doneToday.map(d => <div key={d.id} className="task done"><Avatar m={members.find(m => m.id === d.by)} size="sm" /><div className="body"><div className="title">{d.title}</div><div className="meta">+{d.points} נק׳{d.responsible && d.responsible !== d.by ? ` · במקום ${members.find(m => m.id === d.responsible)?.name}` : ''}</div></div><span className="emoji">{d.emoji ?? '✅'}</span></div>)}
              </div>
            </>
          )}
        </>
      )}

      {tab === 'week' && (
        <>
          {late.length > 0 && <><SectionTitle title={`באיחור · ${late.length}`} /><div className="card pad0 list">{late.map(t => <TaskRow key={t.id} t={t} />)}</div></>}
          {[...Array(8)].map((_, i) => {
            const d = addDays(today, i);
            const list = filtered.filter(t => t.due === d);
            if (!list.length) return null;
            return <div key={d}><SectionTitle title={i === 0 ? 'היום' : i === 1 ? 'מחר' : new Date(d).toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'numeric' })} /><div className="card pad0 list">{list.map(t => <TaskRow key={t.id} t={t} />)}</div></div>;
          })}
          {!late.length && !upcoming.length && !todayList.length && <Empty emoji="🗓️" title="שבוע פנוי" />}
        </>
      )}

      {tab === 'all' && (
        <div className="card pad0 list">
          {filtered.length ? [...filtered].sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999')).map(t => <TaskRow key={t.id} t={t} />) : <Empty emoji="🧹" title="אין מטלות">לחצו + כדי לבחור מתוך ספריית המטלות המוכנות</Empty>}
        </div>
      )}

      {tab === 'approve' && (
        <div className="card pad0 list">
          {pending.map(d => (
            <div key={d.id} className="task">
              <Avatar m={members.find(m => m.id === d.by)} size="sm" />
              <div className="body"><div className="title">{d.title}</div><div className="meta">{byId(d.by)?.name} {g(byId(d.by), 'סימנה', 'סימן')} שבוצע</div></div>
              <button className="btn sm primary" onClick={() => approveDone(d.id, true)}>אישור</button>
              <button className="btn sm ghost" onClick={() => approveDone(d.id, false)}>לא בוצע</button>
            </div>
          ))}
        </div>
      )}

      {partner && <button className="btn soft block" onClick={() => openSheet({ kind: 'nudge', to: partner.id })}><Icon name="poke" size={18} /> לנדנד ל{partner.name}</button>}
      <BalanceHint tasks={all} />
    </div>
  );
}

/** Automatic suggestion to balance the load (based on weekly weight of assigned tasks). */
function BalanceHint({ tasks }: { tasks: Task[] }) {
  const { members, me } = useHome();
  const load = useMemo(() => {
    const m: Record<string, number> = {};
    for (const t of tasks) {
      if (!t.due || t.recurrence.type === 'once') continue;
      const perWeek = 7 / Math.max(1, ({ daily: 1, everyNDays: t.recurrence.n ?? 2, weekly: 7 / Math.max(1, t.recurrence.weekdays?.length ?? 1), biweekly: 14, monthly: 30, quarterly: 91, yearly: 365, custom: 7, once: 999 } as Record<string, number>)[t.recurrence.type]);
      const w = t.effort * (1 + t.durationMin / 15) * perWeek;
      if (t.assignee === 'both' || t.assignee === 'rotate') members.forEach(x => (m[x.id] = (m[x.id] ?? 0) + w / members.length));
      else m[t.assignee] = (m[t.assignee] ?? 0) + w;
    }
    return m;
  }, [tasks, members]);
  if (members.length < 2) return null;
  const total = members.reduce((a, x) => a + (load[x.id] ?? 0), 0);
  if (total < 5) return null;
  const shares = members.map(x => ({ x, p: Math.round(((load[x.id] ?? 0) / total) * 100) })).sort((a, b) => b.p - a.p);
  if (shares[0].p - shares[1].p < 20) return null;
  const heavy = shares[0].x, light = shares[1].x;
  const candidate = tasks.filter(t => t.assignee === heavy.id && t.recurrence.type !== 'once').sort((a, b) => b.effort * b.durationMin - a.effort * a.durationMin)[1];
  return (
    <div className="card stack s">
      <div className="row"><span style={{ fontSize: 22 }}>⚖️</span><b className="grow">הצעה לאיזון</b><span className="pill">{shares.map(s => `${s.x.name} ${s.p}%`).join(' · ')}</span></div>
      <div className="small">לפי המטלות הקבועות, על {heavy.name} {heavy.id === me.id ? 'יש' : 'מוטל'} יותר עומס. {candidate ? <>אפשר להעביר את <b>{candidate.title}</b> ל{light.name}, או להפוך אותה למתחלפת.</> : null}</div>
      {candidate && <button className="btn sm soft" onClick={() => openSheet({ kind: 'editTask', id: candidate.id })}>עריכת {candidate.title}</button>}
    </div>
  );
}

/** How long since each task was last done. */
export function Since() {
  const { members, today, weekStart } = useHome();
  const tasks = useKind('task').filter(t => !t.archived && t.recurrence.type !== 'once');
  const [sort, setSort] = useState<'days' | 'who' | 'cat' | 'urgent'>('days');
  const rows = tasks.map(t => {
    const s = sinceState(t, today);
    const days = t.lastDoneDay ? diffDays(t.lastDoneDay, today) : null;
    const ds = dueState(t, today);
    return { t, color: s.color, days, late: ds.state === 'late' ? ds.days : 0, resp: responsibleFor(t, t.due, weekStart) };
  });
  const sorted = [...rows].sort((a, b) => {
    if (sort === 'who') return String(a.resp ?? 'z').localeCompare(String(b.resp ?? 'z'));
    if (sort === 'cat') return a.t.category.localeCompare(b.t.category);
    if (sort === 'urgent') return b.late - a.late || b.t.importance - a.t.importance;
    return (b.days ?? 9999) - (a.days ?? 9999);
  });
  return (
    <div className="stack">
      <Top title="כמה זמן עבר?" sub="מאז הביצוע האחרון של כל מטלה" back="#/tasks" />
      <Seg value={sort} onChange={setSort} options={[{ v: 'days', label: 'זמן' }, { v: 'urgent', label: 'דחיפות' }, { v: 'who', label: 'אחראי' }, { v: 'cat', label: 'קטגוריה' }]} />
      <div className="row s wrap small muted"><span><i className="bg-green" style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 4 }} /> בזמן</span><span><i className="bg-orange" style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 4 }} /> מתקרב</span><span><i className="bg-red" style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 4 }} /> באיחור</span><span><i className="bg-gray" style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 4 }} /> טרם בוצע</span></div>
      <div className="card pad0 list">
        {sorted.length ? sorted.map(({ t, color, days, resp, late }) => {
          const m = members.find(x => x.id === resp);
          return (
            <button key={t.id} className="since tappable" style={{ border: 0, background: 'none', width: '100%', textAlign: 'right' }} onClick={() => openSheet({ kind: 'task', id: t.id })}>
              <div className={`days c-${color}`}>{days === null ? '—' : days}<small>{days === null ? 'טרם בוצע' : days === 1 ? 'יום' : 'ימים'}</small></div>
              <div style={{ minWidth: 0 }}>
                <div className="bold ellipsis">{t.emoji ?? taskCat(t.category).emoji} {t.title}</div>
                <div className="tiny muted">{m?.name ?? (t.assignee === 'both' ? 'שנינו' : 'מתחלף')}{late ? ` · ${daysWord(late)} באיחור` : ''}{t.lastDoneBy ? ` · אחרון: ${members.find(x => x.id === t.lastDoneBy)?.name}` : ''}</div>
              </div>
              <i className={`bg-${color}`} style={{ width: 10, height: 10, borderRadius: 5 }} />
            </button>
          );
        }) : <Empty emoji="⏳" title="אין מטלות חוזרות עדיין" />}
      </div>
      <p className="muted tiny center">נדנדב זוכרת בשבילכם, כדי שאף אחד לא יצטרך.</p>
    </div>
  );
}
