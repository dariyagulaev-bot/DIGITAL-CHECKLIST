import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../components/Icon';
import { Avatar, Empty, Field, MemberChips, SectionTitle, Seg, Sheet, Stepper, Toggle, Top, DemoTag, PhotoView } from '../components/ui';
import { useHome } from '../data/hooks';
import { addToShop, endTrip, setBought, startTrip } from '../data/actions';
import { del, mutate, newId, patch, put, useKind } from '../data/store';
import { pickPhoto } from '../lib/image';
import { listen, splitSpoken, voiceSupported } from '../lib/voice';
import { ago, g, money, relDay } from '../lib/format';
import { INV_CATS, normName } from '../../shared/catalog';
import type { ShopItem, ShopList, ShopTrip, Product } from '../../shared/types';
import { go, toast, type Route } from '../router';

export function Shop({ route }: { route: Route }) {
  const { me, partner, members, now, today } = useHome();
  const items = useKind('shop');
  const trips = useKind('trip');
  const products = useKind('product');
  const lists = useKind('list');
  const [edit, setEdit] = useState<ShopItem | null>(null);
  const [ending, setEnding] = useState<ShopTrip | null>(null);
  const [tab, setTab] = useState<'list' | 'lists' | 'history'>('list');

  const openTrips = trips.filter(t => !t.endedAt && now - t.startedAt < 6 * 3600000);
  const myTrip = openTrips.find(t => t.by === me.id);
  const partnerTrip = openTrips.find(t => t.by !== me.id);
  const shopper = members.find(m => m.id === partnerTrip?.by);
  const storeMode = !!myTrip || route.q.get('mode') === 'store';

  const open = items.filter(i => !i.bought);
  const boughtNow = items.filter(i => i.bought && (myTrip ? i.tripId === myTrip.id : (i.boughtAt ?? 0) > now - 12 * 3600000)).sort((a, b) => (b.boughtAt ?? 0) - (a.boughtAt ?? 0));
  const estimate = open.reduce((a, i) => a + (i.price ?? 0) * (i.qty || 1), 0);
  const grouped = INV_CATS.map(c => ({ c, list: open.filter(i => (i.aisle || 'other') === c.id).sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent) || a.addedAt - b.addedAt) })).filter(x => x.list.length);
  const suggestions = useSuggestions(products, open);

  return (
    <div className={`stack ${storeMode ? 'store-mode' : ''}`}>
      <Top title="רשימת קניות" sub={`${open.length} מוצרים${estimate ? ` · כ-${money(estimate)}` : ''}`}>
        <a className="icon-btn" href="#/inventory" aria-label="מלאי"><Icon name="box" size={20} /></a>
      </Top>

      {partnerTrip && (
        <div className="banner live">
          <span className="pulse" />
          <span className="grow"><b>{shopper?.name}</b> {g(shopper, 'נמצאת', 'נמצא')} עכשיו בסופר. מה שיתווסף לרשימה יגיע {g(shopper, 'אליה', 'אליו')} מיד.</span>
        </div>
      )}
      {myTrip ? (
        <div className="banner live">
          <span className="pulse" />
          <span className="grow">מצב סופר · {boughtNow.length} בעגלה, {open.length} נשארו</span>
          <button className="btn sm primary" onClick={() => setEnding(myTrip)}>סיום קנייה</button>
        </div>
      ) : (
        <button className="btn block soft" onClick={() => { void startTrip(); toast(partner ? `מצב סופר פעיל. ${partner.name} ${g(partner, 'קיבלה', 'קיבל')} הודעה` : 'מצב סופר פעיל'); }}><Icon name="store" size={19} /> אני בסופר</button>
      )}

      {!storeMode && <Seg value={tab} onChange={setTab} options={[{ v: 'list', label: 'הרשימה' }, { v: 'lists', label: 'רשימות קבועות' }, { v: 'history', label: 'היסטוריה' }]} />}

      {tab === 'list' || storeMode ? (
        <>
          <AddBar autoFocus={route.q.get('add') === '1'} products={products} />
          {!storeMode && suggestions.length > 0 && (
            <div>
              <div className="label" style={{ margin: '4px 4px 6px' }}>אולי צריך גם</div>
              <div className="chips">{suggestions.map(p => <button key={p.id} className="chip" onClick={() => addToShop({ name: p.name, productId: p.id })}>{p.emoji} {p.name} +</button>)}</div>
            </div>
          )}
          {grouped.length === 0 && <div className="card"><Empty emoji="🧺" title="הרשימה ריקה">מוסיפים כאן, או מסמנים ״נגמר״ במלאי ומוצר נכנס לבד.</Empty></div>}
          {grouped.map(({ c, list }) => (
            <section key={c.id}>
              <SectionTitle title={`${c.emoji} ${c.name}`} />
              <div className="card pad0 list">
                {list.map(i => <Item key={i.id} i={i} tripId={myTrip?.id} fresh={!!myTrip && i.addedAt > myTrip.startedAt && i.requestedBy !== me.id} onEdit={() => setEdit(i)} />)}
              </div>
            </section>
          ))}
          {boughtNow.length > 0 && (
            <section>
              <SectionTitle title={`נקנה · ${boughtNow.length}`} />
              <div className="card pad0 list">{boughtNow.map(i => <Item key={i.id} i={i} onEdit={() => setEdit(i)} />)}</div>
            </section>
          )}
        </>
      ) : tab === 'lists' ? <SavedLists lists={lists} open={open} /> : <History trips={trips} items={items} />}

      <EditItem item={edit} onClose={() => setEdit(null)} />
      <EndTrip trip={ending} bought={boughtNow} onClose={() => setEnding(null)} />
      <p className="muted tiny center">{today && `עודכן ${ago(now, now)}`}</p>
    </div>
  );
}

