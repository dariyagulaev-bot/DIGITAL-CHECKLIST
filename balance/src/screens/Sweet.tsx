import { useEffect, useState } from 'react';
import type { Craving, Feeling } from '../data/types';
import { repo } from '../data/repo';
import { useCravings, useMealsOn } from '../data/hooks';
import { FEELING_LABEL, cravingPatterns, suggest, type Suggestion } from '../domain/cravings';
import { dayKey, minutesOf, nowTime, weekdayByIndex } from '../lib/dates';
import { int } from '../lib/format';
import { uid } from '../lib/id';
import { Icon } from '../components/Icon';
import { HBars } from '../components/Charts';
import { Scale, Seg, Top } from '../components/ui';
import { go, toast } from '../router';

const TIMER_KEY = 'balance.sweetTimer';
const TEN_MIN = 10 * 60 * 1000;

export function Sweet() {
  const today = dayKey();
  const meals = useMealsOn(today);
  const all = useCravings();
  const lastMeal = meals.length ? meals[meals.length - 1].time : undefined;
  const autoHours = lastMeal ? Math.max(0, Math.round((minutesOf(nowTime()) - minutesOf(lastMeal)) / 30) / 2) : 4;

  const [stage, setStage] = useState<'ask' | 'suggest' | 'timer'>('ask');
  const [intensity, setIntensity] = useState<number>();
  const [hungry, setHungry] = useState<'yes' | 'little' | 'no'>('no');
  const [hours, setHours] = useState<number>();
  const [feelings, setFeelings] = useState<Feeling[]>([]);
  const [opts, setOpts] = useState<Suggestion[]>([]);
  const [current, setCurrent] = useState<Craving>();
  const [endAt, setEndAt] = useState<number>();
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const saved = localStorage.getItem(TIMER_KEY);
    if (saved) {
      const { id, endAt: e } = JSON.parse(saved);
      const c = all.find(x => x.id === id);
      if (c && c.outcome === 'pending') { setCurrent(c); setEndAt(e); setStage('timer'); }
    }
  }, [all.length]); // eslint-disable-line

  useEffect(() => {
    if (stage !== 'timer') return;
    const i = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(i);
  }, [stage]);

  const hrs = hours ?? autoHours;

  async function submit() {
    const s = suggest({ intensity: intensity ?? 5, hungry, hoursSinceMeal: hrs, feelings });
    const c: Craving = {
      id: uid(), date: today, time: nowTime(), hour: new Date().getHours(), intensity: intensity ?? 5, hungry,
      hoursSinceMeal: hrs, feelings, suggestion: s[0].code, outcome: 'pending', createdAt: Date.now()
    };
    await repo.saveCraving(c);
    setCurrent(c); setOpts(s); setStage('suggest');
  }

  function startTimer() {
    const e = Date.now() + TEN_MIN;
    setEndAt(e); setNow(Date.now()); setStage('timer');
    localStorage.setItem(TIMER_KEY, JSON.stringify({ id: current!.id, endAt: e }));
  }

  async function finish(outcome: Craving['outcome']) {
    if (current) await repo.setCravingOutcome(current.id, outcome);
    localStorage.removeItem(TIMER_KEY);
    if (outcome === 'passed') { toast('יפה. הקשבת לעצמך.'); go('', undefined, true); }
    else if (outcome === 'meal') go('add', undefined, true);
    else go('add', { sweet: 1 }, true);
  }

  const left = endAt ? Math.max(0, endAt - now) : TEN_MIN;
  const p = cravingPatterns(all.filter(c => c.date >= dayKey(new Date(Date.now() - 28 * 86400e3))));

  return (
    <div className="stack">
      <Top title="בא לי מתוק" sub="רגע לבדוק מה באמת צריך" back />

      {stage === 'ask' && <>
        <div className="card stack">
          <div className="field"><span>כמה החשק חזק?</span><Scale count={10} value={intensity} onChange={setIntensity} labels={['קצת', 'מאוד']} /></div>
          <div className="field"><span>האם את רעבה פיזית?</span>
            <Seg value={hungry} onChange={setHungry} options={[['yes', 'כן'], ['little', 'קצת'], ['no', 'לא ממש']]} label="רעב" /></div>
          <div className="field"><span>מתי אכלת לאחרונה? {lastMeal ? <span className="faint">(לפי היומן: {lastMeal})</span> : ''}</span>
            <div className="chips">
              {[[0.5, 'עכשיו'], [1.5, 'שעה–שעתיים'], [3, '3 שעות'], [4.5, '4+ שעות']].map(([v, l]) => (
                <button key={v} className={`chip ${Math.abs(hrs - (v as number)) < 0.76 ? 'on' : ''}`} onClick={() => setHours(v as number)}>{l}</button>
              ))}
            </div>
          </div>
          <div className="field"><span>איך את מרגישה?</span>
            <div className="chips">
              {(Object.keys(FEELING_LABEL) as Feeling[]).map(f => (
                <button key={f} className={`chip sage ${feelings.includes(f) ? 'on' : ''}`}
                  onClick={() => setFeelings(x => (x.includes(f) ? x.filter(y => y !== f) : f === 'none' ? ['none'] : [...x.filter(y => y !== 'none'), f]))}>{FEELING_LABEL[f]}</button>
              ))}
            </div>
          </div>
        </div>
        <button className="btn block" onClick={submit}>מה מתאים לי עכשיו?</button>
      </>}

      {stage === 'suggest' && opts.length > 0 && <>
        <div className="card rose stack">
          <div className="kicker">ההצעה שלי בשבילך</div>
          <div className="mid display">{opts[0].title}</div>
          <div>{opts[0].detail}</div>
        </div>
        <button className="btn block" onClick={startTimer}><Icon name="clock" /> טיימר 10 דקות</button>
        {opts[0].code === 'meal' && <button className="btn block sage" onClick={() => finish('meal')}>לתעד ארוחה</button>}
        <button className="btn block ghost" onClick={() => finish('ate-planned')}>אני בוחרת עכשיו מנה מדודה ומתעדת</button>
        <h2 className="section">אפשרויות נוספות</h2>
        {opts.slice(1).map(o => (
          <div key={o.code} className="card soft"><h3>{o.title}</h3><div className="small muted">{o.detail}</div></div>
        ))}
      </>}

      {stage === 'timer' && <>
        <div className="card center stack">
          <div className="kicker">{left > 0 ? 'אפשר לשתות משהו חם בינתיים' : 'עברו 10 דקות. איך עכשיו?'}</div>
          <div className="timer num" aria-live="polite">{String(Math.floor(left / 60000)).padStart(2, '0')}:{String(Math.floor((left % 60000) / 1000)).padStart(2, '0')}</div>
          <div className="bar"><i style={{ width: `${(1 - left / TEN_MIN) * 100}%` }} /></div>
        </div>
        <button className="btn block sage" onClick={() => finish('passed')}>החשק עבר</button>
        <button className="btn block ghost" onClick={() => finish('ate')}>עדיין בא לי — אני בוחרת לאכול ולתעד בלי רגשות אשם</button>
      </>}

      {p.total > 0 && <>
        <h2 className="section">הדפוסים שלך · 4 שבועות</h2>
        <div className="card stack">
          <div className="macro">
            <span><b>{p.total}</b> פעמים</span>
            {p.avgIntensity !== undefined && <span>עוצמה ממוצעת <b>{p.avgIntensity.toFixed(1)}</b></span>}
            {p.passedRate !== undefined && <span>עבר מעצמו <b>{int(p.passedRate * 100)}%</b></span>}
          </div>
          {p.peak && <div className="small">החשק מופיע בעיקר ב<b style={{ fontWeight: 500 }}>{p.peak}</b>{p.topFeeling ? `, ולרוב כשאת ${p.topFeeling}` : ''}. כדאי לתכנן מראש משהו מתוק ומדוד לשעה הזאת.</div>}
          <HBars rows={p.byBucket.map(b => ({ label: b.label, v: b.count }))} label="חשקים לפי שעה ביום" />
          <div className="faint">לפי ימים: {p.byWeekday.map((n, i) => `${weekdayByIndex(i)} ${n}`).join(' · ')}</div>
        </div>
      </>}
    </div>
  );
}
