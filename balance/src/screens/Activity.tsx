import { useState } from 'react';
import type { WorkoutType } from '../data/types';
import { repo } from '../data/repo';
import { useWorkouts } from '../data/hooks';
import { dayKey, dayLabel, weekStart } from '../lib/dates';
import { Icon } from '../components/Icon';
import { NumField, Scale, Top } from '../components/ui';
import { toast } from '../router';

export const WORKOUT_LABEL: Record<WorkoutType, string> = { strength: 'אימון כוח', walk: 'הליכה', bike: 'אופניים', other: 'אימון אחר' };
const WORKOUT_ICON: Record<WorkoutType, string> = { strength: 'dumbbell', walk: 'walk', bike: 'bike', other: 'heart' };

export function Activity() {
  const list = useWorkouts();
  const today = dayKey();
  const [type, setType] = useState<WorkoutType>('strength');
  const [minutes, setMinutes] = useState<number | undefined>(45);
  const [difficulty, setDifficulty] = useState<number>(3);
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const ws = weekStart(today);
  const thisWeek = list.filter(w => w.date >= ws);

  async function save() {
    await repo.saveWorkout({ date, type, minutes: minutes ?? 0, difficulty: difficulty as 1, note: note || undefined });
    toast('האימון נשמר. כל הכבוד על ההתמדה.');
    setNote('');
  }

  return (
    <div className="stack">
      <Top title="פעילות ואימונים" back sub={`השבוע: ${thisWeek.filter(w => w.type === 'strength').length} אימוני כוח · ${thisWeek.reduce((a, w) => a + w.minutes, 0)} דקות תנועה`} />
      <div className="card stack">
        <div className="grid2">
          {(Object.keys(WORKOUT_LABEL) as WorkoutType[]).map(k => (
            <button key={k} className={`chip ${type === k ? 'on' : ''}`} style={{ minHeight: 52, borderRadius: 14 }} onClick={() => setType(k)}>
              <span className="row" style={{ justifyContent: 'center' }}><Icon name={WORKOUT_ICON[k]} size={18} />{WORKOUT_LABEL[k]}</span>
            </button>
          ))}
        </div>
        <div className="grid2">
          <NumField label="משך" suffix="דקות" value={minutes} step={5} min={5} max={300} onChange={setMinutes} />
          <label className="field"><span>תאריך</span><input type="date" className="input" value={date} max={today} onChange={e => setDate(e.target.value)} /></label>
        </div>
        <div className="field"><span>רמת קושי</span><Scale value={difficulty} onChange={setDifficulty} labels={['קל', 'מאתגר מאוד']} /></div>
        <label className="field"><span>הערות</span><input className="input" value={note} onChange={e => setNote(e.target.value)} placeholder="למשל: סקוואט 3×10, 20 ק״ג" /></label>
        <button className="btn block" disabled={!minutes} onClick={save}>שמירה</button>
      </div>
      <div className="note info small"><Icon name="info" size={18} />האפליקציה לא מוסיפה ליעד "קלוריות שנשרפו": ההערכות האלה לא מדויקות, והיעד כבר מתחשב בפעילות הרגילה שלך. בימי אימון מותר ורצוי להיות קצת יותר רעבה.</div>
      <h2 className="section">היסטוריה</h2>
      <div className="card list">
        {list.slice(0, 50).map(w => (
          <div key={w.id} className="li">
            <span className="bubble sage"><Icon name={WORKOUT_ICON[w.type]} size={20} /></span>
            <div className="grow"><div>{WORKOUT_LABEL[w.type]} · {w.minutes} דק׳</div>
              <div className="faint">{dayLabel(w.date)} · קושי {w.difficulty}/5{w.note ? ` · ${w.note}` : ''}</div></div>
            <button className="icon-btn flat" aria-label="מחיקה" onClick={() => confirm('למחוק?') && repo.deleteWorkout(w.id)}><Icon name="trash" size={18} /></button>
          </div>
        ))}
        {!list.length && <div className="empty">עוד לא תועדו אימונים</div>}
      </div>
    </div>
  );
}
