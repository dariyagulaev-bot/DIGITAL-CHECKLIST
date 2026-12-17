import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { Avatar, Empty, Field, MemberChips, SectionTitle, Seg, Sheet, Toggle, Top, DemoTag, PhotoView } from '../components/ui';
import { useHome } from '../data/hooks';
import { del, newId, patch, put, useKind } from '../data/store';
import { pickPhoto } from '../lib/image';
import { MONTHS, money, relDay } from '../lib/format';
import { EXPENSE_CATS, expenseCat } from '../../shared/catalog';
import { addMonths, monthStartOf } from '../../shared/dates';
import type { Expense, Member, MemberId } from '../../shared/types';
import { toast, type Route } from '../router';

export function shareOf(e: Expense, members: Member[]): Record<MemberId, number> {
  if (e.split.type === 'personal') return { [e.split.member]: e.amount };
  if (e.split.type === 'custom') {
    const shares = e.split.shares;
    const total = Object.values(shares).reduce((a, b) => a + b, 0) || 1;
    return Object.fromEntries(members.map(m => [m.id, (e.amount * (shares[m.id] ?? 0)) / total]));
  }
  return Object.fromEntries(members.map(m => [m.id, e.amount / members.length]));
}

/** Who owes whom, from paid expenses. Positive = the household owes this member. */
export function balances(expenses: Expense[], members: Member[]): Record<MemberId, number> {
  const b: Record<MemberId, number> = Object.fromEntries(members.map(m => [m.id, 0]));
  for (const e of expenses) {
    if (!e.paid || !e.paidBy || e.category === 'settle') continue;
    b[e.paidBy] = (b[e.paidBy] ?? 0) + e.amount;
    for (const [id, s] of Object.entries(shareOf(e, members))) b[id] = (b[id] ?? 0) - s;
  }
  for (const e of expenses.filter(x => x.category === 'settle' && x.paidBy && x.split.type === 'personal')) {
    b[e.paidBy!] += e.amount;
    if (e.split.type === 'personal') b[e.split.member] -= e.amount;
  }
  return b;
}

