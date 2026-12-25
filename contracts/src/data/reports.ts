import { DECISIONS, FREQS, META, METHODS, PERSON_KINDS, CONTRACT_TYPES, optLabel } from '../domain/schema';
import { tracking, STATUS_LABEL, PAY_LABEL, chargeMonthly, contractTotal, contractsOf, effectiveEnd, payValue, personMonthly, sumPay, type Pay } from '../domain/calc';
import { addDays, addMonthKey, durationText, fmtDate, fmtDateTime, monthEnd, monthLabel, monthRange, today } from '../domain/dates';
import { ils, num, pct, r2 } from '../domain/money';
import { allContracts, current, inRange, payments, type CRow } from '../domain/stats';
import { categoryName } from './actions';
import type { Store } from './store';
import type { Cell, Sheet } from './xlsx';

type Kind = 'text' | 'money' | 'date' | 'int';
export interface Column { key: string; label: string; kind?: Kind; off?: boolean; sum?: boolean }
export interface Report { title: string; sub: string; columns: Column[]; rows: Record<string, any>[]; kpis?: [string, string][] }
export interface ReportOpts { from: string; to: string; companyId?: string; personId?: string; days: number }
export interface ReportDef { track?: boolean; id: string; label: string; desc: string; period?: 'month' | 'year' | 'days'; build: (s: Store, o: ReportOpts) => Report }

const contractCols: Column[] = [
  { key: 'name', label: 'שם' }, { key: 'company', label: 'חברה' }, { key: 'number', label: 'מספר חוזה' }, { key: 'cname', label: 'שם החוזה', off: true }, { key: 'type', label: 'סוג התקשרות', off: true }, { key: 'status', label: 'סטטוס' }, { key: 'start', label: 'תחילה', kind: 'date' }, { key: 'end', label: 'סיום', kind: 'date' }, { key: 'left', label: 'ימים שנותרו', kind: 'int' },
  { key: 'monthly', label: 'סכום חודשי', kind: 'money', sum: true }, { key: 'allin', label: 'עלות חודשית כוללת', kind: 'money', sum: true, off: true }, { key: 'total', label: 'עלות כל התקופה', kind: 'money', sum: true, off: true }, { key: 'options', label: 'אופציות שנותרו', kind: 'int' }, { key: 'optionDeadline', label: 'מועד אחרון לאופציה', kind: 'date', off: true }, { key: 'decision', label: 'החלטה' }, { key: 'phone', label: 'טלפון', off: true }, { key: 'notes', label: 'הערות', off: true },
];
const contractRow = (s: Store, r: CRow) => ({ name: r.p.name, company: r.co?.name ?? '', number: r.c.number, cname: r.c.name, type: optLabel(CONTRACT_TYPES, r.c.type), status: STATUS_LABEL[r.status], start: r.c.start, end: r.c.end, left: ['closed', 'renewed'].includes(r.status) ? null : r.left, monthly: num(r.c.monthly), allin: personMonthly(s, r.p.id).total, total: contractTotal(r.c), options: r.c.hasOption ? num(r.c.optionsLeft) : 0, optionDeadline: r.c.optionDeadline, decision: optLabel(DECISIONS, r.c.decision ?? 'unchecked'), phone: r.p.phone, notes: r.c.notes });
const payCols: Column[] = [{ key: 'due', label: 'מועד', kind: 'date' }, { key: 'name', label: 'שם' }, { key: 'company', label: 'חברה' }, { key: 'category', label: 'קטגוריה' }, { key: 'planned', label: 'מתוכנן', kind: 'money', sum: true }, { key: 'paid', label: 'שולם', kind: 'money', sum: true }, { key: 'status', label: 'סטטוס' }, { key: 'paidDate', label: 'תאריך תשלום', kind: 'date' }, { key: 'method', label: 'אמצעי תשלום', off: true }, { key: 'ref', label: 'אסמכתה', off: true }, { key: 'notes', label: 'הערות', off: true }];
const colsOf = (s: Store) => (tracking(s) ? payCols : payCols.filter(c => ['due', 'name', 'company', 'category', 'planned'].includes(c.key)).map(c => (c.key === 'planned' ? { ...c, label: 'סכום' } : c)));
const payRow = (s: Store, p: Pay) => ({ due: p.due, name: s.get('person', p.personId)?.name, company: s.get('company', p.companyId)?.name ?? '', category: categoryName(s, p.categoryId), planned: p.amount, paid: p.status === 'paid' ? payValue(p) : 0, status: PAY_LABEL[p.status], paidDate: p.paidDate, method: optLabel(METHODS, p.rec?.method), ref: p.rec?.ref, notes: p.rec?.notes });
const match = (o: ReportOpts) => (x: { personId?: string; companyId?: string }) => (!o.personId || x.personId === o.personId) && (!o.companyId || x.companyId === o.companyId);
const cm = (o: ReportOpts) => (r: CRow) => match(o)({ personId: r.p.id, companyId: r.p.companyId });
const period = (o: ReportOpts) => `${fmtDate(o.from)} – ${fmtDate(o.to)}`;

