import { useState } from 'react';
import { repo } from '../data/repo';
import { useTargets, useWaterOn, useWaterRange } from '../data/hooks';
import { addDays, dayKey, daysOf, weekdayShort } from '../lib/dates';
import { int, ml } from '../lib/format';
import { Icon } from '../components/Icon';
import { Bars } from '../components/Charts';
import { NumField, Ring, Top } from '../components/ui';
import { toast } from '../router';

const GLASS = 250;

export function Water() {
  const today = dayKey();
  const logs = useWaterOn(today);
  const t = useTargets();
  const week = daysOf(addDays(today, -6), 7);
  const range = useWaterRange(week[0], today);
  const [custom, setCustom] = useState<number | undefined>(330);
  if (!t) return null;
  const total = logs.reduce((a, w) => a + w.ml, 0);
  const add = async (n: number) => { await repo.addWater(n); toast(`+${n} מ״ל`); };

  return (
    <div className="stack">
      <Top title="מים" sub={`יעד יומי ${ml(t.waterMl)} · ${Math.round(t.waterMl / GLASS)} כוסות`} back />
      <div className="card center stack" style={{ justifyItems: 'center' }}>
        <Ring value={total / t.waterMl} size={168} stroke={14} color="var(--water)" label={`${total} מתוך ${t.waterMl} מ״ל`}>
          <div className="big num">{ml(total)}</div>
          <div className="faint">{int(total / GLASS)} כוסות מתוך {int(t.waterMl / GLASS)}</div>
        </Ring>
        <div className="muted small">{total >= t.waterMl ? 'הגעת ליעד המים היום' : `עוד ${ml(t.waterMl - total)} ליעד`}</div>
      </div>
      <div className="grid2">
        <button className="btn soft hero-btn" onClick={() => add(250)}><Icon name="drop" /> 250 מ״ל</button>
        <button className="btn soft hero-btn" onClick={() => add(500)}><Icon name="drop" /> 500 מ״ל</button>
      </div>
      <div className="card row" style={{ alignItems: 'end' }}>
        <div className="grow"><NumField label="כמות מותאמת" suffix="מ״ל" value={custom} step={50} min={50} max={2000} onChange={setCustom} /></div>
        <button className="btn" disabled={!custom} onClick={() => add(custom!)}>הוספה</button>
      </div>
      {logs.length > 0 && <div className="card">
        <h3>היום</h3>
        <div className="list">
          {[...logs].reverse().map(w => (
            <div key={w.id} className="li">
              <span className="num faint">{w.time}</span><span className="grow">{ml(w.ml)}</span>
              <button className="icon-btn flat" aria-label="מחיקה" onClick={() => repo.deleteWater(w.id)}><Icon name="x" size={18} /></button>
            </div>
          ))}
        </div>
      </div>}
      <div className="card">
        <h3>7 ימים אחרונים</h3>
        <Bars tone="bar-w" label="שתיית מים בשבוע האחרון" target={t.waterMl / 1000} unit="ל׳"
          points={week.map(d => ({ label: weekdayShort(d), v: range.filter(w => w.date === d).reduce((a, w) => a + w.ml, 0) / 1000 }))} />
      </div>
    </div>
  );
}
