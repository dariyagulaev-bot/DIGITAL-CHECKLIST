import { useEffect, useMemo, useState } from 'react';
import type { TemplateKind } from '../data/types';
import { repo } from '../data/repo';
import { useFoods, useMealsOn, useTargets } from '../data/hooks';
import type { IdeaDef } from '../data/ideas';
import { dayTotals, qtyLabel } from '../domain/nutrition';
import { KIND_LABEL, kindForTime } from '../domain/templates';
import { ideaItems, pickIdeas, type IdeaPrefs } from '../domain/ideas';
import { dayKey, nowTime } from '../lib/dates';
import { int, one } from '../lib/format';
import { uid } from '../lib/id';
import { setDraft } from '../lib/draft';
import { CATEGORIES, byCategory, lookup, random, search, translateUrl, type MealDetail, type MealSummary } from '../lib/mealdb';
import { Icon } from '../components/Icon';
import { Empty, Seg, Sheet, Toggle, Top } from '../components/ui';
import { go, toast } from '../router';

type Tab = 'mine' | 'web';
const PAGE = 5;

/** Meal ideas (built-in, Hebrew, offline) and recipes from the internet (TheMealDB). All free. */
export function Ideas() {
  const [tab, setTab] = useState<Tab>((sessionStorage.getItem('balance.ideasTab') as Tab) ?? 'mine');
  useEffect(() => { sessionStorage.setItem('balance.ideasTab', tab); }, [tab]);
  return (
    <div className="stack">
      <Top title="רעיונות לארוחות" sub="הכל בחינם" back />
      <Seg<Tab> value={tab} onChange={setTab} label="מקור" options={[['mine', 'רעיונות בעברית'], ['web', 'מתכונים מהאינטרנט']]} />
      {tab === 'mine' ? <MyIdeas /> : <WebRecipes />}
    </div>
  );
}

