import { FREQ_MONTHS, type Table } from './schema';
import { addDays, addMonths, diffDays, duration, isISO, parts, today, monthKey, type ISO } from './dates';
import { num, r2 } from './money';

export type Rec = { id: string } & Record<string, any>;
/** מקור נתונים לקריאה בלבד: המאגר עצמו, או אובייקט פשוט בבדיקות. */
export interface Data { list(t: Table): Rec[]; get(t: Table, id?: string | null): Rec | undefined }

/* ───────────── חוזים ───────────── */
export type ContractStatus = 'green' | 'yellow' | 'orange' | 'expired' | 'closed' | 'renewed' | 'future';
export const STATUS_LABEL: Record<ContractStatus, string> = { green: 'פעיל', yellow: 'מסתיים בקרוב', orange: 'דורש טיפול', expired: 'פג תוקף', closed: 'נסגר', renewed: 'חוזה קודם', future: 'טרם החל' };

/** התאריך שבו ההתחייבות נגמרת בפועל (סגירה מוקדמת גוברת על תאריך הסיום). */
export const effectiveEnd = (c: Rec): ISO => (isISO(c.closedAt) && c.closedAt < c.end ? c.closedAt : c.end);
export function contractStatus(c: Rec, now = today()): ContractStatus {
  if (c.state === 'closed') return 'closed';
  if (c.state === 'renewed') return 'renewed';
  const left = diffDays(now, c.end);
  if (left < 0) return 'expired';
  if (c.start > now) return 'future';
  return left <= 30 ? 'orange' : left <= 60 ? 'yellow' : 'green';
}
export const daysLeft = (c: Rec, now = today()) => diffDays(now, c.end);
export function elapsedPct(c: Rec, now = today()): number {
  const total = diffDays(c.start, c.end) + 1;
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round(((diffDays(c.start, now) + 1) / total) * 100)));
}
export const byPerson = (d: Data, t: Table, personId: string) => d.list(t).filter(r => r.personId === personId);
export const contractsOf = (d: Data, personId: string) => byPerson(d, 'contract', personId).sort((a, b) => (a.start < b.start ? 1 : a.start > b.start ? -1 : 0));
/** החוזה הרלוונטי להצגה בראש הכרטיס: הפעיל המאוחר ביותר, ואם אין, האחרון בכלל. */
export function currentContract(d: Data, personId: string): Rec | undefined {
  const all = contractsOf(d, personId);
  return all.find(c => (c.state ?? 'active') === 'active') ?? all[0];
}
/** החוזה שמכסה תאריך נתון (גם אם כבר חודש והבא בתור טרם החל). */
export const coveringContract = (d: Data, personId: string, on = today()) => contractsOf(d, personId).find(c => c.start <= on && effectiveEnd(c) >= on);

/** כמו contractStatus, אבל חוזה מחודש שממשיך חוזה שעדיין בתוקף נחשב פעיל ולא "טרם החל". */
export function statusOf(d: Data, c: Rec, now = today()): ContractStatus {
  const st = contractStatus(c, now);
  return st === 'future' && coveringContract(d, c.personId, now) ? 'green' : st;
}

export interface Period { key: string; from: ISO; to: ISO; amount: number }
/** חלוקת החוזה לחודשי התקשרות. חודש אחרון חלקי מחושב יחסית לימים. */
export function contractPeriods(c: Rec): Period[] {
  if (!isISO(c.start) || !isISO(c.end)) return [];
  const end = effectiveEnd(c), day = parts(c.start)[2], out: Period[] = [];
  for (let i = 0; i < 1200; i++) {
    const from = addMonths(c.start, i, day);
    if (from > end) break;
    const full = addDays(addMonths(c.start, i + 1, day), -1), to = full < end ? full : end;
    const share = (diffDays(from, to) + 1) / (diffDays(from, full) + 1);
    out.push({ key: monthKey(from), from, to, amount: r2(num(c.monthly) * share) });
  }
  return out;
}
export const contractTotal = (c: Rec) => r2(contractPeriods(c).reduce((s, p) => s + p.amount, 0));

/* ───────────── תשלומים ───────────── */
export type PayStatus = 'paid' | 'open' | 'late' | 'skipped';
export const PAY_LABEL: Record<PayStatus, string> = { paid: 'שולם', open: 'טרם שולם', late: 'באיחור', skipped: 'בוטל' };
export const FEE = 'fee';
export interface Pay {
  id: string; chargeId: string; contractId?: string; personId: string; companyId?: string; categoryId: string;
  due: ISO; /** סכום מתוכנן */ amount: number; status: PayStatus; paidDate?: ISO; paidAmount?: number; rec?: Rec;
}
/** הסכום הקובע: ששולם בפועל, ואם טרם שולם, המתוכנן. */
export const payValue = (p: Pay) => (p.status === 'paid' ? p.paidAmount ?? p.amount : p.amount);

