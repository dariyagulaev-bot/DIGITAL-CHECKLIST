import { useCheckins, useCravings, useMealsRange, useProfile, useTargets, useWaterRange, useWorkouts } from '../data/hooks';
import { dayTotals } from '../domain/nutrition';
import { weightAvg } from '../domain/weekly';
import { addDays, dayKey, daysOf, shortDate, weekStart, weekdayShort } from '../lib/dates';
import { int, one, pct } from '../lib/format';
import { Bars, LineChart } from '../components/Charts';
import { Icon } from '../components/Icon';
import { Top } from '../components/ui';
import { go } from '../router';

export function Progress() {
  const p = useProfile();
  const t = useTargets();
  const today = dayKey();
  const from = addDays(today, -83);
  const checkins = useCheckins();
  const meals = useMealsRange(from, today);
  const water = useWaterRange(from, today);
  const cravings = useCravings();
  const workouts = useWorkouts();
  if (!p || !t) return null;

  const weeks = Array.from({ length: 12 }, (_, i) => weekStart(addDays(today, -7 * (11 - i))));
  const weekly = weeks.map(ws => ({ label: shortDate(ws), v: weightAvg(checkins.filter(c => c.date >= ws && c.date <= addDays(ws, 6))) }));
  const meas = checkins.filter(c => c.waist || c.hips || c.belly).slice(-20);
  const last14 = daysOf(addDays(today, -13), 14);
  const perDay = last14.map(d => ({ d, tot: dayTotals(meals.filter(m => m.date === d)), water: water.filter(w => w.date === d).reduce((a, w) => a + w.ml, 0) }));
  const last30 = daysOf(addDays(today, -29), 30);
  const trackedDays = new Set([...meals.map(m => m.date), ...water.map(w => w.date), ...checkins.map(c => c.date)]);
  const trackRate = last30.filter(d => trackedDays.has(d)).length / 30;

  // Sleep ↔ cravings ↔ eating
  const withSleep = checkins.filter(c => c.sleep && c.date >= from);
  const group = (pred: (s: number) => boolean) => {
    const days = withSleep.filter(c => pred(c.sleep!)).map(c => c.date);
    if (!days.length) return undefined;
    const cr = days.reduce((a, d) => a + cravings.filter(c => c.date === d).length, 0) / days.length;
    const logged = days.map(d => dayTotals(meals.filter(m => m.date === d))).filter(x => x.meals >= 2);
    const kcal = logged.length ? logged.reduce((a, x) => a + x.kcal, 0) / logged.length : undefined;
    return { n: days.length, cr, kcal };
  };
  const poor = group(s => s <= 2), good = group(s => s >= 4);
  const strengthWeeks = weeks.slice(-8).map(ws => ({ label: shortDate(ws), v: workouts.filter(w => w.type === 'strength' && w.date >= ws && w.date <= addDays(ws, 6)).length }));

  return (
    <div className="stack">
      <Top title="התקדמות" />
      <div className="grid3">
        <button className="card card-link" style={{ flexDirection: 'column' }} onClick={() => go('body')}><Icon name="scale" /><span className="small">משקל</span></button>
        <button className="card card-link" style={{ flexDirection: 'column' }} onClick={() => go('activity')}><Icon name="dumbbell" /><span className="small">אימונים</span></button>
        <button className="card card-link" style={{ flexDirection: 'column' }} onClick={() => go('week')}><Icon name="calendar" /><span className="small">סיכום שבועי</span></button>
      </div>

      <div className="card">
        <h3>ממוצע משקל שבועי · 12 שבועות</h3>
        <LineChart label="ממוצע משקל שבועי" points={weekly} goal={p.goalWeight} goalLabel={`יעד ${one(p.goalWeight)}`} />
      </div>

      {meas.length > 0 && <div className="card">
        <h3>היקפים (ס״מ)</h3>
        <LineChart label="היקף מותניים וירכיים" points={meas.map(c => ({ label: shortDate(c.date), v: c.waist, v2: c.hips }))} />
        <div className="legend"><span><i style={{ background: 'var(--rose)' }} />מותניים</span><span><i style={{ background: 'var(--ink-3)' }} />ירכיים</span></div>
        {meas.length >= 2 && <div className="faint">
          {(['waist', 'hips', 'belly'] as const).map(k => {
            const v = meas.filter(c => c[k]);
            if (v.length < 2) return null;
            const diff = v[v.length - 1][k]! - v[0][k]!;
            return <span key={k} style={{ marginInlineEnd: 12 }}>{({ waist: 'מותניים', hips: 'ירכיים', belly: 'בטן' })[k]}: {diff > 0 ? '+' : ''}{one(diff)}</span>;
          })}
        </div>}
      </div>}

      <div className="card">
        <h3>חלבון · 14 ימים</h3>
        <Bars label="צריכת חלבון יומית" target={t.protein} points={perDay.map(x => ({ label: weekdayShort(x.d), v: x.tot.protein }))} />
      </div>
      <div className="card">
        <h3>מים · 14 ימים</h3>
        <Bars tone="bar-w" label="שתיית מים יומית" target={t.waterMl / 1000} unit="ל׳" points={perDay.map(x => ({ label: weekdayShort(x.d), v: x.water / 1000 }))} />
      </div>
      <div className="card">
        <h3>אימוני כוח בשבוע</h3>
        <Bars tone="bar-s" label="אימוני כוח בשבוע" target={p.strengthPerWeek} points={strengthWeeks} />
      </div>
      <div className="card row">
        <span className="bubble"><Icon name="check" /></span>
        <div className="grow"><div className="kicker">ימים עם מעקב · 30 יום</div><div className="mid num">{pct(trackRate)}</div></div>
      </div>

      <div className="card stack">
        <h3>שינה, חשק למתוק ואכילה</h3>
        {poor && good ? <>
          <div className="grid2">
            <div className="card soft"><div className="kicker">אחרי שינה טובה ({good.n})</div><div className="small">חשקים ביום: <b>{good.cr.toFixed(1)}</b></div><div className="small">קלוריות: <b>{good.kcal ? int(good.kcal) : '—'}</b></div></div>
            <div className="card soft"><div className="kicker">אחרי שינה חלשה ({poor.n})</div><div className="small">חשקים ביום: <b>{poor.cr.toFixed(1)}</b></div><div className="small">קלוריות: <b>{poor.kcal ? int(poor.kcal) : '—'}</b></div></div>
          </div>
          <div className="faint">{poor.cr > good.cr + 0.3 ? 'נראה שאחרי לילה קשה החשק למתוק גבוה יותר. בימים כאלה כדאי לתכנן מראש מתוק מדוד וארוחות מסודרות.' : 'עוד לא נראה קשר ברור. ככל שתדווחי יותר, התמונה תתבהר.'}</div>
        </> : <div className="faint">דווחי על איכות שינה במסך המשקל (גם בלילות טובים וגם בפחות), ואחרי כמה ימים יופיע כאן הקשר.</div>}
      </div>
    </div>
  );
}
