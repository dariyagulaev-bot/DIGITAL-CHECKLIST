import type { EventType, Recurrence, Task } from './types';

/** Built-in categories, the starter task library and a starter product list. */

export interface Cat { id: string; name: string; emoji: string }

/** Inventory categories (spec order). Also used as supermarket aisles, in walking order. */
export const INV_CATS: Cat[] = [
  { id: 'produce', name: 'ירקות ופירות', emoji: '🥬' },
  { id: 'dairy', name: 'מוצרי חלב', emoji: '🥛' },
  { id: 'meat', name: 'בשר ודגים', emoji: '🍗' },
  { id: 'fridge', name: 'מקרר', emoji: '🧊' },
  { id: 'pantry', name: 'מזווה', emoji: '🥫' },
  { id: 'freezer', name: 'מקפיא', emoji: '❄️' },
  { id: 'drinks', name: 'משקאות', emoji: '🥤' },
  { id: 'snacks', name: 'חטיפים ומתוקים', emoji: '🍫' },
  { id: 'cleaning', name: 'מוצרי ניקיון', emoji: '🧽' },
  { id: 'laundry', name: 'מוצרי כביסה', emoji: '🧺' },
  { id: 'care', name: 'מוצרי טיפוח', emoji: '🧴' },
  { id: 'bath', name: 'מוצרי אמבטיה', emoji: '🛁' },
  { id: 'paper', name: 'נייר ומתכלים', emoji: '🧻' },
  { id: 'home', name: 'כללי לבית', emoji: '🏠' },
  { id: 'other', name: 'אחר', emoji: '🛒' }
];

export const catById = (id: string) => INV_CATS.find(c => c.id === id) ?? INV_CATS[INV_CATS.length - 1];

export const TASK_CATS: Cat[] = [
  { id: 'cleaning', name: 'ניקיון', emoji: '🧽' },
  { id: 'laundry', name: 'כביסה וסדר', emoji: '🧺' },
  { id: 'kitchen', name: 'מטבח ומשק בית', emoji: '🍳' },
  { id: 'maintenance', name: 'תחזוקה', emoji: '🔧' },
  { id: 'admin', name: 'ניהול ותכנון', emoji: '🗂️' },
  { id: 'other', name: 'אחר', emoji: '✨' }
];

export const taskCat = (id: string) => TASK_CATS.find(c => c.id === id) ?? TASK_CATS[TASK_CATS.length - 1];

type Lib = Pick<Task, 'title' | 'emoji' | 'category' | 'durationMin' | 'effort' | 'importance'> & { recurrence: Recurrence; mental?: boolean };
const r = (type: Recurrence['type'], n?: number): Recurrence => ({ type, n, anchor: 'completion' });
const L = (title: string, emoji: string, category: string, durationMin: number, effort: Task['effort'], rec: Recurrence, importance: Task['importance'] = 2, mental?: boolean): Lib =>
  ({ title, emoji, category, durationMin, effort, recurrence: rec, importance, mental });

