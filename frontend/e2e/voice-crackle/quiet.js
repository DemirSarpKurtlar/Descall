// Offline render of the voice chain with real speech (local only, never prod).
// quiet.mjs loads a speech file into /__speech, this page renders it through
// the suppressor chain at a given level and reports how much of the speech
// leaves the chain (per 20 ms frame, delay compensated) and whether the mic
// failsafe would have fired.
import { GtcrnWorkletNode, RnnoiseWorkletNode, loadGtcrn, loadRnnoise } from "@sapphi-red/web-noise-suppressor";
import gtcrnWasmPath from "@sapphi-red/web-noise-suppressor/gtcrn.wasm?url";
import gtcrnWorkletPath from "@sapphi-red/web-noise-suppressor/gtcrnWorklet.js?url";
import rnnoiseWasmPath from "@sapphi-red/web-noise-suppressor/rnnoise.wasm?url";
import rnnoiseSimdWasmPath from "@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url";
import rnnoiseWorkletPath from "@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url";
import softGateWorkletPath from "../../src/lib/softGateWorklet.js?url";
import { SOFT_GATE_PROCESSOR } from "../../src/lib/softGateWorklet.js";
import { agcCompressorSettings, gateSettings } from "../../src/lib/voiceProfile.js";
import { createSilenceWatchdog, frameLevels, METER_SAMPLES, rms } from "../../src/lib/micFailsafe.js";
import { createCompressor, createHighpass, linkVoiceChain } from "../../src/lib/voiceChain.js";

const SR = 48000;
const FRAME = 960; // 20 ms
let speech = null;
let wasm = null;

async function loadSpeech() {
  if (speech) return speech;
  const buf = await (await fetch("/__speech")).arrayBuffer();
  const ctx = new OfflineAudioContext(1, SR, SR);
  const decoded = await ctx.decodeAudioData(buf);
  speech = decoded.getChannelData(0).slice();
  return speech;
}

function frameRms(d, frame = FRAME) {
  const n = Math.floor(d.length / frame);
  const out = new Float32Array(n);
  for (let f = 0; f < n; f += 1) {
    let s = 0;
    for (let i = f * frame; i < (f + 1) * frame; i += 1) s += d[i] * d[i];
    out[f] = Math.sqrt(s / frame);
  }
  return out;
}

/** Active speech level: RMS over frames within 30 dB of the loudest frame. */
function activeLevel(d) {
  const fr = frameRms(d);
  const peak = Math.max(...fr);
  let s = 0; let n = 0;
  for (const v of fr) if (v > peak * 0.0316) { s += v * v; n += 1; }
  return Math.sqrt(s / Math.max(1, n));
}

function pinkNoise(len, amp, seed = 1, color = "pink") {
  let x = seed >>> 0;
  const rnd = () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296 * 2 - 1; };
  const out = new Float32Array(len);
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < len; i += 1) {
    const w = rnd();
    b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913;
    out[i] = color === "white" ? w : color === "brown" ? (b0 = b0 * 0.98 + w * 0.02) : b0 + b1 + b2 + w * 0.1848;
  }
  const r = rms(out);
  for (let i = 0; i < len; i += 1) out[i] *= amp / r;
  return out;
}

const db = (x) => 20 * Math.log10(Math.max(1e-9, x));

