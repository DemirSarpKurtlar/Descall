// Per-user voice level (ses düzeyi) applies at once, on every platform.
// Owner report (Dec 2026, iPhone app): "arkadaşlarımın ses düzeyini kıstığımda
// sese gir çık yapınca düzeliyor", "0'a indiriyorum yine de sesleri geliyor".
// Root cause: WebKit on iPhone / iPad locks HTMLMediaElement.volume (always 1),
// and applyPlaybackGain set el.volume for every level up to 100 %, so lowering
// or muting a friend changed nothing you heard in server voice, group and DM
// calls. A boost (createMediaElementSource) did nothing there either: WebKit
// gives a MediaStream element no audio to Web Audio.
// This test models what you hear: the element's own output (muted / volume,
// with the volume setter ignored on the locked platform) plus every running
// graph path that carries the friend's track to the speakers.
// Run from frontend/: node src/lib/voiceGainLive.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

let LOCKED = true; // platform under test
const contexts = [];

class FakeNode {
  constructor(ctx, kind, extra = {}) {
    this.ctx = ctx;
    this.kind = kind;
    this.out = [];
    this.gain = { value: 1 };
    for (const p of ["threshold", "knee", "ratio", "attack", "release"]) this[p] = { value: null };
    Object.assign(this, extra);
  }
  connect(node) {
    this.out.push(node);
    return node;
  }
  disconnect() {
    this.out = [];
  }
}

class FakeAudioContext {
  constructor() {
    this.state = "running";
    this.destination = new FakeNode(this, "destination");
    this.sources = [];
    this.listeners = new Map();
    this.closed = 0;
    contexts.push(this);
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
  }
  removeEventListener(type, fn) {
    this.listeners.get(type)?.delete(fn);
  }
  setState(state) {
    this.state = state;
    for (const fn of this.listeners.get("statechange") || []) fn();
  }
  createMediaElementSource(el) {
    // A MediaStream element gives Web Audio nothing: WebKit (locked platform)
    // and Chromium alike (measured, e2e/voice-codec/boost.html: peak 0.000 in
    // the graph vs 0.457 through createMediaStreamSource). A URL source moves
    // the element's output into the graph.
    const stream = Boolean(el.srcObject?.getAudioTracks);
    if (!LOCKED && !stream) el.captured = true;
    const node = new FakeNode(this, "element-source", { element: LOCKED || stream ? null : el });
    this.sources.push(node);
    return node;
  }
  createMediaStreamSource(stream) {
    const node = new FakeNode(this, "stream-source", { tracks: stream.getAudioTracks() });
    // WebKit: a source built before an interruption stays silent after resume.
    node.builtWhile = this.state;
    node.generation = this.generation || 0;
    this.sources.push(node);
    return node;
  }
  createGain() { return new FakeNode(this, "gain"); }
  createDynamicsCompressor() { return new FakeNode(this, "compressor"); }
  resume() { return Promise.resolve(); }
  close() { this.state = "closed"; this.closed += 1; return Promise.resolve(); }
}

class FakeStream {
  constructor(tracks = []) {
    this.tracks = [...tracks];
    this.listeners = new Map();
  }
  getAudioTracks() { return this.tracks.filter((t) => t.kind === "audio"); }
  getTracks() { return [...this.tracks]; }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
  }
  removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
  addTrack(t) {
    this.tracks.push(t);
    for (const fn of this.listeners.get("addtrack") || []) fn({ track: t });
  }
}

let trackSeq = 0;
const track = () => ({ id: `t${++trackSeq}`, kind: "audio", readyState: "live" });

function element() {
  const el = {
    isConnected: true,
    muted: false,
    captured: false,
    _volume: 1,
    _src: null,
    listeners: new Map(),
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); },
    get volume() { return LOCKED ? 1 : this._volume; },
    set volume(v) { if (!LOCKED) this._volume = v; },
    get srcObject() { return this._src; },
    set srcObject(s) {
      this._src = s;
      // The load algorithm starts (loadstart) when srcObject is assigned.
      for (const fn of this.listeners.get("loadstart") || []) fn();
    },
  };
  return el;
}

