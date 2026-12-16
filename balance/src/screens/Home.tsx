import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { repo } from '../data/repo';
import { useCheckins, useClock, useMealsOn, useMealsRange, useProfile, useSettings, useTargets, useWaterOn } from '../data/hooks';
import { dayTotals } from '../domain/nutrition';
import { quoteOfDay } from '../domain/motivation';
import { streak } from '../domain/streak';
import { safetySignals, PRO_TEXT } from '../domain/safety';
import { MISSIONS } from '../domain/weekly';
import { addDays, dayKey, daysOf, greeting, weekStart } from '../lib/dates';
import { int, kg, ml, one } from '../lib/format';
import { Bar, Ring } from '../components/ui';
import { Icon } from '../components/Icon';
import { go } from '../router';
import { TemplatePickerSheet } from '../components/Templates';
import { useState } from 'react';

export function Home() {
  const now = useClock();
  const [picker, setPicker] = useState(false);
  const today = dayKey(now);
  const p = useProfile();
  const t = useTargets();
  const s = useSettings();
  const meals = useMealsOn(today);
  const water = useWaterOn(today);
  const checkins = useCheckins();
  const week = daysOf(addDays(today, -6), 7);
  const weekMeals = useMealsRange(week[0], today);
  const workoutsToday = useLiveQuery(() => db.workouts.where('date').equals(today).toArray(), [today]) ?? [];
  const tracked = useLiveQuery(async () => {
    const from = addDays(today, -400);
    const days = new Set<string>();
    for (const tb of [db.meals, db.water, db.checkins, db.workouts]) {
      (await tb.where('date').between(from, today, true, true).toArray()).forEach(r => days.add(r.date));
    }
    return days;
  }, [today]) ?? new Set<string>();

  if (!p || !t) return null;
  const tot = dayTotals(meals);
  const waterMl = water.reduce((a, w) => a + w.ml, 0);
  const weights = checkins.filter(c => c.weight);
  const current = weights.length ? weights[weights.length - 1].weight! : p.startWeight;
  const goal = current > p.goalWeight ? p.goalWeight : p.finalWeight;
  const left = Math.max(0, current - goal);
  const progress = p.startWeight > goal ? (p.startWeight - current) / (p.startWeight - goal) : 1;
  const st = streak(tracked, today);
  const signals = safetySignals(week, weekMeals, checkins, t);
  const showSafety = signals.length > 0 && (!s.safetyDismissedAt || Date.now() - s.safetyDismissedAt > 3 * 86400e3);
  const mission = s.missions[weekStart(today)];

  return (
    <div className="stack">
      <header className="top">
        <div className="grow">
          <h1>{greeting(now)}{p.name ? `, ${p.name}` : ''}</h1>
          <div className="sub">{st > 0 ? `${st} ימים ברצף של מעקב` : 'יום חדש, התחלה חדשה'}</div>
        </div>
        <button className="icon-btn" aria-label="הגדרות" onClick={() => go('settings')}><Icon name="gear" /></button>
      </header>

      {s.motivation && <div className="card rose display" style={{ fontSize: 18, lineHeight: 1.45 }}>״{quoteOfDay(today)}״</div>}

      {showSafety && (
        <div className="card amber stack" style={{ gap: 8 }}>
          <div className="row"><Icon name="heart" /><b style={{ fontWeight: 500 }}>רצינו לבדוק שאת בסדר</b></div>
          {signals.map(x => <div key={x} className="small">{x}</div>)}
          <div className="small">כדאי לשתף רופאה או דיאטנית, ולוודא שאת אוכלת מספיק. {PRO_TEXT}</div>
          <button className="btn small ghost" onClick={() => repo.patchSettings({ safetyDismissedAt: Date.now() })}>הבנתי, תודה</button>
        </div>
      )}

      <button className="card card-link" onClick={() => go('body')}>
        <div className="grow">
          <div className="kicker">משקל נוכחי · יעד {kg(goal)}</div>
          <div className="row" style={{ alignItems: 'baseline', gap: 8 }}>
            <span className="big num">{one(current)}</span><span className="muted">ק״ג</span>
            <span className="grow" />
            <span className="small muted">{left > 0 ? `עוד ${kg(left)}` : 'הגעת ליעד'}</span>
          </div>
          <div style={{ marginTop: 10 }}><Bar value={progress} tone="sage" label="התקדמות ליעד" /></div>
          <div className="faint" style={{ marginTop: 4 }}>{int(Math.max(0, Math.min(1, progress)) * 100)}% מהדרך ליעד{current > p.goalWeight ? ' הראשון' : ''}</div>
        </div>
      </button>

      <div className="card">
        <div className="row" style={{ gap: 16 }}>
          <Ring value={tot.kcal / t.kcal} size={124} label={`${int(tot.kcal)} מתוך ${t.kcal} קלוריות`}>
            <div className="mid num">{int(tot.kcal)}</div>
            <div className="faint">מתוך {int(t.kcal)}</div>
            <div className="faint">קק״ל</div>
          </Ring>
          <div className="grow stack" style={{ gap: 10 }}>
            <Metric label="חלבון" value={`${int(tot.protein)} / ${t.protein} ג׳`} v={tot.protein / t.protein} />
            <Metric label="ירקות ופירות" value={`${one(tot.produce)} / ${t.produce} מנות`} v={tot.produce / t.produce} tone="sage" />
            <Metric label="סיבים" value={`${int(tot.fiber)} / ${t.fiber} ג׳`} v={tot.fiber / t.fiber} tone="amber" />
          </div>
        </div>
        <div className="grid2" style={{ marginTop: 14 }}>
          <button className="btn hero-btn" style={{ fontSize: 16 }} onClick={() => go('add')}><Icon name="plus" /> מה אכלתי?</button>
          <button className="btn hero-btn sage" style={{ fontSize: 16 }} onClick={() => setPicker(true)}><Icon name="pot" /> ארוחה קבועה</button>
        </div>
      </div>

      <div className="grid2">
        <button className="card card-link" style={{ flexDirection: 'column', alignItems: 'stretch' }} onClick={() => go('water')}>
          <div className="row"><span className="bubble water"><Icon name="drop" /></span><span className="kicker">מים</span></div>
          <div className="mid num">{ml(waterMl)}</div>
          <Bar value={waterMl / t.waterMl} tone="water" label="מים" />
          <div className="faint">מתוך {ml(t.waterMl)}</div>
        </button>
        <button className="card card-link" style={{ flexDirection: 'column', alignItems: 'stretch' }} onClick={() => go('activity')}>
          <div className="row"><span className="bubble sage"><Icon name="dumbbell" /></span><span className="kicker">אימון היום</span></div>
          <div className="mid">{workoutsToday.length ? 'בוצע' : 'עוד לא'}</div>
          <div className="faint">{workoutsToday.length ? `${workoutsToday.reduce((a, w) => a + w.minutes, 0)} דקות` : 'גם הליכה נחשבת'}</div>
        </button>
      </div>

      <div className="row" style={{ gap: 8 }}>
        <button className="btn soft grow" onClick={() => repo.addWater(250)}><Icon name="drop" size={18} /> +250 מ״ל</button>
        <button className="btn ghost grow" onClick={() => go('sweet')}><Icon name="candy" size={18} /> בא לי מתוק</button>
      </div>

      <button className="card card-link" onClick={() => go('ideas')}>
        <span className="bubble sage"><Icon name="sparkle" /></span>
        <div className="grow"><div>רעיונות לארוחה</div><div className="faint">מה לאכול עכשיו? הצעות ומתכונים, בחינם</div></div>
        <Icon name="chev" className="chev" />
      </button>

      {mission && MISSIONS[mission.code] && (
        <button className="card sage card-link" onClick={() => go('week')}>
          <span className="bubble sage"><Icon name="target" /></span>
          <div className="grow"><div className="kicker">המשימה של השבוע</div><div>{MISSIONS[mission.code].text}</div></div>
          <Icon name="chev" className="chev" />
        </button>
      )}
      {!mission && (
        <button className="card card-link" onClick={() => go('week')}>
          <span className="bubble"><Icon name="calendar" /></span>
          <div className="grow"><div>הסיכום השבועי</div><div className="faint">ובחירת משימה אחת לשבוע</div></div>
          <Icon name="chev" className="chev" />
        </button>
      )}
      <TemplatePickerSheet open={picker} onClose={() => setPicker(false)} onCreate={() => { setPicker(false); go('meals/edit'); }} />
    </div>
  );
}

function Metric({ label, value, v, tone = '' }: { label: string; value: string; v: number; tone?: '' | 'sage' | 'amber' }) {
  return (
    <div>
      <div className="row between small"><span className="muted">{label}</span><span className="num">{value}</span></div>
      <Bar value={v} tone={tone} label={label} />
    </div>
  );
}
