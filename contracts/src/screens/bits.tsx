import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { closeContract, categoryName, reopenContract, renewContract, setPaid, setPayStatus, toggleTask, handleAlert, snoozeAlert } from '../data/actions';
import { purgeFile, store } from '../data/session';
import { readFile, saveFile } from '../data/files';
import { addDays, durationText, fmtDate, fmtDateTime, isISO, localISO, relDays, today } from '../domain/dates';
import { ils, ilsSigned, num, pct, r2 } from '../domain/money';
import { contractTotal, tracking, payValue, suggestRenewal, sumPay, type Pay, type Rec, type Renewal } from '../domain/calc';
import type { Alert } from '../domain/alerts';
import { META, METHODS, DOC_KINDS, PRIORITIES, optLabel } from '../domain/schema';
import type { CRow } from '../domain/stats';
import { platform } from '../platform';
import { ask, Avatar, CatIcon, Decision, Empty, go, guard, L, Menu, nav, openModal, PayPill, Press, StatusPill, toast, useImage, useStore } from '../ui/core';
import { DateIn, editRec, FieldRow, Money, pickFiles, Select, shrink, Text, Toggle } from '../ui/form';

export const person = (id?: string) => store.get('person', id);
export const isLate = (d?: string) => !!d && d < today();
export const openPerson = (id: string, tab?: string) => nav('person', { id, tab });
export const Who = ({ id, sub }: { id: string; sub?: ReactNode }) => { const s = useStore(), p = s.get('person', id); return <span className="who"><Avatar rec={p} size={36} /><span><b>{p?.name ?? '—'}</b><small>{sub ?? s.get('company', p?.companyId)?.name ?? p?.role}</small></span></span>; };

/* ── תשלומים ── */
export const markPaid = (p: Pay) => { setPaid(store, p); toast('סומן כשולם', { undo: () => setPayStatus(store, p, 'open') }); };
export function payModal(p: Pay) { openModal(`${categoryName(store, p.categoryId)} · ${fmtDate(p.due)}`, close => <PayEdit p={p} close={close} />); }
function PayEdit({ p, close }: { p: Pay; close: () => void }) {
  const s = useStore(), ch = s.get('charge', p.chargeId), [v, set] = useState<any>({ paidDate: p.paidDate ?? today(), paidAmount: p.paidAmount ?? r2(p.amount), method: p.rec?.method ?? ch?.method ?? '', ref: p.rec?.ref ?? '', notes: p.rec?.notes ?? '' }), up = (x: any) => set((o: any) => ({ ...o, ...x }));
  const paid = p.status === 'paid';
  return <div><div className="row between payhead"><Who id={p.personId} /><div className="end"><b className="big">{ils(p.amount)}</b><PayPill s={p.status} /></div></div>
    <div className="fields"><FieldRow label="תאריך תשלום בפועל">{id => <DateIn id={id} value={v.paidDate} onChange={x => up({ paidDate: x })} />}</FieldRow><FieldRow label="סכום ששולם">{id => <Money id={id} value={v.paidAmount} onChange={x => up({ paidAmount: x })} />}</FieldRow>
      <FieldRow label="אמצעי תשלום">{id => <Select id={id} value={v.method} onChange={x => up({ method: x })} options={METHODS} />}</FieldRow><FieldRow label="מספר אסמכתה">{id => <Text id={id} value={v.ref} onChange={x => up({ ref: x })} />}</FieldRow><FieldRow label="הערות" wide>{id => <Text long id={id} value={v.notes} onChange={x => up({ notes: x })} />}</FieldRow></div>
    <h4 className="fg">חשבוניות וקבלות</h4><DocList filter={d => d.paymentId === p.id} defaults={{ paymentId: p.id, personId: p.personId, chargeId: p.chargeId, kind: 'invoice' }} compact />
    <div className="actions"><button className="btn primary" onClick={() => { if (!isISO(v.paidDate)) return toast('יש להזין תאריך תשלום', { bad: true }); setPaid(s, p, { ...v, paidAmount: num(v.paidAmount) }); close(); toast(paid ? 'עודכן' : 'סומן כשולם'); }}><L.Check size={17} />{paid ? 'שמירת השינויים' : 'סימון כשולם'}</button>{paid && <button className="btn" onClick={() => { setPayStatus(s, p, 'open'); close(); toast('הוחזר לטרם שולם'); }}>החזרה לטרם שולם</button>}{!paid && p.status !== 'skipped' && <button className="btn ghost" onClick={() => { setPayStatus(s, p, 'skipped'); close(); toast('התשלום בוטל', { undo: () => setPayStatus(s, p, 'open') }); }}>ביטול המועד הזה</button>}{p.status === 'skipped' && <button className="btn" onClick={() => { setPayStatus(s, p, 'open'); close(); }}>שחזור</button>}</div></div>;
}
export function PayList({ ps, who = true, limit = 60, empty = 'אין תשלומים להצגה' }: { ps: Pay[]; who?: boolean; limit?: number; empty?: string }) {
  const s = useStore(), track = tracking(s), [n, set] = useState(limit); if (!ps.length) return <Empty icon={L.Wallet} title={empty} />;
  return <div className="list">{ps.slice(0, n).map(p => <Press key={p.id} className="li" onClick={() => (track ? payModal(p) : openPerson(p.personId, 'categories'))}><CatIcon c={p.categoryId === 'fee' ? { icon: 'coins', color: 'var(--fee)' } : s.get('category', p.categoryId)} /><span className="grow"><b>{categoryName(s, p.categoryId)}</b><small>{who && `${s.get('person', p.personId)?.name} · `}{!track ? fmtDate(p.due) : p.status === 'paid' ? `שולם ${fmtDate(p.paidDate)}` : `${fmtDate(p.due)} · ${relDays(Math.round((Date.parse(p.due) - Date.parse(today())) / 864e5))}`}</small></span><span className="end"><b className="n">{ils(payValue(p))}</b>{track && <PayPill s={p.status} />}</span>{!track ? null : p.status === 'open' || p.status === 'late' ? <button className="btn sm" onClick={e => { e.stopPropagation(); markPaid(p); }}>שולם</button> : <span className="btn-gap" />}</Press>)}
    {ps.length > n && <button className="btn ghost full" onClick={() => set(n + 100)}>הצגת עוד ({ps.length - n})</button>}</div>;
}
export const drillPays = (title: string, ids: string[], all: () => Pay[]) => openModal(title, () => <Drill ids={ids} all={all} />, { size: 'lg' });
function Drill({ ids, all }: { ids: string[]; all: () => Pay[] }) { useStore(); const set = useMemo(() => new Set(ids), [ids]), ps = all().filter(p => set.has(p.id)); return <><p className="muted">{ps.length} רשומות · סך הכול <b>{ils(sumPay(ps))}</b></p><PayList ps={ps} /></>; }

