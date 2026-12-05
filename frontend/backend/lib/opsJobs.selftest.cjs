"use strict";

/**
 * lib/opsJobs.js: the background job registry behind Yönetici Paneli › Operasyon.
 *   node backend/lib/opsJobs.selftest.cjs
 */

const assert = require("assert");
const ops = require("./opsJobs");

let t = 1_000_000;
const now = () => t;

async function main() {
  /* ---- names ---- */
  const reg = ops.createRegistry({ now });
  assert.throws(() => reg.job("bad name"), /bad job name/);
  assert.throws(() => reg.job("x"), /bad job name/, "at least two characters");
  assert.throws(() => reg.job("1abc"), /bad job name/);
  console.log("ok - names");

  /* ---- sync run: start, end, duration, ok ---- */
  const a = reg.job("syncJob", { everyMs: 60_000, where: "leader" });
  const out = a.run(() => {
    t += 25;
    return 7;
  });
  assert.strictEqual(out, 7, "result passed through");
  let row = reg.list().find((r) => r.name === "syncJob");
  assert.strictEqual(row.runs, 1);
  assert.strictEqual(row.lastDurationMs, 25);
  assert.strictEqual(row.where, "leader");
  assert.strictEqual(row.everyMs, 60_000);
  assert.strictEqual(row.status, "ok");
  assert.strictEqual(row.running, false);
  console.log("ok - sync run");

  /* ---- async failure: recorded, rethrown without onError, swallowed with it ---- */
  const b = reg.job("asyncJob", { everyMs: 30_000 });
  await assert.rejects(
    b.run(async () => {
      t += 10;
      throw Object.assign(new Error("boom Bearer eyJhbGciOiJIUzI1NiJ9.eyJpZCI6IjEifQ.sig"), { code: "X1" });
    }),
    /boom/
  );
  row = reg.list().find((r) => r.name === "asyncJob");
  assert.strictEqual(row.failures, 1);
  assert.strictEqual(row.lastOutcome, "error");
  assert.strictEqual(row.lastError.code, "X1");
  assert.ok(!/eyJ/.test(row.lastError.message), "tokens never reach the screen: " + row.lastError.message);
  assert.strictEqual(row.status, "failing");
  let seen = null;
  const swallowed = await b.run(() => Promise.reject(new Error("again")), { onError: (e) => (seen = e.message) });
  assert.strictEqual(swallowed, undefined);
  assert.strictEqual(seen, "again");
  row = reg.list().find((r) => r.name === "asyncJob");
  assert.strictEqual(row.consecutiveFailures, 2);
  await b.run(async () => "fine");
  row = reg.list().find((r) => r.name === "asyncJob");
  assert.strictEqual(row.consecutiveFailures, 0, "a good run resets the streak");
  assert.strictEqual(row.failures, 2, "the total stays");
  assert.strictEqual(row.status, "ok");
  console.log("ok - async failures");

  /* ---- fail() inside a run that catches its own error ---- */
  const c = reg.job("catchesOwn");
  c.run(() => {
    try {
      throw new Error("inner");
    } catch (err) {
      c.fail(err);
    }
  });
  row = reg.list().find((r) => r.name === "catchesOwn");
  assert.strictEqual(row.lastOutcome, "error");
  assert.strictEqual(row.lastError.message, "inner");
  c.fail(new Error("between runs"));
  row = reg.list().find((r) => r.name === "catchesOwn");
  assert.strictEqual(row.failures, 2, "fail() outside a run is a failure too");
  console.log("ok - fail()");

  /* ---- skips ---- */
  const d = reg.job("leaderJob", { everyMs: 60_000, where: "leader" });
  assert.strictEqual(d.skip("not_leader"), false);
  row = reg.list().find((r) => r.name === "leaderJob");
  assert.strictEqual(row.status, "standby");
  assert.strictEqual(row.skips.not_leader, 1);
  d.skip("breaker_open");
  assert.strictEqual(reg.list().find((r) => r.name === "leaderJob").status, "paused");
  d.skip("whatever");
  row = reg.list().find((r) => r.name === "leaderJob");
  assert.strictEqual(row.skips.disabled, 1, "unknown reasons count as disabled");
  assert.strictEqual(row.status, "skipped");
  t += 1;
  d.run(() => {});
  assert.strictEqual(reg.list().find((r) => r.name === "leaderJob").status, "ok", "a run after the skips");
  console.log("ok - skips");

  /* ---- running, stuck, late, waiting ---- */
  const e = reg.job("slowJob", { everyMs: 10_000 });
  let release;
  const p = e.run(() => new Promise((r) => (release = r)));
  row = reg.list().find((r) => r.name === "slowJob");
  assert.strictEqual(row.status, "running");
  t += ops.stuckAfterMs(10_000) + 1;
  row = reg.list().find((r) => r.name === "slowJob");
  assert.strictEqual(row.status, "stuck");
  assert.ok(row.runningForMs > 0);
  release();
  await p;
  row = reg.list().find((r) => r.name === "slowJob");
  assert.strictEqual(row.status, "ok");
  assert.ok(row.maxDurationMs >= ops.stuckAfterMs(10_000));
  t += ops.lateAfterMs(10_000) + 1;
  assert.strictEqual(reg.list().find((r) => r.name === "slowJob").status, "late", "no tick for 3 intervals + 1 min");
  const f = reg.job("newJob", { everyMs: 10_000 });
  assert.strictEqual(reg.list().find((r) => r.name === "newJob").status, "waiting");
  t += ops.lateAfterMs(10_000) + 1;
  assert.strictEqual(reg.list().find((r) => r.name === "newJob").status, "late", "never started at all");
  void f;
  console.log("ok - running / stuck / late / waiting");

  /* ---- registration is idempotent; later calls fill in the interval ---- */
  reg.job("lateInterval");
  reg.job("lateInterval", { everyMs: 5000, where: "every" });
  row = reg.list().find((r) => r.name === "lateInterval");
  assert.strictEqual(row.everyMs, 5000);
  assert.strictEqual(reg.list().filter((r) => r.name === "lateInterval").length, 1);
  console.log("ok - idempotent");

  /* ---- gate() against the real breaker / cluster (single node: leader) ---- */
  const g = ops.job("gateJob", { everyMs: 1000 });
  assert.strictEqual(g.gate({ leader: true, breaker: true }), true, "single node, breaker closed");
  const { breaker } = require("./dbLoad/dbBreaker");
  breaker.reset();
  for (let i = 0; i < 12; i += 1) breaker.record(breaker.allow() || { probe: false }, "overload");
  assert.ok(breaker.isOpen(), "ten overloads in a row open it");
  {
    const st = breaker.stats();
    assert.strictEqual(st.trips.length, 1, "the trip is kept for the Operasyon screen");
    assert.ok(st.counts.overload >= 10);
    assert.strictEqual(g.gate({ breaker: true }), false);
    assert.strictEqual(ops.list().find((r) => r.name === "gateJob").skips.breaker_open, 1);
  }
  breaker.reset();
  ops.__resetForTests();
  console.log("ok - gate");

  /* ---- jobStatus is pure ---- */
  assert.strictEqual(ops.jobStatus(null), "waiting");
  assert.strictEqual(ops.jobStatus({ running: false, lastOutcome: "error", lastStartAt: 1, lastSkip: null }, 2), "failing");
  assert.ok(ops.STATUS_RANK.stuck < ops.STATUS_RANK.ok);
  console.log("ok - jobStatus\nopsJobs.selftest: ok");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
