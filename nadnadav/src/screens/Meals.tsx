import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { Avatar, Empty, Field, MemberChips, SectionTitle, Seg, Sheet, Top, DemoTag, PhotoView } from '../components/ui';
import { useHome } from '../data/hooks';
import { addToShop } from '../data/actions';
import { del, newId, patch, put, useKind } from '../data/store';
import { pickPhoto } from '../lib/image';
import { DAYS } from '../lib/format';
import { normName } from '../../shared/catalog';
import { addDays, diffDays, parseDay, weekStartOf } from '../../shared/dates';
import type { MealPlan, Product, Recipe } from '../../shared/types';
import { toast, type Route } from '../router';

const SLOTS: { v: MealPlan['slot']; label: string }[] = [{ v: 'lunch', label: 'צהריים' }, { v: 'dinner', label: 'ערב' }, { v: 'prep', label: 'הכנה מראש' }];

/** Which ingredients are at home, according to the inventory. */
export function stockCheck(r: Recipe, products: Product[]) {
  return r.ingredients.map(i => {
    const n = normName(i.name);
    const p = products.find(x => (i.productId && x.id === i.productId) || normName(x.name) === n || normName(x.name).includes(n) || n.includes(normName(x.name)));
    const have = !!p && p.status !== 'out' && p.qty > 0;
    return { ...i, product: p, have, known: !!p };
  });
}

