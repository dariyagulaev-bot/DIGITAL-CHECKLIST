/**
 * הגדרת כל הטבלאות והשדות במקום אחד.
 * הטפסים, יומן השינויים, הדוחות, הייצוא והייבוא נגזרים מכאן:
 * הוספת שדה חדש = שורה אחת בקובץ הזה, ללא שינוי במבנה הנתונים הקיים.
 */
export type FieldType = 'text' | 'long' | 'money' | 'int' | 'date' | 'time' | 'bool' | 'select' | 'color' | 'icon' | 'ref' | 'tel' | 'email' | 'json' | 'image';
export interface Field {
  key: string; label: string; type: FieldType;
  options?: readonly (readonly [string, string])[];
  ref?: Table; group?: string; wide?: boolean; hint?: string; required?: boolean;
  /** לא נרשם ביומן השינויים ולא מוצג בטפסים */
  internal?: boolean;
  /** מוצג רק כשמעקב התשלומים פעיל */
  track?: boolean;
  /** מוצג רק אם התנאי מתקיים */
  when?: (r: any) => boolean;
}
export const TABLES = ['company', 'person', 'contract', 'category', 'charge', 'payment', 'doc', 'task', 'note', 'reminder', 'scenario', 'alert', 'fieldDef', 'settings', 'device', 'log'] as const;
export type Table = (typeof TABLES)[number];

export const PERSON_KINDS = [['contractor', 'קבלן'], ['employee', 'עובד'], ['external', 'חברה חיצונית']] as const;
export const CONTRACT_TYPES = [['services', 'מתן שירותים'], ['employment', 'העסקה'], ['project', 'פרויקט'], ['maintenance', 'תחזוקה'], ['rent', 'שכירות'], ['consulting', 'ייעוץ'], ['framework', 'הסכם מסגרת'], ['other', 'אחר']] as const;
export const DECISIONS = [
  ['unchecked', 'טרם נבדק'], ['pending', 'ממתין להחלטה'], ['negotiating', 'במשא ומתן'],
  ['extend', 'הוחלט להאריך את החוזה'], ['declined', 'הוחלט שלא להאריך'], ['renewed', 'החוזה חודש'],
] as const;
export const DECISION_DOT: Record<string, string> = { unchecked: '⚪', pending: '🟡', negotiating: '🟠', extend: '🟢', declined: '🔴', renewed: '🔵' };
export const YESNO = [['', 'טרם הוחלט'], ['yes', 'כן'], ['no', 'לא']] as const;
export const FREQS = [['monthly', 'חודשי'], ['bimonthly', 'דו־חודשי'], ['quarterly', 'רבעוני'], ['semiannual', 'חצי שנתי'], ['annual', 'שנתי'], ['once', 'חד־פעמי']] as const;
export const FREQ_MONTHS: Record<string, number> = { monthly: 1, bimonthly: 2, quarterly: 3, semiannual: 6, annual: 12, once: 0 };
export const METHODS = [['', '—'], ['transfer', 'העברה בנקאית'], ['check', 'צ׳ק'], ['card', 'כרטיס אשראי'], ['standing', 'הוראת קבע'], ['cash', 'מזומן'], ['bit', 'אפליקציית תשלום'], ['other', 'אחר']] as const;
export const DOC_KINDS = [['contract', 'חוזה חתום'], ['appendix', 'נספח לחוזה'], ['insurance', 'אישור ביטוח'], ['invoice', 'חשבונית / קבלה'], ['municipal', 'עירייה וארנונה'], ['renewal', 'הארכת חוזה'], ['image', 'תמונה'], ['other', 'מסמך נוסף']] as const;
export const PRIORITIES = [['urgent', 'דחופה'], ['high', 'גבוהה'], ['normal', 'רגילה'], ['low', 'נמוכה']] as const;
export const TASK_STATUS = [['open', 'פתוחה'], ['doing', 'בביצוע'], ['done', 'הושלמה']] as const;
export const NOTE_KINDS = [['note', 'הערה'], ['call', 'שיחה'], ['meeting', 'פגישה'], ['summary', 'סיכום'], ['decision', 'החלטה']] as const;
export const REPEATS = [['', 'ללא חזרה'], ['daily', 'כל יום'], ['weekly', 'כל שבוע'], ['monthly', 'כל חודש'], ['yearly', 'כל שנה']] as const;
export const CUSTOM_TYPES = [['text', 'טקסט'], ['long', 'טקסט ארוך'], ['int', 'מספר'], ['money', 'סכום'], ['date', 'תאריך'], ['bool', 'כן / לא']] as const;

