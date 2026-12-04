"use strict";

const assert = require("assert");
const M = require("./model");

const A = "00000000-0000-4000-8000-0000000000a1";
const B = "00000000-0000-4000-8000-0000000000b2";
// 2026-12-10 18:00 Istanbul = 15:00 UTC; 21:30 Istanbul = 18:30 UTC.
const at = (day, hh, mm = 0) => Date.parse(`${day}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00+03:00`);

assert.strictEqual(M.istDay(Date.parse("2026-12-10T21:30:00Z")), "2026-12-11", "Istanbul day rolls at 21:00 UTC");
assert.strictEqual(M.istDay(Date.parse("2026-12-10T20:59:00Z")), "2026-12-10");
assert.strictEqual(M.istHour(at("2026-12-10", 20, 5)), 20);
assert.strictEqual(M.addDays("2026-12-31", 1), "2027-01-01");
assert.deepStrictEqual(M.MILESTONES.slice(-5), [600, 700, 800, 900, 1000]);
assert.strictEqual(M.MILESTONES.length, 15);
for (const m of M.MILESTONES) assert.ok(M.MILESTONE_REWARDS[m] > 0, `reward for ${m}`);
assert.strictEqual(M.nextMilestone(0), 3);
assert.strictEqual(M.nextMilestone(100), 200);
assert.strictEqual(M.nextMilestone(1000), null);
assert.strictEqual(M.tierFor(2), 0);
assert.strictEqual(M.tierFor(3), 1);
assert.strictEqual(M.tierFor(1000), 15);
assert.strictEqual(M.freeRestoreLimit({ plus: false }), 1);
assert.strictEqual(M.freeRestoreLimit({ plus: true }), 3);
assert.strictEqual(M.freeRestoresLeft({ restore_month: "2026-12", restores_used: 1 }, "2026-12-20", {}), 0);
assert.strictEqual(M.freeRestoresLeft({ restore_month: "2026-11", restores_used: 1 }, "2026-12-01", {}), 1, "new month");
assert.strictEqual(new Date(M.restoreDeadline("2026-12-10")).toISOString(), "2026-12-13T21:00:00.000Z", "48 h after 00:00 Dec 12 Istanbul");

const row = { user_a: A, user_b: B, count: 12, best: 20, last_day: "2026-12-09", a_day: "2026-12-10", b_day: "2026-12-09", started_on: "2026-11-28" };
let v = M.viewFor(row, A, { now: at("2026-12-10", 18) });
assert.deepStrictEqual([v.count, v.status, v.meToday, v.peerToday, v.atRisk, v.nextMilestone, v.toNext], [12, "alive", true, false, false, 14, 2]);
assert.strictEqual(v.endsAt, "2026-12-10T21:00:00.000Z", "ends at midnight Istanbul");
v = M.viewFor(row, B, { now: at("2026-12-10", 20, 30) });
assert.deepStrictEqual([v.status, v.meToday, v.peerToday, v.atRisk], ["risk", false, true, true], "hourglass from 20:00");
v = M.viewFor({ ...row, last_day: "2026-12-10", b_day: "2026-12-10", count: 13 }, A, { now: at("2026-12-10", 22) });
assert.deepStrictEqual([v.count, v.status, v.doneToday, v.atRisk], [13, "alive", true, false], "done today: never at risk");
assert.strictEqual(v.endsAt, "2026-12-11T21:00:00.000Z");

// Broken but not booked yet: restore offer computed from last_day.
v = M.viewFor(row, A, { now: at("2026-12-11", 9), freeLeft: 1 });
assert.deepStrictEqual([v.count, v.status, v.restore.count, v.restore.freeLeft, v.restore.price], [0, "broken", 12, 1, 100]);
assert.strictEqual(v.restore.until, "2026-12-12T21:00:00.000Z");
assert.strictEqual(M.viewFor(row, A, { now: at("2026-12-13", 1) }), null, "after the window nothing is shown");
// Booked break (count 0, broken_count set).
v = M.viewFor({ ...row, count: 0, broken_count: 12, restore_until: "2026-12-12T21:00:00.000Z" }, B, { now: at("2026-12-12", 10) });
assert.strictEqual(v.status, "broken");
// Nothing yet.
assert.strictEqual(M.viewFor({ user_a: A, user_b: B, count: 0, a_day: "2026-12-10" }, A, { now: at("2026-12-10", 12) }), null);

console.log("dmStreaks model.selftest: ok");