export const TASK_LIBRARY: Lib[] = [
  L('שטיפת רצפה', '🧹', 'cleaning', 40, 4, r('weekly')),
  L('שאיבת אבק', '🌀', 'cleaning', 25, 3, r('everyNDays', 3)),
  L('ניקוי מקלחת', '🚿', 'cleaning', 30, 4, r('weekly')),
  L('ניקוי שירותים', '🚽', 'cleaning', 15, 3, r('weekly'), 3),
  L('ניקוי חלונות', '🪟', 'cleaning', 60, 4, r('monthly')),
  L('ניקוי מראות', '🪞', 'cleaning', 10, 2, r('biweekly')),
  L('ניקוי אבק', '🪶', 'cleaning', 20, 2, r('weekly')),
  L('ניקוי מרפסת', '🌿', 'cleaning', 30, 3, r('biweekly')),
  L('ניקוי דלתות', '🚪', 'cleaning', 20, 2, r('monthly'), 1),
  L('ניקוי ספות', '🛋️', 'cleaning', 30, 3, r('monthly'), 1),
  L('ניקוי מקרר', '🧊', 'kitchen', 30, 3, r('monthly')),
  L('ניקוי תנור', '🔥', 'kitchen', 45, 4, r('quarterly')),
  L('ניקוי מיקרוגל', '📡', 'kitchen', 10, 2, r('biweekly')),
  L('ניקוי כיריים', '🍳', 'kitchen', 15, 3, r('weekly')),
  L('הפעלת מכונת כביסה', '🧺', 'laundry', 5, 1, r('everyNDays', 3)),
  L('תליית כביסה', '👕', 'laundry', 15, 2, r('everyNDays', 3)),
  L('הכנסת כביסה למייבש', '🌬️', 'laundry', 5, 1, r('everyNDays', 3), 1),
  L('קיפול כביסה', '🧦', 'laundry', 20, 2, r('everyNDays', 3)),
  L('סידור ארונות', '🗄️', 'laundry', 40, 3, r('monthly'), 1),
  L('החלפת מצעים', '🛏️', 'laundry', 15, 2, r('weekly')),
  L('החלפת מגבות', '🧖', 'laundry', 5, 1, r('weekly'), 1),
  L('שטיפת כלים', '🍽️', 'kitchen', 20, 2, r('daily')),
  L('ריקון מדיח', '🫧', 'kitchen', 10, 1, r('daily')),
  L('סידור המטבח', '🧂', 'kitchen', 15, 2, r('daily')),
  L('הכנת אוכל', '🥘', 'kitchen', 45, 3, r('daily')),
  L('הורדת זבל', '🗑️', 'kitchen', 3, 1, r('daily'), 3),
  L('החלפת שקיות אשפה', '♻️', 'kitchen', 3, 1, r('everyNDays', 2), 1),
  L('ביצוע קניות', '🛒', 'kitchen', 60, 3, r('weekly')),
  L('סידור הקניות', '📦', 'kitchen', 15, 2, r('weekly')),
  L('השקיית עציצים', '🪴', 'kitchen', 10, 1, r('everyNDays', 3)),
  L('תכנון קניות ותפריט', '📝', 'admin', 20, 2, r('weekly'), 2, true),
  L('תיאום בעל מקצוע', '📞', 'admin', 20, 2, r('once'), 2, true),
  L('ניהול חשבונות ותשלומים', '💳', 'admin', 30, 2, r('monthly'), 3, true),
  L('ניקוי פילטרים במזגן', '❄️', 'maintenance', 30, 3, r('quarterly')),
  L('החלפת פילטר מים', '💧', 'maintenance', 15, 2, r('quarterly')),
  L('ניקוי מכונת כביסה', '🧼', 'maintenance', 20, 2, r('monthly')),
  L('ניקוי מסנן מייבש', '🌬️', 'maintenance', 10, 1, r('monthly')),
  L('ניקוי מדיח', '🫧', 'maintenance', 20, 2, r('monthly')),
  L('הפשרת מקפיא', '🧊', 'maintenance', 60, 3, r('yearly')),
  L('החלפת סוללות בגלאי עשן', '🔋', 'maintenance', 10, 1, r('yearly'), 3)
];

export interface StarterProduct { name: string; emoji: string; category: string; desiredQty?: number; unit?: string; price?: number; always?: boolean }
const S = (name: string, emoji: string, category: string, price?: number, always = false, desiredQty = 1, unit?: string): StarterProduct => ({ name, emoji, category, price, always, desiredQty, unit });

