// Live (real-time AudioContext) check of the real pipeline with real speech:
// the fake mic plays /__speech at a level, acquireVoiceMicStream wraps it
// (noiseSuppression.js as shipped), and both the raw mic and the processed
// track are recorded side by side in one context. Local only.
import {
  acquireVoiceMicStream, disposeNoiseSuppressionSession, getNoiseSuppressionDiagnostics,
  MIC_FALLBACK_EVENT, setNoiseMode, setNoiseSuppressedTrackEnabled,
} from "../../src/lib/noiseSuppression.js";

const q = new URLSearchParams(location.search);
const DBFS = Number(q.get("dbfs") || -48);
const NOISE = q.get("noise") != null ? Number(q.get("noise")) : null;
const SECONDS = Number(q.get("seconds") || 20);
const MUTE_AT = q.get("muteAt") ? q.get("muteAt").split(",").map(Number) : []; // pairs: off,on seconds
const SPEECH_OFF = q.get("speechOff") === "1";
const CLICKS = q.get("clicks") === "1";
setNoiseMode(q.get("ns") || "on");
if (q.get("cap")) localStorage.setItem("descall:noiseSuppressionEngineCap", q.get("cap"));
else localStorage.removeItem("descall:noiseSuppressionEngineCap");

const db = (x) => 20 * Math.log10(Math.max(1e-9, x));
function frameRms(d, frame) {
  const n = Math.floor(d.length / frame);
  const out = new Float32Array(n);
  for (let f = 0; f < n; f += 1) {
    let s = 0;
    for (let i = f * frame; i < (f + 1) * frame; i += 1) s += d[i] * d[i];
    out[f] = Math.sqrt(s / frame);
  }
  return out;
}

