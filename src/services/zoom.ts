/**
 * Accessibility display-zoom. Scales the whole UI (not just text) via the
 * document root's CSS `zoom`, which is reliable in Chrome/Edge — the browsers
 * VERO runs in, including offline from a file://. The chosen level is persisted
 * per device in localStorage and re-applied at startup, so it survives reloads.
 * Fully offline; no dependency on the OS/browser zoom.
 */

const KEY = 'vero_zoom';
export const ZOOM_LEVELS = [80, 90, 100, 110, 125, 150] as const;
export const DEFAULT_ZOOM = 100;

export function getStoredZoom(): number {
  try {
    const v = parseInt(localStorage.getItem(KEY) ?? '', 10);
    return (ZOOM_LEVELS as readonly number[]).includes(v) ? v : DEFAULT_ZOOM;
  } catch {
    return DEFAULT_ZOOM;
  }
}

export function applyZoom(pct: number): void {
  try {
    // `zoom` is not in the typed CSSStyleDeclaration but is honored by Chromium.
    (document.documentElement.style as unknown as Record<string, string>).zoom =
      pct === 100 ? '' : String(pct / 100);
  } catch {
    /* no-op: never let an accessibility tweak break the app */
  }
}

export function setStoredZoom(pct: number): void {
  try {
    localStorage.setItem(KEY, String(pct));
  } catch {
    /* ignore storage failures (private mode); still apply for this session */
  }
  applyZoom(pct);
}

/** Apply the saved zoom once at bootstrap (before first paint where possible). */
export function applyStoredZoom(): void {
  applyZoom(getStoredZoom());
}

/** The next level in `dir` (−1 smaller, +1 larger), clamped to the range. */
export function stepZoom(current: number, dir: -1 | 1): number {
  const levels = ZOOM_LEVELS as readonly number[];
  const i = levels.indexOf(current);
  const from = i < 0 ? levels.indexOf(DEFAULT_ZOOM) : i;
  const j = Math.min(levels.length - 1, Math.max(0, from + dir));
  return levels[j];
}

export function canZoom(pct: number, dir: -1 | 1): boolean {
  return stepZoom(pct, dir) !== pct;
}
