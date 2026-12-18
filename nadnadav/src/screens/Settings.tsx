import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { Avatar, Field, SectionTitle, Seg, Stepper, Toggle, Top } from '../components/ui';
import { HOME_CARDS } from './Home';
import { useHome, useSyncState } from '../data/hooks';
import { mutate, newId, patch, put, readKind, savePrefs, type Change } from '../data/store';
import { db } from '../data/db';
import { getSession, inviteLink, patchSession, randomToken, setSession, sha256 } from '../data/session';
import { restartSync, serverApi, syncNow } from '../data/sync';
import { loadDemo, removeDemo } from '../data/demo';
import { pickPhoto } from '../lib/image';
import { disablePush, enablePush, pushState, pushSupport, testPush } from '../lib/push';
import { APP_VERSION, checkNow } from '../lib/updates';
import { ago, g } from '../lib/format';
import { BANK, LEVEL_LABELS } from '../../shared/phrasebank';
import { render } from '../../shared/tease';
import { KINDS, type Member, type MemberMode, type NagLevel } from '../../shared/types';
import { defaultMember } from './Setup';
import { toast, type Route } from '../router';

export function Settings({ route }: { route: Route }) {
  const { me, household, members } = useHome();
  const section = route.q.get('section');
  useEffect(() => { if (section) document.getElementById(`s-${section}`)?.scrollIntoView(); }, [section]);
  return (
    <div className="stack">
      <Top title="הגדרות" back="#/more" />
      <Profile me={me} />
      <NagLevelCard me={me} partnerName={members.find(m => m.id !== me.id)?.name ?? ''} />
      <Notifications me={me} />
      <ModeCard me={me} />
      <Appearance />
      <div id="s-home"><HomeOrder /></div>
      <HouseholdCard />
      <Members />
      <SyncCard />
      <Backup />
      <p className="muted tiny center">נדנדב · {household.name} · גרסה {APP_VERSION}</p>
    </div>
  );
}

function Profile({ me }: { me: Member }) {
  const [name, setName] = useState(me.name);
  return (
    <>
      <SectionTitle title="הפרופיל שלי" />
      <div className="card stack">
        <div className="row">
          <button style={{ border: 0, background: 'none', padding: 0 }} onClick={async () => { const ph = await pickPhoto({ camera: false, maxSide: 300 }); if (ph) { const id = newId('ph'); await put('photo', id, { data: ph, at: Date.now() }); await patch('member', me.id, { avatar: id }); } }} aria-label="תמונת פרופיל">
            <Avatar m={me} size="lg" />
          </button>
          <div className="grow stack s">
            <input className="input" value={name} onChange={e => setName(e.target.value)} onBlur={() => name.trim() && name !== me.name && patch('member', me.id, { name: name.trim() })} />
            <input className="input" dir="ltr" placeholder="שם משתמש" value={me.username ?? ''} onChange={e => patch('member', me.id, { username: e.target.value.trim() })} />
          </div>
        </div>
        <div className="row between">
          <span className="small">צבע מזהה</span>
          <div className="row s">{['#A98BDD', '#6FA2DE', '#E59AA8', '#7FB7A4', '#E2B56C', '#9AA3AE'].map(c => <button key={c} aria-label={c} onClick={() => patch('member', me.id, { color: c })} style={{ width: 28, height: 28, borderRadius: 14, background: c, border: me.color === c ? '3px solid var(--ink)' : '2px solid var(--surface)' }} />)}</div>
        </div>
        <div className="row between"><span className="small">לשון פנייה</span><Seg value={me.gender} onChange={gender => patch('member', me.id, { gender })} options={[{ v: 'f', label: 'נקבה' }, { v: 'm', label: 'זכר' }]} /></div>
      </div>
    </>
  );
}

function NagLevelCard({ me, partnerName }: { me: Member; partnerName: string }) {
  const lvl = me.nagLevel;
  const sample = BANK.preview.find(p => p.l === lvl) ?? BANK.preview[0];
  const text = render(sample.t, { vars: { name: me.name, partner: partnerName }, genders: { to: me.gender } });
  return (
    <>
      <SectionTitle title="רמת הנדנוד שלי" />
      <div className="card stack">
        <div className="row between"><b>{LEVEL_LABELS[lvl]}</b><span className="pill dark">{lvl}/5</span></div>
        <input type="range" min={1} max={5} step={1} value={lvl} onChange={e => patch('member', me.id, { nagLevel: Number(e.target.value) as NagLevel })} aria-label="רמת נדנוד" />
        <div className="row between tiny muted"><span>עדין</span><span>ללא רחמים</span></div>
        <div className="quip" style={{ marginTop: 0 }}><span className="q">״</span><span>{text}</span></div>
        <p className="tiny muted" style={{ margin: 0 }}>כל אחד בוחר מה הוא מקבל. ההומור בהסכמה, בלי השפלות. <a href="#/phrases">ניהול המשפטים</a></p>
      </div>
    </>
  );
}

