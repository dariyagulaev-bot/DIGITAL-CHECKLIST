import { registerSW } from 'virtual:pwa-register';

/**
 * App updates. On iPhone a home-screen app often resumes from memory instead of reloading,
 * so besides the check on start we also check whenever the app comes back to the foreground
 * (at most every 10 minutes). A new version installs itself and the page reloads.
 */

declare const __APP_VERSION__: string;
export const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

let reg: ServiceWorkerRegistration | undefined;
let lastCheck = 0;

export function startUpdates() {
  registerSW({
    immediate: true,
    onRegisteredSW(_url, r) {
      reg = r;
      const check = () => {
        if (!reg || !navigator.onLine || Date.now() - lastCheck < 10 * 60 * 1000) return;
        lastCheck = Date.now();
        reg.update().catch(() => {});
      };
      document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check());
      setInterval(check, 60 * 60 * 1000);
    }
  });
}

/** For the "בדיקת עדכונים" button. Resolves to true if a new version is being installed. */
export async function checkNow(): Promise<boolean> {
  if (!reg) reg = await navigator.serviceWorker?.getRegistration();
  if (!reg) return false;
  lastCheck = Date.now();
  await reg.update();
  return !!(reg.installing || reg.waiting);
}
