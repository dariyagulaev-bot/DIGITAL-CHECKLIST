import { addDays, addMonths, diffDays, fmtDate, isISO, parts, relDays, today, type ISO } from './dates';
import { allPayments, tracking, currentContract, type Data, type Rec } from './calc';
import { ils, num } from './money';

export const ALERT_TYPES = [
  ['contract', 'סיום חוזה'], ['expired', 'חוזה שפג תוקפו וטרם טופל'], ['option', 'מועד אחרון למימוש אופציה'], ['notice', 'מועד אחרון להודעה מוקדמת'],
  ['payment', 'תשלומים קרובים'], ['overdue', 'תשלומים באיחור'], ['insurance', 'פקיעת ביטוח / קטגוריה'], ['doc', 'מסמכים שתוקפם עומד לפוג'], ['task', 'משימות'], ['reminder', 'תזכורות אישיות'],
] as const;
export type AlertType = (typeof ALERT_TYPES)[number][0];
/** סוגי ההתראות שרלוונטיים עכשיו: בלי מעקב תשלומים אין התראות על תשלומים */
export const alertTypes = (d: Data) => ALERT_TYPES.filter(([k]) => tracking(d) || (k !== 'payment' && k !== 'overdue'));
export interface TypeRule { on: boolean; days: number[]; /** חזרה כל X ימים אחרי המועד; 0 = ללא */ repeat: number; time?: string }
export interface AlertSettings { time: string; hideSensitive: boolean; types: Record<AlertType, TypeRule> }
export const DEFAULT_ALERTS: AlertSettings = {
  time: '09:00', hideSensitive: false, types: {
    contract: { on: true, days: [90, 60, 30, 14, 7, 1, 0], repeat: 0 }, expired: { on: true, days: [], repeat: 7 }, option: { on: true, days: [30, 14, 7, 1, 0], repeat: 0 }, notice: { on: true, days: [30, 14, 7, 1, 0], repeat: 0 },
    payment: { on: true, days: [7, 1, 0], repeat: 0 }, overdue: { on: true, days: [], repeat: 7 }, insurance: { on: true, days: [60, 30, 7, 0], repeat: 0 }, doc: { on: true, days: [30, 7, 0], repeat: 0 },
    task: { on: true, days: [1, 0], repeat: 3 }, reminder: { on: true, days: [], repeat: 0 },
  },
};
export function alertSettings(d: Data): AlertSettings {
  const s = d.get('settings', 'settings')?.alerts ?? {};
  const types = {} as AlertSettings['types'];
  for (const [k] of ALERT_TYPES) types[k] = { ...DEFAULT_ALERTS.types[k], ...(s.types?.[k] ?? {}) };
  return { ...DEFAULT_ALERTS, ...s, types };
}
export const parseDays = (v: unknown): number[] => [...new Set((String(v ?? '').match(/\d+/g) ?? []).map(Number))].sort((a, b) => b - a);

export type Severity = 'critical' | 'serious' | 'warning' | 'info';
export interface Alert {
  /** מזהה קבוע, זהה בכל המכשירים: כך "טופלה" מסתנכרן */
  key: string; type: AlertType; sev: Severity; title: string; body: string;
  /** מתי ההתראה קופצת */ date: ISO; time: string; /** המועד שאליו היא מתייחסת */ target: ISO; personId?: string; route: { name: string; id?: string; tab?: string }; handled?: boolean; snoozed?: ISO;
}
const CONTRACT_HINT: Record<number, string> = { 90: 'היערכות ראשונית.', 60: 'כדאי לבחון אפשרות להארכה.', 30: 'נדרש טיפול בחידוש החוזה.', 14: 'תזכורת דחופה.', 7: 'עדיפות גבוהה.' };
const sevFor = (n: number): Severity => (n <= 7 ? 'critical' : n <= 30 ? 'serious' : n <= 60 ? 'warning' : 'info');
const optText = (n: number) => (n === 1 ? 'נותרה אופציה אחת להארכה.' : n > 1 ? `נותרו ${n} אופציות להארכה.` : 'לא נותרו אופציות להארכה.');

