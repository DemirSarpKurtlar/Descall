"use strict";

/**
 * DB incident 29 Nov 2026: read cache + single flight, circuit breaker + backoff, the
 * guarded supabase fetch, the deploy drain plan and the connect-wave smoothing.
 * Run: node backend/lib/dbLoad/dbLoad.selftest.cjs
 */

const assert = require("node:assert/strict");
const { createCachedLoader } = require("./cachedLoader");
const { createBreaker, backoffDelay, jitteredDelay, classifyResponse, guardedFetch, dbStateHeaders, isDbOverloadError } = require("./dbBreaker");
const { drainPlan, drainSockets } = require("./deployDrain");
const connectWave = require("./connectWave");

const tick = () => new Promise((r) => setImmediate(r));

async function cacheTests() {
  let t = 1_000;
  const now = () => t;
  let loads = 0;
  let fail = false;
  let release;
  let gate = null;
  const c = createCachedLoader({
    name: "t",
    ttlMs: 1_000,
    staleMs: 10_000,
    max: 3,
    now,
    load: async (k) => {
      loads += 1;
      if (gate) await gate;
      if (fail) throw new Error("db down");
      return `v:${k}:${loads}`;
    },
  });

  // Single flight: ten concurrent callers, one load.
  gate = new Promise((r) => (release = r));
  const ps = Array.from({ length: 10 }, () => c.get("a"));
  await tick();
  assert.equal(loads, 1, "concurrent identical lookups share one load");
  release();
  gate = null;
  const vals = await Promise.all(ps);
  assert.ok(vals.every((v) => v === "v:a:1"), "every caller gets the shared value");

  // TTL.
  assert.equal(await c.get("a"), "v:a:1", "fresh hit");
  assert.equal(loads, 1);
  t += 1_001;
  assert.equal(await c.get("a"), "v:a:2", "expired entry loads again");
  assert.equal(loads, 2);

  // Stale on error, within staleMs only.
  t += 1_001;
  fail = true;
  assert.equal(await c.get("a"), "v:a:2", "a failing load serves the last value");
  t += 20_000;
  await assert.rejects(() => c.get("a"), /db down/, "too old: the error surfaces");
  fail = false;

  // invalidate() during a load wins: the in-flight result is not stored.
  gate = new Promise((r) => (release = r));
  const p = c.get("b");
  await tick();
  c.invalidate("b");
  release();
  gate = null;
  await p;
  const before = loads;
  await c.get("b");
  assert.equal(loads, before + 1, "a load that raced an invalidate is not cached");
  assert.equal(await c.get("b"), c.peek("b"));
  assert.equal(loads, before + 1, "the next load is cached");

  // Bounded.
  await c.get("x");
  await c.get("y");
  await c.get("z");
  assert.ok(c.size() <= 3, "at most max keys");

  // cacheIf: failures-as-values are not cached.
  let n = 0;
  const d = createCachedLoader({ ttlMs: 10_000, now, cacheIf: (v) => v != null, load: async () => (++n === 1 ? null : "ok") });
  assert.equal(await d.get("k"), null);
  assert.equal(await d.get("k"), "ok", "a null answer is not cached");
}

