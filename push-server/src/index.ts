import { DurableObject } from 'cloudflare:workers';
import { generateVapidKeys, sendPush, type PushSubscriptionJSON, type VapidKeys } from './webpush';
import { MIN_GAP_MS, dueItems, localNow, nextAlarm, type Config, type State } from './schedule';
import { noticeFor } from './messages';

/**
 * BALANCE push server. Stores, per device: the push subscription, the time zone and the reminder
 * times. No food, weight or health data. One Durable Object per device; its alarm fires at the
 * exact next reminder time.
 */

export interface Env {
  SUBSCRIBERS: DurableObjectNamespace<Subscriber>;
  VAPID_SUBJECT: string;
  ALLOWED_ORIGINS?: string;
}

const KEYS_ID = '__vapid_keys__';

interface Stored { sub: PushSubscriptionJSON; config: Config; state: State }

export class Subscriber extends DurableObject<Env> {
  // ---- VAPID key holder (one special instance) ----
  async vapidKeys(): Promise<VapidKeys> {
    let k = await this.ctx.storage.get<VapidKeys>('keys');
    if (!k) { k = await generateVapidKeys(); await this.ctx.storage.put('keys', k); }
    return k;
  }

  // ---- Subscriber instance ----
  async save(sub: PushSubscriptionJSON, config: Config) {
    const prev = await this.ctx.storage.get<Stored>('data');
    const state: State = prev?.state ?? { fired: {}, skipped: {} };
    await this.ctx.storage.put('data', { sub, config, state });
    await this.schedule({ sub, config, state }, true);
  }

  async skip(date: string, keys: string[]) {
    const d = await this.ctx.storage.get<Stored>('data');
    if (!d) return false;
    for (const k of keys) d.state.skipped[k] = date;
    await this.ctx.storage.put('data', d);
    await this.schedule(d);
    return true;
  }

  async remove() {
    await this.ctx.storage.deleteAll();
    await this.ctx.storage.deleteAlarm();
  }

  async test() {
    const d = await this.ctx.storage.get<Stored>('data');
    if (!d) return { ok: false, status: 404 };
    const res = await this.push(d.sub, { title: 'BALANCE', body: 'ההתראות פועלות. לחיצה כאן פותחת את "מה אכלתי?".', url: './#/add', tag: 'test' });
    if (res.gone) await this.remove();
    return res;
  }

  private async push(sub: PushSubscriptionJSON, payload: unknown) {
    const keys = await this.env.SUBSCRIBERS.get(this.env.SUBSCRIBERS.idFromName(KEYS_ID)).vapidKeys();
    return sendPush(sub, payload, keys, this.env.VAPID_SUBJECT);
  }

  private async schedule(d: Stored, checkNow = false) {
    const now = Date.now();
    if (checkNow && dueItems(d.config, d.state, now).length) { await this.ctx.storage.setAlarm(now + 1000); return; }
    const next = nextAlarm(d.config, d.state, now);
    if (next) await this.ctx.storage.setAlarm(next);
    else await this.ctx.storage.deleteAlarm();
  }

  async alarm() {
    const d = await this.ctx.storage.get<Stored>('data');
    if (!d) return;
    const now = Date.now();
    const due = dueItems(d.config, d.state, now);
    if (due.length) {
      // Gentle by design: at most one notification per 20 minutes.
      if (d.state.lastSentAt && now - d.state.lastSentAt < MIN_GAP_MS) {
        await this.ctx.storage.setAlarm(d.state.lastSentAt + MIN_GAP_MS);
        return;
      }
      const item = due[0];
      const { date } = localNow(now, d.config.tz);
      const res = await this.push(d.sub, noticeFor(item, date));
      if (res.gone) { await this.remove(); return; }
      d.state.fired[item.key] = date;
      d.state.lastSentAt = now;
      // Forget old days.
      for (const m of [d.state.fired, d.state.skipped]) for (const k of Object.keys(m)) if (m[k] < date && !d.config.items.some(i => i.key === k)) delete m[k];
      await this.ctx.storage.put('data', d);
      if (due.length > 1) { await this.ctx.storage.setAlarm(now + MIN_GAP_MS); return; }
    }
    await this.schedule(d);
  }
}

function cors(req: Request, env: Env): Record<string, string> {
  const origin = req.headers.get('Origin') ?? '';
  const allowed = (env.ALLOWED_ORIGINS ?? '*').split(',').map(s => s.trim());
  const ok = allowed.includes('*') || allowed.includes(origin);
  return {
    'Access-Control-Allow-Origin': ok ? origin || '*' : 'null',
    'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin'
  };
}

const json = (data: unknown, h: Record<string, string>, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...h, 'Content-Type': 'application/json' } });

function validConfig(c: unknown): c is Config {
  const x = c as Config;
  return !!x && typeof x.tz === 'string' && Array.isArray(x.items) && x.items.length <= 20 &&
    x.items.every(i => typeof i.key === 'string' && /^\d\d:\d\d$/.test(i.time) && ['quote', 'meal', 'water', 'workout', 'summary', 'goal'].includes(i.kind));
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const h = cors(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { headers: h });
    const url = new URL(req.url);
    const keysStub = () => env.SUBSCRIBERS.get(env.SUBSCRIBERS.idFromName(KEYS_ID));

    if (url.pathname === '/' || url.pathname === '/health') return json({ ok: true, service: 'balance-push' }, h);
    if (url.pathname === '/vapid-public-key') return json({ key: (await keysStub().vapidKeys()).publicKey }, h);

    // /sub/:id[/skip|/test] — the id is a random secret the device generated.
    const m = /^\/sub\/([A-Za-z0-9_-]{20,64})(?:\/(skip|test))?$/.exec(url.pathname);
    if (!m) return json({ error: 'not found' }, h, 404);
    const stub = env.SUBSCRIBERS.get(env.SUBSCRIBERS.idFromName('sub:' + m[1]));
    try {
      if (!m[2] && req.method === 'PUT') {
        const body = await req.json() as { subscription: PushSubscriptionJSON; config: Config };
        if (!body?.subscription?.endpoint?.startsWith('https://') || !body.subscription.keys?.p256dh || !validConfig(body.config))
          return json({ error: 'bad request' }, h, 400);
        await stub.save(body.subscription, body.config);
        return json({ ok: true }, h);
      }
      if (!m[2] && req.method === 'DELETE') { await stub.remove(); return json({ ok: true }, h); }
      if (m[2] === 'skip' && req.method === 'POST') {
        const b = await req.json() as { date: string; keys: string[] };
        if (!/^\d{4}-\d\d-\d\d$/.test(b?.date) || !Array.isArray(b.keys)) return json({ error: 'bad request' }, h, 400);
        return json({ ok: await stub.skip(b.date, b.keys.slice(0, 20).map(String)) }, h);
      }
      if (m[2] === 'test' && req.method === 'POST') return json(await stub.test(), h);
    } catch (e) {
      return json({ error: (e as Error).message }, h, 500);
    }
    return json({ error: 'method not allowed' }, h, 405);
  }
};
