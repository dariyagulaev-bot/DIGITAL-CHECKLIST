import { useMemo, useState } from 'react';
import type { ActivityLevel, Pace, Profile } from '../data/types';
import { repo } from '../data/repo';
import { ACTIVITY_LABEL, PACE_LABEL, calcTargets, weeksToGoal } from '../domain/targets';
import { PRO_TEXT } from '../domain/safety';
import { NumField, Seg, Toggle } from '../components/ui';
import { Icon } from '../components/Icon';
import { dayKey } from '../lib/dates';
import { int, one } from '../lib/format';
import { uid } from '../lib/id';
import { go } from '../router';

export interface ProfileDraft {
  name: string;
  age?: number; heightCm?: number; weight?: number; goalWeight?: number; finalWeight?: number;
  activity: ActivityLevel; strengthPerWeek: number; pace: Pace;
  mealsPerDay: number; mealTimes: string[];
  trackMeasurements: boolean; trackPhotos: boolean;
  waterGoalMl: number; likes: string; dislikes: string;
}

// Pre-filled with the details she gave; everything is editable.
export const INITIAL_DRAFT: ProfileDraft = {
  name: '', age: 22, heightCm: 167, weight: 70, goalWeight: 65, finalWeight: 60,
  activity: 'light', strengthPerWeek: 3, pace: 'gentle',
  mealsPerDay: 4, mealTimes: ['08:30', '13:00', '16:30', '19:30'],
  trackMeasurements: true, trackPhotos: true, waterGoalMl: 2500, likes: '', dislikes: ''
};

export function draftValid(d: ProfileDraft, step = 99): string | undefined {
  if (step >= 1) {
    if (!d.age || d.age < 16 || d.age > 90) return 'גיל בין 16 ל־90';
    if (!d.heightCm || d.heightCm < 130 || d.heightCm > 210) return 'גובה בין 130 ל־210 ס״מ';
    if (!d.weight || d.weight < 35 || d.weight > 250) return 'משקל תקין בין 35 ל־250 ק״ג';
    if (!d.goalWeight || !d.finalWeight) return 'נא להזין יעדים';
    const bmiFinal = d.finalWeight / (d.heightCm / 100) ** 2;
    if (bmiFinal < 18.5) return 'היעד הסופי נמוך מהטווח הבריא לגובה שלך. כדאי לבחור יעד גבוה יותר או להתייעץ עם אשת מקצוע.';
  }
  return undefined;
}

export function profileFromDraft(d: ProfileDraft, prev?: Profile): Profile {
  const calc = calcTargets({
    age: d.age!, heightCm: d.heightCm!, weight: d.weight!, activity: d.activity,
    strengthPerWeek: d.strengthPerWeek, pace: d.pace, waterGoalMl: d.waterGoalMl
  });
  return {
    id: 'me', name: d.name.trim(), sex: 'female', age: d.age!, heightCm: d.heightCm!,
    startWeight: prev?.startWeight ?? d.weight!, startDate: prev?.startDate ?? dayKey(),
    goalWeight: d.goalWeight!, finalWeight: d.finalWeight!, activity: d.activity, strengthPerWeek: d.strengthPerWeek,
    pace: d.pace, mealsPerDay: d.mealsPerDay, mealTimes: d.mealTimes.slice(0, d.mealsPerDay),
    trackMeasurements: d.trackMeasurements, trackPhotos: d.trackPhotos, waterGoalMl: d.waterGoalMl,
    likes: d.likes, dislikes: d.dislikes,
    calculated: { kcal: calc.kcal, protein: calc.protein, carbs: calc.carbs, fat: calc.fat, fiber: calc.fiber, waterMl: calc.waterMl, produce: calc.produce },
    manual: prev?.manual, createdAt: prev?.createdAt ?? Date.now()
  };
}

