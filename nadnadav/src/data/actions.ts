import { mutate, newId, readKind, readOne, type Change } from './store';
import { getSession } from './session';
import { afterDone, firstDue, makeCompletion } from '../../shared/tasks';
import { emojiFor, guessCategory, normName } from '../../shared/catalog';
import { localNow } from '../../shared/dates';
import { nudgeText } from '../../shared/notify';
import type { Activity, Member, MemberId, Nudge, NudgeKind, Product, ShopItem, ShopTrip, Task, HomeRequest, Expense } from '../../shared/types';
import { quickReplyText, replyPatch } from '../../shared/nudges';
import { toast } from '../router';

/** Everyday actions. Each one is a single atomic change set (with an activity line) and can be undone. */

const me = () => getSession()?.me ?? '';
const gv = (m: Member | undefined, f: string, ma: string) => (m?.gender === 'f' ? f : ma);

async function meMember(): Promise<Member | undefined> {
  return readOne('member', me());
}

async function tzToday() {
  const h = (await readKind('household'))[0];
  const m = await meMember();
  return localNow(Date.now(), m?.tz || h?.tz || 'Asia/Jerusalem').day;
}

function activity(text: string, type: Activity['type'], ref?: Activity['ref'], category?: string): Change {
  const id = newId('a');
  return { kind: 'activity', id, type: 'put', data: { by: me(), at: Date.now(), type, text, ref, category } };
}

/** Runs the changes and shows a toast with "ביטול". */
async function run(changes: Change[], message?: string) {
  const undo = await mutate(changes);
  if (message) toast(message, { label: 'ביטול', run: () => { void undo(); } });
  return undo;
}

// ---------------- Inventory ----------------

export async function setStock(p: Product, status: Product['status']) {
  const m = await meMember();
  const changes: Change[] = [];
  const data: Partial<Product> = { status, updatedBy: me() };
  if (status === 'out') {
    data.qty = 0;
    data.outHistory = [...(p.outHistory ?? []), Date.now()].slice(-12);
  }
  changes.push({ kind: 'product', id: p.id, type: 'patch', data });
  if (status === 'out' || status === 'low') {
    const open = (await readKind('shop')).find(s => !s.bought && (s.productId === p.id || s.key === normName(p.name)));
    if (!open) changes.push(shopChange({ name: p.name, emoji: p.emoji, productId: p.id, aisle: p.category, qty: Math.max(1, (p.desiredQty || 1) - (status === 'out' ? 0 : p.qty)), brand: p.brand, price: p.price, unit: p.unit, urgent: status === 'out' && p.always }));
    changes.push(activity(status === 'out' ? `${gv(m, 'סימנה', 'סימן')} שנגמר ${p.name} ${p.emoji ?? ''}` : `${gv(m, 'סימנה', 'סימן')} ש${p.name} עומד להיגמר`, 'product', { kind: 'product', id: p.id }, p.category));
  }
  return run(changes, status === 'out' ? `${p.name} נכנס לרשימת הקניות` : status === 'low' ? `${p.name} סומן כעומד להיגמר` : undefined);
}

export async function changeQty(p: Product, delta: number) {
  const qty = Math.max(0, Math.round((p.qty + delta) * 100) / 100);
  const status: Product['status'] = qty <= 0 ? 'out' : qty < (p.desiredQty || 1) ? 'low' : 'ok';
  if (status === 'out' && p.status !== 'out') return setStock({ ...p, qty }, 'out');
  return mutate([{ kind: 'product', id: p.id, type: 'patch', data: { qty, status: p.status === 'bought' && status === 'ok' ? 'bought' : status, updatedBy: me() } }]);
}

// ---------------- Shopping ----------------

function shopChange(i: Partial<ShopItem> & { name: string }): Change {
  const id = newId('s');
  const item: Partial<ShopItem> = {
    requestedBy: me(),
    addedAt: Date.now(),
    ...i,
    name: i.name.trim(),
    key: normName(i.name),
    emoji: i.emoji ?? emojiFor(i.name),
    aisle: i.aisle ?? guessCategory(i.name),
    qty: i.qty ?? 1
  };
  return { kind: 'shop', id, type: 'create', data: item as Record<string, unknown> };
}

