import { useState } from 'react';
import { Icon } from '../components/Icon';
import { Field, Seg, Sheet, Top } from '../components/ui';
import { useHome } from '../data/hooks';
import { newId, put, useKind } from '../data/store';
import { BANK, LEVEL_LABELS, SCENARIO_LABELS } from '../../shared/phrasebank';
import { render } from '../../shared/tease';
import type { NagLevel, PhraseOverride } from '../../shared/types';
import { NUDGE_CATS, nudgeCat } from '../../shared/nudgebank';
import type { Route } from '../router';

const isNb = (s: string) => s.startsWith('nb_');
const bankOf = (s: string) => (isNb(s) ? nudgeCat(s.slice(3)).lines : BANK[s] ?? []);
const LABELS: Record<string, string> = { ...Object.fromEntries(NUDGE_CATS.map(c => [`nb_${c.id}`, `${c.emoji} ${c.name}`])), ...SCENARIO_LABELS };
import { toast } from '../router';

export function Phrases({ route }: { route: Route }) {
  const { members } = useHome();
  const overrides = useKind('phrase');
  const [scenario, setScenario] = useState(route.q.get('cat') ?? 'nb_clean');
  const [edit, setEdit] = useState<{ id?: string; text: string; level: NagLevel } | null>(null);
  const [showOff, setShowOff] = useState(false);
  const ov = new Map(overrides.map(o => [o.id, o]));
  const L = members[0], G = members[1] ?? members[0];
  const sample = (t: string) => render(t, {
    vars: { L: L.name, G: G.name, H: G.name, name: G.name, partner: L.name, me: L.name, sender: L.name, lp: 72, gp: 28, lc: 13, gc: 5, pct: 28, opct: 72, c: 5, oc: 13, gap: 44, mpct: 35, mopct: 65, mc: 21, moc: 39, open: 4, daysLeft: 3, item: 'ביצים', weeks: 3, gprev: 18, task: '״ניקוי חלונות״', taskb: 'ניקוי חלונות', days: 7, total: 18, before: 20, now: 52 },
    genders: { to: G.gender, L: L.gender, G: G.gender, H: G.gender, P: L.gender, S: L.gender }
  });
  const builtIn = bankOf(scenario).map((p, i) => ({ id: `${scenario}.${i}`, t: ov.get(`${scenario}.${i}`)?.text ?? p.t, l: (ov.get(`${scenario}.${i}`)?.level ?? p.l) as NagLevel, custom: false, o: ov.get(`${scenario}.${i}`) }));
  const custom = overrides.filter(o => o.custom && o.scenario === scenario && !o.deleted).map(o => ({ id: o.id, t: o.text ?? '', l: (o.level ?? 3) as NagLevel, custom: true, o }));
  const all = [...custom, ...builtIn].filter(p => showOff || !(p.o?.disabled || p.o?.deleted));
  const upd = (id: string, data: Partial<PhraseOverride>) => put('phrase', id, { ...(ov.get(id) ?? {}), ...data, id });

  return (
    <div className="stack">
      <Top title="משפטי נדנוד" sub={`${Object.values(BANK).reduce((x, l) => x + l.length, 0) + NUDGE_CATS.reduce((x, c) => x + c.lines.length, 0)} משפטים מובנים · ${overrides.filter(o => o.custom && !o.deleted).length} שלכם`} back="#/more">
        <button className="icon-btn" onClick={() => setEdit({ text: '', level: 3 })} aria-label="משפט חדש"><Icon name="plus" size={20} /></button>
      </Top>
      <select className="select" value={scenario} onChange={e => setScenario(e.target.value)}>
        <optgroup label="בנק ״שגר נדנוד״">
          {NUDGE_CATS.map(c => `nb_${c.id}`).map(k => <option key={k} value={k}>{LABELS[k]} ({bankOf(k).length + overrides.filter(o => o.custom && o.scenario === k && !o.deleted).length})</option>)}
        </optgroup>
        <optgroup label="התראות אוטומטיות וסיכומים">
          {Object.entries(SCENARIO_LABELS).map(([k, v]) => <option key={k} value={k}>{v} ({bankOf(k).length + overrides.filter(o => o.custom && o.scenario === k && !o.deleted).length})</option>)}
        </optgroup>
      </select>
      <div className="row between"><span className="small muted">{isNb(scenario) ? 'תצוגה עם השמות ונתונים לדוגמה. בשליחה נכנסים הנתונים האמיתיים.' : <>תצוגה עם השמות שלכם. {'{G}'} = מי מאחור, {'{L}'} = מי מוביל/ה.</>}</span><button className="btn xs ghost" onClick={() => setShowOff(!showOff)}>{showOff ? 'הסתרת מושבתים' : 'הצגת מושבתים'}</button></div>
      <div className="card pad0 list">
        {all.map(p => {
          const off = p.o?.disabled || p.o?.deleted;
          return (
            <div key={p.id} className="li" style={{ alignItems: 'flex-start', opacity: off ? 0.45 : 1 }}>
              <span className="pill" title={LEVEL_LABELS[p.l]}>{p.l}</span>
              <div className="grow small">{sample(p.t)}{p.custom && <span className="pill daria" style={{ marginInlineStart: 6 }}>שלכם</span>}</div>
              <button className="icon-btn sm flat" style={{ color: p.o?.favorite ? 'var(--warn)' : undefined }} onClick={() => upd(p.id, { favorite: !p.o?.favorite })} aria-label="מועדף"><Icon name="star" size={17} fill={!!p.o?.favorite} /></button>
              <button className="icon-btn sm flat" onClick={() => setEdit({ id: p.id, text: p.t, level: p.l })} aria-label="עריכה"><Icon name="edit" size={17} /></button>
              <button className="icon-btn sm flat" onClick={() => { void upd(p.id, p.custom ? { deleted: true } : { disabled: !off }); if (!off) toast(p.custom ? 'נמחק' : 'הושבת. לא יישלח יותר'); }} aria-label={off ? 'הפעלה' : 'השבתה'}><Icon name={off ? 'eye' : 'eye-off'} size={17} /></button>
            </div>
          );
        })}
      </div>
      <p className="muted tiny">המשפטים נבחרים לפי התרחיש האמיתי (מי מוביל, כמה שבועות, שיפור, איחור), לפי רמת הנדנוד של מי שמקבל, ובלי לחזור על משפט שנשלח לאחרונה. מועדפים מופיעים יותר.</p>
      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'עריכת משפט' : 'משפט חדש'}>
        {edit && (
          <div className="stack">
            <Field label="תרחיש"><select className="select" value={scenario} disabled={!!edit.id} onChange={e => setScenario(e.target.value)}>{Object.entries(LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            <Field label="המשפט" hint={isNb(scenario) ? 'משתנים: {name} מי שמקבל, {me} מי ששולח, {task} המטלה, {days} ימי איחור, {item} המוצר, {pct} {opct} אחוזי השבוע שלו/שלך, {weeks} שבועות ברצף שאת/ה מוביל/ה, {open} מטלות פתוחות. לשון המקבל: [נקבה|זכר], לשון השולח: [S:נקבה|זכר]' : 'אפשר להשתמש ב: {G} מי מאחור, {L} מי מוביל/ה, {name} מי שמקבל, {partner} בן/בת הזוג, {lp} {gp} אחוזים, {lc} {gc} מספר מטלות, {weeks} שבועות ברצף, {task} המטלה, {days} ימי איחור. לשון: [נקבה|זכר]'}>
              <textarea className="input" value={edit.text} onChange={e => setEdit({ ...edit, text: e.target.value })} />
            </Field>
            {edit.text && <div className="quip" style={{ marginTop: 0 }}><span className="q">״</span><span>{sample(edit.text)}</span></div>}
            <Field label={`רמה: ${LEVEL_LABELS[edit.level]}`}><Seg value={edit.level} onChange={level => setEdit({ ...edit, level })} options={[1, 2, 3, 4, 5].map(v => ({ v: v as NagLevel, label: String(v) }))} /></Field>
            <button className="btn primary block" disabled={!edit.text.trim()} onClick={async () => {
              if (edit.id) await upd(edit.id, { text: edit.text.trim(), level: edit.level });
              else await put('phrase', newId('ph-c'), { custom: true, scenario, text: edit.text.trim(), level: edit.level });
              setEdit(null); toast('נשמר');
            }}>שמירה</button>
          </div>
        )}
      </Sheet>
    </div>
  );
}