export const STARTER_PRODUCTS: StarterProduct[] = [
  S('ביצים', '🥚', 'dairy', 14, true, 1, 'תבנית'),
  S('חלב', '🥛', 'dairy', 7, true, 2),
  S('קוטג׳', '🧀', 'dairy', 6, false, 2),
  S('גבינה צהובה', '🧀', 'dairy', 22),
  S('יוגורט', '🥄', 'dairy', 4, false, 4),
  S('חמאה', '🧈', 'dairy', 10),
  S('לחם', '🍞', 'pantry', 10, true),
  S('אורז', '🍚', 'pantry', 9),
  S('פסטה', '🍝', 'pantry', 6, false, 2),
  S('שמן זית', '🫒', 'pantry', 40, true),
  S('קפה', '☕', 'pantry', 30, true),
  S('סוכר', '🍬', 'pantry', 5),
  S('קמח', '🌾', 'pantry', 5),
  S('טחינה', '🥣', 'pantry', 15),
  S('עגבניות', '🍅', 'produce', 8, true, 1, 'ק״ג'),
  S('מלפפונים', '🥒', 'produce', 7, true, 1, 'ק״ג'),
  S('בצל', '🧅', 'produce', 5),
  S('תפוחי אדמה', '🥔', 'produce', 6),
  S('בננות', '🍌', 'produce', 9),
  S('תפוחים', '🍎', 'produce', 10),
  S('לימונים', '🍋', 'produce', 6),
  S('חזה עוף', '🍗', 'meat', 45),
  S('בשר טחון', '🥩', 'meat', 45),
  S('סלמון', '🐟', 'meat', 70),
  S('ירקות קפואים', '🥦', 'freezer', 12),
  S('מים מינרליים', '💧', 'drinks', 12, false, 1, 'שישייה'),
  S('שוקולד', '🍫', 'snacks', 7),
  S('נוזל כלים', '🧴', 'cleaning', 10, true),
  S('ספוגים', '🧽', 'cleaning', 8),
  S('נוזל רצפות', '🫧', 'cleaning', 14),
  S('אקונומיקה', '🧪', 'cleaning', 9),
  S('אבקת כביסה', '🧺', 'laundry', 35, true),
  S('מרכך כביסה', '🌸', 'laundry', 20),
  S('שמפו', '🧴', 'care', 18),
  S('משחת שיניים', '🪥', 'care', 12, true),
  S('סבון גוף', '🧼', 'bath', 15),
  S('נייר טואלט', '🧻', 'paper', 35, true),
  S('מגבות נייר', '🧻', 'paper', 18),
  S('שקיות אשפה', '🗑️', 'paper', 12, true),
  S('נורות', '💡', 'home', 15)
];

export const EXPENSE_CATS: Cat[] = [
  { id: 'rent', name: 'שכירות', emoji: '🏠' },
  { id: 'electric', name: 'חשמל', emoji: '⚡' },
  { id: 'water', name: 'מים', emoji: '💧' },
  { id: 'arnona', name: 'ארנונה', emoji: '🏛️' },
  { id: 'internet', name: 'אינטרנט', emoji: '📶' },
  { id: 'vaad', name: 'ועד בית', emoji: '🏢' },
  { id: 'groceries', name: 'קניות בסופר', emoji: '🛒' },
  { id: 'cleaning', name: 'מוצרי ניקיון', emoji: '🧽' },
  { id: 'repairs', name: 'תחזוקה ותיקונים', emoji: '🔧' },
  { id: 'furniture', name: 'ריהוט', emoji: '🛋️' },
  { id: 'appliances', name: 'מוצרי חשמל', emoji: '🔌' },
  { id: 'unexpected', name: 'בלתי צפוי', emoji: '⚠️' },
  { id: 'fun', name: 'בילויים משותפים', emoji: '🍣' },
  { id: 'other', name: 'אחר', emoji: '💸' }
];

export const expenseCat = (id: string) => EXPENSE_CATS.find(c => c.id === id) ?? EXPENSE_CATS[EXPENSE_CATS.length - 1];