export async function addToShop(i: Partial<ShopItem> & { name: string }, quiet = false) {
  if (!i.name.trim()) return;
  const key = normName(i.name);
  const existing = (await readKind('shop')).find(s => !s.bought && s.key === key);
  if (existing) {
    const data: Partial<ShopItem> = {};
    if (i.urgent && !existing.urgent) data.urgent = true;
    if (i.qty && i.qty > existing.qty) data.qty = i.qty;
    if (i.note && !existing.note) data.note = i.note;
    if (Object.keys(data).length) await mutate([{ kind: 'shop', id: existing.id, type: 'patch', data }]);
    if (!quiet) toast(`${existing.name} כבר ברשימה${data.qty ? ` (עודכן ל-${data.qty})` : ''}`);
    return;
  }
  const products = await readKind('product');
  const p = i.productId ? products.find(x => x.id === i.productId) : products.find(x => normName(x.name) === key);
  const m = await meMember();
  const c = shopChange({ ...(p ? { productId: p.id, emoji: p.emoji, aisle: p.category, brand: p.brand, price: p.price, unit: p.unit } : {}), ...i });
  await run([c, activity(`${gv(m, 'הוסיפה', 'הוסיף')} ${i.name} לרשימת הקניות`, 'shop', { kind: 'shop', id: c.id })], quiet ? undefined : `${i.name} נוסף לרשימה`);
}

export async function setBought(item: ShopItem, bought: boolean, tripId?: string) {
  const changes: Change[] = [{ kind: 'shop', id: item.id, type: 'patch', data: bought ? { bought: true, boughtBy: me(), boughtAt: Date.now(), tripId } : { bought: false, boughtBy: undefined, boughtAt: undefined, tripId: undefined } }];
  if (item.productId) {
    const p = await readOne('product', item.productId);
    if (p) changes.push({ kind: 'product', id: p.id, type: 'patch', data: bought ? { status: 'bought', qty: Math.max(p.qty, 0) + (item.qty || 1), lastBought: Date.now() } : { status: 'out', qty: Math.max(0, p.qty - (item.qty || 1)) } });
  }
  return mutate(changes);
}

export async function startTrip() {
  const m = await meMember();
  const id = newId('t');
  await run([{ kind: 'trip', id, type: 'put', data: { by: me(), startedAt: Date.now() } }, activity(`${gv(m, 'יצאה', 'יצא')} לסופר 🛒`, 'trip', { kind: 'trip', id })]);
  return id;
}

export async function endTrip(trip: ShopTrip, total?: number, receipt?: string, addExpense = true) {
  const m = await meMember();
  const bought = (await readKind('shop')).filter(s => s.tripId === trip.id && s.bought);
  const changes: Change[] = [{ kind: 'trip', id: trip.id, type: 'patch', data: { endedAt: Date.now(), total, receipt, items: bought.map(b => ({ name: b.name, qty: b.qty })) } }];
  if (total && addExpense) {
    const today = await tzToday();
    changes.push({ kind: 'expense', id: newId('e'), type: 'put', data: { title: 'קניות בסופר', amount: total, category: 'groceries', date: today, paidBy: me(), split: { type: 'equal' }, paid: true, receipt, createdAt: Date.now() } as Partial<Expense> as Record<string, unknown> });
  }
  changes.push(activity(`${gv(m, 'ביצעה', 'ביצע')} קניות${bought.length ? ` (${bought.length} מוצרים)` : ''}${total ? ` ב-₪${Math.round(total)}` : ''}`, 'trip', { kind: 'trip', id: trip.id }));
  return run(changes, 'הקנייה נשמרה');
}

// ---------------- Tasks ----------------

export async function completeTask(t: Task, opts: { by?: MemberId; minutes?: number; photo?: string } = {}) {
  const by = opts.by ?? me();
  const today = await tzToday();
  const h = (await readKind('household'))[0];
  const now = Date.now();
  const members = await readKind('member');
  const doer = members.find(x => x.id === by);
  const c = makeCompletion(t, by, now, today, { minutes: opts.minutes, photo: opts.photo, weekStart: h?.weekStart ?? 0 });
  const changes: Change[] = [
    { kind: 'done', id: c.id, type: 'create', data: c as unknown as Record<string, unknown> },
    { kind: 'task', id: t.id, type: 'patch', data: afterDone(t, by, now, today) as Record<string, unknown> },
    activity(`${gv(doer, 'ביצעה', 'ביצע')} ${t.emoji ?? ''} ${t.title}${c.responsible && c.responsible !== by ? ` (במקום ${members.find(x => x.id === c.responsible)?.name ?? ''})` : ''}`, 'task', { kind: 'task', id: t.id }, t.category)
  ];
  if (t.requiresApproval) changes[1].data = { ...changes[1].data, status: 'pending_approval' };
  return run(changes, `${t.title} ✓${c.points ? ` · +${c.points} נק׳` : ''}`);
}

