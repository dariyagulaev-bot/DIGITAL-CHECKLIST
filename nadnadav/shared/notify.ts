import { addDays, diffDays, isQuiet, localNow, minutesOf, weekday } from './dates';
import { isNagDay, taskLine, render, pick } from './tease';
import { responsibleFor } from './tasks';
import { buildWeekSummary } from './summary';
import type { Appliance, CalEvent, Completion, Day, Expense, Household, HomeRequest, Member, MemberId, Nudge, PhraseOverride, Product, ShopItem, ShopTrip, Task, WeekSummary } from './types';

/**
 * What to notify and when. Pure functions: the server feeds them the household's data and the
 * current time, and sends what they return. Two parts:
 *  1. `instantFor`: reactions to a change a member just made (ran out of eggs, at the supermarket, nudge…)
 *  2. `planTick`: scheduled reminders (due today, overdue ladder, shopping, payments, events, weekly summary)
 */

export interface Outgoing {
  to: MemberId;
  kind: string; // tasks | shopping | payments | summaries | nudges | events
  title: string;
  body: string;
  url: string; // in-app route, e.g. "#/tasks?id=…"
  tag: string;
  key?: string; // sent-once marker
  phraseId?: string;
  auto: boolean; // counts toward the daily limit
  taskAct?: { taskId: string; due?: Day };
}

const f = (m: Member | undefined, fem: string, masc: string) => (m?.gender === 'f' ? fem : masc);
const others = (members: Member[], id: MemberId) => members.filter(m => m.id !== id);

export function prefAllows(m: Member, kind: string): boolean {
  const n = m.notify;
  switch (kind) {
    case 'tasks': return n.tasks;
    case 'shopping': return n.shopping;
    case 'payments': return n.payments;
    case 'summaries': return n.summaries;
    case 'nudges': return n.nudges;
    case 'events': return n.events;
    default: return true;
  }
}

export function inMode(m: Member, today: Day): boolean {
  return m.mode !== 'normal' && (!m.modeUntil || m.modeUntil >= today);
}

// ---------------- Instant reactions ----------------

export interface Change { kind: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null; by: MemberId }

