import { CapacitorHttp, registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { LocalNotifications, type LocalNotificationSchema } from '@capacitor/local-notifications';
import { Share } from '@capacitor/share';
import { BiometricAuth } from '@aparajita/capacitor-biometric-auth';
import { SecureStorage } from '@aparajita/capacitor-secure-storage';
import { b64, unb64 } from '../data/crypto';
import type { Push } from '../domain/alerts';
import type { Platform } from './index';

/** תוסף קטן משלנו: הדפסה / שמירה כ־PDF ופתיחת קובץ (android/app/src/main/java/.../DevicePlugin.java) */
const Device = registerPlugin<{ print(o: { name: string; html: string }): Promise<void>; open(o: { path: string; mime: string }): Promise<void>; name(): Promise<{ name: string }> }>('HozitDevice');
const BIO = 'hozit-unlock', DIR = 'Hozit';

async function write(path: string, data: Uint8Array, directory: Directory) {
  const step = 3 * 512 * 1024; // כפולה של 3, כדי שמקטעי base64 יתחברו נכון
  await Filesystem.writeFile({ path, directory, data: b64(data.subarray(0, step)), recursive: true });
  for (let i = step; i < data.length; i += step) await Filesystem.appendFile({ path, directory, data: b64(data.subarray(i, i + step)) });
  return (await Filesystem.getUri({ path, directory })).uri;
}
const safe = (n: string) => n.replace(/[\\/:*?"<>|]/g, '-');
const toNote = (p: Push, hide: boolean): LocalNotificationSchema => {
  const high = p.sev === 'critical' || p.sev === 'serious';
  return { id: p.id, title: p.title, body: p.body, largeBody: p.body, channelId: `${high ? 'high' : 'normal'}${hide ? '-private' : ''}`, smallIcon: 'ic_stat_hozit', iconColor: '#10294f', actionTypeId: p.key ? 'alert' : undefined, extra: { key: p.key, route: p.route }, schedule: { at: new Date(p.at), allowWhileIdle: true }, autoCancel: true };
};
export async function android(): Promise<Platform> {
  const name = await Device.name().then(r => r.name, () => 'טלפון Android');
  let backCb: (() => boolean) | null = null;
  await App.addListener('backButton', () => { if (!backCb?.()) void App.minimizeApp(); });
  for (const hide of [false, true]) for (const [id, label, importance] of [['high', 'דחופות', 5], ['normal', 'רגילות', 4]] as const)
    await LocalNotifications.createChannel({ id: `${id}${hide ? '-private' : ''}`, name: `התראות ${label}${hide ? ' (מוסתרות במסך הנעילה)' : ''}`, importance, visibility: hide ? 0 : 1, vibration: true, lights: true });
  await LocalNotifications.registerActionTypes({ types: [{ id: 'alert', actions: [{ id: 'handled', title: 'סימון כטופלה', foreground: true }, { id: 'snooze', title: 'דחייה למחר', foreground: true }] }] });
  return {
    kind: 'android', deviceName: name,
    http: async (url, body, headers, timeout) => { const r = await CapacitorHttp.request({ method: 'POST', url, data: body, headers: { 'Content-Type': 'application/json', ...headers }, connectTimeout: Math.min(timeout, 8000), readTimeout: timeout, responseType: 'json' }); return { status: r.status, data: typeof r.data === 'string' ? JSON.parse(r.data) : r.data }; },
    async saveFile(n, d) { const uri = await write(safe(n), d, Directory.Cache); try { await Share.share({ title: n, files: [uri], dialogTitle: 'שמירה או שיתוף' }); return true; } catch { return false; } },
    async openFile(n, d, mime) { const uri = await write(`open/${safe(n)}`, d, Directory.Cache); await Device.open({ path: uri, mime }); },
    print: (n, html) => Device.print({ name: n, html }),
    notify: {
      supported: true,
      status: async () => { const r = (await LocalNotifications.checkPermissions()).display; return r === 'granted' ? 'granted' : r === 'denied' ? 'denied' : 'prompt'; },
      request: async () => (await LocalNotifications.requestPermissions()).display === 'granted',
      async schedule(plan, hide) {
        const old = (await LocalNotifications.getPending()).notifications; if (old.length) await LocalNotifications.cancel({ notifications: old.map(n => ({ id: n.id })) });
        if (plan.length) await LocalNotifications.schedule({ notifications: plan.map(p => toNote(p, hide)) });
        return plan.length;
      },
      test: async (p, hide) => { await LocalNotifications.schedule({ notifications: [toNote(p, hide)] }); },
      exact: async () => (await LocalNotifications.checkExactNotificationSetting()).exact_alarm === 'granted', askExact: async () => { await LocalNotifications.changeExactNotificationSetting(); },
    },
    onAlertAction: cb => { void LocalNotifications.addListener('localNotificationActionPerformed', a => { const x = a.notification.extra ?? {}; cb({ action: a.actionId === 'handled' ? 'handled' : a.actionId === 'snooze' ? 'snooze' : 'open', key: x.key ?? '', route: x.route ?? { name: 'alerts' } }); }); },
    biometric: {
      available: async () => (await BiometricAuth.checkBiometry()).isAvailable,
      save: async s => { await BiometricAuth.authenticate({ reason: 'הפעלת כניסה בטביעת אצבע', cancelTitle: 'ביטול', androidTitle: 'כניסה בטביעת אצבע' }); await SecureStorage.set(BIO, s); },
      load: async () => { await BiometricAuth.authenticate({ reason: 'כניסה למערכת', cancelTitle: 'שימוש בסיסמה', androidTitle: 'כניסה למערכת', androidConfirmationRequired: false }); return (await SecureStorage.get(BIO)) as string | null; },
      enabled: async () => (await SecureStorage.keys()).includes(BIO), clear: async () => { await SecureStorage.remove(BIO); },
    },
    backups: {
      where: 'מסמכים / Hozit', write: async (n, d) => { await write(`${DIR}/${n}`, d, Directory.Documents); },
      list: async () => { try { return (await Filesystem.readdir({ path: DIR, directory: Directory.Documents })).files.filter(f => f.name.endsWith('.hozit')).map(f => ({ name: f.name, size: f.size })); } catch { return []; } },
      read: async n => unb64((await Filesystem.readFile({ path: `${DIR}/${n}`, directory: Directory.Documents })).data as string), remove: async n => { await Filesystem.deleteFile({ path: `${DIR}/${n}`, directory: Directory.Documents }); },
    },
    onBack: cb => { backCb = cb; }, onResume: cb => { void App.addListener('resume', cb); },
  };
}
