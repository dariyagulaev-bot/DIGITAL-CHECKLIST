/** Small dependency-free SVG charts. In RTL the newest point is on the left. */

export interface Pt { label: string; v?: number; v2?: number }

function niceRange(values: number[], pad = 0.1): [number, number] {
  if (!values.length) return [0, 1];
  let lo = Math.min(...values), hi = Math.max(...values);
  if (lo === hi) { lo -= 1; hi += 1; }
  const p = (hi - lo) * pad;
  return [Math.floor(lo - p), Math.ceil(hi + p)];
}

export function LineChart({ points, goal, goalLabel, label, fromZero, unit = '' }: {
  points: Pt[]; goal?: number; goalLabel?: string; label: string; fromZero?: boolean; unit?: string;
}) {
  const W = 320, H = 170, top = 14, bottom = 142, left = 8, right = 34;
  const vals = points.flatMap(p => [p.v, p.v2]).filter((x): x is number => x !== undefined);
  if (goal !== undefined) vals.push(goal);
  let [lo, hi] = niceRange(vals);
  if (fromZero) lo = 0;
  const n = Math.max(points.length, 2);
  const x = (i: number) => W - right - (i * (W - right - left)) / (n - 1);
  const xr = (i: number) => x(points.length - 1 - i); // oldest on the right
  const y = (v: number) => bottom - ((v - lo) / (hi - lo)) * (bottom - top);
  const path = (key: 'v' | 'v2') => {
    let d = '', pen = false;
    points.forEach((p, i) => {
      const v = p[key];
      if (v === undefined) { if (key === 'v2') pen = false; return; }
      d += `${pen ? 'L' : 'M'}${xr(i).toFixed(1)},${y(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  const every = Math.ceil(points.length / 6);
  if (!vals.length) return <div className="empty">אין עדיין נתונים לגרף</div>;
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      {[lo, (lo + hi) / 2, hi].map((g, i) => (
        <g key={i}>
          <line className="grid" x1={left} x2={W - right} y1={y(g)} y2={y(g)} />
          <text x={W - right + 4} y={y(g) + 4}>{Math.round(g)}{unit}</text>
        </g>
      ))}
      {goal !== undefined && <><line className="goal" x1={left} x2={W - right} y1={y(goal)} y2={y(goal)} />
        {goalLabel && <text className="goal-t" x={left} y={y(goal) - 5}>{goalLabel}</text>}</>}
      <path className="l2" d={path('v2')} />
      <path className="l1" d={path('v')} />
      {points.map((p, i) => p.v !== undefined && points.length <= 40 && <circle key={i} className="dot" cx={xr(i)} cy={y(p.v)} r={3} />)}
      {points.map((p, i) => (i % every === 0 || i === points.length - 1) && (
        <text key={'t' + i} x={xr(i)} y={H - 8} textAnchor="middle">{p.label}</text>
      ))}
    </svg>
  );
}

export function Bars({ points, target, label, tone = 'bar1', unit = '' }: { points: Pt[]; target?: number; label: string; tone?: 'bar1' | 'bar-s' | 'bar-w'; unit?: string }) {
  const W = 320, H = 150, top = 14, base = 122;
  const max = Math.max(1, target ?? 0, ...points.map(p => p.v ?? 0)) * 1.08;
  const slot = (W - 30) / Math.max(points.length, 1), bw = Math.min(26, slot * 0.6);
  const y = (v: number) => base - (v / max) * (base - top);
  const every = Math.ceil(points.length / 8);
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      <line className="grid" x1={0} x2={W - 30} y1={base} y2={base} />
      {target !== undefined && <><line className="goal" x1={0} x2={W - 30} y1={y(target)} y2={y(target)} />
        <text className="goal-t" x={W - 26} y={y(target) + 4}>{Math.round(target)}{unit}</text></>}
      {points.map((p, i) => {
        const cx = W - 30 - slot * (points.length - 1 - i + 0.5);
        const v = p.v ?? 0, h = base - y(v);
        return (
          <g key={i}>
            <rect x={cx - bw / 2} y={base - h} width={bw} height={Math.max(h, v > 0 ? 2 : 0)} rx={Math.min(6, h / 2)} className={v > 0 ? tone : 'bar0'} />
            {(i % every === 0 || i === points.length - 1) && <text x={cx} y={H - 8} textAnchor="middle">{p.label}</text>}
          </g>
        );
      })}
    </svg>
  );
}

export function HBars({ rows, label }: { rows: { label: string; v: number }[]; label: string }) {
  const max = Math.max(1, ...rows.map(r => r.v));
  return (
    <div className="stack" style={{ gap: 8 }} role="img" aria-label={label}>
      {rows.map(r => (
        <div key={r.label} className="row">
          <span style={{ width: 64 }} className="small muted">{r.label}</span>
          <div className="bar grow" style={{ height: 12 }}><i style={{ width: `${(r.v / max) * 100}%` }} /></div>
          <span className="small num" style={{ width: 24, textAlign: 'end' }}>{r.v}</span>
        </div>
      ))}
    </div>
  );
}