/** What you hear of `t` (1 = the friend's voice at 100 %). */
function audible(el, t) {
  const carries = Boolean(el.srcObject?.getAudioTracks().includes(t));
  let level = carries && !el.muted && !el.captured ? el.volume : 0;
  const walk = (node, acc) => {
    if (node.kind === "destination") return acc;
    let sum = 0;
    for (const next of node.out) sum += walk(next, node.kind === "gain" ? acc * node.gain.value : acc);
    return sum;
  };
  for (const ctx of contexts) {
    if (ctx.state !== "running") continue;
    for (const src of ctx.sources) {
      const fromStream = src.kind === "stream-source" && src.tracks.includes(t) && src.generation === (ctx.generation || 0);
      const fromElement = src.kind === "element-source" && src.element === el && carries && !el.muted;
      if (fromStream || fromElement) level += walk(src, 1);
    }
  }
  return Math.round(level * 1000) / 1000;
}

globalThis.window = { AudioContext: FakeAudioContext, MediaStream: FakeStream };
const gainMod = await import("./voiceGain.js");
const { applyPlaybackGain, releasePlaybackGain, __setPlaybackVolumeLocked, playbackMutesElement } = gainMod;
const { __resetSinkRegistry } = await import("./callAudioDevices.js");
__resetSinkRegistry(() => {});
assert.equal(typeof __setPlaybackVolumeLocked, "function", "voiceGain knows volume-locked platforms");
__setPlaybackVolumeLocked(true);

// 1. iPhone: lowering a friend is heard at once (was: still 100 %).
{
  const t = track();
  const el = element();
  el.srcObject = new FakeStream([t]);
  applyPlaybackGain(el, 1);
  assert.equal(audible(el, t), 1, "joined at 100 %");
  applyPlaybackGain(el, 0.3);
  assert.equal(audible(el, t), 0.3, "30 % applies live");
  applyPlaybackGain(el, 0);
  assert.equal(audible(el, t), 0, "0 % is silent live (owner: 'yine de sesleri geliyor')");
  assert.equal(playbackMutesElement(el), true);
  applyPlaybackGain(el, 0.7);
  assert.equal(audible(el, t), 0.7, "back up to 70 %");
  applyPlaybackGain(el, 1);
  assert.equal(audible(el, t), 1, "100 % again, voice not doubled");
  applyPlaybackGain(el, 1.6);
  assert.equal(audible(el, t), 1.6, "boost works on iPhone too");
  releasePlaybackGain(el);
}

// 2. iPhone: 0 % without any graph (no AudioContext for a muted friend), and back.
{
  const before = contexts.length;
  const t = track();
  const el = element();
  el.srcObject = new FakeStream([t]);
  applyPlaybackGain(el, 0);
  assert.equal(audible(el, t), 0);
  assert.equal(contexts.length, before, "mute needs no AudioContext");
  applyPlaybackGain(el, 1);
  assert.equal(audible(el, t), 1, "unmuted to 100 %");
  assert.equal(el.muted, false);
}

// 3. iPhone: a level set before the track arrives / a new track (LiveKit
// reconnect, mesh rebuild, DM keeper rebind) keeps the level.
{
  const el = element();
  applyPlaybackGain(el, 0.4); // remembered level, nothing attached yet
  const t1 = track();
  el.srcObject = new FakeStream([t1]);
  assert.equal(audible(el, t1), 0.4, "late track plays at the set level");
  const t2 = track();
  el.srcObject = new FakeStream([t2]); // replaced without another applyPlaybackGain
  assert.equal(audible(el, t2), 0.4, "replaced track keeps the level, not 100 % + 40 %");
  const t3 = track();
  el.srcObject.addTrack(t3);
  assert.equal(audible(el, t3), 0.4, "track added to the same stream");
  releasePlaybackGain(el);

  const muted = element();
  applyPlaybackGain(muted, 0);
  const t4 = track();
  muted.srcObject = new FakeStream([t4]);
  assert.equal(audible(muted, t4), 0, "0 % survives a new track");
}

// 4. iPhone: an interrupted / suspended context hands the voice back to the
// element (never silence), and after resume the level applies again on a
// rebuilt source (one built before the interruption stays silent).
{
  const t = track();
  const el = element();
  el.srcObject = new FakeStream([t]);
  applyPlaybackGain(el, 0.5);
  const ctx = contexts[contexts.length - 1];
  assert.equal(audible(el, t), 0.5);
  ctx.generation = 1; // sources from before are dead after the interruption
  ctx.setState("interrupted");
  assert.equal(audible(el, t), 1, "interrupted: the element plays, not silence");
  ctx.setState("running");
  assert.equal(audible(el, t), 0.5, "resumed: rebuilt source, level back");
  releasePlaybackGain(el);
  assert.equal(ctx.closed, 1, "context closed with the element");
}