export function ProfileFields({ d, set, step }: { d: ProfileDraft; set: (p: Partial<ProfileDraft>) => void; step: number | 'all' }) {
  const show = (n: number) => step === 'all' || step === n;
  return (
    <div className="stack">
      {show(1) && <>
        <label className="field"><span>איך לקרוא לך? (לא חובה)</span>
          <input className="input" value={d.name} onChange={e => set({ name: e.target.value })} autoComplete="given-name" /></label>
        <div className="grid2">
          <NumField label="גיל" value={d.age} onChange={v => set({ age: v })} min={16} max={90} />
          <NumField label="גובה" suffix="ס״מ" value={d.heightCm} onChange={v => set({ heightCm: v })} min={130} max={210} />
        </div>
        <NumField label="משקל נוכחי" suffix="ק״ג" value={d.weight} step={0.1} onChange={v => set({ weight: v })} min={35} max={250} />
        <div className="grid2">
          <NumField label="יעד ראשון" suffix="ק״ג" value={d.goalWeight} step={0.5} onChange={v => set({ goalWeight: v })} min={35} max={250} />
          <NumField label="יעד סופי" suffix="ק״ג" value={d.finalWeight} step={0.5} onChange={v => set({ finalWeight: v })} min={35} max={250} />
        </div>
      </>}
      {show(2) && <>
        <div className="field"><span>רמת פעילות ביום־יום</span>
          <div className="stack" style={{ gap: 8 }}>
            {(Object.keys(ACTIVITY_LABEL) as ActivityLevel[]).map(a => (
              <button key={a} className={`chip ${d.activity === a ? 'on' : ''}`} style={{ textAlign: 'start', borderRadius: 14, minHeight: 48 }} onClick={() => set({ activity: a })}>{ACTIVITY_LABEL[a]}</button>
            ))}
          </div>
        </div>
        <NumField label="אימוני כוח בשבוע" value={d.strengthPerWeek} onChange={v => set({ strengthPerWeek: v ?? 0 })} min={0} max={7} />
        <div className="field"><span>קצב ירידה רצוי</span>
          <Seg<Pace> value={d.pace} onChange={v => set({ pace: v })} options={[['gentle', PACE_LABEL.gentle], ['steady', PACE_LABEL.steady]]} label="קצב" />
          <span className="faint">לא מציעים קצב מהיר יותר: הוא פוגע במסת השריר ובאנרגיה, ולא מתאים במצב של לופוס.</span>
        </div>
      </>}
      {show(3) && <>
        <NumField label="מספר ארוחות ביום" value={d.mealsPerDay} onChange={v => {
          const n = Math.min(6, Math.max(2, v ?? 3));
          const times = [...d.mealTimes];
          while (times.length < n) times.push(['08:30', '13:00', '16:30', '19:30', '11:00', '21:30'][times.length]);
          set({ mealsPerDay: n, mealTimes: times });
        }} min={2} max={6} />
        <div className="field"><span>השעות שבהן את בדרך כלל אוכלת</span>
          <div className="grid2">
            {d.mealTimes.slice(0, d.mealsPerDay).map((t, i) => (
              <input key={i} type="time" className="input" value={t} aria-label={`ארוחה ${i + 1}`}
                onChange={e => { const m = [...d.mealTimes]; m[i] = e.target.value; set({ mealTimes: m }); }} />
            ))}
          </div>
        </div>
        <NumField label="כמות מים יומית רצויה" suffix="מ״ל" value={d.waterGoalMl} step={250} onChange={v => set({ waterGoalMl: v ?? 2000 })} min={1000} max={4500} />
      </>}
      {show(4) && <>
        <div className="card soft stack" style={{ gap: 4 }}>
          <Toggle label="מעקב היקפים" hint="מותניים, ירכיים ובטן. מראה התקדמות גם כשהמשקל עומד." checked={d.trackMeasurements} onChange={v => set({ trackMeasurements: v })} />
          <Toggle label="תמונות התקדמות" hint="נשמרות רק במכשיר שלך" checked={d.trackPhotos} onChange={v => set({ trackPhotos: v })} />
        </div>
        <label className="field"><span>מאכלים שאת אוהבת</span>
          <textarea className="input" value={d.likes} placeholder="לדוגמה: סלמון, יוגורט, ענבים, שוקולד מריר" onChange={e => set({ likes: e.target.value })} /></label>
        <label className="field"><span>מאכלים שאת לא אוהבת</span>
          <textarea className="input" value={d.dislikes} placeholder="לדוגמה: כוסברה, טופו" onChange={e => set({ dislikes: e.target.value })} /></label>
      </>}
    </div>
  );
}

