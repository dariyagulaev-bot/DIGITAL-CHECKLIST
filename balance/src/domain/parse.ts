import type { Food, MealItem, UnitKey } from '../data/types';
import { itemFromFood } from './nutrition';
import { uid } from '../lib/id';

/**
 * Hebrew free-text meal parser, matched against the LOCAL food table only.
 * "חתיכת סלמון, כוס אורז וסלט חסה" → [salmon×1 unit, rice×1 cup, lettuce salad].
 * Anything it cannot match is returned as `unknown`, never guessed.
 */

const NUM_WORDS: Record<string, number> = {
  'חצי': 0.5, 'רבע': 0.25, 'אחד': 1, 'אחת': 1, 'שני': 2, 'שתי': 2, 'שניים': 2, 'שתיים': 2, 'זוג': 2,
  'שלוש': 3, 'שלושה': 3, 'ארבע': 4, 'ארבעה': 4, 'חמש': 5, 'חמישה': 5, 'שש': 6, 'שישה': 6, 'כמה': 2
};

const UNIT_WORDS: [RegExp, UnitKey][] = [
  [/^(גרם|גר'?|ג'?|gr|g)$/, 'g'],
  [/^(מ"ל|מ״ל|מל|ml)$/, 'ml'],
  [/^(כוס|כוסות|כוסית)$/, 'cup'],
  [/^(כף|כפות)$/, 'tbsp'],
  [/^(כפית|כפיות)$/, 'tsp'],
  [/^(פרוסה|פרוסות|פרוסת)$/, 'slice'],
  [/^(משולש|משולשים)$/, 'slice'],
  [/^(יחידה|יחידות|חתיכה|חתיכת|חתיכות|קובייה|קוביה|קוביות|קוביית|כדור|כדורים|גביע|גביעים|פחית|בקבוק|שקית|חטיף|פילה)$/, 'unit'],
  [/^(מנה|מנת|מנות|צלחת|צלחת|קערה|קערת|חופן|חופן|סקופ)$/, 'serving']
];

const norm = (s: string) =>
  s.replace(/[\u0591-\u05C7]/g, '').replace(/[׳']/g, "'").replace(/[״"]/g, '"').replace(/\s+/g, ' ').trim();

export interface ParsedLine {
  text: string;
  item?: MealItem;
  unknown?: boolean;
}

function splitSegments(text: string, names: Set<string>): string[] {
  const parts = norm(text).split(/\s*(?:,|،|\+|\n|;| עם | ועוד |\. )\s*/).filter(Boolean);
  const out: string[] = [];
  for (const part of parts) {
    // Split on the Hebrew conjunction ו attached to a word ("אורז וסלט"),
    // unless the word itself is a food that starts with ו (ופל).
    const words = part.split(' ');
    let cur: string[] = [];
    for (const w of words) {
      if (cur.length && w.length > 2 && w.startsWith('ו') && w !== 'וחצי') {
        out.push(cur.join(' '));
        const isFood = names.has(w) || [...names].some(n => n.startsWith(w + ' '));
        cur = [isFood ? w : w.slice(1)];
      } else cur.push(w);
    }
    if (cur.length) out.push(cur.join(' '));
  }
  return out.map(s => s.trim()).filter(Boolean);
}

function readQuantity(words: string[]): { qty?: number; unit?: UnitKey; rest: string[] } {
  let qty: number | undefined;
  let unit: UnitKey | undefined;
  const rest: string[] = [];
  for (let i = 0; i < words.length; i++) {
    let w = words[i];
    const frac = /^(\d+)\/(\d+)$/.exec(w);
    if (frac) { qty = (qty ?? 0) + Number(frac[1]) / Number(frac[2]); continue; }
    if (w === '½') { qty = (qty ?? 0) + 0.5; continue; }
    const m = /^(\d+(?:\.\d+)?)(.*)$/.exec(w);
    if (m) {
      qty = Number(m[1]);
      if (m[2]) w = m[2]; else continue;
    }
    if (w === 'וחצי') { qty = (qty ?? 1) + 0.5; continue; }
    if (NUM_WORDS[w] !== undefined && qty === undefined) { qty = NUM_WORDS[w]; continue; }
    const u = UNIT_WORDS.find(([re]) => re.test(w));
    if (u && unit === undefined) { unit = u[1]; continue; }
    if (['של', 'קצת', 'בערך', 'כ', 'עוד'].includes(w)) continue;
    rest.push(w);
  }
  return { qty, unit, rest };
}

export function matchFood(text: string, foods: Food[]): Food | undefined {
  const t = ` ${norm(text)} `;
  let best: { f: Food; score: number } | undefined;
  for (const f of foods) {
    for (const name of [f.name, ...f.aliases]) {
      const n = norm(name);
      if (!n) continue;
      let score = 0;
      if (norm(text) === n) score = 1000 + n.length;
      else if (t.includes(` ${n} `)) score = 100 + n.length * 2;
      else if (t.includes(n) && n.length >= 3) score = n.length;
      if (score > 0 && f.custom) score += 0.5; // prefer her own foods on ties, never on a non-match
      if (score > 0 && (!best || score > best.score)) best = { f, score };
    }
  }
  return best?.f;
}

export function parseMealText(text: string, foods: Food[]): ParsedLine[] {
  const names = new Set(foods.flatMap(f => [f.name, ...f.aliases].map(norm)));
  return splitSegments(text, names).map(seg => {
    const { qty, unit, rest } = readQuantity(seg.split(' '));
    const name = rest.join(' ');
    const food = name ? matchFood(name, foods) : undefined;
    if (!food) return { text: seg, unknown: true };
    let u: UnitKey = unit ?? food.defaultUnit;
    let q = qty ?? 1;
    if (!food.units.some(x => x.key === u)) {
      // e.g. "200 מ"ל" for a food measured in grams, or "כוס" for a food without a cup.
      if (u === 'ml' && food.units.some(x => x.key === 'g')) u = 'g';
      else if (u === 'g' && food.units.some(x => x.key === 'ml')) u = 'ml';
      else { u = food.defaultUnit; if (unit && qty === undefined) q = 1; }
    }
    return { text: seg, item: { ...itemFromFood(food, q, u), id: uid() } };
  });
}
