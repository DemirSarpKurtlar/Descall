"use strict";
// node backend/lib/callQuality/callQuality.selftest.cjs
// Ses kalitesi: telemetry summaries -> hourly counters -> admin report, the
// once-a-minute flush (breaker, errors, missing migration) and the admin route.
const assert = require("assert");
const model = require("./model");
const { createCallQualityStore, isMissing } = require("./index");

const H = 3600e3;
const T0 = Date.parse("2026-12-05T10:20:00Z");

// --- small rules ---
assert.equal(model.normPlatform("ios-app"), "ios");
assert.equal(model.normPlatform("android-app"), "android");
assert.equal(model.normPlatform("electron"), "electron");
assert.equal(model.normPlatform("tauri"), "tauri");
assert.equal(model.normPlatform("web"), "web");
assert.equal(model.normPlatform("chrome"), "other");
assert.equal(model.normPlatform(undefined), "other");
assert.equal(model.hourKey(T0), "2026-12-05T10:00:00Z");
assert.equal(model.istanbulDay(Date.parse("2026-12-05T21:30:00Z")), "2026-12-06", "00:30 in Istanbul is the next day");
assert.deepEqual(model.RANGES, [1, 7, 30]);
assert.equal(model.rangeOf("30"), 30);
assert.equal(model.rangeOf("90"), 7, "unknown range falls back to 7 days");
const good = model.mosEstimate(40, 0);
const bad = model.mosEstimate(600, 5);
assert.ok(good >= 4.3 && good <= 4.5, `low RTT, no loss is a good call (${good})`);
assert.ok(bad < 3.2 && bad >= 1, `high RTT with loss is poor (${bad})`);
assert.ok(model.mosEstimate(200, 2) < model.mosEstimate(200, 0), "loss lowers the score");
assert.equal(model.mosEstimate(null), null);
assert.equal(model.mosEstimate(-5), null);

