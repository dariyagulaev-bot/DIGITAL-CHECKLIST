/** פעולות עסקיות שנוגעות בכמה רשומות. כל פעולה נשמרת ונרשמת ביומן כיחידה אחת. */
import { buildRenewal, FEE, type Pay, type Rec, type Renewal } from '../domain/calc';
import type { Table } from '../domain/schema';
import { addDays, today } from '../domain/dates';
import { r2 } from '../domain/money';
import { uid } from './crypto';
import type { Patch, Store } from './store';

export const DEFAULT_CATEGORIES = [
  { id: 'cat-management', name: 'דמי ניהול', icon: 'briefcase', color: '#257de0', isDefault: true, order: 1 },
  { id: 'cat-insurance', name: 'ביטוח מבנה', icon: 'shield', color: '#00b894', isDefault: true, expiry: true, order: 2 },
  { id: 'cat-arnona', name: 'ארנונה', icon: 'home', color: '#f2a600', isDefault: true, order: 3 },
  { id: 'cat-municipality', name: 'עירייה', icon: 'landmark', color: '#6a4ce2', isDefault: true, order: 4 },
];
/** מזהים קבועים: גם אם שני מכשירים אותחלו בנפרד, הקטגוריות לא יוכפלו. */
export function seedBasics(s: Store) {
  if (s.rows.has('settings/settings')) return;
  s.tx([['settings', 'settings', { systemName: 'חוזית', seeded: true }], ...DEFAULT_CATEGORIES.map(({ id, ...c }) => ['category', id, c] as [Table, string, Patch])], { silent: true });
}
export const categoriesFor = (s: Store, personId?: string) => s.list('category').filter(c => !c.personId || c.personId === personId).sort((a, b) => (a.order ?? 99) - (b.order ?? 99));

export const yesterday = () => addDays(today(), -1);
export function createPerson(s: Store, person: Patch, contract: Patch | null, charges?: { categoryId: string; amount?: number; freq?: string }[]): string {
  const id = uid(), tx: [Table, string, Patch][] = [['person', id, person]];
  if (contract) tx.push(['contract', uid(), { state: 'active', decision: 'unchecked', payDay: 10, ...contract, personId: id }]);
  const list = charges ?? categoriesFor(s).filter(c => c.isDefault && !c.hidden).map(c => ({ categoryId: c.id, amount: 0, freq: 'monthly' }));
  list.forEach((c, i) => tx.push(['charge', uid(), { personId: id, categoryId: c.categoryId, amount: c.amount ?? 0, freq: c.freq ?? 'monthly', settledUntil: contract?.settledUntil ?? null, order: i }]));
  s.tx(tx); return id;
}
const clean = (r: Rec, drop: string[]): Patch => Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'id' && !drop.includes(k)));
/** שכפול: הפרטים, החוזה הנוכחי והקטגוריות מועתקים; תשלומים, מסמכים והיסטוריה לא. */
export function duplicatePerson(s: Store, id: string, contract?: Rec): string {
  const p = s.get('person', id)!;
  const nid = uid(), tx: [Table, string, Patch][] = [['person', nid, { ...clean(p, ['archivedAt']), name: `${p.name} (עותק)` }]];
  if (contract) tx.push(['contract', uid(), { ...clean(contract, ['prevId', 'closedAt', 'decisionDate', 'reasons', 'proposed', 'proposedTerms', 'changes']), personId: nid, state: 'active', decision: 'unchecked', settledUntil: yesterday() }]);
  s.list('charge').filter(c => c.personId === id).forEach(c => tx.push(['charge', uid(), { ...clean(c, []), personId: nid, settledUntil: yesterday() }]));
  s.tx(tx); return nid;
}
export const archivePerson = (s: Store, id: string) => s.put('person', id, { archivedAt: today() }, { action: 'הועבר לארכיון' });
export const unarchivePerson = (s: Store, id: string) => s.put('person', id, { archivedAt: null }, { action: 'שוחזר מהארכיון' });
export function renewContract(s: Store, id: string, r: Renewal): string {
  const c = s.get('contract', id)!; if ((c.state ?? 'active') !== 'active') throw new Error('החוזה הזה כבר חודש או נסגר');
  const nid = uid(), { old, next } = buildRenewal(c, r, nid), { id: _, ...rest } = next;
  s.tx([['contract', id, old], ['contract', nid, rest]]); return nid;
}
export const closeContract = (s: Store, id: string, on: string) => { const c = s.get('contract', id)!; s.put('contract', id, { state: 'closed', closedAt: on < c.end ? on : c.end, decision: c.decision === 'renewed' ? c.decision : 'declined' }, { action: 'החוזה נסגר' }); };
export const reopenContract = (s: Store, id: string) => s.put('contract', id, { state: 'active', closedAt: null }, { action: 'החוזה נפתח מחדש' });
export function setPaid(s: Store, p: Pay, d: { paidDate?: string; paidAmount?: number; method?: string; ref?: string; notes?: string } = {}) {
  const ch = s.get('charge', p.chargeId);
  s.put('payment', p.id, { chargeId: p.chargeId, contractId: p.contractId, personId: p.personId, categoryId: p.categoryId, due: p.due, amount: r2(p.amount), status: 'paid', paidDate: d.paidDate ?? today(), paidAmount: d.paidAmount ?? r2(p.amount), method: d.method ?? p.rec?.method ?? ch?.method ?? '', ref: d.ref ?? p.rec?.ref, notes: d.notes ?? p.rec?.notes });
}
export const setPayStatus = (s: Store, p: Pay, status: 'open' | 'skipped') => s.put('payment', p.id, { chargeId: p.chargeId, contractId: p.contractId, personId: p.personId, categoryId: p.categoryId, due: p.due, amount: r2(p.amount), status, paidDate: null, paidAmount: null });
export const categoryName = (s: Store, id: string) => (id === FEE ? 'תשלום התקשרות' : s.get('category', id)?.name ?? 'קטגוריה שנמחקה');
export function removeCategory(s: Store, id: string) {
  const tx: [Table, string, Patch][] = [['category', id, { _del: true }]];
  s.list('charge').filter(c => c.categoryId === id).forEach(c => tx.push(['charge', c.id, { _del: true }]));
  s.list('category').filter(c => c.parentId === id).forEach(c => tx.push(['category', c.id, { parentId: null }]));
  s.tx(tx, { action: 'נמחק' }); return tx;
}
export function toggleTask(s: Store, t: Rec) { s.put('task', t.id, t.status === 'done' ? { status: 'open', doneAt: null } : { status: 'done', doneAt: today() }); }
export const handleAlert = (s: Store, key: string, on = true) => s.put('alert', key, { handled: on ? Date.now() : null });
export const snoozeAlert = (s: Store, key: string, to: string) => s.put('alert', key, { snooze: to });
