import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type CSSProperties } from 'react';
import * as L from 'lucide-react';
import { store } from '../data/session';
import { readFile } from '../data/files';
import { DECISION_DOT, DECISIONS, optLabel } from '../domain/schema';
import { PAY_LABEL, STATUS_LABEL, type ContractStatus, type PayStatus } from '../domain/calc';

/* ── אייקונים ── */
export const ICONS = { briefcase: L.Briefcase, shield: L.Shield, home: L.House, landmark: L.Landmark, zap: L.Zap, droplet: L.Droplet, wrench: L.Wrench, broom: L.Sparkles, wifi: L.Wifi, phone: L.Phone, car: L.Car, truck: L.Truck, key: L.Key, leaf: L.Leaf, flame: L.Flame, trash: L.Trash2, camera: L.Camera, heart: L.Heart, book: L.BookOpen, cart: L.ShoppingCart, tag: L.Tag, coins: L.Coins, hammer: L.Hammer, sun: L.Sun } as Record<string, L.LucideIcon>;
export const CatIcon = ({ c, size = 18 }: { c?: any; size?: number }) => { const I = ICONS[c?.icon] ?? L.Tag; return <span className="cat-ic" style={{ '--c': c?.color ?? '#6b7a91' } as CSSProperties}><I size={size} strokeWidth={1.9} /></span>; };

/* ── נתיב ── */
export interface Route { name: string; id?: string; tab?: string; q?: Record<string, any> }
let stack: Route[] = [{ name: 'home' }]; const rs = new Set<() => void>(); const emit = () => rs.forEach(f => f());
export const useRoute = () => useSyncExternalStore(f => { rs.add(f); return () => { rs.delete(f); }; }, () => stack[stack.length - 1]);
export function nav(name: string, x: Omit<Route, 'name'> = {}) { closeAll(); const r = { name, ...x }, cur = stack[stack.length - 1]; stack = cur.name === name && cur.id === x.id ? [...stack.slice(0, -1), r] : [...stack.slice(-40), r]; emit(); }
export function back(): boolean { if (modals.length) { closeTop(); return true; } if (stack.length > 1) { stack = stack.slice(0, -1); emit(); return true; } if (stack[0].name !== 'home') { stack = [{ name: 'home' }]; emit(); return true; } return false; }
export const go = (r: { name: string; id?: string; tab?: string }) => (r.name === 'tasks' || r.name === 'person' ? nav(r.name, { id: r.id, tab: r.tab }) : nav(r.name));

export const useStore = () => { useSyncExternalStore(store.subscribe, () => store.version); return store; };

