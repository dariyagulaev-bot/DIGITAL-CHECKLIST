/** תאריכים נשמרים כמחרוזות ISO ‏(YYYY-MM-DD) ומחושבים ב־UTC, כך ששעון קיץ לא משפיע על ספירת ימים. */
export type ISO = string;

const pad = (n: number) => String(n).padStart(2, '0');
export const iso = (y: number, m: number, d: number): ISO => `${y}-${pad(m)}-${pad(d)}`;
export const parts = (s: ISO): [number, number, number] => [+s.slice(0, 4), +s.slice(5, 7), +s.slice(8, 10)];
export const isISO = (s: unknown): boolean => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = parts(s);
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
};
export const toDays = (s: ISO) => { const [y, m, d] = parts(s); return Math.round(Date.UTC(y, m - 1, d) / 864e5); };
export const fromDays = (n: number): ISO => new Date(n * 864e5).toISOString().slice(0, 10);
export const addDays = (s: ISO, n: number) => fromDays(toDays(s) + n);
/** ימים מ־a עד b (חיובי כאשר b מאוחר יותר). */
export const diffDays = (a: ISO, b: ISO) => toDays(b) - toDays(a);
export const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** מוסיף חודשים ושומר על היום המקורי, עם הצמדה לסוף חודש קצר. */
export function addMonths(s: ISO, n: number, anchorDay?: number): ISO {
  const [y, m, d] = parts(s);
  const t = y * 12 + (m - 1) + n;
  const ny = Math.floor(t / 12), nm = (t % 12) + 1;
  return iso(ny, nm, Math.min(anchorDay ?? d, daysInMonth(ny, nm)));
}
export const localISO = (d = new Date()): ISO => iso(d.getFullYear(), d.getMonth() + 1, d.getDate());

let fixedToday: ISO | null = null;
/** לבדיקות בלבד. */
export const setToday = (s: ISO | null) => { fixedToday = s; };
export const today = (): ISO => fixedToday ?? localISO();

export const fmtDate = (s?: ISO | null) => (s && isISO(s) ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '');
export const fmtDateTime = (ms: number) => {
  const d = new Date(ms);
  return `${fmtDate(localISO(d))} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
/** קורא DD/MM/YYYY (גם עם נקודות, מקפים או שנה דו־ספרתית) וגם ISO. */
export function parseDate(text: string): ISO | null {
  const t = text.trim();
  if (isISO(t)) return t;
  const m = t.match(/^(\d{1,2})[./\-\s](\d{1,2})[./\-\s](\d{2}|\d{4})$/) ?? t.match(/^(\d{2})(\d{2})(\d{4})$/);
  if (!m) return null;
  const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
  const r = iso(y, +m[2], +m[1]);
  return isISO(r) ? r : null;
}
export const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
export const MONTHS_SHORT = ['ינו׳', 'פבר׳', 'מרץ', 'אפר׳', 'מאי', 'יוני', 'יולי', 'אוג׳', 'ספט׳', 'אוק׳', 'נוב׳', 'דצמ׳'];
export const WEEKDAYS = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
export const weekday = (s: ISO) => (toDays(s) + 4) % 7;
export const monthKey = (s: ISO) => s.slice(0, 7);
export const monthLabel = (k: string, short = false) => `${(short ? MONTHS_SHORT : MONTHS)[+k.slice(5, 7) - 1]} ${short ? k.slice(2, 4) : k.slice(0, 4)}`;
export const monthStart = (k: string): ISO => `${k}-01`;
export const monthEnd = (k: string): ISO => iso(+k.slice(0, 4), +k.slice(5, 7), daysInMonth(+k.slice(0, 4), +k.slice(5, 7)));
export const addMonthKey = (k: string, n: number) => addMonths(`${k}-01`, n).slice(0, 7);
export function monthRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let k = from; k <= to && out.length < 1200; k = addMonthKey(k, 1)) out.push(k);
  return out;
}

/** משך תקופה (כולל שני הקצוות): חודשים מלאים וימים עודפים. */
export function duration(start: ISO, end: ISO): { months: number; days: number } {
  const stop = addDays(end, 1);
  if (stop <= start) return { months: 0, days: 0 };
  const day = parts(start)[2];
  const [y1, m1] = parts(start), [y2, m2] = parts(stop);
  let months = (y2 - y1) * 12 + (m2 - m1);
  if (addMonths(start, months, day) > stop) months--;
  return { months, days: diffDays(addMonths(start, months, day), stop) };
}
export function durationText(start?: ISO, end?: ISO): string {
  if (!start || !end || !isISO(start) || !isISO(end) || end < start) return '—';
  const { months, days } = duration(start, end);
  const y = Math.floor(months / 12), m = months % 12, out: string[] = [];
  if (y) out.push(y === 1 ? 'שנה' : y === 2 ? 'שנתיים' : `${y} שנים`);
  if (m) out.push(m === 1 ? 'חודש' : m === 2 ? 'חודשיים' : `${m} חודשים`);
  if (days) out.push(days === 1 ? 'יום אחד' : `${days} ימים`);
  return out.length > 1 ? `${out.slice(0, -1).join(', ')} ו${/^\d/.test(out[out.length - 1]) ? '־' : ''}${out[out.length - 1]}` : out[0] ?? '—';
}
/** "היום", "מחר", "בעוד 30 ימים", "לפני 3 ימים" */
export function relDays(n: number): string {
  if (n === 0) return 'היום';
  if (n === 1) return 'מחר';
  if (n === -1) return 'אתמול';
  if (n === 2) return 'בעוד יומיים';
  if (n === -2) return 'לפני יומיים';
  return n > 0 ? `בעוד ${n} ימים` : `לפני ${-n} ימים`;
}
export const leftText = (n: number): string => (n === 0 ? 'מסתיים היום' : n === 1 ? 'נותר יום אחד' : n === 2 ? 'נותרו יומיים' : `נותרו ${n} ימים`);
