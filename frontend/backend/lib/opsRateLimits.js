"use strict";

/**
 * Yönetici Paneli › Operasyon: rate-limit hits per limiter (Dec 2026, admin gap analysis item 9).
 *
 * Every refusal a limiter hands out is counted here in one-minute buckets for the last
 * 24 hours, per limiter name, in this process only (the node report shares it):
 *   - HTTP: tap() sees every 429 answer. The name is res.locals.opsLimiter when the limiter
 *     set one (admin budget: "admin:write"), else "burst:<name>" for the per-IP burst limits
 *     (lib/burstLimit.js), else the route ("POST /api/auth/login", ids folded to ":id").
 *   - Sockets: hit("socket:<bucket>") from the per-socket limiters, hit("message:<code>")
 *     from the platform message limits (lib/platformPolicy.js).
 * Counts only: no user id, no IP, no body. At most MAX_LIMITERS names are kept (the
 * quietest one goes first). Pure helpers (normalizePath, nameOf) are tested.
 */

const MINUTE = 60_000;
const KEEP_MINUTES = 24 * 60;
const MAX_LIMITERS = 300;
const KINDS = Object.freeze(["http", "burst", "admin", "socket", "message"]);

/** /api/users/<uuid>/x?y=1 -> /api/users/:id/x (uuids, long hex, numbers, long tokens). */
function normalizePath(p) {
  return (
    String(p || "/")
      .split("?")[0]
      .split("#")[0]
      .replace(/\/{2,}/g, "/")
      .split("/")
      .map((seg) => {
        if (!seg) return seg;
        if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg)) return ":id";
        if (/^\d+$/.test(seg)) return ":id";
        if (/^[0-9a-f]{12,}$/i.test(seg)) return ":id";
        if (seg.length > 32 || (/[0-9]/.test(seg) && /[A-Za-z]/.test(seg) && seg.length >= 16)) return ":id";
        return seg.slice(0, 40);
      })
      .join("/")
      .replace(/\/$/, "") || "/"
  );
}

function kindOf(name) {
  const head = String(name).split(":")[0];
  if (KINDS.includes(head)) return head;
  return "http";
}

/** Limiter name of one 429 answer (pure). */
function nameOf({ locals = null, body = null, method = "GET", path = "/" } = {}) {
  if (locals?.opsLimiter) return String(locals.opsLimiter).slice(0, 80);
  if (body && typeof body === "object" && body.limiter) return `burst:${String(body.limiter).slice(0, 60)}`;
  return `${String(method || "GET").toUpperCase()} ${normalizePath(path)}`.slice(0, 120);
}

function createCounter({ now = () => Date.now() } = {}) {
  const limiters = new Map(); // name -> { kind, total, lastAt, buckets: Map(minute -> n), codes: Map }

  function prune(row, minute) {
    const oldest = minute - KEEP_MINUTES;
    for (const k of row.buckets.keys()) if (k <= oldest) row.buckets.delete(k);
  }

  function evictQuietest() {
    let quiet = null;
    for (const [name, row] of limiters) if (!quiet || row.lastAt < quiet[1].lastAt) quiet = [name, row];
    if (quiet) limiters.delete(quiet[0]);
  }

  function hit(name, { code = null, count = 1 } = {}) {
    const key = String(name || "").trim().slice(0, 120);
    if (!key) return;
    const t = now();
    const minute = Math.floor(t / MINUTE);
    let row = limiters.get(key);
    if (!row) {
      if (limiters.size >= MAX_LIMITERS) evictQuietest();
      row = { kind: kindOf(key), total: 0, lastAt: 0, buckets: new Map(), codes: new Map() };
      limiters.set(key, row);
    }
    const n = Math.max(1, Math.floor(Number(count) || 1));
    row.total += n;
    row.lastAt = t;
    row.buckets.set(minute, (row.buckets.get(minute) || 0) + n);
    if (code) {
      const c = String(code).slice(0, 40);
      row.codes.set(c, (row.codes.get(c) || 0) + n);
    }
    if (row.buckets.size > KEEP_MINUTES + 5) prune(row, minute);
  }

  function sum(row, minute, minutes) {
    let n = 0;
    for (const [k, v] of row.buckets) if (k > minute - minutes) n += v;
    return n;
  }

  /** Newest first by the last hour, then the last day. spark = 12 five-minute buckets, oldest first. */
  function list({ at = now() } = {}) {
    const minute = Math.floor(at / MINUTE);
    const out = [];
    for (const [name, row] of limiters) {
      prune(row, minute);
      const spark = new Array(12).fill(0);
      for (const [k, v] of row.buckets) {
        const age = minute - k;
        if (age >= 0 && age < 60) spark[11 - Math.floor(age / 5)] += v;
      }
      const last24h = sum(row, minute, KEEP_MINUTES);
      if (!last24h) continue;
      const topCode = [...row.codes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
      out.push({ name, kind: row.kind, last5m: sum(row, minute, 5), last1h: sum(row, minute, 60), last24h, lastAt: row.lastAt, spark, topCode });
    }
    return out.sort((a, b) => b.last1h - a.last1h || b.last24h - a.last24h || b.lastAt - a.lastAt);
  }

  /**
   * Express middleware: count every 429 this app answers. Mount it before the routers; it
   * only wraps res.json to read `limiter` / `code` and listens for "finish".
   */
  function tap() {
    return function opsRateLimitTap(req, res, next) {
      let body = null;
      const json = res.json;
      res.json = function opsTapJson(payload) {
        if (res.statusCode === 429) body = payload;
        return json.call(this, payload);
      };
      res.once("finish", () => {
        if (res.statusCode !== 429 || res.locals?.opsLimitCounted) return;
        const name = nameOf({ locals: res.locals, body, method: req.method, path: req.originalUrl || req.url });
        hit(name, { code: body && typeof body === "object" ? body.code || null : null });
      });
      next();
    };
  }

  function reset() {
    limiters.clear();
  }

  return { hit, list, tap, reset };
}

const shared = createCounter();

module.exports = {
  KINDS,
  MAX_LIMITERS,
  normalizePath,
  nameOf,
  kindOf,
  createCounter,
  hit: shared.hit,
  list: shared.list,
  tap: shared.tap,
  __resetForTests: shared.reset,
};
