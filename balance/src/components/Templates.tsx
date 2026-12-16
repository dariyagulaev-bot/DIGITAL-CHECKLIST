import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { Food, Meal, MealItem, MealType, SavedMeal } from '../data/types';
import { db } from '../data/db';
import { repo } from '../data/repo';
import { useFoods, usePhotoUrl } from '../data/hooks';
import { MEAL_LABEL, qtyLabel, sum } from '../domain/nutrition';
import {
  KIND_LABEL, PORTIONS, basePortion, defaultMealType, ingredientsChanged, lastEaten, lastEatenLabel,
  matchesQuery, scaleItems, sortTemplates, swapItem, toTemplateItems
} from '../domain/templates';
import { dayKey, nowTime } from '../lib/dates';
import { int, one } from '../lib/format';
import { uid } from '../lib/id';
import { itemFromFood } from '../domain/nutrition';
import { Icon } from './Icon';
import { Sheet } from './ui';
import { FoodPicker, ItemEditor, ManualItem, NutrientTable } from './FoodBits';
import { toast } from '../router';

/** All fixed meals with "last eaten" info, sorted favorites → recent → name. */
export function useTemplates() {
  const list = useLiveQuery(() => db.savedMeals.toArray(), []) ?? [];
  const logged = useLiveQuery(() => db.meals.orderBy('templateId').toArray(), []) ?? [];
  const last = useMemo(() => lastEaten(logged), [logged]);
  const sorted = useMemo(() => sortTemplates(list, last), [list, last]);
  return { list: sorted, last };
}

export function perPortion(t: SavedMeal) {
  return sum(basePortion(t).map(i => i.n));
}

export function TemplateThumb({ t, size = 52 }: { t: SavedMeal; size?: number }) {
  const url = usePhotoUrl(t.photoId);
  if (url) return <img src={url} alt="" className="thumb" style={{ width: size, height: size }} />;
  const icon = t.kind === 'breakfast' ? 'sparkle' : t.kind === 'snack' ? 'apple' : t.kind === 'dinner' ? 'moon' : 'pot';
  return <span className="bubble" style={{ width: size, height: size, borderRadius: 14 }}><Icon name={icon} /></span>;
}

/** Quick add without the review sheet (used for the 2-tap path), with undo. */
export async function quickLog(t: SavedMeal, date = dayKey()) {
  const m = await repo.logTemplate(t, { date });
  toast(`נוסף ליומן: ${t.name}`, { label: 'ביטול', run: () => repo.deleteMeal(m.id) });
  return m;
}

/** Undo-able "אכלתי שוב" for a past diary entry. */
export async function eatAgain(m: Meal, date = dayKey()) {
  const copy = await repo.eatAgain(m, date);
  toast('נוסף שוב ליומן', { label: 'ביטול', run: () => repo.deleteMeal(copy.id) });
  return copy;
}

type Removed = Record<string, boolean>;

/**
 * Short review before adding a fixed meal: portion size, change/swap/remove ingredients for this time,
 * meal type and time. If ingredients changed she chooses: only this time / update the fixed meal / save as a variant.
 */
