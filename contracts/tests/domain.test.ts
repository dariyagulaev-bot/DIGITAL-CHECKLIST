import { beforeEach, afterEach, describe, expect, it } from 'vitest';
import { addMonths, diffDays, duration, durationText, fmtDate, parseDate, setToday, addDays } from '../src/domain/dates';
import { ils, num } from '../src/domain/money';
import { allPayments, buildRenewal, chargeMonthly, contractPeriods, contractStatus, contractTotal, statusOf, elapsedPct, personMonthly, simulate, sumPay, suggestRenewal, type Data, type Rec } from '../src/domain/calc';
import { buildAlerts, dueAlerts, pushPlan, reminderDates } from '../src/domain/alerts';

const data = (t: Record<string, Rec[]>): Data => ({ list: k => t[k] ?? [], get: (k, id) => (t[k] ?? []).find(r => r.id === id) });
const NOW = '2027-12-01';
beforeEach(() => setToday(NOW)); afterEach(() => setToday(null));
const contract = (x = {}): Rec => ({ id: 'c', personId: 'p', start: '2027-01-01', end: '2027-12-31', monthly: 1000, state: 'active', payDay: 10, ...x });
const world = (c = contract(), charges: Rec[] = [], extra: Record<string, Rec[]> = {}) => data({ person: [{ id: 'p', name: 'ישראל ישראלי', companyId: 'k' }], company: [{ id: 'k', name: 'ABC' }], contract: [c], category: [{ id: 'g', name: 'ארנונה' }, { id: 'i', name: 'ביטוח מבנה', expiry: true }], charge: charges, settings: [{ id: 'settings', track: true }], ...extra });

