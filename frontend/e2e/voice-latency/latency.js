// Voice latency harness (local only, never prod). latency.mjs drives it.
//
// One measuring AudioContext `rec` makes a fake mic: voiced bursts (130 Hz
// harmonics, 3 ms attack, 300 ms on, 700 ms off) over a -66 dBFS noise floor.
// The generator is recorded directly (channel 0, the reference) and every
// path under test arrives in `rec` through createMediaStreamSource, so each
// channel's lag against channel 0 is the delay of that path in ms:
//
//   ch1  mic track itself (MediaStreamDestination -> MediaStreamSource hop)
//   ch2  the track the app sends (raw, or acquireVoiceMicStream processed)
//   ch3  remote track after a local RTCPeerConnection pair built with the
//        app's own helpers (RED + Opus fmtp, tuneAudioReceiver, ...)
//   ch4  receive graph of voiceGain.js (boost / 3D Ses) tapped after the limiter
//   ch5  same remote track through an extra AudioContext with no nodes (hop cost)
//
// Lags are found per burst (onset = envelope crossing 30 % of that channel's
// burst level), so a delay that grows during the run shows as a trend.
// Offline mode (`offline=1`) renders the single stages in an
// OfflineAudioContext and reports their algorithmic delay in samples.
import { GtcrnWorkletNode, RnnoiseWorkletNode, SpeexWorkletNode, loadGtcrn, loadRnnoise, loadSpeex } from "@sapphi-red/web-noise-suppressor";
import gtcrnWasmPath from "@sapphi-red/web-noise-suppressor/gtcrn.wasm?url";
import gtcrnWorkletPath from "@sapphi-red/web-noise-suppressor/gtcrnWorklet.js?url";
import rnnoiseWasmPath from "@sapphi-red/web-noise-suppressor/rnnoise.wasm?url";
import rnnoiseSimdWasmPath from "@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url";
import rnnoiseWorkletPath from "@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url";
import speexWasmPath from "@sapphi-red/web-noise-suppressor/speex.wasm?url";
import speexWorkletPath from "@sapphi-red/web-noise-suppressor/speexWorklet.js?url";
import softGateWorkletPath from "../../src/lib/softGateWorklet.js?url";
import stallWorkletPath from "./stallWorklet.js?url";
import { SOFT_GATE_PROCESSOR } from "../../src/lib/softGateWorklet.js";
import { agcCompressorSettings, gateSettings, tuneAudioReceiver } from "../../src/lib/voiceProfile.js";
import { createCompressor, createHighpass } from "../../src/lib/voiceChain.js";
import {
  acquireVoiceMicStream, disposeNoiseSuppressionSession, getNoiseSuppressionDiagnostics, setNoiseMode,
} from "../../src/lib/noiseSuppression.js";
import { attachLocalTracks, commitLocalDescription, createPeerConnection } from "../../src/lib/webrtcPeerFactory.js";
import { applyAdaptiveJitterBuffer } from "../../src/lib/adaptiveBitrate.js";
import { sampleConnectionStats } from "../../src/lib/connectionStats.js";
import { __playbackGraph, applyPlaybackGain, BOOST_LIMITER } from "../../src/lib/voiceGain.js";
import { PANNER, __setSpatialSupported, setSpatialEnabled, tagVoiceElement } from "../../src/lib/spatialVoice.js";

const SR = 48000;
const PERIOD_S = 1;
const BURST_S = 0.3;
const q = new URLSearchParams(location.search);

