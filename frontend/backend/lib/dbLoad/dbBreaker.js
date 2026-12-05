"use strict";

/**
 * Database circuit breaker + backoff (DB incident 29 Nov 2026).
 *
 * The Supabase project is a Micro instance: when it saturates (99 % CPU, disk IO budget
 * gone, statements timing out) every request that keeps arriving makes it worse. The
 * breaker watches what PostgREST answers and, once most recent requests fail with an
 * OVERLOAD error, fails every PostgREST call fast for a few seconds (5-12 s, jittered so
 * several nodes do not probe in lock step), then lets a few probes through; a probe that
 * succeeds closes it again.
 *
 * Only overload counts: network errors, 502 / 503 / 504 / 520-524, and Postgres /
 * PostgREST codes that mean "the database is not keeping up" (statement timeout,
 * connection limits, pool timeouts). A 4xx, a constraint error or an ordinary 500 from a
 * buggy query never opens it, so one broken route cannot switch the database off.
 *
 * Wired into the supabase-js client through a custom fetch (db/supabase.js,
 * guardedFetch below). An open breaker answers like PostgREST would (status 503, JSON
 * { code: "DB_CIRCUIT_OPEN", message }), so every caller's existing `if (error)` path
 * runs unchanged. HTTP responses carry `X-Descall-Db: down` + `Retry-After` while it is
 * open (middleware below), so clients stop retrying instead of multiplying the load.
 */

const OVERLOAD_STATUS = new Set([502, 503, 504, 520, 521, 522, 523, 524]);
// 57014 statement timeout / canceling statement, 53300 too many connections, 53400
// configuration limit, 08xxx connection exceptions, 57P01-57P03 admin shutdown / cannot
// connect now, PGRST000-003 PostgREST could not reach / pool timeout.
const OVERLOAD_CODES = /^(57014|53300|53400|08\d{3}|57P0[1-3]|PGRST00[0-3])$/;
const OVERLOAD_TEXT = /statement timeout|canceling statement|too many connections|connection (?:refused|reset|terminated)|timeout acquiring|remaining connection slots/i;

/** Trips (open -> closed) the Operasyon screen lists. */
const TRIPS_KEPT = 20;

const DEFAULTS = Object.freeze({
  windowMs: 10_000,
  minRequests: 12,
  minFailures: 8,
  failureRatio: 0.5,
  consecutive: 10,
  openMinMs: 5_000,
  openMaxMs: 12_000,
  probes: 3,
});

/** Full jitter capped exponential backoff: random in [0, min(cap, base * 2^attempt)]. */
function backoffDelay(attempt, { baseMs = 250, capMs = 8_000, rand = Math.random } = {}) {
  const n = Math.max(0, Math.floor(Number(attempt) || 0));
  const ceiling = Math.min(capMs, baseMs * 2 ** Math.min(n, 20));
  return Math.round(rand() * ceiling);
}

/** "Equal jitter": half fixed, half random, never below base/2 (for user-facing retries). */
function jitteredDelay(ms, { spread = 0.5, rand = Math.random } = {}) {
  const base = Math.max(0, Number(ms) || 0);
  return Math.round(base * (1 - spread / 2) + rand() * base * spread);
}

function isOverloadCode(code) {
  return OVERLOAD_CODES.test(String(code || ""));
}

/** Classify a PostgREST answer: "ok" | "overload" | "other". */
function classifyResponse(status, body = null) {
  const s = Number(status) || 0;
  if (OVERLOAD_STATUS.has(s)) return "overload";
  if (s >= 500) {
    if (body && (isOverloadCode(body.code) || OVERLOAD_TEXT.test(String(body.message || "")))) return "overload";
    return "other";
  }
  return "ok";
}

/** Is this supabase-js error an overload / breaker error (for routes that want to answer 503)? */
function isDbOverloadError(error) {
  if (!error) return false;
  if (error.code === "DB_CIRCUIT_OPEN") return true;
  if (isOverloadCode(error.code)) return true;
  return OVERLOAD_TEXT.test(String(error.message || ""));
}

