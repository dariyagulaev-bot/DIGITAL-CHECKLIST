import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { META, type Field, type Table } from '../domain/schema';
import { fmtDate, isISO, parseDate } from '../domain/dates';
import { num } from '../domain/money';
import { categoriesFor } from '../data/actions';
import { saveFile } from '../data/files';
import { people } from '../domain/stats';
import { store } from '../data/session';
import { tracking, type Rec } from '../domain/calc';
import { Avatar, guard, ICONS, L, openModal, toast, useStore } from './core';

type P<T = any> = { value: T; onChange: (v: T) => void; id?: string; lazy?: boolean };
/** בשמירה אוטומטית (lazy) הערך נשמר ביציאה מהשדה, כדי שיומן השינויים יתעד ערך סופי ולא כל הקשה. */
export function Text({ value, onChange, lazy, id, long, type = 'text', inputMode, placeholder, dir }: P<string> & { long?: boolean; type?: string; inputMode?: any; placeholder?: string; dir?: string }) {
  const [v, set] = useState(value ?? ''), focus = useRef(false), latest = useRef({ v, value, onChange, lazy }); latest.current = { v, value, onChange, lazy };
  useEffect(() => { if (!focus.current || !lazy) set(value ?? ''); }, [value, lazy]);
  const commit = () => { const l = latest.current; if (l.lazy && l.v !== (l.value ?? '')) l.onChange(l.v); };
  useEffect(() => () => commit(), []);
  const p = { id, value: v, placeholder, dir, onFocus: () => { focus.current = true; }, onBlur: () => { focus.current = false; commit(); }, onChange: (e: any) => { set(e.target.value); if (!lazy) onChange(e.target.value); } };
  return long ? <textarea rows={3} {...p} /> : <input type={type} inputMode={inputMode} {...p} onKeyDown={e => { if (e.key === 'Enter') commit(); }} />;
}
export function Money({ value, onChange, lazy, id, int }: P<number | null> & { int?: boolean }) {
  const show = (x: any) => (x === null || x === undefined || x === '' ? '' : num(x).toLocaleString('en-US', { maximumFractionDigits: 2 }));
  const [v, set] = useState(show(value)), focus = useRef(false); useEffect(() => { if (!focus.current) set(show(value)); }, [value]);
  const parse = (s: string) => (s.trim() === '' ? null : Math.max(0, int ? Math.round(num(s)) : num(s)));
  return <span className={int ? 'inp' : 'inp money'}>{!int && <i>₪</i>}<input id={id} inputMode="decimal" dir="ltr" value={v} onFocus={() => { focus.current = true; }} onChange={e => { const t = e.target.value.replace(/[^\d.,]/g, ''); set(t); if (!lazy) onChange(parse(t)); }} onBlur={() => { focus.current = false; const n = parse(v); set(show(n)); if (n !== (value ?? null)) onChange(n); }} onKeyDown={e => { if (e.key === 'Enter' && lazy) onChange(parse(v)); }} /></span>;
}
/** DD/MM/YYYY בהקלדה או מלוח השנה */
export function DateIn({ value, onChange, id }: P<string | null>) {
  const [v, set] = useState(fmtDate(value)), [bad, setBad] = useState(false), nat = useRef<HTMLInputElement>(null);
  useEffect(() => { set(fmtDate(value)); setBad(false); }, [value]);
  const commit = (t: string) => { if (!t.trim()) { setBad(false); if (value) onChange(null); return; } const d = parseDate(t); setBad(!d); if (d && d !== value) onChange(d); if (d) set(fmtDate(d)); };
  return <span className={`inp date ${bad ? 'bad' : ''}`}><input id={id} dir="ltr" inputMode="numeric" placeholder="DD/MM/YYYY" value={v} aria-invalid={bad} onChange={e => { let t = e.target.value.replace(/[^\d/.\-]/g, ''); if (/^\d{2}$/.test(t) && v.length < t.length) t += '/'; if (/^\d{2}\/\d{2}$/.test(t) && v.length < t.length) t += '/'; set(t); if (t.length === 10) commit(t); }} onBlur={() => commit(v)} />
    <button type="button" aria-label="בחירה מלוח שנה" onClick={() => { try { nat.current!.showPicker(); } catch { nat.current!.focus(); } }}><L.Calendar size={17} /></button><input ref={nat} type="date" tabIndex={-1} aria-hidden className="native" value={value && isISO(value) ? value : ''} onChange={e => e.target.value && onChange(e.target.value)} /></span>;
}
export const Toggle = ({ value, onChange, id, label }: P<boolean> & { label?: string }) => <button type="button" id={id} role="switch" aria-checked={!!value} aria-label={label} className={`tg ${value ? 'on' : ''}`} onClick={() => onChange(!value)}><i /></button>;
export const Select = ({ value, onChange, id, options, label }: P<string> & { options: readonly (readonly [string, string])[]; label?: string }) => <span className="inp sel"><select id={id} aria-label={label} value={value ?? ''} onChange={e => onChange(e.target.value)}>{options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select><L.ChevronDown size={16} /></span>;
export const COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647', '#0e3d7e', '#5b6b84'];
export async function pickFiles(accept: string, o: { capture?: boolean; multiple?: boolean } = {}): Promise<File[]> {
  return new Promise(res => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = !!o.multiple; if (o.capture) i.setAttribute('capture', 'environment'); i.style.display = 'none'; i.onchange = () => { res([...(i.files ?? [])]); i.remove(); }; i.oncancel = () => { res([]); i.remove(); }; document.body.append(i); i.click(); });
}
/** מקטין תמונות גדולות (צילומי טלפון) לפני השמירה */
export async function shrink(f: Blob, max: number, q = 0.85, type = 'image/jpeg'): Promise<Uint8Array> { const b = await createImageBitmap(f), k = Math.min(1, max / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); c.getContext('2d')!.drawImage(b, 0, 0, c.width, c.height); return new Uint8Array(await (await new Promise<Blob>((r, no) => c.toBlob(x => (x ? r(x) : no(new Error('לא ניתן לקרוא את התמונה'))), type, q))).arrayBuffer()); }
const ImageIn = ({ value, onChange }: P<string | null>) => <div className="row"><Avatar rec={{ photo: value }} name=" " size={52} /><button type="button" className="btn sm" onClick={() => guard(async () => { const [f] = await pickFiles('image/*'); if (f) onChange(await saveFile(store, await shrink(f, 512, 0.9, 'image/png'))); })}><L.ImagePlus size={16} />בחירת תמונה</button>{value && <button type="button" className="btn sm ghost" onClick={() => onChange(null)}>הסרה</button>}</div>;