window.__run = async (opts = {}) => {
  const {
    dbfs = -48, noiseDbfs = null, engine = "gtcrn", lead = 1, mode = "current",
    clicks = false, seconds = null, speechOff = false, noiseColor = "pink",
  } = opts;
  const sp = await loadSpeech();
  if (!wasm) wasm = { gtcrn: await loadGtcrn({ url: gtcrnWasmPath }), rnnoise: await loadRnnoise({ url: rnnoiseWasmPath, simdUrl: rnnoiseSimdWasmPath }) };
  const body = seconds ? sp.subarray(0, Math.min(sp.length, Math.round(seconds * SR))) : sp;
  const scale = Math.pow(10, dbfs / 20) / activeLevel(body);
  const leadN = Math.round(lead * SR);
  const len = leadN + body.length + SR / 2;
  const clean = new Float32Array(len);
  if (!speechOff) for (let i = 0; i < body.length; i += 1) clean[leadN + i] = body[i] * scale;
  const mic = clean.slice();
  if (noiseDbfs != null) {
    const nz = pinkNoise(len, Math.pow(10, noiseDbfs / 20), 1, noiseColor);
    for (let i = Math.round((opts.noiseFrom || 0) * SR); i < len; i += 1) mic[i] += nz[i];
  }
  if (clicks) {
    // Keyboard-like clicks: 4 ms decaying bursts, ~6 per second, 20 dB over the speech level.
    let x = 7;
    const rnd = () => { x = (x * 1103515245 + 12345) >>> 0; return x / 4294967296; };
    const amp = Math.pow(10, (dbfs + 20) / 20);
    for (let t = 0; t < len - 400; t += Math.round(SR / 6 * (0.5 + rnd()))) {
      for (let i = 0; i < 200; i += 1) mic[t + i] += (rnd() * 2 - 1) * amp * Math.exp(-i / 40);
    }
  }
  if (opts.music != null) {
    // Game / music sound leaking into the mic: 300 ms harmonic notes, 60 ms gaps, at `music` dBFS.
    const amp = Math.pow(10, opts.music / 20) * 1.6;
    const notes = [220, 262, 330, 392, 294, 247, 349, 196];
    const step = Math.round(SR * 0.36);
    for (let t = 0, k = 0; t < len; t += step, k += 1) {
      const f0 = notes[k % notes.length];
      for (let i = 0; i < Math.min(Math.round(SR * 0.3), len - t); i += 1) {
        const env = Math.min(1, i / 480) * Math.exp(-i / (SR * 0.4));
        let v = 0;
        for (let h = 1; h <= 6; h += 1) v += Math.sin(2 * Math.PI * f0 * h * i / SR) / h;
        mic[t + i] += v * amp * env * 0.5;
      }
    }
  }

  const ctx = new OfflineAudioContext({ numberOfChannels: 4, length: len, sampleRate: SR });
  await ctx.audioWorklet.addModule(gtcrnWorkletPath);
  await ctx.audioWorklet.addModule(rnnoiseWorkletPath);
  await ctx.audioWorklet.addModule(softGateWorkletPath);
  const buf = ctx.createBuffer(1, len, SR);
  buf.copyToChannel(mic, 0);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const merger = ctx.createChannelMerger(4);
  merger.connect(ctx.destination);

  const makeSuppressor = (name) => {
    if (name === "gtcrn") return new GtcrnWorkletNode(ctx, { wasmBinary: wasm.gtcrn, maxChannels: 1 });
    if (name === "rnnoise") return new RnnoiseWorkletNode(ctx, { wasmBinary: wasm.rnnoise, maxChannels: 1 });
    if (name === "dead") { const g = ctx.createGain(); g.gain.value = 0; return g; } // a worklet that died: exact zeros
    if (name === "swallow") { const g = ctx.createGain(); g.gain.value = 0.002; return g; } // alive but -54 dB on everything
    return null;
  };
  const makeGate = (params) => new AudioWorkletNode(ctx, SOFT_GATE_PROCESSOR, {
    numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: "explicit",
    processorOptions: params,
  });
  // The shipped wiring (voiceChain.js); the merger channels are the meters.
  const taps = [0, 1, 2, 3].map((c) => { const g = ctx.createGain(); g.connect(merger, 0, c); return g; });
  const graph = {
    source: src,
    inputGain: opts.preGain ? ctx.createGain() : null,
    highpass: createHighpass(ctx),
    suppressor: makeSuppressor(engine),
    gate: makeGate({ ...gateSettings("on"), ...(opts.gate || {}) }),
    compressor: createCompressor(ctx, agcCompressorSettings()),
    destination: null,
    meters: { raw: taps[0], suppressed: taps[1], gated: taps[2], out: taps[3] },
  };
  if (graph.inputGain) graph.inputGain.gain.value = opts.preGain;
  if (!graph.suppressor) graph.meters.suppressed = null;
  linkVoiceChain(graph);
  if (!graph.suppressor) graph.highpass.connect(taps[1]);
  src.start();
  // The worklets compile their WASM asynchronously; an offline render would
  // otherwise race past them. Pause one quantum in and let them get ready.
  ctx.suspend(128 / SR).then(() => setTimeout(() => ctx.resume(), Number(opts.initWaitMs ?? 400)));
  const rendered = await ctx.startRendering();
  const ch = [0, 1, 2, 3].map((c) => rendered.getChannelData(c));

  // Delay of the chain (GTCRN frames): best envelope match within 120 ms.
  const envIn = frameRms(clean, 480);
  const envOut = frameRms(ch[3], 480);
  let best = 0; let bestScore = -Infinity;
  for (let lag = 0; lag <= 12; lag += 1) {
    let s = 0;
    for (let i = 0; i + lag < envOut.length; i += 1) s += envIn[i] * envOut[i + lag];
    if (s > bestScore) { bestScore = s; best = lag; }
  }
  const lagN = best * 480;
  const align = (d) => d.subarray(lagN);
  const cleanF = frameRms(clean);
  const level = Math.pow(10, dbfs / 20);
  const stages = { suppressed: frameRms(align(ch[1])), gated: frameRms(align(ch[2])), out: frameRms(align(ch[3])) };
  const stats = {};
  for (const [name, fr] of Object.entries(stages)) {
    const gains = [];
    let cut20 = 0; let cut40 = 0; let n = 0;
    for (let f = 0; f < Math.min(fr.length, cleanF.length); f += 1) {
      if (f * FRAME < leadN + SR * 0.5) continue; // skip the warm-up second
      if (cleanF[f] < level * 0.1) continue; // speech frames: within 20 dB of the speech level
      const g = db(fr[f]) - db(cleanF[f]);
      gains.push(g);
      n += 1;
      if (g < -20) cut20 += 1;
      if (g < -40) cut40 += 1;
    }
    gains.sort((a, b) => a - b);
    if (!n) { stats[name] = { medianGainDb: "-", p10GainDb: "-", cut20Pct: "-", cut40Pct: "-" }; continue; }
    stats[name] = {
      medianGainDb: +gains[Math.floor(gains.length / 2)].toFixed(1),
      p10GainDb: +gains[Math.floor(gains.length * 0.1)].toFixed(1),
      cut20Pct: +(cut20 / n * 100).toFixed(1),
      cut40Pct: +(cut40 / n * 100).toFixed(1),
    };
  }
  // First non-silent output sample (worklet warm-up).
  let firstOut = -1;
  for (let i = 0; i < ch[1].length; i += 1) if (Math.abs(ch[1][i]) > 1e-7) { firstOut = i; break; }

  // The failsafe: before (one 1024-sample snapshot per 250 ms tick) and now
  // (the whole tick as 20 ms frames + the dead-stage check).
  const runWatchdog = (framesMode) => {
    const events = []; let t = 0; let pos = 0;
    const snap = (d) => () => rms(d.subarray(Math.max(0, pos - 1024), pos));
    const frames = (d) => () => frameLevels(d.subarray(Math.max(0, pos - METER_SAMPLES), pos), 960);
    const level = (d) => rms(d.subarray(Math.max(0, pos - METER_SAMPLES), pos));
    const wd = createSilenceWatchdog({
      now: () => t, setTimer: () => 1, clearTimer: () => {},
      readRaw: framesMode ? frames(ch[0]) : snap(ch[0]),
      readOut: framesMode ? frames(ch[3]) : snap(ch[3]),
      readStages: framesMode ? () => [{ name: "suppressor", inRms: level(ch[0]), outRms: level(ch[1]) }, { name: "gate", inRms: level(ch[1]), outRms: level(ch[2]) }] : null,
      onStageDead: (name) => events.push(`dead-${name}@${(pos / SR).toFixed(1)}s`),
      // Now: the first verdict steps GTCRN down in place and keeps watching.
      onFallback: (r) => { events.push(`${r}@${(pos / SR).toFixed(1)}s`); return framesMode && events.length < 3; },
    });
    for (pos = 12000; pos < len; pos += 12000) { t += 250; if (wd.step() === null && wd.fired) break; }
    return events.length ? events.join(",") : "quiet";
  };
  const fired = runWatchdog(false);
  const firedNow = runWatchdog(true);

  const pct = (d) => { const fr = Array.from(frameRms(d.subarray(leadN + SR))).sort((a, b) => a - b); return [0, 0.1, 0.5, 0.9].map((p) => +db(fr[Math.floor(p * (fr.length - 1))]).toFixed(1)); };
  return {
    framesDb: { raw: pct(ch[0]), supp: pct(ch[1]), out: pct(ch[3]) },
    engine, mode, dbfs, noiseDbfs, noiseColor, clicks, music: opts.music ?? null, speechOff,
    lagMs: best * 10,
    warmupMs: firstOut < 0 ? null : Math.round(firstOut / SR * 1000),
    outSpeechDbfs: speechOff ? "-" : +db(activeLevel(align(ch[3]).subarray(leadN))).toFixed(1),
    ...Object.fromEntries(Object.entries(stats).map(([k, v]) => [k, v])),
    watchdog: fired,
    watchdogNow: firedNow,
  };
};
window.__ready = true;
