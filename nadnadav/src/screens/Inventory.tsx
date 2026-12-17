import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../components/Icon';
import { Empty, Field, Sheet, Stepper, Toggle, Top, DemoTag, PhotoView } from '../components/ui';
import { useHome } from '../data/hooks';
import { addToShop, changeQty, setStock } from '../data/actions';
import { del, newId, patch, put, useKind } from '../data/store';
import { openSheet } from '../lib/bus';
import { pickPhoto } from '../lib/image';
import { scanBarcode, lookupBarcode, barcodeSupported } from '../lib/barcode';
import { relDay } from '../lib/format';
import { INV_CATS, catById, guessCategory, emojiFor, normName } from '../../shared/catalog';
import { diffDays } from '../../shared/dates';
import type { Product } from '../../shared/types';
import { toast, type Route } from '../router';

const STATUS: Record<Product['status'], { label: string; cls: string }> = {
  ok: { label: 'יש מספיק', cls: 'ok' },
  low: { label: 'עומד להיגמר', cls: 'warn' },
  out: { label: 'נגמר', cls: 'late' },
  bought: { label: 'נרכש', cls: 'ok' }
};

export function avgDaysBetweenOuts(p: Product): number | null {
  const h = p.outHistory ?? [];
  if (h.length < 3) return null;
  return Math.round((h[h.length - 1] - h[0]) / (h.length - 1) / 86400000);
}

export function Inventory({ route }: { route: Route }) {
  const products = useKind('product');
  const { today } = useHome();
  const [filter, setFilter] = useState(route.q.get('filter') ?? 'all');
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<Partial<Product> | null>(null);
  const focus = route.q.get('id');
  useEffect(() => { if (focus) { const p = products.find(x => x.id === focus); if (p) setEdit(p); } }, [focus, products.length]);

  const n = normName(q);
  const list = useMemo(() => products
    .filter(p => !n || normName(p.name).includes(n) || normName(p.brand ?? '').includes(n))
    .filter(p => {
      if (filter === 'all') return true;
      if (filter === 'missing') return p.status === 'out' || p.status === 'low';
      if (filter === 'expiring') return !!p.expiry && diffDays(today, p.expiry) <= 3;
      if (filter === 'fav') return p.favorite || p.always;
      return p.category === filter;
    })
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'he')), [products, n, filter, today]);

  const counts = { missing: products.filter(p => p.status === 'out' || p.status === 'low').length, expiring: products.filter(p => p.expiry && diffDays(today, p.expiry) <= 3).length };

  return (
    <div className="stack">
      <Top title="מלאי הבית" sub={`${products.length} מוצרים · ${counts.missing} חסרים`} back="#/more">
        <button className="icon-btn" aria-label="מוצר חדש" onClick={() => setEdit({ category: filter.length > 3 && INV_CATS.some(c => c.id === filter) ? filter : 'pantry', qty: 1, desiredQty: 1, status: 'ok' })}><Icon name="plus" size={20} /></button>
      </Top>
      <input className="input" placeholder="חיפוש מהיר…" value={q} onChange={e => setQ(e.target.value)} />
      <div className="chips">
        {[{ v: 'all', l: 'הכול' }, { v: 'missing', l: `חסרים${counts.missing ? ` · ${counts.missing}` : ''}` }, { v: 'expiring', l: `תוקף${counts.expiring ? ` · ${counts.expiring}` : ''}` }, { v: 'fav', l: '★ קבועים' }, ...INV_CATS.map(c => ({ v: c.id, l: `${c.emoji} ${c.name}` }))].map(c => (
          <button key={c.v} className={`chip ${filter === c.v ? 'on' : ''}`} onClick={() => setFilter(c.v)}>{c.l}</button>
        ))}
      </div>
      {list.length === 0 ? (
        <div className="card"><Empty emoji="📦" title={products.length ? 'אין מוצרים כאן' : 'המלאי ריק'}>{q ? <button className="btn sm" onClick={() => setEdit({ name: q, category: guessCategory(q), emoji: emojiFor(q), qty: 1, desiredQty: 1, status: 'ok' })}>הוספת ״{q}״</button> : 'מוסיפים מוצרים קבועים פעם אחת, ואז מסמנים ״נגמר״ בלחיצה.'}</Empty></div>
      ) : (
        <div className="pgrid">
          {list.map(p => <Card key={p.id} p={p} onEdit={() => setEdit(p)} />)}
        </div>
      )}
      <Editor value={edit} onClose={() => setEdit(null)} />
    </div>
  );
}

