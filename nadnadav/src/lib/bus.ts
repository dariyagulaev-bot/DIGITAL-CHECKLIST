import { useEffect, useState } from 'react';

/** Global sheets that can be opened from anywhere (quick add, nudge, task details, search). */
export type SheetReq =
  | { kind: 'nudge'; to?: string; taskId?: string; productId?: string }
  | { kind: 'task'; id: string }
  | { kind: 'editTask'; id?: string; preset?: Record<string, unknown> }
  | { kind: 'addMissing' }
  | { kind: 'search' }
  | { kind: 'quickAdd' };

let current: SheetReq | null = null;
const subs = new Set<() => void>();
export function openSheet(r: SheetReq) { current = r; subs.forEach(f => f()); }
export function closeSheet() { current = null; subs.forEach(f => f()); }
export function useSheet(): SheetReq | null {
  const [, set] = useState(0);
  useEffect(() => { const f = () => set(x => x + 1); subs.add(f); return () => { subs.delete(f); }; }, []);
  return current;
}