export const REPORTS: ReportDef[] = [
  { id: 'ending', label: 'חוזים לקראת סיום', desc: 'חוזים שמסתיימים בקרוב או שפג תוקפם', period: 'days', build: (s, o) => { const rows = current(s).filter(cm(o)).filter(r => (r.c.state ?? 'active') === 'active' && r.left <= o.days).sort((a, b) => a.left - b.left); return { title: 'חוזים לקראת סיום', sub: `עד ${o.days} ימים קדימה, כולל חוזים שפג תוקפם וטרם טופלו`, columns: contractCols, rows: rows.map(r => contractRow(s, r)), kpis: [['חוזים בדוח', String(rows.length)], ['פג תוקפם', String(rows.filter(r => r.left < 0).length)], ['היקף חודשי', ils(rows.reduce((a, r) => a + num(r.c.monthly), 0))]] }; } },
  { id: 'contracts', label: 'כל החוזים', desc: 'רשימת החוזים הנוכחיים והקודמים', build: (s, o) => { const rows = allContracts(s).filter(cm(o)).sort((a, b) => (a.c.end < b.c.end ? 1 : -1)); return { title: 'רשימת חוזים', sub: `${rows.length} חוזים`, columns: contractCols, rows: rows.map(r => contractRow(s, r)) }; } },
  { id: 'monthly', label: 'הוצאות חודשי', desc: 'כל העלויות בחודש שנבחר', period: 'month', build: (s, o) => payReport(s, o, 'דוח הוצאות חודשי', monthLabel(o.from.slice(0, 7))) },
  { id: 'annual', label: 'הוצאות שנתי', desc: 'סיכום לפי חודש וקטגוריה', period: 'year', build: (s, o) => {
    const ps = inRange(payments(s), o.from, o.to).filter(match(o)), cats = [...new Set(ps.map(p => p.categoryId))];
    const rows = monthRange(o.from.slice(0, 7), o.to.slice(0, 7)).map(k => { const m = ps.filter(p => p.due.startsWith(k)), r: Record<string, any> = { month: monthLabel(k) }; cats.forEach(c => { r[c] = sumPay(m.filter(p => p.categoryId === c)); }); r.total = sumPay(m); r.paid = sumPay(m.filter(p => p.status === 'paid')); return r; });
    return { title: `דוח הוצאות שנתי ${o.from.slice(0, 4)}`, sub: period(o), columns: [{ key: 'month', label: 'חודש' }, ...cats.map(c => ({ key: c, label: categoryName(s, c), kind: 'money' as const, sum: true })), { key: 'total', label: 'סך הכול', kind: 'money', sum: true }, ...(tracking(s) ? [{ key: 'paid', label: 'מתוכו שולם', kind: 'money' as const, sum: true }] : [])], rows, kpis: [['סך ההוצאות', ils(sumPay(ps))], ...(tracking(s) ? [['שולם', ils(sumPay(ps.filter(p => p.status === 'paid')))] as [string, string]] : []), ['ממוצע לחודש', ils(r2(sumPay(ps) / rows.length))]] };
  } },
  { track: true, id: 'unpaid', label: 'תשלומים שטרם שולמו', desc: 'איחורים ותשלומים פתוחים', period: 'days', build: (s, o) => { const ps = payments(s).filter(p => (p.status === 'late' || (p.status === 'open' && p.due <= addDays(today(), o.days))) && !s.get('person', p.personId)?.archivedAt).filter(match(o)), late = ps.filter(p => p.status === 'late'); return { title: 'תשלומים שטרם שולמו', sub: `איחורים ותשלומים ב־${o.days} הימים הקרובים`, columns: payCols.filter(c => !['paid', 'paidDate', 'ref'].includes(c.key)), rows: ps.map(p => payRow(s, p)), kpis: [['באיחור', `${ils(sumPay(late))} (${late.length})`], ['קרובים', ils(sumPay(ps.filter(p => p.status === 'open')))], ['סך הכול', ils(sumPay(ps))]] }; } },
  { id: 'renewals', label: 'השוואת תנאים לפני ואחרי חידוש', desc: 'כל חידוש מול החוזה שקדם לו, וגם הצעות פתוחות', build: (s, o) => {
    const rows: Record<string, any>[] = [];
    for (const r of allContracts(s).filter(cm(o))) {
      const prev = s.get('contract', r.c.prevId), add = (kind: string, a: number, b: number, t1: string, t2: string, date: string) => rows.push({ name: r.p.name, company: r.co?.name ?? '', kind, date, before: a, after: b, diff: r2(b - a), yearly: r2((b - a) * 12), pct: a ? pct(((b - a) / a) * 100) : '', terms1: t1, terms2: t2 });
      if (prev) add('חודש', num(prev.monthly), num(r.c.monthly), prev.terms ?? '', r.c.terms ?? '', r.c.start);
      if ((r.c.state ?? 'active') === 'active' && num(r.c.proposed)) add('הצעה', num(r.c.monthly), num(r.c.proposed), r.c.terms ?? '', r.c.proposedTerms ?? '', addDays(r.c.end, 1));
    }
    rows.sort((a, b) => (a.date < b.date ? 1 : -1));
    return { title: 'השוואת תנאים לפני ואחרי חידוש', sub: `${rows.length} השוואות`, columns: [{ key: 'name', label: 'שם' }, { key: 'company', label: 'חברה' }, { key: 'kind', label: 'סוג' }, { key: 'date', label: 'מתאריך', kind: 'date' }, { key: 'before', label: 'לפני', kind: 'money' }, { key: 'after', label: 'אחרי', kind: 'money' }, { key: 'diff', label: 'הפרש חודשי', kind: 'money' }, { key: 'yearly', label: 'הפרש שנתי', kind: 'money' }, { key: 'pct', label: 'שינוי' }, { key: 'terms1', label: 'תנאים קודמים' }, { key: 'terms2', label: 'תנאים חדשים' }], rows };
  } },
  { track: true, id: 'payments', label: 'כל התשלומים בטווח', desc: 'פירוט מלא כולל אסמכתאות', period: 'year', build: (s, o) => payReport(s, o, 'פירוט תשלומים', period(o)) },
];
function payReport(s: Store, o: ReportOpts, title: string, sub: string): Report {
  const ps = inRange(payments(s), o.from, o.to).filter(match(o)), paid = ps.filter(p => p.status === 'paid');
  return { title, sub, columns: colsOf(s), rows: ps.map(p => payRow(s, p)), kpis: [['סך הכול', ils(sumPay(ps))], ...(tracking(s) ? [['שולם', ils(sumPay(paid))], ['טרם שולם', ils(sumPay(ps.filter(p => p.status !== 'paid')))]] as [string, string][] : [])] };
}

