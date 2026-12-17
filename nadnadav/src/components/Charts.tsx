import { useEffect, useRef, useState } from 'react';

/** Animated donut. Segments ease to new values; tap a segment to select it. */
export function Donut({ segments, center, label, onSelect, selected }: {
  segments: { id: string; value: number; color: string }[];
  center: string | number;
  label: string;
  onSelect?: (id: string) => void;
  selected?: string;
}) {
  const target = segments.map(s => s.value);
  const [shown, setShown] = useState<number[]>(target.map(() => 0));
  const from = useRef<number[]>(shown);
  useEffect(() => {
    const start = performance.now();
    const a = from.current.length === target.length ? from.current : target.map(() => 0);
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / 700);
      const e = 1 - Math.pow(1 - k, 3);
      const cur = target.map((v, i) => a[i] + (v - a[i]) * e);
      setShown(cur);
      from.current = cur;
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.join(',')]);

  const total = shown.reduce((a, b) => a + b, 0);
  const R = 100, r = 72, C = 120;
  const gap = total > 0 && shown.filter(v => v > 0).length > 1 ? 0.035 : 0;
  let acc = 0;
  const arcs = shown.map((v, i) => {
    const frac = total > 0 ? v / total : 0;
    const a0 = acc * Math.PI * 2 + gap / 2;
    const a1 = (acc + frac) * Math.PI * 2 - gap / 2;
    acc += frac;
    return { id: segments[i].id, color: segments[i].color, a0, a1, frac };
  });

  return (
    <div className="donut-wrap">
      <svg viewBox="0 0 240 240" role="img" aria-label={label}>
        <circle cx={C} cy={C} r={(R + r) / 2} fill="none" stroke="var(--surface-3)" strokeWidth={R - r} />
        {arcs.filter(a => a.frac > 0.0005).map(a => (
          <path
            key={a.id}
            d={arcPath(C, R, r, a.a0, Math.max(a.a0 + 0.001, a.a1))}
            fill={a.color}
            style={{ opacity: selected && selected !== a.id ? 0.35 : 1, transform: selected === a.id ? 'scale(1.04)' : undefined }}
            onClick={() => onSelect?.(a.id)}
          />
        ))}
      </svg>
      <div className="donut-center">
        <div className="big num">{center}</div>
        <div className="lbl">{label}</div>
      </div>
    </div>
  );
}

/** Arc from angle a0 to a1 (radians, clockwise from 12 o'clock; in RTL we go counter-clockwise visually by mirroring x). */
function arcPath(c: number, R: number, r: number, a0: number, a1: number) {
  const full = a1 - a0 >= Math.PI * 2 - 0.0001;
  if (full) a1 = a0 + Math.PI * 2 - 0.0001;
  const p = (rad: number, a: number) => [c - rad * Math.sin(a), c - rad * Math.cos(a)]; // mirrored for RTL
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const [x0, y0] = p(R, a0), [x1, y1] = p(R, a1), [x2, y2] = p(r, a1), [x3, y3] = p(r, a0);
  return `M${x0} ${y0} A${R} ${R} 0 ${large} 0 ${x1} ${y1} L${x2} ${y2} A${r} ${r} 0 ${large} 1 ${x3} ${y3} Z`;
}

/** Stacked weekly bars (one colour per member). */
export function StackBars({ cols, colors, height = 140 }: { cols: { label: string; values: Record<string, number>; mark?: string }[]; colors: Record<string, string>; height?: number }) {
  const max = Math.max(1, ...cols.map(c => Object.values(c.values).reduce((a, b) => a + b, 0)));
  return (
    <div className="bars" style={{ height }}>
      {cols.map((c, i) => {
        const tot = Object.values(c.values).reduce((a, b) => a + b, 0);
        return (
          <div className="col" key={i}>
            <div className="stackbar" style={{ height: `${Math.max(4, (tot / max) * 100)}%` }}>
              {Object.entries(c.values).map(([k, v]) => <i key={k} style={{ height: tot ? `${(v / tot) * 100}%` : 0, background: colors[k] }} />)}
            </div>
            <span className="lbl">{c.mark ?? ''}{c.label}</span>
          </div>
        );
      })}
    </div>
  );
}

/** Share line (leader's % per week), simple SVG. */
export function ShareLines({ series, labels }: { series: { color: string; values: number[] }[]; labels: string[] }) {
  const W = 300, H = 120, pad = 14;
  const n = labels.length;
  const x = (i: number) => W - pad - (i * (W - pad * 2)) / Math.max(1, n - 1); // RTL: oldest on the right
  const y = (v: number) => H - pad - (v / 100) * (H - pad * 2);
  return (
    <svg viewBox={`0 0 ${W} ${H + 16}`} style={{ width: '100%' }}>
      <line x1={pad} x2={W - pad} y1={y(50)} y2={y(50)} stroke="var(--line-2)" strokeDasharray="3 4" />
      <text x={pad} y={y(50) - 4} fontSize="9" fill="var(--ink-3)">50%</text>
      {series.map((s, k) => (
        <g key={k}>
          <polyline fill="none" stroke={s.color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} />
          {s.values.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r="3" fill={s.color} />)}
        </g>
      ))}
      {labels.map((l, i) => <text key={i} x={x(i)} y={H + 12} fontSize="9" textAnchor="middle" fill="var(--ink-3)">{l}</text>)}
    </svg>
  );
}