// --- one summary -> one delta ---
assert.equal(model.deltaOf({ kind: "voice_health", result: "ok" }, T0), null, "voice health pings are not call quality facts");
assert.equal(model.deltaOf(null, T0), null);
{
  const { key, delta } = model.deltaOf({ kind: "server", platform: "web", result: "link-failed", linkFail: "no-relay", localRelay: 0 }, T0);
  assert.deepEqual(key, { hour: "2026-12-05T10:00:00Z", kind: "server", platform: "web" });
  assert.equal(delta.link_failed, 1);
  assert.equal(delta.sessions, undefined, "a failed link is not a session");
  assert.deepEqual(delta.maps.link_fail, { "no-relay": 1 });
  assert.deepEqual(model.deltaOf({ kind: "dm", result: "link-failed", linkFail: "weird-new-reason" }, T0).delta.maps.link_fail, { other: 1 }, "unknown reasons are 'other'");
}
{
  // DM: answered, ICE connected, media verified.
  const ok = model.deltaOf({ kind: "dm", platform: "electron", result: "done", answerRecv: 800, ice: 1100, pair: "relay/host" }, T0).delta;
  assert.equal(ok.sessions, 1);
  assert.equal(ok.setup_ok, 1);
  assert.equal(ok.link_attempts, 1);
  assert.equal(ok.link_ok, 1);
  assert.equal(ok.pair_known, 1);
  assert.equal(ok.pair_relay, 1);
  // DM: answered but ICE never connected (timeout) = setup failure + failed link.
  const fail = model.deltaOf({ kind: "dm", platform: "web", result: "timeout", answerSent: 500 }, T0).delta;
  assert.equal(fail.setup_failed, 1);
  assert.equal(fail.link_attempts, 1);
  assert.equal(fail.link_ok, undefined);
  // DM: cancelled before anyone answered: a session, not a link.
  const cancelled = model.deltaOf({ kind: "dm", platform: "web", result: "ended" }, T0).delta;
  assert.equal(cancelled.sessions, 1);
  assert.equal(cancelled.link_attempts, undefined);
  assert.equal(cancelled.setup_failed, undefined);
  // Native engine failure.
  assert.equal(model.deltaOf({ kind: "dm", path: "native", result: "no-audio", iceConnected: 900 }, T0).delta.setup_failed, 1);
  // A "?/?" pair says nothing.
  assert.equal(model.deltaOf({ kind: "dm", result: "done", pair: "?/?" }, T0).delta.pair_known, undefined);
}
{
  // Server voice session that dropped, with link health and audio numbers.
  const d = model.deltaOf({
    kind: "server", platform: "tauri", result: "dropped", dropReason: "disconnected",
    peers: 4, peersAudio: 6, sessionS: 900, sockDrops: 1, pcFailed: 2, iceRestarts: 3, rebuilds: 1,
    nsEngine: "gtcrn", nsUnderruns: 5, rttMs: 120, lossPm: 20,
  }, T0).delta;
  assert.equal(d.link_attempts, 4);
  assert.equal(d.link_ok, 4, "peersAudio never exceeds peers");
  assert.equal(d.talk_seconds, 900);
  assert.equal(d.sock_drops, 1);
  assert.equal(d.pc_failed, 2);
  assert.equal(d.ice_restarts, 3);
  assert.equal(d.rebuilds, 1);
  assert.equal(d.ns_sessions, 1);
  assert.equal(d.ns_underruns, 5);
  assert.equal(d.ns_bad_sessions, 1, "4+ underruns = a struggling session");
  assert.deepEqual(d.maps.drop_reasons, { disconnected: 1 });
  assert.deepEqual(d.maps.results, { dropped: 1 });
  assert.equal(d.mos_n, 1);
  assert.ok(d.mos_sum > 3.5);
  // A stuck timer is capped at 12 h.
  assert.equal(model.deltaOf({ kind: "server", result: "ended", sessionS: 600000 }, T0).delta.talk_seconds, 12 * 3600);
  // Kicked / moved are listed under results, never as drops.
  const kicked = model.deltaOf({ kind: "server", result: "kicked", dropReason: "moderator" }, T0).delta;
  assert.equal(kicked.maps.drop_reasons, undefined);
  assert.deepEqual(kicked.maps.results, { kicked: 1 });
  // Group join that failed.
  const g = model.deltaOf({ kind: "group", platform: "android-app", result: "mic-error" }, T0).delta;
  assert.equal(g.setup_failed, 1);
  assert.deepEqual(model.deltaOf({ kind: "group", result: "exploded" }, T0).delta.maps.results, { other: 1 });
  assert.equal(model.deltaOf({ kind: "server", result: "ended", nsEngine: "raw-fallback" }, T0).delta.ns_bad_sessions, 1);
  assert.equal(model.deltaOf({ kind: "server", result: "ended", nsEngine: "rnnoise", nsEngineReason: "overload" }, T0).delta.ns_bad_sessions, 1);
  // Dec 2026: an in-place step-down (dead / crashed worklet, swallowed speech) is a struggle too.
  for (const why of ["dead", "processor-error", "silent"]) {
    assert.equal(model.deltaOf({ kind: "server", result: "ended", nsEngine: "rnnoise", nsEngineReason: why }, T0).delta.ns_bad_sessions, 1, why);
  }
  assert.equal(model.deltaOf({ kind: "server", result: "ended", nsEngine: "gtcrn", nsEngineReason: "default" }, T0).delta.ns_bad_sessions, undefined);
}

// --- aggregator ---
{
  let t = T0;
  const agg = model.createAggregator({ now: () => t, maxRows: 3 });
  assert.equal(agg.add({ kind: "server", platform: "web", result: "ended", peers: 2, peersAudio: 2, sessionS: 60 }), true);
  assert.equal(agg.add({ kind: "server", platform: "web", result: "ended", peers: 1, peersAudio: 0, sessionS: 30 }), true);
  assert.equal(agg.add({ kind: "voice_health" }), false);
  assert.equal(agg.add("garbage"), false, "never throws");
  assert.equal(agg.size(), 1, "same hour, kind and platform share a row");
  t += H;
  agg.add({ kind: "server", platform: "web", result: "ended" });
  agg.add({ kind: "dm", platform: "ios-app", result: "done" });
  assert.equal(agg.add({ kind: "group", platform: "web", result: "ended" }), false, "maxRows bounds memory");
  const rows = agg.drain();
  assert.equal(rows.length, 3);
  assert.equal(agg.size(), 0, "drain empties");
  const first = rows.find((r) => r.hour === "2026-12-05T10:00:00Z");
  assert.equal(first.sessions, 2);
  assert.equal(first.link_attempts, 3);
  assert.equal(first.link_ok, 2);
  assert.equal(first.talk_seconds, 90);
  assert.deepEqual(first.results, { ended: 2 });
  for (const c of model.COUNTERS) assert.equal(typeof first[c], "number", `column ${c} present`);
  for (const m of model.MAPS) assert.equal(typeof first[m], "object", `map ${m} present`);
  agg.restore(rows);
  agg.restore([{ hour: "x", kind: "nope", platform: "web" }]);
  assert.equal(agg.size(), 3, "restore puts rows back, skips invalid ones");
  agg.restore(rows);
  assert.equal(agg.drain().find((r) => r.hour === "2026-12-05T10:00:00Z").sessions, 4, "restored rows add up");
}
{
  // Token maps are capped so one row stays small.
  const agg = model.createAggregator({ now: () => T0 });
  for (let i = 0; i < model.MAX_MAP_KEYS + 10; i += 1) {
    agg.add({ kind: "server", platform: "web", result: "dropped", dropReason: `reason-${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}` });
  }
  const row = agg.drain()[0];
  assert.ok(Object.keys(row.drop_reasons).length <= model.MAX_MAP_KEYS + 1);
  assert.ok(row.drop_reasons.other >= 10, "overflow lands in 'other'");
  assert.equal(Object.values(row.drop_reasons).reduce((a, b) => a + b, 0), model.MAX_MAP_KEYS + 10, "nothing lost");
}