function createBreaker(opts = {}) {
  const cfg = { ...DEFAULTS, ...opts };
  const now = opts.now || (() => Date.now());
  const rand = opts.rand || Math.random;
  const onChange = opts.onChange || null;
  let state = "closed";
  let openUntil = 0;
  let opens = 0; // consecutive opens without a closing probe
  let consecutive = 0;
  let probesInFlight = 0;
  let lastOpenedAt = 0;
  let totalOpens = 0;
  let rejected = 0;
  let lastClosedAt = 0;
  // Operasyon screen: totals since boot and the last trips (open -> closed), newest last.
  const counts = { ok: 0, overload: 0, other: 0 };
  const trips = [];
  // One-second buckets: [{ at, total, fail }]
  const buckets = [];

  function bucket(t) {
    const sec = Math.floor(t / 1000);
    let b = buckets[buckets.length - 1];
    if (!b || b.sec !== sec) {
      b = { sec, total: 0, fail: 0 };
      buckets.push(b);
    }
    const oldest = Math.floor((t - cfg.windowMs) / 1000);
    while (buckets.length && buckets[0].sec <= oldest) buckets.shift();
    return b;
  }

  function windowCounts(t = now()) {
    bucket(t);
    let total = 0;
    let fail = 0;
    for (const b of buckets) {
      total += b.total;
      fail += b.fail;
    }
    return { total, fail };
  }

  function setState(next, why) {
    if (state === next) return;
    const prev = state;
    state = next;
    if (onChange) {
      try {
        onChange({ from: prev, to: next, why, openUntil, opens });
      } catch {
        /* logging only */
      }
    }
  }

  function open(why) {
    opens += 1;
    totalOpens += 1;
    // Longer after a failed probe, always jittered, never above openMaxMs.
    const span = cfg.openMaxMs - cfg.openMinMs;
    const grow = Math.min(1, 0.35 + 0.25 * (opens - 1));
    const ms = Math.round(cfg.openMinMs + span * grow * (0.6 + 0.4 * rand()));
    lastOpenedAt = now();
    openUntil = lastOpenedAt + Math.min(cfg.openMaxMs, ms);
    const prev = trips[trips.length - 1];
    // A failed probe re-opens the same trip (one outage = one row).
    if (prev && !prev.closedAt && state !== "closed") {
      prev.reopens += 1;
      prev.why = String(why || "").slice(0, 120);
    } else {
      trips.push({ at: lastOpenedAt, why: String(why || "").slice(0, 120), closedAt: null, reopens: 0 });
      if (trips.length > TRIPS_KEPT) trips.shift();
    }
    probesInFlight = 0;
    consecutive = 0;
    buckets.length = 0;
    setState("open", why);
  }

  function close() {
    lastClosedAt = now();
    const last = trips[trips.length - 1];
    if (last && !last.closedAt) last.closedAt = lastClosedAt;
    opens = 0;
    consecutive = 0;
    probesInFlight = 0;
    buckets.length = 0;
    setState("closed", "probe ok");
  }

  /**
   * May a request go to the database now? Returns a ticket ({ probe }) or null (fail fast).
   * Pass the ticket back to record().
   */
  function allow() {
    const t = now();
    if (state === "open") {
      if (t < openUntil) {
        rejected += 1;
        return null;
      }
      setState("half_open", "cool-down over");
    }
    if (state === "half_open") {
      if (probesInFlight >= cfg.probes) {
        rejected += 1;
        return null;
      }
      probesInFlight += 1;
      return { probe: true };
    }
    return { probe: false };
  }

  /** outcome: "ok" | "overload" | "other" (other = a real answer, counts as healthy). */
  function record(ticket, outcome) {
    const t = now();
    if (outcome in counts) counts[outcome] += 1;
    if (ticket?.probe) {
      probesInFlight = Math.max(0, probesInFlight - 1);
      if (state !== "half_open") return;
      if (outcome === "overload") open("probe failed");
      else close();
      return;
    }
    if (state !== "closed") return;
    const b = bucket(t);
    b.total += 1;
    if (outcome === "overload") {
      b.fail += 1;
      consecutive += 1;
    } else {
      consecutive = 0;
    }
    if (outcome !== "overload") return;
    if (consecutive >= cfg.consecutive) return open(`${consecutive} overload errors in a row`);
    const { total, fail } = windowCounts(t);
    if (total >= cfg.minRequests && fail >= cfg.minFailures && fail / total >= cfg.failureRatio) {
      open(`${fail}/${total} overload errors in ${Math.round(cfg.windowMs / 1000)} s`);
    }
  }

  function isOpen() {
    return state === "open" && now() < openUntil;
  }

  /** Seconds a client should wait before trying again (>= 1), 0 when closed. */
  function retryAfterSec() {
    if (state === "closed") return 0;
    return Math.max(1, Math.ceil((openUntil - now()) / 1000));
  }

  function reset() {
    state = "closed";
    openUntil = 0;
    opens = 0;
    consecutive = 0;
    probesInFlight = 0;
    buckets.length = 0;
    trips.length = 0;
    counts.ok = 0;
    counts.overload = 0;
    counts.other = 0;
    lastClosedAt = 0;
    rejected = 0;
    totalOpens = 0;
  }

  return {
    allow,
    record,
    isOpen,
    retryAfterSec,
    reset,
    forceOpen: (why = "forced") => open(why),
    state: () => (state === "open" && now() >= openUntil ? "half_open" : state),
    stats: () => ({
      state: state === "open" && now() >= openUntil ? "half_open" : state,
      openUntil,
      opens,
      totalOpens,
      rejected,
      lastOpenedAt,
      lastClosedAt,
      counts: { ...counts },
      trips: trips.map((x) => ({ ...x })),
      window: windowCounts(),
      config: { windowMs: cfg.windowMs, minRequests: cfg.minRequests, minFailures: cfg.minFailures, failureRatio: cfg.failureRatio, consecutive: cfg.consecutive, openMinMs: cfg.openMinMs, openMaxMs: cfg.openMaxMs },
    }),
  };
}