/** טווח החיוב: תאריכים מפורשים, ובהיעדרם תקופת החוזים של העובד (כולל חידושים). */
export function chargeRange(d: Data, ch: Rec): { start?: ISO; end?: ISO } {
  const cs = contractsOf(d, ch.personId);
  const start = isISO(ch.start) ? ch.start : cs.length ? cs.reduce((m, c) => (c.start < m ? c.start : m), cs[0].start) : undefined;
  const end = isISO(ch.end) ? ch.end : cs.length ? cs.reduce((m, c) => (effectiveEnd(c) > m ? effectiveEnd(c) : m), effectiveEnd(cs[0])) : undefined;
  return { start, end };
}
export function chargeDates(d: Data, ch: Rec, until: ISO): { id: string; due: ISO }[] {
  const { start, end } = chargeRange(d, ch);
  if (!start) return [];
  if (ch.freq === 'once') return [{ id: `${ch.id}:once`, due: start }];
  const step = FREQ_MONTHS[ch.freq] || 1, day = parts(start)[2], out: { id: string; due: ISO }[] = [];
  const stop = end && end < until ? end : until;
  for (let i = 0; i < 1200; i++) {
    const due = addMonths(start, i * step, day);
    if (due > stop) break;
    out.push({ id: `${ch.id}:${monthKey(due)}`, due });
  }
  return out;
}

/**
 * כל התשלומים עד תאריך נתון. המועדים מחושבים מהגדרת החיוב, ורק מה שהמשתמש סימן נשמר.
 * לכל מועד מזהה קבוע (חיוב + חודש), ולכן אותו תשלום לא יכול להיספר פעמיים גם אם סומן בשני מכשירים.
 */
/** מעקב מי שולם ומה באיחור. כבוי כברירת מחדל: המערכת מציגה עלויות בלבד. */
export const tracking = (d: Data) => !!d.get('settings', 'settings')?.track;
export function allPayments(d: Data, until: ISO, now = today()): Pay[] {
  const out: Pay[] = [], saved = new Map(tracking(d) ? d.list('payment').map(p => [p.id, p]) : []), track = tracking(d), used = new Set<string>();
  const push = (id: string, base: Omit<Pay, 'id' | 'status'>, limit?: ISO, settled?: ISO) => {
    const rec = saved.get(id);
    used.add(id);
    if (limit && base.due > limit && rec?.status !== 'paid') return;
    const status: PayStatus = !track ? 'open' : rec?.status === 'paid' ? 'paid' : rec?.status === 'skipped' ? 'skipped' : !rec && settled && isISO(settled) && base.due <= settled ? 'paid' : base.due < now ? 'late' : 'open';
    const paid = status === 'paid', auto = paid && !rec; // auto: כוסה ב"שולמו עד", בלי רישום נפרד
    out.push({ ...base, id, status, rec, amount: paid && rec?.amount != null ? num(rec.amount) : base.amount, paidDate: auto ? base.due : paid ? rec!.paidDate : undefined, paidAmount: paid ? num(rec?.paidAmount ?? rec?.amount ?? base.amount) : undefined });
  };
  for (const c of d.list('contract')) {
    const person = d.get('person', c.personId);
    if (!person || num(c.monthly) <= 0) continue;
    const day = Math.min(31, Math.max(1, num(c.payDay) || 10));
    for (const p of contractPeriods(c)) {
      const inMonth = addMonths(`${p.key}-01`, 0, day);
      const due = inMonth < p.from ? p.from : inMonth;
      if (due > until) break;
      push(`${FEE}-${c.id}:${p.key}`, { chargeId: `${FEE}-${c.id}`, contractId: c.id, personId: person.id, companyId: person.companyId, categoryId: FEE, due, amount: p.amount }, person.archivedAt, c.settledUntil);
    }
  }
  for (const ch of d.list('charge')) {
    const person = d.get('person', ch.personId), cat = d.get('category', ch.categoryId);
    if (!person || !cat || ch.hidden || cat.hidden || num(ch.amount) <= 0) continue;
    for (const o of chargeDates(d, ch, until)) push(o.id, { chargeId: ch.id, personId: person.id, companyId: person.companyId, categoryId: cat.id, due: o.due, amount: num(ch.amount) }, person.archivedAt, ch.settledUntil);
  }
  // תשלומים ששולמו נשארים בהיסטוריה גם אם החיוב נערך, הוסתר או נמחק
  for (const [id, r] of saved) if (!used.has(id) && r.status === 'paid' && d.get('person', r.personId) && isISO(r.due) && r.due <= until)
    out.push({ id, chargeId: r.chargeId, contractId: r.contractId, personId: r.personId, companyId: d.get('person', r.personId)!.companyId, categoryId: r.categoryId, due: r.due, amount: num(r.amount), status: 'paid', paidDate: r.paidDate, paidAmount: num(r.paidAmount ?? r.amount), rec: r });
  return out.sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.id < b.id ? -1 : 1));
}
export const sumPay = (ps: Pay[]) => r2(ps.reduce((s, p) => s + (p.status === 'skipped' ? 0 : payValue(p)), 0));