/* ── חוזים ── */
export function ContractList({ rows, empty = 'אין חוזים להצגה', current = true }: { rows: CRow[]; empty?: string; current?: boolean }) {
  if (!rows.length) return <Empty icon={L.FileText} title={empty} />;
  return <div className="scroll"><table className="stack click"><thead><tr><th>עובד / קבלן</th><th>חוזה</th><th>סטטוס</th><th>סיום</th><th>נותרו</th><th>סכום חודשי</th><th>החלטה</th></tr></thead><tbody>{rows.map(r => <tr key={r.c.id} tabIndex={0} onClick={() => openPerson(r.p.id, current ? undefined : 'contract')} onKeyDown={e => { if (e.key === 'Enter') openPerson(r.p.id); }}>
    <td className="main"><Who id={r.p.id} /></td><td data-l="חוזה">{r.c.number || r.c.name || '—'}</td><td data-l="סטטוס"><StatusPill s={r.status} /></td><td data-l="סיום" className="n">{fmtDate(r.c.end)}</td><td data-l="נותרו" className="n">{['closed', 'renewed'].includes(r.status) ? '—' : r.left < 0 ? `פג לפני ${-r.left}` : r.left}</td><td data-l="חודשי" className="n">{ils(r.c.monthly)}</td><td data-l="החלטה">{['closed'].includes(r.status) ? '—' : <Decision v={r.c.decision} />}</td></tr>)}</tbody></table></div>;
}
export const drillContracts = (title: string, rows: CRow[]) => openModal(title, () => <ContractList rows={rows} current={false} />, { size: 'lg' });
export function renewModal(c: Rec) { openModal('חידוש חוזה', close => <Renew c={c} close={close} />, { size: 'lg' }); }
function Renew({ c, close }: { c: Rec; close: () => void }) {
  const [v, set] = useState<Renewal>(() => suggestRenewal(c)), [err, setErr] = useState(''), up = (x: Partial<Renewal>) => { set(o => ({ ...o, ...x })); setErr(''); }, left = num(c.optionsLeft), cur = num(c.monthly), next = num(v.monthly), diff = r2(next - cur);
  const save = () => { try { renewContract(store, c.id, v); close(); toast('החוזה חודש. החוזה הקודם נשמר בהיסטוריה וההתראות עודכנו.'); } catch (e) { setErr((e as Error).message); } };
  return <form onSubmit={e => { e.preventDefault(); save(); }}><div className="compare"><div><small>החוזה הקודם</small><b>{fmtDate(c.start)} – {fmtDate(c.end)}</b><span>{ils(cur)} לחודש</span></div><L.ArrowLeft size={20} /><div className="new"><small>החוזה החדש</small><b>{fmtDate(v.start)} – {fmtDate(v.end)}</b><span>{ils(next)} לחודש {diff !== 0 && <em>({ilsSigned(diff)}, {cur ? pct((diff / cur) * 100) : '—'})</em>}</span></div></div>
    <div className="fields"><FieldRow label="תחילת החוזה החדש" required>{id => <DateIn id={id} value={v.start} onChange={x => up({ start: x ?? '' })} />}</FieldRow><FieldRow label="סיום החוזה החדש" required hint={durationText(v.start, v.end)}>{id => <DateIn id={id} value={v.end} onChange={x => up({ end: x ?? '' })} />}</FieldRow><FieldRow label="שכר / סכום חודשי חדש">{id => <Money id={id} value={v.monthly} onChange={x => up({ monthly: num(x) })} />}</FieldRow>
      <FieldRow label="מספר החוזה החדש">{id => <Text id={id} value={v.number ?? ''} onChange={x => up({ number: x })} />}</FieldRow>
      {c.hasOption && <FieldRow label="מימוש אופציה" hint={left > 0 ? `נותרו ${left}. אחרי המימוש: ${left - (v.useOption ? 1 : 0)}` : 'לא נותרו אופציות'}>{id => <Toggle id={id} value={v.useOption} onChange={x => up({ useOption: x && left > 0 })} />}</FieldRow>}
      {c.hasOption && left - (v.useOption ? 1 : 0) > 0 && <FieldRow label="מועד אחרון לאופציה הבאה">{id => <DateIn id={id} value={v.optionDeadline ?? null} onChange={x => up({ optionDeadline: x })} />}</FieldRow>}
      <FieldRow label="תנאים מעודכנים" wide>{id => <Text long id={id} value={v.terms ?? ''} onChange={x => up({ terms: x })} />}</FieldRow><FieldRow label="הערות לחידוש" wide>{id => <Text long id={id} value={v.notes ?? ''} onChange={x => up({ notes: x })} />}</FieldRow></div>
    <div className="actions">{err && <p className="err" role="alert">{err}</p>}<button className="btn primary"><L.RefreshCw size={17} />חידוש החוזה</button><button type="button" className="btn" onClick={close}>ביטול</button></div></form>;
}
export const newContractModal = (personId: string, from?: Rec) => editRec('contract', null, { title: 'חוזה חדש', skip: ['decision', 'wantExtend', 'wantImprove', 'needRaise', 'proposed', 'proposedTerms', 'changes', 'decisionDate', 'reasons'], defaults: { personId, state: 'active', decision: 'unchecked', settledUntil: addDays(today(), -1), payDay: 10, type: from?.type ?? 'services', monthly: from?.monthly, start: from ? addDays(from.end < today() ? addDays(today(), -1) : from.end, 1) : today() } });
export async function closeContractAsk(c: Rec) { if (await ask('סגירת החוזה', <>החוזה יסומן כ"נסגר", ההתראות שלו ייפסקו ולא ייווצרו תשלומים אחרי היום. כל הנתונים נשמרים ואפשר לפתוח אותו מחדש.</>, { ok: 'סגירת החוזה' })) { closeContract(store, c.id, today()); toast('החוזה נסגר', { undo: () => reopenContract(store, c.id) }); } }
export const totalOf = (c: Rec) => ils(contractTotal(c));

