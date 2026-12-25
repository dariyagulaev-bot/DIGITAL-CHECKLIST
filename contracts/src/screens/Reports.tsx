import { useEffect, useMemo, useRef, useState } from 'react';
import { store } from '../data/session';
import { readFile } from '../data/files';
import { b64 } from '../data/crypto';
import { defaultCols, personHtml, reportHtml, REPORTS, reportSheet, type ReportOpts } from '../data/reports';
import { writeXlsx } from '../data/xlsx';
import { tracking } from '../domain/calc';
import { addDays, addMonths, monthEnd, MONTHS, today } from '../domain/dates';
import { platform } from '../platform';
import { Card, guard, Head, L, openModal, toast, useStore } from '../ui/core';
import { DateIn, FieldRow, Select } from '../ui/form';
import { PersonCompanyFilter } from './Lists';

const logo = async () => { const id = store.get('settings', 'settings')?.logo; const b = id && (await readFile(store, id)); return b ? `data:image/png;base64,${b64(b)}` : undefined; };
/** במחשב נשמר קובץ PDF ישירות; בטלפון נפתח חלון ההדפסה של Android שבו בוחרים "שמירה כ־PDF". */
const pdf = (name: string, html: string) => (platform.pdf ? platform.pdf(name, html).then(ok => ok && toast('ה־PDF נשמר')) : platform.print!(name, html));
export const printPerson = (id: string) => guard(async () => { const p = store.get('person', id)!, html = personHtml(store, id, await logo()); openModal(`כרטיס מלא: ${p.name}`, () => <><div className="row wrap"><button className="btn primary sm" onClick={() => guard(() => pdf(`כרטיס ${p.name}`, html))}><L.FileDown size={16} />שמירה כ־PDF</button>{platform.print && <button className="btn sm" onClick={() => guard(() => platform.print!(p.name, html))}><L.Printer size={16} />הדפסה</button>}</div><Preview html={html} /></>, { size: 'lg' }); });
function Preview({ html }: { html: string }) {
  const f = useRef<HTMLIFrameElement>(null), [k, set] = useState({ z: 1, h: 600 }), W = html.includes('landscape') ? 1000 : 780;
  const fit = () => { const el = f.current!, b = el.contentDocument?.body; if (b) set({ z: Math.min(1, el.parentElement!.clientWidth / W), h: b.scrollHeight + 40 }); };
  useEffect(() => { const el = f.current!, d = el.contentDocument!; d.open(); d.write(html); d.close(); const s = d.createElement('style'); s.textContent = 'body{padding:24px}'; d.head.append(s); fit(); const t = setTimeout(fit, 200), o = new ResizeObserver(fit); o.observe(el.parentElement!); return () => { clearTimeout(t); o.disconnect(); }; }, [html]);
  return <div className="paper" style={{ height: k.h * k.z }}><iframe ref={f} title="תצוגה מקדימה של הדוח" style={{ width: W, height: k.h, transform: `scale(${k.z})` }} /></div>;
}
export function Reports() {
  const s = useStore(), Y = +today().slice(0, 4), [id, setId] = useState('ending'), def = REPORTS.find(r => r.id === id)!, [y, setY] = useState(String(Y)), [m, setM] = useState(today().slice(5, 7)), [days, setDays] = useState('90'), [v, setV] = useState<any>({}), [cu, setCu] = useState<[string, string]>([addMonths(today(), -3), addDays(today(), 30)]), [cols, setCols] = useState<Record<string, string[]>>({}), [img, setImg] = useState<string>();
  const lg = s.get('settings', 'settings')?.logo; useEffect(() => { void logo().then(setImg); }, [lg]);
  const o: ReportOpts = { ...v, days: +days, ...(id === 'payments' ? { from: cu[0], to: cu[1] } : def.period === 'month' ? { from: `${y}-${m}-01`, to: monthEnd(`${y}-${m}`) } : { from: `${y}-01-01`, to: `${y}-12-31` }) };
  const rep = useMemo(() => def.build(s, o), [s.version, id, y, m, days, v, cu]), cs = (cols[id] ?? defaultCols(rep)).filter(k => rep.columns.some(c => c.key === k)), html = useMemo(() => reportHtml(s, rep, cs, img), [rep, cs.join(), img]), name = `${rep.title} ${today()}`;
  return <><Head title="דוחות" sub="בוחרים דוח, מסננים, מסמנים אילו שדות יופיעו ומפיקים" /><div className="rgrid"><div><Card title="סוג הדוח" pad={false}><div className="list">{REPORTS.filter(r => !r.track || tracking(s)).map(r => <button key={r.id} className={`li rtype ${r.id === id ? 'on' : ''}`} aria-pressed={r.id === id} onClick={() => setId(r.id)}><span className="grow"><b>{r.label}</b><small>{r.desc}</small></span></button>)}</div></Card>
    <Card title="סינון"><div className="fields one">{id === 'payments' ? <FieldRow label="טווח תאריכים">{() => <span className="rng"><DateIn value={cu[0]} onChange={x => x && setCu([x, cu[1]])} /> – <DateIn value={cu[1]} onChange={x => x && setCu([cu[0], x])} /></span>}</FieldRow> : (def.period === 'month' || def.period === 'year') && <div className="row nowrap">{def.period === 'month' && <Select label="חודש" value={m} onChange={setM} options={MONTHS.map((x, i) => [String(i + 1).padStart(2, '0'), x])} />}<Select label="שנה" value={y} onChange={setY} options={Array.from({ length: 7 }, (_, i) => [String(Y + 1 - i), String(Y + 1 - i)])} /></div>}{def.period === 'days' && <Select label="טווח" value={days} onChange={setDays} options={[['30', '30 הימים הקרובים'], ['60', '60 הימים הקרובים'], ['90', '90 הימים הקרובים'], ['180', 'חצי שנה קדימה'], ['365', 'שנה קדימה']]} />}<PersonCompanyFilter v={v} on={x => setV({ ...v, ...x })} /></div></Card>
    <Card title="שדות בדוח"><div className="chips">{rep.columns.map(c => <button key={c.key} className={cs.includes(c.key) ? 'on' : ''} aria-pressed={cs.includes(c.key)} onClick={() => { const n = cs.includes(c.key) ? cs.filter(k => k !== c.key) : [...cs, c.key]; if (n.length) setCols({ ...cols, [id]: n }); }}>{c.label}</button>)}</div></Card></div>
    <Card title="תצוגה מקדימה" right={<div className="row nowrap"><button className="btn primary sm" onClick={() => guard(() => pdf(name, html))}><L.FileDown size={16} />PDF</button><button className="btn sm" onClick={() => guard(async () => { if (await platform.saveFile(`${name}.xlsx`, writeXlsx([reportSheet(rep, cs)]), XLSX)) toast('קובץ ה־Excel נשמר'); })}><L.FileSpreadsheet size={16} />Excel</button>{platform.kind !== 'android' && platform.print && <button className="ib" aria-label="הדפסה" onClick={() => guard(() => platform.print!(name, html))}><L.Printer size={18} /></button>}</div>}><Preview html={html} /></Card></div></>;
}
export const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