async function breakerTests() {
  let t = 100_000;
  const now = () => t;
  const changes = [];
  const b = createBreaker({ now, rand: () => 0.5, onChange: (c) => changes.push(c.to) });

  // Healthy traffic with some ordinary errors never opens it.
  for (let i = 0; i < 100; i += 1) b.record(b.allow(), i % 3 === 0 ? "other" : "ok");
  assert.equal(b.state(), "closed", "4xx / plain 500 never open the breaker");

  // A few overload errors among many successes: still closed.
  for (let i = 0; i < 30; i += 1) b.record(b.allow(), i % 5 === 0 ? "overload" : "ok");
  assert.equal(b.state(), "closed", "a 20 % overload rate stays closed");

  // Mostly overload: opens, fails fast, tells clients when to come back.
  t += 11_000;
  for (let i = 0; i < 12; i += 1) b.record(b.allow(), i % 4 === 0 ? "ok" : "overload");
  assert.equal(b.state(), "open", "mostly overload errors open the breaker");
  assert.equal(b.allow(), null, "open: fail fast");
  const wait = b.retryAfterSec();
  assert.ok(wait >= 5 && wait <= 12, `retry after 5-12 s (${wait})`);

  // Half open: a few probes, the rest still fail fast.
  t += 12_001;
  const p1 = b.allow();
  const p2 = b.allow();
  const p3 = b.allow();
  assert.ok(p1?.probe && p2?.probe && p3?.probe, "three probes");
  assert.equal(b.allow(), null, "no fourth probe while three are out");
  b.record(p1, "overload");
  assert.equal(b.state(), "open", "a failed probe re-opens");
  const second = b.retryAfterSec();
  assert.ok(second >= wait, "a second open lasts at least as long");
  b.record(p2, "ok"); // late probe of the old round: ignored
  assert.equal(b.state(), "open");

  t += 13_000;
  const p4 = b.allow();
  b.record(p4, "ok");
  assert.equal(b.state(), "closed", "a successful probe closes it");
  assert.ok(b.allow() && b.allow(), "closed: requests flow again");
  assert.deepEqual(changes.slice(0, 2), ["open", "half_open"]);

  // Consecutive overload errors open it even at low volume.
  const c = createBreaker({ now, rand: () => 0 });
  for (let i = 0; i < 10; i += 1) c.record(c.allow(), "overload");
  assert.equal(c.state(), "open", "ten overload errors in a row open it");

  // Backoff: capped, full jitter.
  assert.equal(backoffDelay(0, { rand: () => 0.999, baseMs: 100 }), 100);
  assert.equal(backoffDelay(10, { rand: () => 0.999, baseMs: 100, capMs: 2000 }), 1998, "capped");
  assert.equal(backoffDelay(5, { rand: () => 0 }), 0, "full jitter reaches 0");
  const spread = new Set(Array.from({ length: 50 }, () => backoffDelay(4)));
  assert.ok(spread.size > 20, "retries do not line up");
  assert.ok(jitteredDelay(1000, { rand: () => 0 }) === 750 && jitteredDelay(1000, { rand: () => 0.999 }) <= 1250);

  // Classification.
  assert.equal(classifyResponse(200), "ok");
  assert.equal(classifyResponse(409), "ok", "a conflict is a real answer");
  assert.equal(classifyResponse(503), "overload");
  assert.equal(classifyResponse(500, { code: "57014", message: "canceling statement due to statement timeout" }), "overload");
  assert.equal(classifyResponse(500, { code: "P0001", message: "raise" }), "other", "a buggy query is not an outage");
  assert.equal(classifyResponse(500, { code: "PGRST003" }), "overload");
  assert.ok(isDbOverloadError({ code: "DB_CIRCUIT_OPEN" }) && isDbOverloadError({ code: "57014" }) && !isDbOverloadError({ code: "23505" }));
}

async function fetchTests() {
  let t = 0;
  const b = createBreaker({ now: () => t, rand: () => 0 });
  let calls = 0;
  let mode = "timeout";
  const fakeFetch = async (url) => {
    calls += 1;
    if (mode === "down") throw new TypeError("fetch failed");
    if (mode === "timeout") return new Response(JSON.stringify({ code: "57014", message: "statement timeout" }), { status: 500, headers: { "content-type": "application/json" } });
    return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
  };
  const waits = [];
  const f = guardedFetch(fakeFetch, b, { wait: async (ms) => waits.push(ms), rand: () => 0.5 });
  const post = { method: "POST", body: "{}" };
  for (let i = 0; i < 9; i += 1) {
    const r = await f("https://x.supabase.co/rest/v1/users?select=id", post);
    assert.equal(r.status, 500, "a write is never repeated");
  }
  assert.equal(calls, 9);
  mode = "down";
  await assert.rejects(() => f("https://x.supabase.co/rest/v1/users", post), /fetch failed/, "a failed write throws as before");
  assert.equal(b.state(), "open", "statement timeouts + network errors open the breaker");
  const before = calls;
  const r = await f("https://x.supabase.co/rest/v1/users?select=id");
  assert.equal(calls, before, "open: the database is not called");
  assert.equal(r.status, 502, "a status postgrest-js does not retry by itself");
  const body = await r.json();
  assert.equal(body.code, "DB_CIRCUIT_OPEN", "answers like PostgREST so `if (error)` paths run");
  // Storage / auth are never blocked.
  mode = "ok";
  const s = await f("https://x.supabase.co/storage/v1/object/media/a.png");
  assert.equal(s.status, 200, "storage passes through");

  // The supabase-js client turns it into { error } (no throw) at once: no 1 s / 2 s / 4 s
  // postgrest-js retries on top.
  const { createClient } = require("@supabase/supabase-js");
  const client = createClient("https://x.supabase.co", "k", { auth: { persistSession: false }, global: { fetch: f } });
  const t0 = Date.now();
  const res = await client.from("users").select("id").eq("id", "1").maybeSingle();
  assert.equal(res.error?.code, "DB_CIRCUIT_OPEN", "supabase-js surfaces the breaker as an error");
  assert.equal(res.data, null);
  assert.ok(Date.now() - t0 < 500, "no hidden library retries");

  // Closed breaker, a read that hits a gateway error: ONE jittered retry by us, then the
  // error once (postgrest-js would have sent four requests at 0 / 1 / 3 / 7 s).
  {
    const b2 = createBreaker({ now: () => 0 });
    let n = 0;
    const ws = [];
    const flaky = async () => {
      n += 1;
      return new Response("{}", { status: 520, headers: { "content-type": "application/json" } });
    };
    const g = guardedFetch(flaky, b2, { wait: async (ms) => ws.push(ms), rand: () => 0.5 });
    const c2 = createClient("https://x.supabase.co", "k", { auth: { persistSession: false }, global: { fetch: g } });
    const out = await c2.from("users").select("id");
    assert.equal(n, 2, `one retry, not three (${n} requests)`);
    assert.ok(out.error && out.status === 502, "the caller gets the error once");
    assert.ok(ws.length === 1 && ws[0] >= 100 && ws[0] <= 700, `jittered short wait (${ws})`);
    // A network error on a read: retried once, then an error object (no throw, no lib retry).
    let m = 0;
    const dead = async () => {
      m += 1;
      throw new TypeError("fetch failed");
    };
    const c3 = createClient("https://x.supabase.co", "k", { auth: { persistSession: false }, global: { fetch: guardedFetch(dead, createBreaker({ now: () => 0 }), { wait: async () => {} }) } });
    const out3 = await c3.from("users").select("id");
    assert.equal(m, 2, `network error: one retry (${m} requests)`);
    assert.equal(out3.error?.code, "DB_FETCH_FAILED");
    // A healthy read is sent once.
    let k = 0;
    const fine = async () => {
      k += 1;
      return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
    };
    const c4 = createClient("https://x.supabase.co", "k", { auth: { persistSession: false }, global: { fetch: guardedFetch(fine, createBreaker({ now: () => 0 })) } });
    assert.deepEqual((await c4.from("users").select("id")).data, []);
    assert.equal(k, 1);
  }

  // Probe after the cool-down closes it.
  t += 13_000;
  const ok = await f("https://x.supabase.co/rest/v1/users?select=id");
  assert.equal(ok.status, 200);
  assert.equal(b.state(), "closed");

  // Headers middleware.
  const headers = {};
  const res2 = { setHeader: (k, v) => (headers[k] = v) };
  b.forceOpen("test");
  await new Promise((resolve) => dbStateHeaders(b)({}, res2, resolve));
  assert.equal(headers["X-Descall-Db"], "down");
  assert.ok(Number(headers["Retry-After"]) >= 1);
  b.reset();
  const h2 = {};
  await new Promise((resolve) => dbStateHeaders(b)({}, { setHeader: (k, v) => (h2[k] = v) }, resolve));
  assert.deepEqual(h2, {}, "closed: no headers");
}