function MyIdeas() {
  const t = useTargets();
  const foodsList = useFoods();
  const foods = useMemo(() => new Map(foodsList.map(f => [f.id, f])), [foodsList]);
  const today = useMealsOn(dayKey());
  const [kind, setKind] = useState<TemplateKind>(kindForTime(nowTime()));
  const [prefs, setPrefs] = useState<IdeaPrefs>({ highProtein: false, quick: false, vegetarian: false, sweet: false });
  const [have, setHave] = useState('');
  const [fit, setFit] = useState(true);
  const [shown, setShown] = useState(PAGE);
  const [recipe, setRecipe] = useState<IdeaDef>();

  const tot = dayTotals(today);
  const budget = t && fit ? { kcal: t.kcal - tot.kcal, protein: t.protein - tot.protein } : undefined;
  const picks = foods.size ? pickIdeas({ kind, prefs, have, budget, foods }) : [];
  useEffect(() => setShown(PAGE), [kind, prefs, have, fit]);

  const toggle = (k: keyof IdeaPrefs) => setPrefs(x => ({ ...x, [k]: !x[k] }));
  function ate(d: IdeaDef) { setDraft(ideaItems(d, foods), d.title); go('add', { draft: 1 }); }
  async function save(d: IdeaDef) {
    await repo.saveSaved({ id: uid(), name: d.title, kind: d.kind, items: ideaItems(d, foods, d.servings), servings: d.servings, favorite: false, createdAt: Date.now() });
    toast('נשמר ב"הארוחות שלי"', { label: 'לצפייה', run: () => go('meals') });
  }

  return (
    <>
      <div className="card stack">
        <Seg<TemplateKind> value={kind} onChange={setKind} label="סוג ארוחה" options={(Object.keys(KIND_LABEL) as TemplateKind[]).map(k => [k, KIND_LABEL[k]])} />
        <div className="chips">
          {([['highProtein', 'עשיר בחלבון'], ['quick', 'מהיר, עד 15 דק׳'], ['vegetarian', 'צמחוני'], ['sweet', 'משהו מתוק']] as [keyof IdeaPrefs, string][]).map(([k, l]) => (
            <button key={k} className={`chip sage ${prefs[k] ? 'on' : ''}`} aria-pressed={prefs[k]} onClick={() => toggle(k)}>{l}</button>
          ))}
        </div>
        <label className="field"><span>מה יש לך בבית? (לא חובה)</span>
          <input className="input" value={have} onChange={e => setHave(e.target.value)} placeholder="למשל: ביצים, תרד, קוטג׳" /></label>
        {t && <Toggle label="לפי מה שנשאר לי היום" hint={`נשארו בערך ${int(Math.max(0, t.kcal - tot.kcal))} קק״ל. רעיונות שמתאימים יופיעו קודם`} checked={fit} onChange={setFit} />}
      </div>

      {picks.length === 0 && <Empty>אין רעיון שמתאים לכל הבחירות. נסי להוריד אחת מהן.</Empty>}
      {picks.slice(0, shown).map(p => (
        <div key={p.def.id} className="card stack" style={{ gap: 8 }}>
          <div className="mid display" style={{ fontSize: 18 }}>{p.def.title}</div>
          <div className="small muted">{p.def.description}</div>
          <div className="macro">
            <span><b>{int(p.kcal)}</b> קק״ל</span><span><b>{one(p.protein)}</b> ג׳ חלבון</span><span><b>{p.def.prepMinutes}</b> דק׳</span>
            {p.haveHits > 0 && <span className="tag sage">יש לך {p.haveHits} מהמצרכים</span>}
            {budget && !p.fits && <span className="tag">גדול ממה שנשאר היום</span>}
          </div>
          <div className="row wrap" style={{ gap: 6 }}>
            <button className="btn small soft" onClick={() => setRecipe(p.def)}><Icon name="book" size={16} /> מתכון</button>
            <button className="btn small ghost" onClick={() => ate(p.def)}><Icon name="check" size={16} /> אכלתי את זה</button>
            <button className="btn small text" onClick={() => save(p.def)}><Icon name="star" size={16} /> שמירה</button>
          </div>
        </div>
      ))}
      {picks.length > shown && <button className="btn ghost" onClick={() => setShown(s => s + PAGE)}><Icon name="sparkle" size={18} /> עוד רעיונות ({picks.length - shown})</button>}
      <div className="faint">הערכים מחושבים לפי מאגר המזון של האפליקציה, והם משוערים. "אכלתי את זה" פותח את הרכיבים לבדיקה לפני השמירה.</div>

      <Sheet open={!!recipe} onClose={() => setRecipe(undefined)} title={recipe?.title}>
        {recipe && <div className="stack">
          <div className="macro"><span><b>{recipe.prepMinutes}</b> דק׳</span><span><b>{recipe.servings}</b> מנות</span></div>
          <div className="card soft">
            <h3>מצרכים</h3>
            {ideaItems(recipe, foods, recipe.servings).map(i => <div key={i.id} className="small">• {i.name} · {qtyLabel(i, i.foodId ? foods.get(i.foodId) : undefined)}</div>)}
          </div>
          <div className="card soft">
            <h3>אופן ההכנה</h3>
            <ol style={{ margin: 0, paddingInlineStart: 20 }} className="small">{recipe.steps.map((s, k) => <li key={k} style={{ marginBottom: 6 }}>{s}</li>)}</ol>
          </div>
          <button className="btn block" onClick={() => ate(recipe)}><Icon name="check" /> אכלתי את זה</button>
          <button className="btn block ghost" onClick={() => save(recipe)}><Icon name="star" /> שמירה ב"הארוחות שלי"</button>
        </div>}
      </Sheet>
    </>
  );
}

const FAV = 'balance.webFavorites';
const loadFavs = (): MealSummary[] => JSON.parse(localStorage.getItem(FAV) ?? '[]');

