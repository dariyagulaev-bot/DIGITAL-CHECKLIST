import type { Platform } from './index';
/** גשר ל־Electron; הפונקציות עצמן ב־electron/main.ts */
export function windows(): Platform {
  const h = (window as any).hozit;
  return {
    kind: 'windows', deviceName: h.name || 'מחשב Windows', http: (url, body, headers, timeout) => h.call('http', url, body, headers, timeout),
    saveFile: (n, d) => h.call('save', n, d), openFile: (n, d) => h.call('openFile', n, d), pdf: (n, html) => h.call('pdf', n, html), print: (_n, html) => h.call('print', html),
    notify: { supported: true, status: async () => 'granted', request: async () => true, schedule: plan => h.call('schedule', plan), test: p => h.call('notify', p) },
    onAlertAction: cb => { h.on('alert', cb); void h.call('ready'); }, onResume: cb => h.on('resume', cb),
    backups: { where: 'מסמכים \\ Hozit Backups', write: (n, d) => h.call('backup:write', n, d), list: () => h.call('backup:list'), read: n => h.call('backup:read', n), remove: n => h.call('backup:remove', n), reveal: () => h.call('backup:reveal') },
    server: { info: () => h.call('server:info'), set: on => h.call('server:set', on) }, autostart: { get: () => h.call('autostart:get'), set: on => h.call('autostart:set', on) },
  };
}
