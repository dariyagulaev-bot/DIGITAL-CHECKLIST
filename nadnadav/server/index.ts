import { DurableObject } from 'cloudflare:workers';
import { Store, type Applied } from './store';
import { generateVapidKeys, sendPush, b64u, type PushSubscriptionJSON, type VapidKeys } from './webpush';
import { instantFor, planTick, inMode, prefAllows, type Outgoing } from '../shared/notify';
import { isLiveNudge, nextNudgeAt, nudgeStep, nudgeTitle, quickReplyText, replyPatch } from '../shared/nudges';
import { localNow, isQuiet, addDays, zonedTime } from '../shared/dates';
import { afterDone, makeCompletion } from '../shared/tasks';
import { MAX_OPS_PER_BATCH } from '../shared/merge';
import type { Household, Member, MemberId, Nudge, Op, Product, ShopTrip, SyncRecord, Task } from '../shared/types';

/**
 * Nadnadav server: one Durable Object per household. It is the household's shared database
 * (SQLite), pushes every change to connected phones over WebSocket, and runs the reminder
 * clock (alarm every 15 minutes) that sends Web Push notifications, even when the app is closed.
 */

export interface Env {
  HOUSEHOLDS: DurableObjectNamespace<HouseholdDO>;
  VAPID_SUBJECT: string;
  ALLOWED_ORIGINS?: string;
}

const TICK_MS = 15 * 60 * 1000;
const enc = new TextEncoder();

async function sha256(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)));
  return [...d].map(b => b.toString(16).padStart(2, '0')).join('');
}

async function hmac(secret: string, data: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', k, enc.encode(data)));
}

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { ...headers, 'Content-Type': 'application/json' } });

const he = (m: Member | undefined, f: string, ma: string) => (m?.gender === 'f' ? f : ma);

