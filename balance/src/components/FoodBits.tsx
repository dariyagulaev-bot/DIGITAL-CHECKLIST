import { useEffect, useMemo, useState } from 'react';
import type { Food, FoodCategory, MealItem, Nutrients, UnitKey } from '../data/types';
import { repo } from '../data/repo';
import { usePhotoUrl } from '../data/hooks';
import { CATEGORY_LABEL, UNIT_LABEL } from '../data/foods';
import { rescaleItem } from '../domain/nutrition';
import { int, one } from '../lib/format';
import { uid } from '../lib/id';
import { Icon } from './Icon';
import { NumField, Sheet } from './ui';

/** Building blocks shared by "מה אכלתי?" and "הארוחות שלי". */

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

export function PhotoInput({ id, onFile, onRemove }: { id?: string; onFile: (f?: File) => void; onRemove: () => void }) {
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

export function FoodPicker({ foods, onPick, onManual, sweetFirst }: { foods: Food[]; onPick: (f: Food) => void; onManual: () => void; sweetFirst?: boolean }) {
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

export function ManualItem({ name, onClose, onSave }: { name: string | null; onClose: () => void; onSave: (i: MealItem) => void }) {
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
