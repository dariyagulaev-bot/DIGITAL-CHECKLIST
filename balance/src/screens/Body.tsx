import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { Checkin } from '../data/types';
import { db } from '../data/db';
import { repo } from '../data/repo';
import { useCheckins, usePhotoUrl, useProfile } from '../data/hooks';
import { rollingWeights } from '../domain/weekly';
import { WEIGHT_NOTE } from '../domain/feedback';
import { dayKey, dayLabel, shortDate } from '../lib/dates';
import { one } from '../lib/format';
import { Icon } from '../components/Icon';
import { LineChart } from '../components/Charts';
import { NumField, Scale, Toggle, Top } from '../components/ui';
import { go, toast } from '../router';

type Draft = Omit<Checkin, 'id' | 'createdAt'> & { id?: string };

export function Body() {
  const p = useProfile();
  const all = useCheckins();
  const today = dayKey();
  const existing = all.find(c => c.date === today);
  const [d, setD] = useState<Draft>({ date: today });
  const [open, setOpen] = useState(false);
  const workoutToday = useLiveQuery(() => db.workouts.where('date').equals(today).count(), [today]) ?? 0;
  useEffect(() => { if (existing && !open) setD(existing); }, [existing?.id]); // eslint-disable-line
  if (!p) return null;
  const set = (x: Partial<Draft>) => setD(v => ({ ...v, ...x }));
  const rolling = rollingWeights(all).slice(-45);
  const last = rolling[rolling.length - 1];

  async function save() {
    await repo.saveCheckin(d);
    toast('נשמר');
    setOpen(false);
  }
  async function onPhoto(f?: File) {
    if (!f) return;
    if (d.photoId) await repo.deletePhoto(d.photoId);
    set({ photoId: await repo.addPhoto(f, 'progress', d.date) });
  }

  return (
    <div className="stack">
      <Top title="משקל והיקפים" back />
      <div className="card">
        <div className="row between">
          <div><div className="kicker">ממוצע 7 ימים</div><div className="big num">{last ? one(last.avg) : one(p.startWeight)} <span className="mid muted">ק״ג</span></div></div>
          <div className="center"><div className="kicker">שקילה אחרונה</div><div className="mid num">{last ? one(last.weight) : '—'}</div></div>
        </div>
        <LineChart label="משקל וממוצע שבועי" goal={p.goalWeight} goalLabel={`יעד ${one(p.goalWeight)}`}
          points={rolling.map(r => ({ label: shortDate(r.date), v: r.avg, v2: r.weight }))} />
        <div className="legend"><span><i style={{ background: 'var(--rose)' }} />ממוצע 7 ימים</span><span><i style={{ background: 'var(--ink-3)' }} />שקילה יומית</span><span><i style={{ background: 'var(--sage)' }} />יעד</span></div>
        <div className="note info small" style={{ marginTop: 10 }}><Icon name="info" size={18} />{WEIGHT_NOTE} יעד הקלוריות לא משתנה בגלל שקילה אחת.</div>
      </div>

      {!open ? (
        <button className="btn block" onClick={() => { setD(existing ?? { date: today }); setOpen(true); }}>
          <Icon name={existing ? 'edit' : 'plus'} /> {existing ? 'עדכון הדיווח של היום' : 'דיווח היום'}
        </button>
      ) : (
        <div className="card stack">
          <label className="field"><span>תאריך</span><input type="date" className="input" value={d.date} max={today} onChange={e => set({ date: e.target.value })} /></label>
          <NumField label="משקל" suffix="ק״ג" value={d.weight} step={0.1} min={30} max={250} onChange={v => set({ weight: v })} />
          {p.trackMeasurements && <div className="grid3">
            {([['waist', 'מותניים'], ['hips', 'ירכיים'], ['belly', 'בטן']] as const).map(([k, l]) => (
              <label key={k} className="field"><span>{l} (ס״מ)</span>
                <input className="input num" inputMode="decimal" value={d[k] ?? ''} onChange={e => set({ [k]: e.target.value === '' ? undefined : Number(e.target.value) })} /></label>
            ))}
          </div>}
          {p.trackPhotos && <PhotoField id={d.photoId} onFile={onPhoto} />}
          <div className="field"><span>תחושה כללית</span><Scale value={d.mood} onChange={v => set({ mood: v as 1 })} labels={['קשה', 'מצוינת']} /></div>
          <div className="field"><span>רמת אנרגיה</span><Scale value={d.energy} onChange={v => set({ energy: v as 1 })} labels={['נמוכה', 'גבוהה']} /></div>
          <div className="field"><span>איכות שינה</span><Scale value={d.sleep} onChange={v => set({ sleep: v as 1 })} labels={['גרועה', 'מעולה']} /></div>
          <NumField label="שעות שינה" value={d.sleepHours} step={0.5} min={0} max={14} onChange={v => set({ sleepHours: v })} />
          <Toggle label="מחזור" checked={!!d.period} onChange={v => set({ period: v })} />
          <Toggle label="סחרחורת או חולשה" hint="נשמר כדי לשים לב לדפוסים" checked={!!d.dizzy} onChange={v => set({ dizzy: v })} />
          <div className="row between small"><span className="muted">אימון היום: {workoutToday ? 'תועד' : 'לא תועד'}</span>
            <button className="btn small text" onClick={() => go('activity')}>תיעוד אימון</button></div>
          <label className="field"><span>הערה</span><input className="input" value={d.note ?? ''} onChange={e => set({ note: e.target.value })} /></label>
          {d.dizzy && <div className="note care small"><Icon name="heart" size={18} />אם הסחרחורת או החולשה חוזרות, חשוב לספר לרופאה. בינתיים: לשתות, לאכול ארוחה מסודרת ולנוח.</div>}
          <div className="row"><button className="btn grow" onClick={save}>שמירה</button><button className="btn ghost" onClick={() => setOpen(false)}>ביטול</button></div>
        </div>
      )}

      <Gallery />

      <h2 className="section">היסטוריה</h2>
      <div className="card list">
        {[...all].reverse().slice(0, 60).map(c => (
          <div key={c.id} className="li">
            <div className="grow">
              <div>{dayLabel(c.date)} {c.period && <span className="tag rose">מחזור</span>}</div>
              <div className="faint">
                {[c.weight && `${one(c.weight)} ק״ג`, c.waist && `מותניים ${c.waist}`, c.hips && `ירכיים ${c.hips}`, c.belly && `בטן ${c.belly}`,
                  c.sleep && `שינה ${c.sleep}/5`, c.energy && `אנרגיה ${c.energy}/5`].filter(Boolean).join(' · ')}
              </div>
            </div>
            <button className="icon-btn flat" aria-label="עריכה" onClick={() => { setD(c); setOpen(true); window.scrollTo(0, 0); }}><Icon name="edit" size={18} /></button>
            <button className="icon-btn flat" aria-label="מחיקה" onClick={() => confirm('למחוק את הדיווח?') && repo.deleteCheckin(c.id)}><Icon name="trash" size={18} /></button>
          </div>
        ))}
        {!all.length && <div className="empty">עוד אין דיווחים</div>}
      </div>
    </div>
  );
}

