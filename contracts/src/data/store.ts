import { META, field, optLabel, type Table } from '../domain/schema';
import type { Data, Rec } from '../domain/calc';
import { fmtDate, isISO } from '../domain/dates';
import { ils } from '../domain/money';
import { openJson, sealJson, uid, type Keys } from './crypto';
import type { KV } from './idb';
import { Clock, DEL, mergeRows, rowKey, same, stampMs, type Row } from './row';

export type Patch = Record<string, any>;
interface PutOpts { action?: string; silent?: boolean }

/** מאגר הנתונים: הכול בזיכרון לקריאה מיידית, ונשמר מוצפן ל־IndexedDB בכל שינוי. */
export class Store implements Data {
  rows = new Map<string, Row>();
  version = 0;
  saveError = '';
  private cache = new Map<Table, Map<string, Rec>>();
  private lists = new Map<Table, Rec[]>();
  private memo = new Map<string, unknown>();
  private subs = new Set<() => void>();
  private changeSubs = new Set<() => void>();
  private dirty = new Set<string>();
  private timer: any = null;
  private saving: Promise<void> = Promise.resolve();
  clock: Clock;
  constructor(public kv: KV, public keys: Keys, public device: string, now?: () => number) { this.clock = new Clock(device, now); }

  async load() {
    const all = await this.kv.all('rows');
    const rows = await Promise.all(all.map(([k, v]) => openJson(this.keys.aes, v, k) as Promise<Row>));
    for (const r of rows) { this.rows.set(rowKey(r), r); for (const k in r.c) this.clock.see(r.c[k]); }
    this.bump();
  }

  /* קריאה */
  private table(t: Table) {
    let m = this.cache.get(t);
    if (!m) { m = new Map(); for (const r of this.rows.values()) if (r.t === t && !r.f[DEL]) m.set(r.id, { ...r.f, id: r.id }); this.cache.set(t, m); }
    return m;
  }
  list(t: Table): Rec[] { let l = this.lists.get(t); if (!l) { l = [...this.table(t).values()]; this.lists.set(t, l); } return l; }
  get(t: Table, id?: string | null) { return id ? this.table(t).get(id) : undefined; }
  /** חישוב כבד שנשמר עד השינוי הבא בנתונים */
  calc<T>(key: string, fn: () => T): T { if (!this.memo.has(key)) this.memo.set(key, fn()); return this.memo.get(key) as T; }

  subscribe = (fn: () => void) => { this.subs.add(fn); return () => { this.subs.delete(fn); }; };
  /** נקרא רק על שינוי מקומי (לסנכרון, לגיבוי ולתזמון) */
  onLocalChange(fn: () => void) { this.changeSubs.add(fn); return () => { this.changeSubs.delete(fn); }; }
  bump(tables?: Iterable<Table>) {
    if (tables) for (const t of tables) { this.cache.delete(t); this.lists.delete(t); } else { this.cache.clear(); this.lists.clear(); }
    this.memo.clear(); this.version++;
    this.subs.forEach(f => f());
  }

