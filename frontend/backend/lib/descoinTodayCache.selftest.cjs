"use strict";
const assert = require("assert");
const { createTodayCache } = require("./descoinTodayCache");

(async () => {
  const DAY = Date.UTC(2026, 11, 5);
  let clock = DAY + 10 * 3600_000;
  let loads = 0;
  const db = [
    { amount: 3, reason: "message_activity", created_at: new Date(DAY + 9.5 * 3600_000).toISOString() },
    { amount: 5, reason: "voice_activity", created_at: new Date(DAY + 9.9 * 3600_000).toISOString() },
  ];
  const cache = createTodayCache({
    now: () => clock,
    ttlMs: 60_000,
    load: async () => {
      loads += 1;
      return db.slice();
    },
  });
  const all = () => true;
  const msg = (r) => r === "message_activity";

  assert.strictEqual(await cache.sumSince("u1", new Date(DAY).toISOString(), all), 8);
  assert.strictEqual(await cache.sumSince("u1", new Date(DAY).toISOString(), msg), 3);
  assert.strictEqual(await cache.sumSince("u1", new Date(DAY + 9.8 * 3600_000).toISOString(), all), 5);
  assert.strictEqual(loads, 1, "served from memory inside the TTL");

  cache.note("u1", 2, "message_activity");
  assert.strictEqual(await cache.sumSince("u1", new Date(DAY).toISOString(), msg), 5, "local credit counted at once");

  assert.strictEqual(await cache.sumSince("u1", new Date(DAY - 1800_000).toISOString(), all), null, "window before midnight falls back");

  clock += 61_000;
  db.push({ amount: 4, reason: "message_activity", created_at: new Date(clock - 1000).toISOString() });
  assert.strictEqual(await cache.sumSince("u1", new Date(DAY).toISOString(), msg), 7, "reload after TTL sees other nodes");
  assert.strictEqual(loads, 2);

  // single flight
  loads = 0;
  await Promise.all([cache.sumSince("u2", new Date(DAY).toISOString(), all), cache.sumSince("u2", new Date(DAY).toISOString(), all)]);
  assert.strictEqual(loads, 1);

  // new UTC day drops yesterday's rows
  clock = DAY + 86_400_000 + 1000;
  loads = 0;
  db.length = 0;
  assert.strictEqual(await cache.sumSince("u1", new Date(DAY + 86_400_000).toISOString(), all), 0);
  assert.strictEqual(loads, 1);

  console.log("descoinTodayCache selftest ok");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
