import { useEffect, useState } from 'react';
import { Avatar, Chips, Empty, Field, SectionTitle, Seg, Top } from '../components/ui';
import { useHome } from '../data/hooks';
import { cancelNudge, markNudgesOpened, replyNudge, requestToShop, requestToTask, sendRequest, setRequestStatus } from '../data/actions';
import { QUICK_REPLIES, quickReplyText } from '../../shared/nudges';
import { mutate, useKind } from '../data/store';
import { ago, g, relDay, time } from '../lib/format';
import { localNow } from '../../shared/dates';
import type { HomeRequest, Nudge, RequestStatus } from '../../shared/types';
import type { Route } from '../router';

const TYPES: Record<string, string> = { task: 'מטלות', product: 'מלאי', shop: 'קניות', trip: 'סופר', nudge: 'נדנודים', request: 'בקשות', expense: 'הוצאות', reward: 'פרסים' };

export function Activity() {
  const { members, tz, today } = useHome();
  const all = useKind('activity').sort((a, b) => b.at - a.at);
  const [who, setWho] = useState('all');
  const [type, setType] = useState('all');
  const [day, setDay] = useState('');
  const list = all.filter(a => (who === 'all' || a.by === who) && (type === 'all' || a.type === type) && (!day || localNow(a.at, tz).day === day)).slice(0, 300);
  let lastDay = '';
  return (
    <div className="stack">
      <Top title="יומן פעילות" sub={`${all.length} פעולות`} back="#/more" />
      <Chips value={who} onChange={setWho} options={[{ v: 'all', label: 'כולם' }, ...members.map(m => ({ v: m.id, label: m.name }))]} />
      <Chips value={type} onChange={setType} options={[{ v: 'all', label: 'הכול' }, ...Object.entries(TYPES).map(([v, label]) => ({ v, label }))]} />
      <input className="input" type="date" value={day} onChange={e => setDay(e.target.value)} />
      <div className="card pad0">
        {list.length === 0 && <Empty emoji="🗒️" title="אין פעולות" />}
        {list.map(a => {
          const m = members.find(x => x.id === a.by);
          const d = localNow(a.at, tz).day;
          const head = d !== lastDay ? (lastDay = d) : null;
          return (
            <div key={a.id}>
              {head && <div className="tiny muted" style={{ padding: '10px 14px 0', fontWeight: 600 }}>{relDay(d, today)}</div>}
              <div className="feed-item"><span className="when">{time(a.at)}</span><Avatar m={m} size="sm" /><div className="grow small"><b>{m?.name}</b> {a.text}</div></div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function Notices() {
  const { me, now } = useHome();
  const notices = useKind('notice').filter(n => n.to === me.id).sort((a, b) => b.at - a.at);
  useEffect(() => {
    const unread = notices.filter(n => !n.read);
    if (unread.length) void mutate(unread.map(n => ({ kind: 'notice' as const, id: n.id, type: 'patch' as const, data: { read: true } })));
  }, [notices.length]);
  return (
    <div className="stack">
      <Top title="מרכז התראות" back="#/" />
      <div className="card pad0 list">
        {notices.length === 0 && <Empty emoji="🔔" title="אין התראות עדיין">כל מה שנדנדב שולחת לך יישמר כאן.</Empty>}
        {notices.map(n => (
          <a key={n.id} className="li tappable" href={n.url ?? '#/'} style={{ alignItems: 'flex-start', background: n.read ? undefined : 'var(--surface-2)' }}>
            <div className="grow"><div className="t">{n.title}</div><div className="small pre">{n.body}</div><div className="tiny muted">{ago(n.at, now)}{n.pushed ? '' : ' · לא נשלח לטלפון (שעות שקטות / כבוי)'}</div></div>
          </a>
        ))}
      </div>
    </div>
  );
}

const REQ_IDEAS: [string, string][] = [['תקני חלב בדרך הביתה', 'תקנה חלב בדרך הביתה'], ['תוציאי את הכביסה מהמכונה', 'תוציא את הכביסה מהמכונה'], ['תתקשרי לבעל המקצוע', 'תתקשר לבעל המקצוע'], ['תזמיני לנו קניות', 'תזמין לנו קניות'], ['תעבירי לי את המטלה שלך', 'תעביר לי את המטלה שלך']];

const REQ_STATUS: Record<RequestStatus, { label: string; cls: string }> = {
  sent: { label: 'נשלחה', cls: '' }, read: { label: 'נקראה', cls: '' }, accepted: { label: 'אושרה', cls: 'ok' },
  in_progress: { label: 'בביצוע', cls: 'warn' }, done: { label: 'הושלמה', cls: 'ok' }, declined: { label: 'נדחתה', cls: 'late' }
};

export function Requests({ route }: { route: Route }) {
  const { me, partner, members, now } = useHome();
  const all = useKind('request').sort((a, b) => b.at - a.at);
  const [text, setText] = useState('');
  const inbox = all.filter(r => r.to === me.id);
  const sent = all.filter(r => r.from === me.id);
  useEffect(() => {
    const unread = inbox.filter(r => r.status === 'sent');
    if (unread.length) void mutate(unread.map(r => ({ kind: 'request' as const, id: r.id, type: 'patch' as const, data: { status: 'read', updatedAt: Date.now() } })));
  }, [inbox.length]);
  const Row = ({ r, mine }: { r: HomeRequest; mine: boolean }) => {
    const other = members.find(m => m.id === (mine ? r.to : r.from));
    const st = REQ_STATUS[r.status];
    return (
      <div className="card stack s">
        <div className="row"><Avatar m={other} size="sm" /><span className="grow small muted">{mine ? `ל${other?.name}` : `מ${other?.name}`} · {ago(r.at, now)}</span><span className={`pill ${st.cls}`}>{st.label}</span></div>
        <div>{r.text}</div>
        {!mine && !['done', 'declined'].includes(r.status) && (
          <div className="row wrap s">
            {r.status !== 'accepted' && r.status !== 'in_progress' && <button className="btn xs primary" onClick={() => setRequestStatus(r, 'accepted')}>אישור</button>}
            {r.status !== 'in_progress' && <button className="btn xs soft" onClick={() => setRequestStatus(r, 'in_progress')}>בביצוע</button>}
            <button className="btn xs soft" onClick={() => setRequestStatus(r, 'done')}>הושלם ✓</button>
            <button className="btn xs ghost" onClick={() => setRequestStatus(r, 'declined')}>דחייה</button>
            {!r.convertedTo && <button className="btn xs ghost" onClick={() => requestToTask(r)}>→ למטלה</button>}
            {!r.convertedTo && <button className="btn xs ghost" onClick={() => requestToShop(r)}>→ לקניות</button>}
          </div>
        )}
        {r.convertedTo && <span className="tiny muted">הפכה ל{r.convertedTo.kind === 'task' ? 'מטלה' : 'מוצר ברשימת הקניות'}</span>}
      </div>
    );
  };
  return (
    <div className="stack">
      <Top title="בקשות" sub="קצר ולעניין" back="#/more" />
      {partner && (
        <div className="card stack s">
          <div className="chips">{REQ_IDEAS.map(([f, m]) => { const t = g(partner, f, m); return <button key={m} className="chip" onClick={() => setText(t)}>{t}</button>; })}</div>
          <Field label={`בקשה ל${partner.name}`}>
            <div className="addbar"><input autoFocus={route.q.get('add') === '1'} value={text} onChange={e => setText(e.target.value)} placeholder="מה צריך?" /><button className="btn primary sm" disabled={!text.trim()} onClick={async () => { await sendRequest(partner.id, text.trim()); setText(''); }}>שליחה</button></div>
          </Field>
        </div>
      )}
      <SectionTitle title={`אליי · ${inbox.filter(r => !['done', 'declined'].includes(r.status)).length} פתוחות`} />
      {inbox.length ? inbox.slice(0, 30).map(r => <Row key={r.id} r={r} mine={false} />) : <Empty emoji="📭" title="אין בקשות" />}
      <SectionTitle title="ששלחתי" />
      {sent.length ? sent.slice(0, 30).map(r => <Row key={r.id} r={r} mine />) : <Empty emoji="✉️" title="עוד לא שלחת בקשות" />}
    </div>
  );
}

const STATUS: Record<string, { label: string; cls: string }> = {
  pending: { label: 'נשלח…', cls: '' }, scheduled: { label: '⏰ מתוזמן', cls: 'warn' }, active: { label: '🔁 חוזר', cls: 'warn' },
  sent: { label: 'נשלח', cls: 'ok' }, canceled: { label: 'בוטל', cls: '' }, stopped: { label: 'הסתיים', cls: '' }
};
const STOP: Record<string, string> = { done: 'המטלה בוצעה ✓', bought: 'המוצר נקנה ✓', max: 'הגיע למספר החזרות', gone: 'המטלה/המוצר נמחקו', limit: 'לא נשלח: יותר מדי נדנודים בשעה' };
const fmt = (ts: number) => new Date(ts).toLocaleString('he-IL', { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });

export function Nudges({ route }: { route: Route }) {
  const { me, partner, members, now } = useHome();
  const all = useKind('nudge').sort((a, b) => b.at - a.at);
  const tasks = useKind('task');
  const products = useKind('product');
  const focus = route.q.get('id');
  const [tab, setTab] = useState<'received' | 'sent' | 'upcoming'>(route.q.get('tab') === 'upcoming' ? 'upcoming' : focus && all.find(n => n.id === focus)?.from === me.id ? 'sent' : 'received');
  const [reply, setReply] = useState<Record<string, string>>({});
  const live = (n: Nudge) => ['pending', 'scheduled', 'active'].includes(n.status ?? '');
  const received = all.filter(n => n.to === me.id && (!n.status || (n.sentCount ?? 0) > 0));
  const sent = all.filter(n => n.from === me.id);
  const upcoming = all.filter(n => n.from === me.id && live(n));
  useEffect(() => { void markNudgesOpened(received.filter(n => !n.openedAt).map(n => n.id)); }, [received.length]);
  const list = tab === 'received' ? received : tab === 'sent' ? sent : upcoming;
  return (
    <div className="stack">
      <Top title="נדנודים" sub="היסטוריה, תגובות ומתוזמנים" back="#/more" />
      {partner && <a className="btn primary block" href="#/launch">🚀 שגר נדנוד ל{partner.name}</a>}
      <Seg value={tab} onChange={setTab} options={[{ v: 'received', label: `קיבלתי · ${received.length}` }, { v: 'sent', label: `שלחתי · ${sent.length}` }, { v: 'upcoming', label: `מתוזמנים · ${upcoming.length}` }]} />
      {list.length === 0 && <Empty emoji="👉" title={tab === 'upcoming' ? 'אין נדנודים מתוזמנים' : 'עוד אין נדנודים'} />}
      {list.slice(0, 80).map(n => {
        const mine = n.from === me.id;
        const other = members.find(m => m.id === (mine ? n.to : n.from));
        const st = STATUS[n.status ?? 'sent'];
        const task = tasks.find(t => t.id === n.taskId), product = products.find(p => p.id === n.productId);
        return (
          <div key={n.id} className="card stack s" style={focus === n.id ? { borderColor: 'var(--ink)' } : undefined}>
            <div className="row"><Avatar m={other} size="sm" /><span className="grow small muted">{mine ? `ל${other?.name}` : `מ${other?.name}`} · {ago(n.at, now)}</span><span className={`pill ${st.cls}`}>{st.label}</span></div>
            {n.title && <b>{n.title}</b>}
            <div>{n.text}</div>
            {(task || product) && <div className="row s"><span className="pill">{task ? `${task.emoji ?? '✅'} ${task.title}` : `${product!.emoji ?? '📦'} ${product!.name}`}</span>{n.repeat && <span className="pill">🔁 {n.repeat.everyMin >= 1440 ? 'פעם ביום' : `כל ${n.repeat.everyMin / 60} ש׳`} · עד {n.repeat.max}</span>}</div>}
            {mine && (
              <div className="tiny muted" style={{ display: 'grid', gap: 2 }}>
                {n.status === 'scheduled' && <span>⏰ יישלח {fmt(n.sendAt ?? n.at)}</span>}
                {n.status === 'active' && n.nextAt && <span>🔁 נשלח {n.sentCount} פעמים · הבא {fmt(n.nextAt)}</span>}
                {n.status === 'pending' && n.nextAt && <span>⏳ ממתין לסוף השעות השקטות ({fmt(n.nextAt)})</span>}
                {n.status === 'stopped' && n.stopReason && <span>{STOP[n.stopReason]}</span>}
                {(n.sentCount ?? 0) > 0 || !n.status ? <span>{n.pushed || !n.status ? '📱 הגיע לטלפון' : `📵 לא הגיע לטלפון: אצל ${other?.name ?? ''} ההתראות עוד לא הופעלו או כבויות (נשמר באפליקציה)`}{n.lastSentAt ? ` · ${time(n.lastSentAt)}` : ''}</span> : null}
                {(n.sentCount ?? 0) > 0 && <span>{n.openedAt ? `👀 נפתח ${time(n.openedAt)} ${n.openedVia === 'push' ? '(מההתראה)' : '(באפליקציה)'}` : '• טרם נפתח'}</span>}
              </div>
            )}
            {n.reply && <div className="banner small">↩ {n.reply}{n.plannedAt ? ` · מתוכנן: ${fmt(n.plannedAt)}` : ''}</div>}
            {mine && live(n) && <button className="btn xs danger" style={{ justifySelf: 'start' }} onClick={() => cancelNudge(n)}>ביטול הנדנוד</button>}
            {!mine && !n.reply && (
              <div className="stack s">
                <div className="row wrap s">
                  {QUICK_REPLIES.filter(q => q.key !== 'done' || n.taskId).map(q => <button key={q.key} className="btn xs soft" onClick={() => replyNudge(n, q.key)}>{quickReplyText(q.key, me, other ?? me)}</button>)}
                </div>
                <div className="addbar"><input placeholder="תשובה משלך…" value={reply[n.id] ?? ''} onChange={e => setReply({ ...reply, [n.id]: e.target.value })} /><button className="btn sm primary" disabled={!reply[n.id]?.trim()} onClick={() => replyNudge(n, 'custom', reply[n.id])}>שליחה</button></div>
                <label className="row s small muted">מתי {g(me, 'תבצעי', 'תבצע')}? <input className="input" style={{ flex: 1 }} type="datetime-local" onChange={e => e.target.value && replyNudge(n, 'custom', `מתוכנן ל-${fmt(new Date(e.target.value).getTime())}`, new Date(e.target.value).getTime())} /></label>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