const rank = (p: Product) => (p.status === 'out' ? 0 : p.status === 'low' ? 1 : 2);

function Card({ p, onEdit }: { p: Product; onEdit: () => void }) {
  const { today } = useHome();
  const st = STATUS[p.status];
  const exp = p.expiry ? diffDays(today, p.expiry) : null;
  return (
    <div className={`pcard ${p.status === 'out' ? 'out' : p.status === 'low' ? 'low' : ''}`}>
      <button onClick={onEdit} style={{ border: 0, background: 'none', padding: 0, textAlign: 'right', display: 'grid', gap: 6 }}>
        <div className="row between">
          {p.photo ? <ProductPhoto id={p.photo} /> : <span className="pe">{p.emoji ?? catById(p.category).emoji}</span>}
          <span className={`pill ${st.cls}`}>{st.label}</span>
        </div>
        <div className="pn">{p.name} {p.always ? '★' : ''} <DemoTag show={p.demo} /></div>
        <div className="ps">{[p.brand, exp !== null ? (exp < 0 ? 'פג תוקף' : `תוקף ${relDay(p.expiry!, today)}`) : null].filter(Boolean).join(' · ') || catById(p.category).name}</div>
      </button>
      <div className="row between">
        <Stepper value={p.qty} onChange={v => changeQty(p, v - p.qty)} />
        <span className="tiny muted">מתוך {p.desiredQty}{p.unit ? ` ${p.unit}` : ''}</span>
      </div>
      {p.status === 'out' ? (
        <button className="out-btn" onClick={() => openSheet({ kind: 'nudge', productId: p.id })}>נגמר · לנדנד 👉</button>
      ) : (
        <div className="row s">
          <button className="out-btn grow" onClick={() => setStock(p, 'out')}>נגמר</button>
          {p.status !== 'low' && <button className="out-btn" style={{ padding: '0 10px' }} onClick={() => setStock(p, 'low')} aria-label="עומד להיגמר">⏳</button>}
        </div>
      )}
    </div>
  );
}

function ProductPhoto({ id }: { id: string }) {
  const [src, setSrc] = useState<string>();
  const photos = useKind('photo');
  useEffect(() => setSrc(photos.find(p => p.id === id)?.data), [photos, id]);
  return src ? <img className="pimg" src={src} alt="" /> : <span className="pe">📦</span>;
}