/* ── חלונות ── */
interface Modal { id: number; title: ReactNode; body: (close: () => void) => ReactNode; size?: 'sm' | 'lg'; onClose?: () => void }
let modals: Modal[] = [], mid = 0; const ms = new Set<() => void>(); const memit = () => ms.forEach(f => f());
export function openModal(title: ReactNode, body: Modal['body'], o: { size?: Modal['size']; onClose?: () => void } = {}) { const id = ++mid; modals = [...modals, { id, title, body, ...o }]; memit(); return () => closeId(id); }
function closeId(id: number) { const m = modals.find(x => x.id === id); if (!m) return; modals = modals.filter(x => x.id !== id); memit(); m.onClose?.(); }
const closeTop = () => { const m = modals[modals.length - 1]; if (m) closeId(m.id); };
const closeAll = () => { while (modals.length) closeTop(); };
export const ask = (title: string, text: ReactNode, o: { ok?: string; danger?: boolean } = {}) => new Promise<boolean>(res => {
  let ans = false;
  openModal(title, close => <><div className="ask">{text}</div><div className="actions"><button className={`btn ${o.danger ? 'danger' : 'primary'}`} autoFocus onClick={() => { ans = true; close(); }}>{o.ok ?? 'אישור'}</button><button className="btn" onClick={close}>ביטול</button></div></>, { size: 'sm', onClose: () => res(ans) });
});
interface Toast { id: number; text: string; undo?: () => void; bad?: boolean }
let toasts: Toast[] = [];
export function toast(text: string, o: { undo?: () => void; bad?: boolean } = {}) { const t = { id: ++mid, text, ...o }; toasts = [...toasts.slice(-2), t]; memit(); setTimeout(() => { toasts = toasts.filter(x => x !== t); memit(); }, o.undo || o.bad ? 7000 : 3000); }
export const guard = async (fn: () => unknown) => { try { return await fn(); } catch (e) { toast((e as Error)?.message || 'הפעולה נכשלה', { bad: true }); console.error(e); } };
let snap = 0; const mv = () => snap;
export function Overlays() {
  useSyncExternalStore(f => { const g = () => { snap++; f(); }; ms.add(g); return () => { ms.delete(g); }; }, mv);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') closeTop(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []);
  return <>
    {modals.map(m => <div key={m.id} className="scrim" onPointerDown={e => { if (e.target === e.currentTarget) (e.currentTarget as any)._d = 1; }} onClick={e => { if (e.target === e.currentTarget && (e.currentTarget as any)._d) closeId(m.id); }}>
      <ModalBox m={m} /></div>)}
    <div className="toasts" role="status">{toasts.map(t => <div key={t.id} className={`toast ${t.bad ? 'bad' : ''}`}>{t.bad ? <L.CircleAlert size={18} /> : <L.Check size={18} />}<span>{t.text}</span>{t.undo && <button onClick={() => { t.undo!(); toasts = toasts.filter(x => x !== t); memit(); }}>ביטול הפעולה</button>}</div>)}</div>
  </>;
}
function ModalBox({ m }: { m: Modal }) {
  const ref = useRef<HTMLDivElement>(null); useEffect(() => { const p = document.activeElement as HTMLElement | null; if (!ref.current?.contains(p)) ref.current?.focus(); return () => p?.focus?.(); }, []);
  return <div ref={ref} tabIndex={-1} className={`modal ${m.size ?? ''}`} role="dialog" aria-modal="true" aria-label={typeof m.title === 'string' ? m.title : undefined}><header><h2>{m.title}</h2><button className="ib" aria-label="סגירה" onClick={() => closeId(m.id)}><L.X size={20} /></button></header><div className="modal-body">{m.body(() => closeId(m.id))}</div></div>;
}