/** One period of the fake mic: a voiced burst then near silence. */
function burstPeriod(sr = SR, seconds = PERIOD_S) {
  const len = Math.round(sr * seconds);
  const d = new Float32Array(len);
  let seed = 7;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 * 2 - 1; };
  const burst = Math.round(sr * BURST_S);
  const attack = Math.round(sr * 0.003);
  const release = Math.round(sr * 0.03);
  let phase = 0;
  for (let i = 0; i < len; i += 1) {
    let env = 0;
    if (i < burst) env = i < attack ? i / attack : i > burst - release ? (burst - i) / release : 1;
    let s = 0;
    if (env > 0) {
      const f0 = 130 * (1 + 0.03 * Math.sin(2 * Math.PI * 5 * i / sr));
      phase += 2 * Math.PI * f0 / sr;
      for (let k = 1; k <= 28; k += 1) {
        const f = k * 130;
        // Crude vowel formants (/a/ ~ 750 / 1200 Hz) so it reads as speech.
        const formant = 1 + 3 * Math.exp(-(((f - 750) / 220) ** 2)) + 2 * Math.exp(-(((f - 1200) / 260) ** 2));
        s += Math.sin(k * phase) * formant / k;
      }
      s *= 0.055 * env;
    }
    d[i] = s + rnd() * 0.0005 * Math.sqrt(3);
  }
  return d;
}

/** 0.5 ms hop, 2 ms window RMS envelope. */
function envelope(d, sr = SR) {
  const hop = Math.round(sr * 0.0005);
  const win = Math.round(sr * 0.002);
  const n = Math.floor((d.length - win) / hop);
  const out = new Float32Array(Math.max(0, n));
  for (let f = 0; f < n; f += 1) {
    let s = 0;
    const o = f * hop;
    for (let i = o; i < o + win; i += 1) s += d[i] * d[i];
    out[f] = Math.sqrt(s / win);
  }
  return out;
}

const HOP_MS = 0.5;

/** Onsets (frame index) of the reference bursts. */
function onsets(env, minGapMs = 500) {
  const sorted = Array.from(env).sort((a, b) => a - b);
  const top = sorted[Math.floor(sorted.length * 0.9)] || 0;
  const thr = top * 0.3;
  const out = [];
  let last = -Infinity;
  for (let f = 1; f < env.length; f += 1) {
    if (env[f] >= thr && env[f - 1] < thr && (f - last) * HOP_MS > minGapMs) {
      out.push(f);
      last = f;
    }
  }
  return { list: out, thr };
}

/** Per-burst lag (ms) of `env` behind the reference onsets. */
function burstLags(env, refOnsets, maxMs = 900) {
  const sorted = Array.from(env).sort((a, b) => a - b);
  const top = sorted[Math.floor(sorted.length * 0.9)] || 0;
  const floor = sorted[Math.floor(sorted.length * 0.2)] || 0;
  if (top < 1e-5 || top < floor * 4) return { lags: [], level: top };
  const thr = floor + (top - floor) * 0.3;
  const lags = [];
  for (const o of refOnsets) {
    // Start a bit before the reference onset: never miss the burst we look for.
    let found = null;
    for (let f = o; f < Math.min(env.length, o + maxMs / HOP_MS); f += 1) {
      if (env[f] >= thr && (f === 0 || env[f - 1] < thr)) { found = f; break; }
    }
    if (found != null) lags.push((found - o) * HOP_MS);
  }
  return { lags, level: top };
}

function stats(lags) {
  if (!lags.length) return null;
  const s = [...lags].sort((a, b) => a - b);
  const third = Math.max(1, Math.floor(lags.length / 3));
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  return {
    n: lags.length,
    median: +s[Math.floor(s.length / 2)].toFixed(1),
    min: +s[0].toFixed(1),
    max: +s[s.length - 1].toFixed(1),
    firstThird: +avg(lags.slice(0, third)).toFixed(1),
    lastThird: +avg(lags.slice(-third)).toFixed(1),
  };
}

// ── Offline: algorithmic delay of each single stage ─────────────────────────

let wasm = null;
async function loadWasm() {
  if (!wasm) {
    const [g, r, s] = await Promise.all([
      loadGtcrn({ url: gtcrnWasmPath }),
      loadRnnoise({ url: rnnoiseWasmPath, simdUrl: rnnoiseSimdWasmPath }),
      loadSpeex({ url: speexWasmPath }),
    ]);
    wasm = { gtcrn: g, rnnoise: r, speex: s };
  }
  return wasm;
}