function RefIn({ value, onChange, id, table, personId, self }: P<string | null> & { table: Table; personId?: string; self?: string }) {
  const s = useStore();
  const opts = table === 'person' ? people(s) : table === 'category' ? categoriesFor(s, personId).filter(c => c.id !== self && (!c.hidden || c.id === value)) : [...s.list(table)].sort((a, b) => String(a.name).localeCompare(String(b.name), 'he'));
  const none = table === 'person' ? 'כללי (ללא שיוך)' : 'ללא';
  return <div className="row nowrap"><Select id={id} value={value ?? ''} onChange={v => onChange(v || null)} options={[['', none], ...opts.map(o => [o.id, META[table].title(o)] as [string, string])]} />{(table === 'company' || table === 'category') && !self && <button type="button" className="ib bd" aria-label={`הוספת ${META[table].label}`} onClick={() => editRec(table, null, { defaults: table === 'category' ? { color: COLORS[s.list('category').length % COLORS.length], icon: 'tag', order: 50 + s.list('category').length } : {}, onSaved: onChange })}><L.Plus size={18} /></button>}</div>;
}
export function Input({ f, value, onChange, lazy, id, rec }: P & { f: Field; rec?: any }) {
  switch (f.type) {
    case 'long': return <Text long {...{ value, onChange, lazy, id }} />;
    case 'money': return <Money {...{ value, onChange, lazy, id }} />;
    case 'int': return <Money int {...{ value, onChange, lazy, id }} />;
    case 'date': return <DateIn {...{ value, onChange, id }} />;
    case 'time': return <input id={id} type="time" value={value ?? ''} onChange={e => onChange(e.target.value)} />;
    case 'bool': return <Toggle {...{ value, onChange, id }} />;
    case 'select': return <Select {...{ onChange, id }} value={value ?? ''} options={f.options!.some(o => o[0] === (value ?? '')) ? f.options! : [['', 'בחירה…'], ...f.options!]} />;
    case 'ref': return <RefIn {...{ value, onChange, id }} table={f.ref!} personId={rec?.personId} self={f.key === 'parentId' ? rec?.id ?? 'new' : undefined} />;
    case 'color': return <div className="swatches" id={id}>{COLORS.map(c => <button type="button" key={c} aria-label={`צבע ${c}`} aria-pressed={value === c} className={value === c ? 'on' : ''} style={{ background: c }} onClick={() => onChange(c)} />)}</div>;
    case 'icon': return <div className="swatches ic" id={id}>{Object.entries(ICONS).map(([k, I]) => <button type="button" key={k} aria-label={k} aria-pressed={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}><I size={18} /></button>)}</div>;
    case 'image': return <ImageIn {...{ value, onChange }} />;
    default: return <Text {...{ value, onChange, lazy, id }} type={f.type === 'tel' ? 'tel' : f.type === 'email' ? 'email' : 'text'} dir={f.type === 'tel' || f.type === 'email' ? 'ltr' : undefined} />;
  }
}
export function FieldRow({ label, hint, wide, required, children }: { label: string; hint?: string; wide?: boolean; required?: boolean; children: (id: string) => ReactNode }) { const id = useId(); return <div className={`f ${wide ? 'wide' : ''}`}><label htmlFor={id}>{label}{required && <em> *</em>}</label>{children(id)}{hint && <small>{hint}</small>}</div>; }

