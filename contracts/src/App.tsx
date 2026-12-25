import { useEffect, useMemo, useRef, useState, type FC } from 'react';
import { clearTarget, syncNow, useSession } from './data/session';
import { kpis } from './domain/stats';
import { contractsOf, tracking } from './domain/calc';
import { DEMO, platform } from './platform';
import { Avatar, back, closeAny, go, L, nav, Overlays, Press, toast, useRoute, useStore } from './ui/core';
import { editRec } from './ui/form';
import { openPerson, taskModal } from './screens/bits';
import { Gate } from './screens/GateSwitch';
import { Home } from './screens/Home';
import { Companies, newPersonModal, People } from './screens/People';
import { Person, reminderModal } from './screens/Person';
import { Alerts, ArchiveScreen, Categories, Contracts, Docs, Payments, Renewals, Tasks } from './screens/Lists';
import { Stats } from './screens/Stats';
import { CalendarScreen } from './screens/Calendar';
import { Simulator } from './screens/Simulator';
import { Reports } from './screens/Reports';
import { Settings } from './screens/Settings';

/** מסך חדש = שורה אחת כאן. התפריט, הניווט והחיפוש נבנים מהרשימה. */
const SCREENS: { id: string; label: string; icon: L.LucideIcon; el: FC; badge?: 'alerts' | 'late' | 'tasks' }[] = [
  { id: 'home', label: 'מסך הבית', icon: L.House, el: Home }, { id: 'people', label: 'עובדים וקבלנים', icon: L.Users, el: People }, { id: 'companies', label: 'חברות', icon: L.Building2, el: Companies }, { id: 'contracts', label: 'ניהול חוזים', icon: L.FileText, el: Contracts }, { id: 'renewals', label: 'חידושים והארכות', icon: L.RefreshCw, el: Renewals },
  { id: 'payments', label: 'תשלומים והוצאות', icon: L.Wallet, el: Payments, badge: 'late' }, { id: 'categories', label: 'ניהול קטגוריות', icon: L.FolderTree, el: Categories }, { id: 'stats', label: 'גרפים וסטטיסטיקות', icon: L.ChartPie, el: Stats }, { id: 'calendar', label: 'לוח שנה וגאנט', icon: L.CalendarDays, el: CalendarScreen }, { id: 'simulator', label: 'סימולטור עלויות', icon: L.Calculator, el: Simulator },
  { id: 'alerts', label: 'מרכז התראות', icon: L.Bell, el: Alerts, badge: 'alerts' }, { id: 'docs', label: 'ניהול מסמכים', icon: L.Folder, el: Docs }, { id: 'tasks', label: 'משימות', icon: L.ListChecks, el: Tasks, badge: 'tasks' }, { id: 'archive', label: 'ארכיון', icon: L.Archive, el: ArchiveScreen }, { id: 'reports', label: 'דוחות', icon: L.ClipboardList, el: Reports }, { id: 'settings', label: 'הגדרות', icon: L.Settings, el: Settings },
];
/** התפריט היומיומי. השאר נפתח ב"עוד". */
const MAIN = ['home', 'people', 'companies', 'contracts', 'renewals', 'payments', 'stats', 'calendar', 'docs', 'settings'];
export function App() { const s = useSession(); return <>{s.phase !== 'ready' || s.recovery ? <><Gate /><Overlays /></> : <Frame />}</>; }
function Frame() {
  const [phone, setPhone] = useState(false);
  return <div className={phone ? 'stage' : 'stage off'}>{DEMO && <button className="previewbtn" onClick={() => setPhone(!phone)}>{phone ? <L.Monitor size={16} /> : <L.Smartphone size={16} />}{phone ? 'חזרה לתצוגת מחשב' : 'תצוגת טלפון'}</button>}<div className="app"><Main /></div></div>;
}
function Main() {
  const s = useStore(), r = useRoute(), ss = useSession(), [search, setSearch] = useState(false), [menu, setMenu] = useState(false), main = useRef<HTMLElement>(null), k = kpis(s), set = s.get('settings', 'settings'), cur = r.name === 'person' ? 'people' : r.name, S = SCREENS.find(x => x.id === cur) ?? SCREENS[0], El = r.name === 'person' ? Person : S.el, name = set?.systemName || 'חוזית';
  useEffect(() => { main.current?.scrollTo(0, 0); setMenu(false); setSearch(false); }, [r.name, r.id]);
  useEffect(() => { platform.onBack?.(() => { if (closeAny()) return true; return back(); }); const h = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearch(true); } if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); back(); } }; window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, []);
  useEffect(() => { if (ss.target) { go(ss.target); clearTarget(); } }, [ss.target]);
  useEffect(() => { document.title = name; }, [name]);
  const label = (x: (typeof SCREENS)[0]) => (x.id === 'payments' && !tracking(s) ? 'עלויות' : x.label), [more, setMore] = useState(false), rest = more || !MAIN.includes(S.id);
  const badge = (b?: string) => (b && (k as any)[b] ? <i className={`bdg ${b === 'tasks' ? 'soft' : ''}`}>{(k as any)[b]}</i> : null), bad = ss.remotes.some(x => x.ok === false), Brand = <><Avatar rec={{ logo: set?.logo }} name={name} size={34} /><b>{name}</b></>;
  const item = (x: (typeof SCREENS)[0]) => <button key={x.id} className={cur === x.id ? 'on' : ''} aria-current={cur === x.id ? 'page' : undefined} onClick={() => { nav(x.id); setMenu(false); }}><x.icon size={19} strokeWidth={1.8} /><span>{label(x)}</span>{badge(x.badge)}</button>;
  const Sync = ss.remotes.length > 0 && <button className={`ib sync ${bad ? 'off' : ''}`} title={bad ? 'אין חיבור. השינויים נשמרים ויסתנכרנו כשהחיבור יחזור' : 'מסונכרן'} aria-label="מצב סנכרון" onClick={() => { void syncNow(); nav('settings', { tab: 'sync' }); }}>{ss.syncing ? <L.RefreshCw size={18} className="spin" /> : bad ? <L.CloudOff size={18} /> : <L.CloudCheck size={18} />}</button>;
  const list = <>{MAIN.map(id => item(SCREENS.find(x => x.id === id)!))}<button className="more" aria-expanded={rest} onClick={() => setMore(!rest)}><L.ChevronDown size={19} strokeWidth={1.8} style={rest ? { transform: 'rotate(180deg)' } : undefined} /><span>עוד</span></button>{rest && SCREENS.filter(x => !MAIN.includes(x.id)).map(item)}</>;
  return <><aside className="side"><div className="brand">{Brand}</div><nav>{list}</nav></aside>
    <div className="col"><header className="top">{r.name === 'person' || r.name !== 'home' ? <button className="ib narrow-only" aria-label="חזרה" onClick={() => back()}><L.ArrowRight size={20} /></button> : <span className="narrow-only brand-s"><Avatar rec={{ logo: set?.logo }} name={name} size={30} /></span>}<b className="narrow-only grow tt-m">{r.name === 'home' ? name : r.name === 'person' ? s.get('person', r.id)?.name : label(S)}</b><button className="gsearch" onClick={() => setSearch(true)}><L.Search size={17} /><span>חיפוש עובד, חברה, חוזה, מסמך…</span><kbd>Ctrl K</kbd></button><span className="grow wide-only" />{Sync}<button className="ib" aria-label={`התראות, ${k.alerts} פתוחות`} onClick={() => nav('alerts')}><L.Bell size={19} />{k.alerts > 0 && <i className="dot-n">{k.alerts > 99 ? '99+' : k.alerts}</i>}</button><Quick /></header>
      {s.saveError && <div className="savebad" role="alert"><L.TriangleAlert size={17} />{s.saveError}</div>}<main ref={main}><div className="view" key={r.name + (r.id ?? '') + JSON.stringify(r.q ?? '')}><El /></div></main>
      <nav className="bottom" aria-label="ניווט">{['home', 'people', 'payments', 'calendar'].map(id => { const x = SCREENS.find(y => y.id === id)!; return <button key={id} className={cur === id ? 'on' : ''} onClick={() => nav(id)}><x.icon size={21} strokeWidth={1.8} /><span>{{ home: 'בית', people: 'עובדים', payments: tracking(s) ? 'תשלומים' : 'עלויות', calendar: 'לוח וגאנט' }[id]}</span></button>; })}<button className={menu ? 'on' : ''} onClick={() => setMenu(!menu)}><L.Menu size={21} strokeWidth={1.8} /><span>תפריט</span></button></nav></div>
    {menu && <div className="scrim" onClick={() => setMenu(false)}><div className="msheet" role="dialog" aria-label="תפריט" onClick={e => e.stopPropagation()}><nav>{list}</nav></div></div>}{search && <Search close={() => setSearch(false)} />}<Overlays /></>;
}
function Quick() {
  const [on, set] = useState(false), ref = useRef<HTMLDivElement>(null); useEffect(() => { if (!on) return; const h = (e: Event) => { if (!ref.current?.contains(e.target as Node)) set(false); }; window.addEventListener('pointerdown', h, true); return () => window.removeEventListener('pointerdown', h, true); }, [on]);
  const items: [L.LucideIcon, string, () => void][] = [[L.UserPlus, 'עובד / קבלן', newPersonModal], [L.ListChecks, 'משימה', () => taskModal(null)], [L.AlarmClock, 'תזכורת אישית', () => reminderModal(null)], [L.Building2, 'חברה', () => editRec('company', null)], [L.FileUp, 'מסמך', () => { nav('docs'); toast('בחרו "העלאת קבצים"'); }], [L.FolderPlus, 'קטגוריה', () => editRec('category', null, { defaults: { color: '#257de0', icon: 'tag', order: 50 } })]];
  return <div className="menu quick" ref={ref}><button className="btn primary qb" aria-label="הוספה מהירה" aria-expanded={on} onClick={() => set(!on)}><L.Plus size={19} /><span className="wide-only">הוספה מהירה</span></button>{on && <div className="menu-p">{items.map(([I, l, f]) => <button key={l} onClick={() => { set(false); f(); }}><I size={17} />{l}</button>)}</div>}</div>;
}
function Search({ close }: { close: () => void }) {
  const s = useStore(), [q, set] = useState(''), [i, setI] = useState(0), t = q.trim().toLowerCase();
  const res = useMemo(() => { if (!t) return []; const has = (...x: any[]) => x.some(v => String(v ?? '').toLowerCase().includes(t)), out: { k: string; icon: L.LucideIcon; t: string; d: string; go: () => void }[] = [];
    for (const p of s.list('person')) { const cs = contractsOf(s, p.id), c = cs.find(x => has(x.number, x.name)), co = s.get('company', p.companyId)?.name; if (has(p.name, p.idNo, p.phone, p.email, p.role, co) || c) out.push({ k: p.id, icon: c && !has(p.name) ? L.FileText : L.User, t: p.name, d: [co, p.role, (c ?? cs[0])?.number, p.archivedAt && 'בארכיון'].filter(Boolean).join(' · '), go: () => openPerson(p.id) }); }
    for (const c of s.list('company')) if (has(c.name, c.regNo, c.contact)) out.push({ k: c.id, icon: L.Building2, t: c.name, d: 'חברה', go: () => { nav('companies'); editRec('company', c); } });
    for (const x of s.list('task')) if (has(x.title, x.desc)) out.push({ k: x.id, icon: L.ListChecks, t: x.title, d: 'משימה', go: () => { nav('tasks'); taskModal(x); } }); for (const d of s.list('doc')) if (has(d.name)) out.push({ k: d.id, icon: L.File, t: d.name, d: `מסמך · ${s.get('person', d.personId)?.name ?? ''}`, go: () => (d.personId ? openPerson(d.personId, 'docs') : nav('docs')) });
    for (const n of s.list('note')) if (has(n.text)) out.push({ k: n.id, icon: L.NotebookPen, t: n.text.slice(0, 60), d: `הערה · ${s.get('person', n.personId)?.name ?? ''}`, go: () => openPerson(n.personId, 'notes') }); for (const x of SCREENS) if (has(x.label)) out.push({ k: x.id, icon: x.icon, t: x.label, d: 'מסך', go: () => nav(x.id) }); return out.slice(0, 30); }, [t, s.version]);
  const pick = (n: number) => { const r = res[n]; if (r) { close(); r.go(); } };
  return <div className="scrim top" onClick={close}><div className="sbox" role="dialog" aria-label="חיפוש" onClick={e => e.stopPropagation()}><label className="search"><L.Search size={19} /><input autoFocus value={q} placeholder="שם, חברה, מספר חוזה, משימה, מסמך…" onChange={e => { set(e.target.value); setI(0); }} onKeyDown={e => { if (e.key === 'Escape') close(); if (e.key === 'ArrowDown') { e.preventDefault(); setI(Math.min(res.length - 1, i + 1)); } if (e.key === 'ArrowUp') { e.preventDefault(); setI(Math.max(0, i - 1)); } if (e.key === 'Enter') pick(i); }} /><button className="ib" aria-label="סגירה" onClick={close}><L.X size={18} /></button></label><div className="list">{res.map((r, n) => <Press key={r.k} className={`li ${n === i ? 'sel' : ''}`} onClick={() => pick(n)}><r.icon size={18} className="muted" /><span className="grow"><b>{r.t}</b><small>{r.d}</small></span></Press>)}{t && !res.length && <p className="muted pad">לא נמצאו תוצאות עבור "{q}"</p>}</div></div></div>;
}