let fake = null;
async function makeFakeMic() {
  const ctx = new AudioContext({ sampleRate: 48000 });
  const data = await (await fetch("/__speech")).arrayBuffer();
  const decoded = await ctx.decodeAudioData(data);
  const sp = decoded.getChannelData(0);
  const fr = frameRms(sp, 960);
  const peak = Math.max(...fr);
  let s = 0; let n = 0;
  for (const v of fr) if (v > peak * 0.0316) { s += v * v; n += 1; }
  const level = Math.sqrt(s / n);
  const len = sp.length;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  const k = Math.pow(10, DBFS / 20) / level;
  if (!SPEECH_OFF) for (let i = 0; i < len; i += 1) d[i] = sp[i] * k;
  // Noise-free copy: speech frames are picked from it, never from the noisy mic.
  const clean = d.slice();
  if (NOISE != null) {
    const a = Math.pow(10, NOISE / 20) * Math.sqrt(3);
    for (let i = 0; i < len; i += 1) d[i] += (Math.random() * 2 - 1) * a;
  }
  if (CLICKS) {
    const amp = Math.pow(10, (DBFS + 20) / 20);
    for (let t = 0; t < len - 400; t += Math.round(48000 / 6 * (0.5 + Math.random()))) {
      for (let i = 0; i < 200; i += 1) d[t + i] += (Math.random() * 2 - 1) * amp * Math.exp(-i / 40);
    }
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  const dest = ctx.createMediaStreamDestination();
  src.connect(dest);
  src.start();
  return { ctx, track: dest.stream.getAudioTracks()[0], clean };
}
navigator.mediaDevices.getUserMedia = async () => {
  if (!fake) fake = await makeFakeMic();
  return new MediaStream([fake.track.clone()]);
};

async function run() {
  const rec = new AudioContext({ sampleRate: 48000 });
  let fallback = null;
  const t0 = performance.now();
  window.addEventListener(MIC_FALLBACK_EVENT, (e) => { fallback = { reason: e.detail?.reason, atMs: Math.round(performance.now() - t0) }; });
  const stream = await acquireVoiceMicStream({ applyStoredMute: false });
  const acquiredMs = Math.round(performance.now() - t0);
  const engine = getNoiseSuppressionDiagnostics().engine;
  // Record raw mic (fake track) and what the call would send, side by side.
  const merger = rec.createChannelMerger(2);
  const proc = rec.createScriptProcessor(4096, 2, 2);
  const rawSrc = rec.createMediaStreamSource(new MediaStream([fake.track]));
  rawSrc.connect(merger, 0, 0);
  let cur = null; let outSrc = null;
  const attach = () => {
    const t = stream.getAudioTracks()[0];
    if (!t || t === cur) return;
    try { outSrc?.disconnect(); } catch { /* ignore */ }
    cur = t;
    outSrc = rec.createMediaStreamSource(new MediaStream([t]));
    outSrc.connect(merger, 0, 1);
  };
  attach();
  const iv = setInterval(attach, 50);
  merger.connect(proc);
  proc.connect(rec.destination);
  const raw = []; const out = [];
  proc.onaudioprocess = (e) => { raw.push(new Float32Array(e.inputBuffer.getChannelData(0))); out.push(new Float32Array(e.inputBuffer.getChannelData(1))); };
  for (let i = 0; i < MUTE_AT.length; i += 2) {
    setTimeout(() => setNoiseSuppressedTrackEnabled(false), MUTE_AT[i] * 1000);
    setTimeout(() => setNoiseSuppressedTrackEnabled(true), MUTE_AT[i + 1] * 1000);
  }
  await new Promise((r) => setTimeout(r, SECONDS * 1000));
  clearInterval(iv);
  proc.disconnect();
  const diag = getNoiseSuppressionDiagnostics();
  const join = (list) => { const n = list.reduce((k, c) => k + c.length, 0); const all = new Float32Array(n); let o = 0; for (const c of list) { all.set(c, o); o += c.length; } return all; };
  const R = join(raw); const O = join(out);
  // Warm-up: first 20 ms frame where the sent track carries anything while raw has signal.
  const fR = frameRms(R, 960); const fO = frameRms(O, 960);
  let firstOut = -1;
  for (let f = 0; f < fO.length; f += 1) if (fO[f] > 1e-6) { firstOut = f; break; }
  let firstRaw = -1;
  for (let f = 0; f < fR.length; f += 1) if (fR[f] > 1e-6) { firstRaw = f; break; }
  // Lag of the chain, then speech-frame gains after the first second.
  const eR = frameRms(R, 480); const eO = frameRms(O, 480);
  let best = 0; let bestScore = -Infinity;
  for (let lag = 0; lag <= 30; lag += 1) {
    let s = 0;
    for (let i = 200; i + lag < eO.length; i += 1) s += eR[i] * eO[i + lag];
    if (s > bestScore) { bestScore = s; best = lag; }
  }
  const lagF = Math.round(best / 2);
  const level = Math.pow(10, DBFS / 20);
  // Where the recording sits in the looped clean speech: best envelope match.
  // Speech frames come from that clean copy: with noise 14 dB under the speech
  // the noisy mic puts pause frames within 20 dB of the speech level, and the
  // suppressor removing that noise read as "speech cut" (Dec 2026: ~11 % for
  // GTCRN, 96-99 % of those frames were pauses).
  const fC = frameRms(fake.clean, 960);
  const L = fC.length;
  let off = 0;
  if (!SPEECH_OFF && L) {
    let bestOff = -Infinity;
    const span = Math.min(fR.length, 1500);
    for (let o = 0; o < L; o += 1) {
      let sc = 0;
      for (let i = 50; i < span; i += 1) sc += fR[i] * fC[(i + o) % L];
      if (sc > bestOff) { bestOff = sc; off = o; }
    }
  }
  const isSpeech = (f) => !SPEECH_OFF && L > 0 && fC[(f + off) % L] >= level * 0.1;
  const gains = []; let cut20 = 0; let cut40 = 0;
  const muted = (f) => { const t = f * 0.02; for (let i = 0; i < MUTE_AT.length; i += 2) if (t >= MUTE_AT[i] - 0.2 && t <= MUTE_AT[i + 1] + 0.5) return true; return false; };
  for (let f = 50; f + lagF < fO.length; f += 1) {
    if (!isSpeech(f) || muted(f)) continue;
    const g = db(fO[f + lagF]) - db(fR[f]);
    gains.push(g);
    if (g < -20) cut20 += 1;
    if (g < -40) cut40 += 1;
  }
  gains.sort((a, b) => a - b);
  const n = Math.max(1, gains.length);
  // Longest run of speech frames cut > 40 dB (what the other side hears as a cut-out).
  let run = 0; let longest = 0;
  for (let f = 50; f + lagF < fO.length; f += 1) {
    if (!isSpeech(f) || muted(f)) continue;
    if (db(fO[f + lagF]) - db(fR[f]) < -40) { run += 1; longest = Math.max(longest, run); } else run = 0;
  }
  disposeNoiseSuppressionSession();
  return {
    engine, finalEngine: diag.engine, acquiredMs,
    warmupMs: firstOut < 0 ? null : (firstOut - Math.max(0, firstRaw)) * 20,
    lagMs: best * 10,
    medianGainDb: gains.length ? +gains[Math.floor(n / 2)].toFixed(1) : null,
    p10GainDb: gains.length ? +gains[Math.floor(n * 0.1)].toFixed(1) : null,
    cut20Pct: +(cut20 / n * 100).toFixed(1), cut40Pct: +(cut40 / n * 100).toFixed(1),
    longestCutMs: longest * 20,
    fallback, underruns: diag.underruns,
  };
}
window.__live = run;
window.__ready = true;
