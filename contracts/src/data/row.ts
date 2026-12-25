import type { Table } from '../domain/schema';
/**
 * שורה מסונכרנת: לכל שדה יש חותמת זמן לוגית משלו (HLC).
 * שני מכשירים שערכו שדות שונים באותו כרטיס, שני השינויים נשמרים.
 * אם ערכו אותו שדה, השינוי המאוחר גובר והערך השני נרשם ביומן, כך ששום דבר לא הולך לאיבוד.
 */
export interface Row { t: Table; id: string; f: Record<string, any>; c: Record<string, string> }
export const DEL = '_del';
export const rowKey = (r: { t: string; id: string }) => `${r.t}/${r.id}`;

export class Clock {
  private ms = 0; private n = 0;
  constructor(public device: string, private now: () => number = Date.now) {}
  tick(): string {
    const t = this.now();
    if (t > this.ms) { this.ms = t; this.n = 0; } else this.n++;
    return `${this.ms.toString(36).padStart(9, '0')}-${this.n.toString(36).padStart(4, '0')}-${this.device}`;
  }
  /** לאחר קבלת נתונים: השעון המקומי לעולם לא מפגר אחרי מה שכבר נראה (גם אם שעון המכשיר לא מדויק). */
  see(stamp: string) {
    const ms = parseInt(stamp.slice(0, 9), 36), n = parseInt(stamp.slice(10, 14), 36);
    if (ms > this.ms) { this.ms = ms; this.n = n; } else if (ms === this.ms && n > this.n) this.n = n;
  }
}
export const stampMs = (s: string) => parseInt(s.slice(0, 9), 36);

export function mergeRows(a: Row | undefined, b: Row): Row {
  if (!a) return b;
  const f = { ...a.f }, c = { ...a.c };
  for (const k in b.c) if (!c[k] || b.c[k] > c[k]) { f[k] = b.f[k]; c[k] = b.c[k]; }
  return { t: a.t, id: a.id, f, c };
}
/** טביעת אצבע של מצב השורה; שוויון = תוכן זהה. */
const seen = new WeakMap<Row, string>();
export function version(r: Row): string { let v = seen.get(r); if (!v) seen.set(r, v = hashClocks(r)); return v; }
function hashClocks(r: Row): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (const k of Object.keys(r.c).sort()) { const s = `${k}=${r.c[k]};`; for (let i = 0; i < s.length; i++) { const x = s.charCodeAt(i); a = Math.imul(a ^ x, 2654435761); b = Math.imul(b ^ x, 1597334677); } }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}
export const same = (x: any, y: any) => x === y || ((x ?? '') === '' && (y ?? '') === '') || JSON.stringify(x) === JSON.stringify(y);
