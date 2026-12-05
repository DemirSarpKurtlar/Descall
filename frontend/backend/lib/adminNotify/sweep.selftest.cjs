"use strict";
// Admin alert sweep (lib/adminNotify sweep): overdue queues, failing job streaks, the audit
// hash chain and a voice link-success drop each raise their kind, and only when due.
process.env.NODE_ENV = "test";
const assert = require("node:assert/strict");
const N = require("./index.js");
const model = require("../callQuality/model.js");

// Any query answers empty, so a fired alert finds no admins and stays local.
function chain() {
  const p = Promise.resolve({ data: [], error: null, count: 0 });
  const h = { get: (_t, k) => (k === "then" ? p.then.bind(p) : k === "catch" ? p.catch.bind(p) : () => new Proxy({}, h)) };
  return new Proxy({}, h);
}
const db = { from: () => chain() };

async function main() {
  let clock = Date.parse("2026-12-05T12:00:00Z");
  N.__enableForTests({ db, now: () => clock, push: async () => {}, inApp: async () => {} });
  N.__resetSweepForTests();

  const jobs = [{ name: "statusExpiry", consecutiveFailures: 3, failures: 7 }, { name: "ok", consecutiveFailures: 0, failures: 0 }];
  const base = {
    queueSla: { targetsFromConfig: () => ({}) },
    queueSlaStore: { counts: async () => ({ queues: { reports: { overdue: 2 }, appeals: { overdue: 1 }, flagged: { overdue: 0 } } }) },
    systemConfig: {},
    opsJobs: { list: () => jobs },
    adminAuditStore: { verifyChain: async () => ({ ready: true, started: true, brokenCount: 1 }) },
    callQuality: { model, store: () => ({ load: async () => ({ ready: false, rows: [] }) }) },
  };
  let fired = await N.sweep({ at: clock, deps: base });
  assert.deepEqual(fired.sort(), ["auditChainBroken", "jobFailed", "queueOverdue"]);

  // Same failure streak, chain checked within the hour, nothing overdue: quiet.
  clock += 10 * 60 * 1000;
  fired = await N.sweep({ at: clock, deps: { ...base, queueSlaStore: { counts: async () => ({ queues: { reports: { overdue: 0 } } }) } } });
  assert.deepEqual(fired, [], `quiet on the next tick (${fired})`);

  // A new failure in the streak alerts again; a recovered job resets.
  jobs[0].failures = 8;
  fired = await N.sweep({ at: clock, deps: { ...base, queueSlaStore: { counts: async () => ({ queues: {} }) } } });
  assert.deepEqual(fired, ["jobFailed"]);

  // Unreadable sources never throw.
  N.__resetSweepForTests();
  fired = await N.sweep({ at: clock, deps: { queueSla: null, queueSlaStore: { counts: async () => { throw new Error("x"); } }, systemConfig: {}, opsJobs: { list: () => { throw new Error("y"); } }, adminAuditStore: { verifyChain: async () => ({ ready: false }) }, callQuality: { model, store: () => ({ load: async () => { throw new Error("z"); } }) } } });
  assert.deepEqual(fired, []);

  // Voice quality: 2 recent hours at 70 % link success vs 95 % before.
  const at = Date.parse("2026-12-05T12:00:00Z");
  const row = (h, ok, attempts) => ({ hour: new Date(at - h * 3600e3).toISOString(), kind: "server", platform: "web", link_attempts: attempts, link_ok: ok });
  const rows = [row(1, 35, 50), row(5, 95, 100), row(10, 190, 200)];
  assert.equal(N.voiceQualityDropped(rows, at, model), true, "drop of 10+ points");
  assert.equal(N.voiceQualityDropped([row(1, 48, 50), row(5, 95, 100)], at, model), false, "steady");
  assert.equal(N.voiceQualityDropped([row(1, 5, 10), row(5, 95, 100)], at, model), false, "too few recent attempts");

  // Disabled: no sweep at all.
  N.__disableForTests();
  assert.deepEqual(await N.sweep({ at, deps: base }), []);
  console.log("adminNotify sweep ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
