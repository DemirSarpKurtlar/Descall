// Native screen-share start budget (Dec 2026, owner pick "12 s, then Tekrar dene"):
// native-screen-share.js runtime wiring against a fake Tauri bridge on a virtual clock.
//   - a start that never answers fails at the 11 s native budget (code SCREEN_SHARE_TIMEOUT),
//     once, and the start that lands later is stopped by its id (no orphan capture);
//   - a fast failure is retried once, a slow one is not (it was 2 tries of up to ~20 s);
//   - a new pick after a failure starts fresh (failedPick is not replayed);
//   - a retry while a start is still running waits for it (one start at a time).
// Run: node desktop/app/shim/native-share-start.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, "native-screen-share.js"), "utf8");

/** Virtual clock: timers run only when the test advances time. */
function makeClock() {
  let now = 1_000_000;
  let seq = 0;
  const timers = new Map();
  return {
    now: () => now,
    setTimeout(fn, ms = 0, ...args) {
      const id = ++seq;
      timers.set(id, { at: now + Math.max(0, Number(ms) || 0), fn, args });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    setInterval(fn, ms) {
      const id = ++seq;
      const run = () => { if (!timers.has(id)) return; timers.set(id, { at: now + ms, fn: run, args: [] }); fn(); };
      timers.set(id, { at: now + ms, fn: run, args: [] });
      return id;
    },
    clearInterval(id) { timers.delete(id); },
    async advance(ms) {
      const end = now + ms;
      for (;;) {
        await flush();
        let next = null;
        for (const [id, t] of timers) if (t.at <= end && (!next || t.at < next[1].at)) next = [id, t];
        if (!next) break;
        timers.delete(next[0]);
        now = next[1].at;
        next[1].fn(...next[1].args);
      }
      now = end;
      await flush();
    },
  };
}
const flush = async () => { for (let i = 0; i < 20; i += 1) await new Promise((r) => setImmediate(r)); };

/** Load the shim into a fresh context; `onStart(callIndex)` answers screen_share_start. */
function load(onStart) {
  const clock = makeClock();
  const calls = [];
  const invoke = (cmd, args) => {
    calls.push([cmd, args, clock.now()]);
    if (cmd === "screen_share_start") return onStart(calls.filter((c) => c[0] === "screen_share_start").length, clock);
    if (cmd === "screen_share_stop") return Promise.resolve();
    return Promise.resolve(null);
  };
  const webview = { addEventListener() {}, releaseBuffer() {} };
  const window = {
    __TAURI__: { core: { invoke } },
    chrome: { webview },
    VideoFrame: function VideoFrame() {},
    addEventListener() {},
    dispatchEvent() { return true; },
  };
  window.top = window;
  const navigator = { language: "tr", mediaDevices: { getDisplayMedia: async () => { throw new Error("webview picker must not open"); } } };
  const DateShim = class extends Date {};
  DateShim.now = clock.now;
  const ctx = vm.createContext({
    window, navigator, document: { images: [], documentElement: { lang: "tr" }, createElement: () => ({ style: {}, appendChild() {}, setAttribute() {}, remove() {} }), body: { appendChild() {} } },
    setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, setInterval: clock.setInterval, clearInterval: clock.clearInterval,
    requestAnimationFrame: (f) => clock.setTimeout(f, 16),
    Date: DateShim, console: { warn() {}, log() {}, error() {} }, Promise, Error, Map, Set, Number, Math, JSON, String, Array, Object, Boolean, DataView, Uint8Array, Float32Array, ArrayBuffer, BigInt,
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    Event: class { constructor(type) { this.type = type; } },
    DOMException: class DOMException extends Error { constructor(message, name) { super(message); this.name = name; } },
  });
  ctx.globalThis = ctx;
  vm.runInContext(source, ctx, { filename: "native-screen-share.js" });
  const api = window.__descallNativeShare;
  assert.ok(api && api.supported, "native lane wired");
  return { api, md: navigator.mediaDevices, calls, clock };
}

const starts = (calls) => calls.filter((c) => c[0] === "screen_share_start");
const constraints = { video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, audio: { restrictOwnAudio: true } };

// 1. A start that never answers: one try, fails at the budget, the late start is stopped.
{
  let late = null;
  const { api, md, calls, clock } = load(() => new Promise((resolve) => { late = resolve; }));
  await api.select("screen:0:0");
  let err = null;
  const p = md.getDisplayMedia(constraints).catch((e) => { err = e; });
  await clock.advance(10_900);
  assert.equal(err, null, "still within the 11 s budget");
  await clock.advance(200);
  await p;
  assert.ok(err, "failed at the budget");
  assert.equal(err.code, "SCREEN_SHARE_TIMEOUT", "timeout code for the page's card");
  assert.equal(err.name, "NotReadableError");
  assert.equal(starts(calls).length, 1, "no second try after a timeout");
  assert.equal(api.lastStart.timeout, true);
  assert.equal(api.lastStart.attempts, 1);
  // The page's own constraint retries right after: the same error, no new start.
  const again = await md.getDisplayMedia(constraints).catch((e) => e);
  assert.equal(again, err, "constraint retry answered with the same failure");
  assert.equal(starts(calls).length, 1);
  late({ id: 7, bytes: 10, width: 1280, height: 720, fps: 30, audio: false });
  await clock.advance(10);
  assert.ok(calls.some((c) => c[0] === "screen_share_stop" && c[1] && c[1].id === 7), "the start that landed late is stopped by its id");
}

// 2. A fast failure is tried once more; a slow failure is not.
{
  const fast = load(() => new Promise((_, reject) => setTimeoutOf(fast, () => reject(new Error("helper exited during start")), 300)));
  await fast.api.select("window:42:0");
  let err = null;
  const p = fast.md.getDisplayMedia(constraints).catch((e) => { err = e; });
  await fast.clock.advance(1000);
  await p;
  assert.ok(err && err.name === "NotReadableError");
  assert.notEqual(err.code, "SCREEN_SHARE_TIMEOUT");
  assert.equal(starts(fast.calls).length, 2, "a fast failure gets one more try");

  const slow = load(() => new Promise((_, reject) => setTimeoutOf(slow, () => reject(new Error("helper did not start in 9000 ms")), 4000)));
  await slow.api.select("window:42:0");
  let err2 = null;
  const p2 = slow.md.getDisplayMedia(constraints).catch((e) => { err2 = e; });
  await slow.clock.advance(12_000);
  await p2;
  assert.ok(err2);
  assert.equal(starts(slow.calls).length, 1, "a slow failure is not tried again (it could double the wait)");
  assert.ok(slow.clock.now() - slow.calls[0][2] >= 4000);

  // "Tekrar dene" is a new pick (select): it starts fresh instead of replaying the failure.
  await slow.api.select("window:42:0");
  let err3 = null;
  const p3 = slow.md.getDisplayMedia(constraints).catch((e) => { err3 = e; });
  await slow.clock.advance(100);
  assert.equal(starts(slow.calls).length, 2, "Tekrar dene (a new pick) starts again at once");
  await slow.clock.advance(5000);
  await p3;
  assert.ok(err3);
}

// 3. One start at a time: a second getDisplayMedia waits for the running start.
{
  const resolvers = [];
  const one = load(() => new Promise((resolve, reject) => resolvers.push({ resolve, reject })));
  await one.api.select("screen:0:0");
  const a = one.md.getDisplayMedia(constraints).catch((e) => e);
  await one.clock.advance(500);
  await one.api.select("screen:0:0");
  const b = one.md.getDisplayMedia(constraints).catch((e) => e);
  await one.clock.advance(500);
  assert.equal(starts(one.calls).length, 1, "the second start waits for the first");
  resolvers[0].reject(new Error("device removed"));
  await one.clock.advance(50);
  assert.ok(starts(one.calls).length >= 2, "then it runs");
  for (const r of resolvers.slice(1)) r.reject(new Error("x"));
  await one.clock.advance(12_000);
  for (const r of resolvers.slice(1)) r.reject(new Error("x"));
  await one.clock.advance(12_000);
  await Promise.all([a, b]);
}

function setTimeoutOf(env, fn, ms) {
  return env.clock.setTimeout(fn, ms);
}

console.log("native-share-start.test: ok");
