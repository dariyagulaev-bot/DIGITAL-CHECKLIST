import { useEffect, useRef, useState } from 'react';
import {
  getSetting,
  setSetting,
  SettingKeys,
  getCalibrationPolicy,
  setCalibrationPolicy,
  getCertifierRequireOwnCompetency,
  setCertifierRequireOwnCompetency,
} from '@/services/settings';
import { hashPassword } from '@/services/auth';
import { useToast } from '@/context/ToastContext';
import { useUnsavedGuard } from '@/context/NavGuardContext';
import { Spinner } from '@/components/ui';
import QualitySettingsSection from '@/components/QualitySettingsSection';
import type { CalibrationPolicy } from '@/types';

export default function SettingsPage() {
  const { notify } = useToast();
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<'personal_accounts' | 'shared_password'>('personal_accounts');
  const [sharedPw, setSharedPw] = useState('');
  const [orgName, setOrgName] = useState('');
  const [autoLogout, setAutoLogout] = useState('10');
  const [calPolicy, setCalPolicy] = useState<CalibrationPolicy>('warn');
  const [certifierOwnComp, setCertifierOwnComp] = useState(false);
  const initial = useRef({
    mode: 'personal_accounts',
    orgName: '',
    autoLogout: '10',
    calPolicy: 'warn' as CalibrationPolicy,
    certifierOwnComp: false,
  });

  useEffect(() => {
    (async () => {
      const m = await getSetting(SettingKeys.APPROVAL_MODE);
      const resolvedMode = m === 'shared_password' ? 'shared_password' : 'personal_accounts';
      const org = (await getSetting(SettingKeys.ORG_NAME)) ?? '';
      const al = (await getSetting(SettingKeys.ADMIN_AUTOLOGOUT_MIN)) ?? '10';
      const cp = await getCalibrationPolicy();
      const coc = await getCertifierRequireOwnCompetency();
      setMode(resolvedMode);
      setOrgName(org);
      setAutoLogout(al);
      setCalPolicy(cp);
      setCertifierOwnComp(coc);
      initial.current = {
        mode: resolvedMode,
        orgName: org.trim(),
        autoLogout: String(parseInt(al, 10) || 10),
        calPolicy: cp,
        certifierOwnComp: coc,
      };
      setLoading(false);
    })();
  }, []);

  const save = async () => {
    await setSetting(SettingKeys.APPROVAL_MODE, mode);
    await setSetting(SettingKeys.ORG_NAME, orgName.trim());
    await setSetting(SettingKeys.ADMIN_AUTOLOGOUT_MIN, String(parseInt(autoLogout, 10) || 10));
    await setCalibrationPolicy(calPolicy);
    await setCertifierRequireOwnCompetency(certifierOwnComp);
    if (mode === 'shared_password' && sharedPw) {
      await setSetting(SettingKeys.APPROVER_SHARED_HASH, await hashPassword(sharedPw));
    }
    setSharedPw('');
    initial.current = {
      mode,
      orgName: orgName.trim(),
      autoLogout: String(parseInt(autoLogout, 10) || 10),
      calPolicy,
      certifierOwnComp,
    };
    notify('ההגדרות נשמרו', 'ok');
  };

  // Unsaved-changes guard for back-navigation.
  const dirty =
    mode !== initial.current.mode ||
    orgName.trim() !== initial.current.orgName ||
    String(parseInt(autoLogout, 10) || 10) !== initial.current.autoLogout ||
    calPolicy !== initial.current.calPolicy ||
    certifierOwnComp !== initial.current.certifierOwnComp ||
    sharedPw.length > 0;
  useUnsavedGuard(() => dirty, save);

  if (loading) return <Spinner />;

  return (
    <div className="max-w-2xl space-y-6">
      <section className="card p-5">
        <h2 className="mb-1 text-lg font-bold text-slate-700">הרשאות ואישור</h2>
        <p className="mb-4 text-sm text-slate-500">
          קביעת אופן אימות המאשר. מומלץ להשתמש בחשבונות אישיים כדי שהמערכת תדע בדיוק מי אישר.
        </p>
        <div className="space-y-3">
          <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-3">
            <input
              type="radio"
              className="mt-1 h-5 w-5"
              checked={mode === 'personal_accounts'}
              onChange={() => setMode('personal_accounts')}
            />
            <div>
              <div className="font-semibold text-slate-800">חשבונות מאשרים אישיים (מומלץ)</div>
              <div className="text-sm text-slate-500">
                כל מאשר מתחבר עם שם משתמש וסיסמה אישיים. מונע אישור עצמי לפי מזהה משתמש.
              </div>
            </div>
          </label>
          <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-3">
            <input
              type="radio"
              className="mt-1 h-5 w-5"
              checked={mode === 'shared_password'}
              onChange={() => setMode('shared_password')}
            />
            <div className="flex-1">
              <div className="font-semibold text-slate-800">סיסמת מאשר משותפת</div>
              <div className="text-sm text-slate-500">
                סיסמה אחת לאישור (בנוסף לחשבון המאשר). ניתן לעבור בהמשך לחשבונות אישיים.
              </div>
              {mode === 'shared_password' && (
                <input
                  type="password"
                  className="input mt-2"
                  placeholder="הגדר/עדכן סיסמת מאשר משותפת"
                  value={sharedPw}
                  onChange={(e) => setSharedPw(e.target.value)}
                />
              )}
            </div>
          </label>
        </div>
      </section>

      <section className="card p-5">
        <h2 className="mb-4 text-lg font-bold text-slate-700">כללי</h2>
        <div className="space-y-4">
          <div>
            <label className="label">שם ארגון / מערכת</label>
            <input className="input" value={orgName} onChange={(e) => setOrgName(e.target.value)} />
          </div>
          <div>
            <label className="label">ניתוק מנהל אוטומטי לאחר (דקות)</label>
            <input
              type="number"
              min={1}
              className="input max-w-[140px]"
              value={autoLogout}
              onChange={(e) => setAutoLogout(e.target.value)}
            />
          </div>
        </div>
      </section>

      <section className="card p-5">
        <h2 className="mb-1 text-lg font-bold text-slate-700">ציוד הדורש כיול</h2>
        <p className="mb-4 text-sm text-slate-500">
          התנהגות המערכת כאשר בבד״ח נעשה שימוש בציוד שפג תוקף הכיול שלו (נכון לתאריך הבדיקה).
        </p>
        <div className="space-y-3">
          <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-3">
            <input type="radio" className="mt-1 h-5 w-5" checked={calPolicy === 'warn'} onChange={() => setCalPolicy('warn')} />
            <div>
              <div className="font-semibold text-slate-800">התרעה בלבד (ברירת מחדל)</div>
              <div className="text-sm text-slate-500">
                מוצגת אזהרה ברורה למבצע ולמאשר, אך ניתן לבצע ולהגיש את הבד״ח.
              </div>
            </div>
          </label>
          <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-3">
            <input type="radio" className="mt-1 h-5 w-5" checked={calPolicy === 'block'} onChange={() => setCalPolicy('block')} />
            <div>
              <div className="font-semibold text-slate-800">חסימת ביצוע באמצעות ציוד שפג תוקפו</div>
              <div className="text-sm text-slate-500">
                לא ניתן להגיש בד״ח לאישור כל עוד נעשה בו שימוש בציוד שפג תוקף הכיול שלו.
              </div>
            </div>
          </label>
        </div>
      </section>

      <section className="card p-5">
        <h2 className="mb-1 text-lg font-bold text-slate-700">הסמכות (מסמיך)</h2>
        <p className="mb-4 text-sm text-slate-500">
          מדיניות ביצוע הסמכות על ידי בעלי הרשאת מסמיך.
        </p>
        <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-3">
          <input
            type="checkbox"
            className="mt-1 h-5 w-5"
            checked={certifierOwnComp}
            onChange={(e) => setCertifierOwnComp(e.target.checked)}
          />
          <div>
            <div className="font-semibold text-slate-800">
              מסמיך חייב להיות מוסמך בעצמו במערכת ובדרג
            </div>
            <div className="text-sm text-slate-500">
              כאשר מופעל — מסמיך יוכל להסמיך עובד במערכת ודרג מסוימים רק אם הוא עצמו
              מחזיק בהסמכה פעילה (בתוקף) לאותם מערכת ודרג.
            </div>
          </div>
        </label>
      </section>

      <button className="btn-primary btn-lg" onClick={save}>
        שמור הגדרות
      </button>

      <QualitySettingsSection />
    </div>
  );
}
