import { useEffect, useMemo, useRef, useState } from 'react';
import type { Meal, MealItem, MealType, SavedMeal, TemplateKind } from '../data/types';
import { db } from '../data/db';
import { repo } from '../data/repo';
import { useFoods, useMealsOn, useMealsRange, useTargets } from '../data/hooks';
import { MEAL_LABEL, dayTotals, itemFromFood, mealTotals, mealTypeFor, qtyLabel, sum } from '../domain/nutrition';
import { parseMealText } from '../domain/parse';
import { mealFeedback, type Note } from '../domain/feedback';
import { KIND_LABEL, kindForTime, matchesQuery } from '../domain/templates';
import { addDays, dayKey, dayLabel, nowTime } from '../lib/dates';
import { int, one } from '../lib/format';
import { uid } from '../lib/id';
import { Icon } from '../components/Icon';
import { Notes, NumField, Seg, Sheet, Top } from '../components/ui';
import { FoodPicker, ItemEditor, ManualItem, NutrientTable, PhotoInput } from '../components/FoodBits';
import { LogTemplateSheet, TemplateRow, TemplateThumb, eatAgain, perPortion, quickLog, useTemplates } from '../components/Templates';
import { go, toast, useRoute } from '../router';
import { takeDraft } from '../lib/draft';

