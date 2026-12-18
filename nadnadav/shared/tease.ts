import { BANK, type BankPhrase, type To } from './phrasebank';
import type { Gender, NagLevel, PhraseOverride, Task } from './types';

/** The teasing engine: rule-based, data-driven, no paid AI needed. */

export interface RenderCtx {
  vars: Record<string, string | number | undefined>;
  genders: { to?: Gender; L?: Gender; G?: Gender; H?: Gender; P?: Gender; S?: Gender };
}

export function render(template: string, ctx: RenderCtx): string {
  let out = template.replace(/\[(?:([LGHPS]):)?([^|\]]*)\|([^\]]*)\]/g, (_m, who: string | undefined, f: string, m: string) => {
    const g = who ? ctx.genders[who as 'L'] : ctx.genders.to;
    return g === 'f' ? f : m;
  });
  out = out.replace(/\{(\w+)\}/g, (m, k: string) => {
    const v = ctx.vars[k];
    return v === undefined || v === '' ? m : String(v);
  });
  return out.replace(/\s{2,}/g, ' ').trim();
}

export interface Candidate { id: string; l: NagLevel; to: To; t: string; cat?: string; favorite?: boolean; custom?: boolean }

/** Built-in + custom phrases of a scenario, with the user's edits, favourites and removals applied. */
export function phrasesFor(scenario: string, overrides: PhraseOverride[] = []): Candidate[] {
  const ov = new Map(overrides.map(o => [o.id, o]));
  const builtIn: Candidate[] = (BANK[scenario] ?? []).map((p: BankPhrase, i) => {
    const id = `${scenario}.${i}`;
    const o = ov.get(id);
    return { id, l: (o?.level ?? p.l) as NagLevel, to: p.to, t: o?.text ?? p.t, cat: p.cat, favorite: o?.favorite, custom: false, _off: o?.disabled || o?.deleted } as Candidate & { _off?: boolean };
  });
  const custom: Candidate[] = overrides
    .filter(o => o.custom && o.scenario === scenario && o.text && !o.deleted)
    .map(o => ({ id: o.id, l: (o.level ?? 3) as NagLevel, to: 'any' as To, t: o.text!, favorite: o.favorite, custom: true, _off: o.disabled }));
  return [...builtIn, ...custom].filter(c => !(c as Candidate & { _off?: boolean })._off);
}

/** Levels a member at level `level` should hear: their level and one softer (gentle = gentle only). */
export function levelFilter(cands: Candidate[], level: NagLevel): Candidate[] {
  if (level === 1) {
    const g = cands.filter(c => c.l === 1);
    return g.length ? g : cands.filter(c => c.l <= 2);
  }
  const near = cands.filter(c => c.l <= level && c.l >= level - 1);
  if (near.length >= 2) return near;
  const below = cands.filter(c => c.l <= level);
  return below.length ? below : cands;
}

/** Small deterministic PRNG so a "line of the day" stays stable during the day. */
export function seeded(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  return () => {
    h += 0x6d2b79f5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface PickOpts {
  level: NagLevel;
  role?: 'G' | 'L'; // which side the reader is on (undefined = third person only)
  recent?: string[]; // recently used phrase ids (avoid repeats)
  overrides?: PhraseOverride[];
  rand?: () => number;
  cat?: string; // task flavour
}

export function pick(scenario: string, opts: PickOpts): Candidate | undefined {
  let cands = phrasesFor(scenario, opts.overrides);
  if (opts.cat) cands = cands.filter(c => c.cat === opts.cat);
  cands = cands.filter(c => c.to === 'any' || !opts.role || c.to === opts.role);
  if (!opts.role) cands = cands.filter(c => c.to === 'any' || c.to === 'G');
  if (!cands.length) return undefined;
  cands = levelFilter(cands, opts.level);
  const recent = new Set(opts.recent ?? []);
  const fresh = cands.filter(c => !recent.has(c.id));
  const pool = fresh.length ? fresh : cands;
  const weights = pool.map(c => (c.favorite ? 3 : 1) * (c.custom ? 1.5 : 1));
  const sum = weights.reduce((a, b) => a + b, 0);
  let r = (opts.rand ?? Math.random)() * sum;
  for (let i = 0; i < pool.length; i++) { r -= weights[i]; if (r <= 0) return pool[i]; }
  return pool[pool.length - 1];
}

/** Which stage of the overdue ladder a task is on. */
export function lateStage(lateDays: number): 'due' | 'late1' | 'late3' | 'late7' | 'late14' | 'late30' {
  if (lateDays <= 0) return 'due';
  if (lateDays < 3) return 'late1';
  if (lateDays < 7) return 'late3';
  if (lateDays < 14) return 'late7';
  if (lateDays < 30) return 'late14';
  return 'late30';
}

/** Days on which the overdue ladder sends a nag (then every 7 days after a month). */
export function isNagDay(lateDays: number): boolean {
  if (lateDays <= 0) return false;
  if ([1, 3, 7, 14, 30].includes(lateDays)) return true;
  return lateDays > 30 && lateDays % 7 === 2;
}

const FLAVOURS: [RegExp, string][] = [
  [/חלונ|תריס/, 'windows'],
  [/כביס|קיפול|מייבש|מגבות/, 'laundry'],
  [/זבל|אשפה|פח/, 'trash'],
  [/מקלחת|שירותים|אמבט|אסלה/, 'bathroom'],
  [/כלים|מדיח|כיור/, 'dishes'],
  [/רצפ|שאיב|שואב|סמרטוט/, 'floor'],
  [/עציצ|השקי|צמח/, 'plants'],
  [/מצעים|מיטה/, 'bed'],
  [/מטבח|מקרר|תנור|כיריים|מיקרוגל/, 'kitchen'],
  [/מזגן|פילטר|סוללות|תחזוק/, 'maintenance'],
  [/קניות|סופר/, 'shopping'],
  [/אבק|ניקיון|מראות|ספות|דלתות|מרפסת/, 'cleaning']
];

export function flavourOf(task: Pick<Task, 'title' | 'category'>): string | undefined {
  for (const [re, f] of FLAVOURS) if (re.test(task.title)) return f;
  return undefined;
}

/** A reminder line for one task occurrence. Mixes in task-specific lines once it is late. */
export function taskLine(task: Pick<Task, 'title' | 'category'>, lateDays: number, ctx: { name: string; gender: Gender; partner: string; partnerGender: Gender; level: NagLevel; recent?: string[]; overrides?: PhraseOverride[]; rand?: () => number }): { id: string; text: string } {
  const rand = ctx.rand ?? Math.random;
  const stage = lateStage(lateDays);
  const cat = flavourOf(task);
  let c: Candidate | undefined;
  if (stage !== 'due' && cat && rand() < 0.45) c = pick('cat', { level: ctx.level, cat, role: 'G', recent: ctx.recent, overrides: ctx.overrides, rand });
  c ??= pick(stage, { level: ctx.level, role: 'G', recent: ctx.recent, overrides: ctx.overrides, rand });
  const text = c ? render(c.t, {
    vars: { name: ctx.name, partner: ctx.partner, task: `״${task.title}״`, taskb: task.title, days: lateDays },
    genders: { to: ctx.gender, P: ctx.partnerGender }
  }) : `${ctx.name}, ${task.title}`;
  return { id: c?.id ?? 'fallback', text };
}
