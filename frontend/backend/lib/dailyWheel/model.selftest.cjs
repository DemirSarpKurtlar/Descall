"use strict";
/* node backend/lib/dailyWheel/model.selftest.cjs */
const assert = require("assert");
const M = require("./model");
process.env.NODE_ENV = process.env.NODE_ENV || "test";
const sweep = require("./sweep");

/* odds: the brief's table, sum 100, draft order */
assert.strictEqual(M.oddsTotal(), 100);
assert.deepStrictEqual(
  M.REWARDS.map((r) => [r.id, r.odds]),
  [["c15", 30], ["c30", 22], ["cpn", 14], ["try", 12], ["c60", 10], ["shd", 8], ["c150", 2], ["rare", 2]],
);
assert.deepStrictEqual(M.REWARDS.filter((r) => r.kind === "coin").map((r) => r.amount), [15, 30, 60, 150]);
assert.deepStrictEqual([...M.WHEEL_ORDER].sort(), M.REWARDS.map((r) => r.id).sort());
assert.strictEqual(M.LEDGER_REASON, "daily_wheel");

/* pickReward: every integer of [0,100) maps to its band; counts equal the odds */
const counts = {};
for (let n = 0; n < 100; n += 1) {
  const r = M.pickReward(() => n);
  counts[r.id] = (counts[r.id] || 0) + 1;
}
for (const r of M.REWARDS) assert.strictEqual(counts[r.id], r.odds, r.id);
assert.strictEqual(M.pickReward(() => 0).id, "c15");
assert.strictEqual(M.pickReward(() => 29).id, "c15");
assert.strictEqual(M.pickReward(() => 30).id, "c30");
assert.strictEqual(M.pickReward(() => 99).id, "rare");
assert.throws(() => M.pickReward(() => 100));
assert.throws(() => M.pickReward(() => -1));
assert.throws(() => M.pickReward(() => 1.5));

/* crypto draws land in roughly the right proportions */
const crypto = require("crypto");
const tally = {};
const N = 40000;
for (let i = 0; i < N; i += 1) {
  const r = M.pickReward((m) => crypto.randomInt(m));
  tally[r.id] = (tally[r.id] || 0) + 1;
}
for (const r of M.REWARDS) assert.ok(Math.abs(tally[r.id] / N - r.odds / 100) < 0.012, `${r.id} ${tally[r.id] / N}`);

/* coupon */
assert.strictEqual(M.couponPrice(160), 136);
assert.strictEqual(M.couponPrice(250), 213);
assert.strictEqual(M.couponPrice(0), 0);
assert.strictEqual(M.couponPrice(-5), 0);

/* Istanbul day + reset (UTC+3, no DST) */
const t = Date.parse("2026-12-19T20:59:00Z"); // 23:59 Istanbul
assert.strictEqual(M.istDay(t), "2026-12-19");
assert.strictEqual(M.istDay(t + 60000), "2026-12-20");
assert.strictEqual(M.nextResetMs(t), Date.parse("2026-12-19T21:00:00Z"));
assert.strictEqual(M.istHour(Date.parse("2026-12-19T06:00:00Z")), 9);
assert.strictEqual(M.monthOf("2026-12-19"), "2026-12");

/* spins per day */
assert.strictEqual(M.spinsAllowed({ plus: false }), 1);
assert.strictEqual(M.spinsAllowed({ plus: true }), 2);
const now = Date.parse("2026-12-19T10:00:00Z");
assert.deepStrictEqual(
  (({ allowed, used, left, nextSeq }) => ({ allowed, used, left, nextSeq }))(M.todayState([], { plus: false, now })),
  { allowed: 1, used: 0, left: 1, nextSeq: 1 },
);
assert.strictEqual(M.todayState([{ seq: 1 }], { plus: false, now }).nextSeq, null);
assert.strictEqual(M.todayState([{ seq: 1 }], { plus: true, now }).nextSeq, 2);
assert.strictEqual(M.todayState([{ seq: 1 }, { seq: 2 }], { plus: true, now }).left, 0);

/* rows + views */
const base = { id: "a", day: "2026-12-19", seq: 1, created_at: new Date(now).toISOString() };
assert.strictEqual(M.viewOf({ ...base, reward: "c30", ...M.initialRowFields("c30", now) }, now).state, "pending");
assert.strictEqual(M.viewOf({ ...base, reward: "c30", status: "done", amount: 30 }, now).state, "added");
const cpn = { ...base, reward: "cpn", ...M.initialRowFields("cpn", now) };
assert.strictEqual(M.viewOf(cpn, now).state, "waiting");
assert.strictEqual(Date.parse(cpn.expires_at) - now, 48 * 3600000);
assert.strictEqual(M.viewOf(cpn, now + 49 * 3600000).state, "expired");
const tr = { ...base, reward: "try", status: "used", trial_until: new Date(now + 3600000).toISOString() };
assert.strictEqual(M.viewOf(tr, now).state, "wearing");
assert.strictEqual(M.viewOf(tr, now + 7200000).state, "used");
assert.strictEqual(M.viewOf({ ...base, reward: "nope" }, now), null);
assert.strictEqual(M.viewOf({ ...base, reward: "shd", ...M.initialRowFields("shd", now) }, now).state, "waiting");

const month = M.monthSummary(
  [
    { day: "2026-12-01", reward: "c30", status: "done", amount: 30 },
    { day: "2026-12-02", reward: "cpn", status: "ready" },
    { day: "2026-12-03", reward: "rare", status: "done", amount: 150 },
    { day: "2026-11-30", reward: "c150", status: "done", amount: 150 },
  ],
  now,
);
assert.deepStrictEqual(month, { month: "2026-12", spins: 3, coins: 180, coupons: 1 });
assert.strictEqual(M.creditKey("u", "2026-12-19", 2), "wheel:u:2026-12-19:2");
const odds = M.oddsPayload();
assert.strictEqual(odds.rewards.length, 8);
assert.strictEqual(odds.couponPct, 15);

/* sweeper: reminder window 09-22 Istanbul, once a day */
const nineIst = Date.parse("2026-12-19T06:00:00Z");
assert.strictEqual(sweep.reminderDue(nineIst - 60000, null), false);
assert.strictEqual(sweep.reminderDue(nineIst, null), true);
assert.strictEqual(sweep.reminderDue(nineIst, "2026-12-19"), false);
assert.strictEqual(sweep.reminderDue(Date.parse("2026-12-19T19:30:00Z"), null), false);
assert.strictEqual(sweep.nextWakeMs(nineIst - 20 * 60000), nineIst);
assert.strictEqual(sweep.nextWakeMs(nineIst - 3600000), nineIst - 30 * 60000);
assert.strictEqual(sweep.nextWakeMs(nineIst, { remindedDay: "2026-12-19" }) <= nineIst + 30 * 60000, true);
assert.strictEqual(sweep.nextWakeMs(nineIst, { remindedDay: "2026-12-19", nextTrialEnd: nineIst + 60000 }), nineIst + 60500);

console.log("dailyWheel model.selftest: ok");