function useSuggestions(products: Product[], open: ShopItem[]): Product[] {
  return useMemo(() => {
    const onList = new Set(open.map(i => i.productId ?? i.key));
    const now = Date.now();
    return products.filter(p => {
      if (onList.has(p.id) || onList.has(normName(p.name))) return false;
      if (p.always && (p.status === 'low' || p.status === 'out')) return true;
      const h = p.outHistory ?? [];
      if (h.length < 3) return false;
      const gaps = h.slice(1).map((t, i) => t - h[i]);
      const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      const since = now - Math.max(h[h.length - 1], p.lastBought ?? 0);
      return since > avg * 0.85;
    }).slice(0, 8);
  }, [products, open]);
}

function Item({ i, onEdit, tripId, fresh }: { i: ShopItem; onEdit: () => void; tripId?: string; fresh?: boolean }) {
  const { members, now } = useHome();
  const by = members.find(m => m.id === i.requestedBy);
  const boughtBy = members.find(m => m.id === i.boughtBy);
  const assignee = members.find(m => m.id === i.assignee);
  return (
    <div className={`shop-item ${i.bought ? 'bought' : ''} ${fresh ? 'fresh' : ''}`}>
      <button className={`check ${i.bought ? 'on' : ''}`} onClick={() => setBought(i, !i.bought, tripId)} aria-label="נקנה"><Icon name="check" size={16} stroke={2.6} /></button>
      <button className="grow" style={{ border: 0, background: 'none', textAlign: 'right', padding: 0, minWidth: 0 }} onClick={onEdit}>
        <div className="name">{i.emoji ? `${i.emoji} ` : ''}{i.name}{i.qty > 1 ? <b className="num"> ×{i.qty}</b> : null}{i.urgent && !i.bought ? ' ⚡' : ''} <DemoTag show={i.demo} /></div>
        <div className="tiny muted ellipsis">
          {[i.brand, i.note, i.bought ? `נקנה ע״י ${boughtBy?.name ?? ''}` : `${by?.name ?? ''} ${ago(i.addedAt, now)}`, assignee && !i.bought ? `→ ${assignee.name}` : ''].filter(Boolean).join(' · ')}
        </div>
      </button>
      {i.photo && <Icon name="camera" size={16} className="muted" />}
      {by && !i.bought && <Avatar m={by} size="xs" />}
    </div>
  );
}

function AddBar({ products, autoFocus }: { products: Product[]; autoFocus?: boolean }) {
  const [text, setText] = useState('');
  const [qty, setQty] = useState(1);
  const [urgent, setUrgent] = useState(false);
  const n = normName(text);
  const matches = n ? products.filter(p => normName(p.name).includes(n)).slice(0, 6) : [];
  const add = async (name = text, productId?: string) => {
    if (!name.trim()) return;
    await addToShop({ name: name.trim(), qty, urgent, productId });
    setText(''); setQty(1); setUrgent(false);
  };
  return (
    <div>
      <form className="addbar" onSubmit={e => { e.preventDefault(); void add(); }}>
        <input autoFocus={autoFocus} placeholder="מה להוסיף? (למשל: חלב)" value={text} onChange={e => setText(e.target.value)} enterKeyHint="done" />
        {text && <Stepper value={qty} min={1} onChange={setQty} />}
        <button type="button" className={`icon-btn sm ${urgent ? '' : 'flat'}`} style={urgent ? { background: 'var(--warn-soft)', color: 'var(--warn)' } : undefined} onClick={() => setUrgent(!urgent)} aria-label="דחוף"><Icon name="bolt" size={18} /></button>
        {voiceSupported() && !text && (
          <button type="button" className="icon-btn sm flat" aria-label="הוספה בקול" onClick={async () => {
            try {
              const spoken = await listen();
              if (!spoken) return;
              for (const it of splitSpoken(spoken)) await addToShop({ name: it.name, qty: it.qty }, true);
              toast(`נוסף: ${spoken}`);
            } catch (e) { toast((e as Error).message); }
          }}><Icon name="mic" size={18} /></button>
        )}
        <button type="submit" className="btn primary sm" disabled={!text.trim()}>הוספה</button>
      </form>
      {matches.length > 0 && (
        <div className="suggest">{matches.map(p => <button key={p.id} className="chip" onClick={() => add(p.name, p.id)}>{p.emoji} {p.name}{p.brand ? ` · ${p.brand}` : ''}</button>)}</div>
      )}
    </div>
  );
}

