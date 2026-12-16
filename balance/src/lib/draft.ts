import type { MealItem } from '../data/types';

/** Hand-off of a draft meal to "מה אכלתי?" (for review before saving). */
const DRAFT = 'balance.draftItems';
export function setDraft(items: MealItem[], note?: string) { sessionStorage.setItem(DRAFT, JSON.stringify({ items, note })); }
export function takeDraft(): { items: MealItem[]; note?: string } | undefined {
  const v = sessionStorage.getItem(DRAFT);
  sessionStorage.removeItem(DRAFT);
  return v ? JSON.parse(v) : undefined;
}