export async function saveTask(t: Partial<Task> & { title: string }, isNew: boolean) {
  const today = await tzToday();
  const m = await meMember();
  if (isNew) {
    const id = t.id ?? newId('k');
    const due = t.due ?? (t.recurrence?.type === 'once' ? undefined : firstDue(t.recurrence ?? { type: 'weekly', anchor: 'completion' }, today));
    const data: Partial<Task> = { reminders: true, status: 'open', importance: 2, effort: 2, durationMin: 15, category: 'other', assignee: me(), recurrence: { type: 'weekly', anchor: 'completion' }, ...t, id, due, createdAt: Date.now(), createdBy: me() };
    if (data.recurrence && ['monthly', 'quarterly', 'yearly'].includes(data.recurrence.type) && due) data.recurrence = { ...data.recurrence, dom: Number(due.slice(8, 10)) };
    await run([{ kind: 'task', id, type: 'put', data: data as Record<string, unknown> }, activity(`${gv(m, 'הוסיפה', 'הוסיף')} מטלה: ${t.title}`, 'task', { kind: 'task', id }, t.category)], 'המטלה נוספה');
    return id;
  }
  await run([{ kind: 'task', id: t.id!, type: 'patch', data: t as Record<string, unknown> }], 'נשמר');
  return t.id!;
}

export const taskPatch = (t: Task, data: Partial<Task>, message?: string) => run([{ kind: 'task', id: t.id, type: 'patch', data: data as Record<string, unknown> }], message);

export async function requestTransfer(t: Task, to: MemberId) {
  const m = await meMember();
  return run([
    { kind: 'task', id: t.id, type: 'patch', data: { status: 'transfer_requested', transferTo: to, statusBy: me() } },
    activity(`${gv(m, 'ביקשה', 'ביקש')} להעביר את ״${t.title}״`, 'task', { kind: 'task', id: t.id }, t.category)
  ], 'בקשת ההעברה נשלחה');
}

export async function answerTransfer(t: Task, accept: boolean) {
  const m = await meMember();
  const data: Partial<Task> = { status: 'open', transferTo: undefined, statusBy: undefined };
  if (accept && t.transferTo) data.assignee = t.transferTo;
  return run([
    { kind: 'task', id: t.id, type: 'patch', data: data as Record<string, unknown> },
    activity(accept ? `${gv(m, 'קיבלה', 'קיבל')} את ״${t.title}״` : `${gv(m, 'דחתה', 'דחה')} את בקשת ההעברה של ״${t.title}״`, 'task', { kind: 'task', id: t.id }, t.category)
  ], accept ? 'המטלה עברה אלייך' : 'הבקשה נדחתה');
}

export async function approveDone(id: string, approve: boolean) {
  const c = await readOne('done', id);
  if (!c) return;
  const changes: Change[] = approve ? [{ kind: 'done', id, type: 'patch', data: { approved: true } }] : [{ kind: 'done', id, type: 'del' }];
  const t = await readOne('task', c.taskId);
  if (t?.status === 'pending_approval') changes.push({ kind: 'task', id: t.id, type: 'patch', data: { status: 'open' } });
  return run(changes, approve ? 'אושר ✓' : 'הביצוע בוטל');
}

// ---------------- Nudges & requests ----------------

export interface NudgeDraft {
  to: MemberId;
  kind: NudgeKind;
  title?: string;
  text?: string;
  taskId?: string;
  productId?: string;
  sendAt?: number; // scheduled
  repeat?: { everyMin: number; max: number };
  phraseId?: string;
  category?: string;
}

