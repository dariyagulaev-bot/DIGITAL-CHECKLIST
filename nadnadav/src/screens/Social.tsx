import { useEffect, useState } from 'react';
import { Avatar, Chips, Empty, Field, SectionTitle, Top } from '../components/ui';
import { useHome } from '../data/hooks';
import { replyNudge, requestToShop, requestToTask, sendRequest, setRequestStatus } from '../data/actions';
import { mutate, useKind } from '../data/store';
import { openSheet } from '../lib/bus';
import { ago, g, relDay, time } from '../lib/format';
import { localNow } from '../../shared/dates';
import type { HomeRequest, RequestStatus } from '../../shared/types';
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

export function Nudges({ route }: { route: Route }) {
  const { me, partner, members, now, today } = useHome();
  const all = useKind('nudge').sort((a, b) => b.at - a.at);
  const focus = route.q.get('id');
  const [reply, setReply] = useState<Record<string, string>>({});
  return (
    <div className="stack">
      <Top title="נדנודים" back="#/more" />
      {partner && <button className="btn primary block" onClick={() => openSheet({ kind: 'nudge', to: partner.id })}>נדנוד חדש ל{partner.name} 👉</button>}
      {all.length === 0 && <Empty emoji="👉" title="עוד אין נדנודים" />}
      {all.slice(0, 60).map(n => {
        const mine = n.from === me.id;
        const other = members.find(m => m.id === (mine ? n.to : n.from));
        return (
          <div key={n.id} className="card stack s" style={focus === n.id ? { borderColor: 'var(--ink)' } : undefined}>
            <div className="row"><Avatar m={mine ? me : other} size="sm" /><span className="grow small muted">{mine ? `נשלח ל${other?.name}` : `מ${other?.name}`} · {ago(n.at, now)}</span></div>
            <div>{n.text}</div>
            {n.reply && <div className="banner small">↩ {n.reply}{n.plannedAt ? ` · מתוכנן: ${relDay(localNow(n.plannedAt, 'Asia/Jerusalem').day, today)} ${time(n.plannedAt)}` : ''}</div>}
            {!mine && !n.reply && (
              <div className="stack s">
                <div className="row wrap s">
                  {['על זה! 👍', 'היום בערב', 'מחר', 'כבר עשיתי ✓'].map(t => <button key={t} className="btn xs soft" onClick={() => replyNudge(n.id, t, t === 'היום בערב' ? new Date(new Date().setHours(19, 0, 0, 0)).getTime() : t === 'מחר' ? new Date(new Date().setHours(24 + 18, 0, 0, 0)).getTime() : undefined)}>{t}</button>)}
                </div>
                <div className="addbar"><input placeholder="תשובה…" value={reply[n.id] ?? ''} onChange={e => setReply({ ...reply, [n.id]: e.target.value })} /><button className="btn sm primary" disabled={!reply[n.id]?.trim()} onClick={() => replyNudge(n.id, reply[n.id].trim())}>שליחה</button></div>
                <input className="input" type="datetime-local" aria-label="מועד מתוכנן" onChange={e => e.target.value && replyNudge(n.id, `מתוכנן ל-${e.target.value.replace('T', ' ')}`, new Date(e.target.value).getTime())} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
