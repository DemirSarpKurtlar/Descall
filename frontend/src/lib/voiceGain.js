/**
 * Playback gain for a remote <audio> element.
 * HTMLMediaElement.volume stops at 1, so 100–200% goes through a GainNode.
 * The graph is created only the first time someone asks for a boost, and
 * after that every level (including mute) stays on that node.
 *
 * Boost: the GainNode alone pushed loud speech past full scale, and the
 * output hard-clipped (crackle on the loud syllables at 150–200%). A limiter
 * (DynamicsCompressorNode set as a brick wall just under 0 dBFS) now sits
 * after the gain, so a boost makes quiet voices louder without clipping.
 *
 * Each graph owns an AudioContext (its own audio render thread). They were
 * never closed: a group / server voice member you had boosted kept one alive
 * after they left. releasePlaybackGain(el) closes it when the element goes.
 *
 * iPhone / iPad (Dec 2026, "arkadaşlarımın ses düzeyini kısıyorum, 0'a
 * indiriyorum, yine de sesleri geliyor"): WebKit on iOS / iPadOS locks
 * HTMLMediaElement.volume (the setter is ignored, the element always plays at
 * 1), so every per-user level from 0 to 100 % was a no-op in the iPhone app and
 * mobile Safari: lowering or muting a friend in server voice, a group or a DM
 * call changed nothing you heard. A boost did nothing either: WebKit gives
 * MediaElementAudioSourceNode no audio for a MediaStream srcObject. On those
 * platforms (playbackVolumeLocked()):
 *   - 0 %   mutes the element (`muted` is not locked), no AudioContext;
 *   - 100 % with no graph plays the element as before (native renderer);
 *   - any other level builds a graph from the element's live audio tracks
 *     (createMediaStreamSource) → gain → limiter → speakers, and mutes the
 *     element so it does not also play the track at 1. Those graphs share one
 *     AudioContext, closed with the last of them.
 * The element stays muted only while the graph really plays (a source exists
 * and the context is running): a suspended / interrupted context hands the
 * voice back to the element instead of going silent. The source follows
 * srcObject changes (loadstart, addtrack / removetrack: late tracks, LiveKit
 * reconnects, mesh rebuilds, the DM keeper's rebinds) and is rebuilt after an
 * interruption (a source built before one stays silent in WebKit). Callers
 * never pass a level above 0 while deafened, so a positive level may lift a
 * mute this module set; playbackMutesElement(el) tells the DM keeper not to
 * unmute such an element. Desktop, Android, Electron and Tauri keep the
 * element volume path for 0-100 %.
 *
 * Boost on Chromium (codec audit, Dec 2026, "ses kalitesi çok kötü"): every
 * call voice is a MediaStream srcObject, and Chromium (Electron, Chrome,
 * WebView2, Android WebView) gives createMediaElementSource on such an element
 * no audio: measured with e2e/voice-codec/boost.html, the graph carried silence
 * (peak 0.000 vs 0.457 through createMediaStreamSource) in the headless shell,
 * full Chromium and Chrome 158. A friend set to 101-200 % never got louder (and
 * each boosted friend kept an AudioContext running on silence). A MediaStream
 * element above 100 % now uses the same stream graph as the iPhone (shared
 * context, element muted only while the graph plays); at 100 % or less it goes
 * back to plain element volume and the graph is dropped. Elements with a URL
 * source keep createMediaElementSource.
 */

import { registerSinkContext, registerSinkElement } from "./callAudioDevices.js";
import { forgetVoiceElement, registerVoiceContext } from "./voicePlayback.js";
import { effectivePlaybackGain, outputGainFactor, subscribeOutputVolume } from "./outputVolume.js";
import { createSourceDrain, frameLevelsOf, framesAreQuiet } from "./streamSourceDrain.js";
import {
  GLIDE_SECONDS,
  PANNER,
  getSpatialState,
  listenerForward,
  spatialTargetFor,
  subscribeSpatial,
  toWebAudio,
} from "./spatialVoice.js";