const esc = (v: any) => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const cell = (v: any, k?: Kind) => (v === null || v === undefined || v === '' ? '' : k === 'money' ? ils(v) : k === 'date' ? fmtDate(v) : typeof v === 'number' && v < 0 ? `\u2066${v}\u2069` : String(v));
const nl = (v: any) => esc(v).replace(/\n/g, '<br>');
const pick = (r: Report, cols: string[]) => r.columns.filter(c => cols.includes(c.key));
export const defaultCols = (r: Report) => r.columns.filter(c => !c.off).map(c => c.key);

export function reportSheet(r: Report, cols = defaultCols(r)): Sheet {
  const cs = pick(r, cols), conv = (v: any, k?: Kind): Cell => (v === null || v === undefined || v === '' ? '' : k === 'money' ? { money: num(v) } : k === 'date' ? { date: v } : k === 'int' ? num(v) : typeof v === 'string' ? v.replace(/[\u2066-\u2069]/g, '') : v);
  const total = cs.some(c => c.sum) && r.rows.length > 0;
  return { name: r.title, totalRow: total, rows: [cs.map(c => c.label), ...r.rows.map(x => cs.map(c => conv(x[c.key], c.kind))), ...(total ? [cs.map((c, i): Cell => (c.sum ? { money: sum(r, c) } : i === 0 ? 'סך הכול' : ''))] : [])] };
}
const sum = (r: Report, c: Column) => r2(r.rows.reduce((a, x) => a + num(x[c.key]), 0));
const table = (cs: Column[], rows: Record<string, any>[], total: boolean, r: Report) => `<table><thead><tr>${cs.map(c => `<th class="${c.kind ?? ''}">${esc(c.label)}</th>`).join('')}</tr></thead><tbody>${rows.map(x => `<tr>${cs.map(c => `<td class="${c.kind ?? ''}">${nl(cell(x[c.key], c.kind))}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${cs.length}">אין נתונים להצגה</td></tr>`}</tbody>${total && cs.some(c => c.sum) && rows.length ? `<tfoot><tr>${cs.map((c, i) => `<td class="${c.kind ?? ''}">${c.sum ? ils(sum(r, c)) : i === 0 ? 'סך הכול' : ''}</td>`).join('')}</tr></tfoot>` : ''}</table>`;

export function page(s: Store, title: string, sub: string, body: string, landscape: boolean, logo?: string): string {
  const name = s.get('settings', 'settings')?.systemName || 'חוזית';
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title><style>
@page{size:A4 ${landscape ? 'landscape' : 'portrait'};margin:12mm 11mm}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;font:10.5pt/1.45 "Segoe UI",Heebo,"Noto Sans Hebrew",Arial,sans-serif;color:#14233c;background:#fff}
header{background:#10294f;color:#fff;border-radius:10px;padding:16px 20px;display:flex;justify-content:space-between;align-items:center;gap:16px;margin-bottom:14px}header h1{margin:0;font-size:19pt;line-height:1.15}header p{margin:4px 0 0;color:#c6dcf5}header .b{text-align:left;font-size:9.5pt;color:#c6dcf5}header .b b{display:block;color:#fff;font-size:12pt}header img{max-height:44px;max-width:120px;border-radius:6px;background:#fff}
.k{display:flex;gap:10px;margin-bottom:14px}.k div{flex:1;background:#eef4fb;border-radius:9px;padding:10px 14px}.k span{display:block;color:#54657f;font-size:9pt}.k b{font-size:14pt}
table{width:100%;border-collapse:collapse;font-size:${landscape ? 9 : 9.5}pt}thead{display:table-header-group}tr{break-inside:avoid}th{background:#e3edf9;text-align:right;padding:7px 8px;font-weight:600}td{padding:6px 8px;border-bottom:1px solid #e5eaf1;vertical-align:top}td.money,td.date,td.int,th.money{white-space:nowrap}tfoot{display:table-row-group}tfoot td{font-weight:700;background:#f3f7fc;border-top:2px solid #10294f}
h2{font-size:13pt;margin:18px 0 8px;color:#10294f;break-after:avoid}dl{display:grid;grid-template-columns:repeat(3,1fr);gap:8px 18px;margin:0}dl div{border-bottom:1px solid #e5eaf1;padding-bottom:4px}dl .w{grid-column:1/-1}dt{color:#5b6b84;font-size:8.5pt}dd{margin:0;font-weight:500}footer{margin-top:14px;color:#6b7a91;font-size:8.5pt}
</style></head><body><header><div><h1>${esc(title)}</h1><p>${esc(sub)}</p></div><div class="b">${logo ? `<img src="${logo}" alt="">` : ''}<b>${esc(name)}</b>הופק ב־${fmtDateTime(Date.now())}</div></header>${body}</body></html>`;
}
export function reportHtml(s: Store, r: Report, cols = defaultCols(r), logo?: string): string {
  const cs = pick(r, cols);
  return page(s, r.title, r.sub, `${r.kpis ? `<div class="k">${r.kpis.map(([a, b]) => `<div><span>${esc(a)}</span><b>${esc(b)}</b></div>`).join('')}</div>` : ''}${table(cs, r.rows, true, r)}`, cs.length > 6, logo);
}
/** כרטיס עובד מלא להדפסה */
export function personHtml(s: Store, id: string, logo?: string): string {
  const p = s.get('person', id)!, cs = contractsOf(s, id), co = s.get('company', p.companyId), cost = personMonthly(s, id), ps = payments(s).filter(x => x.personId === id && x.due <= today()).reverse();
  const dl = (t: 'person' | 'contract', r: any) => `<dl>${META[t].fields.filter(f => !f.internal && (!f.track || tracking(s)) && f.type !== 'image' && r[f.key] !== undefined && r[f.key] !== null && r[f.key] !== '' && (!f.when || f.when(r))).map(f => `<div class="${f.type === 'long' ? 'w' : ''}"><dt>${esc(f.label)}</dt><dd>${nl(s.show(t, f.key, r[f.key]))}</dd></div>`).join('')}${s.list('fieldDef').filter(d => d.entity === t && r.custom?.[d.id]).map(d => `<div><dt>${esc(d.label)}</dt><dd>${esc(customText(d, r.custom[d.id]))}</dd></div>`).join('')}</dl>`;
  const sec = (h: string, b: string) => `<h2>${h}</h2>${b}`, t = (cols: Column[], rows: any[]) => table(cols, rows, false, { title: '', sub: '', columns: cols, rows });
  const charges = s.list('charge').filter(c => c.personId === id && !c.hidden), notes = s.list('note').filter(n => n.personId === id).sort((a, b) => b.at - a.at), docs = s.list('doc').filter(d => d.personId === id), tasks = s.list('task').filter(x => x.personId === id);
  return page(s, p.name, [optLabel(PERSON_KINDS, p.kind), p.role, co?.name].filter(Boolean).join(' · '), [
    `<div class="k"><div><span>עלות חודשית כוללת</span><b>${ils(cost.total)}</b></div><div><span>סיום החוזה</span><b>${cs[0] ? fmtDate((cs.find(c => c.state === 'active') ?? cs[0]).end) : '—'}</b></div>${tracking(s) ? `<div><span>שולם עד היום</span><b>${ils(sumPay(ps.filter(x => x.status === 'paid')))}</b></div>` : `<div><span>עלות שנתית</span><b>${ils(cost.total * 12)}</b></div>`}</div>`,
    sec('פרטים אישיים', dl('person', p)), ...cs.map((c, i) => sec(i ? `חוזה קודם: ${esc(c.number || c.name || '')}` : 'פרטי החוזה', dl('contract', c) + `<p>משך: ${durationText(c.start, effectiveEnd(c))} · עלות כל התקופה: ${ils(contractTotal(c))}</p>`)),
    charges.length ? sec('קטגוריות', t([{ key: 'c', label: 'קטגוריה' }, { key: 'a', label: 'סכום', kind: 'money' }, { key: 'f', label: 'תדירות' }, { key: 'm', label: 'שווי חודשי', kind: 'money' }], charges.map(c => ({ c: categoryName(s, c.categoryId), a: num(c.amount), f: optLabel(FREQS, c.freq), m: r2(chargeMonthly(c)) })))) : '',
    tracking(s) && ps.length ? sec('תשלומים אחרונים', t(payCols.filter(c => ['due', 'category', 'planned', 'paid', 'status', 'paidDate', 'ref'].includes(c.key)), ps.slice(0, 40).map(x => payRow(s, x)))) : '',
    tasks.length ? sec('משימות', t([{ key: 'title', label: 'משימה' }, { key: 'due', label: 'יעד', kind: 'date' }, { key: 'st', label: 'סטטוס' }], tasks.map(x => ({ ...x, st: s.show('task', 'status', x.status) })))) : '',
    docs.length ? sec('מסמכים', t([{ key: 'name', label: 'מסמך' }, { key: 'k', label: 'סוג' }, { key: 'expiry', label: 'תפוגה', kind: 'date' }], docs.map(x => ({ ...x, k: s.show('doc', 'kind', x.kind) })))) : '',
    notes.length ? sec('יומן הערות', t([{ key: 'd', label: 'מועד' }, { key: 'k', label: 'סוג' }, { key: 'text', label: 'תוכן' }], notes.map(n => ({ d: fmtDateTime(n.at), k: s.show('note', 'kind', n.kind), text: n.text })))) : '',
  ].join(''), false, logo);
}
export const customText = (d: any, v: any) => (v === null || v === undefined || v === '' ? '' : d.type === 'money' ? ils(v) : d.type === 'date' ? fmtDate(v) : d.type === 'bool' ? (v ? 'כן' : 'לא') : String(v));