export const EVENT_TYPES: { id: EventType; name: string; emoji: string; color: string }[] = [
  { id: 'appointment', name: 'תור', emoji: '🩺', color: '#7FB7A4' },
  { id: 'family', name: 'אירוע משפחתי', emoji: '👨‍👩‍👧', color: '#E0A96D' },
  { id: 'birthday', name: 'יום הולדת', emoji: '🎂', color: '#E58FA6' },
  { id: 'anniversary', name: 'תאריך חשוב', emoji: '💞', color: '#D97B93' },
  { id: 'vacation', name: 'חופשה', emoji: '🏖️', color: '#6CB4C9' },
  { id: 'pro', name: 'בעל מקצוע', emoji: '🧰', color: '#A39E93' },
  { id: 'couple', name: 'פעילות זוגית', emoji: '🥂', color: '#B48BD6' },
  { id: 'shopping', name: 'קניות', emoji: '🛒', color: '#8FB573' },
  { id: 'payment', name: 'תשלום', emoji: '💳', color: '#C9A15A' },
  { id: 'other', name: 'אחר', emoji: '📌', color: '#9AA3AE' }
];

export const eventType = (id: string) => EVENT_TYPES.find(t => t.id === id) ?? EVENT_TYPES[EVENT_TYPES.length - 1];

export const REWARD_IDEAS: { title: string; emoji: string; cost: number }[] = [
  { title: 'בחירת הסרט לערב', emoji: '🎬', cost: 150 },
  { title: 'בחירת המסעדה', emoji: '🍽️', cost: 300 },
  { title: 'ארוחת בוקר למיטה', emoji: '🥐', cost: 400 },
  { title: 'מסאז׳', emoji: '💆', cost: 500 },
  { title: 'פטור ממטלה בהסכמה', emoji: '🎟️', cost: 250 },
  { title: 'בחירת פעילות לסוף השבוע', emoji: '🗺️', cost: 400 },
  { title: 'ערב סושי', emoji: '🍣', cost: 600 }
];

/** Normalize a product name to detect duplicates ("ביצים ", "ביצים!" → "ביצים"). */
export function normName(s: string): string {
  return s.trim().toLowerCase().replace(/[״"'׳.,!?()\-]/g, '').replace(/\s+/g, ' ');
}

/** Guess a product's category/aisle from its name (for free-text shopping items). */
export function guessCategory(name: string): string {
  const n = normName(name);
  const known = STARTER_PRODUCTS.find(p => normName(p.name) === n);
  if (known) return known.category;
  const rules: [RegExp, string][] = [
    [/עגבני|מלפפ|בצל|שום|גזר|חסה|פלפל|תפוח|בננ|לימון|תפוז|ענב|אבטיח|פטרוזיל|כוסבר|אבוקדו|ירק|פרי|פירות|תות|קישוא|חציל|כרוב|ברוקולי|פטריות/, 'produce'],
    [/חלב|גבינ|יוגורט|קוטג|שמנת|חמאה|ביצ|לבנ|מעדן|שוקו/, 'dairy'],
    [/עוף|בשר|דג|סלמון|טונה|הודו|קציצ|שניצל|נקניק/, 'meat'],
    [/קפוא|גלידה|בצק עלים/, 'freezer'],
    [/מים|מיץ|קולה|סודה|בירה|יין|משקה/, 'drinks'],
    [/שוקולד|ביסלי|במבה|חטיף|עוגי|ממתק|צ׳יפס|צ'יפס/, 'snacks'],
    [/נוזל|ספוג|אקונומיקה|מנקה|מטהר|מגבונ|כפפות/, 'cleaning'],
    [/כביסה|מרכך|מסיר כתמים/, 'laundry'],
    [/שמפו|מרכך שיער|דאודורנט|קרם|משחת|מברשת|גילוח|תחבושות/, 'care'],
    [/סבון|ספוג גוף|אמבט/, 'bath'],
    [/נייר|טואלט|מפיות|שקיות|ניילון|אלומיניום/, 'paper'],
    [/נור|סוללות|מנורה/, 'home'],
    [/לחם|פית|אורז|פסטה|קמח|סוכר|שמן|קפה|תה|רוטב|שימור|קטניות|עדשים|טחינה|דגני|תבלין|מלח|ממרח|דבש|ריבה/, 'pantry']
  ];
  for (const [re, c] of rules) if (re.test(n)) return c;
  return 'other';
}

export function emojiFor(name: string): string | undefined {
  const n = normName(name);
  return STARTER_PRODUCTS.find(p => normName(p.name) === n)?.emoji;
}
