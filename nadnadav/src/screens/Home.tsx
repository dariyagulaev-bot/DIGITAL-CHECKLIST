import { useMemo, useState, type ReactNode } from 'react';
import { Icon } from '../components/Icon';
import { Logo } from '../components/Logo';
import { Avatar, Chips, Empty, SectionTitle, Seg, Sheet } from '../components/ui';
import { Donut } from '../components/Charts';
import { TaskRow } from '../components/TaskBits';
import { useHome } from '../data/hooks';
import { useKind } from '../data/store';
import { openSheet } from '../lib/bus';
import { ago, g, greeting, longDate, money, relDay, minutesLabel } from '../lib/format';
import { compliance, previousRange, rangeFor, split, type RangeKey, type SplitMode } from '../../shared/stats';
import { standingLine, standingNow } from '../../shared/summary';
import { seeded } from '../../shared/tease';
import { responsibleFor } from '../../shared/tasks';
import { occurrenceOn } from '../../shared/notify';
import { addDays, localNow } from '../../shared/dates';
import { eventType } from '../../shared/catalog';

export const HOME_CARDS: { id: string; name: string }[] = [
  { id: 'donut', name: 'מי באמת מחזיק את הבית' },
  { id: 'quick', name: 'פעולות מהירות' },
  { id: 'mine', name: 'המטלות שלי להיום' },
  { id: 'partner', name: 'המטלות של בן/בת הזוג' },
  { id: 'late', name: 'מטלות באיחור' },
  { id: 'tiles', name: 'קניות, חסרים ותשלומים' },
  { id: 'upcoming', name: 'תשלומים ואירועים קרובים' },
  { id: 'feed', name: 'מה קרה בבית' }
];

