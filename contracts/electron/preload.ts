import { contextBridge, ipcRenderer } from 'electron';
/** הגשר היחיד בין הממשק ל־Windows. הערוצים מוגבלים לרשימה שב־main.ts. */
contextBridge.exposeInMainWorld('hozit', {
  name: decodeURIComponent(process.argv.find(a => a.startsWith('--hozit-name='))?.slice(13) ?? ''),
  call: async (ch: string, ...args: unknown[]) => { const r = await ipcRenderer.invoke('hozit', ch, ...args); if (r.error !== undefined) throw new Error(r.error); return r.value; },
  on: (ev: 'alert' | 'resume', cb: (x: unknown) => void) => { ipcRenderer.on(ev, (_e, x) => cb(x)); },
});