/* ── מסמכים ── */
export function DocList({ filter, defaults = {}, compact }: { filter: (d: Rec) => boolean; defaults?: any; compact?: boolean }) {
  const s = useStore(), docs = s.list('doc').filter(filter).sort((a, b) => (b.at ?? 0) - (a.at ?? 0)), [busy, setBusy] = useState(false), [over, setOver] = useState(false);
  const add = (files: File[], kind?: string) => files.length && guard(async () => { setBusy(true); try { let last = ''; for (const f of files) { const img = /^image\/(jpeg|png|webp)/.test(f.type), big = img && f.size > 1.5e6, data = big ? await shrink(f, 2400) : new Uint8Array(await f.arrayBuffer()), id = await saveFile(s, data); last = s.add('doc', { ...defaults, kind: kind ?? defaults.kind ?? (img ? 'image' : 'other'), name: f.name || `צילום ${fmtDateTime(Date.now())}`, fileId: id, mime: big ? 'image/jpeg' : f.type || 'application/octet-stream', size: data.length, at: Date.now() }); } toast(files.length > 1 ? `${files.length} מסמכים נוספו` : 'המסמך נוסף'); if (files.length === 1 && !compact) editRec('doc', s.get('doc', last)!, { title: 'פרטי המסמך' }); } finally { setBusy(false); } });
  return <div className={`docs ${over ? 'over' : ''}`} onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); void add([...e.dataTransfer.files]); }}>
    <div className="row wrap"><button type="button" className="btn sm" disabled={busy} onClick={async () => add(await pickFiles('', { multiple: true }))}><L.Upload size={16} />{busy ? 'מעלה…' : 'העלאת קבצים'}</button>{platform.kind !== 'windows' && <button type="button" className="btn sm" disabled={busy} onClick={async () => add((await pickFiles('image/*', { capture: true })).map(f => new File([f], `צילום ${localISO()}.jpg`, { type: f.type })))}><L.Camera size={16} />צילום מסמך</button>}{!compact && platform.kind !== 'android' && <span className="muted">אפשר גם לגרור קבצים לכאן</span>}</div>
    {docs.length === 0 ? !compact && <Empty icon={L.FolderOpen} title="אין כאן מסמכים עדיין">העלו חוזה חתום, אישור ביטוח או חשבונית.</Empty> : <div className="docgrid">{docs.map(d => <DocCard key={d.id} d={d} showOwner={!defaults.personId} />)}</div>}</div>;
}
const EXT = (m = '') => (m.includes('pdf') ? 'PDF' : m.startsWith('image/') ? 'תמונה' : m.includes('sheet') || m.includes('excel') ? 'Excel' : m.includes('word') ? 'Word' : 'קובץ');
function DocCard({ d, showOwner }: { d: Rec; showOwner?: boolean }) {
  const s = useStore(), thumb = useImage(d.mime?.startsWith('image/') ? d.fileId : undefined), late = isLate(d.expiry), soon = !late && d.expiry && d.expiry <= addDays(today(), 30);
  const del = async () => { if (await ask('מחיקת מסמך', `המסמך "${d.name}" יימחק מכל המכשירים ולא יהיה אפשר לשחזר אותו.`, { ok: 'מחיקה', danger: true })) { s.remove('doc', d.id); purgeFile(d.fileId); toast('המסמך נמחק'); } };
  return <Press className="doc" onClick={() => viewDoc(d)}><div className="thumb">{thumb ? <img src={thumb} alt="" /> : <><L.FileText size={26} strokeWidth={1.5} /><small>{EXT(d.mime)}</small></>}</div><div className="grow"><b>{d.name}</b><small>{optLabel(DOC_KINDS, d.kind)}{showOwner && d.personId ? ` · ${s.get('person', d.personId)?.name ?? ''}` : ''}</small>{d.expiry && <small className={late ? 'bad' : soon ? 'warn' : ''}>{late ? 'פג תוקף ' : 'בתוקף עד '}{fmtDate(d.expiry)}</small>}</div>
    <Menu items={[{ icon: L.Pencil, label: 'שינוי שם, תפוגה ותזכורת', on: () => editRec('doc', d) }, { icon: L.Download, label: platform.kind === 'android' ? 'שמירה / שיתוף' : 'הורדה', on: () => download(d) }, { icon: L.Trash2, label: 'מחיקה', danger: true, on: del }]} /></Press>;
}
const withExt = (d: Rec) => { if (/\.\w{2,5}$/.test(d.name)) return d.name; const e = ({ 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png' } as any)[d.mime]; return d.name + (e ?? ''); };
const bytesOf = async (d: Rec) => { const b = await readFile(store, d.fileId); if (!b) throw new Error('הקובץ עדיין לא הגיע למכשיר הזה. הוא יופיע אחרי הסנכרון הבא.'); return b; };
const download = (d: Rec) => guard(async () => { if (await platform.saveFile(withExt(d), await bytesOf(d), d.mime)) toast('הקובץ נשמר'); });
export const viewDoc = (d: Rec) => openModal(d.name, () => <Viewer d={d} />, { size: 'lg' });
function Viewer({ d }: { d: Rec }) {
  const box = useRef<HTMLDivElement>(null), [st, set] = useState<string>('load');
  useEffect(() => { let live = true, url = ''; (async () => { const data = await bytesOf(d); if (!live) return; const el = box.current!; el.replaceChildren();
    if (/^image\//.test(d.mime)) { url = URL.createObjectURL(new Blob([data], { type: d.mime })); const i = new Image(); i.src = url; i.alt = d.name; el.append(i); set('ok'); }
    else if (d.mime === 'application/pdf') { const pdf = await import('pdfjs-dist'); (globalThis as any).pdfjsWorker ??= await import('pdfjs-dist/build/pdf.worker.min.mjs'); const doc = await pdf.getDocument({ data }).promise; for (let i = 1; i <= Math.min(doc.numPages, 100) && live; i++) { const p = await doc.getPage(i), v = p.getViewport({ scale: Math.min(2, (el.clientWidth / p.getViewport({ scale: 1 }).width) * Math.min(2, devicePixelRatio)) }), c = document.createElement('canvas'); c.width = v.width; c.height = v.height; el.append(c); await p.render({ canvas: c, viewport: v }).promise; if (i === 1) set('ok'); } }
    else if (/^text\/|json/.test(d.mime)) { const p = document.createElement('pre'); p.textContent = new TextDecoder().decode(data).slice(0, 2e5); el.append(p); set('ok'); } else set('none'); })().catch(e => { console.error(e); set((e as Error).message || 'לא ניתן להציג את הקובץ'); }); return () => { live = false; if (url) URL.revokeObjectURL(url); }; }, [d.fileId]);
  return <div><div className="row wrap"><button className="btn sm" onClick={() => download(d)}><L.Download size={16} />{platform.kind === 'android' ? 'שמירה / שיתוף' : 'הורדה'}</button>{platform.openFile && <button className="btn sm" onClick={() => guard(async () => platform.openFile!(withExt(d), await bytesOf(d), d.mime))}><L.ExternalLink size={16} />פתיחה באפליקציה אחרת</button>}<span className="muted">{((d.size ?? 0) / 1024).toFixed(0)}KB · נוסף {d.at ? fmtDateTime(d.at) : ''}</span></div>{st === 'load' && <p className="muted pad">טוען…</p>}{st === 'none' && <Empty icon={L.FileText} title="אין תצוגה מקדימה לסוג הקובץ הזה">אפשר לשמור אותו ולפתוח בתוכנה המתאימה.</Empty>}{!['load', 'none', 'ok'].includes(st) && <p className="err">{st}</p>}<div ref={box} className="viewer" /></div>;
}

/* ── משימות ── */
export const taskModal = (t: Rec | null, defaults: any = {}) => editRec('task', t, { deletable: true, defaults: { priority: 'normal', status: 'open', due: addDays(today(), 7), ...defaults }, extra: (_v, id) => (id ? <><h4 className="fg">מסמכים מצורפים</h4><DocList compact filter={d => d.taskId === id} defaults={{ taskId: id, personId: t?.personId ?? null }} /></> : <p className="muted">אחרי השמירה אפשר לצרף מסמכים מתוך המשימה.</p>) });
export function TaskList({ tasks, who = true }: { tasks: Rec[]; who?: boolean }) {
  const s = useStore(); if (!tasks.length) return <Empty icon={L.ListChecks} title="אין משימות להצגה" />;
  return <div className="list">{tasks.map(t => { const done = t.status === 'done', docs = s.list('doc').filter(d => d.taskId === t.id).length; return <Press key={t.id} className={`li ${done ? 'dim' : ''}`} onClick={() => taskModal(t)}><button className={`chk ${done ? 'on' : ''}`} aria-label={done ? 'החזרה לפתוחה' : 'סימון כהושלמה'} onClick={e => { e.stopPropagation(); toggleTask(s, t); }}>{done && <L.Check size={15} strokeWidth={3} />}</button><span className="grow"><b className={done ? 'strike' : ''}>{t.title}</b><small>{[who && s.get('person', t.personId)?.name, who && s.get('company', t.companyId)?.name, t.due && `יעד ${fmtDate(t.due)}`, docs > 0 && `${docs} מסמכים`].filter(Boolean).join(' · ')}</small></span>{!done && isLate(t.due) && <span className="pill pay-late"><L.TriangleAlert size={14} />באיחור</span>}{t.status === 'doing' && <span className="pill">בביצוע</span>}{['urgent', 'high'].includes(t.priority) && !done && <span className={`pill pr-${t.priority}`}>{optLabel(PRIORITIES, t.priority)}</span>}</Press>; })}</div>;
}
/* ── התראות ── */
const SEV_IC = { critical: L.CircleAlert, serious: L.TriangleAlert, warning: L.Clock, info: L.Info };
export function AlertList({ items, handled }: { items: Alert[]; handled?: boolean }) {
  const s = useStore(), snooze = (a: Alert) => openModal('דחיית התראה', close => <Snooze onPick={d => { snoozeAlert(s, a.key, d); close(); toast(`נדחתה ל־${fmtDate(d)}`); }} />, { size: 'sm' });
  return <div className="list">{items.map(a => { const I = SEV_IC[a.sev]; return <Press key={a.key} className="li top" onClick={() => go(a.route)}><span className={`sev ${a.sev}`}><I size={18} /></span><span className="grow"><b>{a.title}</b><small className="pre">{a.body}</small></span>{handled ? <button className="btn sm ghost" onClick={e => { e.stopPropagation(); handleAlert(s, a.key, false); }}>החזרה</button> : <span className="row nowrap" onClick={e => e.stopPropagation()}><button className="btn sm" onClick={() => { handleAlert(s, a.key); toast('סומנה כטופלה', { undo: () => handleAlert(s, a.key, false) }); }}><L.Check size={15} /><span className="wide-only">טופלה</span></button><button className="ib" aria-label="דחיית התראה" title="דחייה ליום אחר" onClick={() => snooze(a)}><L.AlarmClock size={18} /></button></span>}</Press>; })}</div>;
}
function Snooze({ onPick }: { onPick: (d: string) => void }) { const [d, set] = useState<string | null>(addDays(today(), 3)); return <div><div className="row wrap">{([[1, 'מחר'], [3, 'בעוד 3 ימים'], [7, 'בעוד שבוע'], [14, 'בעוד שבועיים']] as const).map(([n, l]) => <button key={n} className="btn" onClick={() => onPick(addDays(today(), n))}>{l}</button>)}</div><FieldRow label="או תאריך אחר">{id => <DateIn id={id} value={d} onChange={set} />}</FieldRow><div className="actions"><button className="btn primary" onClick={() => (d && d > today() ? onPick(d) : toast('יש לבחור תאריך עתידי', { bad: true }))}>דחייה</button></div></div>; }

/* ── היסטוריה ── */
export function LogList({ filter, limit = 40, who }: { filter: (l: Rec) => boolean; limit?: number; who?: boolean }) {
  const s = useStore(), [n, set] = useState(limit), l = useMemo(() => s.list('log').filter(filter).sort((a, b) => b.at - a.at), [s.version, filter]);
  if (!l.length) return <Empty icon={L.History} title="אין שינויים מתועדים" />;
  return <div className="log">{l.slice(0, n).map(x => <div key={x.id}><time>{fmtDateTime(x.at)}</time><div><b>{META[x.entity as 'person']?.label}{x.name ? `: ${x.name}` : ''}</b>{who && x.personId && x.entity !== 'person' && <small> · {s.get('person', x.personId)?.name}</small>}<p>{x.field ? <>{x.action !== 'עודכן' && <em>{x.action}. </em>}{x.field}: <s>{x.old || 'ריק'}</s> <L.ArrowLeft size={13} /> <strong>{x.new || 'ריק'}</strong></> : x.action}</p></div><small className="dev">{s.get('device', x.device)?.name ?? ''}</small></div>)}{l.length > n && <button className="btn ghost full" onClick={() => set(n + 100)}>הצגת עוד ({l.length - n})</button>}</div>;
}