export function Expenses({ route }: { route: Route }) {
  const { today, members, household } = useHome();
  const all = useKind('expense');
  const [month, setMonth] = useState(monthStartOf(today));
  const [edit, setEdit] = useState<Partial<Expense> | null>(route.q.get('add') ? { date: today } : null);
  const inMonth = (e: Expense, m: string) => e.date.slice(0, 7) === m.slice(0, 7) && e.category !== 'settle';
  const cur = all.filter(e => inMonth(e, month));
  const prev = all.filter(e => inMonth(e, addMonths(month, -1)));
  const total = cur.reduce((a, e) => a + e.amount, 0);
  const prevTotal = prev.reduce((a, e) => a + e.amount, 0);
  const unpaid = all.filter(e => !e.paid).sort((a, b) => (a.dueDate ?? a.date).localeCompare(b.dueDate ?? b.date));
  const byCat = EXPENSE_CATS.map(c => ({ c, sum: cur.filter(e => e.category === c.id).reduce((a, e) => a + e.amount, 0) })).filter(x => x.sum > 0).sort((a, b) => b.sum - a.sum);
  const bal = balances(all, members);
  const owed = members.length === 2 ? (() => { const [x, y] = members; const v = bal[x.id]; return v > 1 ? { from: y, to: x, amt: v } : v < -1 ? { from: x, to: y, amt: -v } : null; })() : null;
  const budget = household.monthlyBudget;
  const expected = all.filter(e => e.recurringMonthly && inMonth(e, addMonths(month, -1)) && !cur.some(c => c.title === e.title)).reduce((a, e) => a + e.amount, 0);

  return (
    <div className="stack">
      <Top title="הוצאות" back="#/more">
        <button className="icon-btn" onClick={() => setEdit({ date: today })} aria-label="הוצאה חדשה"><Icon name="plus" size={20} /></button>
      </Top>
      <div className="row between">
        <button className="icon-btn flat sm" onClick={() => setMonth(addMonths(month, -1))}><Icon name="back" size={18} /></button>
        <b className="display" style={{ fontSize: 20 }}>{MONTHS[Number(month.slice(5, 7)) - 1]} {month.slice(0, 4)}</b>
        <button className="icon-btn flat sm" style={{ transform: 'scaleX(-1)' }} onClick={() => setMonth(addMonths(month, 1))}><Icon name="back" size={18} /></button>
      </div>
      <div className="card stack s">
        <div className="row between"><span className="muted small">סה״כ החודש</span>{prevTotal > 0 && <span className={`pill ${total > prevTotal ? 'late' : 'ok'}`}>{total > prevTotal ? '▲' : '▼'} {money(Math.abs(total - prevTotal))} מהחודש הקודם</span>}</div>
        <div className="display num" style={{ fontSize: 40, lineHeight: 1 }}>{money(total)}</div>
        {budget ? <><div className="progress"><i style={{ width: `${Math.min(100, (total / budget) * 100)}%`, background: total > budget ? 'var(--late)' : undefined }} /></div><div className="small muted">תקציב {money(budget)} · {total > budget ? `חריגה של ${money(total - budget)}` : `נשארו ${money(budget - total)}`}{expected ? ` · צפויות עוד ${money(expected)}` : ''}</div></> : <a className="small" href="#/settings">הגדרת תקציב חודשי</a>}
      </div>
      {owed && (
        <div className="banner">
          <Avatar m={owed.from} size="sm" /><span className="grow small"><b>{owed.from.name}</b> {owed.from.gender === 'f' ? 'חייבת' : 'חייב'} ל{owed.to.name} <b className="num">{money(owed.amt)}</b> (לפי מי ששילם מה)</span>
          <button className="btn sm" onClick={async () => { if (!confirm(`לרשום ש${owed.from.name} ${owed.from.gender === 'f' ? 'העבירה' : 'העביר'} ${money(owed.amt)}?`)) return; await put('expense', newId('e'), { title: 'התחשבנות', amount: Math.round(owed.amt), category: 'settle', date: today, paidBy: owed.from.id, split: { type: 'personal', member: owed.to.id }, paid: true, createdAt: Date.now() }); toast('ההתחשבנות נרשמה'); }}>סגירת חשבון</button>
        </div>
      )}
      {byCat.length > 0 && (
        <div className="card stack s">
          {byCat.map(({ c, sum }) => (
            <div key={c.id}>
              <div className="row between small"><span>{c.emoji} {c.name}</span><b className="num">{money(sum)}</b></div>
              <div className="progress" style={{ height: 6 }}><i style={{ width: `${(sum / total) * 100}%`, background: 'var(--daria)' }} /></div>
            </div>
          ))}
        </div>
      )}
      {unpaid.length > 0 && (
        <>
          <SectionTitle title={`לא שולמו · ${unpaid.length}`} />
          <div className="card pad0 list">{unpaid.map(e => <Row key={e.id} e={e} onEdit={() => setEdit(e)} />)}</div>
        </>
      )}
      <SectionTitle title="כל ההוצאות החודש" />
      <div className="card pad0 list">
        {cur.length ? [...cur].sort((a, b) => b.date.localeCompare(a.date)).map(e => <Row key={e.id} e={e} onEdit={() => setEdit(e)} />) : <Empty emoji="💳" title="אין הוצאות החודש" />}
      </div>
      <Editor value={edit} onClose={() => setEdit(null)} />
    </div>
  );
}

function Row({ e, onEdit }: { e: Expense; onEdit: () => void }) {
  const { members, today } = useHome();
  const by = members.find(m => m.id === e.paidBy);
  const late = !e.paid && e.dueDate && e.dueDate < today;
  return (
    <div className="li">
      <button className={`check ${e.paid ? 'on' : ''}`} onClick={async () => {
        await patch('expense', e.id, { paid: !e.paid });
        if (!e.paid && e.recurringMonthly && e.dueDate) {
          await put('expense', newId('e'), { ...e, id: undefined, paid: false, date: addMonths(e.date, 1), dueDate: addMonths(e.dueDate, 1), receipt: undefined, remindedFor: undefined, createdAt: Date.now() } as Partial<Expense>);
          toast('שולם ✓ · נוצר התשלום של החודש הבא');
        }
      }} aria-label="שולם"><Icon name="check" size={16} stroke={2.6} /></button>
      <button className="grow" style={{ border: 0, background: 'none', padding: 0, textAlign: 'right' }} onClick={onEdit}>
        <div className="t">{expenseCat(e.category).emoji} {e.title} <DemoTag show={e.demo} /></div>
        <div className="s">{[relDay(e.date, today), e.dueDate && !e.paid ? `${late ? 'באיחור · ' : ''}לתשלום ${relDay(e.dueDate, today)}` : null, by ? `${by.gender === 'f' ? 'שילמה' : 'שילם'} ${by.name}` : null, e.split.type === 'personal' ? 'אישי' : e.split.type === 'custom' ? 'חלוקה מותאמת' : 'חצי-חצי'].filter(Boolean).join(' · ')}</div>
      </button>
      <b className="num" style={{ color: late ? 'var(--late)' : undefined }}>{money(e.amount)}</b>
    </div>
  );
}

