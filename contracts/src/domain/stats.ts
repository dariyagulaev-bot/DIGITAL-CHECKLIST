import { activeCharges, coveringContract, allPayments, chargeMonthly, personMonthly, statusOf, type ContractStatus, currentContract, daysLeft, sumPay, type Pay, type Rec } from './calc';
import { buildAlerts, dueAlerts, type Alert } from './alerts';
import { addDays, addMonths, iso, today } from './dates';
import type { Store } from '../data/store';

/** שאילתות משותפות למסכים. התוצאות נשמרות במטמון עד השינוי הבא בנתונים. */
export const horizon = () => iso(+today().slice(0, 4) + 3, 12, 31);
export const payments = (s: Store): Pay[] => s.calc(`pay|${today()}`, () => allPayments(s, horizon()));
export const alerts = (s: Store): Alert[] => s.calc(`alerts|${today()}`, () => buildAlerts(s));
export const openAlerts = (s: Store) => s.calc(`due|${today()}`, () => dueAlerts(alerts(s)));
export const people = (s: Store) => s.calc('people', () => s.list('person').filter(p => !p.archivedAt).sort((a, b) => String(a.name).localeCompare(String(b.name), 'he')));
export interface CRow { c: Rec; p: Rec; co?: Rec; status: ContractStatus; left: number }
/** החוזה הנוכחי של כל עובד לא־מאורכב */
export const current = (s: Store): CRow[] => s.calc(`cur|${today()}`, () => people(s).flatMap(p => { const c = currentContract(s, p.id); return c ? [row(s, c, p)] : []; }));
export const row = (s: Store, c: Rec, p: Rec): CRow => ({ c, p, co: s.get('company', p.companyId), status: statusOf(s, c), left: daysLeft(c) });
export const allContracts = (s: Store): CRow[] => s.calc(`allc|${today()}`, () => s.list('contract').flatMap(c => { const p = s.get('person', c.personId); return p ? [row(s, c, p)] : []; }));
export const isLive = (r: CRow) => (r.c.state ?? 'active') === 'active';
/** דורש החלטה: פג או מסתיים בתוך 90 יום, ועדיין לא הוחלט */
export const needsDecision = (r: CRow) => isLive(r) && r.left <= 90 && ['unchecked', 'pending', 'negotiating', undefined, null, ''].includes(r.c.decision);
export const CONTRACT_FILTERS: Record<string, { label: string; test: (r: CRow) => boolean }> = {
  active: { label: 'פעילים', test: r => isLive(r) && r.left >= 0 && r.status !== 'future' },
  end30: { label: 'מסתיימים ב־30 יום', test: r => isLive(r) && r.left >= 0 && r.left <= 30 }, end60: { label: 'מסתיימים ב־60 יום', test: r => isLive(r) && r.left >= 0 && r.left <= 60 }, end90: { label: 'מסתיימים ב־90 יום', test: r => isLive(r) && r.left >= 0 && r.left <= 90 },
  expired: { label: 'פג תוקפם', test: r => r.status === 'expired' }, decide: { label: 'ממתינים להחלטה', test: needsDecision }, future: { label: 'טרם החלו', test: r => r.status === 'future' }, closed: { label: 'נסגרו', test: r => r.status === 'closed' }, renewed: { label: 'חוזים קודמים', test: r => r.status === 'renewed' },
};
export interface CostRow { p: Rec; fee: number; extras: number; total: number; cats: Map<string, number> }
/** עלות חודשית לכל עובד, לפי החוזה שבתוקף היום. כל הסיכומים במסכים נגזרים מכאן, ולכן תמיד מסתדרים זה עם זה. */
export const costs = (s: Store): CostRow[] => s.calc(`costs|${today()}`, () => people(s).map(p => { const c = coveringContract(s, p.id) || !currentContract(s, p.id) ? personMonthly(s, p.id) : { fee: 0, extras: 0, total: 0 }, cats = new Map([['fee', c.fee]]); if (c.total > c.fee) for (const ch of activeCharges(s, p.id)) cats.set(ch.categoryId, (cats.get(ch.categoryId) ?? 0) + chargeMonthly(ch)); return { p, ...c, cats }; }));
export const inRange = (ps: Pay[], from: string, to: string) => ps.filter(p => p.due >= from && p.due <= to && p.status !== 'skipped');
export function kpis(s: Store) {
  return s.calc(`kpi|${today()}`, () => {
    const now = today(), ps = payments(s), cs = current(s), live = (p: Pay) => !s.get('person', p.personId)?.archivedAt, n = (k: string) => cs.filter(CONTRACT_FILTERS[k].test).length;
    const month = inRange(ps, `${now.slice(0, 7)}-01`, addDays(addMonths(`${now.slice(0, 7)}-01`, 1), -1)), year = inRange(ps, `${now.slice(0, 4)}-01-01`, `${now.slice(0, 4)}-12-31`);
    const soon = ps.filter(p => p.status === 'open' && p.due <= addDays(now, 14) && live(p)), late = ps.filter(p => p.status === 'late' && live(p));
    return { cost: costs(s).reduce((a, r) => a + r.total, 0), people: people(s).length, companies: s.list('company').length, active: n('active'), end30: n('end30'), end60: n('end60'), end90: n('end90'), expired: n('expired'), decide: n('decide'), month: sumPay(month), year: sumPay(year), soon: soon.length, soonSum: sumPay(soon), late: late.length, lateSum: sumPay(late), tasks: s.list('task').filter(t => t.status !== 'done').length, alerts: openAlerts(s).length };
  });
}
