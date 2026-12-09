import { useCallback, useEffect, useState } from 'react';

/**
 * Fullscreen helpers (offline-safe, cross-browser incl. WebKit/iPad prefix).
 *
 * VERO frequently runs as a single HTML file opened directly in the browser,
 * where the address bar/tab strip stays visible. Fullscreen (the Fullscreen
 * API) hides that chrome and gives an immersive, kiosk-like view — toggled by
 * a header button OR a double-click anywhere on the page (like a video player).
 * The Fullscreen API requires a user gesture, which both paths provide.
 */

type FsDoc = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};
type FsEl = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

export function fullscreenElement(): Element | null {
  const d = document as FsDoc;
  return document.fullscreenElement ?? d.webkitFullscreenElement ?? null;
}

export function fullscreenSupported(): boolean {
  const el = document.documentElement as FsEl;
  return !!(el.requestFullscreen || el.webkitRequestFullscreen);
}

export async function enterFullscreen(): Promise<void> {
  const el = document.documentElement as FsEl;
  try {
    if (el.requestFullscreen) await el.requestFullscreen();
    else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
  } catch {
    /* denied by the browser or unsupported — stay windowed */
  }
}

export async function exitFullscreen(): Promise<void> {
  const d = document as FsDoc;
  try {
    if (document.exitFullscreen) await document.exitFullscreen();
    else if (d.webkitExitFullscreen) await d.webkitExitFullscreen();
  } catch {
    /* ignore */
  }
}

export async function toggleFullscreen(): Promise<void> {
  if (fullscreenElement()) await exitFullscreen();
  else await enterFullscreen();
}

/** Live fullscreen state + a toggle, for a button to reflect. */
export function useFullscreen() {
  const [isFs, setIsFs] = useState<boolean>(() => !!fullscreenElement());
  useEffect(() => {
    const onChange = () => setIsFs(!!fullscreenElement());
    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('webkitfullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      document.removeEventListener('webkitfullscreenchange', onChange);
    };
  }, []);
  const toggle = useCallback(() => {
    void toggleFullscreen();
  }, []);
  return { isFs, supported: fullscreenSupported(), toggle };
}

// Elements where a double-click means something else (editing, selecting,
// signing, clicking) — never hijack those into a fullscreen toggle.
const INTERACTIVE =
  'input, textarea, select, button, a, label, canvas, img, [contenteditable], [role="button"], .no-fullscreen';

/**
 * Global gesture: double-click on empty/content areas toggles fullscreen.
 * Skips interactive controls and ignores a double-click that selected text.
 */
export function useDoubleClickFullscreen(): void {
  useEffect(() => {
    if (!fullscreenSupported()) return;
    const onDbl = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target || target.closest(INTERACTIVE)) return;
      const sel = window.getSelection?.();
      if (sel && sel.toString().trim().length > 0) return;
      void toggleFullscreen();
    };
    document.addEventListener('dblclick', onDbl);
    return () => document.removeEventListener('dblclick', onDbl);
  }, []);
}