export function instantFor(c: Change, ctx: { members: Member[]; tasks?: Task[]; openTrips?: ShopTrip[] }): Outgoing[] {
  const { members } = ctx;
  const by = members.find(m => m.id === c.by);
  if (!by) return [];
  const name = by.name;
  const out: Outgoing[] = [];
  const toOthers = (o: Omit<Outgoing, 'to'>) => others(members, c.by).forEach(m => out.push({ ...o, to: m.id }));

  if (c.kind === 'product' && c.after) {
    const p = c.after as unknown as Product, b = c.before as unknown as Product | null;
    if (p.status === 'out' && b?.status !== 'out') {
      toOthers({ kind: 'shopping', title: 'נגמר בבית', body: `${name} ${f(by, 'סיימה', 'סיים')} את ה${p.name} ${p.emoji ?? ''} צריך לקנות!`.replace(/\s+!/, '!'), url: '#/shop', tag: `out-${p.id}`, auto: false });
    }
  }

  if (c.kind === 'shop' && c.after && !c.before) {
    const s = c.after as unknown as ShopItem;
    // partner is at the supermarket right now → tell them immediately
    const shoppers = (ctx.openTrips ?? []).filter(t => t.by !== c.by).map(t => t.by);
    for (const m of shoppers) out.push({ to: m, kind: 'shopping', title: 'נוסף לרשימה 🛒', body: `${name} ${f(by, 'הוסיפה', 'הוסיף')}: ${s.emoji ?? ''} ${s.name}${s.qty > 1 ? ` ×${s.qty}` : ''}${s.note ? ` (${s.note})` : ''}`.replace(/\s+/g, ' '), url: '#/shop?mode=store', tag: 'shop-live', auto: false });
    if (s.urgent && !shoppers.length) toOthers({ kind: 'shopping', title: 'דחוף לקנות ⚡', body: `${name} ${f(by, 'צריכה', 'צריך')} ${s.name}`, url: '#/shop', tag: `urgent-${s.id}`, auto: false });
  }

  if (c.kind === 'trip' && c.after) {
    const t = c.after as unknown as ShopTrip, b = c.before as unknown as ShopTrip | null;
    if (!b && !t.endedAt) toOthers({ kind: 'shopping', title: `${name} בסופר 🛒`, body: `${name} ${f(by, 'נמצאת', 'נמצא')} עכשיו בסופר. זה הזמן להוסיף דברים שחסרים בבית.`, url: '#/shop', tag: 'trip', auto: false });
    if (t.endedAt && !b?.endedAt) toOthers({ kind: 'shopping', title: 'הקנייה הסתיימה ✓', body: `${name} ${f(by, 'סיימה', 'סיים')} לקנות${t.items?.length ? `: ${t.items.length} מוצרים` : ''}${t.total ? `, ₪${Math.round(t.total)}` : ''}.`, url: '#/shop', tag: 'trip', auto: false });
  }

  if (c.kind === 'nudge') {
    const n = c.after as unknown as Nudge | null, b = c.before as unknown as Nudge | null;
    if (n && !b) out.push({ to: n.to, kind: 'nudges', title: `נדנוד מ${name} 👉`, body: n.text, url: n.taskId ? `#/tasks?id=${n.taskId}` : n.productId ? '#/shop' : `#/nudges?id=${n.id}`, tag: `nudge-${n.id}`, auto: false, taskAct: n.taskId ? { taskId: n.taskId } : undefined });
    if (n && b && n.reply && n.reply !== b.reply) out.push({ to: n.from, kind: 'nudges', title: `${name} ${f(by, 'ענתה', 'ענה')}`, body: n.reply, url: `#/nudges?id=${n.id}`, tag: `nudge-${n.id}`, auto: false });
  }

  if (c.kind === 'request') {
    const r = c.after as unknown as HomeRequest | null, b = c.before as unknown as HomeRequest | null;
    if (r && !b) out.push({ to: r.to, kind: 'nudges', title: `בקשה מ${name}`, body: r.text, url: '#/requests', tag: `req-${r.id}`, auto: false });
    if (r && b && r.status !== b.status && c.by === r.to && ['accepted', 'done', 'declined'].includes(r.status)) {
      const word = r.status === 'done' ? f(by, 'השלימה', 'השלים') : r.status === 'accepted' ? f(by, 'אישרה', 'אישר') : f(by, 'דחתה', 'דחה');
      out.push({ to: r.from, kind: 'nudges', title: `${name} ${word} את הבקשה`, body: r.text, url: '#/requests', tag: `req-${r.id}`, auto: false });
    }
  }

  if (c.kind === 'task' && c.after) {
    const t = c.after as unknown as Task, b = c.before as unknown as Task | null;
    if (t.status === 'transfer_requested' && b?.status !== 'transfer_requested' && t.transferTo && t.transferTo !== c.by)
      out.push({ to: t.transferTo, kind: 'tasks', title: 'בקשה להעברת מטלה', body: `${name} ${f(by, 'מבקשת', 'מבקש')} להעביר אלייך את ״${t.title}״. אפשר לאשר או לסרב.`, url: `#/tasks?id=${t.id}`, tag: `transfer-${t.id}`, auto: false });
    if (b?.status === 'transfer_requested' && t.status === 'open' && b.statusBy && b.statusBy !== c.by) {
      const accepted = t.assignee === b.transferTo;
      out.push({ to: b.statusBy, kind: 'tasks', title: accepted ? 'המטלה הועברה ✓' : 'בקשת ההעברה נדחתה', body: `${name} ${accepted ? f(by, 'לקחה', 'לקח') : f(by, 'השאירה', 'השאיר')} את ״${t.title}״${accepted ? '' : ' אצלך'}.`, url: `#/tasks?id=${t.id}`, tag: `transfer-${t.id}`, auto: false });
    }
  }

  if (c.kind === 'done' && c.after && !c.before) {
    const d = c.after as unknown as Completion;
    if (d.responsible && d.responsible !== d.by) {
      out.push({ to: d.responsible, kind: 'tasks', title: `${name} ${f(by, 'עשתה', 'עשה')} את זה במקומך`, body: `״${d.title}״ בוצעה על ידי ${name}. הקרדיט ${f(by, 'אצלה', 'אצלו')} 😉`, url: '#/', tag: `done-${d.taskId}`, auto: false });
    }
    if (d.approved === false) toOthers({ kind: 'tasks', title: 'ממתין לאישור', body: `${name} ${f(by, 'סימנה', 'סימן')} ״${d.title}״ כבוצעה. לאשר?`, url: '#/tasks?tab=approve', tag: `approve-${d.id}`, auto: false });
  }

  return out;
}

