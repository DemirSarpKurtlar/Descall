"use strict";

/**
 * lib/opsRateLimits.js (429 counter per limiter) and lib/opsReport.js (node report + summary)
 * behind Yönetici Paneli › Operasyon.
 *   node backend/lib/opsRateLimits.selftest.cjs
 */

process.env.NODE_ENV = "test";

const assert = require("assert");
const http = require("http");
const express = require("express");
const rl = require("./opsRateLimits");
const opsReport = require("./opsReport");
const opsJobs = require("./opsJobs");

async function main() {
  /* ---- pure helpers ---- */
  assert.strictEqual(rl.normalizePath("/api/users/0b0e2a7c-1f2d-4e5f-8a9b-1c2d3e4f5a6b/ban?x=1"), "/api/users/:id/ban");
  assert.strictEqual(rl.normalizePath("/api/messages/123456/"), "/api/messages/:id");
  assert.strictEqual(rl.normalizePath("/api/invite/abcDEF1234567890xyz"), "/api/invite/:id", "long mixed tokens folded");
  assert.strictEqual(rl.normalizePath("/api/auth/login"), "/api/auth/login");
  assert.strictEqual(rl.normalizePath(""), "/");
  assert.strictEqual(rl.nameOf({ locals: { opsLimiter: "admin:write" }, body: { limiter: "x" } }), "admin:write", "the limiter's own name wins");
  assert.strictEqual(rl.nameOf({ body: { code: "RATE_LIMITED", limiter: "auth" } }), "burst:auth");
  assert.strictEqual(rl.nameOf({ method: "post", path: "/api/auth/login?x" }), "POST /api/auth/login");
  assert.strictEqual(rl.kindOf("socket:server-message"), "socket");
  assert.strictEqual(rl.kindOf("POST /api/x"), "http");
  console.log("ok - names");

  /* ---- rolling windows ---- */
  let t = Date.parse("2026-12-05T10:00:00Z");
  const c = rl.createCounter({ now: () => t });
  c.hit("socket:typing", { code: "RATE_LIMITED" });
  t += 3 * 60_000;
  c.hit("socket:typing", { count: 2 });
  t += 30 * 60_000;
  c.hit("socket:typing");
  c.hit("message:dm", { code: "SLOW_MODE" });
  let rows = c.list();
  const typing = rows.find((r) => r.name === "socket:typing");
  assert.strictEqual(typing.last5m, 1);
  assert.strictEqual(typing.last1h, 4);
  assert.strictEqual(typing.last24h, 4);
  assert.strictEqual(typing.kind, "socket");
  assert.strictEqual(typing.topCode, "RATE_LIMITED");
  assert.strictEqual(typing.spark.length, 12);
  assert.strictEqual(typing.spark.reduce((a, b) => a + b, 0), 4, "the hour in 5-minute buckets");
  assert.strictEqual(rows[0].name, "socket:typing", "busiest hour first");
  t += 2 * 3600e3;
  rows = c.list();
  assert.strictEqual(rows.find((r) => r.name === "socket:typing").last1h, 0);
  assert.strictEqual(rows.find((r) => r.name === "socket:typing").last24h, 4);
  t += 23 * 3600e3;
  assert.strictEqual(c.list().length, 0, "older than a day: gone from the list");
  for (let i = 0; i < rl.MAX_LIMITERS + 20; i += 1) c.hit(`GET /x${i}`);
  assert.ok(c.list().length <= rl.MAX_LIMITERS, "bounded");
  console.log("ok - windows");

  /* ---- tap(): counts every 429 by name, nothing else ---- */
  rl.__resetForTests();
  const app = express();
  app.use(rl.tap());
  app.get("/fine", (req, res) => res.json({ ok: true }));
  app.get("/burst", (req, res) => res.status(429).json({ code: "RATE_LIMITED", limiter: "auth" }));
  app.get("/admin-ish", (req, res) => {
    res.locals.opsLimiter = "admin:read";
    res.status(429).json({ code: "ADMIN_RATE_LIMITED" });
  });
  app.get("/plain/:id", (req, res) => res.status(429).send("slow down"));
  app.get("/counted", (req, res) => {
    res.locals.opsLimitCounted = true;
    res.status(429).json({ code: "X" });
  });
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const p of ["/fine", "/burst", "/burst", "/admin-ish", "/plain/123456", "/counted"]) await (await fetch(base + p)).text();
  await new Promise((r) => setTimeout(r, 30));
  server.close();
  rows = rl.list();
  assert.strictEqual(rows.find((r) => r.name === "burst:auth").last5m, 2);
  assert.strictEqual(rows.find((r) => r.name === "burst:auth").kind, "burst");
  assert.strictEqual(rows.find((r) => r.name === "admin:read").topCode, "ADMIN_RATE_LIMITED");
  assert.ok(rows.find((r) => r.name === "GET /plain/:id"), "plain 429 named by the route");
  assert.strictEqual(rows.length, 3, "200s and pre-counted answers are not counted");
  console.log("ok - tap");

  /* ---- the admin budget names itself ---- */
  rl.__resetForTests();
  const { adminRateLimit, LIMITS } = require("../middleware/adminRateLimit");
  const { resetLimits } = require("./rateLimit");
  resetLimits?.();
  const app2 = express();
  app2.use(rl.tap());
  app2.use((req, res, next) => {
    req.user = { id: "u-ops-test" };
    next();
  });
  app2.use(adminRateLimit);
  app2.post("/w", (req, res) => res.json({ ok: true }));
  const s2 = http.createServer(app2);
  await new Promise((r) => s2.listen(0, r));
  const b2 = `http://127.0.0.1:${s2.address().port}`;
  for (let i = 0; i < LIMITS.write.max + 2; i += 1) await (await fetch(b2 + "/w", { method: "POST" })).text();
  await new Promise((r) => setTimeout(r, 30));
  s2.close();
  assert.ok(rl.list().find((r) => r.name === "admin:write")?.last5m >= 1, "admin:write counted");
  console.log("ok - admin budget");

  /* ---- socket + platform message limits ---- */
  rl.__resetForTests();
  const policy = require("./platformPolicy");
  const cfg = { maxMessagesPerMinute: 1 };
  policy.checkMessageSend({ config: cfg, userId: "ops-u1", kind: "dm" });
  const blocked = policy.checkMessageSend({ config: cfg, userId: "ops-u1", kind: "dm" });
  assert.strictEqual(blocked.ok, false);
  assert.strictEqual(rl.list().find((r) => r.name === "message:dm")?.topCode, "RATE_LIMITED");
  console.log("ok - message limits");

  /* ---- node report + summary ---- */
  opsJobs.__resetForTests();
  const j = opsJobs.job("reportJob", { everyMs: 60_000 });
  j.run(() => {});
  rl.hit("socket:typing");
  const rep = opsReport.buildNodeReport();
  assert.ok(rep.node.id && typeof rep.node.leader === "boolean");
  assert.ok(rep.runtime.rssMb > 0 && rep.runtime.heapUsedMb > 0);
  assert.ok(["closed", "open", "half_open"].includes(rep.breaker.state));
  assert.ok(Array.isArray(rep.breaker.trips));
  assert.ok(rep.jobs.some((x) => x.name === "reportJob"));
  assert.ok(rep.limits.some((x) => x.name === "socket:typing"));
  const json = JSON.stringify(rep);
  assert.ok(!/ops-u1|u-ops-test/.test(json), "no user ids in the report");

  const now = Date.now();
  const sum = opsReport.summarize(
    [
      { ...rep, self: true },
      {
        at: new Date(now - 120_000).toISOString(),
        node: { id: "pc" },
        runtime: { sockets: 5, lagP99: 30 },
        breaker: { state: "open" },
        jobs: [{ name: "x", status: "failing" }, { name: "y", status: "standby" }],
        limits: [{ last5m: 2, last1h: 9 }],
      },
    ],
    { now }
  );
  assert.strictEqual(sum.nodes, 2);
  assert.strictEqual(sum.level, "bad");
  assert.strictEqual(sum.breakerOpen, 1);
  assert.strictEqual(sum.jobs.worst, "failing");
  assert.strictEqual(sum.staleNodes, 1, "a report older than 45 s is stale");
  assert.ok(sum.limits.last1h >= 10);
  const calm = opsReport.summarize([{ self: true, jobs: [{ status: "ok" }], breaker: { state: "closed" }, runtime: { lagP99: 12 } }], { now });
  assert.strictEqual(calm.level, "ok");
  const late = opsReport.summarize([{ self: true, jobs: [{ status: "late" }], breaker: { state: "closed" } }], { now });
  assert.strictEqual(late.level, "warn");
  assert.strictEqual(opsReport.summarize([], { now }).nodes, 0);
  console.log("ok - report + summary\nopsRateLimits.selftest: ok");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
