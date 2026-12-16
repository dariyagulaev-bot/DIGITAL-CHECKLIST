import { useEffect, useMemo, useRef, useState } from 'react';
import type { Food, FoodCategory, Meal, MealItem, MealType, Nutrients, UnitKey } from '../data/types';
import { db } from '../data/db';
import { repo } from '../data/repo';
import { useFoods, useMealsOn, usePhotoUrl, useSaved, useTargets } from '../data/hooks';
import { CATEGORY_LABEL, UNIT_LABEL } from '../data/foods';
import { MEAL_LABEL, dayTotals, itemFromFood, mealTotals, mealTypeFor, portionItems, qtyLabel, rescaleItem, sum } from '../domain/nutrition';
import { parseMealText } from '../domain/parse';
import { mealFeedback, type Note } from '../domain/feedback';
import { addDays, dayKey, dayLabel, nowTime } from '../lib/dates';
import { int, one } from '../lib/format';
import { uid } from '../lib/id';
import { Icon } from '../components/Icon';
import { Notes, NumField, Seg, Sheet, Top } from '../components/ui';
import { go, toast, useRoute } from '../router';

type Mode = 'text' | 'list' | 'saved';

export function AddMeal() {
  const { q } = useRoute();
  const editId = q.get('edit') ?? undefined;
  const date = q.get('date') ?? dayKey();
  const foods = useFoods();
  const foodById = useMemo(() => new Map(foods.map(f => [f.id, f])), [foods]);
  const t = useTargets();
  const dayMeals = useMealsOn(date);

  const [mode, setMode] = useState<Mode>(q.get('sweet') ? 'list' : 'text');
  const [items, setItems] = useState<MealItem[]>([]);
  const [text, setText] = useState('');
  const [unknown, setUnknown] = useState<string[]>([]);
  const [time, setTime] = useState(nowTime());
  const [type, setType] = useState<MealType>(mealTypeFor(nowTime()));
  const [note, setNote] = useState('');
  const [photoId, setPhotoId] = useState<string>();
  const [editing, setEditing] = useState<MealItem>();
  const [manual, setManual] = useState<string | null>(null);
  const [done, setDone] = useState<{ notes: Note[]; meal: Meal }>();
  const [saveAs, setSaveAs] = useState(false);
  const loaded = useRef(false);

  useEffect(() => {
    if (!editId || loaded.current) return;
    loaded.current = true;
    db.meals.get(editId).then(m => {
      if (!m) return;
      setItems(m.items); setTime(m.time); setType(m.type); setNote(m.note ?? ''); setPhotoId(m.photoId); setText(m.text ?? '');
    });
  }, [editId]);

  const tot = sum(items.map(i => i.n));
  const others = dayMeals.filter(m => m.id !== editId);
  const dayAfter = dayTotals([...others, { items } as Meal]);

  function runParse() {
    const res = parseMealText(text, foods);
    const found = res.filter(r => r.item).map(r => r.item!);
    setItems(x => [...x, ...found]);
    setUnknown(res.filter(r => r.unknown).map(r => r.text));
    if (found.length) toast(`זוהו ${found.length} פריטים. אפשר לתקן כמויות בלחיצה.`);
    else if (!res.length) toast('כתבי מה אכלת, למשל: כוס אורז וסלט');
  }

  async function onPhoto(file?: File) {
    if (!file) return;
    if (photoId) await repo.deletePhoto(photoId);
    setPhotoId(await repo.addPhoto(file, 'meal', date));
  }

  async function save() {
    if (!items.length) return;
    const prev = editId ? await db.meals.get(editId) : undefined;
    const meal = await repo.saveMeal({ id: editId, createdAt: prev?.createdAt, date, time, type, items, note: note || undefined, photoId, text: text || undefined });
    const fresh = await db.meals.where('date').equals(date).toArray();
    setDone({ meal, notes: t ? mealFeedback(meal, fresh, t) : [] });
  }

  return (
    <div className="stack">
      <Top title={editId ? 'עריכת ארוחה' : 'מה אכלתי?'} sub={dayLabel(date)} back />

      <Seg<Mode> value={mode} onChange={setMode} label="אופן הזנה"
        options={[['text', 'הקלדה חופשית'], ['list', 'מהרשימה'], ['saved', 'שמורות ואתמול']]} />

      {mode === 'text' && (
        <div className="card stack">
          <label className="field">
            <span>מה אכלת? אפשר לכתוב כמו שמדברים</span>
            <textarea className="input" value={text} onChange={e => setText(e.target.value)}
              placeholder="לדוגמה: חתיכת סלמון, כוס אורז וסלט חסה" />
          </label>
          <button className="btn soft" onClick={runParse} disabled={!text.trim()}><Icon name="sparkle" size={18} /> זיהוי מהמאגר</button>
          {unknown.length > 0 && (
            <div className="stack" style={{ gap: 8 }}>
              <div className="faint">לא נמצא במאגר המקומי (לא ננחש ערכים):</div>
              {unknown.map(u => (
                <div key={u} className="row">
                  <span className="grow">{u}</span>
                  <button className="btn small ghost" onClick={() => setManual(u)}>הוספה ידנית</button>
                  <button className="btn small text" onClick={() => { setMode('list'); }}>חיפוש</button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {mode === 'list' && <FoodPicker foods={foods} sweetFirst={!!q.get('sweet')} onPick={f => setEditing(itemFromFood(f))} onManual={() => setManual('')} />}

      {mode === 'saved' && <SavedPicker date={date} onAdd={add => setItems(x => [...x, ...add])} />}

      {items.length > 0 && (
        <div className="card">
          <div className="row between"><h3>בצלחת</h3><span className="faint">לחיצה על פריט לעריכה</span></div>
          <div className="list">
            {items.map(i => (
              <div key={i.id} className="li">
                <button className="li-main" onClick={() => setEditing(i)}>
                  <div className="ellipsis">{i.name}</div>
                  <div className="faint">{qtyLabel(i, i.foodId ? foodById.get(i.foodId) : undefined)} · {int(i.grams)} ג׳ · {int(i.n.kcal)} קק״ל · {one(i.n.protein)} ג׳ חלבון
                    {i.estimate && <span className="tag" style={{ marginInlineStart: 6 }}>משוער</span>}</div>
                </button>
                <button className="icon-btn flat" aria-label={`הסרת ${i.name}`} onClick={() => setItems(x => x.filter(y => y.id !== i.id))}><Icon name="x" size={18} /></button>
              </div>
            ))}
          </div>
          <NutrientTable n={tot} />
          {t && <div className="faint" style={{ marginTop: 8 }}>
            אחרי הארוחה יישארו להיום: {int(Math.max(0, t.kcal - dayAfter.kcal))} קק״ל · {int(Math.max(0, t.protein - dayAfter.protein))} ג׳ חלבון · {int(Math.max(0, t.fiber - dayAfter.fiber))} ג׳ סיבים
          </div>}
        </div>
      )}

      <div className="card stack">
        <div className="grid2">
          <label className="field"><span>שעה</span><input type="time" className="input" value={time} onChange={e => { setTime(e.target.value); setType(mealTypeFor(e.target.value)); }} /></label>
          <label className="field"><span>ארוחה</span>
            <select className="input" value={type} onChange={e => setType(e.target.value as MealType)}>
              {(Object.keys(MEAL_LABEL) as MealType[]).map(k => <option key={k} value={k}>{MEAL_LABEL[k]}</option>)}
            </select>
          </label>
        </div>
        <PhotoInput id={photoId} onFile={onPhoto} onRemove={async () => { if (photoId) await repo.deletePhoto(photoId); setPhotoId(undefined); }} />
        <label className="field"><span>הערה (לא חובה)</span><input className="input" value={note} onChange={e => setNote(e.target.value)} placeholder="איך הרגשתי, איפה אכלתי…" /></label>
        <button className="btn ghost small" disabled title="בגרסה הבאה" onClick={() => {}}>
          <Icon name="barcode" size={18} /> סריקת ברקוד (בקרוב)
        </button>
      </div>

      <div className="row" style={{ gap: 8 }}>
        <button className="btn grow" disabled={!items.length} onClick={save}><Icon name="check" /> {editId ? 'שמירת שינויים' : 'שמירה ביומן'}</button>
        <button className="btn ghost" disabled={!items.length} onClick={() => setSaveAs(true)} aria-label="שמירה כארוחה קבועה"><Icon name="star" /></button>
      </div>

      <ItemEditor item={editing} food={editing?.foodId ? foodById.get(editing.foodId) : undefined}
        onClose={() => setEditing(undefined)}
        onSave={it => { setItems(x => (x.some(y => y.id === it.id) ? x.map(y => (y.id === it.id ? it : y)) : [...x, it])); setEditing(undefined); }} />

      <ManualItem name={manual} onClose={() => setManual(null)}
        onSave={it => { setItems(x => [...x, it]); setUnknown(u => u.filter(v => v !== manual)); setManual(null); }} />

      <SaveAsSheet open={saveAs} items={items} onClose={() => setSaveAs(false)} />

      <Sheet open={!!done} onClose={() => go('journal', { date }, true)} title="נשמר ביומן">
        {done && <div className="stack">
          <div className="macro"><span><b>{int(mealTotals(done.meal).kcal)}</b> קק״ל</span><span><b>{one(mealTotals(done.meal).protein)}</b> ג׳ חלבון</span></div>
          <Notes notes={done.notes} />
          <button className="btn block" onClick={() => go('journal', { date }, true)}>ליומן</button>
          <button className="btn block ghost" onClick={() => go('', undefined, true)}>לדף הבית</button>
        </div>}
      </Sheet>
    </div>
  );
}

export function NutrientTable({ n }: { n: Nutrients }) {
  const rows: [string, string][] = [
    ['קלוריות', `${int(n.kcal)}`], ['חלבון', `${one(n.protein)} ג׳`], ['פחמימות', `${one(n.carbs)} ג׳`], ['שומן', `${one(n.fat)} ג׳`],
    ['סיבים', `${one(n.fiber)} ג׳`], ['סוכר', `${one(n.sugar)} ג׳`], ['נתרן', n.sodium === undefined ? '—' : `${int(n.sodium)} מ״ג`]
  ];
  return (
    <div className="grid3" style={{ marginTop: 12 }}>
      {rows.map(([k, v]) => <div key={k} className="card soft" style={{ padding: 10 }}><div className="faint">{k}</div><div className="num">{v}</div></div>)}
    </div>
  );
}

function PhotoInput({ id, onFile, onRemove }: { id?: string; onFile: (f?: File) => void; onRemove: () => void }) {
  const url = usePhotoUrl(id);
  return (
    <div className="row">
      {url && <img src={url} alt="תמונת הארוחה" className="thumb" />}
      <label className="btn ghost small grow" style={{ cursor: 'pointer' }}>
        <Icon name="camera" size={18} /> {url ? 'החלפת תמונה' : 'צילום / צירוף תמונה'}
        <input type="file" accept="image/*" capture="environment" className="sr" onChange={e => onFile(e.target.files?.[0])} />
      </label>
      {url && <button className="btn small text" onClick={onRemove}>הסרה</button>}
    </div>
  );
}

function FoodPicker({ foods, onPick, onManual, sweetFirst }: { foods: Food[]; onPick: (f: Food) => void; onManual: () => void; sweetFirst: boolean }) {
  const [qText, setQ] = useState('');
  const [cat, setCat] = useState<FoodCategory | 'fav' | 'all'>(sweetFirst ? 'sweet' : 'all');
  const list = useMemo(() => {
    const qq = qText.trim();
    let l = foods;
    if (qq) l = l.filter(f => f.name.includes(qq) || f.aliases.some(a => a.includes(qq)));
    else if (cat === 'fav') l = l.filter(f => f.favorite || f.custom);
    else if (cat !== 'all') l = l.filter(f => f.category === cat);
    return [...l].sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || Number(!!b.custom) - Number(!!a.custom) || a.name.localeCompare(b.name, 'he')).slice(0, 80);
  }, [foods, qText, cat]);
  return (
    <div className="card stack">
      <div className="row">
        <Icon name="search" />
        <input className="input grow" type="search" placeholder="חיפוש מאכל" value={qText} onChange={e => setQ(e.target.value)} aria-label="חיפוש מאכל" />
      </div>
      <div className="chips" style={{ flexWrap: 'nowrap', overflowX: 'auto', paddingBottom: 4 }}>
        {([['all', 'הכל'], ['fav', 'מועדפים ושלי'], ...Object.entries(CATEGORY_LABEL)] as [string, string][]).map(([k, l]) => (
          <button key={k} className={`chip ${cat === k ? 'on' : ''}`} style={{ flex: 'none' }} onClick={() => setCat(k as FoodCategory)}>{l}</button>
        ))}
      </div>
      <div className="list">
        {list.map(f => (
          <div key={f.id} className="li">
            <button className="li-main" onClick={() => onPick(f)}>
              <div className="ellipsis">{f.name} {f.custom && <span className="tag sage">שלי</span>}</div>
              <div className="faint">{int(f.per100.kcal)} קק״ל · {one(f.per100.protein)} ג׳ חלבון ל־100 {f.units[0].key === 'ml' ? 'מ״ל' : 'ג׳'}</div>
            </button>
            <button className="icon-btn flat" aria-label={f.favorite ? 'הסרה ממועדפים' : 'הוספה למועדפים'} onClick={() => repo.toggleFavorite(f.id)}
              style={{ color: f.favorite ? 'var(--rose)' : undefined }}><Icon name="star" size={20} /></button>
            <button className="icon-btn" aria-label={`הוספת ${f.name}`} onClick={() => onPick(f)}><Icon name="plus" size={20} /></button>
          </div>
        ))}
        {!list.length && <div className="empty">לא נמצא. <button className="btn text" onClick={onManual}>הוספה ידנית</button></div>}
      </div>
      <button className="btn ghost small" onClick={onManual}><Icon name="edit" size={18} /> פריט שלא ברשימה</button>
    </div>
  );
}

function SavedPicker({ date, onAdd }: { date: string; onAdd: (items: MealItem[]) => void }) {
  const saved = useSaved();
  const yesterday = useMealsOn(addDays(date, -1));
  const [portions, setPortions] = useState<Record<string, number>>({});
  const fresh = (items: MealItem[]) => items.map(i => ({ ...i, id: uid() }));
  return (
    <div className="stack">
      <div className="card">
        <h3>ארוחות קבועות ומתכונים</h3>
        {!saved.length && <div className="faint">עוד אין. אחרי שמרכיבים ארוחה, הכוכב ליד "שמירה" שומר אותה לפעם הבאה.</div>}
        <div className="list">
          {[...saved].sort((a, b) => Number(b.favorite) - Number(a.favorite)).map(s => {
            const per = sum(portionItems(s.items, s.servings, 1).map(i => i.n));
            const p = portions[s.id] ?? 1;
            return (
              <div key={s.id} className="li">
                <div className="grow">
                  <div>{s.name} {s.servings > 1 && <span className="tag rose">מתכון · {s.servings} מנות</span>}</div>
                  <div className="faint">{int(per.kcal)} קק״ל · {one(per.protein)} ג׳ חלבון {s.servings > 1 ? 'למנה' : ''}</div>
                </div>
                {s.servings > 1 && (
                  <select className="input" style={{ width: 84, minHeight: 44 }} value={p} aria-label="מנות" onChange={e => setPortions({ ...portions, [s.id]: Number(e.target.value) })}>
                    {[0.5, 1, 1.5, 2, 3].map(n => <option key={n} value={n}>{n} מנות</option>)}
                  </select>
                )}
                <button className="icon-btn" aria-label={`הוספת ${s.name}`}
                  onClick={() => { onAdd(s.servings > 1 ? portionItems(s.items, s.servings, p) : fresh(s.items)); toast(`נוסף: ${s.name}`); }}>
                  <Icon name="plus" size={20} /></button>
              </div>
            );
          })}
        </div>
      </div>
      <div className="card">
        <h3>שכפול מאתמול</h3>
        {!yesterday.length && <div className="faint">אין ארוחות מתועדות מאתמול.</div>}
        <div className="list">
          {yesterday.map(m => (
            <div key={m.id} className="li">
              <div className="grow">
                <div>{MEAL_LABEL[m.type]} · {m.time}</div>
                <div className="faint ellipsis">{m.items.map(i => i.name).join(', ')}</div>
              </div>
              <button className="icon-btn" aria-label="שכפול" onClick={() => { onAdd(fresh(m.items)); toast('הארוחה שוכפלה'); }}><Icon name="copy" size={20} /></button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ItemEditor({ item, food, onClose, onSave }: { item?: MealItem; food?: Food; onClose: () => void; onSave: (i: MealItem) => void }) {
  const [qty, setQty] = useState<number | undefined>(1);
  const [unit, setUnit] = useState<UnitKey>('g');
  const [fix, setFix] = useState(false);
  const [n, setN] = useState<Nutrients>();
  useEffect(() => { if (item) { setQty(item.qty); setUnit(item.unit); setFix(false); setN(undefined); } }, [item]);
  if (!item) return null;
  const preview = rescaleItem(item, food, qty || 0, unit);
  const shown = n ?? preview.n;
  const units = food?.units ?? [{ key: item.unit, grams: item.grams / (item.qty || 1) }];
  const setVal = (k: keyof Nutrients, v?: number) => setN({ ...shown, [k]: v ?? 0 });
  return (
    <Sheet open onClose={onClose} title={item.name}>
      <div className="stack">
        <div className="grid2">
          <NumField label="כמות" value={qty} step={unit === 'g' || unit === 'ml' ? 10 : 0.5} min={0} onChange={v => { setQty(v); setN(undefined); }} />
          <label className="field"><span>יחידה</span>
            <select className="input" value={unit} onChange={e => { setUnit(e.target.value as UnitKey); setN(undefined); }}>
              {units.map(u => <option key={u.key} value={u.key}>{u.label ?? UNIT_LABEL[u.key]}{u.key !== 'g' && u.key !== 'ml' ? ` (~${u.grams} ${food?.units[0].key === 'ml' ? 'מ״ל' : 'ג׳'})` : ''}</option>)}
            </select>
          </label>
        </div>
        <div className="faint">{int(preview.grams)} {units[0].key === 'ml' ? 'מ״ל' : 'גרם'} {item.estimate && !n ? '· ערכים משוערים לפי טבלאות תזונה כלליות' : ''}</div>
        {!fix ? (
          <>
            <NutrientTable n={shown} />
            <button className="btn text" onClick={() => setFix(true)}><Icon name="edit" size={18} /> תיקון הערכים (למשל לפי התווית)</button>
          </>
        ) : (
          <div className="grid2">
            {([['kcal', 'קלוריות'], ['protein', 'חלבון'], ['carbs', 'פחמימות'], ['fat', 'שומן'], ['fiber', 'סיבים'], ['sugar', 'סוכר'], ['sodium', 'נתרן (מ״ג)']] as [keyof Nutrients, string][]).map(([k, l]) => (
              <label key={k} className="field"><span>{l}</span>
                <input className="input num" inputMode="decimal" value={shown[k] ?? ''} onChange={e => setVal(k, e.target.value === '' ? undefined : Number(e.target.value))} /></label>
            ))}
          </div>
        )}
        <button className="btn block" disabled={!qty} onClick={() => onSave({ ...preview, n: shown, estimate: n ? false : preview.estimate })}>אישור</button>
      </div>
    </Sheet>
  );
}

function ManualItem({ name, onClose, onSave }: { name: string | null; onClose: () => void; onSave: (i: MealItem) => void }) {
  const [nm, setNm] = useState('');
  const [grams, setGrams] = useState<number | undefined>(100);
  const [v, setV] = useState<Partial<Nutrients>>({});
  const [keep, setKeep] = useState(true);
  const [produce, setProduce] = useState(false);
  useEffect(() => { if (name !== null) { setNm(name); setV({}); setGrams(100); } }, [name]);
  if (name === null) return null;
  const valid = nm.trim() && grams && v.kcal !== undefined;
  async function save() {
    const g = grams!;
    const n: Nutrients = { kcal: v.kcal ?? 0, protein: v.protein ?? 0, carbs: v.carbs ?? 0, fat: v.fat ?? 0, fiber: v.fiber ?? 0, sugar: v.sugar ?? 0, sodium: v.sodium };
    let foodId: string | undefined;
    if (keep) {
      const k = 100 / g;
      const per100 = Object.fromEntries(Object.entries(n).map(([key, x]) => [key, x === undefined ? undefined : Math.round(x * k * 10) / 10])) as unknown as Nutrients;
      foodId = 'c:' + uid();
      await repo.saveFood({ id: foodId, name: nm.trim(), aliases: [], category: 'other', per100, units: [{ key: 'g', grams: 1 }, { key: 'serving', grams: g }], defaultUnit: 'serving', estimate: false, custom: true, produce });
    }
    onSave({ id: uid(), foodId, name: nm.trim(), qty: keep ? 1 : g, unit: keep ? 'serving' : 'g', grams: g, n, produceServings: produce ? Math.round((g / 80) * 10) / 10 : 0, estimate: false });
  }
  return (
    <Sheet open onClose={onClose} title="הוספה ידנית">
      <div className="stack">
        <label className="field"><span>שם</span><input className="input" value={nm} onChange={e => setNm(e.target.value)} /></label>
        <NumField label="כמות שאכלת" suffix="גרם" value={grams} step={10} min={1} onChange={setGrams} />
        <div className="faint">הזיני ערכים לכמות שאכלת, מהתווית או מהערכה שלך. לפחות קלוריות.</div>
        <div className="grid2">
          {([['kcal', 'קלוריות'], ['protein', 'חלבון'], ['carbs', 'פחמימות'], ['fat', 'שומן'], ['fiber', 'סיבים'], ['sugar', 'סוכר'], ['sodium', 'נתרן (מ״ג)']] as [keyof Nutrients, string][]).map(([k, l]) => (
            <label key={k} className="field"><span>{l}</span>
              <input className="input num" inputMode="decimal" value={v[k] ?? ''} onChange={e => setV({ ...v, [k]: e.target.value === '' ? undefined : Number(e.target.value) })} /></label>
          ))}
        </div>
        <label className="row small"><input type="checkbox" checked={produce} onChange={e => setProduce(e.target.checked)} /> זה ירק או פרי</label>
        <label className="row small"><input type="checkbox" checked={keep} onChange={e => setKeep(e.target.checked)} /> לשמור במאגר שלי לפעם הבאה</label>
        <button className="btn block" disabled={!valid} onClick={save}>הוספה</button>
      </div>
    </Sheet>
  );
}

function SaveAsSheet({ open, items, onClose }: { open: boolean; items: MealItem[]; onClose: () => void }) {
  const [name, setName] = useState('');
  const [servings, setServings] = useState<number | undefined>(1);
  return (
    <Sheet open={open} onClose={onClose} title="שמירה לשימוש חוזר">
      <div className="stack">
        <label className="field"><span>שם</span><input className="input" value={name} onChange={e => setName(e.target.value)} placeholder="למשל: הבוקר הקבוע שלי" /></label>
        <NumField label="לכמה מנות זה מספיק?" value={servings} min={1} max={20} onChange={setServings} />
        <div className="faint">1 = ארוחה קבועה. יותר מ־1 = מתכון שמתחלק למנות (הכמויות שהזנת הן לכל הסיר).</div>
        <button className="btn block" disabled={!name.trim()} onClick={async () => {
          await repo.saveSaved({ id: uid(), name: name.trim(), items, servings: servings || 1, favorite: true, createdAt: Date.now() });
          toast('נשמר. אפשר למצוא תחת "שמורות ואתמול"'); setName(''); onClose();
        }}>שמירה</button>
      </div>
    </Sheet>
  );
}