// ---------------- Scheduled reminders ----------------

export interface Snapshot {
  household: Household;
  members: Member[];
  tasks: Task[];
  shop: ShopItem[];
  products: Product[];
  expenses: Expense[];
  events: CalEvent[];
  appliances: Appliance[];
  done: Completion[];
  overrides: PhraseOverride[];
  sent: Set<string>;
  recent: Record<MemberId, string[]>; // recently used phrase ids per member
  sentToday: Record<MemberId, number>; // automatic pushes sent today
  lastAutoAt: Record<MemberId, number>;
}

export interface TickResult {
  out: Outgoing[];
  summary?: WeekSummary;
}

const MIN_GAP_MS = 20 * 60 * 1000;

export function planTick(s: Snapshot, now: number, rand: () => number = Math.random): TickResult {
  const hh = s.household;
  const res: TickResult = { out: [] };
  const ws = hh.weekStart ?? 0;

  // Weekly summary: on the last day of the week at 20:00 (household time zone).
  const hl = localNow(now, hh.tz);
  const lastDay = (ws + 6) % 7;
  if (weekday(hl.day) === lastDay && hl.minutes >= minutesOf('20:00')) {
    const key = `week:${hl.day}`;
    if (!s.sent.has(key)) {
      const summary = buildWeekSummary({
        members: s.members, done: s.done, tasks: s.tasks, expenses: s.expenses,
        missingProducts: s.products.filter(p => p.status === 'out' || p.status === 'low').length,
        overrides: s.overrides, recent: s.recent, today: hl.day, weekStart: ws, rand, now
      });
      res.summary = summary;
      for (const m of s.members) {
        const line = summary.lines[m.id];
        if (line && prefAllows(m, 'summaries')) res.out.push({ to: m.id, kind: 'summaries', title: line.title, body: line.body.split('\n').slice(0, 3).join('\n'), url: `#/summary?week=${summary.week}`, tag: 'week', key, phraseId: line.phraseId, auto: false });
      }
      if (!res.out.length) res.out.push({ to: '', kind: 'none', title: '', body: '', url: '', tag: '', key, auto: false });
    }
  }

  for (const m of s.members) {
    const tz = m.tz || hh.tz;
    const l = localNow(now, tz);
    const today = l.day;
    if (isQuiet(l.minutes, m.quietFrom, m.quietTo)) continue;
    const partner = s.members.find(x => x.id !== m.id);
    const away = inMode(m, today);
    const cands: Outgoing[] = [];

    // --- tasks ---
    if (m.notify.tasks && !away) {
      const mine = s.tasks.filter(t => {
        if (t.archived || !t.due || !t.reminders) return false;
        if (t.snoozedUntil && t.snoozedUntil > now) return false;
        if (t.mutedUntil && t.mutedUntil >= today) return false;
        if (t.status === 'pending_approval') return false;
        const r = responsibleFor(t, t.due, ws);
        return r === m.id || (r === undefined && (t.assignee === 'both' || t.assignee === 'rotate'));
      });
      // due today: one bundled reminder at the member's reminder time (or each task's own time)
      const dueToday = mine.filter(t => t.due === today && !s.sent.has(`due:${t.id}:${t.due}:${m.id}`) && l.minutes >= minutesOf(t.dueTime ?? m.remindAt));
      if (dueToday.length === 1) {
        const t = dueToday[0];
        const line = taskLine(t, 0, { name: m.name, gender: m.gender, partner: partner?.name ?? '', partnerGender: partner?.gender ?? 'f', level: m.nagLevel, recent: s.recent[m.id], overrides: s.overrides, rand });
        cands.push({ to: m.id, kind: 'tasks', title: `${t.emoji ?? '📋'} ${t.title}`, body: line.text, url: `#/tasks?id=${t.id}`, tag: `task-${t.id}`, key: `due:${t.id}:${t.due}:${m.id}`, phraseId: line.id, auto: true, taskAct: { taskId: t.id, due: t.due } });
      } else if (dueToday.length > 1) {
        const list = dueToday.slice(0, 4).map(t => `${t.emoji ?? '•'} ${t.title}`).join(' · ');
        cands.push({ to: m.id, kind: 'tasks', title: `${dueToday.length} מטלות להיום`, body: `${m.name}, ${list}${dueToday.length > 4 ? ` ועוד ${dueToday.length - 4}` : ''}`, url: '#/tasks', tag: 'today', key: dueToday.map(t => `due:${t.id}:${t.due}:${m.id}`).join('|'), auto: true });
      }
      // overdue ladder: 1, 3, 7, 14, 30 days, then weekly. Sent from the member's nag time.
      if (l.minutes >= minutesOf(m.nagAt)) {
        const late = mine
          .map(t => ({ t, days: diffDays(t.due!, today) }))
          .filter(x => x.days > 0 && isNagDay(x.days) && !s.sent.has(`late:${x.t.id}:${x.t.due}:${x.days}:${m.id}`))
          .sort((a, b) => b.t.importance - a.t.importance || b.days - a.days);
        for (const { t, days } of late.slice(0, 2)) {
          const line = taskLine(t, days, { name: m.name, gender: m.gender, partner: partner?.name ?? '', partnerGender: partner?.gender ?? 'f', level: m.nagLevel, recent: s.recent[m.id], overrides: s.overrides, rand });
          cands.push({ to: m.id, kind: 'tasks', title: `${t.emoji ?? '⏰'} ${t.title} · ${days === 1 ? 'יום' : `${days} ימים`} באיחור`, body: line.text, url: `#/tasks?id=${t.id}`, tag: `task-${t.id}`, key: `late:${t.id}:${t.due}:${days}:${m.id}`, phraseId: line.id, auto: true, taskAct: { taskId: t.id, due: t.due } });
        }
      }
    }

    // --- shopping: items waiting too long (once a day, after 17:00) ---
    if (m.notify.shopping && l.minutes >= minutesOf('17:00')) {
      const key = `shopwait:${today}:${m.id}`;
      const limit = (hh.shopRemindHours || 48) * 3600000;
      const waiting = s.shop.filter(i => !i.bought && now - i.addedAt >= limit && i.requestedBy !== m.id && (!i.assignee || i.assignee === m.id));
      if (waiting.length && !s.sent.has(key)) {
        const names = waiting.slice(0, 4).map(i => `${i.emoji ?? ''}${i.name}`).join(', ');
        cands.push({ to: m.id, kind: 'shopping', title: 'עדיין ברשימת הקניות', body: `${waiting.length === 1 ? 'מחכה' : 'מחכים'} כבר ${Math.round(limit / 3600000)}+ שעות: ${names}${waiting.length > 4 ? '…' : ''}`, url: '#/shop', tag: 'shopwait', key, auto: true });
      }
    }

    // --- payments ---
    if (m.notify.payments && l.minutes >= minutesOf(m.remindAt)) {
      for (const e of s.expenses) {
        if (e.paid || !e.dueDate) continue;
        if (e.split.type === 'personal' && e.split.member !== m.id) continue;
        const d = diffDays(today, e.dueDate);
        const before = e.remindDays ?? 3;
        const stage = d === before ? 'before' : d === 0 ? 'today' : d === -1 ? 'late' : null;
        if (!stage) continue;
        const key = `pay:${e.id}:${e.dueDate}:${stage}:${m.id}`;
        if (s.sent.has(key)) continue;
        const body = stage === 'before' ? `${e.title}: ₪${e.amount} לתשלום בעוד ${d} ימים.` : stage === 'today' ? `${e.title}: ₪${e.amount} לתשלום היום.` : `${e.title} (₪${e.amount}) עדיין לא סומן כשולם.`;
        cands.push({ to: m.id, kind: 'payments', title: '💳 תשלום', body, url: '#/expenses', tag: `pay-${e.id}`, key, auto: true });
      }
    }

    // --- events (today, and the day before for birthdays / important dates) ---
    if (m.notify.events) {
      for (const ev of s.events) {
        if (ev.member && ev.member !== 'both' && ev.member !== m.id && ev.type !== 'birthday' && ev.type !== 'anniversary') continue;
        const occ = occurrenceOn(ev, today);
        const tomorrow = occurrenceOn(ev, addDays(today, 1));
        if (occ) {
          const at = ev.time ? minutesOf(ev.time) - (ev.remindMin ?? 60) : minutesOf(m.remindAt);
          const key = `ev:${ev.id}:${today}:${m.id}`;
          if (l.minutes >= at && !s.sent.has(key)) cands.push({ to: m.id, kind: 'events', title: `${ev.time ? ev.time + ' · ' : ''}${ev.title}`, body: ev.type === 'birthday' ? `היום יום ההולדת! 🎂` : ev.notes || 'היום ביומן המשותף', url: `#/calendar?day=${today}`, tag: `ev-${ev.id}`, key, auto: true });
        } else if (tomorrow && ['birthday', 'anniversary', 'family', 'pro', 'vacation'].includes(ev.type) && l.minutes >= minutesOf('19:00')) {
          const key = `ev1:${ev.id}:${today}:${m.id}`;
          if (!s.sent.has(key)) cands.push({ to: m.id, kind: 'events', title: `מחר: ${ev.title}`, body: ev.type === 'birthday' ? 'מחר יום הולדת. יש מתנה? 🎁' : ev.time ? `מחר ב-${ev.time}` : 'מחר ביומן המשותף', url: `#/calendar?day=${addDays(today, 1)}`, tag: `ev-${ev.id}`, key, auto: true });
        }
      }
    }

    // --- expiry & warranty (morning) ---
    if (l.minutes >= minutesOf(m.remindAt)) {
      const exp = s.products.filter(p => p.expiry && p.qty > 0 && p.status !== 'out' && diffDays(today, p.expiry) <= 2 && diffDays(today, p.expiry) >= 0 && !s.sent.has(`exp:${p.id}:${p.expiry}:${m.id}`));
      if (exp.length && m.notify.shopping) {
        cands.push({ to: m.id, kind: 'shopping', title: 'עומד לפוג תוקף', body: exp.map(p => `${p.emoji ?? ''}${p.name} (${p.expiry === today ? 'היום' : diffDays(today, p.expiry!) === 1 ? 'מחר' : 'בעוד יומיים'})`).join(', '), url: '#/inventory?filter=expiring', tag: 'expiry', key: exp.map(p => `exp:${p.id}:${p.expiry}:${m.id}`).join('|'), auto: true });
      }
      for (const a of s.appliances) {
        if (!a.warrantyUntil) continue;
        const d = diffDays(today, a.warrantyUntil);
        const key = `war:${a.id}:${a.warrantyUntil}:${m.id}`;
        if (d >= 0 && d <= 30 && !s.sent.has(key)) cands.push({ to: m.id, kind: 'payments', title: 'אחריות מסתיימת', body: `האחריות על ${a.name} מסתיימת בעוד ${d} ימים.`, url: '#/maintenance', tag: `war-${a.id}`, key, auto: true });
      }
    }

    // limits: daily cap and a gap between automatic pushes
    let sentToday = s.sentToday[m.id] ?? 0;
    let last = s.lastAutoAt[m.id] ?? 0;
    for (const c of cands) {
      if (!prefAllows(m, c.kind)) continue;
      if (c.auto) {
        if (sentToday >= m.maxPerDay) break;
        if (now - last < MIN_GAP_MS) break;
        sentToday++;
        last = now;
      }
      res.out.push(c);
      if (c.auto) break; // one automatic push per member per tick; the rest go out on the next ticks
    }
  }
  return res;
}

/** Does a (possibly repeating) event happen on `day`? */
export function occurrenceOn(ev: CalEvent, day: Day): boolean {
  if (day < ev.date) return false;
  const end = ev.endDate ?? ev.date;
  if (!ev.repeat || ev.repeat === 'none') return day >= ev.date && day <= end;
  if (ev.repeat === 'yearly') return day.slice(5) === ev.date.slice(5);
  if (ev.repeat === 'monthly') return day.slice(8) === ev.date.slice(8);
  if (ev.repeat === 'weekly') return diffDays(ev.date, day) % 7 === 0;
  return false;
}

/** The phrase shown for a manual nudge kind. */
export function nudgeText(kind: string, to: Member, from: Member, overrides: PhraseOverride[] = [], rand: () => number = Math.random): string {
  const c = pick(`nudge_${kind}`, { level: 5, role: 'G', overrides, rand });
  if (!c) return '';
  return render(c.t, { vars: { name: to.name, partner: from.name }, genders: { to: to.gender, P: from.gender } });
}
