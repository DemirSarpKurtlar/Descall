// Bundled by run.cjs into the lib harness page: the real browser-layer modules on a
// real in-page WebRTC loopback (two RTCPeerConnections), real <audio>, real getUserMedia.
import { createVoicePlayback } from "../../src/lib/voicePlayback.js";
import { createPeerSilenceTracker, readInboundAudio } from "../../src/lib/peerAudioHealth.js";
import { captureMicWithFallback, createMicLossWatch } from "../../src/lib/micRecovery.js";
import { swapMicTrack } from "../../src/lib/callAudioDevices.js";
import { createVoiceTabLock } from "../../src/lib/voiceTabLock.js";
import { createWorkerTimers } from "../../src/lib/workerTimers.js";

const guard = createVoicePlayback({ log: () => {} });
guard.install();
const wakes = [];
guard.onWake((w) => wakes.push(w.reason));
window.__guard = guard;
window.__wakes = wakes;

function tone(ctx, freq = 440) {
  const osc = ctx.createOscillator();
  osc.frequency.value = freq;
  const dst = ctx.createMediaStreamDestination();
  osc.connect(dst);
  osc.start();
  return dst.stream;
}

async function loopback(sendStream) {
  const a = new RTCPeerConnection();
  const b = new RTCPeerConnection();
  a.onicecandidate = (e) => e.candidate && b.addIceCandidate(e.candidate);
  b.onicecandidate = (e) => e.candidate && a.addIceCandidate(e.candidate);
  const got = new Promise((resolve) => { b.ontrack = (e) => resolve(e); });
  const senders = sendStream.getTracks().map((t) => a.addTrack(t, sendStream));
  await a.setLocalDescription(await a.createOffer());
  await b.setRemoteDescription(a.localDescription);
  await b.setLocalDescription(await b.createAnswer());
  await a.setRemoteDescription(b.localDescription);
  const ev = await got;
  let negotiations = 0;
  a.onnegotiationneeded = () => { negotiations += 1; };
  return { a, b, ev, senders, negotiations: () => negotiations };
}

// 1. Autoplay: a remote WebRTC stream on an <audio> without user activation.
window.autoplayStep1 = async () => {
  const ctx = new AudioContext();
  const link = await loopback(tone(ctx));
  const el = document.createElement("audio");
  el.autoplay = true;
  el.playsInline = true;
  document.body.appendChild(el);
  el.srcObject = new MediaStream([link.ev.track]);
  window.__autoplay = { el, ctx, link };
  guard.registerContext(ctx); // created without a gesture: "suspended" until the next tap
  const result = await guard.play(el, { source: "server", peerId: "p1", receiver: link.ev.receiver });
  return { result, paused: el.paused, snapshot: guard.getSnapshot(), ctxState: ctx.state, armed: guard.isGestureArmed() };
};
// Runs by itself on load: Playwright's evaluate() grants user activation, so the
// refusal must happen before the test touches the page. The result goes to the console.
window.addEventListener("load", () => {
  if (location.search.includes("bare")) return;
  window.autoplayStep1().then((r) => console.log(`STEP1 ${JSON.stringify(r)}`));
});
window.__resumes = 0;
document.addEventListener("resume", () => { window.__resumes += 1; });
window.autoplayStep2 = async () => {
  await new Promise((r) => setTimeout(r, 300));
  const { el, ctx } = window.__autoplay;
  return { paused: el.paused, snapshot: guard.getSnapshot(), ctxState: ctx.state, armed: guard.isGestureArmed() };
};