function Editor({ value, onClose }: { value: Partial<Expense> | null; onClose: () => void }) {
  const { members, me } = useHome();
  const [e, setE] = useState<Partial<Expense> | null>(value);
  useEffect(() => setE(value ? { category: 'groceries', split: { type: 'equal' }, paid: true, paidBy: me.id, remindDays: 3, ...value } : null), [value]);
  if (!value || !e) return null;
  const set = (p: Partial<Expense>) => setE({ ...e, ...p });
  const isNew = !value.id;
  const save = async () => {
    if (!e.title?.trim() || !e.amount) { toast('צריך שם וסכום'); return; }
    const data = { ...e, title: e.title.trim(), amount: Number(e.amount) };
    if (isNew) await put('expense', newId('e'), { ...data, createdAt: Date.now() });
    else { const { id, ...rest } = data; await patch('expense', id!, rest); }
    onClose();
  };
  const split = e.split ?? { type: 'equal' as const };
  return (
    <Sheet open onClose={onClose} title={isNew ? 'הוצאה חדשה' : 'עריכת הוצאה'}>
      <div className="stack">
        <input className="input big" placeholder="על מה?" value={e.title ?? ''} onChange={x => set({ title: x.target.value })} autoFocus={isNew} />
        <input className="input big num" type="number" inputMode="decimal" placeholder="סכום ₪" value={e.amount ?? ''} onChange={x => set({ amount: Number(x.target.value) })} />
        <div className="chips" style={{ flexWrap: 'wrap' }}>{EXPENSE_CATS.map(c => <button key={c.id} className={`chip ${e.category === c.id ? 'on' : ''}`} onClick={() => set({ category: c.id })}>{c.emoji} {c.name}</button>)}</div>
        <div className="grid2">
          <Field label="תאריך"><input className="input" type="date" value={e.date ?? ''} onChange={x => set({ date: x.target.value })} /></Field>
          <Field label="מועד תשלום"><input className="input" type="date" value={e.dueDate ?? ''} onChange={x => set({ dueDate: x.target.value || undefined })} /></Field>
        </div>
        <Toggle label="שולם" checked={!!e.paid} onChange={paid => set({ paid })} />
        <Field label="מי שילם?"><MemberChips members={members} value={e.paidBy ?? ''} onChange={paidBy => set({ paidBy })} /></Field>
        <Field label="חלוקה">
          <Seg value={split.type} onChange={t => set({ split: t === 'equal' ? { type: 'equal' } : t === 'personal' ? { type: 'personal', member: e.paidBy ?? me.id } : { type: 'custom', shares: Object.fromEntries(members.map(m => [m.id, 50])) } })} options={[{ v: 'equal', label: 'שווה' }, { v: 'custom', label: 'מותאמת' }, { v: 'personal', label: 'אישית' }]} />
        </Field>
        {split.type === 'custom' && members.map(m => (
          <div key={m.id} className="row between"><span>{m.name} %</span><input className="input" style={{ width: 90 }} type="number" value={split.shares[m.id] ?? 0} onChange={x => set({ split: { type: 'custom', shares: { ...split.shares, [m.id]: Number(x.target.value) } } })} /></div>
        ))}
        {split.type === 'personal' && <MemberChips members={members} value={split.member} onChange={member => set({ split: { type: 'personal', member } })} />}
        {!e.paid && <Field label="תזכורת לפני (ימים)"><input className="input" type="number" value={e.remindDays ?? 3} onChange={x => set({ remindDays: Number(x.target.value) })} /></Field>}
        <Toggle label="חוזרת כל חודש" hint="כשמסמנים ״שולם״ נוצר אוטומטית התשלום של החודש הבא" checked={!!e.recurringMonthly} onChange={recurringMonthly => set({ recurringMonthly })} />
        <Field label="הערות"><input className="input" value={e.notes ?? ''} onChange={x => set({ notes: x.target.value })} /></Field>
        <button className="btn soft sm" onClick={async () => { const ph = await pickPhoto({ camera: true, maxSide: 1400 }); if (ph) { const id = newId('ph'); await put('photo', id, { data: ph, at: Date.now() }); set({ receipt: id }); } }}><Icon name="receipt" size={16} /> {e.receipt ? 'החלפת קבלה' : 'צילום קבלה'}</button>
        <PhotoView id={e.receipt} />
        <button className="btn primary block" onClick={save}>שמירה</button>
        {!isNew && <button className="btn danger block" onClick={async () => { const undo = await del('expense', e.id!); toast('נמחק', { label: 'ביטול', run: () => { void undo(); } }); onClose(); }}>מחיקה</button>}
      </div>
    </Sheet>
  );
}