// --- report ---
function rowsFor(summaries) {
  const out = [];
  for (const [at, s] of summaries) {
    const agg = model.createAggregator({ now: () => at });
    agg.add(s);
    out.push(...agg.drain());
  }
  return out;
}
{
  const now = Date.parse("2026-12-05T12:30:00Z");
  const rows = rowsFor([
    // last 24 h
    [now - 1 * H, { kind: "server", platform: "electron", result: "ended", peers: 4, peersAudio: 4, sessionS: 3600, pair: "host/host" }],
    [now - 2 * H, { kind: "server", platform: "electron", result: "dropped", dropReason: "disconnected", peers: 2, peersAudio: 1, sessionS: 3600, pair: "relay/host", rttMs: 60, lossPm: 0 }],
    [now - 2 * H, { kind: "server", platform: "electron", result: "link-failed", linkFail: "no-relay" }],
    [now - 3 * H, { kind: "dm", platform: "ios-app", result: "done", answerRecv: 1, ice: 2, pair: "srflx/srflx" }],
    [now - 3 * H, { kind: "dm", platform: "web", result: "timeout", answerSent: 1 }],
    [now - 4 * H, { kind: "group", platform: "web", result: "ended", peers: 2, peersAudio: 2, sessionS: 1800 }],
    [now - 5 * H, { kind: "group", platform: "web", result: "link-failed", linkFail: "answer-timeout" }],
    [now - 5 * H, { kind: "group", platform: "web", result: "link-failed", linkFail: "no-relay" }],
    // the 24 h before
    [now - 30 * H, { kind: "server", platform: "electron", result: "ended", peers: 2, peersAudio: 2, sessionS: 7200 }],
    [now - 30 * H, { kind: "server", platform: "web", result: "dropped", dropReason: "livekit_lost", peers: 2, peersAudio: 2, sessionS: 3600 }],
    // older than 7 days
    [now - 9 * 24 * H, { kind: "server", platform: "web", result: "dropped", dropReason: "old", peers: 2, peersAudio: 0, sessionS: 60 }],
  ]);
  const day = model.buildReport(rows, { days: 1, nowMs: now });
  assert.equal(day.ready, true);
  assert.equal(day.kpis.sessions, 5);
  assert.equal(day.kpis.linkAttempts, 4 + 2 + 1 + 1 + 2);
  assert.equal(day.kpis.linkOk, 4 + 1 + 1 + 0 + 2);
  assert.equal(day.kpis.linkSuccess, 80);
  assert.equal(day.kpis.linkFailed, 3);
  assert.equal(day.kpis.drops, 1);
  assert.equal(day.kpis.talkHours, 2.5);
  assert.equal(day.kpis.dropsPerHour, 0.4);
  assert.equal(day.kpis.relayShare, 33.3, "1 of 3 known pairs went over TURN");
  assert.equal(day.kpis.setupFailed, 1);
  assert.ok(day.kpis.mos > 4);
  assert.deepEqual(day.linkFail, [{ key: "no-relay", count: 2 }, { key: "answer-timeout", count: 1 }]);
  assert.deepEqual(day.dropReasons, [{ key: "disconnected", count: 1 }]);
  assert.deepEqual(day.topReasons[0], { type: "link", key: "no-relay", count: 2 });
  assert.equal(day.series.bucket, "hour");
  assert.equal(day.series.points.length, 24);
  assert.equal(day.series.points.at(-1).label, "2026-12-05T12:00:00Z", "the current hour is the last column");
  assert.equal(day.series.points.reduce((n, p) => n + p.sessions, 0), 5, "every session lands in a column");
  assert.deepEqual(day.byPlatform.map((p) => p.key), ["web", "electron", "ios"], "fixed platform order, empty ones left out");
  assert.equal(day.byPlatform.find((p) => p.key === "web").topLinkFail, "answer-timeout");
  assert.deepEqual(day.byKind.map((p) => p.key), ["dm", "group", "server"]);
  assert.equal(day.byKind.find((k) => k.key === "server").dropsPerHour, 0.5);
  // Comparison: last 24 h vs the 24 h before.
  assert.equal(day.compare.current.sessions, 5);
  assert.equal(day.compare.previous.sessions, 2);
  assert.equal(day.compare.previous.dropsPerHour, 0.33);
  assert.equal(day.compare.delta.sessions, 3);
  assert.equal(day.compare.delta.dropsPerHour, 0.07);

  const week = model.buildReport(rows, { days: 7, nowMs: now });
  assert.equal(week.kpis.sessions, 7, "older than 7 days left out");
  assert.equal(week.series.bucket, "day");
  assert.equal(week.series.points.length, 7);
  assert.equal(week.series.points.at(-1).label, "2026-12-05");
  const month = model.buildReport(rows, { days: 30, nowMs: now });
  assert.equal(month.kpis.sessions, 8);
  assert.equal(month.series.points.length, 30);

  const empty = model.buildReport([], { days: 7, nowMs: now });
  assert.equal(empty.kpis.sessions, 0);
  assert.equal(empty.kpis.linkSuccess, null, "no attempts = no rate, not 0 %");
  assert.equal(empty.kpis.dropsPerHour, null);
  assert.equal(empty.kpis.mos, null);
  assert.equal(empty.compare.delta.linkSuccess, null);
  assert.deepEqual(empty.byPlatform, []);
  assert.ok(!JSON.stringify(day).match(/user|ip"|address/i), "report carries counts only");
}

// --- store: flush once a minute through one RPC ---
function fakeDb({ rpcError = null, selectPages = [[]], selectError = null } = {}) {
  const calls = { rpc: [], select: 0 };
  return {
    calls,
    rpc(fn, args) {
      calls.rpc.push({ fn, args });
      return Promise.resolve(rpcError ? { error: rpcError } : { data: args.p_rows.length, error: null });
    },
    from(table) {
      assert.equal(table, "call_quality_hourly");
      const q = {
        select() { return q; },
        gte() { return q; },
        order() { return q; },
        range() {
          const page = selectPages[calls.select] || [];
          calls.select += 1;
          return Promise.resolve(selectError ? { data: null, error: selectError } : { data: page, error: null });
        },
      };
      return q;
    },
  };
}
const quiet = { warn() {}, log() {} };

(async () => {
  {
    let t = T0;
    const db = fakeDb();
    const store = createCallQualityStore({ getDb: () => db, now: () => t, log: quiet, breakerOpen: () => false });
    assert.equal(await store.flush(), 0, "nothing buffered, nothing written");
    assert.equal(db.calls.rpc.length, 0);
    store.note({ kind: "server", platform: "web", result: "ended" });
    store.note({ kind: "server", platform: "web", result: "ended" });
    store.note({ kind: "dm", platform: "web", result: "done" });
    const [a, b] = await Promise.all([store.flush(), store.flush()]);
    assert.equal(a, 2);
    assert.equal(b, 2, "single flight");
    assert.equal(db.calls.rpc.length, 1, "one RPC per flush, never per event");
    assert.equal(db.calls.rpc[0].fn, "call_quality_add");
    assert.equal(db.calls.rpc[0].args.p_rows.length, 2);
    assert.equal(store.isReady(), true);
    assert.equal(store.pending(), 0);
  }
  {
    // Breaker open: skip, keep the counters for later.
    let open = true;
    const db = fakeDb();
    const store = createCallQualityStore({ getDb: () => db, log: quiet, breakerOpen: () => open });
    store.note({ kind: "group", platform: "web", result: "ended" });
    assert.equal(await store.flush(), 0);
    assert.equal(db.calls.rpc.length, 0, "no DB call while the breaker is open");
    assert.equal(store.pending(), 1);
    open = false;
    assert.equal(await store.flush(), 1);
  }
  {
    // A failed write puts the rows back.
    const db = fakeDb({ rpcError: { code: "57014", message: "statement timeout" } });
    const store = createCallQualityStore({ getDb: () => db, log: quiet, breakerOpen: () => false });
    store.note({ kind: "group", platform: "web", result: "ended" });
    assert.equal(await store.flush(), 0);
    assert.equal(store.pending(), 1, "kept for the next minute");
  }
  {
    // Before the migration: pause 10 minutes, drop what was buffered, report not ready.
    let t = T0;
    const db = fakeDb({ rpcError: { code: "PGRST202", message: "Could not find the function public.call_quality_add" } });
    const warns = [];
    const store = createCallQualityStore({ getDb: () => db, now: () => t, log: { warn: (...a) => warns.push(a.join(" ")) }, breakerOpen: () => false });
    store.note({ kind: "group", platform: "web", result: "ended" });
    await store.flush();
    assert.equal(store.isReady(), false);
    assert.equal(store.pending(), 0, "nothing piles up without the table");
    assert.equal(store.note({ kind: "group", platform: "web", result: "ended" }), false, "paused");
    await store.flush();
    assert.equal(warns.length, 1, "one warning");
    t += 11 * 60e3;
    assert.equal(store.note({ kind: "group", platform: "web", result: "ended" }), true, "tries again after the pause");
  }
  assert.ok(isMissing({ code: "42P01" }));
  assert.ok(isMissing({ code: "PGRST205" }));
  assert.ok(isMissing({ message: "relation \"public.call_quality_hourly\" does not exist" }));
  assert.ok(!isMissing({ code: "57014" }));
  {
    // load: pages past 1000 rows, ready:false before the migration.
    const page = Array.from({ length: 1000 }, () => ({ hour: "2026-12-05T10:00:00Z", kind: "dm", platform: "web", sessions: 1 }));
    const db = fakeDb({ selectPages: [page, page.slice(0, 5)] });
    const store = createCallQualityStore({ getDb: () => db, log: quiet });
    const got = await store.load({ sinceIso: "2026-12-01T00:00:00Z" });
    assert.equal(got.ready, true);
    assert.equal(got.rows.length, 1005);
    assert.equal(db.calls.select, 2);
    const missing = createCallQualityStore({ getDb: () => fakeDb({ selectError: { code: "42P01", message: "relation does not exist" } }), log: quiet });
    assert.deepEqual(await missing.load({ sinceIso: "2026-12-01T00:00:00Z" }), { ready: false, rows: [] });
    const broken = createCallQualityStore({ getDb: () => fakeDb({ selectError: { code: "57014", message: "timeout" } }), log: quiet });
    await assert.rejects(() => broken.load({ sinceIso: "2026-12-01T00:00:00Z" }));
  }

  // --- admin route (needs express; CI installs backend dependencies) ---
  let express = null;
  try {
    express = require("express");
  } catch {
    express = null;
  }
  if (express) {
    const callQuality = require("./index");
    const realStore = callQuality.store;
    let loads = 0;
    let ready = true;
    callQuality.store = () => ({
      load: async () => {
        loads += 1;
        return ready ? { ready: true, rows: rowsFor([[Date.now() - H, { kind: "server", platform: "web", result: "ended", peers: 2, peersAudio: 2, sessionS: 600 }]]) } : { ready: false, rows: [] };
      },
    });
    const router = require("../../routes/adminVoiceQuality");
    const app = express();
    app.use(router);
    const server = app.listen(0);
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const r1 = await fetch(`${base}/voice-quality?days=1`).then((r) => r.json());
      assert.equal(r1.ready, true);
      assert.equal(r1.days, 1);
      assert.equal(r1.kpis.sessions, 1);
      await fetch(`${base}/voice-quality?days=1`);
      assert.equal(loads, 1, "cached for 60 s");
      const r30 = await fetch(`${base}/voice-quality?days=30`).then((r) => r.json());
      assert.equal(r30.days, 30);
      assert.equal(loads, 2, "one cache entry per range");
      router._resetCache();
      ready = false;
      const nr = await fetch(`${base}/voice-quality?days=abc`).then((r) => r.json());
      assert.deepEqual([nr.ready, nr.days], [false, 7], "not ready before the migration; bad range = 7 days");
    } finally {
      server.close();
      callQuality.store = realStore;
    }
  } else {
    console.log("callQuality.selftest: route part skipped (express not installed)");
  }

  console.log("callQuality.selftest: ok");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
