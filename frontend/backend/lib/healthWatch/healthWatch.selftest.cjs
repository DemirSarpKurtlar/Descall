"use strict";
/* Sağlık bildirimleri: node lib/healthWatch/healthWatch.selftest.cjs */
const assert = require("assert");
const M = require("./model");
const W = require("./index");

const MIN = 60 * 1000;
const T0 = Date.UTC(2026, 11, 12, 9, 0, 0); // 12:00 Istanbul, a slot start

/* ---- observe(): down after N failures in a row, up after 2 successes ---- */
{
  const s = M.createState();
  assert.strictEqual(M.observe(s, "database", false, T0), null);
  assert.strictEqual(M.observe(s, "database", false, T0 + MIN), null);
  const down = M.observe(s, "database", false, T0 + 2 * MIN);
  assert.deepStrictEqual(down, { kind: "platformDown", part: "database", minutes: 2 });
  assert.strictEqual(M.observe(s, "database", false, T0 + 3 * MIN), null, "one alert per outage");
  assert.strictEqual(M.observe(s, "database", true, T0 + 4 * MIN), null, "one success is not enough");
  const up = M.observe(s, "database", true, T0 + 5 * MIN);
  assert.deepStrictEqual(up, { kind: "platformRecovered", part: "database", minutes: 5 });
  // A blip (2 failures) never pages.
  M.observe(s, "database", false, T0 + 6 * MIN);
  M.observe(s, "database", false, T0 + 7 * MIN);
  assert.strictEqual(M.observe(s, "database", true, T0 + 8 * MIN), null);
  assert.strictEqual(M.isDown(s, "database"), false);
  // The site goes down after 2 failures.
  assert.strictEqual(M.observe(s, "site", false, T0), null);
  assert.strictEqual(M.observe(s, "site", false, T0 + 2 * MIN).kind, "platformDown");
  assert.strictEqual(M.observe(s, "nope", false, T0), null);
}

/* ---- 3-hour Istanbul slots ---- */
{
  assert.strictEqual(M.slotStart(T0 + 5 * MIN), T0);
  assert.strictEqual(M.slotStart(T0 - MIN), T0 - 3 * 60 * MIN);
  // 00:00 Istanbul = 21:00 UTC the day before.
  assert.strictEqual(new Date(M.slotStart(Date.UTC(2026, 11, 12, 21, 30))).toISOString(), "2026-12-12T21:00:00.000Z");
  assert.strictEqual(M.digestSlot(T0 + MIN, null), T0);
  assert.strictEqual(M.digestSlot(T0 + MIN, T0), null, "once per slot");
  assert.strictEqual(M.digestSlot(T0 + 30 * MIN, null), null, "not late");
  assert.strictEqual(M.digestSlot(T0 + 3 * 60 * MIN + MIN, T0), T0 + 3 * 60 * MIN);
}

/* ---- summarize() ---- */
{
  const ok = M.summarize({ dbKnown: true, dbMs: 40, siteOk: true, siteMs: 300, down: {}, staleNodes: 0, serverLevel: "ok", errors: 3, online: 120 });
  assert.deepStrictEqual(ok, { vars: { state: "ok", db: "ok", server: "ok", site: "ok", errors: 3, online: 120 }, severity: "info" });
  const slow = M.summarize({ dbKnown: true, dbMs: 1200, siteOk: true, siteMs: 300, down: {} });
  assert.strictEqual(slow.vars.db, "slow");
  assert.strictEqual(slow.severity, "warning");
  assert.strictEqual(M.summarize({ dbKnown: true, dbMs: 40, breakerOpen: true }).vars.db, "busy");
  assert.strictEqual(M.summarize({ dbKnown: true, dbMs: null }).vars.db, "slow", "one missed probe");
  const dead = M.summarize({ dbKnown: true, dbMs: null, siteOk: true, down: { database: true } });
  assert.strictEqual(dead.vars.db, "down");
  assert.strictEqual(dead.severity, "critical");
  assert.strictEqual(M.summarize({ dbKnown: true, dbMs: 40, siteOk: false }).vars.site, "down");
  assert.strictEqual(M.summarize({ dbKnown: true, dbMs: 40, staleNodes: 1 }).vars.server, "down");
  assert.strictEqual(M.summarize({ dbKnown: true, dbMs: 40, serverLevel: "bad" }).vars.server, "busy");
  assert.strictEqual(M.summarize({ dbKnown: true, dbMs: 40, errors: 250 }).vars.state, "warn");
  // Nothing measured yet: not a false alarm.
  assert.strictEqual(M.summarize({}).vars.state, "ok");
}

/* ---- tick(): probes -> alerts, digest once per slot ---- */
(async () => {
  let at = T0;
  const sent = [];
  let dbUp = false;
  W.__setForTests({
    now: () => at,
    isLeader: () => true,
    notify: { emit: (kind, payload) => sent.push({ kind, payload }) },
    probeDatabase: async () => (dbUp ? { ok: true, ms: 30 } : { ok: false, ms: null }),
    probeApi: async () => ({ ok: true, ms: 80 }),
    probeSite: async () => ({ ok: true, ms: 200 }),
    probeStorage: async () => ({ ok: true, ms: 90 }),
    clusterSummary: async () => ({ breakerOpen: 0, staleNodes: 0, level: "ok", sockets: 57 }),
    errorsLastHour: async () => 4,
  });
  // 12:00: the slot digest goes out (one failed probe is not an outage yet: "slow").
  await W.tick();
  let digest = sent.find((e) => e.kind === "healthDigest");
  assert.ok(digest, "digest at the slot start");
  assert.strictEqual(digest.payload.vars.db, "slow");
  assert.strictEqual(digest.payload.severity, "warning");
  assert.strictEqual(digest.payload.vars.online, 57);
  assert.strictEqual(digest.payload.vars.errors, 4);
  at += MIN;
  await W.tick();
  assert.strictEqual(sent.filter((e) => e.kind === "healthDigest").length, 1, "one digest per slot");
  at += MIN;
  await W.tick();
  const down = sent.find((e) => e.kind === "platformDown");
  assert.ok(down, "database down after 3 failed probes");
  assert.deepStrictEqual(down.payload, { vars: { part: "database", minutes: 2 }, dedupeKey: "database" });
  dbUp = true;
  at += MIN;
  await W.tick();
  at += MIN;
  await W.tick();
  const up = sent.find((e) => e.kind === "platformRecovered");
  assert.ok(up, "recovered after 2 good probes");
  assert.strictEqual(up.payload.vars.part, "database");
  // Next slot: all well -> info.
  at = T0 + 3 * 60 * MIN + 30 * 1000;
  await W.tick();
  digest = sent.filter((e) => e.kind === "healthDigest").pop();
  assert.deepStrictEqual(digest.payload.vars, { state: "ok", db: "ok", server: "ok", site: "ok", errors: 4, online: 57 });
  assert.strictEqual(digest.payload.severity, "info");
  // Not the leader: nothing.
  const before = sent.length;
  W.__setForTests({ now: () => at, isLeader: () => false, notify: { emit: () => sent.push(1) } });
  assert.deepStrictEqual(await W.tick(), { skipped: true });
  assert.strictEqual(sent.length, before);
  // URLs.
  assert.strictEqual(W.apiBase({ PUBLIC_API_URL: "https://api.example.com/" }), "https://api.example.com");
  assert.strictEqual(W.siteUrl({}), "https://descall.com/");
  assert.strictEqual(W.enabled({ HEALTH_WATCH: "off" }), false);
  console.log("healthWatch.selftest: ok");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
