import { mutate, newId, readKind, type Change } from './store';
import { TASK_LIBRARY } from '../../shared/catalog';
import { addDays, deviceTz, today as todayOf } from '../../shared/dates';
import { taskWeight, pointsFor } from '../../shared/tasks';
import { KINDS, type Completion } from '../../shared/types';

/**
 * Demo data, clearly marked (demo: true, shown with a "הדגמה" tag) and removable in one tap.
 * Only for trying the app out: real use never needs it.
 */
export async function loadDemo(meId: string) {
  const members = await readKind('member');
  const other = members.find(m => m.id !== meId)?.id ?? meId;
  const today = todayOf(deviceTz());
  const now = Date.now();
  const changes: Change[] = [];
  const picks = ['שטיפת רצפה', 'ניקוי מקלחת', 'הורדת זבל', 'ניקוי חלונות', 'קיפול כביסה', 'שטיפת כלים', 'החלפת מצעים', 'השקיית עציצים'];
  const ids: Record<string, string> = {};
  picks.forEach((title, i) => {
    const l = TASK_LIBRARY.find(x => x.title === title)!;
    const id = newId('demo-k');
    ids[title] = id;
    const assignee = i % 2 ? other : meId;
    const due = title === 'ניקוי חלונות' ? addDays(today, -9) : addDays(today, (i % 4) - 1);
    changes.push({ kind: 'task', id, type: 'put', data: { ...l, assignee, due, reminders: true, status: 'open', createdAt: now, demo: true } });
  });
  // three weeks of history: one member clearly ahead
  for (let d = 1; d <= 21; d++) {
    const day = addDays(today, -d);
    const n = d % 3 === 0 ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const title = picks[(d + k) % picks.length];
      const l = TASK_LIBRARY.find(x => x.title === title)!;
      const by = (d + k) % 4 === 0 ? other : meId;
      const w = taskWeight(l);
      const c: Completion = { id: `${ids[title]}:${day}:${k}`, taskId: ids[title], title, emoji: l.emoji, category: l.category, by, responsible: by, at: now - d * 86400000, day, due: day, late: false, lateDays: 0, minutes: l.durationMin, effort: l.effort, weight: w, points: pointsFor(w, 0), demo: true };
      changes.push({ kind: 'done', id: c.id, type: 'create', data: c as unknown as Record<string, unknown> });
    }
  }
  changes.push(
    { kind: 'shop', id: newId('demo-s'), type: 'create', data: { name: 'אבוקדו', key: 'אבוקדו', emoji: '🥑', aisle: 'produce', qty: 3, requestedBy: other, addedAt: now - 3600000, note: 'רק אם יש מבצע', demo: true } },
    { kind: 'expense', id: newId('demo-e'), type: 'put', data: { title: 'חשמל', amount: 412, category: 'electric', date: today, dueDate: addDays(today, 4), split: { type: 'equal' }, paid: false, remindDays: 3, createdAt: now, demo: true } },
    { kind: 'event', id: newId('demo-v'), type: 'put', data: { title: 'טכנאי מזגנים', type: 'pro', date: addDays(today, 2), time: '10:00', member: meId, repeat: 'none', remindMin: 60, createdAt: now, demo: true } },
    { kind: 'appliance', id: newId('demo-ap'), type: 'put', data: { name: 'מכונת כביסה', model: 'דגם לדוגמה', purchaseDate: addDays(today, -700), warrantyUntil: addDays(today, 25), history: [], createdAt: now, demo: true } },
    { kind: 'recipe', id: newId('demo-r'), type: 'put', data: { name: 'שקשוקה', emoji: '🍳', servings: 2, minutes: 25, ingredients: [{ name: 'ביצים', qty: '4' }, { name: 'עגבניות', qty: '5' }, { name: 'בצל', qty: '1' }, { name: 'פלפל אדום', qty: '1' }], steps: 'מטגנים בצל ופלפל, מוסיפים עגבניות ומבשלים 10 דקות. שוברים ביצים ומכסים עד שמתייצבות.', createdAt: now, demo: true } }
  );
  for (let i = 0; i < changes.length; i += 300) await mutate(changes.slice(i, i + 300));
}

export async function removeDemo(): Promise<number> {
  const changes: Change[] = [];
  for (const k of KINDS) for (const r of (await readKind(k)) as unknown as { id: string; demo?: boolean }[]) if (r.demo) changes.push({ kind: k, id: r.id, type: 'del' });
  for (let i = 0; i < changes.length; i += 300) await mutate(changes.slice(i, i + 300));
  return changes.length;
}