function EditItem({ item, onClose }: { item: ShopItem | null; onClose: () => void }) {
  const { members } = useHome();
  const [d, setD] = useState<ShopItem | null>(item);
  useEffect(() => setD(item), [item]);
  if (!item || !d) return null;
  const set = (p: Partial<ShopItem>) => setD({ ...d, ...p });
  const save = async () => {
    const { id, ...rest } = d;
    await patch('shop', id, { ...rest, key: normName(d.name) });
    onClose();
  };
  return (
    <Sheet open onClose={onClose} title="פרטי מוצר ברשימה">
      <div className="stack">
        <div className="row"><input className="input" style={{ width: 64, textAlign: 'center' }} value={d.emoji ?? ''} onChange={e => set({ emoji: e.target.value.slice(0, 4) })} /><input className="input grow" value={d.name} onChange={e => set({ name: e.target.value })} /></div>
        <div className="row between"><span>כמות</span><Stepper value={d.qty} min={1} onChange={qty => set({ qty })} /></div>
        <div className="grid2">
          <Field label="מותג מועדף"><input className="input" value={d.brand ?? ''} onChange={e => set({ brand: e.target.value })} /></Field>
          <Field label="מחיר משוער ליחידה"><input className="input" type="number" inputMode="decimal" value={d.price ?? ''} onChange={e => set({ price: e.target.value ? Number(e.target.value) : undefined })} /></Field>
        </div>
        <Field label="הערה"><input className="input" placeholder="רק אם יש מבצע / לקנות שניים" value={d.note ?? ''} onChange={e => set({ note: e.target.value })} /></Field>
        <Field label="מחלקה בסופר">
          <select className="select" value={d.aisle} onChange={e => set({ aisle: e.target.value })}>{INV_CATS.map(c => <option key={c.id} value={c.id}>{c.emoji} {c.name}</option>)}</select>
        </Field>
        <Field label="מי קונה?"><MemberChips members={members} value={d.assignee ?? ''} onChange={v => set({ assignee: v === d.assignee ? undefined : v })} /></Field>
        <Toggle label="⚡ דחוף" checked={!!d.urgent} onChange={urgent => set({ urgent })} />
        <div className="row">
          <button className="btn soft sm" onClick={async () => { const ph = await pickPhoto({ camera: true, maxSide: 700 }); if (ph) { const id = newId('ph'); await put('photo', id, { data: ph, at: Date.now() }); set({ photo: id }); } }}><Icon name="camera" size={16} /> תמונה של המוצר המדויק</button>
        </div>
        <PhotoView id={d.photo} />
        <button className="btn primary block" onClick={save}>שמירה</button>
        <button className="btn danger block" onClick={async () => { const undo = await del('shop', item.id); toast('הוסר מהרשימה', { label: 'ביטול', run: () => { void undo(); } }); onClose(); }}>הסרה מהרשימה</button>
      </div>
    </Sheet>
  );
}

function EndTrip({ trip, bought, onClose }: { trip: ShopTrip | null; bought: ShopItem[]; onClose: () => void }) {
  const est = bought.reduce((a, i) => a + (i.price ?? 0) * (i.qty || 1), 0);
  const [total, setTotal] = useState('');
  const [receipt, setReceipt] = useState<string | undefined>();
  const [expense, setExpense] = useState(true);
  if (!trip) return null;
  return (
    <Sheet open onClose={onClose} title="סיום קנייה">
      <div className="stack">
        <p className="muted" style={{ margin: 0 }}>{bought.length} מוצרים נקנו. המלאי מתעדכן לפי מה שסומן.</p>
        <Field label="סכום בפועל (₪)" hint={est ? `הערכה לפי מחירים משוערים: ${money(est)}` : undefined}>
          <input className="input big" type="number" inputMode="decimal" placeholder={est ? String(Math.round(est)) : '0'} value={total} onChange={e => setTotal(e.target.value)} />
        </Field>
        <button className="btn soft" onClick={async () => { const ph = await pickPhoto({ camera: true, maxSide: 1400 }); if (ph) { const id = newId('ph'); await put('photo', id, { data: ph, at: Date.now() }); setReceipt(id); } }}><Icon name="receipt" size={18} /> {receipt ? 'הקבלה צורפה ✓' : 'צילום קבלה'}</button>
        <Toggle label="להוסיף להוצאות הבית (קניות בסופר, חלוקה שווה)" checked={expense} onChange={setExpense} />
        <button className="btn primary block" onClick={async () => { await endTrip(trip, total ? Number(total) : undefined, receipt, expense); onClose(); }}>סיום</button>
      </div>
    </Sheet>
  );
}

