/**
 * Advanced mic noise suppression for Descall voice (group DM + server voice).
 *
 * Pipeline (best → fallback; devices that measured overload start lower, see
 * pickSuppressorOrder in micFailsafe.js):
 *   1) RNNoise (SIMD WASM when available), full band at 48 kHz
 *   2) Speex preprocess
 *   3) DSP high-pass + soft gate + compressor
 * GTCRN (a 16 kHz model: muffled voice, heavy render quanta) is no longer a
 * default stage (Dec 2026); its worklet stays loadable for the ladder.
 *
 * Browser echoCancellation + autoGainControl stay on; browser noiseSuppression
 * is disabled when a neural/Speex stage is active to avoid muddy double-NS.
 */

import { registerVoiceCapture, replaceVoiceCapture } from "./voiceCaptureRegistry.js";
import gtcrnWasmPath from "@sapphi-red/web-noise-suppressor/gtcrn.wasm?url";
import gtcrnWorkletPath from "@sapphi-red/web-noise-suppressor/gtcrnWorklet.js?url";
import rnnoiseWasmPath from "@sapphi-red/web-noise-suppressor/rnnoise.wasm?url";
import rnnoiseSimdWasmPath from "@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url";
import rnnoiseWorkletPath from "@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url";
import speexWasmPath from "@sapphi-red/web-noise-suppressor/speex.wasm?url";
import speexWorkletPath from "@sapphi-red/web-noise-suppressor/speexWorklet.js?url";
// calls-03: our soft gate (expander) instead of the library's hard on/off gate.
import softGateWorkletPath from "./softGateWorklet.js?url";
import { createSourceDrain, framesAreQuiet } from "./streamSourceDrain.js";
import { SOFT_GATE_PROCESSOR } from "./softGateWorklet.js";
import { primeVoiceActivity } from "./voiceActivity";
import { onAudioSettings, premiumMicChain } from "../premium/audio/premiumAudioRuntime.js";
import { registerSinkContext } from "./callAudioDevices.js";
import { getLivePeerConnections } from "./iceConfig.js";
import {
  createSilenceWatchdog,
  FRAME_S,
  frameLevels,
  METER_SAMPLES,
  pickSuppressorOrder,
  rms,
  stepDownEngine,
  encodeEngineCap,
  decodeEngineCap,
  swapToRawTrack,
} from "./micFailsafe.js";
import { createCompressor, createHighpass, linkVoiceChain } from "./voiceChain.js";
import {
  agcCompressorSettings,
  applyStoredMute,
  captureConstraints,
  claimVoiceAudioSession,
  releaseVoiceAudioSession,
  gateSettings,
  readVoiceProfile,
  writeVoiceProfile,
} from "./voiceProfile.js";

/**
 * Native iOS app (Capacitor WKWebView): send the raw microphone track.
 * The WebAudio pipeline's output track comes from an AudioContext, which iOS
 * suspends/interrupts when the call audio session changes (CallKit
 * activation, route changes), the call then "connects" but sends silence.
 * iOS' own voice processing (echo cancellation + noise suppression) is on.
 * Global check so this module doesn't pull in @capacitor/core.
 */
function isNativeIosApp() {
  try {
    const cap = typeof window !== "undefined" ? window.Capacitor : null;
    return Boolean(cap?.isNativePlatform?.() && cap.getPlatform?.() === "ios");
  } catch {
    return false;
  }
}
const ENGINE_KEY = "descall:noiseSuppressionEngine";
/** 3.7.28: lightest engine that kept up on this device ("rnnoise" | "dsp"), set after measured overload. */
const ENGINE_CAP_KEY = "descall:noiseSuppressionEngineCap.v2";
/** Until 4.8.x: a plain "rnnoise" / "dsp" that never expired (micFailsafe.js decodeEngineCap). */
const LEGACY_ENGINE_CAP_KEY = "descall:noiseSuppressionEngineCap";

/**
 * Firefox runs the GTCRN worklet ~8-12x slower than Chromium (offline render
 * bench, e2e/voice-crackle/bench.mjs) and on weaker machines it cannot keep up
 * with the render quantum: clicks / "cızırtı". Firefox starts at RNNoise.
 */
export function isFirefoxBrowser(ua = typeof navigator !== "undefined" ? navigator.userAgent : "") {
  return /\bFirefox\/\d+/.test(String(ua || ""));
}

function readEngineCap() {
  try {
    if (localStorage.getItem(LEGACY_ENGINE_CAP_KEY) != null) localStorage.removeItem(LEGACY_ENGINE_CAP_KEY);
    const raw = localStorage.getItem(ENGINE_CAP_KEY);
    const cap = decodeEngineCap(raw);
    if (raw != null && !cap) localStorage.removeItem(ENGINE_CAP_KEY);
    return cap;
  } catch {
    return null;
  }
}

function writeEngineCap(cap, reason) {
  try {
    const rec = encodeEngineCap(cap, reason);
    if (rec) localStorage.setItem(ENGINE_CAP_KEY, rec);
  } catch {
    /* ignore */
  }
}

/**
 * A stall measured while the window is hidden or in the background (minimized,
 * behind a game) says nothing about this device's speed: the session still
 * steps down, but nothing is remembered.
 */
function pageInFront() {
  try {
    if (typeof document === "undefined") return true;
    if (document.hidden) return false;
    return !document.documentElement?.classList?.contains("app-backgrounded");
  } catch {
    return true;
  }
}

