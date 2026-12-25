/** גרפים ב־SVG, מימין לשמאל, עם ריחוף, מקלדת, לחיצה לפירוט ותצוגת טבלה. */
import { useEffect, useState, type ReactNode } from 'react';
import { ils, ilsShort, pct } from '../domain/money';
import { L, useWidth } from './core';

export interface Series { key: string; label: string; color: string; values: number[]; dashed?: boolean }
export const SERIES = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s6)', 'var(--s7)', 'var(--s8)'];
const nice = (m: number) => { if (m <= 0) return 1; const p = 10 ** Math.floor(Math.log10(m)), n = m / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; };
export function Tabled({ head, rows, children }: { head: string[]; rows: ReactNode[][]; children: ReactNode }) {
  const [t, set] = useState(false);
  return <div className="chart"><button className="ib tbl" aria-label={t ? 'הצגת הגרף' : 'הצגה כטבלה'} title={t ? 'הצגת הגרף' : 'הצגה כטבלה'} onClick={() => set(!t)}>{t ? <L.ChartColumn size={17} /> : <L.Table2 size={17} />}</button>{t ? <div className="scroll mini"><table><thead><tr>{head.map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table></div> : children}</div>;
}
export const Legend = ({ items }: { items: { label: string; color: string; dashed?: boolean }[] }) => <div className="legend">{items.map(i => <span key={i.label}><i style={i.dashed ? { background: 'none', borderTop: `2px dashed ${i.color}`, height: 0 } : { background: i.color }} />{i.label}</span>)}</div>;

interface XY { labels: string[]; series: Series[]; onPick?: (i: number, s?: string) => void; height?: number; count?: boolean; mark?: number; markLabel?: string }
/** עמודות: מקובצות או מוערמות */
export function Bars({ labels, series, onPick, height = 230, count, stacked, mark, markLabel }: XY & { stacked?: boolean }) {
  const [ref, w] = useWidth<HTMLDivElement>(), [hov, setHov] = useState<number | null>(null);
  const f = count ? String : ilsShort, full = count ? String : ils, P = { t: 18, b: 26, r: count ? 26 : 52, l: 4 };
  const max = nice(Math.max(...labels.map((_, i) => (stacked ? series.reduce((a, s) => a + s.values[i], 0) : Math.max(...series.map(s => s.values[i])))), count ? 1 : 0) * 1.02);
  const H = height - P.t - P.b, W = Math.max(10, w - P.r - P.l), band = W / Math.max(1, labels.length), y = (v: number) => P.t + H - (v / max) * H, x0 = (i: number) => w - P.r - (i + 1) * band;
  const n = stacked ? 1 : series.length, bw = Math.max(3, Math.min(24, (band * 0.72 - (n - 1) * 2) / n)), every = Math.ceil(46 / band), ticks = count && max < 4 ? Array.from({ length: max + 1 }, (_, i) => i / max) : [0, 0.5, 1];
  const rect = (x: number, a: number, b: number, round: boolean) => { const h = Math.max(0, a - b), r = round ? Math.min(4, bw / 2, h) : 0; return `M${x},${a}V${b + r}Q${x},${b} ${x + r},${b}H${x + bw - r}Q${x + bw},${b} ${x + bw},${b + r}V${a}Z`; };
  return <Tabled head={['', ...series.map(s => s.label)]} rows={labels.map((l, i) => [l, ...series.map(s => full(s.values[i]))])}>{series.length > 1 && <Legend items={series} />}
    <div ref={ref} className="plot" style={{ height }} onPointerLeave={() => setHov(null)}>{w > 0 && <svg width={w} height={height} role="img" aria-label="גרף עמודות">
      {ticks.map(t => <g key={t}><line x1={P.l} x2={w - P.r} y1={y(t * max)} y2={y(t * max)} className={t ? 'grid' : 'axis'} /><text x={w - P.r + 6} y={y(t * max) + 4} className="tick" textAnchor="start">{f(Math.round(t * max * 100) / 100)}</text></g>)}
      {mark !== undefined && mark >= 0 && mark < labels.length && <g><rect x={x0(mark)} y={P.t} width={band} height={H} className="now" />{markLabel && <text x={x0(mark) + band / 2} y={12} textAnchor="middle" className="tick">{markLabel}</text>}</g>}
      {labels.map((l, i) => { const cx = x0(i) + band / 2; let base = 0; return <g key={i} opacity={hov === null || hov === i ? 1 : 0.45}>
        {stacked ? series.map((s, k) => { const v = s.values[i]; if (!v) return null; const a = y(base), b = y(base + v); base += v; const top = !series.slice(k + 1).some(z => z.values[i]); return <path key={s.key} d={rect(cx - bw / 2, a - (base - v ? 1 : 0), Math.min(a, b + (top ? 0 : 1)), top)} fill={s.color} />; }) : series.map((s, k) => <path key={s.key} d={rect(cx + (n * (bw + 2) - 2) / 2 - (k + 1) * bw - k * 2, y(0), y(s.values[i]), true)} fill={s.color} />)}
        {(i % every === 0) && <text x={cx} y={height - 8} textAnchor="middle" className="tick">{l}</text>}</g>; })}
      {labels.map((l, i) => <rect key={i} x={x0(i)} y={0} width={band} height={height} fill="transparent" className={onPick ? 'hit' : ''} tabIndex={onPick ? 0 : -1} role={onPick ? 'button' : undefined} aria-label={`${l}: ${series.map(s => `${s.label} ${full(s.values[i])}`).join(', ')}`} onPointerEnter={() => setHov(i)} onFocus={() => setHov(i)} onBlur={() => setHov(null)} onClick={() => onPick?.(i)} onKeyDown={e => { if (e.key === 'Enter') onPick?.(i); }} />)}
    </svg>}{hov !== null && w > 0 && <Tip x={x0(hov) + band / 2} w={w} title={labels[hov]} rows={series.map(s => [s.color, s.label, full(s.values[hov])])} total={stacked && series.length > 1 ? full(series.reduce((a, s) => a + s.values[hov], 0)) : undefined} hint={!!onPick} />}</div></Tabled>;
}
function Tip({ x, w, title, rows, total, hint }: { x: number; w: number; title: string; rows: [string, string, string][]; total?: string; hint?: boolean }) {
  return <div className="tip" style={{ left: Math.max(4, Math.min(w - 194, x - 95)) }}><b>{title}</b>{rows.filter(r => rows.length < 5 || !/^\D*0$/.test(r[2])).map(r => <div key={r[1]}><i style={{ background: r[0] }} /><span>{r[1]}</span><em>{r[2]}</em></div>)}{total && <div className="tt"><span>סך הכול</span><em>{total}</em></div>}{hint && <small>לחיצה לפירוט הרשומות</small>}</div>;
}
export function Lines({ labels, series, onPick, height = 230, mark, markLabel, step }: XY & { step?: boolean }) {
  const [ref, w] = useWidth<HTMLDivElement>(), [hov, setHov] = useState<number | null>(null), P = { t: 18, b: 26, r: 52, l: 14 };
  const vals = series.flatMap(s => s.values.filter(v => !Number.isNaN(v))), max = nice(Math.max(...vals, 0) * 1.02), H = height - P.t - P.b, W = Math.max(10, w - P.r - P.l), n = labels.length;
  const x = (i: number) => w - P.r - 8 - (n < 2 ? W / 2 : (i / (n - 1)) * (W - 16)), y = (v: number) => P.t + H - (v / max) * H, every = Math.max(1, Math.ceil(50 / (W / Math.max(1, n))));
  const path = (vs: number[]) => { let d = '', pen = false, py = 0; vs.forEach((v, i) => { if (Number.isNaN(v)) { pen = false; return; } d += pen ? (step ? `L${x(i)},${py}L${x(i)},${y(v)}` : `L${x(i)},${y(v)}`) : `M${x(i)},${y(v)}`; pen = true; py = y(v); }); return d; };
  const pick = (cx: number) => { const r = ref.current!.getBoundingClientRect(), k = Math.round(((w - P.r - 8 - (cx - r.left)) / (W - 16)) * (n - 1)); return Math.max(0, Math.min(n - 1, Number.isFinite(k) ? k : 0)); };
  return <Tabled head={['', ...series.map(s => s.label)]} rows={labels.map((l, i) => [l, ...series.map(s => (Number.isNaN(s.values[i]) ? '—' : ils(s.values[i])))])}>{series.length > 1 && <Legend items={series} />}
    <div ref={ref} className={`plot ${onPick ? 'hit' : ''}`} style={{ height }} tabIndex={0} role="img" aria-label={`גרף קווי: ${series.map(s => s.label).join(', ')}`} onPointerMove={e => setHov(pick(e.clientX))} onPointerLeave={() => setHov(null)} onClick={e => onPick?.(pick(e.clientX))} onKeyDown={e => { const d = e.key === 'ArrowLeft' ? 1 : e.key === 'ArrowRight' ? -1 : 0; if (d) setHov(h => Math.max(0, Math.min(n - 1, (h ?? 0) + d))); if (e.key === 'Enter' && hov !== null) onPick?.(hov); }}>{w > 0 && <svg width={w} height={height}>
      {[0, 0.5, 1].map(t => <g key={t}><line x1={P.l} x2={w - P.r} y1={y(t * max)} y2={y(t * max)} className={t ? 'grid' : 'axis'} /><text x={w - P.r + 6} y={y(t * max) + 4} className="tick" textAnchor="start">{ilsShort(t * max)}</text></g>)}
      {mark !== undefined && <g><line x1={x(mark)} x2={x(mark)} y1={P.t} y2={P.t + H} className="ref" />{markLabel && <text x={x(mark)} y={12} textAnchor="middle" className="tick">{markLabel}</text>}</g>}
      {labels.map((l, i) => i % every === 0 && <text key={i} x={x(i)} y={height - 8} textAnchor="middle" className="tick">{l}</text>)}
      {series.map(s => <path key={s.key} d={path(s.values)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={s.dashed ? '6 5' : undefined} />)}
      {hov !== null && <line x1={x(hov)} x2={x(hov)} y1={P.t} y2={P.t + H} className="cross" />}
      {series.map(s => { const last = s.values.findLastIndex(v => !Number.isNaN(v)), i = hov ?? last; return i >= 0 && !Number.isNaN(s.values[i]) ? <circle key={s.key} cx={x(i)} cy={y(s.values[i])} r={4.5} fill={s.color} className="dot" /> : null; })}
    </svg>}{hov !== null && w > 0 && <Tip x={x(hov)} w={w} title={labels[hov]} rows={series.filter(s => !Number.isNaN(s.values[hov])).map(s => [s.color, s.label, ils(s.values[hov])])} hint={!!onPick} />}</div></Tabled>;
}
export interface Slice { key: string; label: string; value: number; color: string }
export function Donut({ data, onPick, count, center }: { data: Slice[]; onPick?: (k: string) => void; count?: boolean; center: string }) {
  const [hov, setHov] = useState<string | null>(null), all = data.filter(d => d.value > 0).sort((a, b) => b.value - a.value), total = all.reduce((a, d) => a + d.value, 0), f = count ? String : ils, R = 80, r = 54; let a = -Math.PI / 2;
  const top = all.length > 8 ? all.slice(0, 7) : all, rest = all.slice(top.length), list = rest.length ? [...top, { key: '_rest', label: `אחר (${rest.length})`, value: rest.reduce((x, d) => x + d.value, 0), color: 'var(--ink3)' }] : top;
  if (!total) return <p className="muted pad">אין נתונים בטווח שנבחר</p>;
  const h = list.find(d => d.key === hov), click = (k: string) => (k === '_rest' ? undefined : onPick?.(k));
  return <Tabled head={['', 'ערך', 'חלק']} rows={all.map(d => [d.label, f(d.value), pct((d.value / total) * 100)])}><div className="donut"><svg viewBox="-86 -86 172 172" role="img" aria-label="גרף עוגה">{list.map(d => {
    const t = (d.value / total) * Math.PI * 2, g = list.length > 1 ? 0.018 : 0, s = a + g, e = a + Math.max(t - g, g * 1.5); a += t; const big = e - s > Math.PI ? 1 : 0, p = (q: number, x: number) => `${Math.cos(x) * -q},${Math.sin(x) * q}`;
    const dd = list.length === 1 ? `M0,${-R}A${R},${R} 0 1 1 -0.01,${-R}ZM0,${-r}A${r},${r} 0 1 0 -0.01,${-r}Z` : `M${p(R, s)}A${R},${R} 0 ${big} 0 ${p(R, e)}L${p(r, e)}A${r},${r} 0 ${big} 1 ${p(r, s)}Z`;
    return <path key={d.key} d={dd} fillRule="evenodd" fill={d.color} opacity={hov && hov !== d.key ? 0.4 : 1} className="hit" onPointerEnter={() => setHov(d.key)} onPointerLeave={() => setHov(null)} onClick={() => click(d.key)} />; })}
    <text textAnchor="middle" y={-4} className="dc">{h ? pct((h.value / total) * 100) : count ? total : ilsShort(total)}</text><text textAnchor="middle" y={15} className="tick">{h ? h.label.slice(0, 16) : center}</text></svg>
    <ul>{list.map(d => <li key={d.key}><button onPointerEnter={() => setHov(d.key)} onPointerLeave={() => setHov(null)} onClick={() => click(d.key)} disabled={!onPick || d.key === '_rest'}><i style={{ background: d.color }} /><span>{d.label}</span><em>{f(d.value)}</em></button></li>)}</ul></div></Tabled>;
}
/** עמודות אופקיות להשוואה בין שמות */
export function HBars({ data, onPick }: { data: { key: string; label: string; value: number }[]; onPick?: (k: string) => void }) {
  const [all, setAll] = useState(false), s = [...data].filter(d => d.value > 0).sort((a, b) => b.value - a.value), max = s[0]?.value ?? 1; useEffect(() => setAll(false), [data.length]);
  if (!s.length) return <p className="muted pad">אין נתונים בטווח שנבחר</p>;
  return <div className="hbars">{(all ? s : s.slice(0, 8)).map(d => <button key={d.key} onClick={() => onPick?.(d.key)} title={`${d.label}: ${ils(d.value)}`}><span>{d.label}</span><div><i style={{ width: `${Math.max(1, (d.value / max) * 100)}%` }} /></div><em>{ils(d.value)}</em></button>)}{s.length > 8 && <button className="more" onClick={() => setAll(!all)}>{all ? 'הצגת פחות' : `הצגת כל ה־${s.length}`}</button>}</div>;
}
