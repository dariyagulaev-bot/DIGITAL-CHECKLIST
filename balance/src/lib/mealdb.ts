/**
 * TheMealDB (https://www.themealdb.com): a free recipe site, called straight from the phone.
 * No server, no key, no cost. Recipes are in English and have no nutrition values.
 */

const API = 'https://www.themealdb.com/api/json/v1/1/';

export interface MealSummary { id: string; title: string; image: string }
export interface MealDetail extends MealSummary {
  category?: string; area?: string; instructions: string;
  ingredients: { name: string; measure: string }[];
  youtube?: string; source?: string;
}

export const CATEGORIES: [string, string][] = [
  ['Breakfast', 'בוקר'], ['Chicken', 'עוף'], ['Seafood', 'דגים'], ['Vegetarian', 'צמחוני'], ['Vegan', 'טבעוני'],
  ['Pasta', 'פסטה'], ['Beef', 'בקר'], ['Side', 'תוספות'], ['Starter', 'מנות פתיחה'], ['Dessert', 'קינוחים']
];

// Hebrew → English for searching. Ingredient filter words use TheMealDB's names.
const HE_EN: Record<string, string> = {
  'עוף': 'chicken', 'חזה עוף': 'chicken breast', 'סלמון': 'salmon', 'דג': 'fish', 'טונה': 'tuna', 'ביצה': 'egg', 'ביצים': 'eggs',
  'בקר': 'beef', 'בשר': 'beef', 'טופו': 'tofu', 'אורז': 'rice', 'פסטה': 'pasta', 'תפוח אדמה': 'potatoes', 'בטטה': 'sweet potatoes',
  'עדשים': 'lentils', 'חומוס': 'chickpeas', 'שעועית': 'beans', 'תרד': 'spinach', 'פטריות': 'mushrooms', 'ברוקולי': 'broccoli',
  'קישוא': 'zucchini', 'חציל': 'aubergine', 'עגבנייה': 'tomatoes', 'עגבניות': 'tomatoes', 'אבוקדו': 'avocado', 'גבינה': 'cheese',
  'יוגורט': 'yogurt', 'שיבולת שועל': 'oats', 'בננה': 'banana', 'תפוח': 'apple', 'שוקולד': 'chocolate', 'קינואה': 'quinoa',
  'פנקייק': 'pancakes', 'מרק': 'soup', 'סלט': 'salad', 'עוגה': 'cake', 'קציצות': 'meatballs', 'שקשוקה': 'shakshuka', 'קארי': 'curry'
};

export function toEnglish(q: string): string {
  const t = q.trim();
  if (!/[\u0590-\u05FF]/.test(t)) return t;
  if (HE_EN[t]) return HE_EN[t];
  return t.split(/\s+/).map(w => HE_EN[w] ?? HE_EN[w.replace(/^ה/, '')] ?? '').filter(Boolean).join(' ');
}

async function get<T>(path: string): Promise<T> {
  if (!navigator.onLine) throw new Error('צריך חיבור לאינטרנט בשביל מתכונים מהאתר.');
  let res: Response;
  try { res = await fetch(API + path); } catch { throw new Error('אתר המתכונים לא זמין כרגע. נסי שוב בעוד רגע.'); }
  if (!res.ok) throw new Error('אתר המתכונים לא זמין כרגע. נסי שוב בעוד רגע.');
  return res.json();
}

type Raw = Record<string, string | null>;
const summary = (m: Raw): MealSummary => ({ id: m.idMeal!, title: m.strMeal!, image: m.strMealThumb! });

export function detail(m: Raw): MealDetail {
  const ingredients: MealDetail['ingredients'] = [];
  for (let i = 1; i <= 20; i++) {
    const name = (m[`strIngredient${i}`] ?? '').trim();
    if (name) ingredients.push({ name, measure: (m[`strMeasure${i}`] ?? '').trim() });
  }
  return {
    ...summary(m), category: m.strCategory ?? undefined, area: m.strArea ?? undefined,
    instructions: (m.strInstructions ?? '').trim(), ingredients,
    youtube: m.strYoutube || undefined, source: m.strSource || undefined
  };
}

export async function byCategory(c: string): Promise<MealSummary[]> {
  const j = await get<{ meals: Raw[] | null }>(`filter.php?c=${encodeURIComponent(c)}`);
  return (j.meals ?? []).map(summary);
}

export async function search(q: string): Promise<MealSummary[]> {
  const en = toEnglish(q);
  if (!en) return [];
  const byName = await get<{ meals: Raw[] | null }>(`search.php?s=${encodeURIComponent(en)}`);
  if (byName.meals?.length) return byName.meals.map(summary);
  const byIng = await get<{ meals: Raw[] | null }>(`filter.php?i=${encodeURIComponent(en.replace(/\s+/g, '_'))}`);
  return (byIng.meals ?? []).map(summary);
}

export async function lookup(id: string): Promise<MealDetail | undefined> {
  const j = await get<{ meals: Raw[] | null }>(`lookup.php?i=${encodeURIComponent(id)}`);
  return j.meals?.[0] ? detail(j.meals[0]) : undefined;
}

export async function random(): Promise<MealDetail | undefined> {
  const j = await get<{ meals: Raw[] | null }>('random.php');
  return j.meals?.[0] ? detail(j.meals[0]) : undefined;
}

/** Free Google Translate page for the recipe text (opens in the browser). */
export function translateUrl(text: string) {
  return `https://translate.google.com/?sl=en&tl=iw&op=translate&text=${encodeURIComponent(text.slice(0, 4500))}`;
}