function SavedLists({ lists, open }: { lists: ShopList[]; open: ShopItem[] }) {
  const [name, setName] = useState('');
  return (
    <div className="stack">
      <div className="card stack s">
        <div className="label">שמירת הרשימה הנוכחית ({open.length} מוצרים)</div>
        <div className="addbar">
          <input placeholder="שם, למשל: קניות שבועיות" value={name} onChange={e => setName(e.target.value)} />
          <button className="btn primary sm" disabled={!name.trim() || !open.length} onClick={async () => {
            await put('list', newId('l'), { name: name.trim(), items: open.map(i => ({ name: i.name, qty: i.qty, productId: i.productId, aisle: i.aisle, emoji: i.emoji })), createdAt: Date.now() });
            setName(''); toast('הרשימה נשמרה');
          }}>שמירה</button>
        </div>
      </div>
      {lists.length === 0 && <Empty emoji="📋" title="אין רשימות קבועות">שומרים פעם אחת, ומוסיפים הכול בלחיצה.</Empty>}
      {lists.map(l => (
        <div key={l.id} className="card stack s">
          <div className="row between"><b>{l.name}</b><span className="muted small">{l.items.length} מוצרים</span></div>
          <div className="small muted">{l.items.map(i => `${i.emoji ?? ''}${i.name}`).join(' · ')}</div>
          <div className="row">
            <button className="btn primary sm" onClick={async () => { for (const i of l.items) await addToShop({ name: i.name, qty: i.qty, productId: i.productId, aisle: i.aisle, emoji: i.emoji }, true); toast('הרשימה נוספה'); go('shop'); }}>הוספה לקניות</button>
            <button className="btn ghost sm" onClick={async () => { if (confirm('למחוק את הרשימה?')) await del('list', l.id); }}>מחיקה</button>
          </div>
        </div>
      ))}
    </div>
  );
}

function History({ trips, items }: { trips: ShopTrip[]; items: ShopItem[] }) {
  const { members, today } = useHome();
  const done = trips.filter(t => t.endedAt).sort((a, b) => b.startedAt - a.startedAt);
  const loose = items.filter(i => i.bought && !i.tripId).sort((a, b) => (b.boughtAt ?? 0) - (a.boughtAt ?? 0)).slice(0, 30);
  const day = (ts: number) => new Date(ts).toLocaleDateString('en-CA');
  return (
    <div className="stack">
      {done.length === 0 && loose.length === 0 && <Empty emoji="🧾" title="עוד אין היסטוריה" />}
      {done.map(t => {
        const by = members.find(m => m.id === t.by);
        return (
          <div key={t.id} className="card stack s">
            <div className="row"><Avatar m={by} size="sm" /><b className="grow">{by?.name} · {relDay(day(t.startedAt), today)}</b>{t.total ? <b className="num">{money(t.total)}</b> : null}</div>
            {t.items?.length ? <div className="small muted">{t.items.map(i => `${i.name}${i.qty > 1 ? ` ×${i.qty}` : ''}`).join(' · ')}</div> : null}
            <PhotoView id={t.receipt} />
          </div>
        );
      })}
      {loose.length > 0 && (
        <div className="card pad0 list">
          {loose.map(i => <div key={i.id} className="li"><span>{i.emoji ?? '🛒'}</span><span className="grow">{i.name}</span><span className="s">{members.find(m => m.id === i.boughtBy)?.name} · {relDay(day(i.boughtAt ?? 0), today)}</span></div>)}
        </div>
      )}
      {loose.length > 0 && <button className="btn ghost sm" onClick={async () => { await mutate(items.filter(i => i.bought && (i.boughtAt ?? 0) < Date.now() - 30 * 86400000).map(i => ({ kind: 'shop' as const, id: i.id, type: 'del' as const }))); toast('נוקה'); }}>ניקוי מוצרים שנקנו לפני יותר מחודש</button>}
    </div>
  );
}
