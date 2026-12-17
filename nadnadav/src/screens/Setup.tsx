import { useState } from 'react';
import { Mark } from '../components/Icon';
import { Field } from '../components/ui';
import { DEFAULT_SERVER, randomToken, setSession, sha256 } from '../data/session';
import { mutate, type Change } from '../data/store';
import { restartSync } from '../data/sync';
import { go, toast, type Route } from '../router';
import { STARTER_PRODUCTS } from '../../shared/catalog';
import { deviceTz } from '../../shared/dates';
import type { Gender, Member } from '../../shared/types';

/** First run: create the household (first phone) or join it (second phone, from the invite link). */

export function defaultMember(id: string, name: string, gender: Gender, color: string): Member {
  return {
    id, name, gender, color, nagLevel: 3, quietFrom: '22:30', quietTo: '07:30', maxPerDay: 6, remindAt: '09:00', nagAt: '18:00',
    notify: { tasks: true, shopping: true, payments: true, summaries: true, nudges: true, events: true },
    mode: 'normal', createdAt: Date.now(), tz: deviceTz()
  };
}

const isIosBrowser = () => /iphone|ipad|ipod/i.test(navigator.userAgent) && !matchMedia('(display-mode: standalone)').matches && !(navigator as Navigator & { standalone?: boolean }).standalone;

function InstallHint() {
  if (!isIosBrowser()) return null;
  return <div className="banner warn small">ב-iPhone: קודם ״הוספה למסך הבית״ (כפתור השיתוף ב-Safari), ואז פותחים מהאייקון וממשיכים משם. אחרת הנתונים וההתראות לא יעברו לאפליקציה.</div>;
}

export function Welcome() {
  const [step, setStep] = useState<'hello' | 'create'>('hello');
  const [link, setLink] = useState('');
  if (step === 'create') return <Create onBack={() => setStep('hello')} />;
  return (
    <div className="setup reveal">
      <div className="brand">
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 14 }}><Mark size={64} /></div>
        <div className="word">נדנדב</div>
        <div className="slogan">בית אחד. שני אנשים. אחריות משותפת.</div>
      </div>
      <div className="card stack">
        <p style={{ margin: 0 }}>קניות, מלאי, מטלות, תשלומים ולוח שנה, במקום אחד ומסונכרן בין שני הטלפונים. ובונוס: מישהו סוף סוף ינדנד במקומך.</p>
      </div>
      <div className="stack s">
        <button className="btn primary block" onClick={() => setStep('create')}>יצירת משק בית חדש</button>
        <p className="muted small center" style={{ margin: '6px 0 0' }}>קיבלת קישור הצטרפות? פותחים אותו, או מדביקים כאן:</p>
        <div className="addbar">
          <input dir="ltr" placeholder="https://…#/join?…" value={link} onChange={e => setLink(e.target.value)} />
          <button className="btn sm primary" disabled={!link.includes('#/join')} onClick={() => { location.hash = link.slice(link.indexOf('#')); }}>הצטרפות</button>
        </div>
      </div>
      <InstallHint />
    </div>
  );
}