// postgrest-js (2.10x) retries every GET / HEAD on a network error, 503 or 520 by itself:
// three more tries at 1 s, 2 s and 4 s, no jitter (or after Retry-After), and supabase-js
// gives no switch for it. During an overload that turned each backend read into four
// requests landing in lock step. guardedFetch owns the retry instead (one, jittered, only
// while the breaker is closed) and answers what is left with a status postgrest-js does not
// repeat (502), so the error reaches the caller once.
const LIB_RETRIED_STATUS = new Set([503, 520]);
const FINAL_STATUS = 502;

function jsonError(code, message, retryAfter = null) {
  const headers = { "content-type": "application/json", "x-descall-db": "down" };
  if (retryAfter) headers["retry-after"] = String(retryAfter);
  return new Response(JSON.stringify({ code, message, details: null, hint: null }), { status: FINAL_STATUS, statusText: "Bad Gateway", headers });
}

function openResponse(retryAfter) {
  // Machine text: a backend error like any PostgREST one, never shown as UI copy.
  return jsonError("DB_CIRCUIT_OPEN", "db_circuit_open", retryAfter || 5);
}

async function finalResponse(res) {
  if (!LIB_RETRIED_STATUS.has(res.status)) return res;
  const body = await res.text().catch(() => "");
  const headers = new Headers(res.headers);
  headers.delete("retry-after");
  return new Response(body, { status: FINAL_STATUS, statusText: res.statusText || "Bad Gateway", headers });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * fetch for the supabase-js client: PostgREST calls (/rest/v1/...) go through the breaker;
 * storage, auth and everything else pass straight through.
 * Reads (GET / HEAD / OPTIONS) that hit an overload error are tried once more after a
 * jittered 100-700 ms, never while the breaker is open; writes are never repeated.
 */
function guardedFetch(fetchImpl, breaker, { log = null, retries = 1, wait = sleep, rand = Math.random } = {}) {
  return async function descallDbFetch(input, init) {
    const url = typeof input === "string" ? input : input?.url || String(input);
    if (!url.includes("/rest/v1/")) return fetchImpl(input, init);
    const method = String(init?.method || "GET").toUpperCase();
    const idempotent = method === "GET" || method === "HEAD" || method === "OPTIONS";
    let attempt = 0;
    for (;;) {
      const ticket = breaker.allow();
      if (!ticket) return openResponse(breaker.retryAfterSec());
      let res;
      try {
        res = await fetchImpl(input, init);
      } catch (err) {
        // The caller's own abort is not the database's fault.
        if (err?.name === "AbortError" || err?.code === "ABORT_ERR" || init?.signal?.aborted) {
          breaker.record(ticket, "other");
          throw err;
        }
        breaker.record(ticket, "overload");
        if (!idempotent) throw err;
        if (attempt < retries && breaker.state() === "closed") {
          attempt += 1;
          await wait(100 + backoffDelay(attempt - 1, { baseMs: 600, capMs: 600, rand }));
          continue;
        }
        return jsonError("DB_FETCH_FAILED", `${err?.name || "Error"}: ${err?.message || "fetch failed"}`);
      }
      let outcome = classifyResponse(res.status);
      if (outcome === "other") {
        // A plain 500: look at the Postgres code before blaming the database.
        try {
          const body = await res.clone().json();
          outcome = classifyResponse(res.status, body);
        } catch {
          /* not JSON: keep "other" */
        }
      }
      breaker.record(ticket, outcome);
      if (log && outcome === "overload") log(res.status, url);
      if (outcome === "overload" && idempotent && attempt < retries && breaker.state() === "closed") {
        attempt += 1;
        await res.text().catch(() => "");
        await wait(100 + backoffDelay(attempt - 1, { baseMs: 600, capMs: 600, rand }));
        continue;
      }
      return finalResponse(res);
    }
  };
}

/**
 * Express middleware: while the breaker is not closed, every answer says so
 * (`X-Descall-Db: down`, `Retry-After`), so the app's read retry stops at once.
 */
function dbStateHeaders(breaker) {
  return function dbStateHeadersMiddleware(_req, res, next) {
    const wait = breaker.retryAfterSec();
    if (wait > 0) {
      res.setHeader("X-Descall-Db", "down");
      res.setHeader("Retry-After", String(wait));
    }
    next();
  };
}

const shared = createBreaker({
  onChange: ({ from, to, why, openUntil }) => {
    const left = to === "open" ? ` for ${Math.max(0, Math.round((openUntil - Date.now()) / 1000))} s` : "";
    console.warn(`[db-breaker] ${from} -> ${to}${left} (${why})`);
    // Yönetici bildirimleri: system holders hear "under load" once, then the recovery.
    try {
      require("../adminNotify").noteBreaker({ from, to });
    } catch {
      /* optional */
    }
  },
});

module.exports = {
  DEFAULTS,
  backoffDelay,
  jitteredDelay,
  classifyResponse,
  isOverloadCode,
  isDbOverloadError,
  createBreaker,
  guardedFetch,
  dbStateHeaders,
  openResponse,
  breaker: shared,
};
