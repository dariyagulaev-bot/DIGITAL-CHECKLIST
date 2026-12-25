var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// server/core.ts
var te = new TextEncoder();
var b64 = /* @__PURE__ */ __name((b) => {
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s);
}, "b64");
var unb64 = /* @__PURE__ */ __name((s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)), "unb64");
var hex = /* @__PURE__ */ __name((b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join(""), "hex");
async function mac(key, msg) {
  const k = await crypto.subtle.importKey("raw", unb64(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64(new Uint8Array(await crypto.subtle.sign("HMAC", k, te.encode(msg))));
}
__name(mac, "mac");
var eq = /* @__PURE__ */ __name((a, b) => {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}, "eq");
var norm = /* @__PURE__ */ __name((u) => String(u ?? "").trim().toLowerCase(), "norm");
var WINDOW = 10 * 6e4;
var err = /* @__PURE__ */ __name((status, error) => ({ status, body: { error, now: Date.now() } }), "err");
var strs = /* @__PURE__ */ __name((v, max) => Array.isArray(v) ? v.filter((x) => typeof x === "string" && x.length < 200).slice(0, max) : [], "strs");
var SyncServer = class {
  /** setupCode: אם הוגדר, נדרש כדי ליצור את הכספת הראשונה (מומלץ בענן). */
  constructor(store, setupCode = "") {
    this.store = store;
    this.setupCode = setupCode;
  }
  store;
  setupCode;
  static {
    __name(this, "SyncServer");
  }
  fails = /* @__PURE__ */ new Map();
  async handle(r) {
    let body;
    try {
      body = JSON.parse(r.body || "{}");
    } catch {
      return err(400, "bad-json");
    }
    if (!body || typeof body !== "object") return err(400, "bad-json");
    const v = await this.store.vault(), now = Date.now();
    if (r.path === "/v1/hello") return { status: 200, body: { app: "hozit", api: 1, ready: !!v, setupCode: !!this.setupCode && !v, now } };
    if (r.path === "/v1/register") {
      if (v) return err(409, "exists");
      if (this.setupCode && !eq(String(body.code ?? ""), this.setupCode)) return err(403, "setup-code");
      for (const k of ["user", "account", "salt", "authKey", "syncKey"]) if (typeof body[k] !== "string" || !body[k] || body[k].length > 5e3) return err(400, "bad-request");
      const nv = { user: norm(body.user), account: body.account, salt: body.salt, iter: +body.iter || 0, authKey: body.authKey, syncKey: body.syncKey, rev: 1, epoch: hex(crypto.getRandomValues(new Uint8Array(8)).buffer) };
      await this.store.setVault(nv);
      return { status: 200, body: { ok: true, epoch: nv.epoch, now } };
    }
    if (!v) return err(404, "empty");
    if (r.path === "/v1/prelogin") {
      const same = norm(body.user) === v.user;
      const salt = same ? v.salt : b64(unb64(await mac(v.syncKey, `salt|${norm(body.user)}`)).slice(0, 16));
      return { status: 200, body: { salt, iter: v.iter, now } };
    }
    if (r.path === "/v1/login") {
      const ip = r.ip ?? "", f = this.fails.get(ip);
      if (f && f.until > now) return err(429, "locked");
      const ts = +body.ts, ok = norm(body.user) === v.user && Math.abs(now - ts) < WINDOW && typeof body.mac === "string" && eq(body.mac, await mac(v.authKey, `login|${norm(body.user)}|${body.ts}`));
      if (!ok) {
        const n = (f?.n ?? 0) + 1;
        if (this.fails.size > 5e3) this.fails.clear();
        this.fails.set(ip, { n, until: n >= 5 ? now + Math.min(36e5, 3e4 * 2 ** (n - 5)) : 0 });
        return err(401, "bad-login");
      }
      this.fails.delete(ip);
      return { status: 200, body: { account: v.account, epoch: v.epoch, now } };
    }
    if (!r.ts || !r.mac || Math.abs(now - +r.ts) > WINDOW) return err(401, "clock");
    if (!eq(r.mac, await mac(v.syncKey, `${r.path}|${r.ts}|${hex(await crypto.subtle.digest("SHA-256", te.encode(r.body)))}`))) return err(401, "bad-mac");
    switch (r.path) {
      case "/v1/sync": {
        const ok = {}, bad = [];
        for (const p of (Array.isArray(body.push) ? body.push : []).slice(0, 500)) {
          if (typeof p?.k !== "string" || typeof p?.d !== "string" || p.k.length > 200 || p.d.length > 15e5) return err(400, "bad-request");
          const seq = await this.store.putIf(p.k, +p.base || 0, p.d);
          if (seq === null) bad.push(p.k);
          else ok[p.k] = seq;
        }
        const limit = Math.min(500, Math.max(1, +body.limit || 300)), cursor = Math.max(0, +body.cursor || 0);
        const page = await this.store.since(cursor, limit), more = page.length === limit;
        const next = page.length ? page[page.length - 1].seq : cursor;
        const changes = page.filter((c) => ok[c.k] !== c.seq), have = new Set(changes.map((c) => c.k));
        const conflicts = await this.store.current(bad.filter((k) => !have.has(k)));
        return { status: 200, body: { ok, changes, conflicts, cursor: next, more, epoch: v.epoch, rev: v.rev, now } };
      }
      case "/v1/account":
        return { status: 200, body: { account: v.account, rev: v.rev, now } };
      case "/v1/account/set": {
        if (body.rev !== v.rev) return err(409, "account-rev");
        for (const k of ["account", "salt", "authKey"]) if (typeof body[k] !== "string" || body[k].length > 5e3) return err(400, "bad-request");
        await this.store.setVault({ ...v, account: body.account, salt: body.salt, iter: +body.iter, authKey: body.authKey, rev: v.rev + 1 });
        return { status: 200, body: { rev: v.rev + 1, now } };
      }
      case "/v1/blob/has":
        return { status: 200, body: { has: await this.store.hasBlobs(strs(body.keys, 1e3)), now } };
      case "/v1/blob/get": {
        const d = await this.store.getBlob(String(body.key));
        return d === null ? err(404, "no-blob") : { status: 200, body: { d, now } };
      }
      case "/v1/blob/put": {
        if (typeof body.key !== "string" || !/^[0-9a-f]+\.\d+\/\d+$/.test(body.key) || typeof body.d !== "string" || body.d.length > 1e6) return err(400, "bad-request");
        await this.store.putBlob(body.key, body.d);
        return { status: 200, body: { ok: true, now } };
      }
      case "/v1/blob/del":
        await this.store.delBlobs(strs(body.keys, 1e3));
        return { status: 200, body: { ok: true, now } };
    }
    return err(404, "not-found");
  }
};

// server/worker.ts
var cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type,x-mac,x-ts", "access-control-allow-methods": "POST, OPTIONS" };
var worker_default = {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (req.method !== "POST") return new Response("Hozit sync server", { headers: cors });
    if (!env.SETUP_CODE) return Response.json({ error: "setup-code-missing" }, { status: 503, headers: cors });
    return env.VAULT.get(env.VAULT.idFromName("main")).fetch(req);
  }
};
var VaultDO = class {
  static {
    __name(this, "VaultDO");
  }
  api;
  constructor(state, env) {
    const sql = state.storage.sql, kv = state.storage;
    sql.exec("CREATE TABLE IF NOT EXISTS rec (k TEXT PRIMARY KEY, seq INTEGER NOT NULL, d TEXT NOT NULL); CREATE INDEX IF NOT EXISTS rec_seq ON rec(seq); CREATE TABLE IF NOT EXISTS blob (k TEXT PRIMARY KEY, d TEXT NOT NULL); CREATE TABLE IF NOT EXISTS counter (n INTEGER NOT NULL);");
    if (!sql.exec("SELECT n FROM counter").toArray().length) sql.exec("INSERT INTO counter VALUES (0)");
    const rows = /* @__PURE__ */ __name((q, ...a) => sql.exec(q, ...a).toArray(), "rows");
    const store = {
      vault: /* @__PURE__ */ __name(async () => await kv.get("vault") ?? null, "vault"),
      setVault: /* @__PURE__ */ __name(async (v) => {
        await kv.put("vault", v);
      }, "setVault"),
      // SQLite ב־Durable Object סינכרוני, ולכן הבדיקה והכתיבה אטומיות
      putIf: /* @__PURE__ */ __name(async (k, base, d) => {
        if ((rows("SELECT seq FROM rec WHERE k=?", k)[0]?.seq ?? 0) !== base) return null;
        const seq = rows("UPDATE counter SET n=n+1 RETURNING n")[0].n;
        sql.exec("INSERT OR REPLACE INTO rec VALUES (?,?,?)", k, seq, d);
        return seq;
      }, "putIf"),
      since: /* @__PURE__ */ __name(async (c, l) => rows("SELECT k,seq,d FROM rec WHERE seq>? ORDER BY seq LIMIT ?", c, l), "since"),
      current: /* @__PURE__ */ __name(async (ks) => ks.flatMap((k) => rows("SELECT k,seq,d FROM rec WHERE k=?", k)), "current"),
      hasBlobs: /* @__PURE__ */ __name(async (ks) => ks.map((k) => rows("SELECT 1 FROM blob WHERE k=?", k).length > 0), "hasBlobs"),
      getBlob: /* @__PURE__ */ __name(async (k) => rows("SELECT d FROM blob WHERE k=?", k)[0]?.d ?? null, "getBlob"),
      putBlob: /* @__PURE__ */ __name(async (k, d) => {
        sql.exec("INSERT OR REPLACE INTO blob VALUES (?,?)", k, d);
      }, "putBlob"),
      delBlobs: /* @__PURE__ */ __name(async (ks) => {
        ks.forEach((k) => sql.exec("DELETE FROM blob WHERE k=?", k));
      }, "delBlobs")
    };
    this.api = new SyncServer(store, env.SETUP_CODE);
  }
  async fetch(req) {
    const r = await this.api.handle({ path: new URL(req.url).pathname, body: await req.text(), mac: req.headers.get("x-mac") ?? void 0, ts: req.headers.get("x-ts") ?? void 0, ip: req.headers.get("cf-connecting-ip") ?? void 0 });
    return Response.json(r.body, { status: r.status, headers: cors });
  }
};

// node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    const body = JSON.stringify(error);
    const headers = {
      "Content-Type": "application/json",
      "MF-Experimental-Error-Stack": "true"
    };
    const encoded = encodeURIComponent(body);
    if (encoded.length <= 8192) {
      headers["MF-Experimental-Error-Stack-Payload"] = encoded;
    }
    return new Response(body, { status: 500, headers });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// .wrangler/tmp/bundle-YTp2zB/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = worker_default;

// node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// .wrangler/tmp/bundle-YTp2zB/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  scheduledTime;
  cron;
  static {
    __name(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name((request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  VaultDO,
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=worker.js.map