function Create({ onBack }: { onBack: () => void }) {
  const [a, setA] = useState({ name: 'דריה', gender: 'f' as Gender });
  const [b, setB] = useState({ name: 'נדב', gender: 'm' as Gender });
  const [me, setMe] = useState<'a' | 'b'>('a');
  const [server, setServer] = useState(DEFAULT_SERVER);
  const [advanced, setAdvanced] = useState(!DEFAULT_SERVER);
  const [starter, setStarter] = useState(true);
  const [busy, setBusy] = useState(false);

  async function create() {
    setBusy(true);
    const hid = randomToken(16);
    const ids = { a: a.name.trim() === 'דריה' ? 'daria' : 'm1', b: b.name.trim() === 'נדב' ? 'nadav' : 'm2' };
    setSession({ server: server.trim().replace(/\/$/, ''), hid, token: randomToken(), invite: randomToken(18), me: ids[me], creator: true, registered: false });
    const now = Date.now();
    const changes: Change[] = [
      { kind: 'household', id: 'main', type: 'put', data: { name: `הבית של ${a.name.trim()} ו${b.name.trim()}`, tz: deviceTz(), weekStart: 0, gamification: true, shopRemindHours: 48, nudgeLimitPerHour: 3, createdAt: now } },
      { kind: 'member', id: ids.a, type: 'put', data: defaultMember(ids.a, a.name.trim(), a.gender, '#A98BDD') as unknown as Record<string, unknown> },
      { kind: 'member', id: ids.b, type: 'put', data: defaultMember(ids.b, b.name.trim(), b.gender, '#6FA2DE') as unknown as Record<string, unknown> }
    ];
    if (starter) {
      STARTER_PRODUCTS.forEach((p, i) => changes.push({ kind: 'product', id: `p${now.toString(36)}${i}`, type: 'put', data: { name: p.name, emoji: p.emoji, category: p.category, qty: p.desiredQty ?? 1, desiredQty: p.desiredQty ?? 1, unit: p.unit, price: p.price, always: p.always, status: 'ok', createdAt: now } }));
    }
    await mutate(changes);
    restartSync();
    go('', undefined, true);
  }

  return (
    <div className="setup">
      <div className="brand"><div className="word" style={{ fontSize: 40 }}>משק בית חדש</div></div>
      <div className="card stack">
        <div className="grid2">
          <Field label="שם ראשון (סגול)"><input className="input" value={a.name} onChange={e => setA({ ...a, name: e.target.value })} /></Field>
          <Field label="שם שני (כחול)"><input className="input" value={b.name} onChange={e => setB({ ...b, name: e.target.value })} /></Field>
          <Field label={`${a.name} בלשון`}><select className="select" value={a.gender} onChange={e => setA({ ...a, gender: e.target.value as Gender })}><option value="f">נקבה</option><option value="m">זכר</option></select></Field>
          <Field label={`${b.name} בלשון`}><select className="select" value={b.gender} onChange={e => setB({ ...b, gender: e.target.value as Gender })}><option value="m">זכר</option><option value="f">נקבה</option></select></Field>
        </div>
        <div className="label">מי משתמש/ת בטלפון הזה?</div>
        <div className="pick-me">
          <button className={me === 'a' ? 'on' : ''} onClick={() => setMe('a')}><span className="avatar lg" style={{ background: '#A98BDD' }}>{a.name.slice(0, 1)}</span>{a.name}</button>
          <button className={me === 'b' ? 'on' : ''} onClick={() => setMe('b')}><span className="avatar lg" style={{ background: '#6FA2DE' }}>{b.name.slice(0, 1)}</span>{b.name}</button>
        </div>
        <label className="toggle"><span>להתחיל עם רשימת מוצרים בסיסית למלאי (ביצים, חלב, נייר טואלט…)</span><input type="checkbox" checked={starter} onChange={e => setStarter(e.target.checked)} /></label>
        {advanced ? (
          <Field label="כתובת שרת הסנכרון" hint="נוצרת אוטומטית בפרסום (ראו README). אפשר להשאיר ריק ולהגדיר אחר כך בהגדרות: בינתיים הכול נשמר בטלפון.">
            <input className="input" dir="ltr" placeholder="https://nadnadav.xxx.workers.dev" value={server} onChange={e => setServer(e.target.value)} />
          </Field>
        ) : <button className="btn ghost sm" onClick={() => setAdvanced(true)}>מתקדם</button>}
      </div>
      <div className="stack s">
        <button className="btn primary block" disabled={busy || !a.name.trim() || !b.name.trim()} onClick={create}>יוצאים לדרך</button>
        <button className="btn ghost block" onClick={onBack}>חזרה</button>
      </div>
    </div>
  );
}

export function Join({ route }: { route: Route }) {
  const hid = route.q.get('h') ?? '';
  const invite = route.q.get('i') ?? '';
  const server = route.q.get('s') ?? DEFAULT_SERVER;
  const people = (route.q.get('n') ?? '').split(',').filter(Boolean).map(x => { const [id, name] = x.split(':'); return { id, name }; });
  const [me, setMe] = useState(people[1]?.id ?? '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function join() {
    setBusy(true); setErr('');
    try {
      const token = randomToken();
      const res = await fetch(`${server}/api/h/${hid}/join`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ invite, member: me, tokenHash: await sha256(token), label: navigator.userAgent.slice(0, 80) }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error === 'bad_invite' ? 'הקישור כבר לא בתוקף. בקשו קישור חדש.' : body.error === 'no_household' ? 'משק הבית עוד לא עלה לשרת. פתחו את נדנדב בטלפון הראשון כשיש אינטרנט, ונסו שוב.' : `לא הצלחנו להתחבר (${res.status})`);
      setSession({ server, hid, token, me, invite });
      restartSync();
      go('', undefined, true);
    } catch (e) {
      setErr(navigator.onLine ? (e as Error).message : 'אין חיבור לאינטרנט.');
    } finally { setBusy(false); }
  }

  if (!hid || !invite || !server) return <div className="setup"><div className="card">הקישור לא שלם. בקשו מבן/בת הזוג לשלוח אותו שוב (עוד ← הגדרות ← הזמנה לטלפון נוסף).</div><button className="btn" onClick={() => go('')}>למסך הפתיחה</button></div>;

  return (
    <div className="setup reveal">
      <div className="brand">
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 14 }}><Mark size={56} /></div>
        <div className="word" style={{ fontSize: 44 }}>הצטרפות לבית</div>
        <div className="slogan">עוד רגע ושני הטלפונים מסונכרנים.</div>
      </div>
      <InstallHint />
      {isIosBrowser() && <button className="btn soft" onClick={async () => { await navigator.clipboard.writeText(location.href).catch(() => {}); toast('הקישור הועתק. אחרי ההתקנה מדביקים אותו במסך הפתיחה של האפליקציה'); }}>העתקת הקישור</button>}
      <div className="card stack">
        <div className="label">מי את/ה?</div>
        {people.length ? (
          <div className="pick-me">
            {people.map((p, i) => <button key={p.id} className={me === p.id ? 'on' : ''} onClick={() => setMe(p.id)}><span className="avatar lg" style={{ background: i ? '#6FA2DE' : '#A98BDD' }}>{p.name.slice(0, 1)}</span>{p.name}</button>)}
          </div>
        ) : <input className="input" placeholder="מזהה (למשל nadav)" dir="ltr" value={me} onChange={e => setMe(e.target.value.trim())} />}
        {err && <div className="banner err small">{err}</div>}
      </div>
      <button className="btn primary block" disabled={!me || busy} onClick={join}>{busy ? 'מתחברים…' : 'הצטרפות'}</button>
    </div>
  );
}
