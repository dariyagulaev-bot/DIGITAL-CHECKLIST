import { useEffect, useState } from 'react';
import type { ReminderKind } from '../data/types';
import { repo } from '../data/repo';
import { useSettings } from '../data/hooks';
import { REMINDER_LABEL, requestNotificationPermission, showSystemNotification } from '../domain/reminders';
import { biometricAvailable, hashPin, registerBiometric } from '../lib/lock';
import { Icon } from '../components/Icon';
import { Seg, Sheet, Toggle, Top } from '../components/ui';
import { go, toast } from '../router';

export function Settings() {
  const s = useSettings();
  const [perm, setPerm] = useState<string>(typeof Notification !== 'undefined' ? Notification.permission : 'unsupported');
  const [pinOpen, setPinOpen] = useState(false);
  const [bio, setBio] = useState(false);
  useEffect(() => { biometricAvailable().then(setBio); }, []);
  const setRem = (k: ReminderKind, p: Partial<{ on: boolean; time: string }>) =>
    repo.patchSettings({ reminders: { ...s.reminders, [k]: { ...s.reminders[k], ...p } } });
  const ios = /iphone|ipad/i.test(navigator.userAgent);
  const standalone = matchMedia('(display-mode: standalone)').matches;

  async function enableNotifications(on: boolean) {
    if (!on) { await repo.patchSettings({ notifications: false }); return; }
    const r = await requestNotificationPermission();
    setPerm(r);
    if (r === 'granted') { await repo.patchSettings({ notifications: true }); showSystemNotification('ההתראות פעילות. נשמור על קצב עדין.'); }
    else toast(r === 'unsupported' ? 'הדפדפן הזה לא תומך בהתראות. התזכורות יופיעו בתוך האפליקציה.' : 'ההרשאה לא ניתנה. התזכורות יופיעו בתוך האפליקציה.');
  }

  return (
    <div className="stack">
      <Top title="הגדרות" back />

      <h2 className="section">תצוגה</h2>
      <div className="card stack">
        <div className="field"><span>ערכת צבעים</span>
          <Seg value={s.theme} onChange={v => repo.patchSettings({ theme: v })} options={[['auto', 'לפי המכשיר'], ['light', 'בהיר'], ['dark', 'כהה']]} label="ערכת צבעים" /></div>
        <Toggle label="משפטי מוטיבציה" checked={s.motivation} onChange={v => repo.patchSettings({ motivation: v })} />
      </div>

      <h2 className="section">תזכורות והתראות</h2>
      <div className="card stack">
        <Toggle label="התראות מערכת" hint={perm === 'denied' ? 'ההרשאה חסומה בהגדרות הדפדפן' : 'בנוסף לתזכורות בתוך האפליקציה'} checked={s.notifications && perm === 'granted'} onChange={enableNotifications} />
        <div className="note info small"><Icon name="info" size={18} />
          <span>התזכורות נבדקות כשהאפליקציה פתוחה או ברקע. דפדפנים לא מאפשרים לאפליקציית רשת לתזמן התראה כשהיא סגורה לגמרי. בשביל זה צריך שרת Push או גרסת אפליקציה מותקנת (APK).
            {ios && !standalone && ' ב־iPhone התראות פועלות רק אחרי הוספה למסך הבית (iOS 16.4 ומעלה).'}</span></div>
        {(Object.keys(REMINDER_LABEL) as ReminderKind[]).map(k => (
          <div key={k} className="row">
            <div className="grow"><Toggle label={REMINDER_LABEL[k]} checked={s.reminders[k].on} onChange={v => setRem(k, { on: v })} /></div>
            <input type="time" className="input" style={{ width: 112, minHeight: 44 }} value={s.reminders[k].time} disabled={!s.reminders[k].on}
              aria-label={`שעה: ${REMINDER_LABEL[k]}`} onChange={e => setRem(k, { time: e.target.value })} />
          </div>
        ))}
        <div className="faint">לכל היותר תזכורת אחת מכל סוג ביום, ולפחות שעה ורבע בין תזכורות.</div>
        <Toggle label="מצב שקט" hint="בלי תזכורות בשעות האלה" checked={s.quiet} onChange={v => repo.patchSettings({ quiet: v })} />
        {s.quiet && <div className="grid2">
          <label className="field"><span>מ־</span><input type="time" className="input" value={s.quietFrom} onChange={e => repo.patchSettings({ quietFrom: e.target.value })} /></label>
          <label className="field"><span>עד</span><input type="time" className="input" value={s.quietTo} onChange={e => repo.patchSettings({ quietTo: e.target.value })} /></label>
        </div>}
      </div>

      <h2 className="section">פרטיות ונעילה</h2>
      <div className="card stack">
        <Toggle label="נעילה בקוד PIN" hint="יתבקש בכל פתיחה" checked={!!s.pinHash} onChange={v => v ? setPinOpen(true) : repo.patchSettings({ pinHash: undefined, pinSalt: undefined, biometricId: undefined })} />
        {s.pinHash && bio && <Toggle label="פתיחה בזיהוי ביומטרי" hint="Face ID / טביעת אצבע, אם המכשיר תומך" checked={!!s.biometricId}
          onChange={async v => {
            if (!v) return repo.patchSettings({ biometricId: undefined });
            try { await repo.patchSettings({ biometricId: await registerBiometric() }); toast('הזיהוי הביומטרי הופעל'); }
            catch { toast('לא הצלחנו להפעיל זיהוי ביומטרי במכשיר הזה'); }
          }} />}
        <div className="faint">כל הנתונים והתמונות נשמרים רק במכשיר הזה. שום מידע לא נשלח לשרת.</div>
      </div>

      <div className="card stack" style={{ gap: 0 }}>
        <Link icon="user" label="פרופיל ויעדים" onClick={() => go('profile')} />
        <Link icon="pot" label="הארוחות שלי" onClick={() => go('meals')} />
        <Link icon="apple" label="מאגר המאכלים" onClick={() => go('foods')} />
        <Link icon="download" label="גיבוי, שחזור ומחיקה" onClick={() => go('backup')} />
        <Link icon="shield" label="בטיחות ובריאות" onClick={() => go('safety')} />
      </div>

      <PinSheet open={pinOpen} onClose={() => setPinOpen(false)} />
    </div>
  );
}