function Editor({ value, onClose }: { value: Partial<Product> | null; onClose: () => void }) {
  const [p, setP] = useState<Partial<Product> | null>(value);
  useEffect(() => setP(value), [value]);
  if (!value || !p) return null;
  const set = (x: Partial<Product>) => setP({ ...p, ...x });
  const isNew = !value.id;
  const freq = p.id ? avgDaysBetweenOuts(p as Product) : null;
  const save = async () => {
    if (!p.name?.trim()) { toast('צריך שם למוצר'); return; }
    const data = { ...p, name: p.name.trim(), qty: p.qty ?? 0, desiredQty: p.desiredQty ?? 1, status: p.status ?? 'ok' };
    if (isNew) await put('product', newId('p'), { ...data, createdAt: Date.now() });
    else { const { id, ...rest } = data; await patch('product', id!, rest); }
    toast(isNew ? 'המוצר נוסף למלאי' : 'נשמר');
    onClose();
  };
  return (
    <Sheet open onClose={onClose} title={isNew ? 'מוצר חדש' : p.name}>
      <div className="stack">
        {isNew && barcodeSupported() && (
          <button className="btn soft" onClick={async () => {
            try {
              const code = await scanBarcode();
              if (!code) return;
              set({ barcode: code });
              const info = await lookupBarcode(code);
              if (info) setP(x => ({ ...x!, barcode: code, name: x?.name || info.name, brand: x?.brand || info.brand, category: info.category ?? x?.category, emoji: x?.emoji ?? emojiFor(info.name) }));
              else toast('הברקוד נקלט. לא מצאנו פרטים, אפשר למלא ידנית.');
            } catch (e) { toast((e as Error).message); }
          }}><Icon name="barcode" size={18} /> סריקת ברקוד</button>
        )}
        <div className="row">
          <input className="input" style={{ width: 64, textAlign: 'center', fontSize: 22 }} value={p.emoji ?? ''} placeholder="🥚" onChange={e => set({ emoji: e.target.value.slice(0, 4) })} />
          <input className="input grow" autoFocus={isNew} placeholder="שם המוצר" value={p.name ?? ''} onChange={e => set({ name: e.target.value, ...(isNew && !p.emoji ? {} : {}) })} onBlur={() => isNew && p.name && set({ category: p.category && p.category !== 'pantry' ? p.category : guessCategory(p.name), emoji: p.emoji || emojiFor(p.name) })} />
        </div>
        {!isNew && (
          <div className="seg">
            {(['ok', 'low', 'out'] as const).map(s => <button key={s} className={p.status === s || (s === 'ok' && p.status === 'bought') ? 'on' : ''} onClick={async () => { set({ status: s }); await setStock(p as Product, s); }}>{STATUS[s].label}</button>)}
          </div>
        )}
        <Field label="קטגוריה"><select className="select" value={p.category} onChange={e => set({ category: e.target.value })}>{INV_CATS.map(c => <option key={c.id} value={c.id}>{c.emoji} {c.name}</option>)}</select></Field>
        <div className="grid2">
          <Field label="כמות קיימת"><Stepper value={p.qty ?? 0} onChange={qty => set({ qty })} /></Field>
          <Field label="כמות רצויה"><Stepper value={p.desiredQty ?? 1} min={1} onChange={desiredQty => set({ desiredQty })} /></Field>
          <Field label="יחידה"><input className="input" placeholder="יח׳ / ק״ג / ליטר" value={p.unit ?? ''} onChange={e => set({ unit: e.target.value })} /></Field>
          <Field label="מותג מועדף"><input className="input" value={p.brand ?? ''} onChange={e => set({ brand: e.target.value })} /></Field>
          <Field label="מחיר משוער (₪)"><input className="input" type="number" inputMode="decimal" value={p.price ?? ''} onChange={e => set({ price: e.target.value ? Number(e.target.value) : undefined })} /></Field>
          <Field label="חנות מועדפת"><input className="input" value={p.store ?? ''} onChange={e => set({ store: e.target.value })} /></Field>
          <Field label="תאריך תפוגה"><input className="input" type="date" value={p.expiry ?? ''} onChange={e => set({ expiry: e.target.value || undefined })} /></Field>
          <Field label="רכישה אחרונה"><input className="input" disabled value={p.lastBought ? new Date(p.lastBought).toLocaleDateString('he-IL') : '—'} /></Field>
        </div>
        <Field label="הערות"><input className="input" value={p.notes ?? ''} onChange={e => set({ notes: e.target.value })} /></Field>
        <Toggle label="★ תמיד צריך להיות בבית" hint="מוצר כזה מסומן דחוף ברשימה כשהוא נגמר" checked={!!p.always} onChange={always => set({ always })} />
        <Toggle label="מועדף" checked={!!p.favorite} onChange={favorite => set({ favorite })} />
        <button className="btn soft sm" onClick={async () => { const ph = await pickPhoto({ maxSide: 600 }); if (ph) { const id = newId('ph'); await put('photo', id, { data: ph, at: Date.now() }); set({ photo: id }); } }}><Icon name="camera" size={16} /> {p.photo ? 'החלפת תמונה' : 'תמונה'}</button>
        <PhotoView id={p.photo} />
        {freq && <div className="banner small">📈 נגמר בממוצע כל {freq} ימים ({p.outHistory?.length} פעמים)</div>}
        <button className="btn primary block" onClick={save}>{isNew ? 'הוספה למלאי' : 'שמירה'}</button>
        {!isNew && <button className="btn soft block" onClick={() => { void addToShop({ name: p.name!, productId: p.id }); onClose(); }}>הוספה לרשימת הקניות</button>}
        {!isNew && <button className="btn danger block" onClick={async () => { if (!confirm(`למחוק את ${p.name} מהמלאי?`)) return; const undo = await del('product', p.id!); toast('נמחק', { label: 'ביטול', run: () => { void undo(); } }); onClose(); }}>מחיקה</button>}
      </div>
    </Sheet>
  );
}