export function Meals({ route }: { route: Route }) {
  const { today, weekStart, members } = useHome();
  const recipes = useKind('recipe');
  const plan = useKind('meal');
  const products = useKind('product');
  const [tab, setTab] = useState<'week' | 'recipes'>(route.q.get('recipe') ? 'recipes' : 'week');
  const [week, setWeek] = useState(weekStartOf(route.q.get('day') ?? today, weekStart));
  const [slot, setSlot] = useState<{ day: string; slot: MealPlan['slot'] } | null>(null);
  const [recipe, setRecipe] = useState<Partial<Recipe> | null>(null);
  const [view, setView] = useState<Recipe | null>(null);
  useEffect(() => { const id = route.q.get('recipe'); if (id) { const r = recipes.find(x => x.id === id); if (r) setView(r); } }, [route.q.get('recipe'), recipes.length]);
  const days = [...Array(7)].map((_, i) => addDays(week, i));
  const inWeek = plan.filter(p => p.day >= week && p.day <= addDays(week, 6));
  const weekMissing = inWeek.flatMap(p => { const r = recipes.find(x => x.id === p.recipeId); return r ? stockCheck(r, products).filter(i => !i.have) : []; });
  const uniqueMissing = [...new Map(weekMissing.map(i => [normName(i.name), i])).values()];
  const expiring = products.filter(p => p.expiry && diffDays(today, p.expiry) <= 3 && diffDays(today, p.expiry) >= 0 && p.qty > 0);
  const suggestions = recipes.map(r => {
    const c = stockCheck(r, products);
    const usesExpiring = c.some(i => expiring.some(p => p.id === i.product?.id));
    return { r, ratio: c.length ? c.filter(i => i.have).length / c.length : 0, usesExpiring };
  }).filter(x => x.ratio >= 0.6 || x.usesExpiring).sort((a, b) => Number(b.usesExpiring) - Number(a.usesExpiring) || b.ratio - a.ratio).slice(0, 4);

  return (
    <div className="stack">
      <Top title="תכנון ארוחות" back="#/more">
        <button className="icon-btn" onClick={() => setRecipe({ servings: 2, minutes: 30, ingredients: [], steps: '' })} aria-label="מתכון חדש"><Icon name="plus" size={20} /></button>
      </Top>
      <Seg value={tab} onChange={setTab} options={[{ v: 'week', label: 'התפריט השבועי' }, { v: 'recipes', label: `מתכונים (${recipes.length})` }]} />
      {tab === 'week' ? (
        <>
          <div className="row between">
            <button className="icon-btn flat sm" onClick={() => setWeek(addDays(week, -7))}><Icon name="back" size={18} /></button>
            <b>{week === weekStartOf(today, weekStart) ? 'השבוע' : `שבוע ${parseDay(week).getUTCDate()}.${parseDay(week).getUTCMonth() + 1}`}</b>
            <button className="icon-btn flat sm" style={{ transform: 'scaleX(-1)' }} onClick={() => setWeek(addDays(week, 7))}><Icon name="back" size={18} /></button>
          </div>
          {suggestions.length > 0 && (
            <div className="card stack s">
              <b className="small">💡 אפשר להכין עם מה שיש בבית</b>
              <div className="chips">{suggestions.map(s => <button key={s.r.id} className="chip" onClick={() => setView(s.r)}>{s.r.emoji} {s.r.name}{s.usesExpiring ? ' ⏳' : ''}</button>)}</div>
              {expiring.length > 0 && <span className="tiny muted">⏳ = משתמש במוצר שעומד לפוג: {expiring.map(p => p.name).join(', ')}</span>}
            </div>
          )}
          <div className="card pad0 list">
            {days.map(d => (
              <div key={d} className="li" style={{ alignItems: 'flex-start', background: d === today ? 'var(--surface-2)' : undefined }}>
                <div style={{ minWidth: 54 }}><div className="small bold">{d === today ? 'היום' : d === addDays(today, 1) ? 'מחר' : DAYS[parseDay(d).getUTCDay()]}</div><div className="tiny muted">{parseDay(d).getUTCDate()}.{parseDay(d).getUTCMonth() + 1}</div></div>
                <div className="grow stack s">
                  {SLOTS.map(s => {
                    const p = plan.find(x => x.id === `${d}:${s.v}`);
                    const r = recipes.find(x => x.id === p?.recipeId);
                    const cook = members.find(m => m.id === p?.cook);
                    if (!p && s.v === 'prep') return null;
                    return (
                      <button key={s.v} className="row s" style={{ border: 0, background: 'none', padding: 0, textAlign: 'right' }} onClick={() => setSlot({ day: d, slot: s.v })}>
                        <span className="tiny muted" style={{ width: 48 }}>{s.label}</span>
                        <span className="grow small">{p ? `${r?.emoji ?? '🍽️'} ${r?.name ?? p.text}` : <span className="muted">+ מה אוכלים?</span>}</span>
                        {cook && <Avatar m={cook} size="xs" />}
                        {p?.cook === 'both' && <span className="tiny muted">שנינו</span>}
                      </button>
                    );
                  })}
                  {!plan.some(x => x.id === `${d}:prep`) && <button className="tiny muted" style={{ border: 0, background: 'none', padding: 0, textAlign: 'right' }} onClick={() => setSlot({ day: d, slot: 'prep' })}>+ הכנה מראש</button>}
                </div>
              </div>
            ))}
          </div>
          {uniqueMissing.length > 0 && (
            <div className="card stack s">
              <b className="small">חסרים לתפריט של השבוע ({uniqueMissing.length})</b>
              <div className="small muted">{uniqueMissing.map(i => i.name).join(' · ')}</div>
              <button className="btn primary sm" onClick={async () => { for (const i of uniqueMissing) await addToShop({ name: i.name, productId: i.product?.id }, true); toast('נוסף לרשימת הקניות'); }}>הוספת הכול לרשימת הקניות</button>
            </div>
          )}
        </>
      ) : (
        <div className="stack s">
          {recipes.length === 0 && <div className="card"><Empty emoji="📖" title="עוד אין מתכונים">שומרים את המתכונים הקבועים, ונדנדב בודקת מה חסר במלאי.</Empty></div>}
          {[...recipes].sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || a.name.localeCompare(b.name, 'he')).map(r => {
            const c = stockCheck(r, products);
            const have = c.filter(i => i.have).length;
            return (
              <button key={r.id} className="card row" style={{ width: '100%', textAlign: 'right' }} onClick={() => setView(r)}>
                <span style={{ fontSize: 30 }}>{r.emoji ?? '🍲'}</span>
                <span className="grow"><b>{r.name} {r.favorite ? '★' : ''} <DemoTag show={r.demo} /></b><div className="small muted">{r.minutes} דק׳ · {r.servings} מנות · יש {have}/{c.length} מצרכים</div></span>
              </button>
            );
          })}
        </div>
      )}
      <SlotSheet value={slot} onClose={() => setSlot(null)} recipes={recipes} />
      <RecipeView r={view} onClose={() => setView(null)} onEdit={r => { setView(null); setRecipe(r); }} />
      <RecipeEditor value={recipe} onClose={() => setRecipe(null)} />
    </div>
  );
}

