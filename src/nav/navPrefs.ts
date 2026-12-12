/**
 * Per-user navigation preferences (favorites + recents) for the global drawer.
 * Stored locally per device, keyed by user id, fully offline. Every access is
 * wrapped so a private-mode / blocked localStorage never breaks navigation.
 */

const FAV_KEY = (uid: string) => `vero_nav_fav_${uid}`;
const RECENT_KEY = (uid: string) => `vero_nav_recent_${uid}`;
const MAX_RECENTS = 5;

function readList(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
function writeList(key: string, list: string[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    /* ignore storage failures */
  }
}

// ---- Favorites (pinned shortcuts) -----------------------------------------
export function getFavorites(uid: string): string[] {
  return readList(FAV_KEY(uid));
}
export function isFavorite(uid: string, key: string): boolean {
  return getFavorites(uid).includes(key);
}
export function toggleFavorite(uid: string, key: string): string[] {
  const cur = getFavorites(uid);
  const next = cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key];
  writeList(FAV_KEY(uid), next);
  return next;
}

// ---- Recents (last opened) -------------------------------------------------
export function getRecents(uid: string): string[] {
  return readList(RECENT_KEY(uid));
}
/** Record a visit: move `key` to the front, dedupe, cap at MAX_RECENTS. */
export function pushRecent(uid: string, key: string): void {
  const cur = getRecents(uid).filter((k) => k !== key);
  writeList(RECENT_KEY(uid), [key, ...cur].slice(0, MAX_RECENTS));
}