/** @type {AudioContext | null} */
let sharedCtx = null;
/** Wraps between dispose and the new session: the context must not be closed under them. */
let wrapsInFlight = 0;
/** @type {null | { rawStream: MediaStream, processedStream: MediaStream, processedTrack: MediaStreamTrack | null, nodes: any[], engine: string, watchdog?: any, onState?: any, ctx?: AudioContext, readRaw?: () => number, readOut?: () => number, fallback?: string | null }} */
let activeSession = null;
/** Each session gets its own id, so a caller can release only the session it opened. */
let sessionSeq = 0;
/** Why the last session sends the raw mic ("context-suspended", "processed-silent", …), for diagnostics. */
let lastFallbackReason = null;
export const MIC_FALLBACK_EVENT = "descall:mic-fallback";

export function isNoiseSuppressionEnabled() {
  if (isNativeIosApp()) return false;
  return readVoiceProfile().noiseMode !== "off";
}

export function setNoiseSuppressionEnabled(enabled) {
  return setNoiseMode(enabled ? "on" : "off") !== "off";
}

export function setNoiseMode(mode) {
  const next = writeVoiceProfile({ noiseMode: mode });
  window.dispatchEvent(
    new CustomEvent("descall:noise-suppression-changed", { detail: { enabled: next.noiseMode !== "off", mode: next.noiseMode } })
  );
  return next.noiseMode;
}

export function getNoiseSuppressionEngine() {
  return activeSession?.engine || localStorage.getItem(ENGINE_KEY) || "off";
}

export function getVoiceAudioConstraints({ deviceId } = {}) {
  // Browser noise suppression stays on whenever our pipeline does not run
  // (native iOS, no AudioWorklet): never send a raw capture without any NS.
  const pipeline = isNoiseSuppressionEnabled() && typeof AudioWorkletNode !== "undefined";
  return { audio: captureConstraints(readVoiceProfile(), deviceId, { pipeline }), video: false };
}

// 3.7.15: the WASM binaries do not depend on an AudioContext, so they are loaded
// once and kept; the worklet modules belong to one context and are added again
// when a new context is created (the context is closed between voice sessions).
let wasmPromise = null;
let workletCtx = null;
let workletPromise = null;
let suppressorLibPromise = null;

/**
 * @sapphi-red/web-noise-suppressor, loaded only where Web Audio worklets exist.
 * The library defines its node classes as `class extends AudioWorkletNode` at module
 * level, so evaluating its chunk without the global throws a ReferenceError ("Can't find
 * variable: AudioWorkletNode", iPhone app on iOS 18.7, Dec 2026). Imported statically it
 * took every chunk that imports this file down with it (call hooks, voice panel, settings).
 * Null when worklets are missing or the chunk fails: callers then run the plain DSP chain
 * or send the raw mic, as wrapStreamWithNoiseSuppression already does without worklets.
 */
export function loadSuppressorLib() {
  if (typeof AudioWorkletNode === "undefined") return Promise.resolve(null);
  if (!suppressorLibPromise) {
    suppressorLibPromise = import("@sapphi-red/web-noise-suppressor").catch((err) => {
      console.warn("[NoiseSuppression] suppressor library failed to load:", err?.message || err);
      suppressorLibPromise = null;
      return null;
    });
  }
  return suppressorLibPromise;
}

const NO_WASM = Object.freeze({ lib: null, gtcrnWasm: null, rnnoiseWasm: null, speexWasm: null });

function ensureWasm() {
  if (!wasmPromise) {
    wasmPromise = loadSuppressorLib()
      .then((lib) => {
        if (!lib) {
          wasmPromise = null;
          return NO_WASM;
        }
        return Promise.all([
          lib.loadGtcrn({ url: gtcrnWasmPath }).catch(() => null),
          lib.loadRnnoise({ url: rnnoiseWasmPath, simdUrl: rnnoiseSimdWasmPath }).catch(() => null),
          lib.loadSpeex({ url: speexWasmPath }).catch(() => null),
        ]).then(([gtcrnWasm, rnnoiseWasm, speexWasm]) => ({ lib, gtcrnWasm, rnnoiseWasm, speexWasm }));
      })
      .catch((err) => {
        wasmPromise = null;
        throw err;
      });
  }
  return wasmPromise;
}

async function ensureAssets(ctx) {
  if (workletCtx !== ctx || !workletPromise) {
    workletCtx = ctx;
    workletPromise = Promise.allSettled([
      ctx.audioWorklet.addModule(gtcrnWorkletPath),
      ctx.audioWorklet.addModule(rnnoiseWorkletPath),
      ctx.audioWorklet.addModule(speexWorkletPath),
      ctx.audioWorklet.addModule(softGateWorkletPath),
    ]);
  }
  const [wasm] = await Promise.all([ensureWasm(), workletPromise]);
  return wasm;
}

function createContext() {
  const Ctor = typeof window !== "undefined" ? (window.AudioContext || window.webkitAudioContext) : null;
  if (!Ctor) return null;
  try {
    // 3.7.28: Firefox resamples every 44.1 kHz device into a forced 48 kHz
    // context (extra cost, artifacts): use the device rate there.
    return isFirefoxBrowser()
      ? new Ctor({ latencyHint: "interactive" })
      : new Ctor({ sampleRate: 48000, latencyHint: "interactive" });
  } catch {
    try {
      return new Ctor();
    } catch {
      return null;
    }
  }
}

/**
 * 3.7.27: create / resume the shared context SYNCHRONOUSLY, in the same turn as
 * the call / answer tap. Before this the context was created after `await
 * getUserMedia`, outside the user gesture; Chrome / Safari then kept it
 * "suspended" (resume() rejected or never settled, and the error was
 * swallowed), so a live, enabled, unmuted but SILENT track was sent: "ses
 * gitmiyor, izin verilmiş olsa bile".
 */
