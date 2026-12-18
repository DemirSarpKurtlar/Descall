// Screen share start: 12 s budget from the pick, late capture stopped, card states,
// Tekrar dene, telemetry whitelist (same as backend/lib/screenTelemetry.js).
// Run: node src/lib/screenShareStart.selftest.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import {
  SCREEN_START_BUDGET_MS,
  SCREEN_TELEMETRY_BOOL_FIELDS,
  SCREEN_TELEMETRY_NUMBER_FIELDS,
  SCREEN_TELEMETRY_STRING_FIELDS,
  _resetScreenStartForTests,
  beginScreenStart,
  classifyScreenStartError,
  dismissScreenStart,
  getScreenStartState,
  retryScreenStart,
  sanitizeScreenTelemetry,
  subscribeScreenStart,
} from "./screenShareStart.js";

const require = createRequire(import.meta.url);
const backend = require("../../backend/lib/screenTelemetry.js");

assert.equal(SCREEN_START_BUDGET_MS, 12_000, "owner pick: 12 s");

// Same whitelist on both sides.
assert.deepEqual([...backend.NUMBER_FIELDS], [...SCREEN_TELEMETRY_NUMBER_FIELDS]);
assert.deepEqual([...backend.STRING_FIELDS], [...SCREEN_TELEMETRY_STRING_FIELDS]);
assert.deepEqual([...backend.BOOL_FIELDS], [...SCREEN_TELEMETRY_BOOL_FIELDS]);
const sample = { kind: "server", platform: "tauri", result: "timeout", lane: "L2", totalMs: 12000.4, userId: "u_123", sourceName: "Secret.docx - Word", errName: "NotReadableError", retry: true };
assert.deepEqual(sanitizeScreenTelemetry(sample), backend.sanitizeScreenTelemetry(sample));
const clean = sanitizeScreenTelemetry(sample);
assert.equal(clean.userId, undefined, "no ids");
assert.equal(clean.sourceName, undefined, "no window titles");
assert.equal(clean.lane, "l2");
assert.equal(clean.totalMs, 12000);
assert.equal(sanitizeScreenTelemetry({ kind: "Ali Veli 42" }), null, "free text is dropped");

assert.equal(classifyScreenStartError(Object.assign(new Error("x"), { name: "AbortError" })), "cancel");
assert.equal(classifyScreenStartError(Object.assign(new Error("x"), { name: "NotAllowedError" })), "cancel");
assert.equal(classifyScreenStartError(Object.assign(new Error("x"), { name: "NotReadableError", code: "SCREEN_SHARE_TIMEOUT" })), "timeout");
assert.equal(classifyScreenStartError(Object.assign(new Error("x"), { name: "NotReadableError" })), "notreadable");
assert.equal(classifyScreenStartError(Object.assign(new Error("x"), { code: "SCREEN_SHARE_UNSUPPORTED" })), "unsupported");
assert.equal(classifyScreenStartError(new Error("boom")), "failed");