/** כל ההתראות: אלה שכבר הגיע מועדן ואלה העתידיות עד `horizon` ימים קדימה. */
export function buildAlerts(d: Data, now = today(), horizon = 400): Alert[] {
  const S = alertSettings(d), out: Alert[] = [], until = addDays(now, horizon);
  const cfg = (type: AlertType, person?: Rec, own?: { days?: unknown; time?: string; off?: boolean }) => {
    const rule = S.types[type], p = person?.alerts ?? {};
    if (!rule.on || own?.off || p.off || p.types?.[type] === false) return null;
    const ownDays = parseDays(own?.days), pDays = parseDays(p.days?.[type]);
    return { days: ownDays.length ? ownDays : pDays.length ? pDays : rule.days, time: own?.time || p.time || rule.time || S.time, repeat: rule.repeat };
  };
  const add = (a: Omit<Alert, 'handled' | 'snoozed'>) => {
    const st = d.get('alert', a.key);
    const snoozed = isISO(st?.snooze) && st!.snooze > a.date ? (st!.snooze as ISO) : undefined;
    out.push({ ...a, handled: !!st?.handled, snoozed, date: snoozed ?? a.date });
  };
  /**
   * מוסיף התראה לכל נקודת זמן לפני המועד; מהעבר נשמרת רק האחרונה שכבר הגיעה.
   * n = הנקודה שנקבעה (30 יום מראש), m = כמה ימים באמת נותרים ביום שבו ההתראה נקראת.
   */
  const milestones = (prefix: string, target: ISO, days: number[], make: (n: number, m: number, key: string) => void) => {
    const left = diffDays(now, target), sorted = [...days].sort((a, b) => b - a);
    const emit = (n: number) => { const key = `${prefix}:${target}:${n}`, z = d.get('alert', key)?.snooze, at = [now, addDays(target, -n), isISO(z) ? z as ISO : ''].sort().pop() as ISO; make(n, diffDays(at, target), key); };
    const reached = sorted.filter(n => n >= left);
    if (left >= 0 && reached.length) emit(reached[reached.length - 1]);
    for (const n of sorted) if (n < left && left - n <= horizon) emit(n);
  };
  /** אחרי המועד: חזרה כל `every` ימים, עם מפתח חדש לכל סבב כך ש"טופלה" משתיק רק את הסבב הנוכחי. */
  const repeats = (target: ISO, every: number, make: (at: ISO, i: number) => void) => {
    const first = addDays(target, 1);
    if (!every) { if (first <= until) make(first, 0); return; }
    const past = diffDays(first, now), k = past > 0 ? Math.floor(past / every) : 0;
    for (let i = k; i < k + 8; i++) { const at = addDays(first, i * every); if (at <= until) make(at, i); }
  };

  for (const person of d.list('person')) {
    if (person.archivedAt) continue;
    const c = currentContract(d, person.id);
    if (!c || (c.state ?? 'active') !== 'active' || !isISO(c.end)) continue;
    const co = d.get('company', person.companyId)?.name, who = `${person.name}${co ? ` מחברת ${co}` : ''}`;
    const route = { name: 'person', id: person.id, tab: 'renewal' };
    const declined = c.decision === 'declined';
    const cc = cfg('contract', person);
    if (cc) milestones(`contract:${c.id}`, c.end, cc.days, (n, m, key) => add({
      key, type: 'contract', sev: sevFor(m), date: addDays(c.end, -n), time: cc.time, target: c.end, personId: person.id, route,
      title: m === 0 ? 'החוזה מסתיים היום' : m === 1 ? 'החוזה מסתיים מחר' : 'תזכורת לסיום חוזה',
      body: [`החוזה של ${who} ${m < 0 ? 'הסתיים' : 'מסתיים'} ${relDays(m)}, בתאריך ${fmtDate(c.end).replaceAll('/', '.')}.`, declined ? 'הוחלט שלא להאריך: יש להיערך לסגירה.' : c.hasOption ? optText(num(c.optionsLeft)) : '', declined ? '' : CONTRACT_HINT[n] ?? '', declined || m > 30 ? '' : 'יש לבחון חידוש חוזה ועדכון תנאים.'].filter(Boolean).join('\n'),
    }));
    const ex = cfg('expired', person);
    if (ex) repeats(c.end, ex.repeat, (at, i) => add({ key: `expired:${c.id}:${c.end}:${i}`, type: 'expired', sev: 'critical', date: at, time: ex.time, target: c.end, personId: person.id, route, title: 'חוזה שפג תוקפו וטרם טופל', body: `החוזה של ${who} הסתיים בתאריך ${fmtDate(c.end)}. יש לחדש אותו או לסגור אותו.` }));
    const op = cfg('option', person);
    if (op && !declined && c.hasOption && num(c.optionsLeft) > 0 && isISO(c.optionDeadline)) milestones(`option:${c.id}`, c.optionDeadline, op.days, (n, m, key) => add({ key, type: 'option', sev: sevFor(m), date: addDays(c.optionDeadline, -n), time: op.time, target: c.optionDeadline, personId: person.id, route, title: 'מועד אחרון למימוש אופציה', body: `המועד האחרון למימוש האופציה של ${who} הוא ${relDays(m)}, ${fmtDate(c.optionDeadline)}. ${optText(num(c.optionsLeft))}` }));
    const no = cfg('notice', person);
    if (no && num(c.noticeDays) > 0) { const t = addDays(c.end, -num(c.noticeDays)); milestones(`notice:${c.id}`, t, no.days, (n, m, key) => add({ key, type: 'notice', sev: sevFor(m), date: addDays(t, -n), time: no.time, target: t, personId: person.id, route, title: 'מועד אחרון להודעה מוקדמת', body: `המועד האחרון למתן הודעה מוקדמת (${c.noticeDays} ימים) לחוזה של ${who} הוא ${relDays(m)}, ${fmtDate(t)}.` })); }
  }

  const name = (id: string) => (id === 'fee' ? 'תשלום התקשרות' : d.get('category', id)?.name ?? 'תשלום');
  if (tracking(d)) for (const p of allPayments(d, addDays(now, Math.min(horizon, 120)), now)) {
    if (p.status === 'paid' || p.status === 'skipped') continue;
    const person = d.get('person', p.personId)!;
    if (person.archivedAt) continue;
    const ch = d.get('charge', p.chargeId), own = ch ? { days: ch.remindDays, time: ch.remindTime, off: ch.remindOff } : undefined;
    const base = { personId: person.id, target: p.due, route: { name: 'person', id: person.id, tab: 'payments' } }, what = `${name(p.categoryId)} – ${person.name}`;
    if (p.status === 'late') { const o = cfg('overdue', person, own); if (o) repeats(p.due, o.repeat, (at, i) => add({ ...base, key: `overdue:${p.id}:${i}`, type: 'overdue', sev: 'critical', date: at, time: o.time, title: 'תשלום באיחור', body: `${what}: ${ils(p.amount)} היה לתשלום עד ${fmtDate(p.due)}.` })); }
    else {
      const o = cfg('payment', person, own); if (o) milestones(`payment:${p.id}`, p.due, o.days, (n, m, key) => add({ ...base, key, type: 'payment', sev: m <= 1 ? 'serious' : 'info', date: addDays(p.due, -n), time: o.time, title: m === 0 ? 'תשלום להיום' : 'תשלום קרוב', body: `${what}: ${ils(p.amount)} לתשלום ${relDays(m)}, ${fmtDate(p.due)}.` }));
      // תשלומים שיהפכו לאיחור אם לא יסומנו, כדי שההתראה תקפוץ גם אם האפליקציה לא נפתחה מאז
      const l = cfg('overdue', person, own); if (l && diffDays(now, p.due) <= 60) add({ ...base, key: `overdue:${p.id}:0`, type: 'overdue', sev: 'critical', date: addDays(p.due, 1), time: l.time, title: 'תשלום באיחור', body: `${what}: ${ils(p.amount)} היה לתשלום עד ${fmtDate(p.due)}.` });
    }
  }
  for (const ch of d.list('charge')) {
    const cat = d.get('category', ch.categoryId), person = d.get('person', ch.personId);
    if (!cat?.expiry || cat.hidden || ch.hidden || !person || person.archivedAt || !isISO(ch.end)) continue;
    const o = cfg('insurance', person, { off: ch.remindOff, time: ch.remindTime }); if (!o) continue;
    milestones(`insurance:${ch.id}`, ch.end, o.days, (n, m, key) => add({ key, type: 'insurance', sev: sevFor(m), date: addDays(ch.end, -n), time: o.time, target: ch.end, personId: person.id, route: { name: 'person', id: person.id, tab: 'categories' }, title: `פקיעת ${cat.name}`, body: `${cat.name} של ${person.name} פוקע ${relDays(m)}, ${fmtDate(ch.end)}.` }));
    if (ch.end < now && diffDays(ch.end, now) <= 365) repeats(ch.end, 14, (at, i) => add({ key: `insurance:${ch.id}:${ch.end}:x${i}`, type: 'insurance', sev: 'critical', date: at, time: o.time, target: ch.end, personId: person.id, route: { name: 'person', id: person.id, tab: 'categories' }, title: `${cat.name}: פג תוקף`, body: `${cat.name} של ${person.name} פקע בתאריך ${fmtDate(ch.end)}.` }));
  }
  for (const doc of d.list('doc')) {
    const person = d.get('person', doc.personId); if (!isISO(doc.expiry) || person?.archivedAt) continue;
    const o = cfg('doc', person, { days: doc.remindDays }); if (!o) continue;
    const base = { type: 'doc' as const, time: o.time, target: doc.expiry, personId: person?.id, route: person ? { name: 'person', id: person.id, tab: 'docs' } : { name: 'docs' } }, of = person ? ` של ${person.name}` : '';
    milestones(`doc:${doc.id}`, doc.expiry, o.days, (n, m, key) => add({ ...base, key, sev: sevFor(m), date: addDays(doc.expiry, -n), title: 'מסמך שתוקפו עומד לפוג', body: `"${doc.name}"${of} בתוקף עד ${fmtDate(doc.expiry)}.` }));
    if (doc.expiry < now) add({ ...base, key: `doc:${doc.id}:${doc.expiry}:x`, sev: 'serious', date: addDays(doc.expiry, 1), title: 'מסמך שפג תוקפו', body: `"${doc.name}"${of} פג בתאריך ${fmtDate(doc.expiry)}.` });
  }
  for (const t of d.list('task')) {
    if (t.status === 'done') continue;
    const person = d.get('person', t.personId); if (person?.archivedAt) continue;
    const o = cfg('task', person); if (!o) continue;
    const base = { type: 'task' as const, personId: person?.id, route: { name: 'tasks', id: t.id } }, of = person ? ` (${person.name})` : '';
    if (isISO(t.remindDate)) add({ ...base, key: `task:${t.id}:r:${t.remindDate}`, sev: 'warning', date: t.remindDate, time: t.remindTime || o.time, target: t.due || t.remindDate, title: 'תזכורת למשימה', body: `${t.title}${of}` });
    if (!isISO(t.due)) continue;
    const due: ISO = t.due;
    milestones(`task:${t.id}`, due, o.days, (n, m, key) => add({ ...base, key, sev: t.priority === 'urgent' ? 'critical' : 'warning', date: addDays(due, -n), time: o.time, target: due, title: m === 0 ? 'משימה להיום' : 'משימה קרובה', body: `${t.title}${of} – תאריך יעד ${fmtDate(due)}.` }));
    repeats(due, o.repeat, (at, i) => add({ ...base, key: `task:${t.id}:${due}:x${i}`, sev: 'critical', date: at, time: o.time, target: due, title: 'משימה שטרם בוצעה', body: `${t.title}${of} – היעד היה ${fmtDate(due)}.` }));
  }
  if (S.types.reminder.on) for (const r of d.list('reminder')) {
    if (r.done || !isISO(r.date)) continue;
    const person = d.get('person', r.personId);
    for (const at of reminderDates(r, now, until)) add({ key: `reminder:${r.id}:${at}`, type: 'reminder', sev: 'warning', date: at, time: r.time || S.time, target: at, personId: person?.id, route: person ? { name: 'person', id: person.id, tab: 'tasks' } : { name: 'alerts' }, title: 'תזכורת אישית', body: [r.title + (person ? ` (${person.name})` : ''), r.notes].filter(Boolean).join('\n') });
  }
  return out.sort((a, b) => (a.date + a.time < b.date + b.time ? -1 : a.date + a.time > b.date + b.time ? 1 : a.key < b.key ? -1 : 1));
}
/** המופע האחרון שכבר חל ועד 12 מופעים עתידיים */
export function reminderDates(r: Rec, now: ISO, until: ISO): ISO[] {
  if (!r.repeat) return r.date <= until ? [r.date] : [];
  const day = parts(r.date)[2], step = (i: number): ISO => (r.repeat === 'daily' ? addDays(r.date, i) : r.repeat === 'weekly' ? addDays(r.date, i * 7) : addMonths(r.date, i * (r.repeat === 'yearly' ? 12 : 1), day));
  let i = 0;
  if (r.date < now) { const gone = diffDays(r.date, now); i = Math.max(0, Math.floor(gone / ({ daily: 1, weekly: 7, monthly: 31, yearly: 366 } as Record<string, number>)[r.repeat]) - 1); while (step(i + 1) <= now) i++; }
  const out: ISO[] = [];
  for (let k = i; k < i + 13; k++) { const x = step(k); if (x <= until) out.push(x); }
  return out;
}
/** ההתראות שמוצגות במרכז ההתראות: הגיע מועדן, לא טופלו ולא נדחו קדימה. */
export const dueAlerts = (all: Alert[], now = today()) => all.filter(a => a.date <= now && !a.handled).sort((a, b) => SEV[a.sev] - SEV[b.sev] || (a.target < b.target ? -1 : 1));
const SEV: Record<Severity, number> = { critical: 0, serious: 1, warning: 2, info: 3 };

