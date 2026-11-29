// Browser voice playback guard (lib/voicePlayback.js): autoplay retry, AudioContext
// resume, tab lifecycle recovery, and the wiring of every remote voice element.
// Before: every remote voice play() was `.catch(() => {})`: a NotAllowedError (voice
// re-joined without a tap, a call answered from a notification) left the element
// paused for the whole session and nobody was heard.
// Run from frontend/: node src/lib/voicePlayback.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createVoicePlayback } from "./voicePlayback.js";
import { createRemoteAudioKeeper } from "./remoteAudioKeeper.js";

function target() {
  const map = new Map();
  return {
    addEventListener(type, fn) {
      if (!map.has(type)) map.set(type, new Set());
      map.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      map.get(type)?.delete(fn);
    },
    dispatch(type, event = {}) {
      for (const fn of [...(map.get(type) || [])]) fn({ type, ...event });
    },
    count(type) {
      return map.get(type)?.size || 0;
    },
  };
}

// A browser with an autoplay policy: play() is refused until a user gesture happened.
function browser() {
  const win = target();
  const doc = { ...target(), visibilityState: "visible" };
  const state = { activated: false };
  win.addEventListener("pointerdown", () => { state.activated = true; });
  // The page's own activation listener must run before the guard's (capture order in a
  // real browser: activation is set before any listener runs).
  return { win, doc, state };
}