const f = (key: string, label: string, type: FieldType = 'text', x: Partial<Field> = {}): Field => ({ key, label, type, ...x });
const hasOption = (c: any) => !!c.hasOption;

export const META: Record<Table, { label: string; fields: Field[]; title: (r: any) => string }> = {
  company: {
    label: 'חברה', title: r => r.name, fields: [
      f('name', 'שם החברה', 'text', { required: true }), f('regNo', 'ח״פ / עוסק מורשה'), f('contact', 'איש קשר'), f('phone', 'טלפון', 'tel'),
      f('email', 'דוא״ל', 'email'), f('address', 'כתובת'), f('logo', 'לוגו', 'image'), f('notes', 'הערות', 'long', { wide: true }), f('custom', 'שדות נוספים', 'json', { internal: true }),
    ],
  },
  person: {
    label: 'עובד / קבלן', title: r => r.name, fields: [
      f('name', 'שם מלא', 'text', { required: true }), f('kind', 'סוג', 'select', { options: PERSON_KINDS }), f('idNo', 'מספר תעודת זהות'),
      f('companyId', 'חברה', 'ref', { ref: 'company' }), f('role', 'תפקיד'), f('field', 'תחום עיסוק'), f('phone', 'טלפון', 'tel'), f('email', 'דוא״ל', 'email'),
      f('address', 'כתובת'), f('contactName', 'איש קשר מטעם החברה'), f('photo', 'תמונה', 'image'), f('notes', 'הערות חופשיות', 'long', { wide: true }),
      f('archivedAt', 'הועבר לארכיון', 'date', { internal: true }), f('custom', 'שדות נוספים', 'json', { internal: true }), f('alerts', 'הגדרות התראה אישיות', 'json', { internal: true }),
    ],
  },
  contract: {
    label: 'חוזה', title: r => r.name || `חוזה ${r.number ?? ''}`, fields: [
      f('number', 'מספר חוזה', 'text', { group: 'פרטי החוזה' }), f('name', 'שם החוזה', 'text', { group: 'פרטי החוזה' }), f('type', 'סוג ההתקשרות', 'select', { options: CONTRACT_TYPES, group: 'פרטי החוזה' }),
      f('start', 'תאריך תחילה', 'date', { required: true, group: 'תקופה' }), f('end', 'תאריך סיום', 'date', { required: true, group: 'תקופה' }),
      f('monthly', 'סכום חודשי / שכר', 'money', { group: 'תנאים ושכר' }), f('payDay', 'יום תשלום בחודש', 'int', { track: true, group: 'תנאים ושכר', hint: '1–31, ברירת מחדל 10' }), f('settledUntil', 'התשלומים שולמו עד', 'date', { track: true, group: 'תנאים ושכר', hint: 'מה שמועדו עד התאריך הזה נחשב כשולם ולא יסומן באיחור' }),
      f('hasOption', 'קיימת אופציה להארכה', 'bool', { group: 'אופציה והודעה מוקדמת' }),
      f('optionsTotal', 'מספר אופציות', 'int', { group: 'אופציה והודעה מוקדמת', when: hasOption }), f('optionsLeft', 'אופציות שנותרו', 'int', { group: 'אופציה והודעה מוקדמת', when: hasOption }),
      f('optionMonths', 'משך כל הארכה (חודשים)', 'int', { group: 'אופציה והודעה מוקדמת', when: hasOption }), f('optionDeadline', 'מועד אחרון למימוש האופציה', 'date', { group: 'אופציה והודעה מוקדמת', when: hasOption }),
      f('noticeDays', 'הודעה מוקדמת (ימים)', 'int', { group: 'אופציה והודעה מוקדמת' }),
      f('terms', 'תנאים מיוחדים', 'long', { wide: true, group: 'תנאים והערות' }), f('notes', 'הערות', 'long', { wide: true, group: 'תנאים והערות' }),
      f('state', 'מצב', 'select', { options: [['active', 'פעיל'], ['renewed', 'חודש (חוזה קודם)'], ['closed', 'נסגר']], internal: true }), f('closedAt', 'תאריך סגירה', 'date', { internal: true }), f('prevId', 'חוזה קודם', 'ref', { ref: 'contract', internal: true }),
      f('decision', 'סטטוס החלטה', 'select', { options: DECISIONS, group: 'החלטה' }), f('wantExtend', 'מעוניינים להאריך?', 'select', { options: YESNO, group: 'החלטה' }),
      f('wantImprove', 'מעוניינים לשפר תנאים?', 'select', { options: YESNO, group: 'החלטה' }), f('needRaise', 'נדרש עדכון שכר?', 'select', { options: YESNO, group: 'החלטה' }),
      f('proposed', 'שכר מוצע', 'money', { group: 'החלטה' }), f('proposedTerms', 'תנאים מוצעים', 'long', { group: 'החלטה' }), f('changes', 'פירוט השינויים המבוקשים', 'long', { group: 'החלטה' }),
      f('decisionDate', 'תאריך קבלת ההחלטה', 'date', { group: 'החלטה' }), f('reasons', 'הערות ונימוקים', 'long', { group: 'החלטה' }), f('custom', 'שדות נוספים', 'json', { internal: true }),
    ],
  },
  category: {
    label: 'קטגוריה', title: r => r.name, fields: [
      f('name', 'שם הקטגוריה', 'text', { required: true }), f('color', 'צבע', 'color'), f('icon', 'אייקון', 'icon'), f('parentId', 'תת־קטגוריה של', 'ref', { ref: 'category' }),
      f('personId', 'עבור', 'ref', { ref: 'person' }), f('isDefault', 'נוספת אוטומטית לכל כרטיס חדש', 'bool'), f('expiry', 'התראה לפני תאריך הסיום (כמו פקיעת ביטוח)', 'bool'),
      f('hidden', 'מוסתרת', 'bool'), f('order', 'סדר', 'int', { internal: true }),
    ],
  },
  charge: {
    label: 'קטגוריה בכרטיס', title: () => '', fields: [
      f('personId', 'עובד / קבלן', 'ref', { ref: 'person', internal: true }), f('categoryId', 'קטגוריה', 'ref', { ref: 'category', required: true }),
      f('amount', 'סכום', 'money'), f('freq', 'תדירות', 'select', { options: FREQS }), f('start', 'תאריך תחילה', 'date'), f('end', 'תאריך סיום', 'date', { hint: 'ריק = עד סוף החוזה' }), f('settledUntil', 'התשלומים שולמו עד', 'date', { track: true, hint: 'מה שמועדו עד התאריך הזה נחשב כשולם ולא יסומן באיחור' }),
      f('method', 'אמצעי תשלום', 'select', { options: METHODS, track: true }), f('remindDays', 'תזכורת: כמה ימים מראש', 'text', { track: true, hint: 'למשל 14, 7, 1. ריק = לפי ההגדרות הכלליות' }), f('remindTime', 'שעת התזכורת', 'time', { track: true }), f('remindOff', 'ללא תזכורות', 'bool', { track: true }),
      f('notes', 'הערות', 'long', { wide: true }), f('hidden', 'מוסתרת', 'bool', { internal: true }), f('order', 'סדר', 'int', { internal: true }), f('custom', 'שדות נוספים', 'json', { internal: true }),
    ],
  },
  payment: {
    label: 'תשלום', title: r => `תשלום ${r.due ?? ''}`, fields: [
      f('status', 'סטטוס', 'select', { options: [['paid', 'שולם'], ['open', 'טרם שולם'], ['skipped', 'בוטל']] }), f('paidDate', 'תאריך תשלום בפועל', 'date'), f('paidAmount', 'סכום ששולם', 'money'),
      f('method', 'אמצעי תשלום', 'select', { options: METHODS }), f('ref', 'מספר אסמכתה'), f('notes', 'הערות', 'long', { wide: true }),
      f('chargeId', 'חיוב', 'json', { internal: true }), f('contractId', 'חוזה', 'json', { internal: true }), f('personId', 'עובד / קבלן', 'json', { internal: true }), f('categoryId', 'קטגוריה', 'json', { internal: true }), f('due', 'מועד', 'date', { internal: true }), f('amount', 'סכום', 'money', { internal: true }),
    ],
  },
  doc: {
    label: 'מסמך', title: r => r.name, fields: [
      f('name', 'שם המסמך', 'text', { required: true }), f('kind', 'סוג', 'select', { options: DOC_KINDS }), f('personId', 'עובד / קבלן', 'ref', { ref: 'person' }), f('companyId', 'חברה', 'ref', { ref: 'company' }),
      f('expiry', 'תאריך תפוגה', 'date'), f('remindDays', 'תזכורת: כמה ימים לפני', 'text', { hint: 'למשל 30, 7. ריק = לפי ההגדרות' }), f('notes', 'הערות', 'long', { wide: true }),
      f('fileId', 'קובץ', 'json', { internal: true }), f('mime', 'סוג קובץ', 'json', { internal: true }), f('size', 'גודל', 'json', { internal: true }), f('taskId', 'משימה', 'json', { internal: true }), f('paymentId', 'תשלום', 'json', { internal: true }), f('contractId', 'חוזה', 'json', { internal: true }), f('chargeId', 'חיוב', 'json', { internal: true }), f('at', 'נוסף', 'json', { internal: true }),
    ],
  },
  task: {
    label: 'משימה', title: r => r.title, fields: [
      f('title', 'כותרת', 'text', { required: true, wide: true }), f('desc', 'תיאור', 'long', { wide: true }), f('due', 'תאריך יעד', 'date'), f('priority', 'דחיפות', 'select', { options: PRIORITIES }),
      f('remindDate', 'תזכורת לטלפון: תאריך', 'date'), f('remindTime', 'שעה', 'time'), f('personId', 'עובד / קבלן', 'ref', { ref: 'person' }), f('companyId', 'חברה', 'ref', { ref: 'company' }),
      f('status', 'סטטוס', 'select', { options: TASK_STATUS }), f('doneAt', 'הושלמה בתאריך', 'date', { internal: true }),
    ],
  },
  note: { label: 'הערה', title: r => (r.text ?? '').slice(0, 40), fields: [f('kind', 'סוג', 'select', { options: NOTE_KINDS }), f('text', 'תוכן', 'long', { required: true, wide: true }), f('personId', 'עובד / קבלן', 'ref', { ref: 'person', internal: true }), f('at', 'מועד', 'json', { internal: true })] },
  reminder: {
    label: 'תזכורת אישית', title: r => r.title, fields: [
      f('title', 'מה להזכיר?', 'text', { required: true, wide: true }), f('date', 'תאריך', 'date', { required: true }), f('time', 'שעה', 'time'), f('repeat', 'חזרה', 'select', { options: REPEATS }), f('personId', 'עובד / קבלן', 'ref', { ref: 'person' }), f('notes', 'פירוט', 'long', { wide: true }), f('done', 'טופלה', 'bool', { internal: true }),
    ],
  },
  scenario: { label: 'תרחיש', title: r => r.name, fields: [f('name', 'שם התרחיש', 'text', { required: true }), f('personId', 'עובד', 'ref', { ref: 'person', internal: true }), f('data', 'נתונים', 'json', { internal: true }), f('at', 'נוצר', 'json', { internal: true })] },
  alert: { label: 'התראה', title: () => 'התראה', fields: [f('handled', 'טופלה', 'json', { internal: true }), f('snooze', 'נדחתה ל', 'date', { internal: true })] },
  fieldDef: { label: 'שדה מותאם', title: r => r.label, fields: [f('label', 'שם השדה', 'text', { required: true }), f('type', 'סוג', 'select', { options: CUSTOM_TYPES }), f('entity', 'שייך ל', 'json', { internal: true }), f('categoryId', 'קטגוריה', 'json', { internal: true })] },
  settings: { label: 'הגדרות', title: () => 'הגדרות', fields: [f('systemName', 'שם המערכת'), f('logo', 'לוגו המערכת', 'image'), f('alerts', 'הגדרות התראות', 'json', { internal: true }), f('home', 'מסך הבית', 'json', { internal: true }), f('track', 'מעקב תשלומים', 'bool', { internal: true }), f('seeded', 'אותחל', 'json', { internal: true })] },
  device: { label: 'מכשיר', title: r => r.name, fields: [f('name', 'שם המכשיר'), f('kind', 'סוג', 'json', { internal: true }), f('addrs', 'כתובות', 'json', { internal: true }), f('seen', 'נראה לאחרונה', 'json', { internal: true })] },
  log: { label: 'רישום', title: () => '', fields: [] },
};
export const field = (t: Table, key: string) => META[t].fields.find(x => x.key === key);
export const optLabel = (opts: readonly (readonly [string, string])[], v: any) => opts.find(o => o[0] === (v ?? ''))?.[1] ?? '';