export class HouseholdDO extends DurableObject<Env> {
  store: Store;
  hid = '';

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.store = new Store({ exec: (q: string, ...p: unknown[]) => ctx.storage.sql.exec(q, ...p).toArray() as never });
  }

  // ---------------- HTTP ----------------

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const m = /^\/api\/h\/([A-Za-z0-9_-]{16,48})(\/.*)?$/.exec(url.pathname);
    if (!m) return json({ error: 'not found' }, 404);
    this.hid = m[1];
    if (this.store.meta('hid') !== this.hid) this.store.setMeta('hid', this.hid);
    if (this.store.meta('origin') !== url.origin) this.store.setMeta('origin', url.origin);
    const path = m[2] ?? '/';
    const s = this.store;

    try {
      if (path === '/init' && req.method === 'POST') {
        const b = await req.json() as { tokenHash: string; inviteHash: string; member: string; label?: string; tz?: string };
        if (!/^[0-9a-f]{64}$/.test(b?.tokenHash) || !/^[0-9a-f]{64}$/.test(b?.inviteHash) || !b.member) return json({ error: 'bad request' }, 400);
        if (s.initialized) {
          // retry of our own init is fine; anyone else must join with the invite
          return s.memberForToken(b.tokenHash) ? json({ ok: true, v: s.seq }) : json({ error: 'exists' }, 409);
        }
        s.setMeta('init', '1');
        s.setMeta('invite', b.inviteHash);
        s.setMeta('tz', b.tz || 'Asia/Jerusalem');
        s.setMeta('actsecret', b64u(crypto.getRandomValues(new Uint8Array(32))));
        s.addToken(b.tokenHash, b.member, b.label ?? '');
        await this.ensureAlarm();
        return json({ ok: true, v: s.seq });
      }

      if (!s.initialized) return json({ error: 'no_household' }, 404);

      if (path === '/join' && req.method === 'POST') {
        const b = await req.json() as { invite: string; member: string; tokenHash: string; label?: string };
        if (!b?.invite || !/^[0-9a-f]{64}$/.test(b.tokenHash) || !b.member) return json({ error: 'bad request' }, 400);
        if ((await sha256(b.invite)) !== s.meta('invite')) return json({ error: 'bad_invite' }, 403);
        s.addToken(b.tokenHash, b.member, b.label ?? '');
        return json({ ok: true, v: s.seq });
      }

      if (path === '/act' && req.method === 'POST') return this.notificationAction(await req.json());
      if (path === '/nreply' && req.method === 'POST') return this.nudgeReply(await req.json());
      if (path === '/nopen' && req.method === 'POST') return this.nudgeOpened(await req.json());

      if (path === '/vapid') return json({ key: (await this.vapid()).publicKey });

      // everything else needs a member token
      const token = url.pathname.endsWith('/ws') ? url.searchParams.get('token') : (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
      const member = token ? s.memberForToken(await sha256(token)) : undefined;
      if (!member) return json({ error: 'unauthorized' }, 401);

      if (path === '/ws') {
        if (req.headers.get('Upgrade') !== 'websocket') return json({ error: 'expected websocket' }, 426);
        const pair = new WebSocketPair();
        this.ctx.acceptWebSocket(pair[1], [member]);
        return new Response(null, { status: 101, webSocket: pair[0] });
      }

      if (path === '/sync' && req.method === 'GET') {
        const since = Number(url.searchParams.get('since') ?? 0) || 0;
        return json({ ...s.changesSince(since), me: member });
      }

      if (path === '/ops' && req.method === 'POST') {
        const b = await req.json() as { ops: Op[]; since?: number };
        if (!Array.isArray(b?.ops) || b.ops.length > MAX_OPS_PER_BATCH) return json({ error: 'bad request' }, 400);
        const applied = s.applyOps(b.ops, member);
        if (applied.length) {
          this.broadcast(applied.map(a => a.rec));
          this.ctx.waitUntil(this.react(applied, member));
        }
        await this.scheduleAlarm();
        const ch = s.changesSince(Number(b.since ?? 0) || 0);
        return json({ ...ch, me: member });
      }

      if (path === '/push' && req.method === 'PUT') {
        const b = await req.json() as { subscription: PushSubscriptionJSON };
        if (!b?.subscription?.endpoint?.startsWith('https://') || !b.subscription.keys?.p256dh) return json({ error: 'bad request' }, 400);
        s.addSub(member, b.subscription);
        await this.ensureAlarm();
        return json({ ok: true });
      }
      if (path === '/push' && req.method === 'DELETE') {
        const b = await req.json() as { endpoint: string };
        if (b?.endpoint) s.removeSub(b.endpoint);
        return json({ ok: true });
      }
      if (path === '/push/test' && req.method === 'POST') {
        const me = this.members().find(x => x.id === member);
        const r = await this.deliver({ to: member, kind: 'test', title: 'נדנדב', body: `${me?.name ?? ''}, ההתראות עובדות. מעכשיו אף מטלה לא נשכחת 😉`, url: '#/', tag: 'test', auto: false }, { force: true });
        return json(r);
      }
      if (path === '/invite' && req.method === 'POST') {
        const b = await req.json() as { inviteHash: string };
        if (!/^[0-9a-f]{64}$/.test(b?.inviteHash)) return json({ error: 'bad request' }, 400);
        s.setMeta('invite', b.inviteHash);
        return json({ ok: true });
      }
      if (path === '/devices') return json({ devices: s.devices() });
      if (path === '/export') return json({ exportedAt: Date.now(), v: s.seq, data: s.exportAll() });
      if (path === '/tick' && req.method === 'POST') { await this.tick(); return json({ ok: true }); }
    } catch (e) {
      return json({ error: (e as Error).message }, 500);
    }
    return json({ error: 'not found' }, 404);
  }

  // ---------------- WebSocket (hibernation API) ----------------

  async webSocketMessage(ws: WebSocket, msg: string | ArrayBuffer) {
    if (msg === 'ping') ws.send('pong');
  }
  async webSocketClose(ws: WebSocket, code: number) {
    try { ws.close(code, 'bye'); } catch { /* already closed */ }
  }

  private broadcast(records: SyncRecord[]) {
    if (!records.length) return;
    const msg = JSON.stringify({ type: 'changes', records, v: this.store.seq });
    for (const ws of this.ctx.getWebSockets()) { try { ws.send(msg); } catch { /* gone */ } }
  }

  // ---------------- data helpers ----------------

  private members(): Member[] { return this.store.all<Member>('member'); }
  private household(): Household {
    const h = this.store.all<Household>('household')[0];
    return h ?? { id: 'main', name: 'הבית', tz: this.store.meta('tz') ?? 'Asia/Jerusalem', weekStart: 0, gamification: true, shopRemindHours: 48, nudgeLimitPerHour: 3, createdAt: 0 };
  }

  private async vapid(): Promise<VapidKeys> {
    let k = this.store.metaJson<VapidKeys | null>('vapid', null);
    if (!k) { k = await generateVapidKeys(); this.store.setMeta('vapid', JSON.stringify(k)); }
    return k;
  }

  private async ensureAlarm() {
    const cur = await this.ctx.storage.getAlarm();
    if (!cur) await this.ctx.storage.setAlarm(Date.now() + 60_000);
  }

  // ---------------- notifications ----------------

  /** Instant reactions to changes a member made (ran out of eggs, at the supermarket, nudges…). */
  private async react(applied: Applied[], by: MemberId) {
    const members = this.members();
    const openTrips = this.store.all<ShopTrip>('trip').filter(t => !t.endedAt && Date.now() - t.startedAt < 4 * 3600000);
    const hh = this.household();
    for (const a of applied) {
      if (a.op.kind === 'nudge' && !a.before && a.after) {
        const recent = this.store.all<{ from: string; at: number }>('nudge').filter(n => n.from === by && Date.now() - n.at < 3600000).length;
        if (recent > (hh.nudgeLimitPerHour || 3)) continue; // too many nudges this hour: keep it in the app, no push
      }
      if (a.op.kind === 'nudge' && !a.before && a.after) {
        const sent = this.store.all<{ from: string; at: number }>('nudge').filter(n => n.from === by && Date.now() - n.at < 3600000).length;
        if (sent > (hh.nudgeLimitPerHour || 3)) {
          // over the hourly limit: keep it in the app, don't push
          const p = this.store.patch('nudge', a.op.id, { status: 'stopped', stopReason: 'limit' });
          if (p) this.broadcast([p]);
        }
      }
      for (const o of instantFor({ kind: a.op.kind, before: a.before, after: a.after, by }, { members, openTrips })) await this.deliver(o);
    }
    if (applied.some(a => ['nudge', 'task', 'done', 'product', 'member'].includes(a.op.kind))) {
      await this.runNudges();
      await this.scheduleAlarm();
    }
  }

  /** Sends, defers, repeats and stops nudges according to shared/nudges.ts. */
  private async runNudges() {
    const s = this.store;
    const live = s.all<Nudge>('nudge').filter(isLiveNudge);
    if (!live.length) return;
    const members = this.members();
    const hh = this.household();
    const now = Date.now();
    const daily = s.metaJson<{ day: Record<string, string>; n: Record<string, number> }>('daily', { day: {}, n: {} });
    for (const n of live) {
      const receiver = members.find(m => m.id === n.to);
      const sender = members.find(m => m.id === n.from);
      if (!receiver) continue;
      const day = localNow(now, receiver.tz || hh.tz).day;
      const step = nudgeStep(n, {
        now, receiver, householdTz: hh.tz,
        task: n.taskId ? (s.get('task', n.taskId) as Task | null) : undefined,
        product: n.productId ? (s.get('product', n.productId) as Product | null) : undefined,
        sentToday: daily.day[receiver.id] === day ? daily.n[receiver.id] ?? 0 : 0
      });
      if (!step) continue;
      let patch: Record<string, unknown> = { ...step.patch };
      if (step.send) {
        const r = await this.deliver({
          to: receiver.id, kind: 'nudges', title: nudgeTitle(n, sender), body: n.text,
          url: `#/nudges?id=${n.id}`, tag: `nudge-${n.id}`, auto: (n.sentCount ?? 0) > 0,
          nudgeAct: { id: n.id, withDone: !!n.taskId }
        });
        patch.pushed = !!n.pushed || r.sent > 0;
      }
      patch = Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v ?? null]));
      const rec = s.patch('nudge', n.id, patch);
      if (rec) this.broadcast([rec]);
    }
  }

  /** Earliest of: the 15-minute reminder clock, the next scheduled/repeating nudge. */
  private async scheduleAlarm() {
    const now = Date.now();
    const nudgeAt = nextNudgeAt(this.store.all<Nudge>('nudge'));
    const want = Math.max(now + 1000, Math.min(now + TICK_MS, nudgeAt ?? Infinity));
    const cur = await this.ctx.storage.getAlarm();
    if (!cur || cur > want || cur < now - 60000) await this.ctx.storage.setAlarm(want);
  }

  private async completeTask(task: Task, m: string, now: number): Promise<SyncRecord[]> {
    const s = this.store;
    const members = this.members();
    const me = members.find(x => x.id === m);
    const tz = me?.tz || this.household().tz;
    const today = localNow(now, tz).day;
    const recs: SyncRecord[] = [];
    const c = makeCompletion(task, m, now, today, { weekStart: this.household().weekStart });
    if (s.get('done', c.id)) return recs;
    recs.push(s.put('done', c.id, c as unknown as Record<string, unknown>, m, now));
    const p = s.patch('task', task.id, Object.fromEntries(Object.entries(afterDone(task, m, now, today)).map(([k, v]) => [k, v ?? null])), m, now);
    if (p) recs.push(p);
    recs.push(s.put('activity', `a${now.toString(36)}`, { by: m, at: now, type: 'task', text: `${he(me, 'ביצעה', 'ביצע')} את ״${task.title}״ (מההתראה)`, ref: { kind: 'task', id: task.id }, category: task.category }, m, now));
    return recs;
  }

  private async nudgeSigOk(b: { id: string; m: string; sig: string }) {
    return !!b?.id && !!b.m && !!b.sig && (await hmac(this.store.meta('actsecret') ?? '', `n|${b.id}|${b.m}`)) === b.sig;
  }

  /** Quick reply pressed on a nudge notification (Android buttons). */
  private async nudgeReply(b: { id: string; m: string; sig: string; action: string }): Promise<Response> {
    if (!(await this.nudgeSigOk(b))) return json({ error: 'bad signature' }, 403);
    const s = this.store;
    const n = s.get('nudge', b.id) as Nudge | null;
    if (!n || n.to !== b.m) return json({ ok: false });
    const members = this.members();
    const replier = members.find(x => x.id === n.to), sender = members.find(x => x.id === n.from);
    if (!replier || !sender) return json({ ok: false });
    const now = Date.now();
    const recs: SyncRecord[] = [];
    if (b.action === 'done' && n.taskId) {
      const t = s.get('task', n.taskId) as Task | null;
      if (t && !t.archived) recs.push(...(await this.completeTask(t, b.m, now)));
    }
    const patch = replyPatch(n, b.action, quickReplyText(b.action, replier, sender), now);
    patch.openedVia = n.openedVia ?? 'push';
    const rec = s.patch('nudge', n.id, Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v ?? null])), b.m, now);
    if (rec) recs.push(rec);
    this.broadcast(recs);
    for (const o of instantFor({ kind: 'nudge', before: n as unknown as Record<string, unknown>, after: rec?.data ?? null, by: b.m }, { members })) await this.deliver(o);
    await this.runNudges();
    return json({ ok: true });
  }

  /** A nudge notification was tapped: record that it was opened. */
  private async nudgeOpened(b: { id: string; m: string; sig: string }): Promise<Response> {
    if (!(await this.nudgeSigOk(b))) return json({ error: 'bad signature' }, 403);
    const n = this.store.get('nudge', b.id) as Nudge | null;
    if (n && n.to === b.m && !n.openedAt) {
      const rec = this.store.patch('nudge', n.id, { openedAt: Date.now(), openedVia: 'push' }, b.m);
      if (rec) this.broadcast([rec]);
    }
    return json({ ok: true });
  }

  /** Writes the notice record and pushes it to the member's phones (respecting quiet hours and prefs). */
  private async deliver(o: Outgoing, opts: { force?: boolean } = {}): Promise<{ ok: boolean; sent: number; status?: number }> {
    const s = this.store;
    const m = this.members().find(x => x.id === o.to);
    if (!m) return { ok: false, sent: 0 };
    const now = Date.now();
    const local = localNow(now, m.tz || this.household().tz);
    const quiet = isQuiet(local.minutes, m.quietFrom, m.quietTo);
    const muted = !!m.muteUntil && m.muteUntil > now;
    const allowed = opts.force || (prefAllows(m, o.kind) && !quiet && !muted && !(o.kind === 'tasks' && inMode(m, local.day) && o.auto));
    const id = `${now.toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    let sent = 0, status: number | undefined;
    if (allowed) {
      const keys = await this.vapid();
      const payload: Record<string, unknown> = { title: o.title, body: o.body, url: o.url, tag: o.tag };
      if (o.taskAct) {
        const secret = s.meta('actsecret') ?? '';
        payload.act = { api: `${s.meta('origin') ?? ''}/api/h/${s.meta('hid')}/act`, t: o.taskAct.taskId, m: m.id, due: o.taskAct.due ?? '', sig: await hmac(secret, `${o.taskAct.taskId}|${m.id}`) };
        payload.actions = [{ action: 'done', title: '✓ בוצע' }, { action: 'snooze', title: '⏰ בעוד שעה' }];
      }
      if (o.nudgeAct) {
        const secret = s.meta('actsecret') ?? '';
        payload.nact = { api: `${s.meta('origin') ?? ''}/api/h/${s.meta('hid')}`, id: o.nudgeAct.id, m: m.id, sig: await hmac(secret, `n|${o.nudgeAct.id}|${m.id}`) };
        payload.actions = [{ action: 'doing', title: '👍 טוב טוב, אני עושה' }, o.nudgeAct.withDone ? { action: 'done', title: '✓ כבר ביצעתי' } : { action: '5min', title: '⏳ עוד חמש דקות' }];
      }
      for (const sub of s.subsFor(m.id)) {
        try {
          const r = await sendPush(sub, payload, keys, this.env.VAPID_SUBJECT);
          status = r.status;
          if (r.ok) sent++;
          if (r.gone) s.removeSub(sub.endpoint);
        } catch (e) { console.error('push failed', (e as Error).message); }
      }
    }
    if (o.kind !== 'test') {
      const rec = s.put('notice', id, { to: m.id, title: o.title, body: o.body, at: now, url: o.url, kind: o.kind, phraseId: o.phraseId, pushed: sent > 0 }, undefined, now);
      this.broadcast([rec]);
    }
    if (o.key) for (const k of o.key.split('|')) s.markSent(k, now);
    if (o.phraseId) {
      const recent = s.metaJson<Record<string, string[]>>('recent', {});
      recent[m.id] = [o.phraseId, ...(recent[m.id] ?? []).filter(x => x !== o.phraseId)].slice(0, 25);
      s.setMeta('recent', JSON.stringify(recent));
    }
    if (o.auto && sent > 0) {
      const daily = s.metaJson<{ day: Record<string, string>; n: Record<string, number>; last: Record<string, number> }>('daily', { day: {}, n: {}, last: {} });
      if (daily.day[m.id] !== local.day) { daily.day[m.id] = local.day; daily.n[m.id] = 0; }
      daily.n[m.id] = (daily.n[m.id] ?? 0) + 1;
      daily.last[m.id] = now;
      s.setMeta('daily', JSON.stringify(daily));
    }
    return { ok: sent > 0, sent, status };
  }

  /** "✓ בוצע" / "בעוד שעה" pressed on a notification (Android). Signed, no token needed. */
  private async notificationAction(b: { t: string; m: string; sig: string; action: string; due?: string }): Promise<Response> {
    const s = this.store;
    if (!b?.t || !b.m || !b.sig) return json({ error: 'bad request' }, 400);
    if ((await hmac(s.meta('actsecret') ?? '', `${b.t}|${b.m}`)) !== b.sig) return json({ error: 'bad signature' }, 403);
    const task = s.get('task', b.t) as Task | null;
    if (!task) return json({ ok: false, error: 'gone' });
    const members = this.members();
    const me = members.find(x => x.id === b.m);
    const now = Date.now();
    const tz = me?.tz || this.household().tz;
    const today = localNow(now, tz).day;
    const recs: SyncRecord[] = [];
    if (!['done', 'snooze', 'evening', 'tomorrow'].includes(b.action)) return json({ ok: true });
    if (b.action === 'done') {
      if (b.due && task.due !== b.due) return json({ ok: true, already: true }); // done meanwhile
      recs.push(...(await this.completeTask(task, b.m, now)));
    } else {
      let until = now + 3600000;
      if (b.action === 'evening') { const t = zonedTime(today, '19:00', tz); until = t > now ? t : now + 3600000; }
      if (b.action === 'tomorrow') {
        const p = s.patch('task', task.id, { due: addDays(today, 1), status: 'postponed', statusBy: b.m }, b.m, now);
        if (p) recs.push(p);
      } else {
        const p = s.patch('task', task.id, { snoozedUntil: until }, b.m, now);
        if (p) recs.push(p);
      }
    }
    this.broadcast(recs);
    await this.runNudges();
    return json({ ok: true });
  }

  // ---------------- the reminder clock ----------------

  async alarm() {
    try { await this.runNudges(); } catch (e) { console.error('nudges failed', (e as Error).message); }
    const last = Number(this.store.meta('lastTick') ?? 0);
    if (Date.now() - last >= TICK_MS - 30000) {
      this.store.setMeta('lastTick', String(Date.now()));
      try { await this.tick(); } catch (e) { console.error('tick failed', (e as Error).message); }
    }
    const nudgeAt = nextNudgeAt(this.store.all<Nudge>('nudge'));
    const nextTick = Number(this.store.meta('lastTick') ?? Date.now()) + TICK_MS;
    await this.ctx.storage.setAlarm(Math.max(Date.now() + 1000, Math.min(nextTick, nudgeAt ?? Infinity)));
  }

  private async tick() {
    const s = this.store;
    if (!s.initialized) return;
    const members = this.members();
    if (!members.length) return;
    const now = Date.now();
    const daily = s.metaJson<{ day: Record<string, string>; n: Record<string, number>; last: Record<string, number> }>('daily', { day: {}, n: {}, last: {} });
    const hh = this.household();
    const sentToday: Record<string, number> = {};
    for (const m of members) sentToday[m.id] = daily.day[m.id] === localNow(now, m.tz || hh.tz).day ? daily.n[m.id] ?? 0 : 0;
    const res = planTick({
      household: hh,
      members,
      tasks: s.all('task'),
      shop: s.all('shop'),
      products: s.all('product'),
      expenses: s.all('expense'),
      events: s.all('event'),
      appliances: s.all('appliance'),
      done: s.all('done'),
      overrides: s.all('phrase'),
      sent: s.sentKeys(),
      recent: s.metaJson('recent', {}),
      sentToday,
      lastAutoAt: daily.last ?? {}
    }, now);
    if (res.summary) this.broadcast([s.put('summary', res.summary.id, res.summary as unknown as Record<string, unknown>, undefined, now)]);
    for (const o of res.out) {
      if (!o.to) { if (o.key) s.markSent(o.key, now); continue; }
      await this.deliver(o);
    }
    // daily housekeeping
    const day = localNow(now, hh.tz).day;
    if (s.meta('pruned') !== day) {
      s.prune(now);
      // keep the last 300 notices
      const notices = s.all<{ id: string; at: number }>('notice').sort((a, b) => b.at - a.at);
      const del: SyncRecord[] = [];
      for (const n of notices.slice(300)) { const r = s.applyOps([{ opId: `prune-${n.id}`, kind: 'notice', id: n.id, type: 'del', ts: now, by: 'server' }], 'server'); del.push(...r.map(x => x.rec)); }
      this.broadcast(del);
      s.setMeta('pruned', day);
    }
  }
}

// ---------------- Worker entry ----------------

function cors(req: Request, env: Env): Record<string, string> {
  const origin = req.headers.get('Origin') ?? '';
  const allowed = (env.ALLOWED_ORIGINS ?? '*').split(',').map(x => x.trim());
  const ok = allowed.includes('*') || allowed.includes(origin);
  return {
    'Access-Control-Allow-Origin': ok ? origin || '*' : 'null',
    'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin'
  };
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const h = cors(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { headers: h });
    const url = new URL(req.url);
    if (url.pathname === '/' || url.pathname === '/api/health') return json({ ok: true, service: 'nadnadav' }, 200, h);
    const m = /^\/api\/h\/([A-Za-z0-9_-]{16,48})(?:\/|$)/.exec(url.pathname);
    if (!m) return json({ error: 'not found' }, 404, h);
    const stub = env.HOUSEHOLDS.get(env.HOUSEHOLDS.idFromName('h:' + m[1]));
    const res = await stub.fetch(req);
    if (res.status === 101) return res;
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(h)) out.headers.set(k, v);
    return out;
  }
};
