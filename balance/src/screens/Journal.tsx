import type { Meal } from '../data/types';
import { repo } from '../data/repo';
import { useMealsOn, usePhotoUrl, useTargets, useWaterOn } from '../data/hooks';
import { MEAL_LABEL, dayTotals, mealTotals } from '../domain/nutrition';
import { GRADE_LABEL, dayNotes, scoreDay } from '../domain/feedback';
import { addDays, dayKey, dayLabel } from '../lib/dates';
import { int, ml, one } from '../lib/format';
import { uid } from '../lib/id';
import { Icon } from '../components/Icon';
import { Bar, Empty, Notes, Top } from '../components/ui';
import { go, toast, useRoute } from '../router';
import { NutrientTable } from './AddMeal';

export function Journal() {
  const { q } = useRoute();
  const today = dayKey();
  const date = q.get('date') ?? today;
  const meals = useMealsOn(date);
  const water = useWaterOn(date);
  const t = useTargets();
  if (!t) return null;
  const waterMl = water.reduce((a, w) => a + w.ml, 0);
  const closed = date < today || new Date().getHours() >= 20;
  const sc = scoreDay({ meals, waterMl, targets: t, closed });
  const tot = dayTotals(meals);
  const setDate = (d: string) => go('journal', { date: d === today ? undefined : d }, true);

  return (
    <div className="stack">
      <Top title="יומן" sub={dayLabel(date)} action={
        <div className="row" style={{ gap: 6 }}>
          <button className="icon-btn" aria-label="יום קודם" onClick={() => setDate(addDays(date, -1))}><Icon name="back" /></button>
          <button className="icon-btn" aria-label="יום הבא" disabled={date >= today} onClick={() => setDate(addDays(date, 1))}><Icon name="chev" /></button>
        </div>} />

      <div className="card">
        <div className="row between">
          <div>
            <div className="kicker">הערכת היום</div>
            <div className="mid display">{GRADE_LABEL[sc.grade]}</div>
          </div>
          <div className="center">
            <div className="mid num">{int(tot.kcal)}</div>
            <div className="faint">מתוך {t.kcal} קק״ל</div>
          </div>
        </div>
        <div className="stack" style={{ gap: 8, marginTop: 12 }}>
          {sc.parts.map(p => (
            <div key={p.key} className="row small">
              <span style={{ width: 96 }} className="muted">{p.label}</span>
              <div className="grow"><Bar value={p.value} tone={p.value >= 0.85 ? 'sage' : ''} label={p.label} /></div>
            </div>
          ))}
        </div>
        <div className="faint" style={{ marginTop: 8 }}>ההערכה מבוססת על כמה מדדים יחד, ולא רק על קלוריות. מתוקים לא מורידים ציון.</div>
      </div>

      <Notes notes={dayNotes({ meals, waterMl, targets: t, closed })} />

      {meals.length === 0 && <Empty>עוד אין ארוחות ביום הזה.</Empty>}
      {meals.map(m => <MealCard key={m.id} m={m} date={date} />)}

      <button className="btn block" onClick={() => go('add', { date: date === today ? undefined : date })}><Icon name="plus" /> הוספת ארוחה</button>

      {meals.length > 0 && <div className="card"><h3>סך הכל ביום</h3><NutrientTable n={tot} />
        <div className="macro" style={{ marginTop: 8 }}><span>ירקות ופירות: <b>{one(tot.produce)}</b> מנות</span><span>מים: <b>{ml(waterMl)}</b></span></div></div>}
    </div>
  );
}

function MealCard({ m, date }: { m: Meal; date: string }) {
  const url = usePhotoUrl(m.photoId);
  const n = mealTotals(m);
  return (
    <div className="card">
      <div className="row">
        {url && <img src={url} alt="" className="thumb" />}
        <button className="li-main grow" style={{ border: 0, background: 'none', textAlign: 'start', padding: 0 }} onClick={() => go('add', { edit: m.id, date })}>
          <div className="row between"><b style={{ fontWeight: 500 }}>{MEAL_LABEL[m.type]}</b><span className="faint num">{m.time}</span></div>
          <div className="small muted">{m.items.map(i => i.name).join(' · ')}</div>
          <div className="macro"><span><b>{int(n.kcal)}</b> קק״ל</span><span><b>{one(n.protein)}</b> חלבון</span><span><b>{one(n.carbs)}</b> פחמ׳</span><span><b>{one(n.fat)}</b> שומן</span>
            {m.items.some(i => i.estimate) && <span className="tag">משוער</span>}</div>
          {m.note && <div className="faint">{m.note}</div>}
        </button>
      </div>
      <div className="row" style={{ marginTop: 8, gap: 4 }}>
        <button className="btn small text" onClick={() => go('add', { edit: m.id, date })}><Icon name="edit" size={16} /> עריכה</button>
        <button className="btn small text" onClick={async () => {
          await repo.saveMeal({ ...m, id: undefined, createdAt: undefined, photoId: undefined, date: dayKey(), items: m.items.map(i => ({ ...i, id: uid() })) });
          toast('שוכפל להיום');
        }}><Icon name="copy" size={16} /> שכפול להיום</button>
        <span className="grow" />
        <button className="btn small text" style={{ color: 'var(--ink-3)' }} onClick={async () => { if (confirm('למחוק את הארוחה?')) await repo.deleteMeal(m.id); }}><Icon name="trash" size={16} /></button>
      </div>
    </div>
  );
}