export function TargetsSummary({ d }: { d: ProfileDraft }) {
  const c = useMemo(() => calcTargets({
    age: d.age!, heightCm: d.heightCm!, weight: d.weight!, activity: d.activity, strengthPerWeek: d.strengthPerWeek, pace: d.pace, waterGoalMl: d.waterGoalMl
  }), [d]);
  const weeks = weeksToGoal(d.weight!, d.goalWeight!, c.weeklyLossKg);
  return (
    <div className="stack">
      <div className="card center">
        <div className="kicker">יעד קלורי יומי משוער</div>
        <div className="big num">{int(c.kcal)} <span className="mid muted">קק״ל</span></div>
        <div className="faint">הוצאה משוערת {int(c.tdee)} · גירעון מתון {int(c.deficit)} · רצפה בטוחה {int(c.floor)}</div>
      </div>
      <div className="grid2">
        <div className="card"><div className="kicker">חלבון</div><div className="mid num">{c.protein} ג׳</div><div className="faint">לשמירה על שריר</div></div>
        <div className="card"><div className="kicker">פחמימות</div><div className="mid num">{c.carbs} ג׳</div><div className="faint">אנרגיה לאימונים</div></div>
        <div className="card"><div className="kicker">שומן</div><div className="mid num">{c.fat} ג׳</div><div className="faint">הורמונים ושובע</div></div>
        <div className="card"><div className="kicker">סיבים</div><div className="mid num">{c.fiber} ג׳</div><div className="faint">שובע ועיכול</div></div>
        <div className="card"><div className="kicker">מים</div><div className="mid num">{one(c.waterMl / 1000)} ליטר</div></div>
        <div className="card"><div className="kicker">ירקות ופירות</div><div className="mid num">{c.produce} מנות</div></div>
      </div>
      {weeks && <div className="note info"><Icon name="calendar" size={18} />
        <span>בקצב הזה, היעד הראשון ({one(d.goalWeight!)} ק״ג) בערך בעוד {weeks[0]}–{weeks[1]} שבועות. הקצב בפועל משתנה, וזה תקין.</span></div>}
      <div className="note care"><Icon name="shield" size={18} /><span>זו הערכה בלבד ולא תחליף לדיאטנית או לרופאה. {PRO_TEXT}</span></div>
    </div>
  );
}

const STEPS = ['על עצמי', 'פעילות וקצב', 'הרגלי אכילה', 'העדפות', 'היעדים שלי'];

export function Onboarding() {
  const [step, setStep] = useState(0);
  const [d, setD] = useState<ProfileDraft>(INITIAL_DRAFT);
  const set = (p: Partial<ProfileDraft>) => setD(x => ({ ...x, ...p }));
  const err = step === 1 ? draftValid(d, 1) : undefined;

  async function finish() {
    const p = profileFromDraft(d);
    await repo.saveProfile(p);
    await repo.saveCheckin({ id: uid(), date: dayKey(), weight: d.weight });
    await repo.patchSettings({ onboarded: true });
    go('', undefined, true);
  }

  if (step === 0) return (
    <div className="welcome">
      <div className="center">
        <div className="logo">BALANCE</div>
        <div className="display" style={{ fontSize: 22, color: 'var(--ink-2)' }}>בדרך שלי</div>
      </div>
      <div className="card stack">
        <p style={{ margin: 0 }}>מקום שקט ללוות אותך בירידה הדרגתית במשקל, באכילה מאוזנת ובהתמדה. בלי דיאטות קיצוניות, בלי ציונים על שוקולד, ובלי רגשות אשם.</p>
        <div className="row small muted"><Icon name="lock" size={18} /> כל הנתונים נשמרים רק במכשיר שלך. אין הרשמה.</div>
        <div className="row small muted"><Icon name="shield" size={18} /> החישובים מתונים ובטוחים, ואינם תחליף לליווי מקצועי.</div>
      </div>
      <button className="btn hero-btn" onClick={() => setStep(1)}>בואי נתחיל</button>
      <button className="btn text" onClick={() => go('backup')}>יש לי גיבוי לשחזר</button>
    </div>
  );

  return (
    <div className="app" style={{ paddingBottom: 'calc(var(--sab) + 24px)' }}>
      <header className="top">
        <button className="icon-btn" aria-label="חזרה" onClick={() => setStep(step - 1)}><Icon name="back" /></button>
        <div className="grow"><h1>{STEPS[step - 1]}</h1><div className="sub">שלב {step} מתוך {STEPS.length}</div></div>
      </header>
      <div className="dots" style={{ marginBottom: 16 }}>{STEPS.map((_, i) => <i key={i} className={i + 1 === step ? 'on' : ''} />)}</div>
      {step <= 4 ? <ProfileFields d={d} set={set} step={step} /> : <TargetsSummary d={d} />}
      {err && <div className="note care" style={{ marginTop: 12 }}><Icon name="info" size={18} />{err}</div>}
      <div style={{ marginTop: 20 }}>
        {step < 5
          ? <button className="btn block" disabled={!!err} onClick={() => setStep(step + 1)}>המשך</button>
          : <button className="btn block sage" onClick={finish}>מתחילות</button>}
      </div>
    </div>
  );
}
