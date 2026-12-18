"use strict";

/**
 * 3D Ses layout rules (lib/voiceSpatial/model.js).
 *   node frontend/backend/lib/voiceSpatial/model.selftest.cjs
 */

const assert = require("node:assert/strict");
const M = require("./model");

const ok = (input) => {
  const out = M.sanitizeLayout(input);
  assert.equal(out.ok, true, `expected ok for ${JSON.stringify(input)?.slice(0, 80)}: ${out.error}`);
  return out.layout;
};
const bad = (input, error) => {
  const out = M.sanitizeLayout(input);
  assert.equal(out.ok, false);
  if (error) assert.equal(out.error, error);
};

// Defaults.
assert.deepEqual(ok({}), { v: 1, enabled: false, view: "3d", preset: "circle", yaw: 0, cam: 0, positions: {} });
assert.deepEqual(M.defaultLayout(), ok({}));
assert.notEqual(M.defaultLayout().positions, M.defaultLayout().positions, "fresh object each time");

// Non-objects refused.
for (const x of [null, undefined, 1, "x", true, [], [{}]]) bad(x, "not_object");

// Valid values kept as they are.
const full = ok({
  v: 1,
  enabled: true,
  view: "2d",
  preset: "free",
  yaw: -45.5,
  cam: 90,
  positions: { "user-1": { az: 30, h: 0.5, d: 2 }, abc_DEF: { az: -180, h: -1.2, d: 0.5 } },
});
assert.deepEqual(full, {
  v: 1,
  enabled: true,
  view: "2d",
  preset: "free",
  yaw: -45.5,
  cam: 90,
  positions: { "user-1": { az: 30, h: 0.5, d: 2 }, abc_DEF: { az: -180, h: -1.2, d: 0.5 } },
});

// Clamp + round.
const clamped = ok({ yaw: 999, cam: -720, positions: { a: { az: 270, h: 9, d: 0.1 }, b: { az: 12.3456, h: -5, d: 100 } } });
assert.equal(clamped.yaw, 180);
assert.equal(clamped.cam, -180);
assert.deepEqual(clamped.positions.a, { az: 180, h: 2.5, d: 0.5 });
assert.deepEqual(clamped.positions.b, { az: 12.35, h: -1.2, d: 8 });
assert.equal(ok({ yaw: -0.001 }).yaw, 0);
assert.ok(!Object.is(ok({ yaw: -0.001 }).yaw, -0), "no negative zero");

// Wrong types fall back to defaults; unknown keys dropped.
const loose = ok({ enabled: "yes", view: "4d", preset: "spiral", yaw: "10", cam: NaN, extra: 1, positions: null });
assert.deepEqual(loose, M.defaultLayout());
assert.equal("extra" in loose, false);
assert.deepEqual(ok({ cam: Infinity }).cam, 0);

// Positions: bad ids and bad entries dropped, extra entry keys dropped.
const pos = ok({
  positions: {
    good: { az: 1, h: 1, d: 1, junk: "x" },
    "": { az: 1, h: 1, d: 1 },
    "has space": { az: 1, h: 1, d: 1 },
    ["x".repeat(65)]: { az: 1, h: 1, d: 1 },
    ["y".repeat(64)]: { az: 1, h: 1, d: 1 },
    "ümit": { az: 1, h: 1, d: 1 },
    missing: { az: 1, h: 1 },
    str: { az: "1", h: 1, d: 1 },
    notObj: 5,
    arr: [1, 2, 3],
  },
});
assert.deepEqual(Object.keys(pos.positions).sort(), ["good", "y".repeat(64)].sort());
assert.deepEqual(pos.positions.good, { az: 1, h: 1, d: 1 });

// "__proto__" from JSON stays a plain own key, the prototype is untouched.
const proto = ok(JSON.parse('{"positions":{"__proto__":{"az":5,"h":0,"d":1}}}'));
assert.equal(Object.getPrototypeOf(proto.positions), Object.prototype);
assert.deepEqual(Object.keys(proto.positions), ["__proto__"]);
assert.equal(JSON.parse(JSON.stringify(proto)).positions.__proto__.az, 5);

// Positions of the wrong type refused (no silent wipe), version other than 1 refused.
bad({ positions: [] }, "bad_positions");
bad({ positions: "x" }, "bad_positions");
bad({ v: 2 }, "unsupported_version");
bad({ v: "1" }, "unsupported_version");

// Cap at 500 entries, first ones kept.
const many = {};
for (let i = 0; i < 600; i += 1) many[`u${i}`] = { az: 0, h: 0, d: 1 };
const capped = ok({ positions: many });
assert.equal(Object.keys(capped.positions).length, M.MAX_POSITIONS);
assert.ok(capped.positions.u0 && capped.positions.u499 && !capped.positions.u500);

// 48 KB JSON limit.
const huge = {};
for (let i = 0; i < 600; i += 1) huge[`user-${String(i).padStart(4, "0")}-${"z".repeat(50)}`] = { az: 0, h: 0, d: 1 };
assert.ok(Buffer.byteLength(JSON.stringify({ positions: huge })) > M.MAX_BYTES);
bad({ positions: huge }, "too_large");
bad({ pad: "x".repeat(M.MAX_BYTES + 1) }, "too_large");

// Not serializable.
const circ = {};
circ.self = circ;
bad(circ, "not_serializable");
bad({ n: 10n }, "not_serializable");

// Idempotent.
assert.deepEqual(ok(clamped), clamped);

console.log("voiceSpatial model selftest OK");