const graphs = new WeakMap();
// Speaker volume (Settings > Ses ve Görüntü): each element's own level is kept
// so a master change re-applies level x master to everything still playing.
const requested = new Map();
let masterSubscribed = false;

/** Elements that left the page without releasePlaybackGain(). */
function pruneRequested() {
  for (const el of requested.keys()) {
    if (el && el.isConnected === false && !el.srcObject) requested.delete(el);
  }
}

function followMaster() {
  if (masterSubscribed) return;
  masterSubscribed = true;
  const reapply = () => {
    pruneRequested();
    for (const [el, level] of requested) setElementLevel(el, effectivePlaybackGain(level));
  };
  subscribeOutputVolume(reapply);
  // 3D Ses: turning the mode on / off, a new spot or a head turn re-runs every voice
  // (the graph is built / dropped, the panner glides to its new place).
  subscribeSpatial(() => {
    reapply();
    if (shared.ctx) syncListener(shared.ctx);
  });
}

/** Elements whose `muted` this module set (volume-locked platforms, stream boosts). */
const ownedMute = new WeakSet();
let lockedOverride = null;

/**
 * True where HTMLMediaElement.volume cannot be set from script: WebKit on
 * iPhone / iPad (Safari, every iOS browser, the Capacitor app, iPadOS with a
 * desktop user agent). macOS Safari / Tauri, Android, Chromium and Firefox
 * honour it.
 */
export function playbackVolumeLocked() {
  if (lockedOverride != null) return lockedOverride;
  try {
    const cap = typeof window !== "undefined" ? window.Capacitor : null;
    if (cap?.isNativePlatform?.() && cap.getPlatform?.() === "ios") return true;
    const nav = typeof navigator !== "undefined" ? navigator : null;
    const ua = String(nav?.userAgent || "");
    if (/iPhone|iPad|iPod/i.test(ua)) return true;
    if (/Macintosh/i.test(ua) && Number(nav?.maxTouchPoints || 0) > 1) return true;
  } catch {
    /* ignore */
  }
  return false;
}

/** Test hook: force the platform answer (null = detect again). */
export function __setPlaybackVolumeLocked(value) {
  lockedOverride = value == null ? null : Boolean(value);
}

/** The element is kept muted by the gain (level 0, or its voice plays through the graph). */
export function playbackMutesElement(el) {
  return Boolean(el && ownedMute.has(el));
}

/**
 * Playback contexts ask for the lowest output buffer ("interactive", the voice
 * default everywhere; spelled out so no engine picks "balanced" / "playback").
 */
function newVoiceContext(AC) {
  try {
    return new AC({ latencyHint: "interactive" });
  } catch {
    return new AC();
  }
}

/** Brick-wall limiter just under full scale (DynamicsCompressorNode values). */
export const BOOST_LIMITER = Object.freeze({
  threshold: -1.5,
  knee: 0,
  ratio: 20,
  attack: 0.002,
  release: 0.15,
});

function buildLimiter(ctx) {
  const node = ctx.createDynamicsCompressor();
  node.threshold.value = BOOST_LIMITER.threshold;
  node.knee.value = BOOST_LIMITER.knee;
  node.ratio.value = BOOST_LIMITER.ratio;
  node.attack.value = BOOST_LIMITER.attack;
  node.release.value = BOOST_LIMITER.release;
  return node;
}

export function applyPlaybackGain(el, gain) {
  const level = Math.max(0, Math.min(2, Number(gain) || 0));
  if (!el) return level;
  // Every remote-audio element passes through here: follow the chosen speaker.
  registerSinkElement(el);
  if (requested.size > 32) pruneRequested();
  requested.set(el, level);
  followMaster();
  setElementLevel(el, effectivePlaybackGain(level, outputGainFactor()));
  return level;
}