function WebRecipes() {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string>('Breakfast');
  const [list, setList] = useState<MealSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [open, setOpen] = useState<MealDetail | 'loading'>();
  const [favs, setFavs] = useState<MealSummary[]>(loadFavs);
  const [mode, setMode] = useState<'cat' | 'search' | 'favs'>('cat');

  async function run(f: () => Promise<MealSummary[]>) {
    setBusy(true); setError(undefined);
    try { setList(await f()); } catch (e) { setError((e as Error).message); setList([]); }
    setBusy(false);
  }
  useEffect(() => { if (mode === 'cat') run(() => byCategory(cat)); }, [cat, mode]);

  async function show(id: string) {
    setOpen('loading');
    try { const d = await lookup(id); d ? setOpen(d) : setOpen(undefined); }
    catch (e) { setOpen(undefined); toast((e as Error).message); }
  }
  async function surprise() {
    setOpen('loading');
    try { const d = await random(); d ? setOpen(d) : setOpen(undefined); }
    catch (e) { setOpen(undefined); toast((e as Error).message); }
  }
  function toggleFav(m: MealSummary) {
    const next = favs.some(f => f.id === m.id) ? favs.filter(f => f.id !== m.id) : [{ id: m.id, title: m.title, image: m.image }, ...favs];
    setFavs(next); localStorage.setItem(FAV, JSON.stringify(next));
  }
  const items = mode === 'favs' ? favs : list;

  return (
    <>
      <div className="card stack">
        <div className="row">
          <input className="input grow" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="חיפוש: עוף, סלמון, פסטה…" aria-label="חיפוש מתכון"
            onKeyDown={e => { if (e.key === 'Enter' && q.trim()) { setMode('search'); run(() => search(q)); } }} />
          <button className="btn small" disabled={!q.trim() || busy} onClick={() => { setMode('search'); run(() => search(q)); }}><Icon name="search" size={18} /></button>
        </div>
        <div className="chips" style={{ flexWrap: 'nowrap', overflowX: 'auto', paddingBottom: 4 }}>
          {CATEGORIES.map(([en, he]) => (
            <button key={en} className={`chip ${mode === 'cat' && cat === en ? 'on' : ''}`} style={{ flex: 'none' }} onClick={() => { setMode('cat'); setCat(en); }}>{he}</button>
          ))}
          <button className={`chip ${mode === 'favs' ? 'on' : ''}`} style={{ flex: 'none' }} onClick={() => setMode('favs')}>★ שמורים ({favs.length})</button>
        </div>
        <button className="btn soft small" onClick={surprise}><Icon name="sparkle" size={16} /> הפתיעי אותי</button>
        <div className="faint">מתכונים מהאתר החינמי TheMealDB. הם באנגלית, עם כפתור לתרגום, ובלי ערכים תזונתיים.</div>
      </div>

      {error && <div className="note care small"><Icon name="info" size={18} />{error}</div>}
      {busy && <Empty>טוען מתכונים…</Empty>}
      {!busy && !error && items.length === 0 && <Empty>{mode === 'favs' ? 'עוד לא שמרת מתכונים.' : mode === 'search' ? 'לא נמצאו מתכונים. נסי מילה אחרת (גם באנגלית).' : ''}</Empty>}
      <div className="grid2">
        {items.slice(0, 40).map(m => (
          <button key={m.id} className="card" style={{ padding: 0, overflow: 'hidden', border: 0, textAlign: 'start' }} onClick={() => show(m.id)}>
            <img src={m.image + '/preview'} alt="" loading="lazy" style={{ width: '100%', aspectRatio: '1', objectFit: 'cover', display: 'block' }}
              onError={e => { (e.target as HTMLImageElement).src = m.image; }} />
            <div className="small" style={{ padding: '8px 10px', direction: 'ltr', textAlign: 'left' }}>{m.title}</div>
          </button>
        ))}
      </div>

      <Sheet open={!!open} onClose={() => setOpen(undefined)} title={open && open !== 'loading' ? open.title : undefined}>
        {open === 'loading' && <Empty>טוען מתכון…</Empty>}
        {open && open !== 'loading' && <div className="stack">
          <img src={open.image} alt="" className="photo-lg" />
          <div className="macro">{open.category && <span>{open.category}</span>}{open.area && <span>{open.area}</span>}<span className="tag">באנגלית · בלי ערכים תזונתיים</span></div>
          <div className="row wrap" style={{ gap: 6 }}>
            <a className="btn small soft" href={translateUrl(`${open.title}\n\n${open.ingredients.map(i => `${i.measure} ${i.name}`).join('\n')}\n\n${open.instructions}`)} target="_blank" rel="noopener noreferrer"><Icon name="text" size={16} /> תרגום לעברית</a>
            <button className="btn small ghost" onClick={() => toggleFav(open)}><Icon name="star" size={16} /> {favs.some(f => f.id === open.id) ? 'הסרה מהשמורים' : 'שמירה'}</button>
            {open.youtube && <a className="btn small text" href={open.youtube} target="_blank" rel="noopener noreferrer">סרטון</a>}
          </div>
          <div className="card soft" dir="ltr" style={{ textAlign: 'left' }}>
            <h3>Ingredients</h3>
            {open.ingredients.map((i, k) => <div key={k} className="small">• {i.measure} {i.name}</div>)}
          </div>
          <div className="card soft small" dir="ltr" style={{ textAlign: 'left', whiteSpace: 'pre-line' }}>{open.instructions}</div>
          <button className="btn block ghost" onClick={() => { setOpen(undefined); go('add'); }}><Icon name="plus" /> תיעוד ב"מה אכלתי?"</button>
          {open.source && <a className="faint" href={open.source} target="_blank" rel="noopener noreferrer" style={{ textAlign: 'center' }}>מקור המתכון</a>}
        </div>}
      </Sheet>
    </>
  );
}
