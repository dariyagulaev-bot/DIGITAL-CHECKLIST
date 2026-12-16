import { useEffect, useMemo, useRef, useState } from 'react';
import type { Food, MealItem, SavedMeal, TemplateKind } from '../data/types';
import { db } from '../data/db';
import { repo } from '../data/repo';
import { useFoods } from '../data/hooks';
import { itemFromFood, qtyLabel, sum } from '../domain/nutrition';
import { parseMealText } from '../domain/parse';
import { KIND_LABEL, kindForTime, matchesQuery, swapItem } from '../domain/templates';
import { dayKey, nowTime } from '../lib/dates';
import { int, one } from '../lib/format';
import { uid } from '../lib/id';
import { Icon } from '../components/Icon';
import { Empty, NumField, Seg, Sheet, Toggle, Top } from '../components/ui';
import { FoodPicker, ItemEditor, ManualItem, NutrientTable, PhotoInput } from '../components/FoodBits';
import { LogTemplateSheet, TemplateRow, perPortion, quickLog, useTemplates } from '../components/Templates';
import { go, toast, useRoute } from '../router';

/** "הארוחות שלי": fixed meals she eats often. */
export function MyMeals() {
  const { list, last } = useTemplates();
  const [q, setQ] = useState('');
  const [review, setReview] = useState<SavedMeal>();
  const [menu, setMenu] = useState<SavedMeal>();
  const shown = list.filter(t => matchesQuery(t, q));
  const favs = shown.filter(t => t.favorite);
  const rest = shown.filter(t => !t.favorite);
  const byId = new Map(list.map(t => [t.id, t]));

  const row = (t: SavedMeal) => (
    <TemplateRow key={t.id} t={t} last={last.get(t.id)} onOpen={() => setReview(t)} onQuick={() => quickLog(t)}
      extra={<>
        <button className="icon-btn flat" aria-label={t.favorite ? 'הסרה ממועדפות' : 'סימון כמועדפת'} style={{ color: t.favorite ? 'var(--rose)' : undefined }}
          onClick={() => repo.toggleSavedFavorite(t.id)}><Icon name="star" size={20} /></button>
        <button className="icon-btn flat" aria-label={`פעולות: ${t.name}`} onClick={() => setMenu(t)}><Icon name="more" size={20} /></button>
      </>} />
  );

  return (
    <div className="stack">
      <Top title="הארוחות שלי" sub="ארוחות קבועות שאת אוכלת לעיתים קרובות" back
        action={<button className="icon-btn" aria-label="ארוחה חדשה" onClick={() => go('meals/edit')}><Icon name="plus" /></button>} />
      <div className="row">
        <Icon name="search" />
        <input className="input grow" type="search" placeholder="חיפוש לפי שם או רכיב" value={q} onChange={e => setQ(e.target.value)} aria-label="חיפוש ארוחה" />
      </div>

      {list.length === 0 && (
        <div className="card stack center">
          <div className="mid display">עוד אין ארוחות קבועות</div>
          <div className="muted small">מרכיבים פעם אחת, למשל "שיבולת שועל עם פרי", ומוסיפים ליומן בלחיצה.</div>
          <button className="btn" onClick={() => go('meals/edit')}><Icon name="plus" /> יצירת ארוחה ראשונה</button>
        </div>
      )}

      {favs.length > 0 && <><h2 className="section">מועדפות</h2><div className="card list" style={{ paddingBlock: 4 }}>{favs.map(row)}</div></>}
      {rest.length > 0 && <><h2 className="section">{favs.length ? 'כל השאר' : 'ארוחות קבועות'}</h2><div className="card list" style={{ paddingBlock: 4 }}>{rest.map(row)}</div></>}
      {list.length > 0 && !shown.length && <Empty>לא נמצאה ארוחה בשם הזה</Empty>}
      {list.length > 0 && <button className="btn ghost" onClick={() => go('meals/edit')}><Icon name="plus" /> יצירת ארוחה חדשה</button>}
      <div className="faint">״+״ מוסיף מנה רגילה ליומן של היום. לחיצה על שם הארוחה פותחת תצוגה שבה אפשר לשנות כמות ורכיבים לפני ההוספה.</div>

      <LogTemplateSheet template={review} onClose={() => setReview(undefined)} />

      <Sheet open={!!menu} onClose={() => setMenu(undefined)} title={menu?.name}>
        {menu && <div className="stack">
          {menu.variantOf && byId.get(menu.variantOf) && <div className="faint">גרסה של: {byId.get(menu.variantOf)!.name}</div>}
          <button className="btn block ghost" onClick={() => go('meals/edit', { id: menu.id })}><Icon name="edit" size={18} /> עריכה</button>
          <button className="btn block ghost" onClick={() => go('meals/edit', { from: menu.id, as: 'variant' })}><Icon name="swap" size={18} /> יצירת גרסה (למשל עם פרי אחר)</button>
          <button className="btn block ghost" onClick={() => go('meals/edit', { from: menu.id, as: 'copy' })}><Icon name="copy" size={18} /> שכפול</button>
          <button className="btn block danger" onClick={async () => {
            if (!confirm(`למחוק את "${menu.name}"? רישומים קודמים ביומן יישארו.`)) return;
            await repo.deleteSaved(menu.id); setMenu(undefined); toast('הארוחה נמחקה');
          }}><Icon name="trash" size={18} /> מחיקה</button>
        </div>}
      </Sheet>
    </div>
  );
}

