import { useMemo, useState } from 'react';
import { Avatar, Empty, Field, SectionTitle, Seg, Sheet, Top } from '../components/ui';
import { ShareLines, StackBars } from '../components/Charts';
import { Logo } from '../components/Logo';
import { useHome } from '../data/hooks';
import { mutate, newId, patch, put, useKind } from '../data/store';
import { MONTHS, g, minutesLabel, money, shortDate } from '../lib/format';
import { REWARD_IDEAS, TASK_CATS } from '../../shared/catalog';
import { addDays, monthStartOf, weekStartOf } from '../../shared/dates';
import { compliance, leaderStreak, split, weeklyHistory, type SplitMode } from '../../shared/stats';
import { buildWeekSummary } from '../../shared/summary';
import type { Completion, Member, MemberId, WeekSummary } from '../../shared/types';
import { toast, type Route } from '../router';

export function Stats() {
  const { members, today, weekStart } = useHome();
  const done = useKind('done');
  const tasks = useKind('task');
  const [mode, setMode] = useState<SplitMode>('count');
  const ids = members.map(m => m.id);
  const rows = useMemo(() => weeklyHistory(done, ids, today, weekStart, 8, mode), [done, ids.join(), today, weekStart, mode]);
  const colors = Object.fromEntries(members.map(m => [m.id, m.color]));
  const streak = leaderStreak(rows);
  const cur = rows[rows.length - 1], prev = rows[rows.length - 2];
  const gapNow = cur && ids.length === 2 ? Math.abs((cur.shares[ids[0]] ?? 0) - (cur.shares[ids[1]] ?? 0)) : 0;
  const gapPrev = prev && ids.length === 2 ? Math.abs((prev.shares[ids[0]] ?? 0) - (prev.shares[ids[1]] ?? 0)) : 0;
  const month = { from: monthStartOf(today), to: today };
  const monthSplit = split(done, ids, month, 'time');
  const open = (id: MemberId) => tasks.filter(t => !t.archived && t.due && t.due <= today && t.assignee === id).length;
  const lateCount = (id: MemberId) => done.filter(d => d.by === id && d.late && d.day >= month.from).length;
  const best = (m: Member) => {
    const byCat: Record<string, number> = {};
    done.filter(d => d.by === m.id).forEach(d => (byCat[d.category] = (byCat[d.category] ?? 0) + 1));
    const top = Object.entries(byCat).sort((a, b) => b[1] - a[1])[0];
    return top ? TASK_CATS.find(c => c.id === top[0]) : undefined;
  };

  if (!done.length) return <div className="stack"><Top title="סטטיסטיקות" back="#/more" /><div className="card"><Empty emoji="📊" title="עוד אין נתונים">ברגע שמטלות יסומנו כבוצעו, יופיעו כאן מגמות אמיתיות.</Empty></div></div>;

  return (
    <div className="stack">
      <Top title="סטטיסטיקות" sub="8 שבועות אחרונים" back="#/more" />
      <Seg value={mode} onChange={setMode} options={[{ v: 'count', label: 'כמות' }, { v: 'time', label: 'זמן' }, { v: 'effort', label: 'מאמץ' }]} />
      <div className="card">
        <div className="card-title"><h3>מי הוביל בכל שבוע</h3><span className="hint">{members.map(m => <span key={m.id} style={{ color: m.color, marginInlineStart: 8 }}>● {m.name}</span>)}</span></div>
        <StackBars colors={colors} cols={rows.map(r => ({ label: shortDate(r.week), values: r.values, mark: r.leader ? '' : '' }))} />
        <div className="row wrap s" style={{ marginTop: 10 }}>
          {rows.map(r => <span key={r.week} className="pill" style={r.leader ? { background: colors[r.leader], color: '#fff' } : undefined}>{shortDate(r.week)} {r.leader ? members.find(m => m.id === r.leader)?.name : r.total ? 'תיקו' : '—'}</span>)}
        </div>
      </div>
      <div className="card">
        <div className="card-title"><h3>אחוזי חלוקה לאורך זמן</h3></div>
        <ShareLines labels={rows.map(r => shortDate(r.week))} series={members.map(m => ({ color: m.color, values: rows.map(r => r.shares[m.id] ?? 0) }))} />
      </div>
      <div className="stat-tiles">
        <div className="tile"><span className="v num">{streak.weeks || '—'}</span><span className="k">{streak.leader ? `שבועות ברצף ל${members.find(m => m.id === streak.leader)?.name}` : 'אין מוביל/ה כרגע'}</span></div>
        <div className="tile"><span className="v num">{gapNow}%</span><span className="k">פער השבוע {prev?.total ? (gapNow > gapPrev ? '▲ גדל' : gapNow < gapPrev ? '▼ קטן' : '= זהה') : ''}</span></div>
        <div className="tile"><span className="v num">{cur?.total ?? 0}</span><span className="k">מטלות השבוע</span></div>
      </div>
      <div className="summary-brand"><Logo size={52} /><div className="grow"><div className="t">סיכום חודשי · {MONTHS[Number(today.slice(5, 7)) - 1]}</div><div className="s">{monthSplit.totalCount} מטלות בבית · {members.map(m => `${m.name} ${monthSplit.members.find(x => x.id === m.id)?.pct ?? 0}%`).join(' · ')}</div></div></div>
      <div className="card pad0 list">
        {members.map(m => {
          const ms = monthSplit.members.find(x => x.id === m.id)!;
          const c = compliance(m.id, done, tasks, month, today, weekStart);
          const delta = cur && prev ? (cur.shares[m.id] ?? 0) - (prev.shares[m.id] ?? 0) : 0;
          const fav = best(m);
          return (
            <div key={m.id} className="li" style={{ alignItems: 'flex-start' }}>
              <Avatar m={m} />
              <div className="grow small" style={{ display: 'grid', gap: 2 }}>
                <b style={{ fontSize: 15 }}>{m.name}</b>
                <span>⏱ {minutesLabel(ms.minutes)} בבית · {ms.count} מטלות</span>
                <span>✓ עמידה במטלות: {c.pct === null ? '—' : `${c.pct}%`}{c.doneByOther ? ` · ${c.doneByOther} בוצעו ע״י בן/בת הזוג` : ''}</span>
                <span>⏰ {lateCount(m.id)} בוצעו באיחור · {open(m.id)} פתוחות עכשיו</span>
                {fav && <span>⭐ הכי הרבה: {fav.emoji} {fav.name}</span>}
              </div>
              {delta !== 0 && prev?.total ? <span className={`pill ${delta > 0 ? 'ok' : 'late'}`}>{delta > 0 ? `▲${delta}` : `▼${-delta}`}</span> : null}
            </div>
          );
        })}
      </div>
      <a className="btn soft block" href="#/summary">לסיכום השבועי ←</a>
    </div>
  );
}