export function LogTemplateSheet({ template, date = dayKey(), onClose, onDone }: {
  template?: SavedMeal; date?: string; onClose: () => void; onDone?: (m: Meal) => void;
}) {
  const foods = useFoods();
  const foodById = useMemo(() => new Map(foods.map(f => [f.id, f])), [foods]);
  const [items, setItems] = useState<MealItem[]>([]);
  const [removed, setRemoved] = useState<Removed>({});
  const [portion, setPortion] = useState(1);
  const [custom, setCustom] = useState(false);
  const [time, setTime] = useState(nowTime());
  const [type, setType] = useState<MealType>('lunch');
  const [editing, setEditing] = useState<MealItem>();
  const [picker, setPicker] = useState<{ mode: 'swap' | 'add'; id?: string }>();
  const [manual, setManual] = useState<string | null>(null);
  const [ask, setAsk] = useState(false);

  useEffect(() => {
    if (!template) return;
    const t = nowTime();
    setItems(basePortion(template)); setRemoved({}); setPortion(1); setCustom(false);
    setTime(t); setType(defaultMealType(template.kind, t)); setAsk(false);
  }, [template?.id]); // eslint-disable-line

  if (!template) return null;
  const active = items.filter(i => !removed[i.id]);
  const final = scaleItems(active, portion);
  const tot = sum(final.map(i => i.n));
  const changed = ingredientsChanged(basePortion(template), active);

  async function log(update: 'once' | 'template' | 'variant') {
    if (update === 'template') {
      await repo.saveSaved({ ...template!, items: toTemplateItems(active, template!.servings) });
    } else if (update === 'variant') {
      const name = prompt('שם לגרסה החדשה', `${template!.name} (גרסה)`);
      if (!name?.trim()) return;
      const v: SavedMeal = { ...template!, id: uid(), name: name.trim(), items: toTemplateItems(active, template!.servings), variantOf: template!.variantOf ?? template!.id, favorite: false, photoId: undefined, createdAt: Date.now() };
      await repo.saveSaved(v);
      const m = await repo.logTemplate(v, { items: final, date, time, type });
      return finish(m);
    }
    const m = await repo.logTemplate(template!, { items: final, date, time, type });
    finish(m);
  }
  function finish(m: Meal) {
    setAsk(false);
    toast(`נוסף ליומן: ${template!.name}`, { label: 'ביטול', run: () => repo.deleteMeal(m.id) });
    onDone?.(m);
    onClose();
  }

  function onPicked(f: Food) {
    if (picker?.mode === 'swap' && picker.id) {
      setItems(x => x.map(i => (i.id === picker.id ? swapItem(i, f) : i)));
      setPicker(undefined);
    } else {
      setPicker(undefined);
      setEditing(itemFromFood(f));
    }
  }

  return (
    <>
      <Sheet open={!picker && !editing && manual === null} onClose={onClose} title={template.name}>
        <div className="stack">
          <div className="field"><span>כמות</span>
            <div className="chips">
              {PORTIONS.map(([v, l]) => (
                <button key={v} className={`chip ${!custom && portion === v ? 'on' : ''}`} onClick={() => { setCustom(false); setPortion(v); }}>{l}</button>
              ))}
              <button className={`chip ${custom ? 'on' : ''}`} onClick={() => setCustom(true)}>מותאם</button>
            </div>
            {custom && (
              <div className="row">
                <input className="input num" inputMode="decimal" style={{ width: 110 }} value={portion} aria-label="מספר מנות"
                  onChange={e => { const v = Number(e.target.value.replace(',', '.')); if (v > 0 && v <= 10) setPortion(v); }} />
                <span className="muted small">מנות{template.servings > 1 ? ` (מתוך ${template.servings} במתכון)` : ''}</span>
              </div>
            )}
          </div>

          <div className="card soft" style={{ padding: '4px 12px' }}>
            <div className="list">
              {items.map(i => {
                const off = removed[i.id];
                const shown = scaleItems([i], portion)[0];
                return (
                  <div key={i.id} className="li" style={{ opacity: off ? 0.5 : 1 }}>
                    <button className="li-main" disabled={off} onClick={() => setEditing(i)}>
                      <div className="ellipsis" style={{ textDecoration: off ? 'line-through' : undefined }}>{i.name}</div>
                      <div className="faint">{qtyLabel(shown, i.foodId ? foodById.get(i.foodId) : undefined)} · {int(shown.grams)} ג׳ · {int(shown.n.kcal)} קק״ל</div>
                    </button>
                    {off ? (
                      <button className="btn small text" onClick={() => setRemoved(r => ({ ...r, [i.id]: false }))}>החזרה</button>
                    ) : (
                      <>
                        <button className="icon-btn flat" aria-label={`החלפת ${i.name}`} onClick={() => setPicker({ mode: 'swap', id: i.id })}><Icon name="swap" size={18} /></button>
                        <button className="icon-btn flat" aria-label={`היום בלי ${i.name}`} onClick={() => setRemoved(r => ({ ...r, [i.id]: true }))}><Icon name="x" size={18} /></button>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
            <button className="btn small text" onClick={() => setPicker({ mode: 'add' })}><Icon name="plus" size={16} /> רכיב נוסף</button>
          </div>
          <div className="faint">לחיצה על רכיב משנה כמות · <Icon name="swap" size={13} /> החלפה · <Icon name="x" size={13} /> היום בלי</div>

          <NutrientTable n={tot} />

          <div className="grid2">
            <label className="field"><span>שעה</span><input type="time" className="input" value={time} onChange={e => setTime(e.target.value)} /></label>
            <label className="field"><span>ארוחה</span>
              <select className="input" value={type} onChange={e => setType(e.target.value as MealType)}>
                {(Object.keys(MEAL_LABEL) as MealType[]).map(k => <option key={k} value={k}>{MEAL_LABEL[k]}</option>)}
              </select></label>
          </div>
          <button className="btn block" disabled={!active.length} onClick={() => (changed ? setAsk(true) : log('once'))}>
            <Icon name="check" /> הוספה ליומן{date !== dayKey() ? '' : ' של היום'}
          </button>
        </div>
      </Sheet>

      <Sheet open={ask} onClose={() => setAsk(false)} title="שינית רכיבים">
        <div className="stack">
          <div className="muted">לשנות רק הפעם או לעדכן את הארוחה הקבועה?</div>
          <button className="btn block" onClick={() => log('once')}>רק הפעם</button>
          <button className="btn block ghost" onClick={() => log('template')}>לעדכן את הארוחה הקבועה</button>
          <button className="btn block text" onClick={() => log('variant')}>לשמור כגרסה חדשה</button>
          <div className="faint">רישומים קודמים ביומן לא משתנים בכל מקרה.</div>
        </div>
      </Sheet>

      <Sheet open={!!picker} onClose={() => setPicker(undefined)} title={picker?.mode === 'swap' ? 'החלפת רכיב' : 'רכיב נוסף'}>
        <FoodPicker foods={foods} onPick={onPicked} onManual={() => { setPicker(undefined); setManual(''); }} />
      </Sheet>

      <ItemEditor item={editing} food={editing?.foodId ? foodById.get(editing.foodId) : undefined} onClose={() => setEditing(undefined)}
        onSave={it => { setItems(x => (x.some(y => y.id === it.id) ? x.map(y => (y.id === it.id ? it : y)) : [...x, it])); setEditing(undefined); }} />
      <ManualItem name={manual} onClose={() => setManual(null)} onSave={it => { setItems(x => [...x, it]); setManual(null); }} />
    </>
  );
}

/** A row for a fixed meal: tap → review sheet; "+" → add right away. */
export function TemplateRow({ t, last, onOpen, onQuick, extra }: {
  t: SavedMeal; last?: { date: string }; onOpen: () => void; onQuick?: () => void; extra?: React.ReactNode;
}) {
  const n = perPortion(t);
  return (
    <div className="li">
      <TemplateThumb t={t} />
      <button className="li-main" onClick={onOpen}>
        <div className="ellipsis">{t.name}</div>
        <div className="faint">{KIND_LABEL[t.kind]} · {int(n.kcal)} קק״ל · {one(n.protein)} ג׳ חלבון</div>
        <div className="faint">{lastEatenLabel(last, dayKey())}</div>
      </button>
      {extra}
      {onQuick && <button className="icon-btn" aria-label={`הוספה מהירה של ${t.name}`} onClick={onQuick}><Icon name="plus" size={20} /></button>}
    </div>
  );
}

/** Home → "ארוחה קבועה": two taps to log (open, then "+"). */
export function TemplatePickerSheet({ open, onClose, onCreate }: { open: boolean; onClose: () => void; onCreate: () => void }) {
  const { list, last } = useTemplates();
  const [q, setQ] = useState('');
  const [review, setReview] = useState<SavedMeal>();
  const shown = list.filter(t => matchesQuery(t, q));
  return (
    <>
      <Sheet open={open && !review} onClose={onClose} title="ארוחה קבועה">
        <div className="stack">
          {list.length > 5 && <input className="input" type="search" placeholder="חיפוש לפי שם" value={q} onChange={e => setQ(e.target.value)} aria-label="חיפוש ארוחה" />}
          {list.length === 0 && <div className="empty">עוד אין ארוחות קבועות. אפשר ליצור את הראשונה עכשיו.</div>}
          <div className="list">
            {shown.map(t => (
              <TemplateRow key={t.id} t={t} last={last.get(t.id)} onOpen={() => setReview(t)}
                onQuick={async () => { await quickLog(t); onClose(); }}
                extra={t.favorite ? <span style={{ color: 'var(--rose)' }} aria-label="מועדפת"><Icon name="star" size={16} /></span> : undefined} />
            ))}
          </div>
          <div className="faint">״+״ מוסיף מנה רגילה עכשיו. לחיצה על השם פותחת תצוגה לשינויים.</div>
          <button className="btn ghost" onClick={onCreate}><Icon name="plus" size={18} /> יצירת ארוחה חדשה</button>
        </div>
      </Sheet>
      <LogTemplateSheet template={review} onClose={() => { setReview(undefined); onClose(); }} />
    </>
  );
}
