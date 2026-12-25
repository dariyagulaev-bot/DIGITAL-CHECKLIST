import { fetchHttp } from '../data/sync';
import type { Push } from '../domain/alerts';
import { DEMO, type Platform } from './index';
const claudeDownloads = async () => { try { const c = (window as any).claude; return c?.use ? await c.use('downloads') : null; } catch { return null; } };
/** דפדפן: לגרסת ההתנסות ולפיתוח. */
export function web(): Platform {
  return {
    kind: 'web', deviceName: DEMO ? 'גרסת התנסות' : 'דפדפן', http: fetchHttp,
    async saveFile(name, data, mime) {
      const blob = new Blob([data as Uint8Array<ArrayBuffer>], { type: mime });
      const d = await claudeDownloads(); if (d) { try { await d.save({ filename: name, data: blob }); return true; } catch { return false; } }
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000); return true;
    },
    async print(name, html) {
      const d = await claudeDownloads(); if (d) { await d.save({ filename: `${name}.html`, data: new Blob([html], { type: 'text/html' }) }); return; }
      const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;width:0;height:0;border:0'; document.body.append(f);
      f.contentDocument!.open(); f.contentDocument!.write(html); f.contentDocument!.close(); await new Promise(r => setTimeout(r, 300)); f.contentWindow!.print(); setTimeout(() => f.remove(), 60_000);
    },
    notify: { supported: false, status: async () => 'denied', request: async () => false, schedule: async () => 0, test: async (_p: Push) => {} },
    onAlertAction() {}, onResume(cb) { document.addEventListener('visibilitychange', () => { if (!document.hidden) cb(); }); },
  };
}
