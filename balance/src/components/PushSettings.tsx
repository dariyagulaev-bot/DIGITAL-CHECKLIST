import { useState } from 'react';
import type { Settings } from '../data/types';
import { db } from '../data/db';
import { useProfile } from '../data/hooks';
import { defaultPush, mealReminderTimes } from '../domain/push';
import { DEFAULT_PUSH_SERVER, disablePush, enablePush, pushSupport, testPush } from '../lib/pushClient';
import { Icon } from './Icon';
import { Toggle } from './ui';
import { toast } from '../router';

/** "התראות למסך הנעילה": opt-in Web Push through the BALANCE push server. */
export function PushSettings({ s }: { s: Settings }) {
  const profile = useProfile();
  const push = { ...defaultPush(DEFAULT_PUSH_SERVER), ...(s.push ?? {}) };
  const [busy, setBusy] = useState(false);
  const [server, setServer] = useState(push.server);
  const support = pushSupport();
  const set = (p: Partial<typeof push>) => db.settings.update('app', { push: { ...push, ...p } });

  async function run(f: () => Promise<void>, ok: string) {
    setBusy(true);
    try { await f(); toast(ok); } catch (e) { toast((e as Error).message); }
    setBusy(false);
  }

  return (
    <div className="card stack">
      <div className="row"><span className="bubble"><Icon name="bell" size={20} /></span>
        <div className="grow"><div>התראות למסך הנעילה</div><div className="faint">מגיעות גם כשהאפליקציה סגורה. לחיצה על התראה פותחת את המסך המתאים.</div></div></div>

      {!support.ok && <div className="note care small"><Icon name="info" size={18} /><span>{support.reason}</span></div>}

      {support.ok && !push.enabled && <>
        {!DEFAULT_PUSH_SERVER && (
          <label className="field"><span>כתובת שרת ההתראות</span>
            <input className="input" dir="ltr" inputMode="url" placeholder="https://balance-push.….workers.dev" value={server} onChange={e => setServer(e.target.value.trim())} /></label>
        )}
        <button className="btn" disabled={busy || !(server || DEFAULT_PUSH_SERVER)}
          onClick={() => run(() => enablePush((server || DEFAULT_PUSH_SERVER).replace(/\/$/, '')), 'ההתראות הופעלו')}>
          <Icon name="bell" size={18} /> הפעלת התראות למסך הנעילה
        </button>
        {!(server || DEFAULT_PUSH_SERVER) && <div className="faint">שרת ההתראות עוד לא הוקם. ההוראות נמצאות בקובץ push-server/README.md במאגר.</div>}
      </>}

      {push.enabled && <>
        <Toggle label="משפט מוטיבציה יומי" hint={s.motivation ? undefined : 'משפטי המוטיבציה כבויים בתצוגה'} checked={push.quote.on} onChange={v => set({ quote: { ...push.quote, on: v } })} />
        {push.quote.on && <label className="row small"><span className="grow muted">שעה</span>
          <input type="time" className="input" style={{ width: 120, minHeight: 44 }} value={push.quote.time} onChange={e => set({ quote: { ...push.quote, time: e.target.value } })} /></label>}
        <Toggle label="תזכורת לתעד ארוחה" hint="רק אם עוד לא תיעדת. לחיצה פותחת את ״מה אכלתי?״" checked={push.meals.on} onChange={v => set({ meals: { ...push.meals, on: v } })} />
        {push.meals.on && profile && <div className="faint">
          {mealReminderTimes(profile, push.meals.after).map(m => m.time).join(' · ')} (חצי שעה אחרי שעות הארוחות שלך. משנים בפרופיל)
        </div>}
        <div className="faint">גם התזכורות למטה (מים, אימון, סיכום יום, מטרה) יגיעו למסך הנעילה. המצב השקט חל גם עליהן.</div>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn small soft grow" disabled={busy} onClick={() => run(testPush, 'נשלחה התראת בדיקה. היא אמורה להגיע תוך כמה שניות.')}>שליחת התראת בדיקה</button>
          <button className="btn small ghost" disabled={busy} onClick={() => run(disablePush, 'התראות מסך הנעילה כובו')}>כיבוי</button>
        </div>
        {push.error && <div className="note care small"><Icon name="info" size={18} />{push.error}</div>}
      </>}
      <div className="faint">לשרת נשלחות רק שעות התזכורות ואזור הזמן. לא נשלח מידע על אוכל, משקל או בריאות.</div>
    </div>
  );
}
