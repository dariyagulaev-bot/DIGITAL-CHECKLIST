import { CONTRACT_TYPES, FREQS, PERSON_KINDS, type Table } from '../domain/schema';
import { isISO, parseDate } from '../domain/dates';
import { num } from '../domain/money';
import { categoriesFor, yesterday } from './actions';
import { uid } from './crypto';
import type { Patch, Store } from './store';
import type { Sheet } from './xlsx';

/** עמודות הייבוא, עם שמות חלופיים שמזוהים אוטומטית. */
const COLS: { key: string; label: string; alt: string[]; type?: 'date' | 'num' | 'bool' }[] = [
  { key: 'name', label: 'שם מלא', alt: ['שם', 'שם עובד', 'שם קבלן', 'שם העובד', 'עובד / קבלן', 'name'] }, { key: 'kind', label: 'סוג', alt: ['סוג עובד'] }, { key: 'idNo', label: 'תעודת זהות', alt: ['ת.ז', 'ת.ז.', 'תז', 'מספר תעודת זהות'] },
  { key: 'company', label: 'חברה', alt: ['שם החברה', 'שם חברה', 'company'] }, { key: 'regNo', label: 'ח״פ', alt: ['חפ', 'ח.פ', 'ח.פ.', 'עוסק מורשה', 'ח״פ / עוסק מורשה'] }, { key: 'role', label: 'תפקיד', alt: [] }, { key: 'field', label: 'תחום עיסוק', alt: ['תחום'] },
  { key: 'phone', label: 'טלפון', alt: ['נייד', 'מספר טלפון', 'phone'] }, { key: 'email', label: 'דוא״ל', alt: ['אימייל', 'מייל', 'דואר אלקטרוני', 'email'] }, { key: 'address', label: 'כתובת', alt: [] },
  { key: 'number', label: 'מספר חוזה', alt: ["מס' חוזה", 'חוזה'] }, { key: 'cname', label: 'שם החוזה', alt: [] }, { key: 'type', label: 'סוג ההתקשרות', alt: ['סוג התקשרות'] }, { key: 'start', label: 'תאריך תחילה', alt: ['תחילת חוזה', 'תאריך התחלה', 'התחלה'], type: 'date' }, { key: 'end', label: 'תאריך סיום', alt: ['סיום חוזה', 'סיום'], type: 'date' },
  { key: 'monthly', label: 'סכום חודשי', alt: ['שכר', 'שכר חודשי', 'עלות חודשית', 'סכום חודשי / שכר'], type: 'num' }, { key: 'optionsTotal', label: 'מספר אופציות', alt: ['אופציות'], type: 'num' }, { key: 'optionsLeft', label: 'אופציות שנותרו', alt: [], type: 'num' }, { key: 'optionMonths', label: 'משך הארכה (חודשים)', alt: ['משך כל הארכה (חודשים)'], type: 'num' }, { key: 'noticeDays', label: 'הודעה מוקדמת (ימים)', alt: ['הודעה מוקדמת'], type: 'num' }, { key: 'notes', label: 'הערות', alt: ['הערות חופשיות'] },
];
const norm = (s: string) => s.replace(/["״'׳.\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
export interface ImportRow { line: number; v: Record<string, any>; charges: { categoryId: string; amount: number }[]; errors: string[]; skip?: string }
export function parseImport(s: Store, table: string[][]): { rows: ImportRow[]; known: string[]; unknown: string[] } {
  const hi = table.findIndex(r => r.some(c => COLS[0].alt.concat(COLS[0].label).some(a => norm(a) === norm(c)))); if (hi < 0) throw new Error('לא נמצאה עמודה בשם "שם מלא". אפשר להוריד תבנית מוכנה ולמלא אותה.');
  const cats = categoriesFor(s), head = table[hi].map(h => { const n = norm(h); return { h, col: COLS.find(c => [c.label, ...c.alt].some(a => norm(a) === n)), cat: cats.find(c => norm(c.name) === n) }; });
  const existing = new Set(s.list('contract').map(c => c.number && `${c.number}`).filter(Boolean));
  const rows = table.slice(hi + 1).map((r, i): ImportRow => {
    const v: Record<string, any> = {}, errors: string[] = [], charges: ImportRow['charges'] = [];
    head.forEach(({ col, cat }, j) => {
      const x = r[j] ?? ''; if (!x) return;
      if (cat) { charges.push({ categoryId: cat.id, amount: num(x) }); return; } if (!col) return;
      if (col.type === 'date') { const d = isISO(x) ? x : parseDate(x); if (d) v[col.key] = d; else errors.push(`${col.label}: "${x}" אינו תאריך תקין`); }
      else if (col.type === 'num') { if (!/\d/.test(x)) errors.push(`${col.label}: "${x}" אינו מספר`); else v[col.key] = num(x); } else v[col.key] = x;
    });
    if (!v.name) errors.push('חסר שם'); if (v.start && v.end && v.end < v.start) errors.push('תאריך הסיום מוקדם מתאריך התחילה'); if (!!v.start !== !!v.end) errors.push('נדרשים גם תאריך תחילה וגם תאריך סיום');
    return { line: hi + i + 2, v, charges, errors, skip: v.number && existing.has(v.number) ? 'מספר החוזה כבר קיים במערכת' : undefined };
  }).filter(r => Object.keys(r.v).length || r.charges.length);
  return { rows, known: head.filter(h => h.col || h.cat).map(h => h.h), unknown: head.filter(h => h.h && !h.col && !h.cat).map(h => h.h) };
}
const pick = (opts: readonly (readonly [string, string])[], label: string | undefined, d: string) => opts.find(o => o[1] === label)?.[0] ?? d;
export function runImport(s: Store, rows: ImportRow[]): number {
  const tx: [Table, string, Patch][] = [], cos = new Map(s.list('company').map(c => [norm(c.name), c.id])), cats = categoriesFor(s).filter(c => c.isDefault && !c.hidden); let n = 0;
  for (const { v, charges, errors, skip } of rows) {
    if (errors.length || skip) continue; n++;
    let companyId: string | null = null;
    if (v.company) { companyId = cos.get(norm(v.company)) ?? null; if (!companyId) { companyId = uid(); cos.set(norm(v.company), companyId); tx.push(['company', companyId, { name: v.company, regNo: v.regNo }]); } }
    const id = uid(), { name, idNo, role, field, phone, email, address, notes } = v;
    tx.push(['person', id, { name, idNo, role, field, phone, email, address, notes, companyId, kind: pick(PERSON_KINDS, v.kind, 'contractor') }]);
    if (v.start) { const total = v.optionsTotal ?? v.optionsLeft ?? 0; tx.push(['contract', uid(), { personId: id, number: v.number, name: v.cname, type: pick(CONTRACT_TYPES, v.type, 'services'), start: v.start, end: v.end, monthly: v.monthly ?? 0, payDay: 10, settledUntil: yesterday(), state: 'active', decision: 'unchecked', hasOption: total > 0, optionsTotal: total, optionsLeft: v.optionsLeft ?? total, optionMonths: v.optionMonths, noticeDays: v.noticeDays }]); }
    cats.forEach((c, i) => tx.push(['charge', uid(), { personId: id, categoryId: c.id, amount: charges.find(x => x.categoryId === c.id)?.amount ?? 0, freq: 'monthly', settledUntil: yesterday(), order: i }]));
    charges.filter(x => !cats.some(c => c.id === x.categoryId)).forEach((x, i) => tx.push(['charge', uid(), { personId: id, categoryId: x.categoryId, amount: x.amount, freq: 'monthly', settledUntil: yesterday(), order: 20 + i }]));
  }
  s.tx(tx, { action: 'יובא מ־Excel' }); return n;
}
export const importTemplate = (s: Store): Sheet[] => [{ name: 'ייבוא', rows: [[...COLS.map(c => c.label), ...categoriesFor(s).filter(c => c.isDefault).map(c => c.name)], ['ישראל ישראלי', 'קבלן', '', 'חברה לדוגמה', '', 'מנהל עבודה', 'בנייה', '050-0000000', '', '', '2027/1', 'הסכם שירותים', 'מתן שירותים', { date: '2027-01-01' }, { date: '2027-12-31' }, 10000, 2, 2, 12, 30, 'שורת דוגמה, יש למחוק', 500, 200, 300, 100]] }];
export const freqLabel = (f: string) => FREQS.find(x => x[0] === f)?.[1] ?? '';
