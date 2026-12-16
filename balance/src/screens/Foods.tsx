import { useMemo, useState } from 'react';
import type { Food, FoodCategory, Nutrients } from '../data/types';
import { repo } from '../data/repo';
import { useFoods, useSaved } from '../data/hooks';
import { CATEGORY_LABEL } from '../data/foods';
import { portionItems, sum } from '../domain/nutrition';
import { int, one } from '../lib/format';
import { uid } from '../lib/id';
import { Icon } from '../components/Icon';
import { NumField, Seg, Sheet, Toggle, Top } from '../components/ui';
import { go, toast } from '../router';

export function Foods() {
  const [tab, setTab] = useState<'foods' | 'saved'>('foods');
  return (
    <div className="stack">
      <Top title="מאכלים ומתכונים" back />
      <Seg value={tab} onChange={setTab} options={[['foods', 'מאגר המאכלים'], ['saved', 'ארוחות ומתכונים']]} />
      {tab === 'foods' ? <FoodList /> : <SavedList />}
    </div>
  );
}

function FoodList() {
  const foods = useFoods();
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<Food | 'new'>();
  const list = useMemo(() => foods.filter(f => !q || f.name.includes(q) || f.aliases.some(a => a.includes(q)))
    .sort((a, b) => Number(!!b.custom) - Number(!!a.custom) || a.name.localeCompare(b.name, 'he')), [foods, q]);
  return (
    <>
      <div className="note info small"><Icon name="info" size={18} />המאגר המובנה כולל ערכים משוערים לפי טבלאות תזונה כלליות. אפשר לתקן כל פריט לפי התווית של המוצר שלך.</div>
      <div className="row"><input className="input grow" type="search" placeholder="חיפוש" value={q} onChange={e => setQ(e.target.value)} aria-label="חיפוש" />
        <button className="btn" onClick={() => setEdit('new')}><Icon name="plus" /> חדש</button></div>
      <div className="card list">
        {list.map(f => (
          <button key={f.id} className="li card-link" style={{ background: 'none' }} onClick={() => setEdit(f)}>
            <div className="grow">
              <div>{f.name} {f.custom && <span className="tag sage">שלי</span>} {f.edited && <span className="tag rose">תוקן</span>} {f.favorite && <span className="tag rose">מועדף</span>}</div>
              <div className="faint">{CATEGORY_LABEL[f.category]} · {int(f.per100.kcal)} קק״ל · {one(f.per100.protein)} ג׳ חלבון ל־100</div>
            </div>
            <Icon name="chev" className="chev" />
          </button>
        ))}
      </div>
      <FoodEditor food={edit} onClose={() => setEdit(undefined)} />
    </>
  );
}

const FIELDS: [keyof Nutrients, string][] = [['kcal', 'קלוריות'], ['protein', 'חלבון'], ['carbs', 'פחמימות'], ['fat', 'שומן'], ['fiber', 'סיבים'], ['sugar', 'סוכר'], ['sodium', 'נתרן (מ״ג)']];

function FoodEditor({ food, onClose }: { food?: Food | 'new'; onClose: () => void }) {
  const blank: Food = { id: '', name: '', aliases: [], category: 'other', per100: { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0 }, units: [{ key: 'g', grams: 1 }, { key: 'serving', grams: 100 }], defaultUnit: 'serving', estimate: false, custom: true };
  const [f, setF] = useState<Food>(blank);
  const [key, setKey] = useState<string>();
  const cur = food === 'new' ? 'new' : food?.id;
  if (cur !== key) { setKey(cur); setF(food === 'new' ? blank : food ?? blank); }
  if (!food) return null;
  const serving = f.units.find(u => u.key === 'serving')?.grams;
  return (
    <Sheet open onClose={onClose} title={food === 'new' ? 'מאכל חדש' : f.name}>
      <div className="stack">
        <label className="field"><span>שם</span><input className="input" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></label>
        <label className="field"><span>קטגוריה</span>
          <select className="input" value={f.category} onChange={e => setF({ ...f, category: e.target.value as FoodCategory })}>
            {Object.entries(CATEGORY_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select></label>
        <div className="faint">ערכים ל־100 גרם (כמו בתווית)</div>
        <div className="grid2">
          {FIELDS.map(([k, l]) => (
            <label key={k} className="field"><span>{l}</span>
              <input className="input num" inputMode="decimal" value={f.per100[k] ?? ''} onChange={e => setF({ ...f, per100: { ...f.per100, [k]: e.target.value === '' ? undefined : Number(e.target.value) } })} /></label>
          ))}
        </div>
        <NumField label="גודל מנה" suffix="גרם" value={serving} step={5} min={1} onChange={v => setF({ ...f, units: [...f.units.filter(u => u.key !== 'serving'), { key: 'serving', grams: v ?? 100 }] })} />
        <Toggle label="ירק או פרי" checked={!!f.produce} onChange={v => setF({ ...f, produce: v })} />
        <Toggle label="מתוק" checked={!!f.sweet} onChange={v => setF({ ...f, sweet: v })} />
        <button className="btn block" disabled={!f.name.trim()} onClick={async () => {
          await repo.saveFood({ ...f, id: f.id || 'c:' + uid(), name: f.name.trim(), estimate: false, per100: { ...f.per100, kcal: f.per100.kcal || 0 } });
          toast('נשמר'); onClose();
        }}>שמירה</button>
        {f.custom && f.id && <button className="btn danger block" onClick={async () => { if (confirm('למחוק את המאכל?')) { await repo.deleteFood(f.id); onClose(); } }}>מחיקה</button>}
      </div>
    </Sheet>
  );
}

function SavedList() {
  const saved = useSaved();
  return (
    <>
      <div className="note info small"><Icon name="pot" size={18} />
        <span>כדי ליצור ארוחה קבועה או מתכון: מרכיבים אותו במסך "מה אכלתי?" (את כל הכמויות של הסיר), ולוחצים על הכוכב. במתכון בוחרים לכמה מנות הוא מתחלק.</span></div>
      <button className="btn ghost" onClick={() => go('add')}><Icon name="plus" /> הרכבת ארוחה או מתכון</button>
      <div className="card list">
        {saved.map(s => {
          const per = sum(portionItems(s.items, s.servings, 1).map(i => i.n));
          return (
            <div key={s.id} className="li">
              <div className="grow">
                <div>{s.name} {s.servings > 1 && <span className="tag rose">{s.servings} מנות</span>}</div>
                <div className="faint ellipsis">{s.items.map(i => i.name).join(', ')}</div>
                <div className="faint">{int(per.kcal)} קק״ל · {one(per.protein)} ג׳ חלבון {s.servings > 1 ? 'למנה' : ''}</div>
              </div>
              <button className="icon-btn flat" aria-label="שינוי שם" onClick={async () => { const n = prompt('שם חדש', s.name); if (n?.trim()) await repo.saveSaved({ ...s, name: n.trim() }); }}><Icon name="edit" size={18} /></button>
              <button className="icon-btn flat" aria-label="מחיקה" onClick={async () => { if (confirm('למחוק?')) await repo.deleteSaved(s.id); }}><Icon name="trash" size={18} /></button>
            </div>
          );
        })}
        {!saved.length && <div className="empty">עוד אין ארוחות שמורות</div>}
      </div>
    </>
  );
}
