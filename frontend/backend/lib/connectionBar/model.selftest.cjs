"use strict";
// Run: node frontend/backend/lib/connectionBar/model.selftest.cjs
const assert = require("node:assert/strict");
const m = require("./model");

assert.equal(m.sanitizeQuality(null), null);
assert.equal(m.sanitizeQuality([]), null);
assert.equal(m.sanitizeQuality({}), null, "a level is required");
assert.equal(m.sanitizeQuality({ l: 5 }), null, "level out of range");
assert.equal(m.sanitizeQuality({ l: "x" }), null);
assert.deepEqual(m.sanitizeQuality({ l: 4, r: 38.4, p: 0, j: 3, d: 0 }), { l: 4, r: 38, p: 0, j: 3, d: 0 });
assert.deepEqual(m.sanitizeQuality({ l: 1, r: 412, p: 92, j: 48, d: true }), { l: 1, r: 412, p: 92, j: 48, d: 1 });
assert.deepEqual(m.sanitizeQuality({ l: 0 }), { l: 0 }, "measuring");
// Out of range numbers are dropped, never clamped into a fake value.
assert.deepEqual(m.sanitizeQuality({ l: 2, r: -5, p: 5000, j: 99999 }), { l: 2 });
// Anything else in the object is dropped: no addresses, candidates or ids can ride along.
const s = m.sanitizeQuality({ l: 3, r: 100, ip: "10.0.0.1", candidate: "candidate:1 1 udp ...", userId: "u", d: "relay" });
assert.deepEqual(s, { l: 3, r: 100 });
assert.ok(!JSON.stringify(s).includes("10.0.0.1"));

// Seat state: only on a level change against what the list last got, rate limited.
const now = 1_000_000;
assert.equal(m.seatStateDue(null, { l: 4 }, 0, now), true, "first report goes out");
assert.equal(m.seatStateDue(4, { l: 4 }, now - 60000, now), false, "same level: nothing");
assert.equal(m.seatStateDue(4, { l: 1 }, now - 1000, now), false, "change inside the gap waits");
assert.equal(m.seatStateDue(4, { l: 1 }, now - m.SEAT_STATE_MIN_GAP_MS, now), true, "after the gap it goes out");
assert.equal(m.seatStateDue(4, null, 0, now), false);
console.log("connectionBar model selftest: ok");
