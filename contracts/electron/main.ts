/** תוכנת Windows: חלון, מגש המערכת, התראות, שרת הסנכרון הביתי, גיבויים, PDF והדפסה. */
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, net, Notification, powerMonitor, protocol, safeStorage, session, shell, Tray } from 'electron';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { basename, extname, join, normalize, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { lanAddresses, listen, PORT } from '../server/node';
import type { Push } from '../src/domain/alerts';

if (process.env.HOZIT_DATA) app.setPath('userData', process.env.HOZIT_DATA); // לבדיקות ולהתקנה ניידת
app.setAppUserModelId('app.hozit.contracts'); app.commandLine.appendSwitch('lang', 'he');
protocol.registerSchemesAsPrivileged([{ scheme: 'hozit', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

const root = app.getAppPath(), dist = join(root, 'dist'), data = app.getPath('userData'), openDir = join(app.getPath('temp'), 'hozit-open');
const asset = (n: string) => join(root, 'electron', 'assets', n), icon = nativeImage.createFromPath(asset('icon.png'));
let win: BrowserWindow | null = null, tray: Tray | null = null, quitting = false;
const writeSafe = (f: string, d: string | Uint8Array) => { mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(`${f}.tmp`, d); renameSync(`${f}.tmp`, f); };

/* ── הגדרות התוכנה (לא נתונים אישיים) ── */
interface Prefs { server?: boolean; trayAsked?: boolean; bounds?: Electron.Rectangle; max?: boolean }
const prefsFile = join(data, 'prefs.json'); let prefs: Prefs = {}; try { prefs = JSON.parse(readFileSync(prefsFile, 'utf8')); } catch { /* הפעלה ראשונה */ }
const save = (p: Partial<Prefs>) => { prefs = { ...prefs, ...p }; writeSafe(prefsFile, JSON.stringify(prefs)); };

/* ── חלון ── */
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.wasm': 'application/wasm' };
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' blob: data:; worker-src 'self' blob:; frame-src 'self' blob: about:; object-src 'none'; base-uri 'none'; form-action 'none'";
const pages = new Map<string, string>();
function serve(req: Request): Response {
  const u = new URL(req.url);
  if (u.host === 'print') { const h = pages.get(u.pathname.slice(1)); return h ? new Response(h, { headers: { 'content-type': MIME['.html'], 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:" } }) : new Response('', { status: 404 }); }
  const f = normalize(join(dist, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname)));
  if (u.host !== 'app' || !f.startsWith(dist + sep) || !existsSync(f)) return new Response('', { status: 404 });
  return new Response(new Uint8Array(readFileSync(f)), { headers: { 'content-type': MIME[extname(f)] ?? 'application/octet-stream', 'content-security-policy': CSP, 'x-content-type-options': 'nosniff' } });
}
function openWindow(show = true) {
  if (win) { if (show) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } return; }
  win = new BrowserWindow({ width: 1360, height: 860, ...prefs.bounds, minWidth: 380, minHeight: 560, show: false, title: 'חוזית', icon, backgroundColor: '#10294f', autoHideMenuBar: true, webPreferences: { preload: join(root, 'dist-electron', 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: false, additionalArguments: [`--hozit-name=${encodeURIComponent(hostname())}`] } });
  if (prefs.max) win.maximize(); if (!show) win.hide(); else win.once('ready-to-show', () => win?.show());
  void win.loadURL('hozit://app/index.html');
  win.on('close', e => { if (!win) return; save({ bounds: win.getNormalBounds(), max: win.isMaximized() }); if (quitting) return; e.preventDefault(); void toTray(); });
  win.on('closed', () => { win = null; });
  win.webContents.on('context-menu', (_e, p) => { if (p.isEditable || p.selectionText) Menu.buildFromTemplate([...(p.isEditable ? [{ role: 'undo' as const, label: 'ביטול פעולה' }, { role: 'cut' as const, label: 'גזירה' }] : []), { role: 'copy', label: 'העתקה' }, ...(p.isEditable ? [{ role: 'paste' as const, label: 'הדבקה' }] : []), { role: 'selectAll', label: 'בחירת הכול' }]).popup(); });
}
async function toTray() {
  if (!prefs.trayAsked && win) {
    const r = await dialog.showMessageBox(win, { type: 'info', title: 'חוזית', message: 'התוכנה ממשיכה לפעול ליד השעון', detail: 'כך ההתראות והסנכרון עם הטלפון ממשיכים לעבוד. ליציאה מלאה: לחיצה ימנית על הסמל ליד השעון, ואז "יציאה".', buttons: ['הבנתי', 'יציאה מלאה'], defaultId: 0, cancelId: 0, checkboxLabel: 'להפעיל אוטומטית עם Windows (מומלץ)', checkboxChecked: true, noLink: true });
    save({ trayAsked: true }); if (r.checkboxChecked) autostart(true); if (r.response === 1) return quit();
  }
  win?.hide();
}
function quit() { quitting = true; app.quit(); }
const autostart = (on: boolean) => app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] });

/* ── התראות: התוכנית נשמרת מוצפנת, ולכן פועלת גם כשהמערכת נעולה או אחרי הפעלה מחדש ── */
const planFile = join(data, 'plan.bin'); let plan: Push[] = []; const live = new Set<Notification>();
const storePlan = () => { try { if (safeStorage.isEncryptionAvailable()) writeSafe(planFile, safeStorage.encryptString(JSON.stringify(plan))); } catch (e) { console.error('plan', e); } };
function loadPlan() { try { plan = JSON.parse(safeStorage.decryptString(readFileSync(planFile))); } catch { plan = []; } }
function show(p: Push) {
  const n = new Notification({ title: p.title, body: p.body, icon, urgency: p.sev === 'critical' ? 'critical' : 'normal', timeoutType: p.sev === 'critical' ? 'never' : 'default' });
  live.add(n); n.on('click', () => { live.delete(n); openWindow(); send('alert', { action: 'open', key: p.key, route: p.route }); }); n.on('close', () => live.delete(n)); n.on('failed', (_e, x) => { live.delete(n); console.error('notification', x); }); n.show();
}
function tick() {
  const now = Date.now(), due = plan.filter(p => p.at <= now); if (!due.length) return; plan = plan.filter(p => p.at > now); storePlan();
  if (due.length > 3) show({ ...due[0], title: `${due.length} התראות ממתינות`, body: due.slice(0, 4).map(d => d.title).join('\n'), key: '', route: { name: 'alerts' } as Push['route'] }); else due.forEach(show);
}
let queue: [string, unknown][] = [], ready = false;
const send = (ev: string, x?: unknown) => { if (ready && win) win.webContents.send(ev, x); else queue.push([ev, x]); };

/* ── שרת הסנכרון הביתי ── */
let srv: Awaited<ReturnType<typeof listen>> | null = null, srvError = '';
async function server(on: boolean) {
  if (on && !srv) try { srv = await listen(join(data, 'sync'), +(process.env.HOZIT_PORT ?? PORT)); srvError = ''; } catch (e: any) { srvError = e.code === 'EADDRINUSE' ? 'הפורט 47615 תפוס על ידי תוכנה אחרת' : `השרת לא עלה: ${e.message}`; }
  if (!on && srv) { srv.server.closeAllConnections(); srv.server.close(); srv = null; }
  return info();
}
const info = () => ({ on: !!srv, port: srv?.port ?? PORT, addrs: lanAddresses(), error: srvError || undefined });

/* ── קבצים והדפסה ── */
const backups = process.env.HOZIT_DATA ? join(data, 'backups') : join(app.getPath('documents'), 'Hozit Backups');
const clean = (n: string) => basename(String(n)).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').slice(0, 150) || 'קובץ', bk = (n: string) => { if (!/^[\w.-]+\.hozit$/.test(n)) throw new Error('שם גיבוי לא תקין'); return join(backups, n); };
async function saveAs(name: string, bytes: Uint8Array) { const e = extname(name).slice(1); const r = await dialog.showSaveDialog(win!, { defaultPath: join(app.getPath('documents'), clean(name)), filters: e ? [{ name: e.toUpperCase(), extensions: [e] }] : [] }); if (r.canceled || !r.filePath) return false; writeFileSync(r.filePath, bytes); return true; }
async function withPage<T>(html: string, fn: (w: BrowserWindow) => Promise<T>): Promise<T> {
  const id = randomUUID(); pages.set(id, html); const w = new BrowserWindow({ show: false, width: 1000, height: 1300, webPreferences: { sandbox: true, javascript: false, spellcheck: false } });
  try { await w.loadURL(`hozit://print/${id}`); return await fn(w); } finally { pages.delete(id); w.destroy(); }
}
const RISKY = /\.(exe|msi|bat|cmd|com|scr|ps1|vbs|js|jse|wsf|hta|lnk|reg|cpl|jar|msc|pif)$/i;
const api: Record<string, (...a: any[]) => unknown> = {
  http: async (url: string, body: string, headers: Record<string, string>, timeout: number) => { if (!/^https?:\/\//i.test(url)) throw new Error('כתובת לא תקינה'); const r = await net.fetch(url, { method: 'POST', body, headers: { 'content-type': 'application/json', ...headers }, signal: AbortSignal.timeout(timeout), credentials: 'omit', cache: 'no-store' }); return { status: r.status, data: await r.json().catch(() => ({})) }; },
  save: saveAs,
  openFile: async (n: string, b: Uint8Array) => { if (RISKY.test(n)) throw new Error('מטעמי בטיחות אי אפשר לפתוח קובץ מסוג זה מתוך המערכת'); const f = join(openDir, randomUUID(), clean(n)); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, b); const e = await shell.openPath(f); if (e) throw new Error('אין תוכנה שפותחת את סוג הקובץ הזה'); },
  pdf: async (n: string, html: string) => { const b = await withPage(html, w => w.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true })); return saveAs(`${n}.pdf`, b); },
  print: (html: string) => withPage(html, w => new Promise<void>((ok, no) => w.webContents.print({ printBackground: true }, (done, why) => (done || /cancel/i.test(why) ? ok() : no(new Error(`ההדפסה נכשלה: ${why}`)))))),
  schedule: (p: Push[]) => { tick(); plan = p; storePlan(); return p.length; }, notify: (p: Push) => { setTimeout(() => show(p), Math.max(0, p.at - Date.now())); },
  'backup:write': (n: string, b: Uint8Array) => writeSafe(bk(n), b), 'backup:list': () => (existsSync(backups) ? readdirSync(backups).filter(f => f.endsWith('.hozit')).map(name => ({ name, size: statSync(join(backups, name)).size })) : []),
  'backup:read': (n: string) => new Uint8Array(readFileSync(bk(n))), 'backup:remove': (n: string) => unlinkSync(bk(n)), 'backup:reveal': async () => { mkdirSync(backups, { recursive: true }); await shell.openPath(backups); },
  'server:info': info, 'server:set': async (on: boolean) => { const r = await server(on); save({ server: on }); return r; },
  'autostart:get': () => app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin, 'autostart:set': autostart,
  ready: () => { ready = true; for (const [e, x] of queue.splice(0)) win?.webContents.send(e, x); },
};
ipcMain.handle('hozit', async (e, ch: string, ...args) => { try { if (!e.senderFrame?.url.startsWith('hozit://app/') || !Object.hasOwn(api, ch)) throw new Error('פעולה לא מורשית'); return { value: await api[ch](...args) }; } catch (x) { console.error(ch, x); return { error: (x as Error).message || 'הפעולה נכשלה' }; } });

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => openWindow()); app.on('before-quit', () => { quitting = true; }); app.on('window-all-closed', () => {});
  app.on('web-contents-created', (_e, c) => { c.setWindowOpenHandler(({ url }) => { if (/^(https?|mailto|tel):/.test(url)) void shell.openExternal(url); return { action: 'deny' }; }); c.on('will-navigate', (e, u) => { if (!u.startsWith('hozit://')) e.preventDefault(); }); c.on('did-start-navigation', d => { if (d.isMainFrame && !d.isSameDocument && c === win?.webContents) ready = false; }); });
  void app.whenReady().then(async () => {
    protocol.handle('hozit', serve); Menu.setApplicationMenu(null); session.defaultSession.setSpellCheckerEnabled(false); rmSync(openDir, { recursive: true, force: true });
    session.defaultSession.setPermissionRequestHandler((_w, p, cb) => cb(['clipboard-sanitized-write', 'persistent-storage'].includes(p)));
    loadPlan(); if (prefs.server) await server(true);
    tray = new Tray(icon.resize({ width: 16, height: 16, quality: 'best' })); tray.setToolTip('חוזית'); tray.on('click', () => openWindow());
    tray.setContextMenu(Menu.buildFromTemplate([{ label: 'פתיחת חוזית', click: () => openWindow() }, { type: 'separator' }, { label: 'יציאה', click: quit }]));
    openWindow(!process.argv.includes('--hidden')); tick(); setInterval(tick, 15_000);
    powerMonitor.on('resume', () => { tick(); send('resume'); }); app.on('browser-window-focus', () => send('resume'));
  });
  app.on('quit', () => { try { rmSync(openDir, { recursive: true, force: true }); } catch { /* קובץ עדיין פתוח בתוכנה אחרת */ } });
}
