/**
 * הצפנה: AES-256-GCM למידע, PBKDF2-SHA256 לסיסמה, HKDF/HMAC לאימות מול שרת הסנכרון.
 * מפתח הנתונים (DEK) אקראי ונוצר פעם אחת. הסיסמה וקוד השחזור רק "עוטפים" אותו,
 * ולכן החלפת סיסמה אינה מחייבת הצפנה מחדש של הנתונים.
 */
const te = new TextEncoder(), td = new TextDecoder();
const sub = () => globalThis.crypto.subtle;
export const bytes = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n));
export const utf8 = (s: string) => te.encode(s);
export const fromUtf8 = (b: Uint8Array) => td.decode(b);
export function b64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
export function unb64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
export const uid = () => hex(bytes(10).buffer as ArrayBuffer);
export const normUser = (u: string) => u.trim().toLowerCase();
export const ITER = 600_000;

export interface Account { v: 1; user: string; salt: string; iter: number; wrapped: string; recWrapped: string; rev: number }
export interface Keys { dek: Uint8Array<ArrayBuffer>; aes: CryptoKey; sync: string }

async function derive(password: string, salt: Uint8Array<ArrayBuffer>, iter: number) {
  const k = await sub().importKey('raw', te.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await sub().deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, k, 512));
  return { kek: bits.slice(0, 32), authKey: b64(bits.slice(32)) };
}
const aesKey = (raw: Uint8Array<ArrayBuffer>) => sub().importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
export async function seal(key: CryptoKey, data: Uint8Array, aad: string): Promise<Uint8Array<ArrayBuffer>> {
  const iv = bytes(12), ct = new Uint8Array(await sub().encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(aad) }, key, data as Uint8Array<ArrayBuffer>));
  const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12); return out;
}
export async function open(key: CryptoKey, box: Uint8Array, aad: string): Promise<Uint8Array<ArrayBuffer>> {
  const b = box as Uint8Array<ArrayBuffer>;
  return new Uint8Array(await sub().decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12), additionalData: te.encode(aad) }, key, b.subarray(12)));
}
export const sealJson = async (k: CryptoKey, v: unknown, aad: string) => seal(k, te.encode(JSON.stringify(v)), aad);
export const openJson = async (k: CryptoKey, b: Uint8Array, aad: string) => JSON.parse(td.decode(await open(k, b, aad)));

export async function keysFrom(dek: Uint8Array<ArrayBuffer>): Promise<Keys> {
  const h = await sub().importKey('raw', dek, 'HKDF', false, ['deriveBits']);
  const sync = await sub().deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: te.encode('hozit-sync-v1') }, h, 256);
  return { dek, aes: await aesKey(dek), sync: b64(new Uint8Array(sync)) };
}
const recBytes = (code: string) => { const c = code.toUpperCase().replace(/[^0-9A-F]/g, ''); if (c.length !== 40) throw new Error('קוד השחזור אינו תקין'); return Uint8Array.from(c.match(/../g)!, x => parseInt(x, 16)); };
const recKey = async (code: string) => aesKey(new Uint8Array(await sub().digest('SHA-256', recBytes(code))));

export async function createAccount(user: string, password: string, iter = ITER) {
  const dek = bytes(32), code = hex(bytes(20).buffer as ArrayBuffer).toUpperCase().match(/.{4}/g)!.join('-');
  const base = { v: 1 as const, user: user.trim(), recWrapped: b64(await seal(await recKey(code), dek, 'rec')), rev: 0 };
  const { account, authKey } = await wrapWith(base, dek, password, iter);
  return { account, authKey, keys: await keysFrom(dek), recovery: code };
}
async function wrapWith(base: Pick<Account, 'v' | 'user' | 'recWrapped' | 'rev'>, dek: Uint8Array<ArrayBuffer>, password: string, iter: number) {
  const salt = bytes(16), d = await derive(password, salt, iter);
  const account: Account = { ...base, salt: b64(salt), iter, wrapped: b64(await seal(await aesKey(d.kek), dek, 'dek')), rev: base.rev + 1 };
  return { account, authKey: d.authKey };
}
export const changePassword = (a: Account, dek: Uint8Array<ArrayBuffer>, password: string, iter = ITER) => wrapWith(a, dek, password, iter);
export async function unlock(a: Account, password: string) {
  const d = await derive(password, unb64(a.salt), a.iter);
  try { return { keys: await keysFrom(await open(await aesKey(d.kek), unb64(a.wrapped), 'dek')), authKey: d.authKey }; } catch { throw new Error('שם המשתמש או הסיסמה שגויים'); }
}
export async function unlockWithRecovery(a: Account, code: string) {
  const k = await recKey(code);
  try { return await keysFrom(await open(k, unb64(a.recWrapped), 'rec')); } catch { throw new Error('קוד השחזור אינו מתאים לחשבון הזה'); }
}
export const authKeyFor = async (password: string, salt: string, iter: number) => (await derive(password, unb64(salt), iter)).authKey;
export async function hmac(keyB64: string, msg: string): Promise<string> {
  const k = await sub().importKey('raw', unb64(keyB64), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64(new Uint8Array(await sub().sign('HMAC', k, te.encode(msg))));
}
export const sha = async (s: string) => hex(await sub().digest('SHA-256', te.encode(s)));