function PhotoField({ id, onFile }: { id?: string; onFile: (f?: File) => void }) {
  const url = usePhotoUrl(id);
  return (
    <div className="row">
      {url && <img src={url} alt="תמונת התקדמות" className="thumb" />}
      <label className="btn ghost small grow" style={{ cursor: 'pointer' }}>
        <Icon name="camera" size={18} /> תמונת התקדמות (פרטית, נשמרת במכשיר)
        <input type="file" accept="image/*" className="sr" onChange={e => onFile(e.target.files?.[0])} />
      </label>
    </div>
  );
}

function Gallery() {
  const photos = useLiveQuery(() => db.photos.where('kind').equals('progress').sortBy('date'), []) ?? [];
  if (!photos.length) return null;
  return (
    <>
      <h2 className="section">תמונות התקדמות</h2>
      <div className="photo-grid">{photos.map(ph => <GalleryImg key={ph.id} blob={ph.blob} date={ph.date} />)}</div>
    </>
  );
}

function GalleryImg({ blob, date }: { blob: Blob; date: string }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => { const u = URL.createObjectURL(blob); setUrl(u); return () => URL.revokeObjectURL(u); }, [blob]);
  return <figure style={{ margin: 0 }}>{url && <img src={url} alt={`התקדמות ${shortDate(date)}`} />}<figcaption className="faint center">{shortDate(date)}</figcaption></figure>;
}