export function Summary({ route }: { route: Route }) {
  const { members, me, today, weekStart } = useHome();
  const summaries = useKind('summary').sort((a, b) => b.week.localeCompare(a.week));
  const done = useKind('done'), tasks = useKind('task'), expenses = useKind('expense'), products = useKind('product'), overrides = useKind('phrase');
  const live = useMemo(() => buildWeekSummary({ members, done, tasks, expenses, missingProducts: products.filter(p => p.status !== 'ok' && p.status !== 'bought').length, overrides, today, weekStart, rand: () => 0.42 }), [members, done, tasks, expenses, products, overrides, today, weekStart]);
  const pick = route.q.get('week');
  const [sel, setSel] = useState<string>(pick ?? 'live');
  const s: WeekSummary = sel === 'live' ? live : summaries.find(x => x.week === sel) ?? live;
  const line = s.lines[me.id];
  const missing = products.filter(p => p.status === 'out' || p.status === 'low');
  const nextWeek = tasks.filter(t => !t.archived && t.due && t.due > today && t.due <= addDays(today, 7));
  const thisWeekDone = done.filter(d => d.day >= s.week && d.day <= addDays(s.week, 6));

  return (
    <div className="stack">
      <Top title="סיכום שבועי" sub={`שבוע ${shortDate(s.week)}–${shortDate(addDays(s.week, 6))}`} back="#/more" />
      <div className="summary-brand"><Logo size={56} /><div className="grow"><div className="t">נדנדב · השבוע שלכם</div><div className="s">בית אחד. שני אנשים. אחריות משותפת.</div></div></div>
      <div className="chips">
        <button className={`chip ${sel === 'live' ? 'on' : ''}`} onClick={() => setSel('live')}>השבוע (עד עכשיו)</button>
        {summaries.map(x => <button key={x.id} className={`chip ${sel === x.week ? 'on' : ''}`} onClick={() => setSel(x.week)}>{shortDate(x.week)}</button>)}
      </div>
      {line && (
        <div className="card stack s">
          <div className="display" style={{ fontSize: 24, lineHeight: 1.2 }}>{line.title}</div>
          <div className="pre">{line.body}</div>
        </div>
      )}
      <div className="card">
        <div className="grid2">
          {members.map(m => (
            <div key={m.id} className="stack s" style={{ padding: 4 }}>
              <div className="row"><Avatar m={m} size="sm" /><b>{m.name}</b>{s.leader === m.id && <span>🏆</span>}</div>
              <div className="display num" style={{ fontSize: 36, color: m.color, lineHeight: 1 }}>{s.shares[m.id] ?? 0}%</div>
              <div className="small muted">{s.counts[m.id] ?? 0} מטלות · {minutesLabel(s.minutes[m.id] ?? 0)}</div>
              <div className="small muted">עמידה: {s.compliance[m.id] === null || s.compliance[m.id] === undefined ? '—' : `${s.compliance[m.id]}%`} · באיחור: {s.late[m.id] ?? 0}</div>
              <div className="small muted">פתוחות: {s.open[m.id] ?? 0}</div>
            </div>
          ))}
        </div>
      </div>
      <div className="stat-tiles">
        <div className="tile"><span className="v num">{money(s.spent)}</span><span className="k">הוצאות השבוע</span></div>
        <div className="tile"><span className="v num">{missing.length}</span><span className="k">עדיין חסרים</span></div>
        <div className="tile"><span className="v num">{nextWeek.length}</span><span className="k">מטלות לשבוע הבא</span></div>
      </div>
      {thisWeekDone.length > 0 && (
        <>
          <SectionTitle title="הישגים השבוע" />
          <div className="card small stack s">
            {members.map(m => {
              const mine = thisWeekDone.filter(d => d.by === m.id);
              if (!mine.length) return <div key={m.id}>{m.name}: עדיין מחכים לסימן חיים 😉</div>;
              const pts = mine.reduce((a, d) => a + d.points, 0);
              const onTime = mine.filter(d => !d.late).length;
              const covered = mine.filter(d => d.responsible && d.responsible !== m.id).length;
              return <div key={m.id}><b>{m.name}</b>: {pts} נקודות · {onTime} בזמן{covered ? ` · ${covered} במקום בן/בת הזוג` : ''}</div>;
            })}
          </div>
        </>
      )}
      <p className="muted tiny center">בכל מוצאי שבת ב-20:00 נשלח לשניכם סיכום אישי. השבוע החדש מתחיל ביום {weekStart === 0 ? 'ראשון' : weekStart === 1 ? 'שני' : 'שבת'}; היסטוריה ומטלות פתוחות לא מתאפסות.</p>
    </div>
  );
}