function Notifications({ me }: { me: Member }) {
  const [state, setState] = useState<string>('…');
  const [busy, setBusy] = useState(false);
  const refresh = () => pushState().then(setState);
  useEffect(() => { void refresh(); }, []);
  const support = pushSupport();
  const run = async (f: () => Promise<void>, ok?: string) => {
    setBusy(true);
    try { await f(); if (ok) toast(ok); } catch (e) { toast((e as Error).message); } finally { setBusy(false); void refresh(); }
  };
  const n = me.notify;
  const setN = (p: Partial<Member['notify']>) => patch('member', me.id, { notify: { ...n, ...p } });
  return (
    <>
      <SectionTitle title="התראות" />
      <div className="card stack">
        {!support.ok ? <div className="banner warn small">{support.reason}</div> : state === 'on' ? (
          <div className="row wrap">
            <span className="pill ok">● התראות פעילות בטלפון הזה</span>
            <button className="btn sm soft" disabled={busy} onClick={() => run(testPush, 'נשלחה התראת בדיקה')}>שליחת בדיקה</button>
            <button className="btn sm ghost" disabled={busy} onClick={() => run(disablePush)}>כיבוי</button>
          </div>
        ) : state === 'denied' ? <div className="banner err small">ההתראות חסומות בהגדרות הטלפון. הגדרות ← התראות ← נדנדב ← לאפשר.</div> : (
          <button className="btn primary block" disabled={busy} onClick={() => run(enablePush, 'מעולה! מעכשיו ההתראות יגיעו גם כשהאפליקציה סגורה')}><Icon name="bell" size={18} /> הפעלת התראות בטלפון הזה</button>
        )}
        <div className="grid2">
          <Field label="שעות שקטות מ-"><input className="input" type="time" value={me.quietFrom} onChange={e => patch('member', me.id, { quietFrom: e.target.value })} /></Field>
          <Field label="עד"><input className="input" type="time" value={me.quietTo} onChange={e => patch('member', me.id, { quietTo: e.target.value })} /></Field>
          <Field label="תזכורת בוקר"><input className="input" type="time" value={me.remindAt} onChange={e => patch('member', me.id, { remindAt: e.target.value })} /></Field>
          <Field label="נדנודי איחור מ-"><input className="input" type="time" value={me.nagAt} onChange={e => patch('member', me.id, { nagAt: e.target.value })} /></Field>
        </div>
        <div className="stack s">
          <span className="small">השתקה זמנית של כל ההתראות{me.muteUntil && me.muteUntil > Date.now() ? ` · מושתק עד ${new Date(me.muteUntil).toLocaleString('he-IL', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}</span>
          <div className="row wrap s">
            <button className="btn xs soft" onClick={() => patch('member', me.id, { muteUntil: Date.now() + 3600000 })}>שעה</button>
            <button className="btn xs soft" onClick={() => patch('member', me.id, { muteUntil: Date.now() + 3 * 3600000 })}>3 שעות</button>
            <button className="btn xs soft" onClick={() => { const d = new Date(); d.setDate(d.getDate() + 1); const [h, mi] = me.remindAt.split(':').map(Number); d.setHours(h, mi, 0, 0); void patch('member', me.id, { muteUntil: d.getTime() }); }}>עד מחר בבוקר</button>
            {me.muteUntil && me.muteUntil > Date.now() ? <button className="btn xs ghost" onClick={() => patch('member', me.id, { muteUntil: undefined })}>ביטול השתקה</button> : null}
          </div>
          <span className="tiny muted">נדנודים שמגיעים בזמן ההשתקה או בשעות השקטות יישלחו כשהן נגמרות.</span>
        </div>
        <div className="row between"><span className="small">מקסימום התראות אוטומטיות ביום</span><Stepper value={me.maxPerDay} min={1} onChange={maxPerDay => patch('member', me.id, { maxPerDay })} /></div>
        <hr className="divider" />
        <Toggle label="מטלות ונדנודי איחור" checked={n.tasks} onChange={tasks => setN({ tasks })} />
        <Toggle label="קניות (נגמר, אני בסופר, רשימה ממתינה)" checked={n.shopping} onChange={shopping => setN({ shopping })} />
        <Toggle label="תשלומים ואחריות" checked={n.payments} onChange={payments => setN({ payments })} />
        <Toggle label="אירועים ביומן" checked={n.events} onChange={events => setN({ events })} />
        <Toggle label="נדנודים ובקשות מבן/בת הזוג" checked={n.nudges} onChange={nudges => setN({ nudges })} />
        <Toggle label="סיכום שבועי" checked={n.summaries} onChange={summaries => setN({ summaries })} />
      </div>
    </>
  );
}

function ModeCard({ me }: { me: Member }) {
  const modes: { v: MemberMode; label: string }[] = [{ v: 'normal', label: 'רגיל' }, { v: 'vacation', label: '🏖️ חופשה' }, { v: 'sick', label: '🤒 מחלה' }, { v: 'busy', label: '🔥 עומס' }];
  return (
    <>
      <SectionTitle title="מצב" />
      <div className="card stack">
        <Seg value={me.mode} onChange={mode => patch('member', me.id, { mode, modeUntil: mode === 'normal' ? undefined : me.modeUntil })} options={modes} />
        {me.mode !== 'normal' && <Field label="עד תאריך (ריק = עד שאחזיר)" hint="במצב הזה לא נשלחות תזכורות ונדנודי איחור על מטלות."><input className="input" type="date" value={me.modeUntil ?? ''} onChange={e => patch('member', me.id, { modeUntil: e.target.value || undefined })} /></Field>}
      </div>
    </>
  );
}

function Appearance() {
  const { me } = useHome();
  const [theme, setTheme] = useState<'auto' | 'light' | 'dark'>('auto');
  useEffect(() => { void readKind('prefs').then(p => setTheme(p.find(x => x.id === me.id)?.theme ?? 'auto')); }, [me.id]);
  return (
    <>
      <SectionTitle title="מראה" />
      <div className="card"><Seg value={theme} onChange={v => { setTheme(v); void savePrefs(me.id, { theme: v }); }} options={[{ v: 'auto', label: 'אוטומטי' }, { v: 'light', label: 'בהיר' }, { v: 'dark', label: 'כהה' }]} /></div>
    </>
  );
}

function HomeOrder() {
  const { me } = useHome();
  const [prefs, setPrefs] = useState<{ order: string[]; hidden: string[] } | null>(null);
  useEffect(() => { void readKind('prefs').then(p => { const mine = p.find(x => x.id === me.id); const order = [...(mine?.homeOrder ?? []), ...HOME_CARDS.map(c => c.id)].filter((v, i, a) => a.indexOf(v) === i && HOME_CARDS.some(c => c.id === v)); setPrefs({ order, hidden: mine?.homeHidden ?? [] }); }); }, [me.id]);
  if (!prefs) return null;
  const save = (order: string[], hidden: string[]) => { setPrefs({ order, hidden }); void savePrefs(me.id, { homeOrder: order, homeHidden: hidden }); };
  const move = (i: number, d: number) => { const o = [...prefs.order]; const j = i + d; if (j < 0 || j >= o.length) return; [o[i], o[j]] = [o[j], o[i]]; save(o, prefs.hidden); };
  return (
    <>
      <SectionTitle title="סדר הכרטיסיות במסך הבית" />
      <div className="card pad0 list">
        {prefs.order.map((id, i) => {
          const c = HOME_CARDS.find(x => x.id === id)!;
          const hidden = prefs.hidden.includes(id);
          return (
            <div key={id} className="li">
              <span className="grow" style={{ opacity: hidden ? 0.4 : 1 }}>{c.name}</span>
              <button className="icon-btn sm flat" onClick={() => save(prefs.order, hidden ? prefs.hidden.filter(x => x !== id) : [...prefs.hidden, id])} aria-label={hidden ? 'הצגה' : 'הסתרה'}><Icon name={hidden ? 'eye-off' : 'eye'} size={18} /></button>
              <button className="icon-btn sm flat" onClick={() => move(i, -1)} aria-label="למעלה">↑</button>
              <button className="icon-btn sm flat" onClick={() => move(i, 1)} aria-label="למטה">↓</button>
            </div>
          );
        })}
      </div>
    </>
  );
}

function HouseholdCard() {
  const { household: h } = useHome();
  const set = (p: Partial<typeof h>) => patch('household', 'main', p);
  return (
    <>
      <SectionTitle title="משק הבית" />
      <div className="card stack">
        <Field label="שם"><input className="input" defaultValue={h.name} onBlur={e => e.target.value.trim() && set({ name: e.target.value.trim() })} /></Field>
        <Field label="השבוע מתחיל ביום"><Seg value={h.weekStart} onChange={weekStart => set({ weekStart })} options={[{ v: 0, label: 'ראשון' }, { v: 1, label: 'שני' }, { v: 6, label: 'שבת' }]} /></Field>
        <div className="row between"><span className="small">תזכורת על מוצר שלא נקנה אחרי (שעות)</span><Stepper value={h.shopRemindHours} min={6} step={6} onChange={shopRemindHours => set({ shopRemindHours })} /></div>
        <div className="row between"><span className="small">מקסימום נדנודים בשעה</span><Stepper value={h.nudgeLimitPerHour} min={1} onChange={nudgeLimitPerHour => set({ nudgeLimitPerHour })} /></div>
        <Field label="תקציב חודשי (₪)"><input className="input" type="number" inputMode="numeric" defaultValue={h.monthlyBudget ?? ''} onBlur={e => set({ monthlyBudget: e.target.value ? Number(e.target.value) : undefined })} /></Field>
        <Field label="אזור זמן"><input className="input" dir="ltr" defaultValue={h.tz} onBlur={e => e.target.value.trim() && set({ tz: e.target.value.trim() })} /></Field>
        <Toggle label="ניקוד, הישגים ופרסים" checked={h.gamification} onChange={gamification => set({ gamification })} />
      </div>
    </>
  );
}

function Members() {
  const { members, me, session } = useHome();
  const [devices, setDevices] = useState<{ member: string; at: number; label: string }[] | null>(null);
  const link = session.invite ? inviteLink(session, members) : '';
  const share = async () => {
    if (!session.server) { toast('צריך קודם להגדיר שרת סנכרון (למטה)'); return; }
    const text = `הצטרפות לבית שלנו בנדנדב 🏡`;
    if (navigator.share) { try { await navigator.share({ title: 'נדנדב', text, url: link }); return; } catch { /* cancelled */ } }
    await navigator.clipboard.writeText(link); toast('הקישור הועתק');
  };
  return (
    <>
      <SectionTitle title="בני הבית והטלפונים" />
      <div className="card stack">
        <div className="row wrap">{members.map(m => <span key={m.id} className="row s"><Avatar m={m} size="sm" />{m.name}{m.id === me.id ? ' (אני)' : ''}</span>)}</div>
        {link ? <button className="btn primary block" onClick={share}><Icon name="link" size={18} /> שליחת קישור הצטרפות</button> : <p className="small muted" style={{ margin: 0 }}>אפשר לבקש קישור הצטרפות מהטלפון שיצר את הבית, או ליצור חדש:</p>}
        <p className="tiny muted" style={{ margin: 0 }}>הקישור מחבר טלפון לבית (גם טלפון חדש או נוסף של אותו אדם). שומרים אותו בינכם.</p>
        <div className="row wrap">
          <button className="btn sm soft" onClick={async () => { const invite = randomToken(18); try { await serverApi('/invite', { method: 'POST', body: JSON.stringify({ inviteHash: await sha256(invite) }) }); patchSession({ invite }); toast('נוצר קישור חדש. הקודם כבר לא תקף.'); } catch (e) { toast((e as Error).message); } }}>יצירת קישור חדש</button>
          <button className="btn sm ghost" onClick={async () => { try { setDevices((await serverApi('/devices')).devices); } catch (e) { toast((e as Error).message); } }}>טלפונים מחוברים</button>
          <button className="btn sm ghost" onClick={async () => {
            const name = prompt('שם של בן/בת בית נוסף/ת'); if (!name?.trim()) return;
            const id = `m${Date.now().toString(36)}`;
            await put('member', id, defaultMember(id, name.trim(), confirm(`${name} בלשון נקבה? (ביטול = זכר)`) ? 'f' : 'm', '#7FB7A4'));
            toast(`${name} נוסף/ה. שלחו קישור הצטרפות.`);
          }}>הוספת בן/בת בית</button>
        </div>
        {devices && <div className="small muted">{devices.map((d, i) => <div key={i}>{members.find(m => m.id === d.member)?.name} · {ago(d.at)} · {d.label.slice(0, 40)}</div>)}</div>}
      </div>
    </>
  );
}

function SyncCard() {
  const sync = useSyncState();
  const s = getSession()!;
  const [server, setServer] = useState(s.server);
  const label = { idle: 'מחובר', syncing: 'מסנכרן…', live: '● מסונכרן בזמן אמת', offline: 'אין אינטרנט · השינויים נשמרים ויסונכרנו', error: 'שגיאה', unconfigured: 'לא הוגדר שרת · הכול נשמר רק בטלפון הזה' }[sync.status];
  return (
    <>
      <SectionTitle title="סנכרון" />
      <div className="card stack">
        <div className={`banner ${sync.status === 'live' || sync.status === 'idle' ? 'live' : sync.status === 'error' ? 'err' : 'warn'}`}>
          <span className="grow small">{label}{sync.pending ? ` · ${sync.pending} שינויים ממתינים` : ''}{sync.lastSyncAt ? ` · ${ago(sync.lastSyncAt)}` : ''}{sync.error ? <><br />{sync.error}</> : null}</span>
          <button className="btn sm" onClick={() => syncNow()}>סנכרון</button>
        </div>
        <Field label="כתובת השרת"><input className="input" dir="ltr" value={server} placeholder="https://nadnadav.xxx.workers.dev" onChange={e => setServer(e.target.value)} /></Field>
        {server.trim().replace(/\/$/, '') !== s.server && <button className="btn soft" onClick={() => { patchSession({ server: server.trim().replace(/\/$/, '') }); restartSync(); toast('השרת עודכן'); }}>שמירת כתובת</button>}
      </div>
    </>
  );
}

function Backup() {
  const { me } = useHome();
  const exportJson = async () => {
    const out: Record<string, unknown[]> = {};
    for (const k of KINDS) out[k] = await readKind(k);
    const blob = new Blob([JSON.stringify({ app: 'nadnadav', exportedAt: new Date().toISOString(), data: out }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `nadnadav-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  };
  const importJson = () => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = 'application/json';
    input.onchange = async () => {
      const f = input.files?.[0]; if (!f) return;
      try {
        const j = JSON.parse(await f.text());
        if (j.app !== 'nadnadav' || !j.data) throw new Error('זה לא קובץ גיבוי של נדנדב');
        if (!confirm('לשחזר מהגיבוי? רשומות מהגיבוי יחליפו את הקיימות עם אותו מזהה, ויסונכרנו לשני הטלפונים.')) return;
        const changes: Change[] = [];
        for (const k of KINDS) for (const r of (j.data[k] ?? []) as { id: string }[]) if (r?.id) changes.push({ kind: k, id: r.id, type: 'put', data: r as unknown as Record<string, unknown> });
        for (let i = 0; i < changes.length; i += 300) await mutate(changes.slice(i, i + 300));
        toast(`שוחזרו ${changes.length} רשומות`);
      } catch (e) { toast((e as Error).message); }
    };
    input.click();
  };
  return (
    <>
      <SectionTitle title="גיבוי, ייצוא ונתוני הדגמה" />
      <div className="card stack">
        <div className="grid2">
          <button className="btn soft" onClick={exportJson}><Icon name="download" size={18} /> ייצוא גיבוי</button>
          <button className="btn soft" onClick={importJson}><Icon name="upload" size={18} /> שחזור</button>
        </div>
        <p className="tiny muted" style={{ margin: 0 }}>הנתונים שמורים בשרת של משק הבית ובכל טלפון מחובר. הגיבוי הוא קובץ שאפשר לשמור בצד.</p>
        <hr className="divider" />
        <div className="grid2">
          <button className="btn soft sm" onClick={async () => { await loadDemo(me.id); toast('נוספו נתוני הדגמה (מסומנים ״הדגמה״)'); }}>טעינת נתוני הדגמה</button>
          <button className="btn soft sm" onClick={async () => { const n = await removeDemo(); toast(`נמחקו ${n} רשומות הדגמה`); }}>מחיקת נתוני הדגמה</button>
        </div>
        <hr className="divider" />
        <button className="btn ghost sm" onClick={async () => { const v = await checkNow(); toast(v ? 'גרסה חדשה מותקנת…' : 'זו הגרסה העדכנית'); }}>בדיקת עדכונים</button>
        <button className="btn danger sm" onClick={async () => {
          if (!confirm(`לנתק את הטלפון הזה מהבית? הנתונים נשארים בשרת ובטלפון של בן/בת הזוג. ${g(me, 'תוכלי', 'תוכל')} להצטרף שוב עם קישור.`)) return;
          await disablePush().catch(() => {});
          await db.delete();
          setSession(null);
          location.reload();
        }}>ניתוק הטלפון הזה</button>
      </div>
    </>
  );
}