export function Home() {
  const ctx = useHome();
  const { me, partner, today, now, weekStart, tz, members } = ctx;
  const tasks = useKind('task').filter(t => !t.archived);
  const products = useKind('product');
  const shop = useKind('shop');
  const expenses = useKind('expense');
  const events = useKind('event');
  const activity = useKind('activity');
  const notices = useKind('notice');
  const prefs = useKind('prefs').find(p => p.id === me.id);
  const unread = notices.filter(n => n.to === me.id && !n.read).length;
  const hour = Number(localNow(now, tz).time.slice(0, 2));

  const respOf = (t: (typeof tasks)[number]) => responsibleFor(t, t.due, weekStart);
  const dueNow = tasks.filter(t => t.due && t.due <= today);
  const mine = dueNow.filter(t => t.due === today && (respOf(t) === me.id || respOf(t) === undefined));
  const theirs = partner ? dueNow.filter(t => t.due === today && respOf(t) === partner.id) : [];
  const late = dueNow.filter(t => t.due! < today).sort((a, b) => a.due!.localeCompare(b.due!));
  const missing = products.filter(p => p.status === 'out' || p.status === 'low');
  const openShop = shop.filter(s => !s.bought);
  const bills = expenses.filter(e => !e.paid && e.dueDate && e.dueDate <= addDays(today, 10)).sort((a, b) => a.dueDate!.localeCompare(b.dueDate!));
  const upcoming = [...Array(7)].flatMap((_, i) => { const d = addDays(today, i); return events.filter(e => occurrenceOn(e, d)).map(e => ({ e, d })); }).slice(0, 4);

  const order = [...(prefs?.homeOrder ?? []), ...HOME_CARDS.map(c => c.id)].filter((v, i, a) => a.indexOf(v) === i && HOME_CARDS.some(c => c.id === v));
  const hidden = new Set(prefs?.homeHidden ?? []);

  const cards: Record<string, ReactNode> = {
    donut: <DonutCard key="donut" />,
    quick: (
      <div key="quick" className="quick">
        <button onClick={() => openSheet({ kind: 'addMissing' })}><span className="ic">🥚</span>משהו נגמר</button>
        <button onClick={() => openSheet({ kind: 'editTask' })}><span className="ic"><Icon name="plus" /></span>מטלה חדשה</button>
        <button className="nudge" onClick={() => openSheet({ kind: 'nudge' })}><span className="ic"><Icon name="poke" /></span>{partner ? `לנדנד ל${partner.name}` : 'נדנוד'}</button>
      </div>
    ),
    mine: (
      <section key="mine">
        <SectionTitle title={`המטלות ${g(me, 'שלך', 'שלך')} להיום`} action={<a href="#/tasks">הכול</a>} />
        <div className="card pad0 list">
          {mine.length ? mine.map(t => <TaskRow key={t.id} t={t} showWho={false} />) : <Empty emoji="🌿" title="אין מטלות להיום">{late.some(t => respOf(t) === me.id) ? 'אבל יש כמה באיחור 👇' : 'יום חופשי. או הזדמנות לצבור נקודות.'}</Empty>}
        </div>
      </section>
    ),
    partner: partner ? (
      <section key="partner">
        <SectionTitle title={`המטלות של ${partner.name} להיום`} action={theirs.length ? <button onClick={() => openSheet({ kind: 'nudge', to: partner.id })}>נדנוד 👉</button> : undefined} />
        <div className="card pad0 list">
          {theirs.length ? theirs.map(t => <TaskRow key={t.id} t={t} showWho={false} />) : <Empty emoji="☕" title={`ל${partner.name} אין מטלות להיום`} />}
        </div>
      </section>
    ) : null,
    late: late.length ? (
      <section key="late">
        <SectionTitle title={`באיחור · ${late.length}`} action={<a href="#/since">כמה זמן עבר?</a>} />
        <div className="card pad0 list">{late.slice(0, 6).map(t => <TaskRow key={t.id} t={t} />)}</div>
      </section>
    ) : null,
    tiles: (
      <div key="tiles" className="stat-tiles">
        <a className="tile" href="#/shop"><span className="v num">{openShop.length}</span><span className="k">ברשימת הקניות</span></a>
        <a className={`tile ${missing.length ? 'late' : ''}`} href="#/inventory?filter=missing"><span className="v num">{missing.length}</span><span className="k">חסרים בבית</span></a>
        <a className={`tile ${late.length ? 'late' : ''}`} href="#/tasks"><span className="v num">{late.length}</span><span className="k">באיחור</span></a>
      </div>
    ),
    upcoming: bills.length || upcoming.length ? (
      <section key="upcoming">
        <SectionTitle title="בקרוב" action={<a href="#/calendar">לוח שנה</a>} />
        <div className="card pad0 list">
          {bills.slice(0, 3).map(b => (
            <a key={b.id} className="li tappable" href="#/expenses"><span style={{ fontSize: 20 }}>💳</span><span className="grow"><div className="t">{b.title}</div><div className="s">{b.dueDate! < today ? 'עבר מועד התשלום' : relDay(b.dueDate!, today)}</div></span><b className="num">{money(b.amount)}</b></a>
          ))}
          {upcoming.map(({ e, d }) => (
            <a key={e.id + d} className="li tappable" href={`#/calendar?day=${d}`}><span style={{ fontSize: 20 }}>{eventType(e.type).emoji}</span><span className="grow"><div className="t">{e.title}</div><div className="s">{relDay(d, today)}{e.time ? ` · ${e.time}` : ''}</div></span></a>
          ))}
        </div>
      </section>
    ) : null,
    feed: (
      <section key="feed">
        <SectionTitle title="מה קרה בבית" action={<a href="#/activity">יומן מלא</a>} />
        <div className="card pad0 list">
          {activity.length ? [...activity].sort((a, b) => b.at - a.at).slice(0, 5).map(a => {
            const m = members.find(x => x.id === a.by);
            return <div key={a.id} className="feed-item"><Avatar m={m} size="sm" /><div className="grow small"><b>{m?.name}</b> {a.text}</div><span className="when">{ago(a.at, now)}</span></div>;
          }) : <Empty emoji="🏡" title="עוד לא קרה כלום">כל פעולה בבית תופיע כאן, עם שם ושעה.</Empty>}
        </div>
      </section>
    )
  };

  return (
    <div className="stack reveal">
      <div className="hero-head">
        <a className="logo grow" href="#/"><Logo size={42} eager /><span className="word">נדנדב</span></a>
        <button className="icon-btn" onClick={() => openSheet({ kind: 'search' })} aria-label="חיפוש"><Icon name="search" size={20} /></button>
        <a className="icon-btn" href="#/notices" aria-label="התראות"><Icon name="bell" size={20} />{unread > 0 && <span className="badge-dot">{unread > 9 ? '9+' : unread}</span>}</a>
        <a href="#/settings" aria-label="פרופיל"><Avatar m={me} /></a>
      </div>
      <div className="greet">
        <h1 className="hello">{greeting(hour, me.gender)}, {me.name}</h1>
        <div className="date">{longDate(today)}{me.mode !== 'normal' ? ` · ${{ vacation: 'מצב חופשה 🏖️', sick: 'מצב מחלה 🤒', busy: 'מצב עומס 🔥', normal: '' }[me.mode]}` : ''}</div>
      </div>
      {order.filter(id => !hidden.has(id)).map(id => cards[id])}
      <div className="row" style={{ justifyContent: 'center', marginTop: 6 }}><a className="btn ghost sm" href="#/settings?section=home">התאמת מסך הבית</a></div>
    </div>
  );
}