type Mode = 'text' | 'list' | 'yesterday';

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
  const [templateId, setTemplateId] = useState<string>();
  const [review, setReview] = useState<SavedMeal>();
  const loaded = useRef(false);
  const { list: templates, last } = useTemplates();

  // Opened from "רעיונות לארוחות" with ingredients to review.
  const qDraft = q.get('draft');
  useEffect(() => {
    if (!qDraft) return;
    const d = takeDraft();
    if (d) { setItems(d.items); if (d.note) setNote(d.note); }
  }, [qDraft]);

  // Opened from "הארוחות שלי" with a specific fixed meal.
  const qTemplate = q.get('template');
  useEffect(() => {
    if (!qTemplate) return;
    db.savedMeals.get(qTemplate).then(t => t && setReview(t));
  }, [qTemplate]);

  useEffect(() => {
    if (!editId || loaded.current) return;
    loaded.current = true;
    db.meals.get(editId).then(m => {
      if (!m) return;
      setItems(m.items); setTime(m.time); setType(m.type); setNote(m.note ?? ''); setPhotoId(m.photoId); setText(m.text ?? ''); setTemplateId(m.templateId);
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
    const meal = await repo.saveMeal({ id: editId, createdAt: prev?.createdAt, date, time, type, items, note: note || undefined, photoId, text: text || undefined, templateId });
    const fresh = await db.meals.where('date').equals(date).toArray();
    setDone({ meal, notes: t ? mealFeedback(meal, fresh, t) : [] });
  }

  return (
    <div className="stack">
      <Top title={editId ? 'עריכת ארוחה' : 'מה אכלתי?'} sub={dayLabel(date)} back />

      {!editId && !items.length && <QuickStart date={date} templates={templates} last={last} onReview={setReview} />}

      {!editId && !items.length && <h2 className="section">או ארוחה חדשה</h2>}
      <Seg<Mode> value={mode} onChange={setMode} label="אופן הזנה"
        options={[['text', 'הקלדה חופשית'], ['list', 'מהרשימה'], ['yesterday', 'מאתמול']]} />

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

      {mode === 'yesterday' && <YesterdayPicker date={date} onAdd={add => setItems(x => [...x, ...add])} />}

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
        <button className="btn ghost" disabled={!items.length} onClick={() => setSaveAs(true)} aria-label="שמירה ב״הארוחות שלי״"><Icon name="star" /></button>
      </div>

      <ItemEditor item={editing} food={editing?.foodId ? foodById.get(editing.foodId) : undefined}
        onClose={() => setEditing(undefined)}
        onSave={it => { setItems(x => (x.some(y => y.id === it.id) ? x.map(y => (y.id === it.id ? it : y)) : [...x, it])); setEditing(undefined); }} />

      <ManualItem name={manual} onClose={() => setManual(null)}
        onSave={it => { setItems(x => [...x, it]); setUnknown(u => u.filter(v => v !== manual)); setManual(null); }} />

      <SaveAsSheet open={saveAs} items={items} time={time} onClose={() => setSaveAs(false)} />
      <LogTemplateSheet template={review} date={date} onClose={() => setReview(undefined)}
        onDone={() => go('journal', { date: date === dayKey() ? undefined : date }, true)} />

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

/** Top of "מה אכלתי?": favorites, recent meals, fixed meals, create new. */
function QuickStart({ date, templates, last, onReview }: { date: string; templates: SavedMeal[]; last: Map<string, { date: string }>; onReview: (t: SavedMeal) => void }) {
  const [q, setQ] = useState('');
  const recentMeals = useMealsRange(addDays(date, -3), date);
  const byId = new Map(templates.map(t => [t.id, t]));
  const favs = templates.filter(t => t.favorite);
  // Most recent distinct meals of the last days (same template or same items count once).
  const seen = new Set<string>();
  const recent = [...recentMeals].sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`)).filter(m => {
    const k = m.templateId ?? m.items.map(i => i.name).join('|');
    if (seen.has(k)) return false;
    seen.add(k); return true;
  }).slice(0, 4);
  const shown = templates.filter(t => matchesQuery(t, q)).slice(0, q ? 20 : 6);

  return (
    <div className="stack">
      {favs.length > 0 && <>
        <h2 className="section" style={{ marginTop: 4 }}>מועדפות</h2>
        <div className="row" style={{ overflowX: 'auto', gap: 10, paddingBottom: 4 }}>
          {favs.map(t => {
            const n = perPortion(t);
            return (
              <button key={t.id} className="card" style={{ flex: 'none', width: 148, textAlign: 'start', border: 0, display: 'grid', gap: 6, padding: 12 }} onClick={() => onReview(t)}>
                <TemplateThumb t={t} size={40} />
                <div className="ellipsis small" style={{ fontWeight: 500 }}>{t.name}</div>
                <div className="faint">{int(n.kcal)} קק״ל · {one(n.protein)} ג׳ חלבון</div>
              </button>
            );
          })}
        </div>
      </>}

      {recent.length > 0 && <>
        <h2 className="section">אחרונות</h2>
        <div className="card list" style={{ paddingBlock: 4 }}>
          {recent.map(m => {
            const n = mealTotals(m);
            const name = (m.templateId && byId.get(m.templateId)?.name) || m.items.map(i => i.name).join(', ');
            return (
              <div key={m.id} className="li">
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="ellipsis">{name}</div>
                  <div className="faint">{dayLabel(m.date)} · {MEAL_LABEL[m.type]} · {int(n.kcal)} קק״ל</div>
                </div>
                <button className="btn small soft" onClick={() => eatAgain(m, date)}>אכלתי שוב</button>
              </div>
            );
          })}
        </div>
      </>}

      <div className="row between" style={{ margin: '18px 4px 0' }}>
        <h2 className="section" style={{ margin: 0 }}>ארוחות קבועות</h2>
        <button className="btn small text" onClick={() => go('meals')}>הארוחות שלי</button>
      </div>
      <div className="card stack" style={{ gap: 4, paddingBlock: 8 }}>
        {templates.length > 4 && <input className="input" type="search" placeholder="חיפוש מהיר לפי שם" value={q} onChange={e => setQ(e.target.value)} aria-label="חיפוש ארוחה קבועה" />}
        {templates.length === 0 && <div className="faint" style={{ padding: '8px 0' }}>עוד אין ארוחות קבועות. ארוחה שאת אוכלת הרבה כדאי לשמור פעם אחת, ואז להוסיף בלחיצה.</div>}
        <div className="list">
          {shown.map(t => <TemplateRow key={t.id} t={t} last={last.get(t.id)} onOpen={() => onReview(t)} onQuick={() => quickLog(t, date)} />)}
        </div>
        <button className="btn ghost small" onClick={() => go('meals/edit')}><Icon name="plus" size={18} /> יצירת ארוחה חדשה</button>
      </div>
      <button className="card card-link" onClick={() => go('ideas')}>
        <span className="bubble sage"><Icon name="sparkle" /></span>
        <div className="grow"><div>רעיונות לארוחה</div><div className="faint">הצעות, מתכונים ורעיונות מהאינטרנט</div></div>
        <Icon name="chev" className="chev" />
      </button>
    </div>
  );
}

function YesterdayPicker({ date, onAdd }: { date: string; onAdd: (items: MealItem[]) => void }) {
  const yesterday = useMealsOn(addDays(date, -1));
  const fresh = (items: MealItem[]) => items.map(i => ({ ...i, n: { ...i.n }, id: uid() }));
  return (
    <div className="card">
      <h3>שכפול ארוחה מאתמול</h3>
      {!yesterday.length && <div className="faint">אין ארוחות מתועדות מאתמול.</div>}
      <div className="list">
        {yesterday.map(m => (
          <div key={m.id} className="li">
            <div className="grow" style={{ minWidth: 0 }}>
              <div>{MEAL_LABEL[m.type]} · {m.time} · {int(mealTotals(m).kcal)} קק״ל</div>
              <div className="faint ellipsis">{m.items.map(i => i.name).join(', ')}</div>
            </div>
            <button className="btn small text" onClick={() => { onAdd(fresh(m.items)); toast('הרכיבים נוספו לצלחת. אפשר לשנות לפני השמירה.'); }}>לעריכה</button>
            <button className="btn small soft" onClick={() => eatAgain(m, date)}>אכלתי שוב</button>
          </div>
        ))}
      </div>
    </div>
  );
}

function SaveAsSheet({ open, items, time, onClose }: { open: boolean; items: MealItem[]; time: string; onClose: () => void }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<TemplateKind>(kindForTime(time));
  const [servings, setServings] = useState<number | undefined>(1);
  useEffect(() => { if (open) setKind(kindForTime(time)); }, [open, time]);
  return (
    <Sheet open={open} onClose={onClose} title="שמירה ב״הארוחות שלי״">
      <div className="stack">
        <label className="field"><span>שם</span><input className="input" value={name} onChange={e => setName(e.target.value)} placeholder="למשל: שיבולת שועל עם פרי" /></label>
        <div className="field"><span>סוג</span>
          <Seg<TemplateKind> value={kind} onChange={setKind} options={(Object.keys(KIND_LABEL) as TemplateKind[]).map(k => [k, KIND_LABEL[k]])} label="סוג ארוחה" /></div>
        <NumField label="לכמה מנות זה מספיק?" value={servings} min={1} max={20} onChange={setServings} />
        <div className="faint">1 = ארוחה ליחידה. יותר מ־1 = מתכון שמתחלק למנות (הכמויות שהזנת הן לכל הסיר).</div>
        <button className="btn block" disabled={!name.trim()} onClick={async () => {
          await repo.saveSaved({ id: uid(), name: name.trim(), kind, items: items.map(i => ({ ...i, n: { ...i.n }, id: uid() })), servings: servings || 1, favorite: false, createdAt: Date.now() });
          toast('נשמר ב"הארוחות שלי"'); setName(''); onClose();
        }}>שמירה</button>
      </div>
    </Sheet>
  );
}