/** Plays `el` at `level` (0..2): element volume up to 100 %, a limited gain graph above. */
function setElementLevel(el, level) {
  if (playbackVolumeLocked()) return applyLockedGain(el, level);
  const existing = graphs.get(el);
  if (existing?.mode === "stream" || (!existing && isStreamElement(el))) return applyStreamBoost(el, level, existing);
  if (!existing && level <= 1) {
    el.volume = level;
    return level;
  }
  let graph = existing;
  if (!graph) {
    const AC = typeof window !== "undefined" ? window.AudioContext || window.webkitAudioContext : null;
    if (!AC) {
      el.volume = Math.min(1, level);
      return Math.min(1, level);
    }
    let ctx = null;
    try {
      ctx = newVoiceContext(AC);
      const source = ctx.createMediaElementSource(el);
      const node = ctx.createGain();
      const limiter = buildLimiter(ctx);
      source.connect(node);
      node.connect(limiter);
      limiter.connect(ctx.destination);
      // The boost graph plays through the context, not the element's sink.
      const unregisterSink = registerSinkContext(ctx);
      // Safari / iOS suspend it after a tab switch or a screen lock: resume on return / tap.
      const unregisterWake = registerVoiceContext(ctx);
      const unregister = () => {
        unregisterSink();
        unregisterWake();
      };
      graph = { ctx, gain: node, limiter, unregister };
      graphs.set(el, graph);
    } catch {
      try { ctx?.close?.(); } catch { /* ignore */ }
      el.volume = Math.min(1, level);
      return Math.min(1, level);
    }
  }
  el.volume = 1;
  graph.gain.gain.value = level;
  if (graph.ctx.state === "suspended") {
    graph.ctx.resume().catch(() => {});
  }
  return level;
}

/** The element plays a MediaStream (every call / voice / screen-audio element). */
function isStreamElement(el) {
  return Boolean(el?.srcObject && typeof el.srcObject.getAudioTracks === "function");
}

/**
 * Volume settable (Chromium, Firefox, macOS WebKit), MediaStream element:
 * element volume up to 100 %, the shared stream graph above it.
 */
function applyStreamBoost(el, level, existing) {
  if (level <= 1 && !spatialTargetFor(el)) {
    if (existing) dropGraph(el, existing);
    el.volume = level;
    return level;
  }
  el.volume = 1;
  let graph = existing;
  if (!graph) {
    graph = buildLockedGraph(el);
    if (!graph) return 1; // no Web Audio: 100 % is the most the element can do
    graphs.set(el, graph);
  }
  graph.level = level;
  graph.gain.gain.value = level;
  syncPanner(el, graph);
  syncStreamSource(el, graph);
  if (graph.ctx.state === "suspended") {
    const p = graph.ctx.resume?.();
    if (p && typeof p.catch === "function") p.catch(() => {});
  }
  refreshLockedMute(el, graph);
  return level;
}

// ── 3D Ses (lib/spatialVoice.js) ───────────────────────────────────────────
// gain -> panner (HRTF, inverse distance, no reverb) -> limiter, only while the
// element's user has a spot and the mode is on; otherwise gain -> limiter.

// A glide is a short linear ramp that ENDS: setTargetAtTime never finishes, and an
// AudioParam with a running automation makes the PannerNode compute every sample
// (measured: 25 voices cost ~3x more CPU with setTargetAtTime left on).
function setParam(param, value, ctx, glide) {
  if (!param) return;
  const now = ctx?.currentTime;
  if (glide && typeof param.linearRampToValueAtTime === "function" && Number.isFinite(now)) {
    try {
      param.cancelScheduledValues?.(now);
      param.setValueAtTime(param.value, now);
      param.linearRampToValueAtTime(value, now + GLIDE_SECONDS);
      return;
    } catch {
      /* fall back to a jump */
    }
  }
  try {
    param.cancelScheduledValues?.(Number.isFinite(now) ? now : 0);
  } catch {
    /* ignore */
  }
  param.value = value;
}

