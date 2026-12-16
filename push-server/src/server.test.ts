import { describe, expect, it } from 'vitest';
import { createECDH, randomBytes } from 'node:crypto';
import * as eceMod from 'http_ece';
const ece = (eceMod as any).default ?? eceMod;
import { b64u, encryptPayload, generateVapidKeys, unb64u, vapidAuthorization } from './webpush';
import { dueItems, instantOf, localNow, nextAlarm, type Config } from './schedule';
import { noticeFor } from './messages';

describe('web push encryption', () => {
  it('produces aes128gcm that a standard decoder can read', async () => {
    const ua = createECDH('prime256v1'); ua.generateKeys();
    const auth = randomBytes(16);
    const sub = { endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: b64u(ua.getPublicKey()), auth: b64u(auth) } };
    const msg = JSON.stringify({ title: 'מה אכלת?', url: './#/add' });
    const body = await encryptPayload(sub, new TextEncoder().encode(msg));
    const out = ece.decrypt(Buffer.from(body), { version: 'aes128gcm', privateKey: ua, authSecret: auth });
    expect(out.toString('utf8')).toBe(msg);
  });

  it('signs a valid VAPID JWT for the push service origin', async () => {
    const keys = await generateVapidKeys();
    const h = await vapidAuthorization('https://web.push.apple.com/QWERTY', keys, 'https://example.org/app/');
    const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(h)!;
    expect(m[4]).toBe(keys.publicKey);
    const claims = JSON.parse(new TextDecoder().decode(unb64u(m[2])));
    expect(claims.aud).toBe('https://web.push.apple.com');
    const pub = await crypto.subtle.importKey('raw', unb64u(keys.publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, unb64u(m[3]), new TextEncoder().encode(`${m[1]}.${m[2]}`));
    expect(ok).toBe(true);
  });
});

const tz = 'Asia/Jerusalem';
const config: Config = {
  tz, quiet: { from: '22:00', to: '07:30' },
  items: [
    { key: 'water', kind: 'water', time: '08:30' },
    { key: 'quote', kind: 'quote', time: '09:00' },
    { key: 'meal-1', kind: 'meal', time: '13:30', label: 'ארוחת צהריים' },
    { key: 'night', kind: 'goal', time: '23:00' } // in quiet hours: never sent
  ]
};
const empty = () => ({ fired: {}, skipped: {} as Record<string, string> });

describe('scheduling', () => {
  it('converts local time to UTC in winter and summer', () => {
    expect(new Date(instantOf('2026-12-16', '08:30', tz)).toISOString()).toBe('2026-12-16T06:30:00.000Z'); // UTC+2
    expect(new Date(instantOf('2026-07-01', '08:30', tz)).toISOString()).toBe('2026-07-01T05:30:00.000Z'); // UTC+3
  });
  it('finds the next alarm and skips quiet hours', () => {
    const now = Date.parse('2026-12-16T05:00:00Z'); // 07:00 local
    expect(new Date(nextAlarm(config, empty(), now)!).toISOString()).toBe('2026-12-16T06:30:00.000Z');
    const late = Date.parse('2026-12-16T19:00:00Z'); // 21:00 local → tomorrow 08:30, not 23:00
    expect(new Date(nextAlarm(config, empty(), late)!).toISOString()).toBe('2026-12-17T06:30:00.000Z');
  });
  it('does not send a meal reminder she already logged', () => {
    const at = Date.parse('2026-12-16T11:35:00Z'); // 13:35 local
    expect(dueItems(config, empty(), at).map(i => i.key)).toEqual(['meal-1']);
    const s = empty(); s.skipped['meal-1'] = localNow(at, tz).date;
    expect(dueItems(config, s, at)).toEqual([]);
    expect(new Date(nextAlarm(config, s, at)!).toISOString()).toBe('2026-12-17T06:30:00.000Z');
  });
  it('drops reminders older than two hours', () => {
    expect(dueItems(config, empty(), Date.parse('2026-12-16T14:00:00Z'))).toEqual([]); // 16:00 local
  });
  it('links notifications to the right screen', () => {
    expect(noticeFor(config.items[2], '2026-12-16')).toMatchObject({ title: 'מה אכלת בארוחת צהריים?', url: './#/add' });
    expect(noticeFor(config.items[1], '2026-12-16').body.length).toBeGreaterThan(10);
  });
});
