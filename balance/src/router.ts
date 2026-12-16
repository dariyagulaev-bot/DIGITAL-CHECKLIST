import { useSyncExternalStore } from 'react';

/** Tiny hash router: #/path?query. Works offline and from any sub-folder. */
export interface Route { path: string; q: URLSearchParams }

function read(): Route {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, qs] = h.split('?');
  return { path: path || '', q: new URLSearchParams(qs ?? '') };
}

let current = read();
const subs = new Set<() => void>();
window.addEventListener('hashchange', () => {
  current = read();
  subs.forEach(f => f());
  window.scrollTo(0, 0);
});

export function useRoute(): Route {
  return useSyncExternalStore(cb => { subs.add(cb); return () => subs.delete(cb); }, () => current);
}

export function go(path: string, q?: Record<string, string | number | undefined>, replace = false) {
  const params = q ? new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])).toString() : '';
  const hash = `#/${path}${params ? '?' + params : ''}`;
  if (replace) { history.replaceState(null, '', hash); current = read(); subs.forEach(f => f()); }
  else location.hash = hash;
}

// Toasts
type ToastListener = (msg: string) => void;
const toastSubs = new Set<ToastListener>();
export const toast = (msg: string) => toastSubs.forEach(f => f(msg));
export const onToast = (f: ToastListener) => { toastSubs.add(f); return () => { toastSubs.delete(f); }; };