function placePanner(panner, ctx, id, glide) {
  const pos = getSpatialState().positions[id];
  const { x, y, z } = toWebAudio(pos);
  if (panner.positionX) {
    setParam(panner.positionX, x, ctx, glide);
    setParam(panner.positionY, y, ctx, glide);
    setParam(panner.positionZ, z, ctx, glide);
  } else if (typeof panner.setPosition === "function") {
    panner.setPosition(x, y, z);
  }
}

function rewire(graph, panner) {
  try { graph.gain.disconnect(); } catch { /* ignore */ }
  if (graph.panner && graph.panner !== panner) {
    try { graph.panner.disconnect(); } catch { /* ignore */ }
  }
  graph.panner = panner || null;
  if (panner) {
    graph.gain.connect(panner);
    panner.connect(graph.limiter);
  } else {
    graph.gain.connect(graph.limiter);
  }
}

function syncPanner(el, graph) {
  const id = spatialTargetFor(el);
  if (!id) {
    if (graph.panner) rewire(graph, null);
    return;
  }
  if (!graph.panner) {
    let panner = null;
    try {
      panner = graph.ctx.createPanner();
      for (const [k, v] of Object.entries(PANNER)) panner[k] = v;
    } catch {
      return; // no PannerNode: the voice keeps playing plain
    }
    placePanner(panner, graph.ctx, id, false);
    rewire(graph, panner);
    syncListener(graph.ctx);
    return;
  }
  placePanner(graph.panner, graph.ctx, id, true);
}

/** The listener sits at the origin; its head turn is the forward vector. */
function syncListener(ctx) {
  const listener = ctx?.listener;
  if (!listener) return;
  const f = listenerForward(getSpatialState().yaw);
  if (listener.forwardX) {
    setParam(listener.positionX, 0, ctx, false);
    setParam(listener.positionY, 0, ctx, false);
    setParam(listener.positionZ, 0, ctx, false);
    setParam(listener.forwardX, f.x, ctx, true);
    setParam(listener.forwardY, f.y, ctx, true);
    setParam(listener.forwardZ, f.z, ctx, true);
    setParam(listener.upX, 0, ctx, false);
    setParam(listener.upY, 1, ctx, false);
    setParam(listener.upZ, 0, ctx, false);
  } else if (typeof listener.setOrientation === "function") {
    listener.setOrientation(f.x, f.y, f.z, 0, 1, 0);
  }
}

/** Back to the element's own output: graph nodes gone, our mute lifted. */
function dropGraph(el, graph) {
  graphs.delete(el);
  try { graph.unregister?.(); } catch { /* ignore */ }
  setOwnedMute(el, false);
}

// ── Volume-locked platforms (iOS / iPadOS WebKit) ──────────────────────────

function mediaStreamCtor() {
  if (typeof window !== "undefined" && window.MediaStream) return window.MediaStream;
  return typeof MediaStream !== "undefined" ? MediaStream : null;
}

function liveAudioTracks(stream) {
  const list = stream?.getAudioTracks?.() || [];
  return list.filter((t) => t && t.readyState !== "ended");
}

function setOwnedMute(el, mute) {
  if (mute) {
    ownedMute.add(el);
    if (!el.muted) el.muted = true;
  } else if (ownedMute.has(el)) {
    ownedMute.delete(el);
    // Only a mute this module set is lifted (a positive level never comes while deafened).
    if (el.muted) el.muted = false;
  }
}

/** Muted only while the graph really carries the voice, or at 0 %. */
function refreshLockedMute(el, graph) {
  if (graph.level <= 0) {
    setOwnedMute(el, true);
    return;
  }
  // Nothing attached (call ended, track not here yet): leave `muted` as it is.
  if (!graph.key) return;
  setOwnedMute(el, Boolean(graph.source) && graph.ctx.state === "running");
}

function bindStream(graph, stream) {
  if (graph.stream === stream) return;
  if (graph.stream) {
    try {
      graph.stream.removeEventListener?.("addtrack", graph.onTracks);
      graph.stream.removeEventListener?.("removetrack", graph.onTracks);
    } catch {
      /* ignore */
    }
  }
  graph.stream = stream || null;
  if (graph.stream && typeof graph.stream.addEventListener === "function") {
    graph.stream.addEventListener("addtrack", graph.onTracks);
    graph.stream.addEventListener("removetrack", graph.onTracks);
  }
}