function fakeClock() {
  let t = 0;
  let seq = 0;
  const timers = new Map();
  return {
    now: () => t,
    setTimer: (fn, ms) => { const id = ++seq; timers.set(id, { at: t + ms, fn }); return id; },
    clearTimer: (id) => timers.delete(id),
    async advance(ms) {
      const end = t + ms;
      for (;;) {
        await new Promise((r) => setImmediate(r));
        let next = null;
        for (const [id, x] of timers) if (x.at <= end && (!next || x.at < next[1].at)) next = [id, x];
        if (!next) break;
        timers.delete(next[0]);
        t = next[1].at;
        next[1].fn();
      }
      t = end;
      await new Promise((r) => setImmediate(r));
    },
  };
}
const deferred = () => { let resolve; let reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

// 1. Choosing a window is never timed; after the pick a capture that hangs fails at 12 s,
//    the card offers Tekrar dene, and the capture that lands later is stopped.
{
  _resetScreenStartForTests();
  const clock = fakeClock();
  const sent = [];
  const seen = [];
  subscribeScreenStart((s) => seen.push(s.phase));
  let retried = null;
  const run = beginScreenStart({ kind: "server", retry: (o) => { retried = o; }, emit: (s) => sent.push(s), platform: () => "tauri", nativeShare: () => ({ lane: "L1", lastStart: { ms: 11000, attempts: 1 } }), ...clock });
  const capture = deferred();
  let stopped = null;
  const p = run.race(capture.promise, (stream) => { stopped = stream; });
  let err = null;
  p.catch((e) => { err = e; });
  await clock.advance(60_000); // the user is still choosing in the picker
  assert.equal(err, null, "the picker is the user's time");
  assert.equal(getScreenStartState().phase, "idle", "no card while the picker is open");
  run.picked();
  assert.equal(getScreenStartState().phase, "preparing");
  assert.equal(getScreenStartState().step, "capture");
  await clock.advance(11_999);
  assert.equal(err, null);
  await clock.advance(2);
  assert.ok(err, "12 s after the pick");
  assert.equal(err.code, "SCREEN_SHARE_TIMEOUT");
  assert.equal(run.fail(err), "timeout");
  const st = getScreenStartState();
  assert.equal(st.phase, "failed");
  assert.equal(st.reason, "timeout");
  capture.resolve("late-stream");
  await clock.advance(1);
  assert.equal(stopped, "late-stream", "a capture that lands after the budget is stopped");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].result, "timeout");
  assert.equal(sent[0].kind, "server");
  assert.equal(sent[0].platform, "tauri");
  assert.equal(sent[0].lane, "l1");
  assert.equal(sent[0].nativeAttempts, 1);
  assert.equal(sent[0].pickMs, 60_000, "time in the picker is measured separately");
  assert.equal(sent[0].totalMs, 12_001, "budgeted part only");
  assert.equal(sent[0].phase, "capture");
  // Tekrar dene runs the start again (flagged as a retry) and closes the card.
  assert.equal(retryScreenStart(st.id), true);
  assert.deepEqual(retried, { retry: true });
  assert.equal(getScreenStartState().phase, "idle");
  assert.ok(seen.includes("preparing") && seen.includes("failed"));
  // A race after the budget rejects at once and stops what it gets.
  let late2 = null;
  await assert.rejects(run.race(Promise.resolve("x"), (v) => { late2 = v; }), /did not start/);
  await clock.advance(1);
  assert.equal(late2, "x");
}

// 2. Web: getDisplayMedia (browser picker) is not timed; the budget starts at the stream;
//    a normal start ends idle with an "ok" summary and phase timings.
{
  _resetScreenStartForTests();
  const clock = fakeClock();
  const sent = [];
  const run = beginScreenStart({ kind: "group", emit: (s) => sent.push(s), platform: () => "web", nativeShare: () => null, ...clock });
  const gdm = deferred();
  const p = run.race(gdm.promise);
  await clock.advance(30_000);
  gdm.resolve("stream");
  assert.equal(await p, "stream");
  run.captured();
  assert.equal(getScreenStartState().phase, "preparing");
  assert.equal(getScreenStartState().step, "prepare");
  await clock.advance(300);
  run.publishing();
  assert.equal(getScreenStartState().phase, "publishing");
  await clock.advance(13_000); // publishing is measured, never cut
  run.done({ peers: 3, mode: "mesh" });
  assert.equal(getScreenStartState().phase, "idle");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].result, "ok");
  assert.equal(sent[0].prepMs, 300);
  assert.equal(sent[0].publishMs, 13_000);
  assert.equal(sent[0].peers, 3);
  assert.equal(sent[0].mode, "mesh");
  assert.equal(sent[0].pickMs, undefined, "no glass picker on the web");
}

// 3. Cancel: no card, no telemetry (unless the budget had started); Kapat closes the card.
{
  _resetScreenStartForTests();
  const clock = fakeClock();
  const sent = [];
  const run = beginScreenStart({ emit: (s) => sent.push(s), ...clock });
  assert.equal(run.fail(Object.assign(new Error("x"), { name: "AbortError" })), "cancel");
  assert.equal(getScreenStartState().phase, "idle");
  assert.equal(sent.length, 0);
  const run2 = beginScreenStart({ emit: (s) => sent.push(s), retry: () => {}, ...clock });
  run2.picked();
  run2.fail(Object.assign(new Error("helper exited"), { name: "NotReadableError" }));
  assert.equal(getScreenStartState().reason, "notreadable");
  assert.equal(sent.at(-1).errName, "notreadableerror");
  dismissScreenStart(getScreenStartState().id);
  assert.equal(getScreenStartState().phase, "idle");
  assert.equal(retryScreenStart(), false, "nothing to retry");
}

// 4. A newer start owns the card: an older start finishing does not clear it.
{
  _resetScreenStartForTests();
  const clock = fakeClock();
  const a = beginScreenStart({ ...clock });
  a.picked();
  const b = beginScreenStart({ ...clock });
  b.picked();
  a.done();
  assert.equal(getScreenStartState().id, b.id, "the older start leaves the newer card alone");
  b.done();
  assert.equal(getScreenStartState().phase, "idle");
}

_resetScreenStartForTests();
console.log("screenShareStart.selftest: ok");
