/** הגשר בין המערכת למכשיר. כל פלטפורמה מממשת את אותו ממשק. */
import type { Http } from '../data/sync';
import type { Push } from '../domain/alerts';
export interface Platform {
  kind: 'windows' | 'android' | 'web';
  deviceName: string;
  http: Http;
  /** שומר קובץ במקום שהמשתמש בוחר. false = בוטל */
  saveFile(name: string, data: Uint8Array, mime: string): Promise<boolean>;
  /** פותח קובץ באפליקציה חיצונית */
  openFile?(name: string, data: Uint8Array, mime: string): Promise<void>;
  /** PDF / הדפסה */
  pdf?(name: string, html: string): Promise<boolean>;
  print?(name: string, html: string): Promise<void>;
  notify: { supported: boolean; status(): Promise<'granted' | 'denied' | 'prompt'>; request(): Promise<boolean>; schedule(plan: Push[], hide: boolean): Promise<number>; test(p: Push, hide: boolean): Promise<void>; exact?(): Promise<boolean>; askExact?(): Promise<void> };
  onAlertAction(cb: (a: { action: 'open' | 'handled' | 'snooze'; key: string; route: Push['route'] }) => void): void;
  biometric?: { available(): Promise<boolean>; save(secret: string): Promise<void>; load(): Promise<string | null>; enabled(): Promise<boolean>; clear(): Promise<void> };
  /** גיבוי אוטומטי לתיקייה קבועה */
  backups?: { where: string; write(name: string, data: Uint8Array): Promise<void>; list(): Promise<{ name: string; size: number }[]>; read(name: string): Promise<Uint8Array>; remove(name: string): Promise<void>; reveal?(): Promise<void> };
  /** שרת הסנכרון המובנה (Windows) */
  server?: { info(): Promise<{ on: boolean; port: number; addrs: string[]; error?: string }>; set(on: boolean): Promise<{ on: boolean; port: number; addrs: string[]; error?: string }> };
  autostart?: { get(): Promise<boolean>; set(on: boolean): Promise<void> };
  onBack?(cb: () => boolean): void;
  onResume(cb: () => void): void;
}
export const DEMO = import.meta.env.MODE === 'demo';
export let platform: Platform;
export async function initPlatform() {
  if ((window as any).hozit) platform = (await import('./windows')).windows();
  else if (!DEMO && (await import('@capacitor/core')).Capacitor.isNativePlatform()) platform = await (await import('./android')).android();
  else platform = (await import('./web')).web();
  return platform;
}