export function primeNoiseSuppressionContext() {
  if (!isNoiseSuppressionEnabled()) return null;
  if (typeof AudioWorkletNode === "undefined") return null;
  if (!sharedCtx || sharedCtx.state === "closed") {
    sharedCtx = createContext();
    workletCtx = null;
    workletPromise = null;
  }
  if (sharedCtx && sharedCtx.state !== "running") {
    try {
      const p = sharedCtx.resume();
      if (p && typeof p.catch === "function") p.catch(() => {});
    } catch {
      /* checked again after wrapping */
    }
  }
  return sharedCtx;
}

/** Resolve true once `ctx` runs, false after `timeoutMs` (resume rejected / ignored). */
export async function resumeContext(ctx, timeoutMs = 600) {
  if (!ctx) return false;
  if (ctx.state === "running") return true;
  if (ctx.state === "closed") return false;
  let timer = null;
  try {
    await Promise.race([
      Promise.resolve().then(() => ctx.resume()).catch(() => {}),
      new Promise((resolve) => { timer = setTimeout(resolve, timeoutMs); }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
  return ctx.state === "running";
}

async function ensureContext() {
  if (!sharedCtx || sharedCtx.state === "closed") {
    sharedCtx = createContext();
    workletCtx = null;
    workletPromise = null;
  }
  if (!sharedCtx) throw new Error("AudioContext unavailable");
  await resumeContext(sharedCtx);
  return sharedCtx;
}

const SUPPRESSORS = {
  gtcrn: (ctx, a) => a.lib && a.gtcrnWasm && new a.lib.GtcrnWorkletNode(ctx, { wasmBinary: a.gtcrnWasm, maxChannels: 1 }),
  rnnoise: (ctx, a) => a.lib && a.rnnoiseWasm && new a.lib.RnnoiseWorkletNode(ctx, { wasmBinary: a.rnnoiseWasm, maxChannels: 1 }),
  speex: (ctx, a) => a.lib && a.speexWasm && new a.lib.SpeexWorkletNode(ctx, { wasmBinary: a.speexWasm, maxChannels: 1 }),
};

/**
 * Soft gate (softGateWorklet.js): thresholds + hold decide, the gain glides
 * between 1 and a -30 dB floor (5 ms attack, 120 ms release). Never the old
 * hard cut to digital zero. Null when the worklet module did not load.
 */
function createGateNode(ctx, params = {}) {
  try {
    return new AudioWorkletNode(ctx, SOFT_GATE_PROCESSOR, {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 1,
      channelCountMode: "explicit",
      processorOptions: { ...gateSettings("on"), ...(params || {}) },
    });
  } catch {
    return null;
  }
}

/** First engine of `engines` that loads; none → plain DSP chain. */
function createSuppressor(ctx, assets, engines) {
  for (const engine of engines) {
    try {
      const node = SUPPRESSORS[engine]?.(ctx, assets);
      if (node) return { suppressor: node, engine };
    } catch (err) {
      console.warn(`[NoiseSuppression] ${engine} init failed:`, err?.message || err);
    }
  }
  return { suppressor: null, engine: "dsp" };
}

/**
 * Wrap a raw mic MediaStream with the best available suppressor.
 * Returns a new MediaStream whose audio track is processed. Keeps raw tracks alive.
 */
export async function wrapStreamWithNoiseSuppression(rawStream) {
  if (!rawStream?.getAudioTracks?.().length) return rawStream;
  if (!needsProcessing()) return rawStream;
  if (typeof AudioWorkletNode === "undefined") return rawStream;

  wrapsInFlight += 1;
  try {
    return await wrapInto(rawStream);
  } finally {
    wrapsInFlight -= 1;
  }
}

/**
 * Descall+ (noise_gate, mic_presets gain, mic_monitor) can need the Web Audio
 * chain even with noise suppression off. Free users: same as before.
 */
function needsProcessing() {
  if (isNativeIosApp()) return false;
  if (isNoiseSuppressionEnabled()) return true;
  try {
    return premiumMicChain().forceChain;
  } catch {
    return false;
  }
}

function currentPremiumChain() {
  try {
    return premiumMicChain();
  } catch {
    return { gain: 1, gate: null, monitor: { on: false, volume: 0 }, forceChain: false };
  }
}

async function wrapInto(rawStream) {
  disposeNoiseSuppressionSession({ stopRaw: false, keepContext: true });

  const ctx = await ensureContext();
  const assets = await ensureAssets(ctx).catch((err) => {
    console.warn("[NoiseSuppression] Asset load failed, using DSP fallback:", err?.message || err);
    return { gtcrnWasm: null, rnnoiseWasm: null, speexWasm: null };
  });

  const prefs = readVoiceProfile();
  const premium = currentPremiumChain();
  const source = ctx.createMediaStreamSource(rawStream);
  const destination = ctx.createMediaStreamDestination();
  // Descall+ mic gain (mic_presets): a GainNode right after the source, only when used.
  let inputGain = null;
  if (premium.gain !== 1 || premium.forceChain) {
    inputGain = ctx.createGain();
    inputGain.gain.value = premium.gain;
  }
  const highpass = createHighpass(ctx);
  const compressor = prefs.autoGainControl !== false ? createCompressor(ctx, agcCompressorSettings()) : null;

  // Noise suppression switched off (chain kept for Descall+ gain / gate /
  // monitor): no suppressor, plain DSP chain.
  const suppress = prefs.noiseMode !== "off";
  const order = pickSuppressorOrder({ firefox: isFirefoxBrowser(), cap: readEngineCap() });
  const { suppressor, engine } = suppress ? createSuppressor(ctx, assets, order.engines) : { suppressor: null, engine: "dsp" };
  const engineReason = suppress ? order.reason : "off";

  // Descall+ noise_gate: the user's threshold instead of the built-in one.
  const gate = createGateNode(ctx, premium.gate || gateSettings(prefs.noiseMode));

  // Level meters for the failsafe: raw mic, each worklet stage, and what
  // actually leaves the chain. Each read covers the whole watchdog tick.
  const meters = {
    raw: makeMeter(ctx),
    suppressed: makeMeter(ctx),
    gated: makeMeter(ctx),
    out: makeMeter(ctx),
  };
  // mic → (Descall+ gain) → highpass → neural/speex → soft gate → compressor → destination
  const graph = {
    source,
    inputGain,
    highpass,
    suppressor,
    gate,
    compressor,
    destination,
    meters: Object.fromEntries(Object.entries(meters).filter(([, m]) => m).map(([k, m]) => [k, m.node])),
    monitor: null,
  };
  const tail = linkVoiceChain(graph);

  const processedStream = destination.stream;
  // Preserve mute/enable state from raw track
  const rawTrack = rawStream.getAudioTracks()[0];
  const outTrack = processedStream.getAudioTracks()[0];
  if (rawTrack && outTrack) {
    outTrack.enabled = rawTrack.enabled;
    try {
      outTrack.contentHint = "speech";
    } catch {
      /* ignore */
    }
  }

  // Keep video tracks (if any) on the outgoing stream for video calls
  const out = new MediaStream([
    ...processedStream.getAudioTracks(),
    ...rawStream.getVideoTracks(),
  ]);

  activeSession = {
    id: ++sessionSeq,
    rawStream,
    processedStream: out,
    processedTrack: outTrack || null,
    graph,
    meters,
    engine,
    engineReason,
    underruns: 0,
    ctx,
    readRaw: meters.raw ? meters.raw.level : () => 0,
    readOut: meters.out ? meters.out.level : () => 0,
    fallback: null,
    // Descall+ live controls
    tail,
    monitor: null,
    gateKey: JSON.stringify(premium.gate || null),
  };
  watchWorklet(activeSession, suppressor, "suppressor");
  watchWorklet(activeSession, gate, "gate");
  lastFallbackReason = null;

  // The tap is over by now. If the context still does not run, the processed
  // track would be silent from the first frame: send the raw mic instead.
  if (!(await resumeContext(ctx, 400))) {
    console.warn(`[NoiseSuppression] AudioContext ${ctx.state}, sending the raw mic`);
    lastFallbackReason = "context-not-running";
    disposeNoiseSuppressionSession({ stopRaw: false, keepContext: true });
    return rawStream;
  }
  armFailsafe(activeSession);
  armSourceDrain(activeSession);
  applyMonitor(premium.monitor);

  try {
    localStorage.setItem(ENGINE_KEY, engine);
  } catch {
    /* ignore */
  }

  console.info(`[NoiseSuppression] Active engine: ${engine}`);
  return out;
}

/** Every AudioNode of the session's graph (stages + meters), for teardown. */
function graphNodes(session) {
  const g = session?.graph;
  if (!g) return [];
  return [g.source, g.inputGain, g.highpass, g.suppressor, g.gate, g.compressor, g.destination, ...Object.values(g.meters || {})].filter(Boolean);
}

/**
 * Analyser that reads the last METER_SAMPLES (~341 ms at 48 kHz, one whole
 * watchdog tick): `frames()` = 20 ms frame levels (speech vs clicks),
 * `level()` = RMS of the window (diagnostics, dead-stage check).
 */
function makeMeter(ctx) {
  try {
    const node = ctx.createAnalyser();
    node.fftSize = METER_SAMPLES;
    const buf = new Float32Array(node.fftSize);
    const frame = Math.max(64, Math.round((ctx.sampleRate || 48000) * FRAME_S));
    const read = () => {
      node.getFloatTimeDomainData(buf);
      return buf;
    };
    return {
      node,
      frames: () => frameLevels(read(), frame),
      level: () => rms(read()),
    };
  } catch {
    return null;
  }
}

/**
 * A worklet whose process() throws is silent for good (processorerror). The
 * suppressor steps down in place at once, a dead gate is taken out.
 */
function watchWorklet(session, node, kind) {
  if (!node || typeof node.addEventListener !== "function") return;
  const onError = () => {
    if (activeSession !== session || session.fallback) return;
    console.warn(`[NoiseSuppression] ${kind} worklet failed (processorerror)`);
    if (kind === "gate") dropGate(session, node);
    else if (session.graph?.suppressor === node) void downgradeEngine(session, { reason: "processor-error" });
  };
  try {
    node.addEventListener("processorerror", onError);
  } catch {
    /* the dead-stage check still sees it */
  }
}

/**
 * Stages to check for exact-zero output (dead worklet): the suppressor fed by
 * the raw mic, the gate fed by the suppressor (or the highpass).
 */
function stageLevels(session) {
  const { meters, graph } = session;
  if (!meters || !graph) return [];
  const out = [];
  const raw = meters.raw ? meters.raw.level() : 0;
  const supp = graph.suppressor && meters.suppressed ? meters.suppressed.level() : null;
  if (supp != null) out.push({ name: "suppressor", inRms: raw, outRms: supp });
  if (graph.gate && meters.gated) out.push({ name: "gate", inRms: supp != null ? supp : raw, outRms: meters.gated.level() });
  return out;
}

/**
 * Mic -> context delay drain (streamSourceDrain.js): Chromium's FIFO behind the
 * MediaStreamAudioSourceNode keeps whatever delay a capture burst or a clock
 * drift put in it for the rest of the call. In a quiet moment (every 20 ms frame
 * of the processed output's ~341 ms meter window under -50 dBFS), at most every
 * 20 s, a fresh source node for the
 * same capture replaces it: same chain, same processed track, no sender swap.
 */
function armSourceDrain(session) {
  if (typeof setInterval !== "function") return;
  const drain = createSourceDrain({
    isQuiet: () => {
      if (activeSession !== session || session.fallback || session.switching || !session.graph) return false;
      if (session.ctx?.state !== "running") return false;
      const out = session.meters?.out;
      return out ? framesAreQuiet(out.frames()) : false;
    },
    drain: () => swapSourceNode(session),
  });
  session.sourceDrain = drain;
  session.drainTimer = setInterval(() => drain.tick(), 350);
  session.drainTimer?.unref?.();
}

function stopSourceDrain(session) {
  if (session?.drainTimer) {
    try { clearInterval(session.drainTimer); } catch { /* ignore */ }
    session.drainTimer = null;
  }
}

/** New MediaStreamAudioSourceNode for the session's capture, wired where the old one was. */
function swapSourceNode(session) {
  const g = session?.graph;
  if (!g || !session.ctx || !session.rawStream) return false;
  let fresh;
  try {
    fresh = session.ctx.createMediaStreamSource(session.rawStream);
  } catch {
    return false;
  }
  const old = g.source;
  g.source = fresh;
  try {
    old?.disconnect();
  } catch {
    /* ignore */
  }
  try {
    session.tail = linkVoiceChain(g);
  } catch (err) {
    console.warn("[NoiseSuppression] source swap failed:", err?.message || err);
    g.source = old;
    try { fresh.disconnect(); } catch { /* ignore */ }
    try { session.tail = linkVoiceChain(g); } catch { /* ignore */ }
    return false;
  }
  session.sourceDrains = (session.sourceDrains || 0) + 1;
  return true;
}

/**
 * statechange (suspended / interrupted mid-call: device change, OS audio
 * interruption, sleep) → resume; if the context does not come back, switch
 * every sender to the raw mic. A dead worklet stage (processorerror, WASM
 * that never loaded) is replaced in place; speech swallowed for 3 s first
 * steps GTCRN down to RNNoise in place, then goes to the raw mic (watchdog in
 * micFailsafe.js).
 */
function armFailsafe(session) {
  const { ctx } = session;
  const watchdog = createSilenceWatchdog({
    readRaw: session.meters?.raw ? session.meters.raw.frames : () => 0,
    readOut: session.meters?.out ? session.meters.out.frames : () => 0,
    isEnabled: () => Boolean(session.processedTrack?.enabled),
    getCtxState: () => ctx.state,
    tryResume: () => { void resumeContext(ctx, 800); },
    onFallback: (reason) => onWatchdogFallback(session, reason),
    readClock: () => ctx.currentTime,
    // Chromium: real output glitches (the clock check misses them there).
    readUnderrunEvents: ctx.playbackStats ? () => ctx.playbackStats.underrunEvents : null,
    onUnderrun: (count) => { session.underruns = count; },
    onOverload: () => { void downgradeEngine(session); },
    readStages: () => stageLevels(session),
    onStageDead: (name) => {
      if (activeSession !== session || session.fallback) return;
      console.warn(`[NoiseSuppression] ${name} outputs nothing while fed, replacing it`);
      if (name === "gate") dropGate(session, session.graph?.gate);
      else void downgradeEngine(session, { reason: "dead" });
    },
  });
  session.watchdog = watchdog;
  session.onState = () => {
    if (activeSession !== session) return;
    if (ctx.state === "running" || ctx.state === "closed") return;
    void resumeContext(ctx, 800).then((ok) => {
      if (!ok && activeSession === session && !session.fallback) void fallbackToRawMic("context-suspended");
    });
  };
  try {
    ctx.addEventListener?.("statechange", session.onState);
  } catch {
    /* the watchdog still sees the state */
  }
  watchdog.start();
}

/**
 * Watchdog verdict. "processed-silent" with a suppressor that can step down
 * in place (GTCRN → RNNoise): no track swap, keep watching (true). Anything
 * else (or nothing left to step down to): the raw mic.
 */
function onWatchdogFallback(session, reason) {
  if (activeSession !== session || session.fallback) return false;
  if (reason === "processed-silent" && session.graph?.suppressor) {
    const next = stepDownEngine(session.engine, reason);
    if (next) {
      void downgradeEngine(session, { reason: "silent", to: next, persist: false });
      return true;
    }
  }
  void fallbackToRawMic(reason);
  return false;
}

/**
 * Give up on the processed track: the raw mic goes on the local stream and on
 * every live sender (DM, group and server voice peers), mute state kept.
 */
export async function fallbackToRawMic(reason = "manual") {
  const session = activeSession;
  if (!session || session.fallback) return false;
  const oldRaw = session.rawStream?.getAudioTracks?.()[0];
  const processedTrack = session.processedTrack;
  if (!oldRaw || !processedTrack || oldRaw.readyState === "ended") return false;
  session.fallback = reason;
  lastFallbackReason = reason;
  session.watchdog?.stop();
  // Levels at the moment we gave up (the meters go away with the graph).
  try {
    session.lastRawRms = Number(session.readRaw?.()) || 0;
    session.lastOutRms = Number(session.readOut?.()) || 0;
  } catch {
    /* ignore */
  }
  // Dec 2026: the capture we already hold goes out at once (echo cancellation
  // and AGC on, only our suppression gone), so the far end hears the voice
  // again without waiting for a new getUserMedia; the graph stops burning CPU.
  const peers = getLivePeerConnections();
  let switched = await swapToRawTrack({ stream: session.processedStream, processedTrack, rawTrack: oldRaw, peers });
  if (activeSession !== session) return false;
  teardownGraph(session);
  try { processedTrack.stop(); } catch { /* ignore */ }
  session.engine = "raw-fallback";
  session.engineReason = reason;
  // 3.7.28: that capture was opened with browser noise suppression OFF (our
  // pipeline did it): sent as is it hisses. Re-open it with the browser's own
  // NS / echo cancellation / AGC and swap again; keep the old one if that fails.
  const rawTrack = await reacquireProcessedRawTrack(oldRaw);
  if (activeSession !== session) {
    if (rawTrack !== oldRaw) try { rawTrack.stop(); } catch { /* ignore */ }
    return false;
  }
  if (rawTrack !== oldRaw) {
    switched = Math.max(switched, await swapToRawTrack({ stream: session.processedStream, processedTrack: oldRaw, rawTrack, peers: getLivePeerConnections() }));
    session.rawStream = new MediaStream([rawTrack, ...(session.rawStream?.getVideoTracks?.() || [])]);
    // The re-capture is the call's capture now (Settings reads the registry).
    replaceVoiceCapture(oldRaw, rawTrack);
    try { oldRaw.stop(); } catch { /* ignore */ }
  }
  console.warn(`[NoiseSuppression] ${reason}: switched ${switched} sender(s) to the raw mic`);
  try {
    window.dispatchEvent(new CustomEvent(MIC_FALLBACK_EVENT, { detail: { reason, switched } }));
  } catch {
    /* ignore */
  }
  return true;
}

/** Same device, browser NS + EC + AGC on. Falls back to applyConstraints, then the old track. */
async function reacquireProcessedRawTrack(oldRaw) {
  const browserNs = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  let deviceId;
  try {
    deviceId = oldRaw.getSettings?.().deviceId;
  } catch {
    deviceId = undefined;
  }
  try {
    const audio = {
      ...captureConstraints(readVoiceProfile(), deviceId, { pipeline: false }),
      ...browserNs,
      googNoiseSuppression: true,
      googEchoCancellation: true,
      googAutoGainControl: true,
    };
    const s = await navigator.mediaDevices.getUserMedia({ audio, video: false });
    const t = s.getAudioTracks()[0];
    if (t) {
      try { t.contentHint = "speech"; } catch { /* ignore */ }
      t.enabled = oldRaw.enabled;
      return t;
    }
  } catch (err) {
    console.warn("[NoiseSuppression] raw re-capture failed:", err?.name || err?.message || err);
  }
  try {
    await oldRaw.applyConstraints?.(browserNs);
  } catch {
    /* the old raw track is still better than silence */
  }
  return oldRaw;
}

function teardownGraph(session) {
  stopSourceDrain(session);
  if (session.monitor) {
    try { session.monitor.node.disconnect(); } catch { /* ignore */ }
    try { session.monitor.unregister?.(); } catch { /* ignore */ }
    session.monitor = null;
  }
  for (const node of graphNodes(session)) {
    try { node.disconnect?.(); } catch { /* ignore */ }
    try { node.destroy?.(); } catch { /* ignore */ }
  }
  session.graph = null;
  session.meters = null;
  session.readRaw = () => 0;
  session.readOut = () => 0;
}

/**
 * Replace the suppressor in place (same processed track, no sender swap):
 *   - "overload" (render clock falling behind, micFailsafe.js): GTCRN →
 *     RNNoise → DSP, remembered on this device;
 *   - "processor-error" / "dead" (the worklet died or its WASM never loaded,
 *     exact-zero output): next engine of the same ladder, remembered;
 *   - "silent" (speech swallowed for 3 s): GTCRN → RNNoise, this session only.
 */
async function downgradeEngine(session, { reason = "overload", to = undefined, persist = reason !== "silent" && pageInFront() } = {}) {
  if (activeSession !== session || session.fallback || !session.graph) return false;
  if (session.switching) return false;
  const next = to !== undefined ? to : stepDownEngine(session.engine, reason);
  if (!next) return false;
  session.switching = true;
  try {
    if (persist) writeEngineCap(next, reason);
    console.warn(`[NoiseSuppression] ${session.engine} → ${next} (${reason}${reason === "overload" ? `, ${session.underruns} underruns` : ""})`);
    const assets = next === "dsp" ? {} : await ensureWasm().catch(() => ({}));
    const g = session.graph;
    if (activeSession !== session || session.fallback || !g) return false;
    const { suppressor, engine } = next === "dsp" ? { suppressor: null, engine: "dsp" } : createSuppressor(session.ctx, assets, [next]);
    const old = g.suppressor;
    g.suppressor = suppressor;
    try {
      session.tail = linkVoiceChain(g);
    } catch (err) {
      console.warn("[NoiseSuppression] engine switch failed:", err?.message || err);
      g.suppressor = old;
      try { session.tail = linkVoiceChain(g); } catch { /* ignore */ }
      try { suppressor?.disconnect(); } catch { /* ignore */ }
      try { suppressor?.destroy?.(); } catch { /* ignore */ }
      return false;
    }
    if (old) {
      try { old.disconnect(); } catch { /* ignore */ }
      try { old.destroy?.(); } catch { /* ignore */ }
    }
    watchWorklet(session, suppressor, "suppressor");
    session.watchdog?.rearm?.();
    session.engine = engine;
    session.engineReason = reason;
    try { localStorage.setItem(ENGINE_KEY, engine); } catch { /* ignore */ }
    return true;
  } finally {
    session.switching = false;
  }
}

/** Take a dead soft gate out of the chain (the compressor still levels the voice). */
function dropGate(session, gate) {
  const g = session?.graph;
  if (!g || !gate || g.gate !== gate || session.fallback) return false;
  g.gate = null;
  try {
    session.tail = linkVoiceChain(g);
  } catch (err) {
    console.warn("[NoiseSuppression] gate removal failed:", err?.message || err);
    return false;
  }
  try { gate.disconnect(); } catch { /* ignore */ }
  try { gate.destroy?.(); } catch { /* ignore */ }
  session.gateDropped = true;
  session.watchdog?.rearm?.();
  return true;
}

/** Snapshot for the voice diagnostics (no personal data). */
export function getNoiseSuppressionDiagnostics() {
  const s = activeSession;
  let rawRms = null;
  let outRms = null;
  try {
    if (s?.readRaw && s.ctx?.state === "running") rawRms = Number(s.readRaw().toFixed(5));
    if (s?.readOut && s.ctx?.state === "running" && !s.fallback) outRms = Number(s.readOut().toFixed(5));
    if (s?.fallback) {
      rawRms = s.lastRawRms != null ? Number(s.lastRawRms.toFixed(5)) : null;
      outRms = s.lastOutRms != null ? Number(s.lastOutRms.toFixed(5)) : null;
    }
  } catch {
    /* ignore */
  }
  let captureSampleRate = null;
  try {
    captureSampleRate = s?.rawStream?.getAudioTracks?.()[0]?.getSettings?.().sampleRate ?? null;
  } catch {
    /* ignore */
  }
  return {
    enabled: isNoiseSuppressionEnabled(),
    engine: s?.engine || (lastFallbackReason ? "raw-fallback" : "off"),
    audioContextState: sharedCtx ? sharedCtx.state : "none",
    fallback: s?.fallback || lastFallbackReason || null,
    rawRms,
    processedRms: outRms,
    contextSampleRate: s?.ctx?.sampleRate ?? sharedCtx?.sampleRate ?? null,
    captureSampleRate,
    underruns: s?.underruns ?? null,
    engineReason: s?.engineReason || null,
    sourceDrains: s?.sourceDrains ?? 0,
  };
}

/**
 * Capture mic with optimized constraints and apply suppression when enabled.
 */
export async function acquireVoiceMicStream(extraConstraints = {}) {
  // Same turn as the tap, before getUserMedia yields. iOS will not resume
  // an AudioContext created later from the speaking-ring effect.
  claimVoiceAudioSession();
  primeVoiceActivity();
  primeNoiseSuppressionContext();
  const base = getVoiceAudioConstraints({
    deviceId: extraConstraints?.audio?.deviceId?.exact || extraConstraints?.deviceId,
  });
  const constraints = {
    ...base,
    ...extraConstraints,
    audio:
      typeof extraConstraints.audio === "object"
        ? { ...base.audio, ...extraConstraints.audio }
        : base.audio,
    video: extraConstraints.video ?? false,
  };

  const raw = await navigator.mediaDevices.getUserMedia(constraints);
  if (extraConstraints.voiceCapture !== false) registerVoiceCapture(raw);
  // Capture can suspend the context (CallKit / route change). Try again now
  // that the mic exists; didActivate retries if this one is ignored.
  primeVoiceActivity();
  try {
    raw.getAudioTracks().forEach((t) => {
      try {
        t.contentHint = "speech";
      } catch {
        /* ignore */
      }
    });
  } catch {
    /* ignore */
  }

  let stream = raw;
  if (needsProcessing()) {
    try {
      stream = await wrapStreamWithNoiseSuppression(raw);
    } catch (err) {
      console.warn("[NoiseSuppression] Wrap failed, using raw mic:", err?.message || err);
    }
  }
  if (extraConstraints.applyStoredMute !== false) applyStoredMute(stream);
  return stream;
}

/** The audio track the session currently sends (raw after a fallback). */
export function getNoiseSuppressionOutputTrack() {
  return activeSession?.processedStream?.getAudioTracks?.()?.[0] || null;
}

/** Id of the live session (null without one): who opened it can tell whether it is still theirs. */
export function getNoiseSuppressionSessionId() {
  return activeSession?.id ?? null;
}

/** Raw capture track behind the processed (noise-suppressed) one, if any. */
export function getNoiseSuppressionRawTrack() {
  return activeSession?.rawStream?.getAudioTracks?.()?.[0] || null;
}

export function disposeNoiseSuppressionSession({ stopRaw = true, keepContext = false } = {}) {
  if (!activeSession) return;
  applyMonitor({ on: false });
  const { rawStream } = activeSession;
  const nodes = graphNodes(activeSession);
  stopSourceDrain(activeSession);
  try {
    activeSession.watchdog?.stop();
    if (activeSession.onState) activeSession.ctx?.removeEventListener?.("statechange", activeSession.onState);
  } catch {
    /* ignore */
  }
  for (const node of nodes) {
    try {
      node.disconnect?.();
    } catch {
      /* ignore */
    }
    try {
      node.destroy?.();
    } catch {
      /* ignore */
    }
  }
  if (stopRaw && rawStream) {
    try {
      rawStream.getTracks().forEach((t) => t.stop());
    } catch {
      /* ignore */
    }
    // The microphone is off: the next acquire claims the voice type again.
    releaseVoiceAudioSession();
  }
  activeSession = null;
  if (!keepContext) suspendIdleContext();
}

/** Sync mute flag onto both processed + raw tracks. */
export function setNoiseSuppressedTrackEnabled(enabled) {
  const on = Boolean(enabled);
  if (activeSession?.processedStream) {
    activeSession.processedStream.getAudioTracks().forEach((t) => {
      t.enabled = on;
    });
  }
  if (activeSession?.rawStream) {
    activeSession.rawStream.getAudioTracks().forEach((t) => {
      t.enabled = on;
    });
  }
}

/**
 * Warm the noise-suppression files so a voice join is quick, WITHOUT creating an
 * AudioContext (3.7.15 idle CPU / RAM): a live context keeps Chromium's audio
 * render thread and the whole Audio Service process (~70 MB) up all session,
 * even with no call. WASM is loaded into memory; worklet scripts go into the
 * HTTP cache. The context is created on the first voice session.
 */
let workletsWarmed = false;

export function preloadNoiseSuppression() {
  if (!isNoiseSuppressionEnabled()) return;
  ensureWasm().catch(() => {});
  // HTTP-cache warm-up of the worklet scripts: once per page (boot, call hooks and
  // the voice panel all call this; each used to fetch the four files again).
  if (!workletsWarmed && typeof fetch === "function") {
    workletsWarmed = true;
    for (const url of [gtcrnWorkletPath, rnnoiseWorkletPath, speexWorkletPath, softGateWorkletPath]) {
      fetch(url).catch(() => {});
    }
  }
}

/**
 * Close the shared context when no voice session uses it, so the Audio Service
 * process can go away between calls (a suspended context still keeps it).
 */
export function suspendIdleContext() {
  if (activeSession || wrapsInFlight > 0 || !sharedCtx || sharedCtx.state === "closed") return;
  const ctx = sharedCtx;
  sharedCtx = null;
  workletCtx = null;
  workletPromise = null;
  try {
    const p = ctx.close();
    if (p && typeof p.catch === "function") p.catch(() => {});
  } catch {
    /* ignore */
  }
}

// ── Descall+ live changes (noise_gate, mic_presets gain, mic_monitor) ──────

/**
 * Hear yourself (mic_monitor): the processed signal goes to the context's own
 * output as well, through a GainNode. Lowest latency path (no extra element,
 * no network). Follows the call output device via the sink registry.
 */
function applyMonitor(monitor) {
  const session = activeSession;
  if (!session?.ctx || !session.tail) return;
  const want = Boolean(monitor?.on) && !session.fallback;
  if (!want) {
    if (session.monitor) {
      try { session.tail.disconnect(session.monitor.node); } catch { /* ignore */ }
      try { session.monitor.node.disconnect(); } catch { /* ignore */ }
      try { session.monitor.unregister?.(); } catch { /* ignore */ }
      session.monitor = null;
      if (session.graph) session.graph.monitor = null;
    }
    return;
  }
  if (!session.monitor) {
    const node = session.ctx.createGain();
    node.gain.value = 0;
    try {
      session.tail.connect(node);
      node.connect(session.ctx.destination);
    } catch {
      return;
    }
    let unregister = null;
    try { unregister = registerSinkContext(session.ctx); } catch { /* ignore */ }
    session.monitor = { node, unregister };
    if (session.graph) session.graph.monitor = node;
  }
  const vol = Math.max(0, Math.min(1, Number(monitor.volume) || 0));
  try {
    session.monitor.node.gain.setTargetAtTime(vol, session.ctx.currentTime, 0.02);
  } catch {
    session.monitor.node.gain.value = vol;
  }
}

/** Swap the gate node in place when the Descall+ threshold changes mid-call. */
function retuneGate(params) {
  const session = activeSession;
  const g = session?.graph;
  if (!session?.ctx || session.fallback || !g || !g.gate) return;
  const key = JSON.stringify(params || null);
  if (key === session.gateKey) return;
  const next = createGateNode(session.ctx, params || gateSettings(readVoiceProfile().noiseMode));
  if (!next) return;
  const old = g.gate;
  g.gate = next;
  try {
    session.tail = linkVoiceChain(g);
  } catch {
    g.gate = old;
    try { session.tail = linkVoiceChain(g); } catch { /* ignore */ }
    try { next.disconnect(); } catch { /* ignore */ }
    return;
  }
  try { old.disconnect(); } catch { /* ignore */ }
  try { old.destroy?.(); } catch { /* ignore */ }
  watchWorklet(session, next, "gate");
  session.watchdog?.rearm?.();
  session.gateKey = key;
}

export function applyPremiumMicSettings() {
  const session = activeSession;
  if (!session) return;
  const premium = currentPremiumChain();
  const inputGain = session.graph?.inputGain;
  if (inputGain) {
    try {
      inputGain.gain.setTargetAtTime(premium.gain, session.ctx.currentTime, 0.03);
    } catch {
      inputGain.gain.value = premium.gain;
    }
  }
  retuneGate(premium.gate);
  applyMonitor(premium.monitor);
}

/** The processed mic stream of the live session (level meters), or null. */
export function getActiveProcessedStream() {
  return activeSession?.processedStream || null;
}

try {
  onAudioSettings((key) => {
    if (key === "mic_presets" || key === "noise_gate" || key === "mic_monitor" || key === "*") applyPremiumMicSettings();
  });
} catch {
  /* non-browser test env */
}