function SlotSheet({ value, onClose, recipes }: { value: { day: string; slot: MealPlan['slot'] } | null; onClose: () => void; recipes: Recipe[] }) {
  const { members, me } = useHome();
  const plan = useKind('meal');
  const id = value ? `${value.day}:${value.slot}` : '';
  const cur = plan.find(p => p.id === id);
  const [text, setText] = useState('');
  const [cook, setCook] = useState<string>(me.id);
  useEffect(() => { setText(cur?.text ?? ''); setCook(cur?.cook ?? me.id); }, [id]);
  if (!value) return null;
  const save = async (data: Partial<MealPlan>) => { await put('meal', id, { day: value.day, slot: value.slot, cook: cook as MealPlan['cook'], ...data }); onClose(); };
  return (
    <Sheet open onClose={onClose} title={SLOTS.find(s => s.v === value.slot)?.label}>
      <div className="stack">
        <Field label="מי מכין?"><MemberChips members={members} value={cook} onChange={setCook} allowBoth /></Field>
        <div className="addbar"><input placeholder="טקסט חופשי (למשל: פסטה)" value={text} onChange={e => setText(e.target.value)} /><button className="btn primary sm" disabled={!text.trim()} onClick={() => save({ text: text.trim(), recipeId: undefined })}>שמירה</button></div>
        {recipes.length > 0 && <div className="chips" style={{ flexWrap: 'wrap' }}>{recipes.map(r => <button key={r.id} className={`chip ${cur?.recipeId === r.id ? 'on' : ''}`} onClick={() => save({ recipeId: r.id, text: undefined })}>{r.emoji} {r.name}</button>)}</div>}
        {cur && <button className="btn ghost" onClick={async () => { await del('meal', id); onClose(); }}>ניקוי</button>}
      </div>
    </Sheet>
  );
}

function RecipeView({ r, onClose, onEdit }: { r: Recipe | null; onClose: () => void; onEdit: (r: Recipe) => void }) {
  const products = useKind('product');
  if (!r) return null;
  const c = stockCheck(r, products);
  const missing = c.filter(i => !i.have);
  return (
    <Sheet open onClose={onClose} title={`${r.emoji ?? '🍲'} ${r.name}`} actions={<button className="icon-btn flat sm" onClick={() => onEdit(r)} aria-label="עריכה"><Icon name="edit" size={19} /></button>}>
      <div className="stack">
        <PhotoView id={r.photo} />
        <div className="row s"><span className="pill">{r.minutes} דק׳</span><span className="pill">{r.servings} מנות</span><button className="pill" style={{ border: 0 }} onClick={() => patch('recipe', r.id, { favorite: !r.favorite })}>{r.favorite ? '★ מועדף' : '☆ למועדפים'}</button></div>
        <SectionTitle title="מצרכים (לפי המלאי)" />
        <div className="card pad0 list">
          {c.map((i, k) => <div key={k} className="li"><span className={i.have ? 'c-green' : i.known ? 'c-red' : 'c-gray'}>{i.have ? '✓' : i.known ? '✗' : '?'}</span><span className="grow">{i.name}</span><span className="s">{i.qty}</span></div>)}
        </div>
        {missing.length > 0 && <button className="btn primary" onClick={async () => { for (const i of missing) await addToShop({ name: i.name, productId: i.product?.id }, true); toast(`${missing.length} מצרכים נוספו לרשימה`); }}>הוספת החסרים לרשימת הקניות ({missing.length})</button>}
        {r.steps && <><SectionTitle title="הכנה" /><div className="card pre">{r.steps}</div></>}
        <p className="tiny muted">✓ יש במלאי · ✗ נגמר · ? לא קיים במלאי (נוסיף לרשימה ליתר ביטחון)</p>
      </div>
    </Sheet>
  );
}