// 4b. iPhone: lowered friends share one AudioContext (not one audio unit per
// friend); it lives only while one of them does.
{
  const before = contexts.length;
  const a = element();
  const b = element();
  const ta = track();
  const tb = track();
  a.srcObject = new FakeStream([ta]);
  b.srcObject = new FakeStream([tb]);
  applyPlaybackGain(a, 0.5);
  applyPlaybackGain(b, 1.5);
  assert.equal(contexts.length, before + 1, "one context for both");
  const ctx = contexts[contexts.length - 1];
  assert.equal(audible(a, ta), 0.5);
  assert.equal(audible(b, tb), 1.5);
  assert.equal(ctx.sources.filter((n) => n.tracks?.includes(tb)).length, 1, "each friend has its own source");
  ctx.generation = 1;
  ctx.setState("interrupted");
  ctx.setState("running");
  assert.equal(audible(a, ta), 0.5, "both rebuilt after an interruption");
  assert.equal(audible(b, tb), 1.5);
  releasePlaybackGain(a);
  assert.equal(ctx.closed, 0, "still used by the other friend");
  assert.equal(audible(b, tb), 1.5);
  assert.equal(audible(a, ta), 0, "released friend's nodes are gone");
  releasePlaybackGain(b);
  assert.equal(ctx.closed, 1, "closed with the last one");
  const c = element();
  const tc = track();
  c.srcObject = new FakeStream([tc]);
  applyPlaybackGain(c, 0.25);
  assert.equal(contexts.length, before + 2, "a fresh context afterwards");
  assert.equal(audible(c, tc), 0.25);
  releasePlaybackGain(c);
}

// 5. iPhone: deafen / undeafen through the callers' pattern (muted + gain).
{
  const t = track();
  const el = element();
  el.srcObject = new FakeStream([t]);
  applyPlaybackGain(el, 0.6);
  el.muted = true; applyPlaybackGain(el, 0); // deafen
  assert.equal(audible(el, t), 0);
  el.muted = false; applyPlaybackGain(el, 0.6); // undeafen
  assert.equal(audible(el, t), 0.6);
  releasePlaybackGain(el);
}

// 6. DM keeper (attach / rebind / CallKit) never unmutes an element the gain keeps muted.
{
  const { createRemoteAudioKeeper } = await import("./remoteAudioKeeper.js");
  const t = track();
  const el = element();
  el.paused = false;
  el.play = () => Promise.resolve();
  const keeper = createRemoteAudioKeeper({
    getElement: () => el,
    getTracks: () => [t],
    isDeafened: () => false,
    forceMuted: playbackMutesElement,
    makeStream: (tracks) => new FakeStream(tracks),
    setTimer: () => 0,
    clearTimer: () => {},
  });
  keeper.attach("inbound");
  applyPlaybackGain(el, 0);
  assert.equal(audible(el, t), 0);
  keeper.rebind("callkit-activated");
  assert.equal(audible(el, t), 0, "rebind keeps the friend at 0 %");
  keeper.attach("overlay");
  assert.equal(el.muted, true);
  applyPlaybackGain(el, 0.5);
  keeper.rebind("route-change");
  assert.equal(audible(el, t), 0.5, "rebind keeps 50 %");
  releasePlaybackGain(el);
}