// 2. Devices: an exact deviceId that is gone, and a replaceTrack swap without renegotiation.
window.devices = async () => {
  const out = {};
  try {
    await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: "gone-usb-mic" } } });
    out.exactError = "none";
  } catch (err) {
    out.exactError = err.name;
  }
  const res = await captureMicWithFallback((c) => navigator.mediaDevices.getUserMedia(c), { audio: { deviceId: { exact: "gone-usb-mic" }, echoCancellation: { ideal: true } } });
  out.fellBack = res.fellBack;
  out.liveAfterFallback = res.stream.getAudioTracks()[0]?.readyState;
  out.aec = res.stream.getAudioTracks()[0]?.getSettings?.().echoCancellation;
  const local = res.stream;
  const link = await loopback(local);
  const before = link.a.getSenders()[0].track;
  let fired = 0;
  const changed = new Promise((resolve) => {
    navigator.mediaDevices.addEventListener("devicechange", async () => {
      fired += 1;
      const swap = await swapMicTrack({
        pc: link.a,
        stream: local,
        acquire: (id) => captureMicWithFallback((c) => navigator.mediaDevices.getUserMedia(c), { audio: id ? { deviceId: { exact: id } } : true }).then((r) => r.stream),
        deviceId: "headset-that-left",
      });
      resolve(swap);
    }, { once: true });
  });
  navigator.mediaDevices.dispatchEvent(new Event("devicechange"));
  const swap = await changed;
  await new Promise((r) => setTimeout(r, 300));
  out.devicechangeFired = fired;
  out.replaced = swap.replaced;
  out.senderTrackChanged = link.a.getSenders()[0].track !== before && link.a.getSenders()[0].track === swap.track;
  out.oldStopped = before.readyState;
  out.negotiations = link.negotiations();
  out.signalingState = link.a.signalingState;
  // Capture ends under us (unplugged / revoked): the loss watch sees it.
  const lost = [];
  const w = createMicLossWatch({ getTrack: () => local.getAudioTracks()[0], onLost: (e) => lost.push(e.reason), log: () => {} });
  w.refresh();
  local.getAudioTracks()[0].stop();
  local.getAudioTracks()[0].dispatchEvent(new Event("ended"));
  out.lossReported = lost;
  out.permissionState = w.permissionState();
  w.dispose();
  return out;
};

// 3. Visibility / bfcache / freeze: paused audio resumes and the hooks are woken.
window.visibility = async (phase) => {
  const { el } = window.__autoplay;
  if (phase === "hide") {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
    el.pause();
    return { paused: el.paused, wakes: [...wakes] };
  }
  if (phase === "show") {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
    await new Promise((r) => setTimeout(r, 300));
    return { paused: el.paused, wakes: [...wakes] };
  }
  if (phase === "bfcache") {
    el.pause();
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    await new Promise((r) => setTimeout(r, 300));
    return { paused: el.paused, wakes: [...wakes] };
  }
  return { paused: el.paused, wakes: [...wakes], resumes: window.__resumes };
};

// 4. Silent peer: an unmuted sender whose track sends digital silence vs a live tone.
window.silence = async () => {
  const ctx = new AudioContext();
  const silentSrc = tone(ctx);
  silentSrc.getAudioTracks()[0].enabled = false; // sends silence frames, packets keep flowing
  const live = await loopback(tone(ctx, 300));
  const silent = await loopback(silentSrc);
  for (const l of [live, silent]) {
    const el = new Audio();
    el.srcObject = new MediaStream([l.ev.track]);
    el.muted = true;
    await el.play().catch(() => {});
  }
  const tracker = createPeerSilenceTracker({ silentMs: 6000 });
  const verdicts = { live: [], silent: [] };
  const start = Date.now();
  while (Date.now() - start < 9500) {
    await new Promise((r) => setTimeout(r, 1000));
    for (const [name, l] of [["live", live], ["silent", silent]]) {
      const inbound = readInboundAudio(await l.ev.receiver.getStats(), l.ev.receiver);
      verdicts[name].push(tracker.sample(name, { inbound }));
    }
  }
  return verdicts;
};

// 5. Two tabs.
window.tabLock = (id) => {
  window.__taken = [];
  window.__lock = createVoiceTabLock({ tabId: id, onTakenOver: (e) => window.__taken.push(e.kind) });
  return true;
};
window.claim = (kind) => window.__lock.claim(kind);
window.taken = () => window.__taken;

// 6. Worker timers fire.
window.workerTimers = () => new Promise((resolve) => {
  const t = createWorkerTimers();
  const at = performance.now();
  let n = 0;
  const id = t.setInterval(() => {
    n += 1;
    if (n === 3) {
      t.clearInterval(id);
      resolve({ worker: t.worker, ticks: n, ms: Math.round(performance.now() - at) });
    }
  }, 100);
});