/** Point the graph's source at the element's current live audio tracks. */
function syncStreamSource(el, graph, force = false) {
  bindStream(graph, el.srcObject);
  const tracks = liveAudioTracks(el.srcObject);
  const key = tracks.map((t) => t.id || "").sort().join(",");
  if (!force && key === graph.key) return;
  if (graph.source) {
    try {
      graph.source.disconnect();
    } catch {
      /* ignore */
    }
  }
  graph.source = null;
  graph.key = key;
  if (!tracks.length) return;
  try {
    const MS = mediaStreamCtor();
    const source = graph.ctx.createMediaStreamSource(MS ? new MS(tracks) : el.srcObject);
    source.connect(graph.gain);
    if (graph.meter) source.connect(graph.meter);
    graph.source = source;
  } catch {
    graph.source = null; // the element keeps playing rather than going silent
  }
}

/**
 * One AudioContext for every lowered / boosted voice on a volume-locked
 * platform, and for every boosted MediaStream voice elsewhere (a busy voice
 * room would otherwise run one audio render unit per friend). It exists only while one of them does: the last
 * releasePlaybackGain closes it, so nothing stays awake after the session.
 */
const shared = { ctx: null, members: new Map(), wasRunning: false, unregister: null, drainTimer: null };

// ── Delay drain (streamSourceDrain.js) ─────────────────────────────────────
// A boosted / 3D Ses voice reaches the speakers through a
// MediaStreamAudioSourceNode, whose Chromium FIFO keeps any delay a burst put in
// it for the rest of the call (measured +95 ms after one 150 ms hiccup). In a
// pause of that voice, at most every 20 s, the graph gets a fresh source node.
// Volume-locked WebKit (iPhone / iPad) keeps its sources: its graphs are
// rebuilt only on the events above.
const DRAIN_TICK_MS = 350;

function attachDrain(el, graph) {
  if (playbackVolumeLocked()) return;
  try {
    const meter = graph.ctx.createAnalyser();
    meter.fftSize = 16384; // ~341 ms at 48 kHz: one whole tick
    graph.meter = meter;
    graph.meterBuf = new Float32Array(meter.fftSize);
  } catch {
    return; // no analyser: no drain, the voice plays as before
  }
  const frame = Math.max(64, Math.round((graph.ctx.sampleRate || 48000) * 0.02));
  graph.drain = createSourceDrain({
    isQuiet: () => {
      if (!graph.source || graph.ctx.state !== "running") return false;
      graph.meter.getFloatTimeDomainData(graph.meterBuf);
      return framesAreQuiet(frameLevelsOf(graph.meterBuf, frame));
    },
    drain: () => {
      if (!graphs.has(el) || graphs.get(el) !== graph) return false;
      syncStreamSource(el, graph, true);
      refreshLockedMute(el, graph);
      return Boolean(graph.source);
    },
  });
  if (!shared.drainTimer && typeof setInterval === "function") {
    shared.drainTimer = setInterval(() => {
      for (const g of shared.members.values()) g.drain?.tick();
    }, DRAIN_TICK_MS);
    shared.drainTimer?.unref?.();
  }
}

function stopDrainTimer() {
  if (!shared.drainTimer) return;
  try { clearInterval(shared.drainTimer); } catch { /* ignore */ }
  shared.drainTimer = null;
}

