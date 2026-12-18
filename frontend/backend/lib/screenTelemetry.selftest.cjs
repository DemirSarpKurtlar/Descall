"use strict";
// node lib/screenTelemetry.selftest.cjs — screen:telemetry whitelist, notable starts,
// error_logs rows (grouped, throttled, old schema fallback), the socket handler.
const assert = require("assert");
const st = require("./screenTelemetry");

(async () => {
  // Whitelist: ids, names and window titles never reach the log line.
  const clean = st.sanitizeScreenTelemetry({
    kind: "server",
    platform: "tauri",
    result: "timeout",
    phase: "capture",
    lane: "L2",
    totalMs: 12001.6,
    pickMs: -50,
    userId: "8129c1b4-5daf-4d34-a42c-a7faa120c3f1",
    channelId: "c1",
    sourceName: "Gizli Proje - Word",
    errName: "Not Readable",
    retry: true,
  });
  assert.deepStrictEqual(Object.keys(clean).sort(), ["kind", "lane", "phase", "pickMs", "platform", "result", "retry", "totalMs"].sort());
  assert.strictEqual(clean.totalMs, 12002);
  assert.strictEqual(clean.pickMs, -1, "clamped");
  assert.strictEqual(clean.lane, "l2");
  assert.strictEqual(st.sanitizeScreenTelemetry({ foo: 1 }), null);
  assert.strictEqual(st.sanitizeScreenTelemetry("x"), null);

  // Notable: failed or slow; cancels and fast starts are not.
  assert.ok(st.isNotable({ result: "timeout" }));
  assert.ok(st.isNotable({ result: "failed" }));
  assert.ok(st.isNotable({ result: "ok", totalMs: 4500 }));
  assert.ok(!st.isNotable({ result: "ok", totalMs: 1200 }));
  assert.ok(!st.isNotable({ result: "cancel", totalMs: 30000 }));

  assert.strictEqual(
    st.message({ result: "timeout", budgetMs: 12000, phase: "capture", kind: "server", mode: "mesh", platform: "tauri", lane: "l2" }),
    "Screen share start timed out (12 s) in capture: Server voice mesh on tauri, lane l2"
  );
  assert.strictEqual(st.message({ result: "ok", kind: "dm", platform: "web" }), "Screen share start slow (> 4 s): DM call on web");
  assert.strictEqual(st.errorPlatform({ platform: "electron" }), "windows-app");

  // error_logs rows: grouped by shape, throttled, old schema fallback.
  const inserts = [];
  let failFirst = true;
  const db = {
    from(table) {
      assert.strictEqual(table, "error_logs");
      return {
        insert(row) {
          inserts.push(row);
          const res = failFirst && "fingerprint" in row ? { error: { message: "column fingerprint does not exist" } } : { data: [{ id: 1 }] };
          return { select: async () => res };
        },
      };
    },
  };
  let t = 1_000_000;
  const rec = st.createScreenTelemetryRecorder({ getDb: () => db, now: () => t, log: { warn() {} } });
  const timeout = { kind: "server", platform: "tauri", result: "timeout", phase: "capture", totalMs: 12000, budgetMs: 12000 };
  assert.strictEqual(await rec.record(timeout), true);
  assert.strictEqual(inserts.length, 2, "fingerprint insert failed, plain insert used");
  const row = inserts[1];
  assert.strictEqual(row.severity, "warning");
  assert.strictEqual(row.source, "call");
  assert.strictEqual(row.user_id, "system");
  assert.ok(!/8129c1b4/.test(row.stack));
  assert.strictEqual(JSON.parse(row.stack).totalMs, 12000);
  assert.strictEqual(await rec.record(timeout), false, "same shape within a minute: throttled");
  t += st.THROTTLE_MS + 1;
  failFirst = false;
  assert.strictEqual(await rec.record(timeout), true);
  assert.strictEqual(inserts.at(-1).fingerprint !== undefined, true, "new schema: fingerprint + platform");
  assert.strictEqual(inserts.at(-1).platform, "windows-app");
  assert.strictEqual(await rec.record({ result: "ok", totalMs: 900 }), false, "fast start: no row");
  assert.strictEqual(await rec.record({ result: "ok", totalMs: 6000, kind: "group", platform: "web" }), true);
  assert.strictEqual(inserts.at(-1).severity, "info");
  const throws = st.createScreenTelemetryRecorder({ getDb: () => { throw new Error("db down"); }, now: () => t, log: { warn() {} } });
  assert.strictEqual(await throws.record({ result: "failed", kind: "dm" }), false, "never throws");

  // Socket handler: logs one line, records notable ones, caps per socket.
  const lines = [];
  const recorded = [];
  const out = st.handleScreenTelemetry({ kind: "server", result: "failed", userId: "x" }, { count: 1, log: { log: (...a) => lines.push(a.join(" ")) }, record: async (s) => recorded.push(s) });
  assert.deepStrictEqual(out, { kind: "server", result: "failed" });
  assert.ok(/^\[ScreenTelemetry\] \{"kind":"server","result":"failed"\}$/.test(lines[0]), lines[0]);
  assert.strictEqual(recorded.length, 1);
  assert.strictEqual(st.handleScreenTelemetry({ kind: "server", result: "ok", totalMs: 100 }, { count: 2, log: { log() {} }, record: async (s) => recorded.push(s) }).result, "ok");
  assert.strictEqual(recorded.length, 1, "fast ok: log only");
  assert.strictEqual(st.handleScreenTelemetry({ kind: "server" }, { count: st.MAX_PER_SOCKET + 1, log: { log() {} } }), null, "capped per socket");

  // Wired in the socket handlers next to call:telemetry.
  const handlers = require("fs").readFileSync(require("path").join(__dirname, "..", "socket", "handlers.js"), "utf8");
  assert.match(handlers, /socket\.on\("screen:telemetry",[\s\S]{0,300}handleScreenTelemetry\(summary, \{ count: screenTelemetryCount \}\)/);

  console.log("screenTelemetry.selftest: ok");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