/** שווי חודשי ממוצע של חיוב מחזורי. חיוב חד־פעמי אינו נכלל. */
export const chargeMonthly = (ch: Rec) => (FREQ_MONTHS[ch.freq] ? num(ch.amount) / FREQ_MONTHS[ch.freq] : 0);
export const activeCharges = (d: Data, personId: string, now = today()) => byPerson(d, 'charge', personId).filter(ch => {
  if (ch.hidden || !d.get('category', ch.categoryId) || d.get('category', ch.categoryId)!.hidden) return false;
  const { start, end } = chargeRange(d, ch);
  return !(end && end < now) && !(ch.start && start && start > now);
});
/** עלות חודשית כוללת: שכר החוזה + כל הקטגוריות, כל אחת נספרת פעם אחת. */
export function personMonthly(d: Data, personId: string, now = today()): { fee: number; extras: number; total: number } {
  const cov = coveringContract(d, personId, now), cur = currentContract(d, personId);
  const c = cov ?? (cur && cur.start > now ? cur : undefined);
  const fee = c ? num(c.monthly) : 0;
  const extras = c || !cur ? r2(activeCharges(d, personId, c && c.start > now ? c.start : now).reduce((s, x) => s + chargeMonthly(x), 0)) : 0;
  return { fee, extras, total: r2(fee + extras) };
}
export const nextPayment = (ps: Pay[], chargeId: string) => ps.find(p => p.chargeId === chargeId && (p.status === 'open' || p.status === 'late'));

/* ───────────── חידוש ───────────── */
export interface Renewal { start: ISO; end: ISO; monthly: number; terms?: string; name?: string; number?: string; useOption: boolean; optionDeadline?: ISO | null; notes?: string }
export function suggestRenewal(c: Rec): Renewal {
  const start = addDays(c.end, 1), months = num(c.optionMonths) || duration(c.start, c.end).months || 12;
  const end = addDays(addMonths(start, months), -1);
  const lead = isISO(c.optionDeadline) ? diffDays(c.optionDeadline, c.end) : 60;
  const useOption = !!c.hasOption && num(c.optionsLeft) > 0;
  return { start, end, monthly: num(c.proposed) || num(c.monthly), terms: c.proposedTerms || c.terms || '', name: c.name, number: nextNumber(c.number), useOption, optionDeadline: useOption && num(c.optionsLeft) - 1 > 0 ? addDays(end, -lead) : null };
}
const nextNumber = (n?: string) => { if (!n) return ''; const m = n.match(/^(.*)\/(\d+)$/); return m ? `${m[1]}/${+m[2] + 1}` : `${n}/2`; };
/** מחזיר את השינויים לחוזה הקודם ואת החוזה החדש. שום נתון קודם לא נמחק. */
export function buildRenewal(c: Rec, r: Renewal, newId: string, now = today()): { old: Partial<Rec>; next: Rec } {
  if (!isISO(r.start) || !isISO(r.end)) throw new Error('יש להזין תאריכי התחלה וסיום תקינים');
  if (r.end < r.start) throw new Error('תאריך הסיום מוקדם מתאריך ההתחלה');
  if (r.start <= c.start) throw new Error('החוזה החדש חייב להתחיל אחרי תחילת החוזה הקודם');
  if (r.useOption && num(c.optionsLeft) <= 0) throw new Error('לא נותרו אופציות למימוש');
  const left = c.hasOption ? num(c.optionsLeft) - (r.useOption ? 1 : 0) : 0;
  const old: Partial<Rec> = { state: 'renewed', decision: 'renewed', decisionDate: isISO(c.decisionDate) ? c.decisionDate : now };
  // חפיפה: החוזה הקודם נסגר יום לפני תחילת החדש כדי שהשכר לא ייספר פעמיים
  if (r.start <= c.end) old.closedAt = addDays(r.start, -1);
  return {
    old, next: {
      id: newId, personId: c.personId, prevId: c.id, state: 'active', decision: 'unchecked', number: r.number ?? '', name: r.name ?? c.name, type: c.type,
      start: r.start, end: r.end, monthly: r2(num(r.monthly)), payDay: c.payDay, hasOption: !!c.hasOption, optionsTotal: num(c.optionsTotal), optionsLeft: left, optionMonths: c.optionMonths,
      optionDeadline: left > 0 ? r.optionDeadline ?? null : null, noticeDays: c.noticeDays, terms: r.terms ?? c.terms ?? '', notes: r.notes ?? '', custom: c.custom ?? {},
    },
  };
}

/* ───────────── סימולטור ───────────── */
export interface SimLine { key: string; label: string; current: number; proposed: number }
export interface SimInput { fee: number; proposedFee: number; months: number; lines: SimLine[] }
export function simulate(s: SimInput) {
  const cur = r2(s.fee + s.lines.reduce((a, l) => a + num(l.current), 0)), next = r2(s.proposedFee + s.lines.reduce((a, l) => a + num(l.proposed), 0));
  const diff = r2(next - cur);
  return { cur, next, diff, yearly: r2(diff * 12), pct: cur ? (diff / cur) * 100 : 0, curTotal: r2(cur * s.months), nextTotal: r2(next * s.months), diffTotal: r2(diff * s.months), feePct: s.fee ? ((s.proposedFee - s.fee) / s.fee) * 100 : 0 };
}
