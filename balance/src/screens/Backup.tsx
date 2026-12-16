import { useRef, useState } from 'react';
import { downloadBackup, restoreBackup, wipeAll } from '../data/backup';
import { Icon } from '../components/Icon';
import { Top } from '../components/ui';
import { toast } from '../router';

export function Backup() {
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="stack">
      <Top title="גיבוי ושחזור" back />
      <div className="card stack">
        <div className="row"><span className="bubble sage"><Icon name="download" /></span><h3 className="grow" style={{ margin: 0 }}>יצירת גיבוי</h3></div>
        <div className="small muted">קובץ אחד עם כל הנתונים והתמונות. בטלפון ייפתח חלון שיתוף: אפשר לשמור ל"קבצים", ל־Google Drive או לשלוח לעצמך. הקובץ כולל מידע אישי ובריאותי, אז כדאי לשמור אותו במקום פרטי.</div>
        <button className="btn sage" disabled={busy} onClick={async () => {
          setBusy(true);
          try { const r = await downloadBackup(); if (r !== 'cancelled') toast('הגיבוי נוצר'); } catch { toast('יצירת הגיבוי נכשלה'); }
          setBusy(false);
        }}>יצירת קובץ גיבוי</button>
      </div>
      <div className="card stack">
        <div className="row"><span className="bubble water"><Icon name="upload" /></span><h3 className="grow" style={{ margin: 0 }}>שחזור מגיבוי</h3></div>
        <div className="small muted">השחזור מחליף את כל הנתונים שבמכשיר בנתונים מהקובץ.</div>
        <input ref={file} type="file" accept="application/json,.json" className="sr" onChange={async e => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f || !confirm('לשחזר מהקובץ? הנתונים הנוכחיים יוחלפו.')) return;
          setBusy(true);
          try { await restoreBackup(f); toast('השחזור הושלם'); setTimeout(() => { location.hash = '#/'; location.reload(); }, 600); }
          catch (err) { toast((err as Error).message || 'הקובץ לא תקין'); }
          setBusy(false);
        }} />
        <button className="btn ghost" disabled={busy} onClick={() => file.current?.click()}>בחירת קובץ גיבוי</button>
      </div>
      <div className="card stack">
        <div className="row"><span className="bubble"><Icon name="trash" /></span><h3 className="grow" style={{ margin: 0 }}>מחיקת כל הנתונים</h3></div>
        <div className="small muted">מוחק לצמיתות את כל המידע והתמונות מהמכשיר. כדאי ליצור גיבוי לפני כן.</div>
        <button className="btn danger" onClick={async () => {
          if (!confirm('למחוק את כל הנתונים? אי אפשר לבטל.')) return;
          if (!confirm('בטוח? זה הצעד האחרון.')) return;
          await wipeAll(); location.hash = '#/'; location.reload();
        }}>מחיקה מלאה</button>
      </div>
    </div>
  );
}