// ---------------- Achievements & rewards ----------------

interface Medal { id: string; emoji: string; name: (m: Member) => string; desc: string; test: (mine: Completion[], all: Completion[], m: Member) => boolean }

const catCount = (mine: Completion[], cat: string) => mine.filter(d => d.category === cat).length;
const MEDALS: Medal[] = [
  { id: 'first', emoji: '🌱', name: () => 'צעד ראשון', desc: 'מטלה ראשונה', test: mine => mine.length >= 1 },
  { id: 'clean', emoji: '👑', name: m => g(m, 'מלכת הניקיון', 'מלך הניקיון'), desc: '20 מטלות ניקיון', test: mine => catCount(mine, 'cleaning') >= 20 },
  { id: 'laundry', emoji: '🧺', name: m => g(m, 'אלופת הכביסה', 'אלוף הכביסה'), desc: '15 מטלות כביסה', test: mine => catCount(mine, 'laundry') >= 15 },
  { id: 'kitchen', emoji: '🍳', name: m => g(m, 'מצילת המטבח', 'מציל המטבח'), desc: '20 מטלות מטבח', test: mine => catCount(mine, 'kitchen') >= 20 },
  { id: 'admin', emoji: '🗂️', name: m => g(m, 'מנהלת הבית', 'מנהל הבית'), desc: '10 מטלות ניהול ותכנון', test: mine => catCount(mine, 'admin') >= 10 },
  { id: 'hundred', emoji: '💯', name: () => '100 מטלות', desc: '100 מטלות בסך הכול', test: mine => mine.length >= 100 },
  { id: 'cover', emoji: '🦸', name: m => g(m, 'גיבורת המשמרת', 'גיבור המשמרת'), desc: '5 מטלות במקום בן/בת הזוג', test: (mine, _a, m) => mine.filter(d => d.responsible && d.responsible !== m.id).length >= 5 },
  { id: 'ontime', emoji: '⏱️', name: () => 'שבוע בלי איחורים', desc: 'שבוע עם 5+ מטלות ואפס איחורים', test: mine => weeksOf(mine).some(w => w.length >= 5 && w.every(d => !d.late)) },
  { id: 'streak7', emoji: '🔥', name: () => 'רצף של 7 ימים', desc: 'מטלה כל יום, 7 ימים ברצף', test: mine => longestStreak(mine) >= 7 },
  { id: 'back', emoji: '📈', name: m => g(m, 'הפסיקה להתעלם', 'הפסיק להתעלם'), desc: 'שבוע עם שיפור של 20+ נקודות אחוז', test: (_mine, all, m) => improved(all, m.id) },
  { id: 'partner', emoji: '🤝', name: m => g(m, 'שותפת השנה', 'שותף השנה'), desc: '45%+ מהמטלות בשנה, 100+ מטלות', test: (mine, all) => mine.length >= 100 && mine.length / Math.max(1, all.length) >= 0.45 }
];