function RecipeEditor({ value, onClose }: { value: Partial<Recipe> | null; onClose: () => void }) {
  const [r, setR] = useState<Partial<Recipe> | null>(value);
  const [ing, setIng] = useState('');
  useEffect(() => { setR(value); setIng((value?.ingredients ?? []).map(i => `${i.qty ? i.qty + ' ' : ''}${i.name}`).join('\n')); }, [value]);
  if (!value || !r) return null;
  const isNew = !value.id;
  const save = async () => {
    if (!r.name?.trim()) { toast('צריך שם'); return; }
    const ingredients = ing.split('\n').map(l => l.trim()).filter(Boolean).map(l => { const m = /^([\d.,/½¼]+\s*(?:גרם|ק״ג|כוס|כוסות|כף|כפות|כפית|כפיות|יח׳|ליטר|מ״ל)?)\s+(.+)$/.exec(l); return m ? { qty: m[1], name: m[2] } : { name: l }; });
    const data = { servings: 2, minutes: 30, steps: '', ...r, name: r.name.trim(), ingredients };
    if (isNew) await put('recipe', newId('r'), { ...data, createdAt: Date.now() });
    else { const { id, ...rest } = data; await patch('recipe', id!, rest); }
    onClose();
  };
  return (
    <Sheet open onClose={onClose} title={isNew ? 'מתכון חדש' : 'עריכת מתכון'}>
      <div className="stack">
        <div className="row"><input className="input" style={{ width: 64, textAlign: 'center' }} value={r.emoji ?? ''} placeholder="🍲" onChange={e => setR({ ...r, emoji: e.target.value })} /><input className="input grow" placeholder="שם המתכון" value={r.name ?? ''} onChange={e => setR({ ...r, name: e.target.value })} /></div>
        <div className="grid2">
          <Field label="מנות"><input className="input" type="number" value={r.servings ?? 2} onChange={e => setR({ ...r, servings: Number(e.target.value) })} /></Field>
          <Field label="זמן הכנה (דק׳)"><input className="input" type="number" value={r.minutes ?? 30} onChange={e => setR({ ...r, minutes: Number(e.target.value) })} /></Field>
        </div>
        <Field label="מצרכים (שורה לכל מצרך, למשל: 4 ביצים)"><textarea className="input" rows={6} value={ing} onChange={e => setIng(e.target.value)} /></Field>
        <Field label="הוראות הכנה"><textarea className="input" rows={6} value={r.steps ?? ''} onChange={e => setR({ ...r, steps: e.target.value })} /></Field>
        <button className="btn soft sm" onClick={async () => { const ph = await pickPhoto({ maxSide: 1000 }); if (ph) { const id = newId('ph'); await put('photo', id, { data: ph, at: Date.now() }); setR({ ...r, photo: id }); } }}><Icon name="camera" size={16} /> תמונה</button>
        <button className="btn primary block" onClick={save}>שמירה</button>
        {!isNew && <button className="btn danger block" onClick={async () => { if (confirm('למחוק את המתכון?')) { await del('recipe', r.id!); onClose(); } }}>מחיקה</button>}
      </div>
    </Sheet>
  );
}
