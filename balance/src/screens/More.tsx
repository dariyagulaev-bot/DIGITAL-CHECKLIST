import { Icon } from '../components/Icon';
import { Top } from '../components/ui';
import { useState } from 'react';
import { go, toast } from '../router';
import { APP_VERSION, checkNow } from '../lib/updates';

const ITEMS: [string, string, string][] = [
  ['meals', 'pot', 'הארוחות שלי'],
  ['ideas', 'sparkle', 'רעיונות לארוחות ומתכונים'],
  ['water', 'drop', 'מעקב מים'],
  ['sweet', 'candy', 'בא לי מתוק'],
  ['body', 'scale', 'משקל והיקפים'],
  ['activity', 'dumbbell', 'פעילות ואימונים'],
  ['week', 'calendar', 'סיכום שבועי'],
  ['foods', 'apple', 'מאגר המאכלים'],
  ['profile', 'user', 'פרופיל ויעדים'],
  ['settings', 'bell', 'הגדרות והתראות'],
  ['backup', 'download', 'גיבוי ושחזור'],
  ['safety', 'shield', 'בטיחות ובריאות']
];

export function More() {
  return (
    <div className="stack">
      <Top title="עוד" />
      <div className="card stack" style={{ gap: 0 }}>
        {ITEMS.map(([r, i, l]) => (
          <button key={r} className="li card-link" style={{ background: 'none' }} onClick={() => go(r)}>
            <span className="bubble"><Icon name={i} size={20} /></span><span className="grow">{l}</span><Icon name="chev" className="chev" />
          </button>
        ))}
      </div>
      <UpdateCard />
      <div className="faint center">BALANCE · בדרך שלי · הנתונים נשמרים רק במכשיר</div>
    </div>
  );
}

function UpdateCard() {
  const [busy, setBusy] = useState(false);
  return (
    <div className="card row">
      <span className="bubble sage"><Icon name="download" size={20} /></span>
      <div className="grow"><div>גרסה</div><div className="faint num" dir="ltr" style={{ textAlign: 'right' }}>{APP_VERSION}</div></div>
      <button className="btn small ghost" disabled={busy} onClick={async () => {
        setBusy(true);
        try {
          const updating = await checkNow();
          toast(updating ? 'נמצאה גרסה חדשה. האפליקציה תתרענן בעוד רגע.' : 'יש לך את הגרסה האחרונה.');
        } catch { toast('אין חיבור לאינטרנט כרגע.'); }
        setBusy(false);
      }}>בדיקת עדכונים</button>
    </div>
  );
}
