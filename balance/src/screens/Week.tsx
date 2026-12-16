import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { repo } from '../data/repo';
import { useProfile, useSettings, useTargets } from '../data/hooks';
import { MISSIONS, missionProgress, summarizeWeek } from '../domain/weekly';
import { fastLoss } from '../domain/safety';
import { addDays, dayKey, shortDate, weekStart } from '../lib/dates';
import { int, ml, one } from '../lib/format';
import { Icon } from '../components/Icon';
import { Bar, Top } from '../components/ui';
import { go, useRoute } from '../router';

export function Week() {
  const { q } = useRoute();
  const today = dayKey();
  const thisWeek = weekStart(today);
  const ws = q.get('w') ?? thisWeek;
  const end = addDays(ws, 6);
  const p = useProfile();
  const t = useTargets();
  const s = useSettings();
  const data = useLiveQuery(async () => {
    return {
      start: ws,
      meals: await db.meals.where('date').between(ws, end, true, true).toArray(),
      water: await db.water.where('date').between(ws, end, true, true).toArray(),
      checkins: await db.checkins.where('date').between(ws, end, true, true).toArray(),
      workouts: await db.workouts.where('date').between(ws, end, true, true).toArray(),
      cravings: await db.cravings.where('date').between(ws, end, true, true).toArray(),
      prevCheckins: await db.checkins.where('date').between(addDays(ws, -7), addDays(ws, -1), true, true).toArray()
    };
  }, [ws]);
  if (!p || !t || !data) return null;
  const sum = summarizeWeek(data, t, p);
  const current = ws === thisWeek;
  const chosen = s.missions[ws];
  const nextWs = addDays(ws, 7);
  const nextChosen = s.missions[nextWs];
  const change = sum.weightAvg !== undefined && sum.prevWeightAvg !== undefined ? sum.weightAvg - sum.prevWeightAvg : undefined;
  const choose = (week: string, code: string) => repo.patchSettings({ missions: { ...s.missions, [week]: { code } } });

  return (
    <div className="stack">
      <Top title="סיכום שבועי" sub={`${shortDate(ws)}–${shortDate(end)}${current ? ' · השבוע' : ''}`} back action={
        <div className="row" style={{ gap: 6 }}>
          <button className="icon-btn" aria-label="שבוע קודם" onClick={() => go('week', { w: addDays(ws, -7) }, true)}><Icon name="back" /></button>
          <button className="icon-btn" aria-label="שבוע הבא" disabled={current} onClick={() => go('week', { w: nextWs === thisWeek ? undefined : nextWs }, true)}><Icon name="chev" /></button>
        </div>} />

      <div className="grid2">
        <Stat label="ממוצע משקל" value={sum.weightAvg ? `${one(sum.weightAvg)} ק״ג` : '—'} sub={change !== undefined ? `${change > 0 ? '+' : ''}${one(change)} משבוע קודם` : 'אין השוואה'} />
        <Stat label="אימונים" value={`${sum.workouts}`} sub={`${sum.strength} מתוכם כוח`} />
        <Stat label="ממוצע חלבון" value={sum.avgProtein ? `${int(sum.avgProtein)} ג׳` : '—'} sub={`יעד ${t.protein} ג׳`} />
        <Stat label="ממוצע מים" value={sum.avgWater ? ml(sum.avgWater) : '—'} sub={`יעד ${ml(t.waterMl)}`} />
        <Stat label="ימים מתועדים" value={`${sum.daysLogged} / 7`} sub="לפחות 2 ארוחות" />
        <Stat label="רגעי ״בא לי מתוק״" value={`${sum.cravings}`} sub="לגיטימי לגמרי" />
      </div>

      {change !== undefined && change > 0 && <div className="note info small"><Icon name="info" size={18} />עלייה קטנה בממוצע יכולה לנבוע ממים, מחזור או אימוני כוח. מסתכלים על המגמה לאורך כמה שבועות.</div>}
      {fastLoss(sum.prevWeightAvg, sum.weightAvg) && <div className="note care small"><Icon name="heart" size={18} />הירידה השבוע מהירה מהמומלץ. כדאי לוודא שאת אוכלת מספיק, ולשמור על קצב של עד חצי ק״ג בשבוע.</div>}

      {sum.best && <div className="card sage"><div className="kicker">מה הצליח במיוחד</div><div>{sum.best}</div></div>}
      <div className="card"><div className="kicker">נקודה אחת לשיפור</div><div>{sum.improve}</div></div>

      {current && chosen && MISSIONS[chosen.code] && (
        <div className="card rose stack" style={{ gap: 8 }}>
          <div className="kicker">המשימה של השבוע</div>
          <div className="mid display">{MISSIONS[chosen.code].text}</div>
          <Bar value={missionProgress(chosen.code, sum) / MISSIONS[chosen.code].target} tone="sage" label="התקדמות במשימה" />
          <div className="faint">{missionProgress(chosen.code, sum)} מתוך {MISSIONS[chosen.code].target} {MISSIONS[chosen.code].unit}</div>
        </div>
      )}

      {(() => {
        const target = current && !chosen ? ws : !current && ws === addDays(thisWeek, -7) && !nextChosen ? nextWs : undefined;
        if (!target) return null;
        return (
          <div className="card stack">
            <div className="kicker">משימה אחת בלבד ל{target === thisWeek ? 'שבוע הזה' : 'שבוע הבא'}</div>
            <div className="mid display">{sum.mission.text}</div>
            <button className="btn" onClick={() => choose(target, sum.mission.code)}>זו המשימה שלי</button>
            <details><summary className="faint" style={{ cursor: 'pointer' }}>בחירת משימה אחרת</summary>
              <div className="chips" style={{ marginTop: 8 }}>
                {Object.values(MISSIONS).filter(m => m.code !== sum.mission.code).map(m => (
                  <button key={m.code} className="chip" onClick={() => choose(target, m.code)}>{m.text}</button>
                ))}
              </div>
            </details>
          </div>
        );
      })()}
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return <div className="card"><div className="kicker">{label}</div><div className="mid num">{value}</div>{sub && <div className="faint">{sub}</div>}</div>;
}