  /* כתיבה */
  put(t: Table, id: string, patch: Patch, o: PutOpts = {}): string { this.tx([[t, id, patch]], o); return id; }
  add(t: Table, patch: Patch, o: PutOpts = {}): string { return this.put(t, uid(), patch, o); }
  remove(t: Table, id: string, action = 'נמחק') { this.tx([[t, id, { [DEL]: true }]], { action }); }
  restore(t: Table, id: string) { this.tx([[t, id, { [DEL]: false }]], { action: 'שוחזר' }); }
  /** כמה שינויים כפעולה אחת */
  tx(items: [Table, string, Patch][], o: PutOpts = {}) {
    const touched = new Set<Table>();
    for (const [t, id, patch] of items) {
      const k = rowKey({ t, id }), prev = this.rows.get(k), row: Row = prev ? { ...prev, f: { ...prev.f }, c: { ...prev.c } } : { t, id, f: {}, c: {} };
      const changes: [string, any, any][] = [];
      for (const key in patch) {
        const v = patch[key] === undefined ? null : patch[key];
        if (prev ? same(prev.f[key], v) : v === null || v === '') continue;
        changes.push([key, prev?.f[key], v]); row.f[key] = v; row.c[key] = this.clock.tick();
      }
      if (!changes.length && prev) continue;
      this.rows.set(k, row); this.dirty.add(k); touched.add(t);
      if (!o.silent) { this.audit(t, row, prev, changes, o.action); touched.add('log'); }
    }
    if (!touched.size) return;
    this.bump(touched); this.flushSoon(); this.changeSubs.forEach(f => f());
  }
  private audit(t: Table, row: Row, prev: Row | undefined, ch: [string, any, any][], action?: string) {
    if (t === 'log' || t === 'alert' || t === 'device') return;
    const personId = t === 'person' ? row.id : row.f.personId ?? null;
    const base = { at: Date.now(), entity: t, entityId: row.id, personId, name: this.describe(t, row.f), device: this.device };
    const write = (f: Patch) => this.raw('log', uid(), { ...base, ...f });
    if (!prev || action) { const x = (action === undefined || !prev ? 'נוסף' : action); write({ action: action ?? x }); }
    if (prev) for (const [key, a, b] of ch) {
      if (key === DEL || key === 'order') continue;
      if (key === 'custom') { for (const id of new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])) if (!same(a?.[id], b?.[id])) write({ action: 'עודכן', field: this.get('fieldDef', id)?.label ?? 'שדה מותאם', old: String(a?.[id] ?? ''), new: String(b?.[id] ?? '') }); continue; }
      const fd = field(t, key);
      if (fd?.type === 'json') { if (key === 'alerts') write({ action: 'עודכן', field: fd.label }); continue; }
      write({ action: 'עודכן', field: fd?.label ?? key, key, old: this.show(t, key, a), new: this.show(t, key, b) });
    }
  }
  describe(t: Table, f: Patch): string {
    if (t === 'charge' || t === 'payment') return (f.categoryId === 'fee' ? 'תשלום התקשרות' : this.get('category', f.categoryId)?.name ?? '') + (t === 'payment' && f.due ? ` ${fmtDate(f.due)}` : '');
    return META[t].title(f) ?? '';
  }
  /** ערך של שדה כטקסט קריא בעברית */
  show(t: Table, key: string, v: any): string {
    const fd = field(t, key);
    if (v === null || v === undefined || v === '') return '';
    if (typeof v === 'boolean') return v ? 'כן' : 'לא';
    if (!fd) return String(v);
    if (fd.type === 'money') return ils(v);
    if (fd.type === 'date') return isISO(v) ? fmtDate(v) : String(v);
    if (fd.type === 'select') return optLabel(fd.options ?? [], v);
    if (fd.type === 'ref') { const r = this.get(fd.ref!, v); return r ? META[fd.ref!].title(r) : ''; }
    if (fd.type === 'image') return 'תמונה';
    return typeof v === 'object' ? '' : String(v);
  }
  private raw(t: Table, id: string, f: Patch) {
    const c: Record<string, string> = {}, s = this.clock.tick(); for (const k in f) c[k] = s;
    const row = { t, id, f, c }; this.rows.set(rowKey(row), row); this.dirty.add(rowKey(row));
  }

  /* מיזוג נתונים ממכשיר אחר */
  applyRemote(incoming: Row[], isConflict: (key: string, mine: string, theirs: string) => boolean = () => false) {
    const touched = new Set<Table>();
    for (const r of incoming) {
      const k = rowKey(r), mine = this.rows.get(k);
      for (const f in r.c) this.clock.see(r.c[f]);
      if (mine) for (const f in r.c) {
        const a = mine.c[f]; if (!a || a === r.c[f] || same(mine.f[f], r.f[f]) || f === DEL || r.t === 'log' || r.t === 'device') continue;
        // שני הצדדים שינו את אותו שדה מאז הסנכרון האחרון
        if (!isConflict(k, a, r.c[f])) continue;
        const mineWins = a > r.c[f], lostStamp = mineWins ? r.c[f] : a, fd = field(r.t, f);
        if (fd?.type === 'json' && f !== 'custom') continue;
        const txt = (v: any) => (f === 'custom' ? 'שדות נוספים' : this.show(r.t, f, v));
        const cid = `conflict-${k}-${f}-${lostStamp}`;
        if (!this.rows.has(`log/${cid}`)) { this.raw('log', cid, { at: stampMs(lostStamp), entity: r.t, entityId: r.id, personId: r.t === 'person' ? r.id : mine.f.personId ?? null, name: this.describe(r.t, mine.f), action: 'התנגשות בין מכשירים – נשמר הערך המאוחר', field: fd?.label ?? f, key: f, old: txt(mineWins ? r.f[f] : mine.f[f]), new: txt(mineWins ? mine.f[f] : r.f[f]), device: this.device }); touched.add('log'); }
      }
      const m = mergeRows(mine, r);
      this.rows.set(k, m); this.dirty.add(k); touched.add(r.t);
    }
    if (touched.size) { this.bump(touched); this.flushSoon(); }
  }
  /** שחזור מלא מגיבוי: הגיבוי גובר, ומה שנוצר אחריו עובר למחוקים. */
  restoreFrom(rows: Row[]) {
    const keep = new Set(rows.map(rowKey));
    for (const r of rows) {
      const k = rowKey(r), mine = this.rows.get(k);
      if (!mine) { this.rows.set(k, r); for (const f in r.c) this.clock.see(r.c[f]); }
      else { const f = { ...mine.f }, c = { ...mine.c }; for (const x of new Set([...Object.keys(mine.f), ...Object.keys(r.f)])) if (!same(mine.f[x], r.f[x])) { f[x] = r.f[x] ?? null; c[x] = this.clock.tick(); } this.rows.set(k, { ...mine, f, c }); }
      this.dirty.add(k);
    }
    for (const [k, r] of this.rows) if (!keep.has(k) && r.t !== 'log' && r.t !== 'device' && !r.f[DEL]) { this.rows.set(k, { ...r, f: { ...r.f, [DEL]: true }, c: { ...r.c, [DEL]: this.clock.tick() } }); this.dirty.add(k); }
    this.raw('log', uid(), { at: Date.now(), entity: 'settings', entityId: 'settings', action: 'שוחזר גיבוי', name: 'שחזור מגיבוי', device: this.device });
    this.bump(); this.flushSoon(); this.changeSubs.forEach(f => f());
  }

  private flushSoon() { clearTimeout(this.timer); this.timer = setTimeout(() => void this.flush(), 60); }
  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.saving = this.saving.then(async () => {
      const ks = [...this.dirty]; if (!ks.length) return; this.dirty.clear();
      try {
        await this.kv.put('rows', await Promise.all(ks.map(async k => [k, await sealJson(this.keys.aes, this.rows.get(k), k)] as [string, any])));
        if (this.saveError) { this.saveError = ''; this.subs.forEach(f => f()); }
      } catch (e) { ks.forEach(k => this.dirty.add(k)); this.saveError = `השמירה נכשלה: ${(e as Error)?.message ?? e}`; this.version++; this.subs.forEach(f => f()); this.timer = setTimeout(() => void this.flush(), 3000); }
    });
    return this.saving;
  }
  get pendingWrites() { return this.dirty.size > 0; }
}
