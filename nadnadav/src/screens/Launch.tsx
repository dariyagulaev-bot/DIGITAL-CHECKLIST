import { useMemo, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { Logo } from '../components/Logo';
import { Avatar, Empty, Field, SectionTitle, Seg, Toggle, Top } from '../components/ui';
import { useHome } from '../data/hooks';
import { cancelNudge, sendNudge } from '../data/actions';
import { put, useKind } from '../data/store';
import { g, relDay, time } from '../lib/format';
import { NUDGE_CATS, availableLines, buildContext, suggestCats, surprise, titleFor } from '../../shared/nudges';
import { nudgeCat } from '../../shared/nudgebank';
import { LEVEL_LABELS } from '../../shared/phrasebank';
import { isQuiet, localNow } from '../../shared/dates';
import { responsibleFor } from '../../shared/tasks';
import type { Nudge, PhraseOverride } from '../../shared/types';
import { go, toast, type Route } from '../router';

const EMOJIS = ['👉', '😏', '🙄', '😂', '🙏', '💜', '🔥', '⏰', '🧹', '🧺', '🍽️', '🗑️', '🚿', '🪟', '🛒', '🏆', '👀', '🫠'];
const EVERY = [{ v: 60, label: 'כל שעה' }, { v: 120, label: 'כל שעתיים' }, { v: 240, label: 'כל 4 שעות' }, { v: 1440, label: 'פעם ביום' }];

export function Launch({ route }: { route: Route }) {
  const { me, partner, members, today, weekStart, now, tz } = useHome();
  const tasks = useKind('task').filter(t => !t.archived);
  const products = useKind('product');
  const done = useKind('done');
  const nudges = useKind('nudge');
  const overrides = useKind('phrase');
  const others = members.filter(m => m.id !== me.id);
  const [to, setTo] = useState(route.q.get('to') ?? partner?.id ?? '');
  const [link, setLink] = useState<'none' | 'task' | 'product'>(route.q.get('task') ? 'task' : route.q.get('product') ? 'product' : 'none');
  const [taskId, setTaskId] = useState(route.q.get('task') ?? '');
  const [productId, setProductId] = useState(route.q.get('product') ?? '');
  const [cat, setCat] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [phrase, setPhrase] = useState<{ id: string; cat: string } | null>(null);
  const [when, setWhen] = useState<'now' | 'later'>('now');
  const [sendAt, setSendAt] = useState('');
  const [repeat, setRepeat] = useState(false);
  const [every, setEvery] = useState(120);
  const [max, setMax] = useState(6);
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const focus = useRef<'title' | 'text'>('text');
  const receiver = members.find(m => m.id === to);

  const task = link === 'task' ? tasks.find(t => t.id === taskId) : undefined;
  const product = link === 'product' ? products.find(p => p.id === productId) : undefined;
  const ctx = useMemo(() => receiver ? buildContext({ receiver, sender: me, done, tasks, today, weekStart, task, product }) : null, [receiver, me, done, tasks, today, weekStart, task, product]);
  const cats = ctx ? suggestCats(ctx) : [];
  const activeCat = cat ?? cats[0] ?? 'general';
  const lines = ctx ? availableLines(activeCat, ctx, overrides) : [];
  const shown = lines.length ? [...lines.slice((page * 5) % lines.length), ...lines].slice(0, 5) : [];
  const recent = nudges.filter(n => n.from === me.id && n.phraseId).sort((a, b) => b.at - a.at).slice(0, 40).map(n => n.phraseId!);
  const mine = nudges.filter(n => n.from === me.id && ['pending', 'scheduled', 'active'].includes(n.status ?? '')).sort((a, b) => (a.nextAt ?? a.sendAt ?? a.at) - (b.nextAt ?? b.sendAt ?? b.at));
  const theirTasks = tasks.filter(t => t.due && (responsibleFor(t, t.due, weekStart) === to || t.assignee === 'both')).sort((a, b) => a.due!.localeCompare(b.due!));
  const missing = products.filter(p => p.status === 'out' || p.status === 'low');

  if (!receiver || !ctx) return <div className="stack"><Top title={<span className="row s"><Logo size={36} eager />שגר נדנוד</span>} back="#/" /><div className="card"><Empty emoji="👉" title="אין למי לנדנד עדיין">מזמינים את בן/בת הזוג מההגדרות.</Empty></div></div>;

  const fill = (l: { id: string; text: string; cat?: string }, c = activeCat) => { setText(l.text); setTitle(titleFor(c, ctx)); setPhrase({ id: l.id, cat: c }); };
  const doSurprise = () => {
    const s = surprise(ctx, { overrides, recent, maxLevel: Math.max(2, receiver.nagLevel) as 2 });
    if (!s) { toast('לא נמצא משפט מתאים. נסו קטגוריה אחרת'); return; }
    setCat(s.cat); setText(s.text); setTitle(s.title); setPhrase({ id: s.id, cat: s.cat });
  };
  const addEmoji = (e: string) => (focus.current === 'title' ? setTitle(t => t + e) : setText(t => t + e));
  const fav = (id: string, on: boolean) => { const o = overrides.find(x => x.id === id); void put('phrase', id, { ...(o ?? {}), id, favorite: on } as PhraseOverride); };

  const local = localNow(now, receiver.tz || tz);
  const notes: string[] = [];
  if (receiver.muteUntil && receiver.muteUntil > now) notes.push(`${receiver.name} ${g(receiver, 'השתיקה', 'השתיק')} התראות עד ${time(receiver.muteUntil)}. הנדנוד יישלח אז.`);
  else if (isQuiet(local.minutes, receiver.quietFrom, receiver.quietTo) && when === 'now') notes.push(`אצל ${receiver.name} עכשיו שעות שקטות (עד ${receiver.quietTo}). הנדנוד יישלח כשיסתיימו.`);
  if (!receiver.notify.nudges) notes.push(`${receiver.name} ${g(receiver, 'כיבתה', 'כיבה')} התראות על נדנודים. זה יופיע רק באפליקציה.`);
  if (repeat) notes.push(`החזרות לפי ההגדרות של ${receiver.name}: לא בשעות שקטות, עד ${receiver.maxPerDay} התראות ביום, ולא במצב חופשה או מחלה. ${link === 'task' ? 'נעצרות לבד כשהמטלה מסומנת כבוצעה.' : 'נעצרות לבד כשהמוצר נקנה.'}`);

  const send = async () => {
    if (!text.trim()) { toast('צריך לכתוב משהו (או ללחוץ על ״תפתיעי אותי״)'); return; }
    const at = when === 'later' && sendAt ? new Date(sendAt).getTime() : undefined;
    if (when === 'later' && (!at || at < Date.now())) { toast('בחרו מועד עתידי'); return; }
    setBusy(true);
    const ok = await sendNudge({
      to, kind: 'custom', title, text, taskId: task?.id, productId: product?.id, sendAt: at,
      repeat: repeat && (task || product) ? { everyMin: every, max } : undefined, phraseId: phrase?.id, category: phrase?.cat
    });
    setBusy(false);
    if (ok) { setText(''); setTitle(''); setPhrase(null); setRepeat(false); setWhen('now'); }
  };

  return (
    <div className="stack">
      <Top title={<span className="row s"><Logo size={36} eager />שגר נדנוד</span>} sub="התראה אמיתית לטלפון" back="#/">
        <a className="icon-btn" href="#/nudges" aria-label="היסטוריה"><Icon name="clock" size={20} /></a>
      </Top>

      {others.length > 1 && <div className="chips">{others.map(m => <button key={m.id} className={`chip ${to === m.id ? 'on' : ''}`} onClick={() => setTo(m.id)}>{m.name}</button>)}</div>}

      <div className="card stack s">
        <div className="label">על מה?</div>
        <Seg value={link} onChange={v => { setLink(v); setCat(null); setRepeat(false); }} options={[{ v: 'none', label: 'כללי' }, { v: 'task', label: 'מטלה' }, { v: 'product', label: 'מוצר חסר' }]} />
        {link === 'task' && (
          <select className="select" value={taskId} onChange={e => { setTaskId(e.target.value); setCat(null); }}>
            <option value="">בחירת מטלה…</option>
            {theirTasks.map(t => <option key={t.id} value={t.id}>{t.emoji} {t.title}{t.due ? ` · ${t.due < today ? 'באיחור' : relDay(t.due, today)}` : ''}</option>)}
            {tasks.filter(t => !theirTasks.includes(t)).map(t => <option key={t.id} value={t.id}>{t.emoji} {t.title}</option>)}
          </select>
        )}
        {link === 'product' && (
          <select className="select" value={productId} onChange={e => { setProductId(e.target.value); setCat(null); }}>
            <option value="">בחירת מוצר…</option>
            {missing.map(p => <option key={p.id} value={p.id}>{p.emoji} {p.name}</option>)}
            {products.filter(p => !missing.includes(p)).map(p => <option key={p.id} value={p.id}>{p.emoji} {p.name}</option>)}
          </select>
        )}
        {ctx.week && <div className="tiny muted">השבוע: {me.name} {ctx.week.opct}% · {receiver.name} {ctx.week.pct}%{ctx.weeks >= 2 ? ` · ${me.name} ${g(me, 'מובילה', 'מוביל')} ${ctx.weeks} שבועות ברצף` : ''}{ctx.lateDays ? ` · ${ctx.lateDays} ימי איחור` : ''}</div>}
      </div>

      <button className="btn primary block" style={{ minHeight: 54, fontSize: 16 }} onClick={doSurprise}>🎲 {g(me, 'תפתיעי', 'תפתיע')} אותי עם עקיצה</button>
      <div className="tiny muted center">בהתאם לרמת הנדנוד של {receiver.name}: {LEVEL_LABELS[receiver.nagLevel]}</div>

      <div className="chips">
        {[...cats, ...NUDGE_CATS.map(c => c.id).filter(c => !cats.includes(c))].map(c => {
          const n = availableLines(c, ctx, overrides).length;
          if (!n) return null;
          const k = nudgeCat(c);
          return <button key={c} className={`chip ${activeCat === c ? 'on' : ''}`} onClick={() => { setCat(c); setPage(0); }}>{k.emoji} {k.name}{cats.slice(0, 3).includes(c) ? ' ✦' : ''}</button>;
        })}
      </div>
      <div className="card pad0 list">
        {shown.map(l => (
          <div key={l.id} className="li" style={{ alignItems: 'flex-start', background: phrase?.id === l.id ? 'var(--surface-2)' : undefined }}>
            <button className="grow small" style={{ border: 0, background: 'none', padding: 0, textAlign: 'right' }} onClick={() => fill(l)}>{l.text}{l.custom && <span className="pill daria" style={{ marginInlineStart: 6 }}>שלכם</span>}</button>
            <button className="icon-btn sm flat" style={{ color: l.favorite ? 'var(--warn)' : undefined }} onClick={() => fav(l.id, !l.favorite)} aria-label="מועדף"><Icon name="star" size={16} fill={!!l.favorite} /></button>
          </div>
        ))}
        <div className="li">
          <button className="btn xs ghost" onClick={() => setPage(p => p + 1)} disabled={lines.length <= 5}>משפטים נוספים ({lines.length})</button>
          <span className="grow" />
          <a className="btn xs ghost" href={`#/phrases?cat=nb_${activeCat}`}>עריכה והוספה</a>
        </div>
      </div>

      <div className="card stack s">
        <Field label="כותרת"><input className="input" value={title} placeholder={`נדנוד מ${me.name} 👉`} onFocus={() => (focus.current = 'title')} onChange={e => setTitle(e.target.value)} maxLength={60} /></Field>
        <Field label="תוכן"><textarea className="input" value={text} placeholder="מה רצית להגיד?" onFocus={() => (focus.current = 'text')} onChange={e => { setText(e.target.value); setPhrase(p => (p ? { ...p, id: '' } : p)); }} maxLength={240} /></Field>
        <div className="chips">{EMOJIS.map(e => <button key={e} className="chip" style={{ fontSize: 18, padding: '0 9px' }} onClick={() => addEmoji(e)}>{e}</button>)}</div>
      </div>

      <LockPreview title={title || `נדנוד מ${me.name} 👉`} body={text || '…'} withDone={!!task} />

      <div className="card stack s">
        <Seg value={when} onChange={setWhen} options={[{ v: 'now', label: '🚀 עכשיו' }, { v: 'later', label: '⏰ בתאריך ושעה' }]} />
        {when === 'later' && <input className="input" type="datetime-local" value={sendAt} onChange={e => setSendAt(e.target.value)} />}
        {(task || product) && <Toggle label={`🔁 תזכורת חוזרת עד ש${task ? 'המטלה תבוצע' : 'המוצר ייקנה'}`} checked={repeat} onChange={setRepeat} />}
        {repeat && (
          <>
            <div className="chips">{EVERY.map(x => <button key={x.v} className={`chip ${every === x.v ? 'on' : ''}`} onClick={() => setEvery(x.v)}>{x.label}</button>)}</div>
            <div className="row between small"><span>עד כמה פעמים</span><select className="select" style={{ width: 110 }} value={max} onChange={e => setMax(Number(e.target.value))}>{[3, 6, 10, 20].map(n => <option key={n} value={n}>{n}</option>)}</select></div>
          </>
        )}
        {notes.map((n, i) => <div key={i} className="banner warn tiny">{n}</div>)}
        <button className="btn primary block" style={{ minHeight: 54 }} disabled={busy} onClick={send}>{when === 'later' ? '⏰ תזמון הנדנוד' : `🚀 שיגור ל${receiver.name}`}</button>
      </div>

      {mine.length > 0 && (
        <>
          <SectionTitle title={`מתוזמנים וחוזרים · ${mine.length}`} action={<a href="#/nudges?tab=upcoming">הכול</a>} />
          <div className="card pad0 list">{mine.map(n => <UpcomingRow key={n.id} n={n} />)}</div>
        </>
      )}
      <button className="btn ghost" onClick={() => go('nudges')}>היסטוריית הנדנודים ←</button>
    </div>
  );
}

function UpcomingRow({ n }: { n: Nudge }) {
  const { members } = useHome();
  const to = members.find(m => m.id === n.to);
  const at = n.nextAt ?? n.sendAt ?? n.at;
  return (
    <div className="li">
      <Avatar m={to} size="sm" />
      <div className="grow"><div className="t ellipsis">{n.title || n.text}</div><div className="s">{n.status === 'active' ? `🔁 נשלח ${n.sentCount ?? 0} פעמים · הבא ` : '⏰ '}{new Date(at).toLocaleString('he-IL', { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })}</div></div>
      <button className="btn xs danger" onClick={() => cancelNudge(n)}>ביטול</button>
    </div>
  );
}

/** How the notification will look on a locked phone. */
export function LockPreview({ title, body, withDone }: { title: string; body: string; withDone?: boolean }) {
  const now = new Date();
  return (
    <div style={{ borderRadius: 28, padding: '22px 14px 18px', background: 'linear-gradient(160deg, #3b2f5c 0%, #2a3e66 55%, #1c2233 100%)', color: '#fff', boxShadow: 'var(--shadow-lg)' }} aria-label="תצוגה מקדימה במסך הנעילה">
      <div className="center" style={{ opacity: 0.85, fontSize: 13 }}>{now.toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
      <div className="center" style={{ fontSize: 56, fontWeight: 300, lineHeight: 1.1, letterSpacing: '-0.02em', marginBottom: 14 }} dir="ltr">{now.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false })}</div>
      <div style={{ background: 'rgba(255,255,255,.2)', backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)', borderRadius: 18, padding: '10px 12px' }}>
        <div className="row s" style={{ fontSize: 12, opacity: 0.85 }}>
          <span style={{ width: 20, height: 20, borderRadius: 5, overflow: 'hidden', background: '#F2E7FC', display: 'grid', placeItems: 'center' }}><Logo size={20} eager /></span>
          <span className="grow">נדנדב</span><span>עכשיו</span>
        </div>
        <div style={{ fontWeight: 600, marginTop: 4 }}>{title}</div>
        <div style={{ fontSize: 14, opacity: 0.95, display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{body}</div>
      </div>
      <div className="row s" style={{ marginTop: 8, justifyContent: 'center' }}>
        <span className="pill" style={{ background: 'rgba(255,255,255,.18)', color: '#fff' }}>👍 טוב טוב, אני עושה</span>
        <span className="pill" style={{ background: 'rgba(255,255,255,.18)', color: '#fff' }}>{withDone ? '✓ כבר ביצעתי' : '⏳ עוד חמש דקות'}</span>
      </div>
      <div className="center tiny" style={{ opacity: 0.6, marginTop: 6 }}>כפתורי תגובה מופיעים ב-Android. ב-iPhone לחיצה פותחת את התגובות באפליקציה.</div>
    </div>
  );
}

