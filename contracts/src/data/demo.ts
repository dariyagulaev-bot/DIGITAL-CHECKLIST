import { addDays, addMonths, today } from '../domain/dates';
import type { Table } from '../domain/schema';
import { allPayments } from '../domain/calc';
import { seedBasics, renewContract, setPaid } from './actions';
import type { Patch, Store } from './store';

/** נתונים פיקטיביים לחלוטין. התאריכים יחסיים להיום, כך שתמיד יש חוזים בכל המצבים. */
export function seedDemo(s: Store) {
  seedBasics(s);
  const now = today(), m = (n: number) => addMonths(now, n), tx: [Table, string, Patch][] = [];
  const put = (t: Table, id: string, p: Patch) => tx.push([t, id, p]);
  put('category', 'cat-electric', { name: 'חשמל', icon: 'zap', color: '#f47230', order: 5 });
  put('category', 'cat-water', { name: 'מים', icon: 'droplet', color: '#ee7fac', order: 6 });
  put('category', 'cat-maint', { name: 'תחזוקה', icon: 'wrench', color: '#008a17', order: 7 });
  put('category', 'cat-elev', { name: 'מעליות', icon: 'wrench', color: '#008a17', order: 8, parentId: 'cat-maint' });

  const co = (id: string, name: string, regNo: string, contact: string, phone: string) => put('company', id, { name, regNo, contact, phone, email: `office@${id.slice(3)}.example`, address: 'רח׳ הדוגמה 1, תל אביב' });
  co('co-abc', 'ABC שירותי בנייה', '510000001', 'רונית כהן', '03-5550101'); co('co-orot', 'אורות חשמל ותקשורת', '510000002', 'יוסי לוי', '03-5550102');
  co('co-gan', 'גן ירוק גינון ופיתוח', '510000003', 'מיכל אברהם', '09-5550103'); co('co-nikui', 'ברק ניקיון ואחזקה', '510000004', 'אבי ברק', '03-5550104');
  co('co-magen', 'מגן אבטחה ושמירה', '510000005', 'דנה פרץ', '08-5550105'); co('co-tech', 'טק־ליין מערכות', '510000006', 'עומר שגיא', '03-5550106');

  const person = (i: number, name: string, companyId: string | null, kind: string, role: string, fieldName: string, c: { start: string; end: string; monthly: number; type: string } & Patch, ch: [string, number, string, Patch?][]) => {
    const id = `p${i}`;
    put('person', id, { name, companyId, kind, role, field: fieldName, idNo: `00000${String(i).padStart(4, '0')}`, phone: `050-55501${String(i).padStart(2, '0')}`, email: `person${i}@example.com`, address: 'רח׳ הדוגמה 5, רמת גן', contactName: '' });
    put('contract', `c${i}`, { personId: id, number: `2024/${100 + i}`, name: `הסכם ${fieldName}`, state: 'active', decision: 'unchecked', payDay: 10, noticeDays: 30, ...c });
    ch.forEach(([cat, amount, freq, x], j) => put('charge', `ch${i}-${j}`, { personId: id, categoryId: cat, amount, freq, order: j, method: 'transfer', ...x }));
  };
  const base = (a: number, b: number, c: number, e: number): [string, number, string, Patch?][] => [['cat-management', a, 'monthly'], ['cat-insurance', b, 'annual'], ['cat-arnona', c, 'bimonthly'], ['cat-municipality', e, 'quarterly']];
  const opt = (left: number, total: number, end: string) => ({ hasOption: true, optionsTotal: total, optionsLeft: left, optionMonths: 12, optionDeadline: addDays(end, -45) });
  const e1 = addDays(now, 30), e2 = addDays(now, 12), e3 = addDays(now, 52), e4 = addDays(now, 84), e6 = addDays(now, -9), e9 = addDays(now, 1);
  person(1, 'ישראל ישראלי', 'co-abc', 'contractor', 'מנהל עבודה', 'בנייה ושיפוצים', { start: addDays(addMonths(e1, -24), 1), end: e1, monthly: 18500, type: 'services', ...opt(1, 2, e1), terms: 'תשלום שוטף + 30. ציוד באחריות הקבלן.', decision: 'pending', wantExtend: 'yes', wantImprove: 'yes', needRaise: 'yes', proposed: 19800, proposedTerms: 'תשלום שוטף + 15. ציוד באחריות הקבלן. תוספת קריאת חירום אחת בחודש.', changes: 'קיצור תנאי התשלום ותוספת קריאת חירום.' }, base(950, 7200, 1450, 620));
  person(2, 'מאיה רוזן', 'co-orot', 'contractor', 'חשמלאית ראשית', 'חשמל ותקשורת', { start: addDays(addMonths(e2, -12), 1), end: e2, monthly: 14200, type: 'maintenance', ...opt(2, 3, e2), decision: 'negotiating', wantExtend: 'yes', needRaise: 'yes', proposed: 15000 }, [...base(700, 4800, 980, 450), ['cat-electric', 1250, 'bimonthly']]);
  person(3, 'דוד מזרחי', 'co-gan', 'contractor', 'גנן אחראי', 'גינון', { start: addDays(addMonths(e3, -18), 1), end: e3, monthly: 8900, type: 'maintenance', ...opt(1, 1, e3) }, [...base(420, 2600, 640, 300), ['cat-water', 890, 'bimonthly']]);
  person(4, 'נועה ברגר', 'co-tech', 'external', 'מנהלת לקוח', 'מערכות מחשוב', { start: addDays(addMonths(e4, -36), 1), end: e4, monthly: 22300, type: 'services', ...opt(3, 3, e4), decision: 'extend', wantExtend: 'yes', decisionDate: addDays(now, -5) }, base(1100, 5400, 1720, 0));
  person(5, 'סאמר חדאד', 'co-nikui', 'contractor', 'מנהל צוות', 'ניקיון', { start: m(-7), end: addDays(m(17), -1), monthly: 16800, type: 'services', ...opt(2, 2, m(17)) }, base(780, 3900, 1100, 520));
  person(6, 'אלכס וולקוב', 'co-abc', 'contractor', 'רתך', 'מסגרות', { start: addDays(addMonths(e6, -12), 1), end: e6, monthly: 12400, type: 'project', hasOption: false }, base(500, 3100, 760, 380));
  person(7, 'תמר גולן', null, 'employee', 'מנהלת משרד', 'אדמיניסטרציה', { start: m(-14), end: addDays(m(10), -1), monthly: 11700, type: 'employment', noticeDays: 60 }, base(0, 0, 0, 0));
  person(8, 'חברת מגן – מוקד', 'co-magen', 'external', 'מוקד ושמירה', 'אבטחה', { start: m(-3), end: addDays(m(33), -1), monthly: 27500, type: 'framework', ...opt(1, 1, m(33)) }, base(1300, 8800, 0, 710));
  person(9, 'רועי שחר', 'co-orot', 'contractor', 'טכנאי תקשורת', 'חשמל ותקשורת', { start: addDays(addMonths(e9, -6), 1), end: e9, monthly: 7600, type: 'project', hasOption: false, decision: 'declined', reasons: 'הפרויקט הסתיים, אין צורך בהמשך.', decisionDate: addDays(now, -12) }, base(300, 1800, 0, 0));
  person(10, 'ליאור כץ', null, 'employee', 'יועצת הנדסית', 'ייעוץ', { start: m(1), end: addDays(m(13), -1), monthly: 13900, type: 'consulting', ...opt(1, 1, m(13)) }, base(0, 2400, 0, 0));
  person(11, 'פאטמה נסאר', 'co-gan', 'contractor', 'אדריכלית נוף', 'גינון', { start: m(-10), end: addDays(m(2), 9), monthly: 9800, type: 'consulting', hasOption: false }, base(450, 2800, 0, 260));
  person(12, 'יעקב שרון', 'co-abc', 'contractor', 'טכנאי מעליות', 'תחזוקה', { start: m(-26), end: addDays(m(-2), -1), monthly: 10900, type: 'maintenance', hasOption: false, state: 'closed', closedAt: addDays(m(-2), -1), decision: 'declined' }, [...base(400, 2200, 0, 0), ['cat-elev', 1600, 'monthly']]);
  s.tx(tx, { silent: true });

  // היסטוריית חידושים אמיתית: נוצרת דרך אותה פעולת חידוש שבה משתמשת המערכת
  const history = (i: number, months: number, fee: number, steps: number) => {
    const cur = s.get('contract', `c${i}`)!; let prev = '';
    for (let k = steps; k >= 1; k--) { const id = `c${i}h${k}`, st = addMonths(cur.start, -months * k), en = addDays(addMonths(cur.start, -months * (k - 1)), -1); s.tx([['contract', id, { personId: `p${i}`, number: `${2024 - k}/${100 + i}`, name: cur.name, type: cur.type, start: st, end: en, monthly: Math.round((fee * (1 - 0.06 * k)) / 50) * 50, payDay: 10, state: 'renewed', decision: 'renewed', prevId: prev || null, hasOption: true, optionsTotal: 3, optionsLeft: k, optionMonths: months, noticeDays: 30 }]], { silent: true }); prev = id; }
    s.put('contract', `c${i}`, { prevId: prev }, { silent: true });
  };
  history(1, 12, 18500, 2); history(2, 12, 14200, 2); history(7, 12, 11700, 2); history(3, 12, 8900, 1);
  renewContract(s, 'c5', { start: s.get('contract', 'c5')!.end > now ? addDays(s.get('contract', 'c5')!.end, 1) : now, end: addDays(m(29), -1), monthly: 17900, useOption: true, optionDeadline: addDays(m(28), -1) });
  s.put('charge', 'ch3-1', { start: addMonths(addDays(now, 6), -11), end: addDays(now, 25) }, { silent: true });

  // תשלומים: כל מה שעבר שולם, חוץ מכמה איחורים. חלק שולמו בסכום שונה מהמתוכנן.
  s.put('settings', 'settings', { track: true }, { silent: true }); // רק כדי לבנות היסטוריה, למי שיפעילו את המעקב
  const late = new Set<string>(), all = allPayments(s, now, now).filter(p => p.status === 'late');
  for (const p of [...all].reverse()) if (['p2', 'p5', 'p3', 'p11'].includes(p.personId) && late.size < 5 && ![...late].some(x => x.split(':')[0] === p.chargeId)) late.add(p.id);
  let i = 0; const pay: [Table, string, Patch][] = [];
  for (const p of all) { if (late.has(p.id)) continue; i++; const d = addDays(p.due, i % 4); pay.push(['payment', p.id, { chargeId: p.chargeId, contractId: p.contractId, personId: p.personId, categoryId: p.categoryId, due: p.due, amount: p.amount, status: 'paid', paidDate: d > now ? now : d, paidAmount: i % 11 === 0 ? Math.round(p.amount * 1.05) : p.amount, method: 'transfer', ref: String(480000 + i) }]); }
  s.tx(pay, { silent: true });
  s.put('settings', 'settings', { track: false }, { silent: true });
  const soon = allPayments(s, addDays(now, 5), now).find(p => p.status === 'open'); if (soon) setPaid(s, soon, { ref: '990001' });

  s.tx([
    ['task', 't1', { title: 'לקבל הצעת מחיר מעודכנת מ־ABC', desc: 'כולל פירוט קריאות חירום', due: addDays(now, 4), priority: 'high', personId: 'p1', status: 'open', remindDate: addDays(now, 3), remindTime: '10:00' }],
    ['task', 't2', { title: 'לשלוח הודעה על אי הארכה לרועי שחר', due: addDays(now, -2), priority: 'urgent', personId: 'p9', status: 'open' }],
    ['task', 't3', { title: 'לבקש אישור ביטוח חדש', due: addDays(now, 14), priority: 'normal', personId: 'p3', status: 'doing' }],
    ['task', 't4', { title: 'סקירת הוצאות רבעונית', due: addDays(now, 21), priority: 'normal', status: 'open' }],
    ['task', 't5', { title: 'סגירת חשבון סופי עם יעקב שרון', due: addDays(now, -40), priority: 'normal', personId: 'p12', status: 'done', doneAt: addDays(now, -41) }],
    ['note', 'n1', { personId: 'p1', kind: 'call', text: 'שיחה עם ישראל: מבקש קיצור תנאי תשלום לשוטף + 15. מוכן להוסיף קריאת חירום אחת בחודש ללא עלות.', at: Date.now() - 3 * 864e5 }],
    ['note', 'n2', { personId: 'p1', kind: 'meeting', text: 'פגישת סיכום רבעון. שביעות רצון גבוהה מאיכות העבודה ומהעמידה בזמנים.', at: Date.now() - 20 * 864e5 }],
    ['note', 'n3', { personId: 'p2', kind: 'summary', text: 'הוסכם עקרונית על 15,000 ₪ לחודש. ממתין לנוסח סופי.', at: Date.now() - 2 * 864e5 }],
    ['reminder', 'r1', { title: 'להתקשר לסוכן הביטוח', date: addDays(now, 2), time: '11:30', personId: 'p3', repeat: '' }],
    ['reminder', 'r2', { title: 'בדיקת דוח עלויות חודשי', date: addDays(now, -5), time: '08:45', repeat: 'monthly' }],
    ['scenario', 's1', { name: 'העלאה מתונה 4%', personId: 'p1', at: Date.now() - 864e5, data: { proposedFee: 19240, months: 12, lines: {} } }],
    ['scenario', 's2', { name: 'העלאה 7% עם הנחה בדמי ניהול', personId: 'p1', at: Date.now(), data: { proposedFee: 19795, months: 24, lines: { 'ch1-0': 750 } } }],
  ], { silent: true });
}
