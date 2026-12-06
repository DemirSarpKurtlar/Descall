// Does a voice boost (> 100 %) still play a REMOTE WebRTC voice in Chromium?
// voiceGain.js (desktop) used createMediaElementSource(el) on an element whose
// srcObject is the remote MediaStream. Compares that with createMediaStreamSource
// on the same stream, for a remote track and for a local (non-WebRTC) track.
// Open through run.mjs with PAGE=boost.html. `appBoost*` = the app's
// applyPlaybackGain(el, 1.5) on a remote voice (tapped after its limiter).
import { applyPlaybackGain, releasePlaybackGain, __playbackGraph } from "../../src/lib/voiceGain.js";

function tone(ctx) {
  const osc = ctx.createOscillator();
  osc.frequency.value = 440;
  const g = ctx.createGain();
  g.gain.value = 0.3;
  const dest = ctx.createMediaStreamDestination();
  osc.connect(g).connect(dest);
  osc.start();
  return dest.stream;
}

async function remoteOf(stream) {
  const a = new RTCPeerConnection();
  const b = new RTCPeerConnection();
  a.onicecandidate = (e) => e.candidate && b.addIceCandidate(e.candidate).catch(() => {});
  b.onicecandidate = (e) => e.candidate && a.addIceCandidate(e.candidate).catch(() => {});
  stream.getTracks().forEach((t) => a.addTrack(t, stream));
  const got = new Promise((r) => { b.ontrack = (e) => r(e.streams[0] || new MediaStream([e.track])); });
  await a.setLocalDescription(await a.createOffer());
  await b.setRemoteDescription(a.localDescription);
  await b.setLocalDescription(await b.createAnswer());
  await a.setRemoteDescription(b.localDescription);
  return got;
}

async function peakOf(build, ms = 2500) {
  const ctx = new AudioContext();
  await ctx.resume();
  const node = await build(ctx);
  const g = ctx.createGain();
  g.gain.value = 1.5;
  const an = ctx.createAnalyser();
  node.connect(g).connect(an).connect(ctx.destination);
  const data = new Float32Array(an.fftSize);
  let peak = 0;
  const t0 = performance.now();
  while (performance.now() - t0 < ms) {
    await new Promise((r) => setTimeout(r, 100));
    an.getFloatTimeDomainData(data);
    for (const x of data) peak = Math.max(peak, Math.abs(x));
  }
  await ctx.close();
  return Math.round(peak * 1000) / 1000;
}

async function elementFor(stream) {
  const el = new Audio();
  el.srcObject = stream;
  await el.play().catch(() => {});
  return el;
}

async function run() {
  const src = new AudioContext();
  await src.resume();
  const local = tone(src);
  const remote = await remoteOf(tone(src));
  await new Promise((r) => setTimeout(r, 800));
  const out = {};
  out.remoteElementSource = await peakOf(async (ctx) => ctx.createMediaElementSource(await elementFor(remote)));
  out.remoteStreamSource = await peakOf(async (ctx) => {
    const el = await elementFor(remote);
    el.muted = true;
    return ctx.createMediaStreamSource(el.srcObject);
  });
  out.localElementSource = await peakOf(async (ctx) => ctx.createMediaElementSource(await elementFor(local)));
  out.localStreamSource = await peakOf(async (ctx) => ctx.createMediaStreamSource(local));
  const el = await elementFor(remote);
  applyPlaybackGain(el, 1.5);
  const graph = __playbackGraph(el);
  out.appBoostGraph = graph ? graph.mode || "element" : null;
  out.appBoostElementMuted = el.muted;
  if (graph) {
    const an = graph.ctx.createAnalyser();
    graph.limiter.connect(an);
    const data = new Float32Array(an.fftSize);
    let peak = 0;
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 100));
      an.getFloatTimeDomainData(data);
      for (const x of data) peak = Math.max(peak, Math.abs(x));
    }
    out.appBoostPeak = Math.round(peak * 1000) / 1000;
  }
  applyPlaybackGain(el, 0.5);
  out.appAfterLowerMuted = el.muted;
  out.appAfterLowerGraph = Boolean(__playbackGraph(el));
  releasePlaybackGain(el);
  window.__result = out;
}

window.__run = run;
window.__ready = true;