/** טופס שנבנה מהסכמה, כולל שדות מותאמים אישית */
export function Fields({ table, value, onChange, lazy, only, skip, catId }: { table: Table; value: any; onChange: (p: Record<string, any>) => void; lazy?: boolean; only?: string[]; skip?: string[]; catId?: string }) {
  const s = useStore(), fs = META[table].fields.filter(f => !f.internal && (!f.track || tracking(s)) && (!only || only.includes(f.key)) && !skip?.includes(f.key) && (!f.when || f.when(value)));
  const defs = only ? [] : s.list('fieldDef').filter(d => d.entity === table && (table !== 'charge' || d.categoryId === (catId ?? value.categoryId))), groups = [...new Set(fs.map(f => f.group ?? ''))];
  const canAdd = !only && ['person', 'contract', 'company', 'charge'].includes(table) && (table !== 'charge' || (catId ?? value.categoryId));
  return <>{groups.map(g => <div key={g}>{g && <h4 className="fg">{g}</h4>}<div className="fields">{fs.filter(f => (f.group ?? '') === g).map(f => <FieldRow key={f.key} label={f.label} hint={f.hint} wide={f.wide || f.type === 'color' || f.type === 'icon'} required={f.required}>{id => <Input f={f} id={id} lazy={lazy} rec={value} value={value[f.key]} onChange={v => onChange({ [f.key]: v })} />}</FieldRow>)}</div></div>)}
    {(defs.length > 0 || canAdd) && <div>{defs.length > 0 && <><h4 className="fg">שדות נוספים</h4><div className="fields">{defs.map(d => <FieldRow key={d.id} label={d.label} wide={d.type === 'long'}>{id => <div className="row nowrap"><Input f={{ key: d.id, label: d.label, type: d.type }} id={id} lazy={lazy} value={value.custom?.[d.id]} onChange={v => onChange({ custom: { ...(value.custom ?? {}), [d.id]: v } })} /><button type="button" className="ib" aria-label={`עריכת השדה ${d.label}`} onClick={() => editRec('fieldDef', d, { deletable: true })}><L.Pencil size={15} /></button></div>}</FieldRow>)}</div></>}
      {canAdd && <button type="button" className="btn sm ghost" onClick={() => editRec('fieldDef', null, { defaults: { type: 'text', entity: table, categoryId: table === 'charge' ? catId ?? value.categoryId : null } })}><L.Plus size={16} />הוספת שדה מותאם אישית</button>}</div>}</>;
}
export function validate(table: Table, v: any): string { for (const f of META[table].fields) if (f.required && !f.internal && (v[f.key] === undefined || v[f.key] === null || String(v[f.key]).trim() === '')) return `יש למלא: ${f.label}`; if (v.start && v.end && v.end < v.start) return 'תאריך הסיום מוקדם מתאריך ההתחלה'; return ''; }

interface EditOpts { defaults?: any; title?: string; onSaved?: (id: string) => void; deletable?: boolean; skip?: string[]; only?: string[]; onDelete?: () => void; extra?: (v: any, id?: string) => ReactNode; catId?: string }
/** חלון עריכה כללי לכל טבלה */
export function editRec(table: Table, rec: Rec | null, o: EditOpts = {}) { openModal(o.title ?? `${rec ? 'עריכת' : 'הוספת'} ${META[table].label}`, close => <Edit {...{ table, rec, o, close }} />); }
function Edit({ table, rec, o, close }: { table: Table; rec: Rec | null; o: EditOpts; close: () => void }) {
  const [v, set] = useState<any>({ ...(o.defaults ?? {}), ...(rec ?? {}) }), [err, setErr] = useState('');
  const save = () => { const e = validate(table, v); if (e) { setErr(e); return; } const { id: _, ...p } = v; const id = rec ? store.put(table, rec.id, p) : store.add(table, p); close(); toast('נשמר'); o.onSaved?.(id); };
  return <form onSubmit={e => { e.preventDefault(); e.stopPropagation(); save(); }}><Fields table={table} value={v} onChange={p => { set((x: any) => ({ ...x, ...p })); setErr(''); }} skip={o.skip} only={o.only} catId={o.catId} />{o.extra?.(v, rec?.id)}<div className="actions">{err && <p className="err" role="alert">{err}</p>}<button className="btn primary">שמירה</button><button type="button" className="btn" onClick={close}>ביטול</button>{rec && o.deletable && <button type="button" className="btn ghost danger end" onClick={() => { close(); if (o.onDelete) o.onDelete(); else removeRec(table, rec.id); }}><L.Trash2 size={16} />מחיקה</button>}</div></form>;
}
export function removeRec(table: Table, id: string) { store.remove(table, id); toast(`${META[table].label} נמחק/ה`, { undo: () => store.restore(table, id) }); }