export interface Push { id: number; at: number; title: string; body: string; key: string; sev: Severity; route: Alert['route'] }
export const hash31 = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 1) || 1; };
/**
 * תוכנית ההתראות למכשיר: מה לתזמן במערכת ההפעלה מרגע `nowMs`.
 * תשלומים מאותו סוג באותו יום מאוחדים להתראה אחת כדי לא להציף את מסך הנעילה.
 */
export function pushPlan(d: Data, nowMs = Date.now(), limit = 250): Push[] {
  const S = alertSettings(d), all = buildAlerts(d).filter(a => !a.handled);
  const groups = new Map<string, Alert[]>();
  for (const a of all) {
    const at = stamp(a.date, a.time); if (at <= nowMs) continue;
    const k = a.type === 'payment' || a.type === 'overdue' ? `${a.type}|${a.date}|${a.time}` : a.key;
    groups.set(k, [...(groups.get(k) ?? []), a]);
  }
  const label = Object.fromEntries(ALERT_TYPES) as Record<string, string>;
  return [...groups.entries()].map(([k, g]) => {
    const a = g[0], many = g.length > 1, at = stamp(a.date, a.time);
    const title = many ? `${g.length} ${a.type === 'overdue' ? 'תשלומים באיחור' : 'תשלומים קרובים'}` : a.title;
    const body = S.hideSensitive ? 'יש נושא שדורש טיפול. לחצו לפתיחת הפרטים.' : many ? g.slice(0, 6).map(x => x.body).join('\n') + (g.length > 6 ? `\nועוד ${g.length - 6}` : '') : a.body;
    return { id: hash31(k), at, title: S.hideSensitive ? (many ? title : label[a.type]) : title, body, key: many ? '' : a.key, sev: a.sev, route: many ? { name: 'payments' } : a.route };
  }).sort((x, y) => x.at - y.at).slice(0, limit);
}
export const stamp = (date: ISO, time: string) => { const [y, m, d] = parts(date), [h, mi] = (time || '09:00').split(':').map(Number); return new Date(y, m - 1, d, h || 0, mi || 0).getTime(); };
