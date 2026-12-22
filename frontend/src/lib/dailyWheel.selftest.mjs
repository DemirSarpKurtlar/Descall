/* node src/lib/dailyWheel.selftest.mjs: client mirror of the Günlük çark rules. */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import * as W from "./dailyWheel.js";

const require = createRequire(import.meta.url);
const M = require("../../backend/lib/dailyWheel/model.js");

// parity with the server
assert.deepEqual(W.REWARDS.map((r) => [r.id, r.kind, r.amount, r.odds]), M.REWARDS.map((r) => [r.id, r.kind, r.amount, r.odds]));
assert.deepEqual([...W.WHEEL_ORDER], [...M.WHEEL_ORDER]);
assert.equal(W.COUPON_PCT, M.COUPON_PCT);
for (const p of [0, 1, 99, 160, 250, 999, 4252]) assert.equal(W.couponPrice(p), M.couponPrice(p), String(p));
assert.equal(W.istDay(Date.parse("2026-12-19T20:59:00Z")), M.istDay(Date.parse("2026-12-19T20:59:00Z")));
assert.equal(W.istDay(Date.parse("2026-12-19T21:00:00Z")), "2026-12-20");

// slices = odds, full circle
assert.ok(Math.abs(W.SLICES.at(-1).a1 - 360) < 1e-9);
for (const s of W.SLICES) assert.ok(Math.abs(s.a1 - s.a0 - W.BY_ID[s.id].odds * 3.6) < 1e-9);
assert.ok(Math.abs(W.SLICES.find((s) => s.id === "c15").a1 - 108) < 1e-9, "15 DesCoin = 30 % = 108 degrees");

// every reward lands under the pointer at its rest angle
for (const r of W.REWARDS) {
  assert.equal(W.sliceAt(W.restAngle(r.id)), r.id, r.id);
  assert.equal(W.sliceAt(W.finalAngle(r.id)), r.id, `final ${r.id}`);
}
// thin slices: the 3 degree offset still lands inside (2 % = 7.2 degrees)
assert.equal(W.sliceAt(W.restAngle("rare", 3)), "rare");

// spin curve: starts at 0, overshoots, ends exactly at the final angle, monotonic until 88 %
const fin = W.finalAngle("cpn");
assert.equal(W.spinAngle(0, fin), 0);
assert.ok(Math.abs(W.spinAngle(1, fin) - fin) < 1e-9);
assert.ok(W.spinAngle(0.88, fin) > fin);
let prev = -1;
for (let i = 0; i <= 88; i += 1) {
  const a = W.spinAngle(i / 100, fin);
  assert.ok(a >= prev);
  prev = a;
}
assert.equal(W.crossedBoundary(-10, -11), false);
assert.equal(W.crossedBoundary(-100, -110), true);

// arc path is well formed
assert.match(W.arcPath(0, 108, 0.01, 186), /^M[-\d.]+ [-\d.]+A186 186 0 0 1 /);
assert.match(W.arcPath(0, 200, 168, 186), / 0 1 1 /);

// countdown
const cd = W.countdownParts("2026-12-19T21:00:00Z", Date.parse("2026-12-19T14:33:00Z"));
assert.deepEqual([cd.h, cd.m, cd.s], [6, 27, 0]);
assert.equal(W.hms(cd), "06:27:00");
assert.equal(W.countdownParts("2026-12-19T21:00:00Z", Date.parse("2026-12-20T00:00:00Z")).total, 0);

// entry state
assert.equal(W.entryState(null), "hidden");
assert.equal(W.entryState({ ready: false }), "hidden");
assert.equal(W.entryState({ ready: true, today: { left: 1, used: 0 } }), "ready");
assert.equal(W.entryState({ ready: true, today: { left: 1, used: 1 } }), "plus");
assert.equal(W.entryState({ ready: true, today: { left: 0, used: 1 } }), "wait");
assert.equal(W.entryState({ ready: true, banned: true, today: { left: 1, used: 0 } }), "hidden");

// history badges
assert.equal(W.historyBadge({ state: "added" }).tone, "ok");
assert.equal(W.historyBadge({ state: "waiting" }).tone, "wait");
assert.equal(W.historyBadge({ state: "used", kind: "try" }).key, "dwh.hist.over");
assert.equal(W.oddsBar(30), "96%");

// Labels read upright where the wheel rests: the landed slice (under the pointer at the top)
// is never drawn upside down, whatever its own angle on the disc.
for (const sl of W.SLICES) {
  const mid = (sl.a0 + sl.a1) / 2;
  assert.equal(W.labelFlipped(mid, W.restAngle(sl.id)), false, `${sl.id} upright when it rests under the pointer`);
  assert.equal(W.labelFlipped(mid, W.finalAngle(sl.id)), false, `${sl.id} upright after a full spin`);
  assert.equal(W.labelFlipped(mid, W.restAngle(sl.id) + 180), true, `${sl.id} turned on the far side`);
}
assert.equal(W.labelFlipped(180, 0), true);
assert.equal(W.labelFlipped(180, 180), false);
assert.equal(W.labelFlipped(-30, -360), false);

console.log("dailyWheel selftest ok");