function element(state, { srcObject = { id: "s" } } = {}) {
  return {
    srcObject,
    paused: true,
    muted: false,
    isConnected: true,
    plays: 0,
    play() {
      this.plays += 1;
      if (!state.activated) return Promise.reject(Object.assign(new Error("play() failed"), { name: "NotAllowedError" }));
      this.paused = false;
      return Promise.resolve();
    },
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

// 1. Autoplay refused → blocked → the next tap plays it, the prompt clears.
{
  const { win, doc, state } = browser();
  const reports = [];
  const g = createVoicePlayback({ win, doc, log: () => {}, report: (r) => reports.push(r) });
  g.install();
  const el = element(state);
  assert.equal(await g.play(el, { source: "server", peerId: "u1" }), "blocked");
  assert.equal(g.getSnapshot().blocked, 1, "snapshot shows the blocked element");
  assert.deepEqual(g.getSnapshot().sources, ["server"]);
  assert.equal(g.isGestureArmed(), true, "waits for the next gesture");
  assert.deepEqual(reports, [{ result: "autoplay_blocked", media: "server" }], "reported once, no ids");
  await g.play(el, { source: "server", peerId: "u1" });
  assert.equal(reports.length, 1, "a second refusal is not reported again");
  win.dispatch("pointerdown");
  await flush();
  await flush();
  assert.equal(el.paused, false, "the gesture played the element");
  assert.equal(g.getSnapshot().blocked, 0, "prompt cleared");
  assert.equal(g.isGestureArmed(), false, "gesture listeners removed again");
  assert.equal(g.getSnapshot().unlocks, 1);
  g.uninstall();
}

// 2. AbortError (srcObject replaced while play() was pending) is not a block.
{
  const { win, doc } = browser();
  const g = createVoicePlayback({ win, doc, log: () => {} });
  const el = { srcObject: {}, paused: true, play: () => Promise.reject(Object.assign(new Error("x"), { name: "AbortError" })) };
  assert.equal(await g.play(el, { source: "group" }), "aborted");
  assert.equal(g.getSnapshot().blocked, 0);
  assert.equal(g.isGestureArmed(), false);
}

// 3. Safari / iOS: a suspended or interrupted AudioContext resumes on the next tap.
{
  const { win, doc, state } = browser();
  const g = createVoicePlayback({ win, doc, log: () => {} });
  g.install();
  const ctx = {
    ...target(),
    state: "interrupted",
    resumes: 0,
    resume() {
      this.resumes += 1;
      if (state.activated) this.state = "running";
      return Promise.resolve();
    },
  };
  g.registerContext(ctx);
  await flush();
  assert.ok(ctx.resumes >= 1, "tried at once");
  assert.equal(g.getSnapshot().suspended, 1, "still suspended without a gesture");
  assert.equal(g.isGestureArmed(), true);
  win.dispatch("pointerdown");
  await flush();
  assert.equal(ctx.state, "running", "resumed on the gesture");
  assert.equal(g.getSnapshot().suspended, 0);
  // Screen lock on iOS: the context is interrupted again; back on the page it resumes.
  ctx.state = "interrupted";
  ctx.dispatch("statechange");
  await flush();
  assert.equal(ctx.state, "running", "statechange while visible resumes it");
  ctx.state = "closed";
  ctx.dispatch("statechange");
  assert.equal(ctx.count("statechange"), 0, "closed context unregistered");
  g.uninstall();
}

// 4. Tab lifecycle: visible / bfcache / Page Lifecycle resume re-kick paused audio and wake the hooks.
{
  const { win, doc, state } = browser();
  state.activated = true;
  let t = 1000;
  const g = createVoicePlayback({ win, doc, log: () => {}, now: () => t });
  g.install();
  const el = element(state);
  await g.play(el, { source: "dm", peerId: "p" });
  assert.equal(el.paused, false);
  const wakes = [];
  const off = g.onWake((w) => wakes.push(w.reason));
  // The tab was hidden; the browser paused the element (Safari does on a tab switch).
  el.paused = true;
  doc.visibilityState = "hidden";
  doc.dispatch("visibilitychange");
  assert.equal(wakes.length, 0, "hidden does not wake");
  doc.visibilityState = "visible";
  t += 5000;
  doc.dispatch("visibilitychange");
  await flush();
  assert.equal(el.paused, false, "visible again: playback resumed");
  assert.deepEqual(wakes, ["visible"]);
  // bfcache restore always wakes (even right after another wake).
  el.paused = true;
  win.dispatch("pageshow", { persisted: true });
  await flush();
  assert.equal(el.paused, false);
  assert.deepEqual(wakes, ["visible", "bfcache"]);
  t += 5000;
  doc.dispatch("resume");
  assert.deepEqual(wakes, ["visible", "bfcache", "resume"], "a frozen tab that runs again wakes too");
  // Deafened: the element is muted; resuming plays it but never unmutes.
  el.muted = true;
  el.paused = true;
  t += 5000;
  win.dispatch("focus");
  await flush();
  assert.equal(el.muted, true, "never unmutes a deafened element");
  off();
  g.uninstall();
}

// 5. The DM keeper plays through the guard: a refused play is retried on the next tap.
{
  const { win, doc, state } = browser();
  const g = createVoicePlayback({ win, doc, log: () => {} });
  g.install();
  const el = { ...element(state, { srcObject: null }), addEventListener() {}, removeEventListener() {} };
  const keeper = createRemoteAudioKeeper({
    getElement: () => el,
    getTracks: () => [{ id: "a", kind: "audio", readyState: "live" }],
    makeStream: (tracks) => ({ getAudioTracks: () => tracks }),
    setTimer: () => 1,
    clearTimer: () => {},
    playElement: (node) => g.play(node, { source: "dm", peerId: "p" }),
  });
  assert.equal(keeper.attach("track"), "attached");
  await flush();
  assert.equal(el.paused, true);
  assert.equal(g.getSnapshot().blocked, 1, "the keeper's refusal reaches the prompt");
  win.dispatch("pointerdown");
  await flush();
  await flush();
  assert.equal(el.paused, false, "the tap plays the DM audio");
  g.uninstall();
}

// 6. Elements that went away are dropped (no leak, no prompt for a gone peer).
{
  const { win, doc, state } = browser();
  const g = createVoicePlayback({ win, doc, log: () => {} });
  const el = element(state);
  await g.play(el, { source: "group", peerId: "x" });
  assert.equal(g.getSnapshot().blocked, 1);
  g.forget(el);
  assert.equal(g.getSnapshot().blocked, 0);
  assert.equal(g.isGestureArmed(), false);
}

// 7. Wiring: every remote voice element plays through the guard.
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const server = read("../hooks/useServerVoice.js");
assert.match(server, /void playVoiceElement\(el, \{\s*source: "server"/, "server voice element");
assert.match(server, /attachRemoteAudio\(userId, new MediaStream\(\[mediaTrack\]\), track\.receiver \|\| null\)/, "LiveKit receiver for the health check");
assert.match(server, /onVoiceWake\(\(\) => \{/, "server voice re-checks its links on wake");
assert.match(server, /installCriticalTimers\(api\.CriticalTimers\)/, "LiveKit keepalive on worker timers");
const group = read("../hooks/useGroupCall.js");
assert.match(group, /void playVoiceElement\(audioEl, voiceMeta\)/, "group call element");
assert.ok(!/audioEl\.play\(\)\.catch\(\(\) => \{\}\)/.test(group), "group: no swallowed play()");
const dm = read("../hooks/useCall.js");
assert.match(dm, /playElement: \(el\) =>\s*playVoiceElement\(el, \{\s*source: "dm"/, "DM keeper");
const sink = read("../components/call/RemoteScreenAudioSink.jsx");
assert.match(sink, /playVoiceElement\(el, \{ source: "screen" \}\)/, "screen-share audio");
const gain = read("./voiceGain.js");
assert.match(gain, /registerVoiceContext\(ctx\)/, "boost contexts resume on return / tap");
assert.match(gain, /forgetVoiceElement\(el\)/);
const app = read("../App.jsx");
assert.match(app, /<VoiceStabilityLayer call=\{call\} groupCall=\{groupCall\} serverVoice=\{serverVoice\} socket=\{socketApi\} \/>/);

console.log("voicePlayback selftest ok");