describe('תאריכים', () => {
  it('חודשים עם הצמדה לסוף חודש', () => { expect(addMonths('2027-01-31', 1)).toBe('2027-02-28'); expect(addMonths('2027-02-28', 1, 31)).toBe('2027-03-31'); expect(addMonths('2028-01-31', 1)).toBe('2028-02-29'); expect(addMonths('2027-01-15', -2)).toBe('2026-11-15'); });
  it('משך', () => { expect(duration('2027-01-01', '2027-12-31')).toEqual({ months: 12, days: 0 }); expect(durationText('2026-01-01', '2027-12-31')).toBe('שנתיים'); expect(durationText('2027-01-15', '2028-03-14')).toBe('שנה וחודשיים'); expect(duration('2027-01-31', '2027-02-26')).toEqual({ months: 0, days: 27 }); });
  it('פענוח ותצוגה', () => { expect(parseDate('31/12/2027')).toBe('2027-12-31'); expect(parseDate('1.2.27')).toBe('2027-02-01'); expect(parseDate('31/02/2027')).toBeNull(); expect(fmtDate('2027-12-31')).toBe('31/12/2027'); });
  it('ספירת ימים לא מושפעת משעון קיץ', () => expect(diffDays('2027-03-01', '2027-04-01')).toBe(31));
  it('כסף', () => { expect(ils(12500)).toContain('₪12,500'); expect(num('₪12,500.50')).toBe(12500.5); });
});
describe('חוזים', () => {
  it('צבעים בגבולות', () => { const s = (n: number) => contractStatus(contract({ end: addDays(NOW, n) })); expect([61, 60, 31, 30, 0, -1].map(s)).toEqual(['green', 'yellow', 'yellow', 'orange', 'orange', 'expired']); expect(contractStatus(contract({ state: 'closed' }))).toBe('closed'); });
  it('עלות כוללת ואחוז שחלף', () => { expect(contractTotal(contract())).toBe(12000); expect(contractPeriods(contract({ start: '2027-01-15', end: '2028-01-14' }))).toHaveLength(12); expect(contractTotal(contract({ start: '2027-04-01', end: '2027-04-15' }))).toBe(500); expect(elapsedPct(contract({ start: '2027-12-01', end: '2027-12-10' }))).toBe(10); });
});
it('חידוש מוקדם: העובד נשאר פעיל עד שהחוזה הבא מתחיל', () => { const next = contract({ id: 'n', prevId: 'c', start: '2028-01-01', end: '2028-12-31' }), d = data({ contract: [contract({ state: 'renewed' }), next] }); expect(contractStatus(next)).toBe('future'); expect(statusOf(d, next)).toBe('green'); expect(statusOf(data({ contract: [next] }), next)).toBe('future'); });
describe('תשלומים', () => {
  const ch = (x = {}): Rec => ({ id: 'h', personId: 'p', categoryId: 'g', amount: 300, freq: 'bimonthly', ...x });
  it('תדירויות לאורך שנה', () => { for (const [freq, n] of [['monthly', 12], ['bimonthly', 6], ['quarterly', 4], ['semiannual', 2], ['annual', 1], ['once', 1]] as const) expect(allPayments(world(contract({ monthly: 0 }), [ch({ freq })]), '2028-12-31')).toHaveLength(n); });
  it('"שולמו עד": העבר נחשב כשולם, אפשר לפתוח תשלום בודד, והעתיד לא מושפע', () => { const d = (payment: Rec[] = []) => allPayments(world(contract({ settledUntil: '2027-11-30' }), [], { payment }), '2027-12-31').map(p => p.status); expect(d().filter(x => x === 'paid')).toHaveLength(11); expect(d()[11]).toBe('open'); expect(d([{ id: 'fee-c:2027-03', status: 'open' }])[2]).toBe('late'); });
  it('סטטוס, סכום בפועל וללא כפילויות', () => {
    const d = world(contract(), [ch()], { payment: [{ id: 'h:2027-01', chargeId: 'h', personId: 'p', categoryId: 'g', due: '2027-01-01', amount: 300, paidAmount: 320, paidDate: '2027-01-03', status: 'paid' }] });
    const ps = allPayments(d, '2027-12-31'); expect(new Set(ps.map(p => p.id)).size).toBe(ps.length);
    expect(ps.filter(p => p.categoryId === 'g').map(p => p.status)).toEqual(['paid', 'late', 'late', 'late', 'late', 'late']); expect(sumPay(ps)).toBe(12000 + 320 + 5 * 300);
  });
  it('תשלום ששולם נשאר גם אחרי מחיקת החיוב, והסכום ההיסטורי לא משתנה', () => {
    const payment = [{ id: 'h:2027-01', chargeId: 'h', personId: 'p', categoryId: 'g', due: '2027-01-01', amount: 300, status: 'paid' }];
    expect(allPayments(world(contract({ monthly: 0 }), [], { payment }), '2027-12-31')).toHaveLength(1);
    expect(allPayments(world(contract({ monthly: 0 }), [ch({ amount: 900 })], { payment }), '2027-12-31')[0].amount).toBe(300);
  });
  it('שינוי יום בחודש לא יוצר תשלום כפול', () => { const payment = [{ id: 'h:2027-01', chargeId: 'h', personId: 'p', categoryId: 'g', due: '2027-01-01', amount: 300, status: 'paid' }]; expect(allPayments(world(contract({ monthly: 0 }), [ch({ start: '2027-01-20', freq: 'monthly' })], { payment }), '2027-02-28').map(p => p.status)).toEqual(['paid', 'late']); });
  it('עלות חודשית', () => { expect(chargeMonthly(ch())).toBe(150); expect(personMonthly(world(contract(), [ch(), ch({ id: 'h2', hidden: true })]), 'p')).toEqual({ fee: 1000, extras: 150, total: 1150 }); });
});
describe('עלויות בלבד (ברירת המחדל)', () => {
  const ch: Rec = { id: 'h', personId: 'p', categoryId: 'g', amount: 300, freq: 'bimonthly' }, off = { settings: [] as Rec[] };
  it('אין שולם, אין איחור, והסכום הוא תמיד המתוכנן', () => { const ps = allPayments(world(contract(), [ch], { ...off, payment: [{ id: 'h:2027-01', chargeId: 'h', personId: 'p', categoryId: 'g', due: '2027-01-01', amount: 300, paidAmount: 320, status: 'paid' }, { id: 'x:1', chargeId: 'x', personId: 'p', categoryId: 'g', due: '2027-02-01', amount: 99, status: 'paid' }] }), '2027-12-31'); expect(new Set(ps.map(p => p.status))).toEqual(new Set(['open'])); expect(sumPay(ps)).toBe(12000 + 6 * 300); });
  it('אין התראות על תשלומים, ושאר ההתראות נשארות', () => { const t = new Set(buildAlerts(world(contract({ noticeDays: 14 }), [ch], off)).map(a => a.type)); expect(t.has('payment') || t.has('overdue')).toBe(false); expect(t.has('contract') && t.has('notice')).toBe(true); });
});
describe('חידוש', () => {
  const c = contract({ hasOption: true, optionsTotal: 2, optionsLeft: 2, optionMonths: 12, optionDeadline: '2027-11-01' });
  it('מנצל אופציה ושומר על הקודם', () => { const { old, next } = buildRenewal(c, { ...suggestRenewal(c), monthly: 1100 }, 'n'); expect(old).toMatchObject({ state: 'renewed', decision: 'renewed' }); expect(old.closedAt).toBeUndefined(); expect(next).toMatchObject({ start: '2028-01-01', end: '2028-12-31', optionsLeft: 1, monthly: 1100, prevId: 'c', optionDeadline: '2028-11-01' }); });
  it('חפיפה לא נספרת פעמיים', () => { const { old, next } = buildRenewal(c, { ...suggestRenewal(c), start: '2027-07-01', end: '2028-06-30' }, 'n'); const all = [{ ...c, ...old }, next]; const d = data({ person: [{ id: 'p' }], contract: all }); expect(allPayments(d, '2027-12-31').length).toBe(12); });
  it('דוחה קלט שגוי', () => { expect(() => buildRenewal(c, { ...suggestRenewal(c), end: '2027-01-01' }, 'n')).toThrow(); expect(() => buildRenewal({ ...c, optionsLeft: 0 }, { ...suggestRenewal(c), useOption: true }, 'n')).toThrow('אופציות'); });
  it('סימולטור', () => expect(simulate({ fee: 1000, proposedFee: 1100, months: 12, lines: [{ key: 'a', label: '', current: 200, proposed: 100 }] })).toMatchObject({ cur: 1200, next: 1200, diff: 0, feePct: 10 }));
});
describe('התראות', () => {
  it('נוסח הדוגמה: 30 ימים, אופציה אחת', () => { const a = dueAlerts(buildAlerts(world(contract({ hasOption: true, optionsLeft: 1 })))).find(x => x.type === 'contract')!; expect(a.key).toContain(':30'); expect(a.body).toContain('החוזה של ישראל ישראלי מחברת ABC מסתיים בעוד 30 ימים, בתאריך 31.12.2027.'); expect(a.body).toContain('נותרה אופציה אחת להארכה.'); });
  it('הנוסח תמיד לפי הימים שנותרו באמת, גם אחרי דחייה', () => { const body = (x: Rec[], end = '2027-12-21') => buildAlerts(world(contract({ end }), [], { alert: x })).find(a => a.type === 'contract' && a.key.endsWith(':30'))!.body; expect(body([])).toContain('בעוד 20 ימים'); expect(body([{ id: 'contract:c:2027-12-21:30', snooze: '2027-12-11' }])).toContain('בעוד 10 ימים'); expect(body([], '2028-03-31')).toContain('בעוד 30 ימים'); });
  it('משימות ומסמכים', () => { const a = buildAlerts(world(contract(), [], { task: [{ id: 't', title: 'מש', due: NOW, status: 'open' }], doc: [{ id: 'd', name: 'ביטוח', expiry: '2027-12-20' }] })); expect(a.find(x => x.type === 'task')?.title).toBe('משימה להיום'); expect(a.some(x => x.type === 'doc')).toBe(true); });
  it('כל נקודות הזמן מתוזמנות מראש, כולל אחרי הסיום', () => { const all = buildAlerts(world(contract({ end: '2028-06-30' }))); expect(all.filter(a => a.type === 'contract').map(a => diffDays(a.date, a.target))).toEqual([90, 60, 30, 14, 7, 1, 0]); expect(all.filter(a => a.type === 'expired').length).toBeGreaterThan(3); });
  it('טופלה ודחייה', () => {
    const c = contract(), key = 'contract:c:2027-12-31:30';
    expect(dueAlerts(buildAlerts(world(c, [], { alert: [{ id: key, handled: 1 }] }))).some(a => a.key === key)).toBe(false);
    const sn = world(c, [], { alert: [{ id: key, snooze: '2027-12-05' }] }); expect(dueAlerts(buildAlerts(sn)).some(a => a.key === key)).toBe(false); expect(pushPlan(sn, new Date(2027, 11, 1, 12).getTime()).some(p => p.key === key && new Date(p.at).getDate() === 5)).toBe(true);
  });
  it('כיבוי סוג, הגדרה אישית לעובד והסתרת מידע רגיש', () => {
    const off = world(contract(), [], { settings: [{ id: 'settings', alerts: { types: { contract: { on: false } } } }] }); expect(buildAlerts(off).some(a => a.type === 'contract')).toBe(false);
    const own = data({ person: [{ id: 'p', name: 'א', alerts: { days: { contract: '45, 3' }, time: '07:15' } }], contract: [contract({ end: '2028-03-31' })] }); expect(buildAlerts(own).filter(a => a.type === 'contract').map(a => [diffDays(a.date, a.target), a.time])).toEqual([[45, '07:15'], [3, '07:15']]);
    const hid = world(contract(), [], { settings: [{ id: 'settings', alerts: { hideSensitive: true } }] }); expect(JSON.stringify(pushPlan(hid, new Date(2027, 11, 1, 12).getTime()))).not.toContain('ישראל');
  });
  it('ביטוח, אופציה, הודעה מוקדמת, איחור', () => { const t = new Set(buildAlerts(world(contract({ hasOption: true, optionsLeft: 1, optionDeadline: '2027-12-10', noticeDays: 14 }), [{ id: 'h', personId: 'p', categoryId: 'i', amount: 5, freq: 'annual', start: '2027-01-20', end: '2027-12-20' }])).map(a => a.type)); for (const x of ['contract', 'expired', 'option', 'notice', 'overdue', 'insurance', 'payment']) expect(t).toContain(x); });
  it('תזכורות חוזרות', () => { expect(reminderDates({ id: 'r', date: '2027-01-31', repeat: 'monthly' }, NOW, '2028-02-29').slice(0, 3)).toEqual(['2027-11-30', '2027-12-31', '2028-01-31']); expect(reminderDates({ id: 'r', date: '2027-11-29', repeat: 'daily' }, NOW, '2027-12-03')).toEqual(['2027-12-01', '2027-12-02', '2027-12-03']); });
});