const STAGES = {
  highpass: (ctx) => createHighpass(ctx),
  rnnoise: (ctx, w) => new RnnoiseWorkletNode(ctx, { wasmBinary: w.rnnoise, maxChannels: 1 }),
  gtcrn: (ctx, w) => new GtcrnWorkletNode(ctx, { wasmBinary: w.gtcrn, maxChannels: 1 }),
  speex: (ctx, w) => new SpeexWorkletNode(ctx, { wasmBinary: w.speex, maxChannels: 1 }),
  gate: (ctx) => new AudioWorkletNode(ctx, SOFT_GATE_PROCESSOR, {
    numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: "explicit",
    processorOptions: gateSettings("on"),
  }),
  compressor: (ctx) => createCompressor(ctx, agcCompressorSettings()),
  limiter: (ctx) => {
    const n = ctx.createDynamicsCompressor();
    for (const [k, v] of Object.entries(BOOST_LIMITER)) n[k].value = v;
    return n;
  },
  panner: (ctx) => {
    const p = ctx.createPanner();
    for (const [k, v] of Object.entries(PANNER)) p[k] = v;
    p.positionX.value = 0; p.positionY.value = 0; p.positionZ.value = -2; // straight ahead, 2 m
    return p;
  },
};

async function offlineStage(name) {
  const w = await loadWasm();
  const seconds = 6;
  const ctx = new OfflineAudioContext(2, SR * seconds, SR);
  await Promise.all([gtcrnWorkletPath, rnnoiseWorkletPath, speexWorkletPath, softGateWorkletPath].map((u) => ctx.audioWorklet.addModule(u)));
  const period = burstPeriod();
  const buf = ctx.createBuffer(1, SR * seconds, SR);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i += 1) d[i] = period[i % period.length];
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const node = STAGES[name](ctx, w);
  const merger = ctx.createChannelMerger(2);
  src.connect(merger, 0, 0);
  src.connect(node);
  node.connect(merger, 0, 1);
  merger.connect(ctx.destination);
  src.start();
  // WASM worklets load asynchronously: let them finish before the audio starts mattering.
  ctx.suspend(0.05).then(() => new Promise((r) => setTimeout(r, 400))).then(() => ctx.resume());
  const out = await ctx.startRendering();
  const a = out.getChannelData(0);
  const b = out.getChannelData(1);
  // Waveform cross-correlation from 2 s on (sample-accurate; NS stages keep phase closely enough).
  const from = SR * 2;
  const n = SR * 3;
  let best = 0; let bestC = -Infinity;
  for (let lag = 0; lag <= 4000; lag += 1) {
    let c = 0;
    for (let i = from; i < from + n; i += 4) c += a[i] * b[i + lag];
    if (c > bestC) { bestC = c; best = lag; }
  }
  const envLag = stats(burstLags(envelope(b.subarray(from)), onsets(envelope(a.subarray(from))).list).lags);
  return { stage: name, xcorrSamples: best, xcorrMs: +(best / SR * 1000).toFixed(2), onsetMs: envLag?.median ?? null };
}

// ── Live ─────────────────────────────────────────────────────────────────────

async function inboundStats(pc) {
  const rep = await pc.getStats();
  let inb = null;
  let playout = null;
  rep.forEach((s) => {
    if (s.type === "inbound-rtp" && s.kind === "audio") inb = s;
    if (s.type === "media-playout") playout = s;
  });
  return { inb, playout };
}

/** Test stall node in `ctx` (pulled by the destination through a muted gain); `fire(ms)` blocks its render thread once. */
async function addStall(ctx) {
  await ctx.audioWorklet.addModule(stallWorkletPath);
  const node = new AudioWorkletNode(ctx, "descall-test-stall");
  const mute = ctx.createGain();
  mute.gain.value = 0;
  node.connect(mute);
  mute.connect(ctx.destination);
  return (ms) => node.port.postMessage(ms);
}

