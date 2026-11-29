"use strict";
// performance-11: throttled last_seen touches are batched into one update ... in (ids);
// forced touches (disconnect, signup) write at once.
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder";
const assert = require("assert");
const calls = [];
const fake = {
  from(table) {
    const q = {
      update(v) { q.v = v; return q; },
      eq(col, val) { calls.push({ table, kind: "eq", ids: [val], v: q.v }); return Promise.resolve({ error: null }); },
      in(col, vals) { calls.push({ table, kind: "in", ids: vals, v: q.v }); return Promise.resolve({ error: null }); },
    };
    return q;
  },
};
const p = require.resolve("../db/supabase");
require.cache[p] = { id: p, filename: p, loaded: true, exports: fake };
const { touchLastSeen, flushLastSeen } = require("../lib/presenceTouch");
const { lastSeenByUserId } = require("../runtime/sharedState");

(async () => {
  for (const id of ["u1", "u2", "u3"]) await touchLastSeen(id);
  assert.strictEqual(calls.length, 0, "throttled touches are queued, not written one by one");
  assert.ok(lastSeenByUserId.get("u2"), "memory is updated at once");
  await touchLastSeen("u1"); // inside the 5 min window: not queued twice
  const n = await flushLastSeen();
  assert.strictEqual(n, 3);
  assert.strictEqual(calls.length, 1, "one statement for the batch");
  assert.deepStrictEqual(calls[0].ids.sort(), ["u1", "u2", "u3"]);
  assert.strictEqual(calls[0].kind, "in");
  assert.ok(calls[0].v.last_seen);

  await touchLastSeen("u4", { force: true });
  assert.strictEqual(calls.length, 2, "a forced touch writes at once");
  assert.deepStrictEqual(calls[1].ids, ["u4"]);
  assert.strictEqual(await flushLastSeen(), 0, "nothing left queued");

  // DB incident 29 Nov 2026: a deploy disconnects everybody at once. Disconnects ("urgent")
  // skip the throttle but share ONE statement, flushed within a few seconds.
  const { URGENT_FLUSH_MS, MIN_INTERVAL_MS } = require("../lib/presenceTouch");
  assert.ok(MIN_INTERVAL_MS >= 10 * 60_000, "a connected user is written at most every 10 min");
  const before = calls.length;
  for (const id of ["u1", "u2", "u3", "u5", "u6"]) await touchLastSeen(id, { urgent: true });
  assert.strictEqual(calls.length, before, "urgent touches are queued, not written one by one");
  await new Promise((r) => setTimeout(r, URGENT_FLUSH_MS + 200));
  assert.strictEqual(calls.length, before + 1, "one statement for every disconnect of the wave");
  assert.deepStrictEqual(calls[before].ids.sort(), ["u1", "u2", "u3", "u5", "u6"]);
  // Throttled again right after: a reconnecting socket does not write.
  await touchLastSeen("u5");
  assert.strictEqual(await flushLastSeen(), 0, "a touch right after a write stays in memory");
  console.log("presenceTouchBatch.unit: ok");
})().catch((e) => { console.error(e); process.exit(1); });