function Link({ icon, label, onClick }: { icon: string; label: string; onClick: () => void }) {
  return (
    <button className="li card-link" style={{ background: 'none' }} onClick={onClick}>
      <span className="bubble"><Icon name={icon} size={20} /></span><span className="grow">{label}</span><Icon name="chev" className="chev" />
    </button>
  );
}

function PinSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const ok = /^\d{4,8}$/.test(a) && a === b;
  return (
    <Sheet open={open} onClose={onClose} title="קוד PIN">
      <div className="stack">
        <label className="field"><span>קוד חדש (4–8 ספרות)</span><input className="input num" type="password" inputMode="numeric" autoComplete="new-password" value={a} onChange={e => setA(e.target.value.replace(/\D/g, ''))} /></label>
        <label className="field"><span>שוב, לאימות</span><input className="input num" type="password" inputMode="numeric" autoComplete="new-password" value={b} onChange={e => setB(e.target.value.replace(/\D/g, ''))} /></label>
        <div className="faint">אם שוכחים את הקוד, אין דרך לשחזר אותו בלי למחוק את הנתונים. כדאי ליצור גיבוי.</div>
        <button className="btn block" disabled={!ok} onClick={async () => {
          const { salt, hash } = await hashPin(a);
          await repo.patchSettings({ pinHash: hash, pinSalt: salt });
          sessionStorage.setItem('balance.unlocked', '1');
          setA(''); setB(''); onClose(); toast('הנעילה הופעלה');
        }}>שמירה</button>
      </div>
    </Sheet>
  );
}