/** כל הנתונים כחוברת Excel אחת */
export function allSheets(s: Store): Sheet[] {
  const conv = (t: any, f: any, v: any): Cell => (v === null || v === undefined || v === '' ? '' : f.type === 'money' ? { money: num(v) } : f.type === 'date' ? { date: v } : f.type === 'int' ? num(v) : s.show(t, f.key, v));
  const simple = (t: 'company' | 'person' | 'contract' | 'charge' | 'task' | 'doc' | 'note' | 'reminder', name: string, lead: [string, (r: any) => Cell][] = []): Sheet => {
    const fs = META[t].fields.filter(f => (!f.internal || ['state', 'closedAt', 'archivedAt'].includes(f.key)) && (!f.track || tracking(s)) && f.type !== 'image'), defs = s.list('fieldDef').filter(d => d.entity === t);
    return { name, rows: [[...lead.map(l => l[0]), ...fs.map(f => f.label), ...defs.map(d => d.label)], ...s.list(t).map(r => [...lead.map(l => l[1](r)), ...fs.map(f => conv(t, f, r[f.key])), ...defs.map(d => customText(d, r.custom?.[d.id]).replace(/[\u2066-\u2069]/g, ''))])] };
  };
  const who: [string, (r: any) => Cell] = ['עובד / קבלן', r => s.get('person', r.personId)?.name ?? ''];
  return [simple('person', 'עובדים וקבלנים'), simple('company', 'חברות'), simple('contract', 'חוזים', [who]), simple('charge', 'קטגוריות בכרטיסים', [who]),
    { name: tracking(s) ? 'תשלומים' : 'עלויות', rows: [colsOf(s).map(c => c.label), ...payments(s).filter(p => p.due <= monthEnd(addMonthKey(today().slice(0, 7), 12))).map(p => { const r: any = payRow(s, p); return colsOf(s).map((c): Cell => (r[c.key] ? (c.kind === 'money' ? { money: r[c.key] } : c.kind === 'date' ? { date: r[c.key] } : r[c.key]) : '')); })] },
    simple('task', 'משימות'), simple('note', 'הערות', [who, ['מועד', r => fmtDateTime(r.at)]]), simple('reminder', 'תזכורות'), simple('doc', 'מסמכים'),
    { name: 'היסטוריית שינויים', rows: [['מועד', 'סוג', 'רשומה', 'פעולה', 'שדה', 'ערך קודם', 'ערך חדש'], ...s.list('log').sort((a, b) => b.at - a.at).map(l => [fmtDateTime(l.at), META[l.entity as 'person']?.label ?? '', l.name, l.action, l.field ?? '', plain(l.old), plain(l.new)])] }];
}
const plain = (v: any) => String(v ?? '').replace(/[\u2066-\u2069]/g, '');