function DonutCard() {
  const { me, members, today, weekStart } = useHome();
  const done = useKind('done');
  const tasks = useKind('task');
  const overrides = useKind('phrase');
  const [rk, setRk] = useState<RangeKey>('week');
  const [mode, setMode] = useState<SplitMode>('count');
  const [custom, setCustom] = useState({ from: addDays(today, -30), to: today });
  const [sel, setSel] = useState<string | null>(null);
  const ids = members.map(m => m.id);
  const range = rangeFor(rk, today, weekStart, custom);
  const s = useMemo(() => split(done, ids, range, mode), [done, ids.join(), range.from, range.to, mode]);
  const prev = useMemo(() => split(done, ids, previousRange(rk, range, weekStart), mode), [done, ids.join(), range.from, range.to, mode, rk]);
  const st = useMemo(() => standingNow(done, members, today, weekStart), [done, members, today, weekStart]);
  const line = useMemo(() => standingLine(st, me, members, { overrides, rand: seeded(today + me.id + st.scenario) }), [st, me, members, overrides, today]);
  const comp = members.map(m => ({ m, c: compliance(m.id, done, tasks, range, today, weekStart) }));
  const unit = mode === 'count' ? 'מטלות' : mode === 'time' ? 'שעות' : 'נק׳ מאמץ';
  const centerVal = mode === 'count' ? s.totalCount : mode === 'time' ? Math.round(s.totalValue / 6) / 10 : Math.round(s.totalValue);
  const selected = s.members.find(m => m.id === sel);

  return (
    <section className="card donut-card">
      <div className="card-title">
        <h3>מי באמת מחזיק את הבית?</h3>
        <a className="hint" href="#/stats">היסטוריה ←</a>
      </div>
      <Chips value={rk} onChange={setRk} options={[{ v: 'today', label: 'היום' }, { v: 'week', label: 'השבוע' }, { v: 'month', label: 'החודש' }, { v: 'year', label: 'השנה' }, { v: 'custom', label: 'טווח' }]} />
      {rk === 'custom' && (
        <div className="grid2" style={{ marginTop: 8 }}>
          <input className="input" type="date" value={custom.from} onChange={e => setCustom({ ...custom, from: e.target.value })} />
          <input className="input" type="date" value={custom.to} onChange={e => setCustom({ ...custom, to: e.target.value })} />
        </div>
      )}
      {s.empty ? (
        <Empty emoji="🫧" title="עוד אין מטלות שבוצעו בטווח הזה">הגרף יתמלא ברגע שמישהו יסמן ״בוצע״. בלי אחוזים מומצאים.</Empty>
      ) : (
        <>
          <Donut
            segments={s.members.map(m => ({ id: m.id, value: m.value, color: members.find(x => x.id === m.id)!.color }))}
            center={centerVal}
            label={mode === 'count' ? 'מטלות בוצעו' : mode === 'time' ? 'שעות בבית' : 'נקודות מאמץ'}
            selected={sel ?? undefined}
            onSelect={id => setSel(sel === id ? null : id)}
          />
          <div className="legend">
            {s.members.map(m => {
              const mm = members.find(x => x.id === m.id)!;
              const p = prev.members.find(x => x.id === m.id);
              const delta = !prev.empty && p ? m.pct - p.pct : null;
              return (
                <button key={m.id} onClick={() => setSel(m.id)} style={{ borderColor: sel === m.id ? mm.color : undefined }}>
                  <span className="who"><span className="dot" style={{ background: mm.color }} />{mm.name}</span>
                  <span className="pct num" style={{ color: mm.color }}>{m.pct}%</span>
                  <span className="meta">{m.count} מטלות · {minutesLabel(m.minutes)}{delta !== null && delta !== 0 ? ` · ${delta > 0 ? '▲' : '▼'}${Math.abs(delta)}` : ''}</span>
                </button>
              );
            })}
          </div>
        </>
      )}
      <div style={{ marginTop: 12 }}>
        <Seg value={mode} onChange={setMode} options={[{ v: 'count', label: 'לפי כמות' }, { v: 'time', label: 'לפי זמן' }, { v: 'effort', label: 'לפי מאמץ' }]} />
      </div>
      <div className="row wrap s" style={{ marginTop: 10 }}>
        {comp.map(({ m, c }) => (
          <span key={m.id} className="pill" style={{ background: 'var(--surface-2)' }}>
            עמידה במטלות של {m.name}: <b className="num" style={{ color: c.pct === null ? undefined : c.pct >= 80 ? 'var(--ok)' : c.pct >= 50 ? 'var(--warn)' : 'var(--late)' }}>{c.pct === null ? '—' : `${c.pct}%`}</b>
          </span>
        ))}
      </div>
      <div className="quip">
        <span className="q">״</span>
        <span>{line?.text ?? (s.empty ? `השבוע רק מתחיל. מי ${g(me, 'פותחת', 'פותח')}?` : 'עוד מוקדם לשפוט. ממשיכים 💪')}</span>
      </div>
      <Sheet open={!!selected} onClose={() => setSel(null)} title={selected ? `${members.find(x => x.id === selected.id)?.name} · ${selected.count} מטלות` : ''}>
        {selected && (
          <div className="card pad0 list">
            {selected.items.length ? selected.items.map(c => (
              <div key={c.id} className="li">
                <span style={{ fontSize: 20 }}>{c.emoji ?? '✅'}</span>
                <span className="grow"><div className="t">{c.title}</div><div className="s">{relDay(c.day, today)} · {minutesLabel(c.minutes)}{c.responsible && c.responsible !== c.by ? ` · במקום ${members.find(x => x.id === c.responsible)?.name}` : ''}{c.late ? ' · באיחור' : ''}</div></span>
                <span className="s num">{mode === 'effort' ? `${c.weight}` : `+${c.points}`}</span>
              </div>
            )) : <Empty title="אין מטלות בטווח" />}
          </div>
        )}
        <p className="muted tiny" style={{ marginTop: 10 }}>יחידה: {unit}</p>
      </Sheet>
    </section>
  );
}