/** Creates a nudge. The server pushes it (now / at sendAt / repeatedly), respecting the receiver's settings. */
export async function sendNudge(n: NudgeDraft): Promise<boolean> {
  const all = await readKind('nudge');
  const h = (await readKind('household'))[0];
  const lastHour = all.filter(x => x.from === me() && Date.now() - x.at < 3600000 && x.status !== 'canceled').length;
  if (lastHour >= (h?.nudgeLimitPerHour ?? 3)) { toast('מספיק נדנודים לשעה הקרובה 😅 נסו שוב אחר כך'); return false; }
  const members = await readKind('member');
  const to = members.find(m => m.id === n.to), from = members.find(m => m.id === me());
  const overrides = await readKind('phrase');
  let text = n.text?.trim() || (to && from ? nudgeText(n.kind, to, from, overrides) : '');
  if (!n.text) {
    if (n.taskId) { const t = await readOne('task', n.taskId); if (t) text = `${text} (${t.emoji ?? ''} ${t.title})`.replace('( ', '('); }
    if (n.productId) { const p = await readOne('product', n.productId); if (p) text = `${text} (${p.emoji ?? ''} ${p.name})`.replace('( ', '('); }
  }
  const id = newId('n');
  const scheduled = !!n.sendAt && n.sendAt > Date.now() + 30000;
  const data: Partial<Nudge> = {
    from: me(), to: n.to, kind: n.kind, title: n.title?.trim() || undefined, text, taskId: n.taskId, productId: n.productId, at: Date.now(),
    status: scheduled ? 'scheduled' : 'pending', sendAt: scheduled ? n.sendAt : undefined, repeat: n.repeat, phraseId: n.phraseId, category: n.category, sentCount: 0
  };
  await run([
    { kind: 'nudge', id, type: 'create', data: data as Record<string, unknown> },
    activity(scheduled ? `${gv(from, 'תזמנה', 'תזמן')} נדנוד ל${to?.name ?? ''} ⏰` : `${gv(from, 'נדנדה', 'נדנד')} ל${to?.name ?? ''} 👉`, 'nudge', { kind: 'nudge', id })
  ], scheduled ? `הנדנוד תוזמן ל${new Date(n.sendAt!).toLocaleString('he-IL', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : `🚀 הנדנוד שוגר ל${to?.name ?? ''}`);
  return true;
}

/** Quick (or free) reply from the receiver. "כבר ביצעתי" also completes the linked task. */
export async function replyNudge(n: Nudge, key: string, text?: string, plannedAt?: number) {
  const members = await readKind('member');
  const replier = members.find(m => m.id === n.to), sender = members.find(m => m.id === n.from);
  if (!replier || !sender) return;
  const body = text?.trim() || quickReplyText(key, replier, sender);
  if (key === 'done' && n.taskId) {
    const t = await readOne('task', n.taskId);
    if (t && !t.archived) await completeTask(t);
  }
  const p = replyPatch(n, key, body, Date.now());
  if (plannedAt) p.plannedAt = plannedAt;
  await run([{ kind: 'nudge', id: n.id, type: 'patch', data: p as Record<string, unknown> }], 'התשובה נשלחה');
}

export const cancelNudge = (n: Nudge) => run([{ kind: 'nudge', id: n.id, type: 'patch', data: { status: 'canceled', nextAt: undefined } }], 'הנדנוד בוטל');

/** The receiver saw nudges in the app. */
export async function markNudgesOpened(ids: string[]) {
  if (!ids.length) return;
  await mutate(ids.map(id => ({ kind: 'nudge' as const, id, type: 'patch' as const, data: { openedAt: Date.now(), openedVia: 'app' } })));
}

export async function sendRequest(to: MemberId, text: string) {
  const id = newId('r');
  return run([{ kind: 'request', id, type: 'create', data: { from: me(), to, text, status: 'sent', at: Date.now(), updatedAt: Date.now() } satisfies Omit<HomeRequest, 'id'> as unknown as Record<string, unknown> }], 'הבקשה נשלחה');
}

export const setRequestStatus = (r: HomeRequest, status: HomeRequest['status']) =>
  mutate([{ kind: 'request', id: r.id, type: 'patch', data: { status, updatedAt: Date.now() } }]);

export async function requestToTask(r: HomeRequest) {
  const id = await saveTask({ title: r.text, assignee: r.to, recurrence: { type: 'once', anchor: 'completion' }, due: await tzToday(), category: 'other' }, true);
  await mutate([{ kind: 'request', id: r.id, type: 'patch', data: { status: 'accepted', convertedTo: { kind: 'task', id }, updatedAt: Date.now() } }]);
}

export async function requestToShop(r: HomeRequest) {
  const name = r.text.replace(/^(תקנה|תקני|לקנות|תביא|תביאי)\s+/, '').replace(/\s+(בדרך הביתה|בבקשה)$/, '');
  await addToShop({ name, assignee: r.to });
  await mutate([{ kind: 'request', id: r.id, type: 'patch', data: { status: 'accepted', convertedTo: { kind: 'shop', id: name }, updatedAt: Date.now() } }]);
}

export { activity as activityChange, run as runChanges };