// 7. Desktop / Android / Electron / Tauri (volume settable): element volume up
// to 100 %, and a boost that is really heard (it was 100 % at best: the
// element-source graph of a MediaStream element is silent in Chromium).
__setPlaybackVolumeLocked(false);
LOCKED = false;
{
  const before = contexts.length;
  const t = track();
  const el = element();
  el.srcObject = new FakeStream([t]);
  applyPlaybackGain(el, 0.3);
  assert.equal(audible(el, t), 0.3);
  assert.equal(contexts.length, before, "no AudioContext up to 100 %");
  applyPlaybackGain(el, 0);
  assert.equal(audible(el, t), 0);
  const t2 = track();
  el.srcObject = new FakeStream([t2]);
  assert.equal(audible(el, t2), 0, "element volume survives a new track");
  applyPlaybackGain(el, 1.5);
  assert.equal(audible(el, t2), 1.5, "boost heard, not doubled");
  assert.ok(!contexts.some((c) => c.sources.some((n) => n.kind === "element-source")), "never a silent element-source graph");
  const t3 = track();
  el.srcObject = new FakeStream([t3]);
  assert.equal(audible(el, t3), 1.5, "boost follows a new track (rebuilt link, LiveKit reconnect)");
  el.muted = true; applyPlaybackGain(el, 0); // deafen
  assert.equal(audible(el, t3), 0, "deafen while boosted");
  el.muted = false; applyPlaybackGain(el, 1.5); // undeafen
  assert.equal(audible(el, t3), 1.5);
  applyPlaybackGain(el, 0.2);
  assert.equal(audible(el, t3), 0.2);
  assert.equal(playbackMutesElement(el), false, "back to the element below 100 %");
  const ctx = contexts[contexts.length - 1];
  assert.equal(ctx.closed, 1, "context closed when nobody is boosted");
  releasePlaybackGain(el);

  // Two boosted friends share one context; a suspended context gives the voice back to the element.
  const a = element();
  const b = element();
  const ta = track();
  const tb = track();
  a.srcObject = new FakeStream([ta]);
  b.srcObject = new FakeStream([tb]);
  const n = contexts.length;
  applyPlaybackGain(a, 1.4);
  applyPlaybackGain(b, 2);
  assert.equal(contexts.length, n + 1, "one context for every boost");
  const shared = contexts[contexts.length - 1];
  shared.setState("suspended");
  assert.equal(audible(a, ta), 1, "suspended (autoplay): element plays, never silence");
  shared.setState("running");
  assert.equal(audible(a, ta), 1.4);
  assert.equal(audible(b, tb), 2);
  releasePlaybackGain(a);
  releasePlaybackGain(b);
  assert.equal(shared.closed, 1);
}

// 8. Platform detection.
__setPlaybackVolumeLocked(null);
{
  const detect = (ua, touch = 0, cap = null) => {
    const prevNav = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    Object.defineProperty(globalThis, "navigator", { value: { userAgent: ua, maxTouchPoints: touch }, configurable: true });
    globalThis.window.Capacitor = cap;
    const res = gainMod.playbackVolumeLocked();
    if (prevNav) Object.defineProperty(globalThis, "navigator", prevNav);
    delete globalThis.window.Capacitor;
    return res;
  };
  assert.equal(detect("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15"), true);
  assert.equal(detect("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15", 5), true, "iPadOS desktop UA");
  assert.equal(detect("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15", 0), false, "macOS Safari / Tauri");
  assert.equal(detect("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140 Electron/45.2.3"), false);
  assert.equal(detect("Mozilla/5.0 (Linux; Android 15) Chrome/140 Mobile"), false);
  assert.equal(detect("x", 0, { isNativePlatform: () => true, getPlatform: () => "ios" }), true, "Capacitor iOS");
  assert.equal(detect("x", 0, { isNativePlatform: () => true, getPlatform: () => "android" }), false);
}

// 9. Wiring: every slider applies to the live element, and the DM keeper
// asks voiceGain before unmuting.
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const server = read("../hooks/useServerVoice.js");
const serverSet = server.slice(server.indexOf("const setParticipantVolume = useCallback"), server.indexOf("const toggleParticipantMute"));
assert.match(serverSet, /applyVoiceElement\(key, remoteAudioRefs\.current\.get\(userId\) \|\| remoteAudioRefs\.current\.get\(key\)\)/);
const group = read("../hooks/useGroupCall.js");
const groupSet = group.slice(group.indexOf("const setParticipantVolume = useCallback"), group.indexOf("const toggleParticipantMute"));
assert.match(groupSet, /if \(el\) applyPlaybackGain\(el, deafenedRef\.current \? 0 : safe\);/);
const dm = read("../hooks/useCall.js");
assert.match(dm, /forceMuted: playbackMutesElement,/, "DM keeper wired to voiceGain");
const keeperSrc = read("./remoteAudioKeeper.js");
assert.match(keeperSrc, /forceMuted\(el\)/);

console.log("voiceGainLive selftest ok");
