import { useEffect, useState } from 'react';
import { repo } from '../data/repo';
import { useCheckins, useProfile } from '../data/hooks';
import { bmrFemale, checkManualKcal } from '../domain/targets';
import { Icon } from '../components/Icon';
import { NumField, Top } from '../components/ui';
import { toast } from '../router';
import { ProfileFields, TargetsSummary, draftValid, profileFromDraft, type ProfileDraft } from './Onboarding';

export function Profile() {
  const p = useProfile();
  const checkins = useCheckins();
  const latest = [...checkins].reverse().find(c => c.weight)?.weight;
  const [d, setD] = useState<ProfileDraft>();
  const [kcal, setKcal] = useState<number>();
  const [protein, setProtein] = useState<number>();
  const [pro, setPro] = useState(false);
  useEffect(() => {
    if (p && !d) {
      setD({ name: p.name, age: p.age, heightCm: p.heightCm, weight: latest ?? p.startWeight, goalWeight: p.goalWeight, finalWeight: p.finalWeight,
        activity: p.activity, strengthPerWeek: p.strengthPerWeek, pace: p.pace, mealsPerDay: p.mealsPerDay, mealTimes: p.mealTimes,
        trackMeasurements: p.trackMeasurements, trackPhotos: p.trackPhotos, waterGoalMl: p.waterGoalMl, likes: p.likes, dislikes: p.dislikes });
      setKcal(p.manual?.kcal); setProtein(p.manual?.protein); setPro(!!p.manual?.approvedByPro);
    }
  }, [p, d]);
  if (!p || !d) return null;
  const err = draftValid(d);
  const check = kcal !== undefined ? checkManualKcal(kcal, { calculated: p.calculated, bmr: bmrFemale(d.weight!, d.heightCm!, d.age!) }) : undefined;
  const blocked = check && (!check.ok || (check.needsPro && !pro));

  async function save() {
    const next = profileFromDraft(d!, p!);
    next.manual = kcal !== undefined || protein !== undefined ? { kcal, protein, approvedByPro: pro } : undefined;
    await repo.saveProfile(next);
    toast('הפרופיל עודכן');
    history.back();
  }

  return (
    <div className="stack">
      <Top title="פרופיל ויעדים" back />
      <div className="faint">המשקל כאן משמש לחישוב היעדים בלבד. שקילות שוטפות מזינים במסך המשקל, ונקודת ההתחלה נשמרת.</div>
      <ProfileFields d={d} set={x => setD({ ...d, ...x })} step="all" />
      {!err && <><h2 className="section">היעדים המחושבים</h2><TargetsSummary d={d} /></>}

      <h2 className="section">יעד ידני (לא חובה)</h2>
      <div className="card stack">
        <div className="faint">רק אם קיבלת המלצה אחרת מדיאטנית או מרופאה. ריק = לפי החישוב.</div>
        <div className="grid2">
          <NumField label="קלוריות" value={kcal} step={50} onChange={setKcal} />
          <NumField label="חלבון" suffix="ג׳" value={protein} step={5} onChange={setProtein} />
        </div>
        {check && !check.ok && <div className="note care small"><Icon name="shield" size={18} />{check.error}</div>}
        {check && check.ok && check.warning && <div className="note care small"><Icon name="info" size={18} />{check.warning}</div>}
        {check && check.ok && check.needsPro && <label className="row small"><input type="checkbox" checked={pro} onChange={e => setPro(e.target.checked)} />היעד נקבע באישור רופאה או דיאטנית</label>}
        {(kcal !== undefined || protein !== undefined) && <button className="btn small text" onClick={() => { setKcal(undefined); setProtein(undefined); setPro(false); }}>חזרה ליעד המחושב</button>}
      </div>
      {err && <div className="note care"><Icon name="info" size={18} />{err}</div>}
      <button className="btn block" disabled={!!err || !!blocked} onClick={save}>שמירה</button>
    </div>
  );
}
