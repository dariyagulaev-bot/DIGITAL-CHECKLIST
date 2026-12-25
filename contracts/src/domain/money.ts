/** עיגול לאגורות. */
export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/[₪,\s]/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const f0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const f2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** ‎₪12,500 — עם הפרדת אלפים; אגורות מוצגות רק כשיש. LRI/PDI שומרים על סדר התווים בטקסט עברי. */
export const ils = (v: unknown): string => {
  const n = r2(num(v)), a = Math.abs(n);
  return `\u2066${n < 0 ? '-' : ''}₪${Number.isInteger(a) ? f0.format(a) : f2.format(a)}\u2069`;
};
export const ilsSigned = (v: number) => (v > 0 ? `\u2066+${ils(v).slice(1)}` : ils(v));
export const ilsShort = (v: number): string => {
  const a = Math.abs(v), s = v < 0 ? '-' : '';
  const t = (x: number) => (x >= 100 ? x.toFixed(0) : x.toFixed(1).replace(/\.0$/, ''));
  return `\u2066${s}₪${a >= 1e6 ? `${t(a / 1e6)}M` : a >= 1e4 ? `${t(a / 1e3)}K` : f0.format(a)}\u2069`;
};
export const pct = (v: number, d = 1) => `\u2066${v.toFixed(d).replace(/\.0+$/, '')}%\u2069`;