async function live() {
  const seconds = Number(q.get("seconds") || 20);
  const mode = q.get("mode") || "raw"; // raw | ns
  const rx = q.get("rx") || "element"; // element | boost | spatial
  const jbt = q.get("jbt"); // e.g. "120,null": jitterBufferTarget at 1/3, then reset at 2/3 of the run
  const quality = q.get("quality") || "good"; // quality fed to applyAdaptiveJitterBuffer / tuneAudioReceiver
  if (q.get("cap")) localStorage.setItem("descall:noiseSuppressionEngineCap", q.get("cap"));
  else localStorage.removeItem("descall:noiseSuppressionEngineCap");
  setNoiseMode(mode === "ns" ? "on" : "off");

  const rec = new AudioContext({ sampleRate: SR, latencyHint: "interactive" });
  await rec.resume();
  const period = burstPeriod();
  const buf = rec.createBuffer(1, period.length, SR);
  buf.getChannelData(0).set(period);
  const gen = rec.createBufferSource();
  gen.buffer = buf;
  gen.loop = true;
  const micDest = rec.createMediaStreamDestination();
  gen.connect(micDest);
  const micTrack = micDest.stream.getAudioTracks()[0];
  navigator.mediaDevices.getUserMedia = async () => new MediaStream([micTrack.clone()]);

  const CH = 6;
  const merger = rec.createChannelMerger(CH);
  const proc = rec.createScriptProcessor(4096, CH, 1);
  proc.channelCountMode = "explicit";
  proc.channelCount = CH;
  gen.connect(merger, 0, 0);
  const tap = (track, ch) => {
    const s = rec.createMediaStreamSource(new MediaStream([track]));
    s.connect(merger, 0, ch);
    return s;
  };
  tap(micTrack, 1);

  let sent;
  let engine = "raw";
  if (mode === "ns") {
    // Experiments on the noise-suppression context: nsRate=device drops the forced
    // 48 kHz, nsHint=<seconds> replaces latencyHint "interactive".
    const Native = window.AudioContext;
    if (q.get("nsRate") === "device" || q.get("nsHint") != null) {
      window.AudioContext = function PatchedAudioContext(opts = {}) {
        const o = { ...opts };
        if (q.get("nsRate") === "device") delete o.sampleRate;
        if (q.get("nsHint") != null) o.latencyHint = Number(q.get("nsHint"));
        return new Native(o);
      };
      window.AudioContext.prototype = Native.prototype;
    }
    const stream = await acquireVoiceMicStream({ applyStoredMute: false, voiceCapture: false });
    window.AudioContext = Native;
    sent = stream.getAudioTracks()[0];
    engine = getNoiseSuppressionDiagnostics().engine;
  } else {
    sent = (await navigator.mediaDevices.getUserMedia({ audio: true })).getAudioTracks()[0];
  }
  tap(sent, 2);

  // WebRTC pair with the app's helpers (RED first, tuned Opus fmtp, receiver tuning).
  const pc1 = createPeerConnection({ iceServers: [] });
  let resolveRemote;
  const remote = new Promise((resolve) => { resolveRemote = resolve; });
  // pc2 gets the app's ontrack wrapper (tuneAudioReceiver on every audio receiver).
  const pc2 = createPeerConnection({ iceServers: [], onTrack: (e) => resolveRemote({ track: e.track, receiver: e.receiver, stream: e.streams[0] }) });
  pc1.onicecandidate = (e) => e.candidate && pc2.addIceCandidate(e.candidate);
  pc2.onicecandidate = (e) => e.candidate && pc1.addIceCandidate(e.candidate);
  // video=1: a camera / screen-share-like video track next to the voice (noisy 1280x720 at 30 fps).
  let videoTimer = null;
  const tracks = [sent];
  if (q.get("video") === "1") {
    const canvas = document.createElement("canvas");
    canvas.width = 1280; canvas.height = 720;
    const g2 = canvas.getContext("2d");
    const img = g2.createImageData(1280, 720);
    videoTimer = setInterval(() => {
      for (let i = 0; i < img.data.length; i += 4) {
        const v = (Math.random() * 255) | 0;
        img.data[i] = v; img.data[i + 1] = v; img.data[i + 2] = v; img.data[i + 3] = 255;
      }
      g2.putImageData(img, 0, 0);
    }, 33);
    tracks.push(canvas.captureStream(30).getVideoTracks()[0]);
  }
  attachLocalTracks(pc1, new MediaStream(tracks));
  await commitLocalDescription(pc1, await pc1.createOffer());
  await pc2.setRemoteDescription(pc1.localDescription);
  await commitLocalDescription(pc2, await pc2.createAnswer());
  await pc1.setRemoteDescription(pc2.localDescription);
  const r = await remote;
  const sdpFmtp = (pc2.localDescription.sdp.match(/a=fmtp:\d+ minptime[^\r\n]*/) || [""])[0];
  const codec = (pc2.remoteDescription.sdp.match(/a=rtpmap:\d+ ([^\r\n]+)/) || [])[1];

  // The app plays every remote voice through an <audio> element.
  // rxsrc=producer: the element plays a track made by its own context (stallCtx=prod
  // can block it), standing in for a voice source that delivers in a burst.
  let prodCtx = null;
  let voiceStream = r.stream || new MediaStream([r.track]);
  if (q.get("rxsrc") === "producer") {
    prodCtx = new AudioContext({ sampleRate: SR, latencyHint: "interactive" });
    await prodCtx.resume();
    const ps = prodCtx.createMediaStreamSource(new MediaStream([micTrack.clone()]));
    const pd = prodCtx.createMediaStreamDestination();
    ps.connect(pd);
    voiceStream = pd.stream;
  }
  const el = document.createElement("audio");
  el.autoplay = true;
  el.srcObject = voiceStream;
  document.body.appendChild(el);
  await el.play().catch(() => {});
  tap(r.track, 3);

  if (rx === "boost" || rx === "spatial") {
    if (rx === "spatial") {
      __setSpatialSupported(true);
      tagVoiceElement(el, "peer-1");
      setSpatialEnabled(true, ["peer-1"]);
    }
    applyPlaybackGain(el, rx === "boost" ? 1.5 : 1);
    const g = __playbackGraph(el);
    if (g) {
      const d = g.ctx.createMediaStreamDestination();
      g.limiter.connect(d);
      tap(d.stream.getAudioTracks()[0], 4);
    }
  }
  // Breakout box (MediaStreamTrackProcessor -> MediaStreamTrackGenerator), no
  // AudioContext: what a frame-based pipeline would cost instead of the Web Audio hop.
  if (q.get("breakout") === "1" && typeof MediaStreamTrackProcessor !== "undefined" && typeof MediaStreamTrackGenerator !== "undefined") {
    const proc2 = new MediaStreamTrackProcessor({ track: micTrack.clone() });
    const gen2 = new MediaStreamTrackGenerator({ kind: "audio" });
    proc2.readable.pipeTo(gen2.writable).catch(() => {});
    tap(gen2, 4);
  }
  // Extra AudioContext with nothing in it: the cost of one more MediaStream -> Web Audio -> MediaStream hop.
  const hopCtx = new AudioContext();
  await hopCtx.resume();
  const hopSrc = hopCtx.createMediaStreamSource(new MediaStream([r.track]));
  const hopDst = hopCtx.createMediaStreamDestination();
  // stall=<ms>: block one context's render thread once, mid-run (FIFO build-up check).
  // stallCtx = hop (default, the context below) | rec (the fake mic's producer) | prod (rxsrc=producer).
  const stallCtx = q.get("stallCtx") || "hop";
  if (q.get("stall") && stallCtx !== "hop") {
    const fire = await addStall(stallCtx === "rec" ? rec : prodCtx);
    setTimeout(() => fire(Number(q.get("stall"))), (seconds * 1000) / 2);
  }
  let stallNode = null;
  if (q.get("stall") && stallCtx === "hop") {
    await hopCtx.audioWorklet.addModule(stallWorkletPath);
    stallNode = new AudioWorkletNode(hopCtx, "descall-test-stall");
    hopSrc.connect(stallNode);
    stallNode.connect(hopDst);
    setTimeout(() => stallNode.port.postMessage(Number(q.get("stall"))), (seconds * 1000) / 2);
    if (q.get("reprime") === "1") {
      // A new MediaStreamAudioSourceNode = a new sink with an empty FIFO.
      setTimeout(() => {
        const fresh = hopCtx.createMediaStreamSource(new MediaStream([r.track]));
        fresh.connect(stallNode);
        try { hopSrc.disconnect(); } catch { /* ignore */ }
      }, (seconds * 1000) / 2 + 3000);
    }
  } else {
    hopSrc.connect(hopDst);
  }
  const hopTap = tap(hopDst.stream.getAudioTracks()[0], 5);
  if (q.get("stall") && q.get("retap") === "1") {
    // Fresh consumer in `rec` for the hop output: is the extra delay in rec's own FIFO?
    setTimeout(() => {
      const fresh = rec.createMediaStreamSource(new MediaStream([hopDst.stream.getAudioTracks()[0]]));
      fresh.connect(merger, 0, 5);
      try { hopTap.disconnect(); } catch { /* ignore */ }
    }, (seconds * 1000) / 2 + 3000);
  }

  const chunks = Array.from({ length: CH }, () => []);
  proc.onaudioprocess = (e) => {
    for (let c = 0; c < CH; c += 1) chunks[c].push(new Float32Array(e.inputBuffer.getChannelData(c)));
  };
  merger.connect(proc);
  proc.connect(rec.destination);
  gen.start();

  // getStats once a second: delta jitter buffer delay per emitted sample.
  const timeline = [];
  let prev = null;
  const t0 = performance.now();
  let jbtStep = 0;
  const jbtPlan = jbt ? jbt.split(",") : [];
  const qualityPc = { current: null };
  let autoPrev = null;
  const autoLog = [];
  const iv = setInterval(async () => {
    const tSec = (performance.now() - t0) / 1000;
    // App behaviour per stats tick: applyAdaptiveJitterBuffer + tuneAudioReceiver.
    let q2 = quality;
    if (quality === "auto") {
      // Exactly what the hooks do on every stats tick.
      // fakeRtt=<ms>: the candidate pair reports this RTT (a far TURN relay), media untouched.
      const fakeRtt = q.get("fakeRtt");
      const statsPc = fakeRtt == null ? pc2 : {
        getStats: async () => {
          const rep = await pc2.getStats();
          const list = [];
          rep.forEach((e) => list.push(e.type === "candidate-pair" && e.state === "succeeded" ? { ...e, currentRoundTripTime: Number(fakeRtt) / 1000 } : e));
          return { forEach: (fn) => list.forEach(fn) };
        },
      };
      const res = await sampleConnectionStats(statsPc, autoPrev);
      if (res) {
        autoPrev = res.sample;
        q2 = res.jitterQuality !== undefined ? res.jitterQuality : res.quality;
        autoLog.push({ quality: res.quality, jitterQuality: res.jitterQuality, jitterMs: res.jitterMs, audioJitterMs: res.audioJitterMs, rttMs: res.rttMs });
      }
    }
    applyAdaptiveJitterBuffer(pc2, q2, qualityPc);
    tuneAudioReceiver(r.receiver, q2);
    if (jbtPlan.length && jbtStep < jbtPlan.length && tSec > ((jbtStep + 1) * seconds) / (jbtPlan.length + 1)) {
      const v = jbtPlan[jbtStep];
      r.receiver.jitterBufferTarget = v === "null" ? null : Number(v);
      jbtStep += 1;
    }
    const { inb, playout } = await inboundStats(pc2);
    if (inb && prev) {
      const dE = inb.jitterBufferEmittedCount - prev.jitterBufferEmittedCount;
      const row = {
        t: +tSec.toFixed(1),
        jbMs: dE > 0 ? +(((inb.jitterBufferDelay - prev.jitterBufferDelay) / dE) * 1000).toFixed(1) : null,
        jbTargetMs: dE > 0 && inb.jitterBufferTargetDelay != null ? +(((inb.jitterBufferTargetDelay - prev.jitterBufferTargetDelay) / dE) * 1000).toFixed(1) : null,
        jbMinMs: dE > 0 && inb.jitterBufferMinimumDelay != null ? +(((inb.jitterBufferMinimumDelay - prev.jitterBufferMinimumDelay) / dE) * 1000).toFixed(1) : null,
        procMs: inb.totalProcessingDelay != null && dE > 0 ? +(((inb.totalProcessingDelay - prev.totalProcessingDelay) / dE) * 1000).toFixed(1) : null,
        playoutMs: playout && prev.playout && playout.totalSamplesCount > prev.playout.totalSamplesCount
          ? +(((playout.totalPlayoutDelay - prev.playout.totalPlayoutDelay) / (playout.totalSamplesCount - prev.playout.totalSamplesCount)) * 1000).toFixed(1)
          : null,
        receiverTarget: r.receiver.jitterBufferTarget ?? null,
      };
      timeline.push(row);
    }
    prev = inb ? { ...inb, playout: playout ? { ...playout } : null } : prev;
  }, 1000);

  await new Promise((res) => setTimeout(res, seconds * 1000));
  clearInterval(iv);
  if (videoTimer) clearInterval(videoTimer);
  proc.disconnect();
  const join = (list) => { const n = list.reduce((k, c) => k + c.length, 0); const all = new Float32Array(n); let o = 0; for (const c of list) { all.set(c, o); o += c.length; } return all; };
  const data = chunks.map(join);
  const refEnv = envelope(data[0]);
  const ref = onsets(refEnv);
  // Skip the first 3 s (worklet load, ICE, NetEq start-up).
  const refList = ref.list.filter((f) => f * HOP_MS > 3000 && f * HOP_MS < (data[0].length / SR) * 1000 - 1000);
  const names = ["ref", "mic", "sent", "remote", q.get("breakout") === "1" ? "breakout" : "rxGraph", "extraCtxHop"];
  const lags = {};
  const levels = {};
  for (let c = 1; c < CH; c += 1) {
    const r2 = burstLags(envelope(data[c]), refList);
    lags[names[c]] = stats(r2.lags);
    levels[names[c]] = +(20 * Math.log10(Math.max(1e-9, r2.level))).toFixed(1);
  }
  // Lag over time of the remote channel (jitter buffer target experiments).
  const remoteSeries = burstLags(envelope(data[3]), refList).lags.map((v) => +v.toFixed(1));
  const hopSeries = burstLags(envelope(data[5]), refList).lags.map((v) => +v.toFixed(1));
  const sentSeries = burstLags(envelope(data[2]), refList).lags.map((v) => +v.toFixed(1));
  const rxSeries = burstLags(envelope(data[4]), refList).lags.map((v) => +v.toFixed(1));
  const diag = mode === "ns" ? getNoiseSuppressionDiagnostics() : null;
  const diagDrains = () => (diag ? diag.sourceDrains : null);
  const out = {
    mode, engine, rx, quality, jbt,
    codec, sdpFmtp,
    lags, levels, remoteSeries, hopSeries, sentSeries, rxSeries,
    sourceDrains: diagDrains(), autoLog: autoLog.slice(-6),
    timeline: timeline.filter((_, i) => i % Math.max(1, Math.floor(timeline.length / 12)) === 0),
    ctx: {
      rec: { base: +(rec.baseLatency * 1000).toFixed(1), output: +((rec.outputLatency || 0) * 1000).toFixed(1) },
      hop: { base: +(hopCtx.baseLatency * 1000).toFixed(1), output: +((hopCtx.outputLatency || 0) * 1000).toFixed(1), rate: hopCtx.sampleRate },
      ns: diag ? { rate: diag.contextSampleRate } : null,
      graph: (() => { const g = __playbackGraph(el); return g ? { base: +(g.ctx.baseLatency * 1000).toFixed(1), output: +((g.ctx.outputLatency || 0) * 1000).toFixed(1), panner: Boolean(g.panner) } : null; })(),
    },
  };
  disposeNoiseSuppressionSession();
  pc1.close(); pc2.close();
  return out;
}

window.__offline = async (names) => {
  const out = [];
  for (const n of names) out.push(await offlineStage(n));
  return out;
};
window.__live = live;
window.__ready = true;