function sharedContext() {
  if (shared.ctx && shared.ctx.state !== "closed") return shared.ctx;
  const AC = typeof window !== "undefined" ? window.AudioContext || window.webkitAudioContext : null;
  if (!AC) return null;
  const ctx = newVoiceContext(AC);
  const unregisterSink = registerSinkContext(ctx);
  // Safari / iOS suspend it after a tab switch, a screen lock or a phone call: resume on return / tap.
  const unregisterWake = registerVoiceContext(ctx);
  const onState = () => {
    if (shared.ctx !== ctx) return;
    const running = ctx.state === "running";
    // A source built before an interruption stays silent after resume (WebKit).
    const rebuild = running && !shared.wasRunning;
    shared.wasRunning = running;
    for (const [el, graph] of shared.members) {
      if (rebuild) syncStreamSource(el, graph, true);
      refreshLockedMute(el, graph);
    }
  };
  ctx.addEventListener?.("statechange", onState);
  shared.ctx = ctx;
  shared.wasRunning = ctx.state === "running";
  shared.unregister = () => {
    unregisterSink();
    unregisterWake();
    ctx.removeEventListener?.("statechange", onState);
  };
  return ctx;
}

function closeSharedContextIfIdle() {
  if (shared.members.size) return;
  stopDrainTimer();
  if (!shared.ctx) return;
  const ctx = shared.ctx;
  shared.ctx = null;
  try { shared.unregister?.(); } catch { /* ignore */ }
  shared.unregister = null;
  try {
    const p = ctx.close();
    if (p && typeof p.catch === "function") p.catch(() => {});
  } catch {
    /* already closed */
  }
}

function buildLockedGraph(el) {
  let ctx = null;
  try {
    ctx = sharedContext();
    if (!ctx) return null;
    const node = ctx.createGain();
    const limiter = buildLimiter(ctx);
    node.connect(limiter);
    limiter.connect(ctx.destination);
    const graph = {
      ctx,
      gain: node,
      limiter,
      mode: "stream",
      shared: true,
      panner: null,
      source: null,
      key: "",
      stream: null,
      level: 1,
      onTracks: null,
      unregister: null,
      meter: null,
      meterBuf: null,
      drain: null,
    };
    graph.onTracks = () => {
      syncStreamSource(el, graph);
      refreshLockedMute(el, graph);
    };
    el.addEventListener?.("loadstart", graph.onTracks);
    shared.members.set(el, graph);
    attachDrain(el, graph);
    graph.unregister = () => {
      el.removeEventListener?.("loadstart", graph.onTracks);
      bindStream(graph, null);
      for (const n of [graph.source, node, graph.panner, limiter, graph.meter]) {
        try { n?.disconnect?.(); } catch { /* ignore */ }
      }
      shared.members.delete(el);
      closeSharedContextIfIdle();
    };
    return graph;
  } catch {
    closeSharedContextIfIdle();
    return null;
  }
}

function applyLockedGain(el, level) {
  let graph = graphs.get(el);
  if (!graph) {
    if (level <= 0) {
      setOwnedMute(el, true);
      return 0;
    }
    if (Math.abs(level - 1) < 0.001) {
      setOwnedMute(el, false);
      return level;
    }
    graph = buildLockedGraph(el);
    if (!graph) {
      setOwnedMute(el, false);
      return 1; // nothing else can change the level on this platform
    }
    graphs.set(el, graph);
  }
  graph.level = level;
  graph.gain.gain.value = level;
  syncStreamSource(el, graph);
  if (graph.ctx.state === "suspended") {
    const p = graph.ctx.resume?.();
    if (p && typeof p.catch === "function") p.catch(() => {});
  }
  refreshLockedMute(el, graph);
  return level;
}

/** The element is going away (peer left, call ended): close its boost graph. */
export function releasePlaybackGain(el) {
  forgetVoiceElement(el);
  requested.delete(el);
  if (el) ownedMute.delete(el);
  const graph = el ? graphs.get(el) : null;
  if (!graph) return false;
  graphs.delete(el);
  try { graph.unregister?.(); } catch { /* ignore */ }
  if (graph.shared) return true; // the shared context closes with its last voice
  try {
    const p = graph.ctx.close();
    if (p && typeof p.catch === "function") p.catch(() => {});
  } catch {
    /* already closed */
  }
  return true;
}

/** Test hook: the graph of an element, or null. */
export function __playbackGraph(el) {
  return graphs.get(el) || null;
}