/** Create / edit a fixed meal. Params: id (edit), from+as=variant|copy, fromMeal (save a diary entry). */
export function MealBuilder() {
  const { q } = useRoute();
  const id = q.get('id'), from = q.get('from'), as = q.get('as'), fromMeal = q.get('fromMeal');
  const foods = useFoods();
  const foodById = useMemo(() => new Map(foods.map(f => [f.id, f])), [foods]);
  const [t, setT] = useState<SavedMeal>({ id: '', name: '', kind: kindForTime(nowTime()), items: [], servings: 1, favorite: false, createdAt: 0 });
  const [editing, setEditing] = useState<MealItem>();
  const [picker, setPicker] = useState<{ mode: 'add' | 'swap'; id?: string }>();
  const [manual, setManual] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [unknown, setUnknown] = useState<string[]>([]);
  const loaded = useRef(false);
  const originalPhoto = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (loaded.current) return;
    loaded.current = true;
    (async () => {
      if (id) {
        const s = await db.savedMeals.get(id);
        if (s) { setT(s); originalPhoto.current = s.photoId; }
      } else if (from) {
        const s = await db.savedMeals.get(from);
        if (s) setT({
          ...s, id: '', photoId: undefined, favorite: false, createdAt: 0, items: s.items.map(i => ({ ...i, id: uid() })),
          name: as === 'variant' ? `${s.name} – ` : `${s.name} (עותק)`, variantOf: as === 'variant' ? (s.variantOf ?? s.id) : undefined
        });
      } else if (fromMeal) {
        const m = await db.meals.get(fromMeal);
        if (m) setT(x => ({ ...x, kind: kindForTime(m.time), items: m.items.map(i => ({ ...i, id: uid() })) }));
      }
    })();
  }, [id, from, as, fromMeal]);

  const set = (p: Partial<SavedMeal>) => setT(x => ({ ...x, ...p }));
  const total = sum(t.items.map(i => i.n));
  const per = perPortion(t);

  function onPicked(f: Food) {
    if (picker?.mode === 'swap' && picker.id) set({ items: t.items.map(i => (i.id === picker.id ? swapItem(i, f) : i)) });
    else setEditing(itemFromFood(f));
    setPicker(undefined);
  }
  function addFromText() {
    const res = parseMealText(text, foods);
    const found = res.filter(r => r.item).map(r => r.item!);
    set({ items: [...t.items, ...found] });
    setUnknown(res.filter(r => r.unknown).map(r => r.text));
    setText('');
  }
  async function save() {
    const rec: SavedMeal = { ...t, id: t.id || uid(), name: t.name.trim(), servings: t.servings || 1, createdAt: t.createdAt || Date.now() };
    if (originalPhoto.current && originalPhoto.current !== rec.photoId) await repo.deletePhoto(originalPhoto.current);
    await repo.saveSaved(rec);
    toast(id ? 'הארוחה עודכנה. רישומים קודמים ביומן לא השתנו.' : 'נשמר ב"הארוחות שלי"', id ? undefined : { label: 'הוספה ליומן', run: () => { quickLog(rec); } });
    history.back();
  }

  return (
    <div className="stack">
      <Top title={id ? 'עריכת ארוחה' : as === 'variant' ? 'גרסה חדשה' : 'ארוחה קבועה חדשה'} back />
      <div className="card stack">
        <label className="field"><span>שם הארוחה</span>
          <input className="input" value={t.name} onChange={e => set({ name: e.target.value })} placeholder="למשל: סלמון טריאקי עם אורז" /></label>
        <div className="field"><span>סוג</span>
          <Seg<TemplateKind> value={t.kind} onChange={v => set({ kind: v })} label="סוג ארוחה"
            options={(Object.keys(KIND_LABEL) as TemplateKind[]).map(k => [k, KIND_LABEL[k]])} /></div>
        <PhotoInput id={t.photoId} onFile={async f => { if (!f) return; if (t.photoId && t.photoId !== originalPhoto.current) await repo.deletePhoto(t.photoId); set({ photoId: await repo.addPhoto(f, 'meal', dayKey()) }); }}
          onRemove={async () => { if (t.photoId && t.photoId !== originalPhoto.current) await repo.deletePhoto(t.photoId); set({ photoId: undefined }); }} />
        <Toggle label="מועדפת" hint="תופיע ראשונה בהוספת ארוחה" checked={t.favorite} onChange={v => set({ favorite: v })} />
      </div>

      <div className="card">
        <div className="row between"><h3>רכיבים</h3><span className="faint">{t.items.length ? 'לחיצה לשינוי כמות' : ''}</span></div>
        {!t.items.length && <div className="faint">הוסיפי רכיבים מהרשימה או בהקלדה, עם הכמויות שאת אוכלת בדרך כלל.</div>}
        <div className="list">
          {t.items.map(i => (
            <div key={i.id} className="li">
              <button className="li-main" onClick={() => setEditing(i)}>
                <div className="ellipsis">{i.name}</div>
                <div className="faint">{qtyLabel(i, i.foodId ? foodById.get(i.foodId) : undefined)} · {int(i.grams)} ג׳ · {int(i.n.kcal)} קק״ל · {one(i.n.protein)} ג׳ חלבון
                  {i.estimate && <span className="tag" style={{ marginInlineStart: 6 }}>משוער</span>}</div>
              </button>
              <button className="icon-btn flat" aria-label={`החלפת ${i.name}`} onClick={() => setPicker({ mode: 'swap', id: i.id })}><Icon name="swap" size={18} /></button>
              <button className="icon-btn flat" aria-label={`הסרת ${i.name}`} onClick={() => set({ items: t.items.filter(x => x.id !== i.id) })}><Icon name="x" size={18} /></button>
            </div>
          ))}
        </div>
        <button className="btn soft block" style={{ marginTop: 8 }} onClick={() => setPicker({ mode: 'add' })}><Icon name="plus" size={18} /> הוספת רכיב מהרשימה</button>
        <div className="row" style={{ marginTop: 10 }}>
          <input className="input grow" value={text} onChange={e => setText(e.target.value)} placeholder="או בהקלדה: 40 גרם שיבולת שועל, כפית דבש" aria-label="הוספת רכיבים בהקלדה"
            onKeyDown={e => e.key === 'Enter' && text.trim() && addFromText()} />
          <button className="btn small" disabled={!text.trim()} onClick={addFromText}>הוספה</button>
        </div>
        {unknown.length > 0 && <div className="stack" style={{ gap: 6, marginTop: 8 }}>
          <div className="faint">לא נמצא במאגר:</div>
          {unknown.map(u => <div key={u} className="row"><span className="grow">{u}</span><button className="btn small ghost" onClick={() => { setManual(u); setUnknown(x => x.filter(y => y !== u)); }}>הוספה ידנית</button></div>)}
        </div>}
      </div>

      <div className="card stack">
        <NumField label="לכמה מנות מספיקות הכמויות האלה?" value={t.servings} min={1} max={20} onChange={v => set({ servings: v || 1 })} />
        <div className="faint">1 = ארוחה ליחידה. יותר מ־1 = מתכון לכל הסיר, שמתחלק למנות.</div>
        <h3 style={{ marginTop: 4 }}>{t.servings > 1 ? 'ערכים למנה' : 'ערכי הארוחה'}</h3>
        <NutrientTable n={per} />
        {t.servings > 1 && <div className="faint">כל המתכון: {int(total.kcal)} קק״ל · {one(total.protein)} ג׳ חלבון</div>}
      </div>

      <button className="btn block" disabled={!t.name.trim() || !t.items.length} onClick={save}><Icon name="check" /> שמירה ב"הארוחות שלי"</button>

      <Sheet open={!!picker} onClose={() => setPicker(undefined)} title={picker?.mode === 'swap' ? 'החלפת רכיב' : 'הוספת רכיב'}>
        <FoodPicker foods={foods} onPick={onPicked} onManual={() => { setPicker(undefined); setManual(''); }} />
      </Sheet>
      <ItemEditor item={editing} food={editing?.foodId ? foodById.get(editing.foodId) : undefined} onClose={() => setEditing(undefined)}
        onSave={it => { set({ items: t.items.some(y => y.id === it.id) ? t.items.map(y => (y.id === it.id ? it : y)) : [...t.items, it] }); setEditing(undefined); }} />
      <ManualItem name={manual} onClose={() => setManual(null)} onSave={it => { set({ items: [...t.items, it] }); setManual(null); }} />
    </div>
  );
}