/* ── רכיבים קטנים ── */
const ST_IC: Record<ContractStatus, L.LucideIcon> = { green: L.CircleCheck, yellow: L.Clock, orange: L.TriangleAlert, expired: L.CircleX, closed: L.CircleMinus, renewed: L.History, future: L.CalendarClock };
export const StatusPill = ({ s }: { s: ContractStatus }) => { const I = ST_IC[s]; return <span className={`pill st-${s}`}><I size={14} />{STATUS_LABEL[s]}</span>; };
const PAY_IC: Record<PayStatus, L.LucideIcon> = { paid: L.CircleCheck, open: L.Clock, late: L.TriangleAlert, skipped: L.CircleMinus };
export const PayPill = ({ s }: { s: PayStatus }) => { const I = PAY_IC[s]; return <span className={`pill pay-${s}`}><I size={14} />{PAY_LABEL[s]}</span>; };
export const Decision = ({ v }: { v?: string }) => <span className="dec">{DECISION_DOT[v || 'unchecked']} {optLabel(DECISIONS, v || 'unchecked')}</span>;
export const Empty = ({ icon: I = L.Inbox, title, children }: { icon?: L.LucideIcon; title: string; children?: ReactNode }) => <div className="empty"><I size={30} strokeWidth={1.5} /><b>{title}</b>{children && <div>{children}</div>}</div>;
export const Card = ({ title, right, children, className = '', pad = true }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) => <section className={`card ${className}`}>{title && <div className="card-h"><h3>{title}</h3>{right}</div>}<div className={pad ? 'card-b' : ''}>{children}</div></section>;
export const Head = ({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children?: ReactNode }) => <div className="head"><div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>{children && <div className="head-a">{children}</div>}</div>;
export const Seg = ({ value, onChange, items, label }: { value: string; onChange: (v: string) => void; items: readonly (readonly [string, ReactNode])[]; label?: string }) => <div className="seg" role="group" aria-label={label}>{items.map(([k, l]) => <button key={k} aria-pressed={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>{l}</button>)}</div>;
export const Bar = ({ v, tone }: { v: number; tone?: string }) => <div className={`bar ${tone ?? ''}`} role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${v}%` }} /></div>;
export function Menu({ items, label = 'פעולות נוספות', icon }: { items: ({ icon: L.LucideIcon; label: string; on: () => void; danger?: boolean } | false | undefined)[]; label?: string; icon?: ReactNode }) {
  const [on, set] = useState(false), ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!on) return; const h = (e: Event) => { if (!ref.current?.contains(e.target as Node)) set(false); }; window.addEventListener('pointerdown', h, true); return () => window.removeEventListener('pointerdown', h, true); }, [on]);
  return <div className="menu" ref={ref}><button className="ib" aria-label={label} aria-expanded={on} onClick={e => { e.stopPropagation(); set(!on); }}>{icon ?? <L.EllipsisVertical size={19} />}</button>{on && <div className="menu-p" role="menu">{items.map((i, k) => i && <button role="menuitem" key={k} className={i.danger ? 'danger' : ''} onClick={e => { e.stopPropagation(); set(false); i.on(); }}><i.icon size={17} />{i.label}</button>)}</div>}</div>;
}
const urls = new Map<string, string>();
/** תמונה מוצפנת מהמאגר */
export function useImage(fileId?: string): string | undefined {
  const s = useStore(), [u, set] = useState(fileId ? urls.get(fileId) : undefined);
  useEffect(() => { let live = true; if (!fileId) { set(undefined); return; } if (urls.has(fileId)) { set(urls.get(fileId)); return; } readFile(s, fileId).then(b => { if (!b) return; const x = URL.createObjectURL(new Blob([b])); urls.set(fileId, x); if (live) set(x); }).catch(() => {}); return () => { live = false; }; }, [fileId, s.version]);
  return u;
}
export function Avatar({ rec, name, size = 40 }: { rec?: any; name?: string; size?: number }) {
  const u = useImage(rec?.photo ?? rec?.logo), n = name ?? rec?.name ?? '';
  return <span className="av" style={{ width: size, height: size, fontSize: size * 0.38 }}>{u ? <img src={u} alt="" /> : n.split(/\s+/).filter((w: string) => /[\p{L}\d]/u.test(w)).slice(0, 2).map((w: string) => w[0]).join('')}</span>;
}
/** רשימה שניתן לסדר בגרירה (עכבר ומגע) או במקשי החצים */
export function Sortable<T extends { id: string }>({ items, onSort, render, className = '' }: { items: T[]; onSort: (ids: string[]) => void; render: (t: T, handle: ReactNode) => ReactNode; className?: string }) {
  const [ids, set] = useState<string[] | null>(null), [drag, setDrag] = useState<string | null>(null), box = useRef<HTMLDivElement>(null), cur = useRef<string[]>([]);
  const order = ids ?? items.map(i => i.id), by = new Map(items.map(i => [i.id, i])); cur.current = order;
  const move = (id: string, to: number) => { const n = cur.current.filter(x => x !== id); n.splice(Math.max(0, Math.min(n.length, to)), 0, id); return n; };
  return <div ref={box} className={className}>{order.filter(id => by.has(id)).map(id => <div key={id} data-sid={id} className={drag === id ? 'dragging' : ''}>{render(by.get(id)!, <button className="grip" aria-label="גרירה לשינוי הסדר" title="גרירה לשינוי הסדר"
    onPointerDown={e => { e.preventDefault(); e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); set(order); setDrag(id); }}
    onPointerMove={e => { if (drag !== id) return; const els = [...box.current!.children] as HTMLElement[]; const hit = els.findIndex(x => { const r = x.getBoundingClientRect(); return e.clientY >= r.top && e.clientY <= r.bottom && e.clientX >= r.left && e.clientX <= r.right; }); if (hit >= 0 && els[hit].dataset.sid !== id) set(move(id, hit)); }}
    onPointerUp={() => { if (drag !== id) return; setDrag(null); set(null); onSort(cur.current); }} onPointerCancel={() => { setDrag(null); set(null); }}
    onKeyDown={e => { const d = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0; if (d) { e.preventDefault(); onSort(move(id, order.indexOf(id) + d)); } }}><L.GripVertical size={18} /></button>)}</div>)}</div>;
}
export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null), [w, set] = useState(0);
  useLayoutEffect(() => { const el = ref.current; if (!el) return; set(el.clientWidth); const o = new ResizeObserver(() => set(el.clientWidth)); o.observe(el); return () => o.disconnect(); }, []);
  return [ref, w];
}
export const Press = ({ onClick, children, className = '', label }: { onClick: () => void; children: ReactNode; className?: string; label?: string }) => <div role="button" tabIndex={0} aria-label={label} className={`press ${className}`} onClick={onClick} onKeyDown={e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); onClick(); } }}>{children}</div>;
export { L };
export const closeAny = () => { if (!modals.length) return false; closeTop(); return true; };
