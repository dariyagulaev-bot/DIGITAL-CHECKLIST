import 'fake-indexeddb/auto';
import { mkdtempSync, appendFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { changePassword, createAccount, keysFrom, unlock, unlockWithRecovery } from '../src/data/crypto';
import { memoryKV, openKV } from '../src/data/idb';
import { Store } from '../src/data/store';
import { fetchHttp, Remote } from '../src/data/sync';
import { SyncServer, memoryStore } from '../server/core';
import { fileStore, listen } from '../server/node';
import { seedDemo } from '../src/data/demo';
import { readFile, saveFile } from '../src/data/files';
import { allPayments } from '../src/domain/calc';
import { renewContract, setPaid } from '../src/data/actions';
import { today } from '../src/domain/dates';

const IT = 1000;
const via = (srv: SyncServer) => async (url: string, body: string, h: Record<string, string>) => { const r = await srv.handle({ path: new URL(url).pathname, body, mac: h['x-mac'], ts: h['x-ts'] }); return { status: r.status, data: JSON.parse(JSON.stringify(r.body)) }; };
async function pair() {
  const mem = memoryStore(), srv = new SyncServer(mem), http = via(srv), acc = await createAccount('daria', 'סיסמה-חזקה', IT);
  const a = new Store(memoryKV(), acc.keys, 'pc'), ra = new Remote('http://x', http, acc.keys); await ra.register(acc.account, acc.authKey, acc.keys);
  const got = await new Remote('http://x', http).login('Daria ', 'סיסמה-חזקה'), { keys } = await unlock(got, 'סיסמה-חזקה');
  const b = new Store(memoryKV(), keys, 'phone'), rb = new Remote('http://x', http, keys);
  return { mem, srv, http, acc, a, b, ra, rb };
}
describe('חשבון והצפנה', () => {
  it('סיסמה, קוד שחזור והחלפת סיסמה', async () => {
    const { account, keys, recovery } = await createAccount('u', 'one', IT); await expect(unlock(account, 'two')).rejects.toThrow('שגויים');
    expect((await unlockWithRecovery(account, recovery.toLowerCase())).sync).toBe(keys.sync);
    const n = await changePassword(account, keys.dek, 'two', IT); expect((await unlock(n.account, 'two')).keys.sync).toBe(keys.sync); await expect(unlock(n.account, 'one')).rejects.toThrow();
  });
  it('הנתונים בדיסק מוצפנים ונטענים מחדש', async () => {
    const { keys } = await createAccount('u', 'p', IT), kv = await openKV('t1'), s = new Store(kv, keys, 'd'); s.add('person', { name: 'שם סודי', idNo: '123456789' }); await s.flush();
    const raw = (await kv.all('rows')).map(([, v]) => new TextDecoder().decode(v)).join(''); expect(raw).not.toContain('123456789');
    const s2 = new Store(await openKV('t1'), await keysFrom(keys.dek), 'd'); await s2.load(); expect(s2.list('person')[0].name).toBe('שם סודי');
  });
});
describe('סנכרון', () => {
  it('דו־כיווני, והשרת לא רואה מידע', async () => {
    const { a, b, ra, rb, mem } = await pair(); const id = a.add('person', { name: 'ישראל', role: 'רתך' }); await ra.sync(a); await rb.sync(b); expect(b.get('person', id)!.name).toBe('ישראל');
    b.put('person', id, { role: 'מנהל' }); await rb.sync(b); await ra.sync(a); expect(a.get('person', id)!.role).toBe('מנהל'); expect(JSON.stringify([...mem.data.values()].map(x => atob(x.d)))).not.toContain('name');
    expect(await ra.sync(a)).toEqual({ sent: 0, got: 0 });
  });
  it('עריכה במקביל של שדות שונים – שניהם נשמרים', async () => {
    const { a, b, ra, rb } = await pair(); const id = a.add('person', { name: 'א', phone: '1', role: 'x' }); await ra.sync(a); await rb.sync(b);
    a.put('person', id, { phone: '2' }); b.put('person', id, { role: 'y' }); await ra.sync(a); await rb.sync(b); await ra.sync(a);
    for (const s of [a, b]) expect(s.get('person', id)).toMatchObject({ phone: '2', role: 'y' });
  });
  it('עריכה במקביל של אותו שדה – המאוחר גובר והשני נרשם ביומן פעם אחת', async () => {
    const { a, b, ra, rb } = await pair(); const id = a.add('contract', { monthly: 100, start: '2027-01-01', end: '2027-12-31' }); await ra.sync(a); await rb.sync(b); await new Promise(r => setTimeout(r, 3));
    a.put('contract', id, { monthly: 200 }); await new Promise(r => setTimeout(r, 3)); b.put('contract', id, { monthly: 300 }); await ra.sync(a); await rb.sync(b); await ra.sync(a); await rb.sync(b);
    for (const s of [a, b]) { expect(s.get('contract', id)!.monthly).toBe(300); const l = s.list('log').filter(x => x.action.includes('התנגשות')); expect(l).toHaveLength(1); expect(l[0].old).toContain('200'); }
  });
  it('אותו תשלום סומן בשני מכשירים במצב לא מקוון – נספר פעם אחת', async () => {
    const { a, b, ra, rb } = await pair(); const p = a.add('person', { name: 'א' }); a.add('contract', { personId: p, start: today(), end: today().replace(/^\d+/, (y: string) => String(+y + 1)), monthly: 100, state: 'active' }); await ra.sync(a); await rb.sync(b);
    const until = today().replace(/^\d+/, (y: string) => String(+y + 2)); for (const s of [a, b]) setPaid(s, allPayments(s, until)[0]); await ra.sync(a); await rb.sync(b); await ra.sync(a); expect(a.list('payment')).toHaveLength(1); expect(b.list('payment')).toHaveLength(1);
  });
  it('מחיקה, מסמכים, החלפת סיסמה ושרת שאופס', async () => {
    const { a, b, ra, rb, acc, http } = await pair(); const data = crypto.getRandomValues(new Uint8Array(60000)), big = new Uint8Array(900_000).map((_, i) => data[i % 60000]);
    const f = await saveFile(a, big), d = a.add('doc', { name: 'חוזה', fileId: f }), t = a.add('task', { title: 'x' }); await ra.sync(a); await ra.syncFiles(a); await rb.sync(b); await rb.syncFiles(b);
    expect(b.get('doc', d)!.name).toBe('חוזה'); expect(await readFile(b, f)).toEqual(big); b.remove('task', t); await rb.sync(b); await ra.sync(a); expect(a.list('task')).toHaveLength(0);
    const n = await changePassword(acc.account, acc.keys.dek, 'חדשה', IT); await ra.pushAccount(n.account, n.authKey); let changed = 0; await rb.sync(b, async () => { changed++; }); expect(changed).toBe(1);
    await expect(new Remote('http://x', http).login('daria', 'סיסמה-חזקה')).rejects.toThrow('שגויים'); expect((await new Remote('http://x', http).login('daria', 'חדשה')).rev).toBe(2);
    const srv2 = new SyncServer(memoryStore()), h2 = via(srv2); await new Remote('http://x', h2, acc.keys).register(n.account, n.authKey, acc.keys); (ra as any).http = h2; await ra.sync(a); (rb as any).http = h2; await rb.sync(b); expect(b.list('doc')).toHaveLength(1);
  });
  it('דוחה חתימה שגויה, רישום שני וניחוש סיסמאות', async () => {
    const { http, acc } = await pair(), other = await createAccount('x', 'y', IT); const bad = new Remote('http://x', http, other.keys); await expect(bad.sync(new Store(memoryKV(), other.keys, 'z'))).rejects.toMatchObject({ code: 'bad-mac' });
    await expect(bad.register(other.account, other.authKey, other.keys)).rejects.toMatchObject({ code: 'exists' }); const r = new Remote('http://x', http); for (let i = 0; i < 5; i++) await expect(r.login('daria', 'no')).rejects.toMatchObject({ code: 'bad-login' }); await expect(r.login('daria', 'סיסמה-חזקה')).rejects.toMatchObject({ code: 'locked' }); void acc;
  });
  it('שרת אמיתי ברשת, עמיד לקריסה', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hozit-')), { server, port } = await listen(dir, 0, '', '127.0.0.1'), url = `http://127.0.0.1:${port}`, acc = await createAccount('u', 'p', IT);
    const a = new Store(memoryKV(), acc.keys, 'pc'); seedDemo(a); const ra = new Remote(url, fetchHttp, acc.keys); await ra.register(acc.account, acc.authKey, acc.keys); await ra.sync(a); server.close();
    appendFileSync(join(dir, 'records.log'), '{"k":"person/zz","seq":99'); // קריסה באמצע כתיבה
    const again = fileStore(dir), all = await again.since(0, 1e6); expect(all).toHaveLength(a.rows.size); expect(readFileSync(join(dir, 'records.log'), 'utf8')).not.toContain('person/zz');
    const s2 = await listen(dir, 0, '', '127.0.0.1'), b = new Store(memoryKV(), acc.keys, 'ph'), rb = new Remote(`http://127.0.0.1:${s2.port}`, fetchHttp, acc.keys); await rb.sync(b); expect(b.rows.size).toBe(a.rows.size); s2.server.close();
  }, 20000);
});
describe('נתוני הדוגמה ופעולות', () => {
  it('כל המצבים מיוצגים, חידוש דו־שלבי ושחזור מגיבוי', async () => {
    const { a } = await pair(); seedDemo(a); expect(a.list('person').length).toBeGreaterThanOrEqual(10); expect(allPayments(a, today()).every(p => p.status === 'open')).toBe(true); a.put('settings', 'settings', { track: true }); const ps = allPayments(a, today()); expect(ps.some(p => p.status === 'late')).toBe(true); expect(ps.some(p => p.status === 'paid')).toBe(true);
    const snap = structuredClone([...a.rows.values()]); renewContract(a, 'c1', { start: a.get('contract', 'c1')!.end.replace(/^\d+/, (y: string) => String(+y + 1)), end: '2099-01-01', monthly: 5, useOption: true }); a.remove('person', 'p2'); const extra = a.add('task', { title: 'חדש' });
    expect(() => renewContract(a, 'c1', {} as any)).toThrow('כבר חודש'); a.restoreFrom(snap); expect(a.get('contract', 'c1')!.state).toBe('active'); expect(a.get('person', 'p2')).toBeTruthy(); expect(a.get('task', extra)).toBeUndefined();
  });
  it('יומן שינויים: ערך קודם וחדש', async () => { const { a } = await pair(); const id = a.add('contract', { monthly: 100 }); a.put('contract', id, { monthly: 150 }); const l = a.list('log').find(x => x.key === 'monthly')!; expect(l.old).toContain('100'); expect(l.new).toContain('150'); a.put('contract', id, { monthly: 150 }); expect(a.list('log').filter(x => x.key === 'monthly')).toHaveLength(1); });
});
