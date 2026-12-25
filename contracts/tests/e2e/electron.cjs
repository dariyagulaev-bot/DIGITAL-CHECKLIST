/** node tests/e2e/electron.cjs [נתיב ל־Hozit.exe] — התוכנה עצמה: הקמה, שימוש, PDF, התראות, גיבוי, סנכרון, הפעלה מחדש. */
const { _electron } = require('playwright'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), T = require('./lib.cjs');
const { step, assert } = T, exe = process.argv[2], root = path.join(__dirname, '..', '..'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hozit-e-')), pass = 'סיסמה-חזקה-1', PORT = 47800;
const errs = [], apps = [];
async function launch(name, port, extra = []) {
  const o = { args: [...(exe ? [] : [root]), ...(process.platform === 'linux' ? ['--no-sandbox', '--password-store=basic'] : []), ...extra], env: { ...process.env, HOZIT_DATA: path.join(tmp, name), HOZIT_PORT: String(port) }, timeout: 40000 }; if (exe) o.executablePath = exe; else o.executablePath = require(path.join(root, 'node_modules/electron'));
  const a = await _electron.launch(o); apps.push(a);
  await a.evaluate(({ dialog, Notification }, dir) => { const p = process.getBuiltinModule('node:path'); globalThis.__shown = []; dialog.showSaveDialog = async (_w, x) => ({ canceled: false, filePath: p.join(dir, p.basename(x.defaultPath)) }); const s = Notification.prototype.show; Notification.prototype.show = function () { globalThis.__shown.push(this.title); globalThis.__last = this; return s.call(this); }; }, tmp);
  const p = await a.firstWindow(); p.setDefaultTimeout(12000); p.on('pageerror', e => errs.push(e.message)); return { a, p };
}
(async () => { try {
  let { a, p } = await launch('pc', PORT);
  await step('עברית, חלון נעול מפני Node, הצפנה זמינה', async () => { assert.equal(await p.evaluate(() => document.documentElement.dir + typeof window.require + !!crypto.subtle), 'rtlundefinedtrue'); });
  await step('חשבון חדש', () => T.setup(p, 'dana', pass, true));
  const dl = async (fn, ext) => { const had = new Set(fs.readdirSync(tmp)); await fn(); for (let i = 0; i < 80; i++) { const f = fs.readdirSync(tmp).find(x => !had.has(x) && x.endsWith(ext)); if (f && fs.statSync(path.join(tmp, f)).size) return fs.readFileSync(path.join(tmp, f)); await p.waitForTimeout(100); } throw new Error(`לא נשמר קובץ ${ext}`); };
  await T.functional(p, { dl, tmp });
  await step('דוח PDF בעברית', async () => { await T.nav(p, 'דוחות'); const f = await dl(() => p.locator('button', { hasText: 'PDF' }).first().click(), '.pdf'); assert.equal(f.subarray(0, 5).toString(), '%PDF-'); assert.ok(f.length > 8000); });
  await step('התראות: בדיקה מוצגת, תוכנית עתידית נשמרת מוצפנת', async () => {
    await T.nav(p, 'הגדרות'); await p.locator('.seg button', { hasText: 'התראות' }).click(); await p.locator('button', { hasText: /בדיקה|שליחת/ }).first().click(); let s = []; for (let i = 0; i < 90 && !s.length; i++) { await p.waitForTimeout(100); s = await a.evaluate(() => globalThis.__shown); } assert.ok(s.length, 'ההתראה לא הוצגה');
    if (process.platform !== 'win32') return console.log('    (שמירה מוצפנת נבדקת רק ב־Windows)'); const f = path.join(tmp, 'pc', 'plan.bin'); for (let i = 0; i < 40 && !fs.existsSync(f); i++) await p.waitForTimeout(100); assert.ok(fs.statSync(f).size > 1000); assert.ok(!/ישראל/.test(fs.readFileSync(f, 'utf8'))); });
  await step('לחיצה על התראה פותחת את הכרטיס', async () => { await p.evaluate(() => window.hozit.call('notify', { id: 1, at: Date.now(), title: 'x', body: 'y', key: '', sev: 'warning', route: { name: 'renewals' } })); await p.waitForTimeout(600); await a.evaluate(() => globalThis.__last.emit('click')); await p.locator('h1', { hasText: 'חידושים והארכות' }).waitFor(); });
  await step('התראה מתוזמנת מופיעה בזמנה', async () => { const n = await a.evaluate(() => globalThis.__shown.length); await p.evaluate(() => window.hozit.call('schedule', [{ id: 2, at: Date.now() + 3000, title: 'מתוזמנת', body: 'y', key: '', sev: 'warning', route: { name: 'home' } }])); let s = []; for (let i = 0; i < 200 && !s.includes('מתוזמנת'); i++) { await p.waitForTimeout(100); s = await a.evaluate(() => globalThis.__shown); } assert.ok(s.includes('מתוזמנת') && s.length === n + 1); });
  await step('גיבוי אוטומטי יומי נוצר', async () => { assert.ok(fs.readdirSync(path.join(tmp, 'pc', 'backups')).some(f => f.endsWith('.hozit'))); });
  const two = await launch('second', PORT + 1); await step('מכשיר שני מתחבר לשרת שבתוך התוכנה', async () => { await T.join(two.p, `127.0.0.1:${PORT}`, 'dana', pass); await T.openCard(two.p, 'בדיקה אוטומטית'); });
  await step('שינוי במכשיר השני מגיע לתוכנה', async () => { await T.tab(two.p, 'פרטים אישיים'); await T.field(two.p, 'תפקיד').fill('מנהלת פרויקט'); await T.field(two.p, 'תפקיד').blur(); await T.openCard(p, 'בדיקה אוטומטית'); await p.locator('.phead', { hasText: 'מנהלת פרויקט' }).waitFor({ timeout: 30000 }); });
  await a.evaluate(({ app }) => app.quit()).catch(() => {}); await a.waitForEvent('close').catch(() => {});
  ({ a, p } = await launch('pc', PORT)); await step('אחרי הפעלה מחדש: השרת עולה לבד והנתונים נשמרו', async () => { const h = await (await fetch(`http://127.0.0.1:${PORT}/v1/hello`, { method: 'POST', body: '{}' })).json(); assert.equal(h.app, 'hozit'); await p.locator('input[type=password]').fill(pass); await p.locator('.btn.primary').click(); await p.locator('.kpis').waitFor(); await T.openCard(p, 'בדיקה אוטומטית'); await p.locator('.phead', { hasText: 'מנהלת פרויקט' }).waitFor(); });
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  assert.deepEqual(errs, []); console.log(`הכול עבר: ${T.count()} בדיקות`);
} catch (e) { process.exitCode = 1; console.log((e.message ?? e).slice(0, 900), errs.join('\n'), tmp); for (const [i, a] of apps.entries()) await a.windows()[0]?.screenshot({ path: path.join(tmp, `fail-${i}.png`), timeout: 3000 }).catch(() => {}); } finally { for (const a of apps) { try { a.process().kill('SIGKILL'); } catch { /* כבר נסגר */ } } process.exit(); } })();