function weeksOf(list: Completion[]): Completion[][] {
  const m = new Map<string, Completion[]>();
  for (const d of list) { const w = weekStartOf(d.day); m.set(w, [...(m.get(w) ?? []), d]); }
  return [...m.values()];
}
function longestStreak(list: Completion[]): number {
  const days = [...new Set(list.map(d => d.day))].sort();
  let best = 0, run = 0, prev = '';
  for (const d of days) { run = prev && addDays(prev, 1) === d ? run + 1 : 1; best = Math.max(best, run); prev = d; }
  return best;
}
function improved(all: Completion[], id: string): boolean {
  const weeks = [...new Set(all.map(d => weekStartOf(d.day)))].sort();
  let prev: number | null = null;
  for (const w of weeks) {
    const inW = all.filter(d => weekStartOf(d.day) === w);
    const share = (inW.filter(d => d.by === id).length / inW.length) * 100;
    if (prev !== null && share - prev >= 20) return true;
    prev = share;
  }
  return false;
}

export function Achievements() {
  const { members, me, today, household, weekStart } = useHome();
  const done = useKind('done');
  const rewards = useKind('reward');
  const trips = useKind('trip');
  const [adding, setAdding] = useState(false);
  const [r, setR] = useState({ title: '', cost: 300, emoji: '🎁' });
  const earned = (id: string) => done.filter(d => d.by === id && d.approved !== false).reduce((a, d) => a + d.points, 0);
  const spent = (id: string) => rewards.reduce((a, x) => a + x.redemptions.filter(y => y.by === id).length * x.cost, 0);
  const avail = (id: string) => earned(id) - spent(id);
  const ws = weekStartOf(today, weekStart);
  const weekPts = (id: string) => done.filter(d => d.by === id && d.day >= ws).reduce((a, d) => a + d.points, 0);
  const monthPts = (id: string) => done.filter(d => d.by === id && d.day >= monthStartOf(today)).reduce((a, d) => a + d.points, 0);
  const champ = (f: (id: string) => number) => { const s = [...members].sort((a, b) => f(b.id) - f(a.id)); return s[0] && f(s[0].id) > (s[1] ? f(s[1].id) : 0) ? s[0] : undefined; };
  const wChamp = champ(weekPts), mChamp = champ(monthPts);
  const goal = household.weeklyGoal ?? 1500;
  const together = members.reduce((a, m) => a + weekPts(m.id), 0);
  if (!household.gamification) return <div className="stack"><Top title="הישגים ופרסים" back="#/more" /><div className="card"><Empty emoji="🎮" title="המשחק כבוי">אפשר להפעיל בהגדרות ← משק בית.</Empty></div></div>;

  return (
    <div className="stack">
      <Top title="הישגים ופרסים" back="#/more" />
      <div className="grid2">
        {members.map(m => (
          <div key={m.id} className="card stack s center" style={{ justifyItems: 'center' }}>
            <Avatar m={m} size="lg" />
            <b>{m.name}</b>
            <div className="display num" style={{ fontSize: 34, color: m.color, lineHeight: 1 }}>{avail(m.id)}</div>
            <div className="tiny muted">נקודות זמינות · {earned(m.id)} סה״כ</div>
          </div>
        ))}
      </div>
      <div className="stat-tiles" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <div className="tile"><span className="v">{wChamp ? `🏆 ${wChamp.name}` : '—'}</span><span className="k">{wChamp ? g(wChamp, 'אלופת', 'אלוף') : 'אלוף/ת'} הבית השבועי</span></div>
        <div className="tile"><span className="v">{mChamp ? `🥇 ${mChamp.name}` : '—'}</span><span className="k">{mChamp ? g(mChamp, 'אלופת', 'אלוף') : 'אלוף/ת'} החודש</span></div>
      </div>
      <div className="card stack s">
        <div className="row between"><b>יעד זוגי שבועי</b><button className="btn xs ghost" onClick={() => { const v = prompt('יעד נקודות משותף לשבוע', String(goal)); if (v && Number(v) > 0) void patch('household', 'main', { weeklyGoal: Number(v) }); }}>שינוי</button></div>
        <div className="progress"><i style={{ width: `${Math.min(100, (together / goal) * 100)}%` }} /></div>
        <div className="small muted">{together} / {goal} נקודות יחד{together >= goal ? ' · הושג! 🎉 זמן לפרס משותף' : ''}</div>
      </div>
      <SectionTitle title="מדליות" />
      {members.map(m => {
        const mine = done.filter(d => d.by === m.id);
        return (
          <div key={m.id}>
            <div className="label" style={{ margin: '0 4px 6px' }}>{m.name}</div>
            <div className="grid3">
              {MEDALS.map(md => { const ok = md.test(mine, done, m); return <div key={md.id} className={`medal ${ok ? '' : 'locked'}`}><div className="m">{md.emoji}</div><div className="n">{md.name(m)}</div><div className="d">{md.desc}</div></div>; })}
              {trips.filter(t => t.by === m.id && t.endedAt).length >= 5 && <div className="medal"><div className="m">🛒</div><div className="n">{g(m, 'גיבורת הסופר', 'גיבור הסופר')}</div><div className="d">5 קניות</div></div>}
            </div>
          </div>
        );
      })}
      <SectionTitle title="פרסים זוגיים" action={<button onClick={() => setAdding(true)}>+ פרס</button>} />
      <div className="card pad0 list">
        {rewards.length === 0 && <Empty emoji="🎁" title="עוד אין פרסים">בוחרים יחד פרסים, ומממשים בנקודות.</Empty>}
        {rewards.map(x => (
          <div key={x.id} className="li">
            <span style={{ fontSize: 24 }}>{x.emoji ?? '🎁'}</span>
            <span className="grow"><div className="t">{x.title}</div><div className="s">{x.cost} נק׳{x.redemptions.length ? ` · מומש ${x.redemptions.length} פעמים` : ''}</div></span>
            <button className="btn sm primary" disabled={avail(me.id) < x.cost} onClick={async () => { await patch('reward', x.id, { redemptions: [...x.redemptions, { by: me.id, at: Date.now() }] }); await mutate([{ kind: 'activity', id: newId('a'), type: 'put', data: { by: me.id, at: Date.now(), type: 'reward', text: `${g(me, 'מימשה', 'מימש')} פרס: ${x.emoji ?? ''} ${x.title}` } }]); toast(`🎉 ${x.title}! תהנו`); }}>מימוש</button>
          </div>
        ))}
      </div>
      <Sheet open={adding} onClose={() => setAdding(false)} title="פרס חדש">
        <div className="stack">
          <div className="chips" style={{ flexWrap: 'wrap' }}>{REWARD_IDEAS.map(i => <button key={i.title} className="chip" onClick={() => setR(i)}>{i.emoji} {i.title}</button>)}</div>
          <div className="row"><input className="input" style={{ width: 64, textAlign: 'center' }} value={r.emoji} onChange={e => setR({ ...r, emoji: e.target.value })} /><input className="input grow" placeholder="שם הפרס" value={r.title} onChange={e => setR({ ...r, title: e.target.value })} /></div>
          <Field label="עלות בנקודות"><input className="input" type="number" value={r.cost} onChange={e => setR({ ...r, cost: Number(e.target.value) || 0 })} /></Field>
          <button className="btn primary block" disabled={!r.title.trim()} onClick={async () => { await put('reward', newId('w'), { ...r, title: r.title.trim(), redemptions: [], createdAt: Date.now() }); setAdding(false); setR({ title: '', cost: 300, emoji: '🎁' }); }}>הוספה</button>
        </div>
      </Sheet>
      <p className="muted tiny center">נקודות: לפי משקל המטלה (מאמץ × זמן), בונוס 20% על ביצוע בזמן.</p>
    </div>
  );
}