async function drainTests() {
  assert.deepEqual(drainPlan(0, 10_000), []);
  const plan = drainPlan(1000, 10_000);
  assert.equal(plan.reduce((n, s) => n + s.size, 0), 1000, "every socket is in the plan");
  assert.equal(plan.length, 40, "one batch per 250 ms tick");
  assert.ok(Math.max(...plan.map((s) => s.size)) <= 26, "small batches");
  assert.ok(plan[plan.length - 1].atMs < 10_000, "done inside the drain window");
  assert.deepEqual(drainPlan(3, 10_000).map((s) => s.size), [1, 1, 1]);
  assert.deepEqual(drainPlan(5, 0), [{ atMs: 0, size: 5 }], "no window: all at once");

  const closedAt = [];
  let clock = 0;
  const sockets = new Map();
  for (let i = 0; i < 20; i += 1) {
    sockets.set(`s${i}`, { id: `s${i}`, connected: true, edge: i === 0, disconnect(close) { assert.equal(close, true); this.connected = false; closedAt.push(clock); } });
  }
  const io = { of: () => ({ sockets }) };
  const n = await drainSockets(io, { totalMs: 2_000, isEdgeSocket: (s) => s.edge, wait: async (ms) => { clock += ms; } });
  assert.equal(n, 19, "edge sockets are left alone");
  assert.ok(sockets.get("s0").connected);
  assert.ok(Math.max(...closedAt) >= 1_500, "closes are spread over the window");
}

async function waveTests() {
  connectWave.__reset({ enable: true });
  const now = Date.now();
  assert.equal(connectWave.inWave({ now, uptimeMs: 10_000 }), true, "right after a start: wave");
  assert.equal(connectWave.inWave({ now, uptimeMs: 10 * 60_000 }), false, "calm, old process: no wave");
  for (let i = 0; i < connectWave.WAVE_CONNECTS; i += 1) connectWave.noteConnect(now);
  assert.equal(connectWave.inWave({ now, uptimeMs: 10 * 60_000 }), true, "many connects at once: wave");
  assert.equal(connectWave.inWave({ now: now + connectWave.WAVE_WINDOW_MS + 1, uptimeMs: 10 * 60_000 }), false, "the wave passes");
  const d = [connectWave.waveDelayMs(() => 0), connectWave.waveDelayMs(() => 0.999)];
  assert.ok(d[0] >= 1_000 && d[1] <= 45_000, "deferred 1-45 s");
  connectWave.__reset({ enable: false });
  let ran = 0;
  connectWave.deferDuringWave(() => (ran += 1));
  assert.equal(ran, 1, "off (tests): runs at once");
}

(async () => {
  await cacheTests();
  await breakerTests();
  await fetchTests();
  await drainTests();
  await waveTests();
  console.log("dbLoad.selftest: ok");
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
