// node src/lib/micFailsafe.selftest.mjs — 3.7.27 "ses gitmiyor": the processed
// (noise-suppressed) mic track is never sent silent.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSilenceWatchdog, pickSuppressorOrder, rms, swapToRawTrack, OVERLOAD_UNDERRUNS, WARMUP_MS, SILENCE_WINDOW_MS, SUSPENDED_MS, TICK_MS } from "./micFailsafe.js";

assert.equal(rms(new Float32Array([0, 0, 0])), 0);
assert.ok(Math.abs(rms(new Float32Array([0.5, -0.5])) - 0.5) < 1e-9);

function drive(opts, ticks) {
  let t = 0;
  const reasons = [];
  const wd = createSilenceWatchdog({ now: () => t, onFallback: (r) => reasons.push(r), setTimer: () => 1, clearTimer: () => {}, ...opts });
  for (let i = 0; i < ticks; i += 1) { t += TICK_MS; wd.step(); }
  return { reasons, wd };
}
const n = (ms) => Math.ceil(ms / TICK_MS) + 1;

// 1) talking, processed output silent for 3 s → fallback once.
let r = drive({ readRaw: () => 0.02, readOut: () => 0 }, n(SILENCE_WINDOW_MS) + 10);
assert.deepEqual(r.reasons, ["processed-silent"]);
// 2) processed output fine → never.
r = drive({ readRaw: () => 0.02, readOut: () => 0.01 }, 100);
assert.deepEqual(r.reasons, []);
// 3) nobody talks (raw quiet) → never.
r = drive({ readRaw: () => 0.0005, readOut: () => 0 }, 100);
assert.deepEqual(r.reasons, []);
// 4) muted (track disabled) → never, even with raw signal.
r = drive({ readRaw: () => 0.02, readOut: () => 0, isEnabled: () => false }, 100);
assert.deepEqual(r.reasons, []);
// 5) short silence under the window → no fallback.
r = drive({ readRaw: () => 0.02, readOut: () => 0 }, n(SILENCE_WINDOW_MS) - 3);
assert.deepEqual(r.reasons, []);
// 6) context suspended and resume does not help → fallback; resume was tried first.
let resumes = 0;
r = drive({ readRaw: () => 0, readOut: () => 0, getCtxState: () => "suspended", tryResume: () => { resumes += 1; } }, n(SUSPENDED_MS) + 2);
assert.deepEqual(r.reasons, ["context-suspended"]);
assert.equal(resumes, 1);
// 7) context suspended then resumed in time → no fallback.
{
  let t = 0; let state = "suspended"; const reasons = [];
  const wd = createSilenceWatchdog({ now: () => t, readRaw: () => 0.02, readOut: () => 0.01, getCtxState: () => state, onFallback: (x) => reasons.push(x), setTimer: () => 1, clearTimer: () => {} });
  for (let i = 0; i < 3; i += 1) { t += TICK_MS; wd.step(); }
  state = "running";
  for (let i = 0; i < 40; i += 1) { t += TICK_MS; wd.step(); }
  assert.deepEqual(reasons, []);
}
// 8) iOS "interrupted" counts as not running.
r = drive({ readRaw: () => 0, readOut: () => 0, getCtxState: () => "interrupted" }, n(SUSPENDED_MS) + 2);
assert.deepEqual(r.reasons, ["context-suspended"]);

// swapToRawTrack: stream + every sender, mute kept, closed pcs skipped.
function track(id, enabled = true) { return { id, enabled, kind: "audio", readyState: "live" }; }
function stream(tracks) {
  const list = [...tracks];
  return { getAudioTracks: () => list.filter((t) => t.kind === "audio"), removeTrack: (t) => list.splice(list.indexOf(t), 1), addTrack: (t) => list.push(t), _list: list };
}
function pc(tracks, state = "connected") {
  const senders = tracks.map((t) => ({ track: t, async replaceTrack(nt) { this.track = nt; } }));
  return { connectionState: state, signalingState: state === "closed" ? "closed" : "stable", getSenders: () => senders, senders };
}
{
  const processed = track("p", false); // muted
  const raw = track("r", true);
  const video = { id: "v", kind: "video" };
  const s = stream([processed, video]);
  const a = pc([processed, video]);
  const b = pc([processed]);
  const closed = pc([processed], "closed");
  const switched = await swapToRawTrack({ stream: s, processedTrack: processed, rawTrack: raw, peers: [a, b, closed] });
  assert.equal(switched, 2);
  assert.equal(raw.enabled, false, "mute state kept");
  assert.deepEqual(s.getAudioTracks().map((t) => t.id), ["r"]);
  assert.equal(a.senders[0].track, raw);
  assert.equal(a.senders[1].track, video, "video sender untouched");
  assert.equal(closed.senders[0].track, processed);
}

// Wiring in noiseSuppression.js (source shape; the browser e2e covers behavior).
const src = readFileSync(new URL("./noiseSuppression.js", import.meta.url), "utf8");
const acquire = src.slice(src.indexOf("export async function acquireVoiceMicStream"));
assert.ok(acquire.indexOf("primeNoiseSuppressionContext()") > -1 && acquire.indexOf("primeNoiseSuppressionContext()") < acquire.indexOf("navigator.mediaDevices.getUserMedia"), "context is created / resumed before getUserMedia (user gesture)");
assert.match(src, /if \(!\(await resumeContext\(ctx, 400\)\)\)[\s\S]{0,300}return rawStream;/, "a context that does not run → raw mic");
assert.match(src, /addEventListener\?\.\("statechange"/, "statechange handler");
assert.match(src, /getLivePeerConnections\(\)/, "fallback reaches every live sender");
assert.doesNotMatch(src.slice(src.indexOf("async function ensureContext"), src.indexOf("const SUPPRESSORS = {")), /catch \{\s*\/\* ignore \*\/\s*\}/, "resume failure no longer swallowed");

// Noise gate safe for quiet mics.
const { gateSettings } = await import("./voiceProfile.js");
assert.ok(gateSettings("on").openThreshold <= -58, "default gate opens for quiet mics");
assert.ok(gateSettings("on").closeThreshold < gateSettings("on").openThreshold);

// 3.7.28 "cızırtı": relative silence rule.
// 9) quiet room, steady -53.5 dBFS background removed by the suppressor → never (kaantos' diag).
r = drive({ readRaw: () => 0.0021, readOut: () => 0 }, 200);
assert.deepEqual(r.reasons, [], "steady quiet background never triggers the raw fallback");
// 10) quiet SPEECH (syllables over the floor) swallowed by the gate → fallback.
{
  let i = 0;
  r = drive({ readRaw: () => ((i++ % 4) < 2 ? 0.0006 : 0.004), readOut: () => 0 }, 200);
  assert.deepEqual(r.reasons, ["processed-silent"], "quiet speech swallowed → raw mic");
}
// 11) suppressor attenuates 30 dB (< 40 dB) → not silent.
{
  let i = 0;
  r = drive({ readRaw: () => ((i++ % 4) < 2 ? 0.001 : 0.02), readOut: () => 0.02 * 0.0316 }, 200);
  assert.deepEqual(r.reasons, []);
}
// 12) under the absolute floor (-70 dBFS) → never.
r = drive({ readRaw: () => 0.0002, readOut: () => 0 }, 200);
assert.deepEqual(r.reasons, []);

// Underruns: audio clock falls behind the wall clock → counted; OVERLOAD_UNDERRUNS in 10 s → onOverload once per burst.
{
  let t = 0; let audio = 0; const under = []; const over = [];
  const wd = createSilenceWatchdog({ now: () => t, readRaw: () => 0.02, readOut: () => 0.01, readClock: () => audio, onUnderrun: (n) => under.push(n), onOverload: (n) => over.push(n), setTimer: () => 1, clearTimer: () => {} });
  // Warm-up stalls (worklet compile) are not counted.
  for (let i = 0; i < 4; i += 1) { t += TICK_MS; audio += 0.01; wd.step(); }
  assert.equal(under.length, 0, "warm-up ignored");
  for (let i = 0; i < Math.ceil(WARMUP_MS / TICK_MS) + 20; i += 1) { t += TICK_MS; audio += TICK_MS / 1000; wd.step(); }
  assert.equal(under.length, 0, "healthy clock: no underruns");
  // Chunk jitter (±30 ms, not accumulating) is not an underrun.
  for (let i = 0; i < 40; i += 1) { t += TICK_MS; audio += TICK_MS / 1000 + (i % 2 ? 0.03 : -0.03); wd.step(); }
  assert.equal(under.length, 0, "render jitter ignored");
  for (let i = 0; i < OVERLOAD_UNDERRUNS; i += 1) { t += TICK_MS; audio += TICK_MS / 1000 - 0.06; wd.step(); }
  assert.equal(wd.underruns, OVERLOAD_UNDERRUNS);
  assert.deepEqual(over, [OVERLOAD_UNDERRUNS]);
  // Slow clock skew (0.1 %) is not an underrun.
  const before = wd.underruns;
  for (let i = 0; i < 40; i += 1) { t += TICK_MS; audio += (TICK_MS / 1000) * 0.999; wd.step(); }
  assert.equal(wd.underruns, before);
}

// Engine order: Firefox / measured overload never start on GTCRN.
assert.deepEqual(pickSuppressorOrder({}).engines, ["rnnoise", "speex"], "GTCRN is never a default stage (16 kHz model: muffled voice)");
for (const o of [{}, { firefox: true }, { cap: "rnnoise" }, { cap: "dsp" }]) assert.equal(pickSuppressorOrder(o).engines.includes("gtcrn"), false);
assert.equal(pickSuppressorOrder({ firefox: true }).engines[0], "rnnoise");
assert.equal(pickSuppressorOrder({ firefox: true }).reason, "firefox");
assert.equal(pickSuppressorOrder({ cap: "rnnoise" }).engines.includes("gtcrn"), false);
assert.deepEqual(pickSuppressorOrder({ cap: "dsp" }).engines, []);

// Browser NS only off when our pipeline processes the capture.
const { captureConstraints } = await import("./voiceProfile.js");
assert.equal(captureConstraints({ noiseMode: "on" }, undefined).noiseSuppression.ideal, false);
assert.equal(captureConstraints({ noiseMode: "on" }, undefined, { pipeline: false }).noiseSuppression.ideal, true, "raw / native iOS capture keeps browser NS");
assert.equal(captureConstraints({ noiseMode: "on" }, undefined, { pipeline: false }).googNoiseSuppression, true);
assert.equal(captureConstraints({ noiseMode: "off" }, undefined, { pipeline: false }).noiseSuppression.ideal, false, "user turned NS off");

// Wiring (source shape).
const fb = src.slice(src.indexOf("export async function fallbackToRawMic"), src.indexOf("/** Snapshot for the voice diagnostics"));
assert.match(fb, /reacquireProcessedRawTrack\(oldRaw\)/, "fallback re-captures the raw mic");
assert.match(fb, /noiseSuppression: true/, "re-capture with browser NS on");
assert.match(fb, /teardownGraph\(session\)/, "processed graph disconnected on fallback");
assert.match(fb, /processedTrack\.stop\(\)/);
assert.match(src, /isFirefoxBrowser\(\)\s*\?\s*new Ctor\(\{ latencyHint: "interactive" \}\)/, "Firefox uses the device sample rate");
assert.match(src, /pickSuppressorOrder\(\{ firefox: isFirefoxBrowser\(\), cap: readEngineCap\(\) \}\)/);
assert.match(src, /onOverload: \(\) => \{ void downgradeEngine\(session\); \}/);
const diagSrc = src.slice(src.indexOf("export function getNoiseSuppressionDiagnostics"));
for (const k of ["contextSampleRate", "captureSampleRate", "underruns", "engineReason", "processedRms"]) assert.match(diagSrc, new RegExp(`\\b${k}\\b[:,]`), `diag has ${k}`);
assert.match(src, /return \/\\bFirefox\\\/\\d\+\/\.test/, "Firefox detection by UA");

console.log("micFailsafe.selftest ok");

// Polish (calls-07): Chromium's playbackStats.underrunEvents feed the overload
// detector (the render clock stays in step there, so the clock check misses it).
{
  let t = 0;
  let events = 0;
  let overloads = 0;
  const counts = [];
  const wd = createSilenceWatchdog({
    now: () => t, setTimer: () => 1, clearTimer: () => {},
    readRaw: () => 0.02, readOut: () => 0.02,
    readUnderrunEvents: () => events,
    onUnderrun: (n) => counts.push(n),
    onOverload: () => { overloads += 1; },
  });
  // Warm-up glitches (device start) are ignored.
  for (let i = 0; i < Math.ceil(WARMUP_MS / TICK_MS); i += 1) { t += TICK_MS; events += 1; wd.step(); }
  assert.equal(wd.underruns, 0);
  // Then 1 glitch per second: 4 within 10 s → overload once.
  for (let i = 0; i < 20; i += 1) { t += TICK_MS; if (i % 4 === 0) events += 1; wd.step(); }
  assert.ok(wd.underruns >= OVERLOAD_UNDERRUNS);
  assert.equal(overloads, 1);
  // A counter reset (new context) is not a burst.
  const before = wd.underruns;
  events = 0; t += TICK_MS; wd.step();
  assert.equal(wd.underruns, before);
}
console.log("micFailsafe.selftest underrun events ok");

// Dec 2026: raw-fallback ended 9 of 22 noise-suppressed sessions. The watchdog
// read one 21 ms snapshot per 250 ms tick, so key presses / clicks / a fan
// switching on counted as "speech swallowed" (a healthy suppressor removes
// them 60-70 dB). Offline, real GTCRN chain (e2e/voice-crackle/quiet.mjs):
// typing without talking → processed-silent at 19 s before, quiet now; real
// speech at -26..-54 dBFS passes (median -0.6 dB at -48 dBFS).
{
  const { frameLevels, speechLikeTick, stepDownEngine, DEAD_MS, DEAD_OUT_MAX, DEAD_IN_MIN } = await import("./micFailsafe.js");
  // frameLevels: 20 ms frames, tail dropped, a short buffer = one level.
  const buf = new Float32Array(960 * 3 + 10);
  buf.fill(0.5, 960, 1920);
  assert.deepEqual(frameLevels(buf, 960).map((x) => +x.toFixed(3)), [0, 0.5, 0]);
  assert.equal(frameLevels(new Float32Array([0.5, -0.5]), 960).length, 1);
  assert.deepEqual(frameLevels(null), []);

  const FR = 17; // 20 ms frames per meter read (16384 samples at 48 kHz)
  const quietRoom = 0.0003; // -70 dBFS
  const clickTick = () => Array.from({ length: FR }, (_, i) => (i === 7 ? 0.03 : quietRoom));
  const flatNoise = (lvl) => Array.from({ length: FR }, (_, i) => lvl * (1 + 0.05 * Math.sin(i)));
  const speechTick = (lvl) => Array.from({ length: FR }, (_, i) => lvl * (0.25 + 0.75 * Math.abs(Math.sin(i * 0.7))));

  // speechLikeTick: a click (1 of 17 frames) is not speech, a flat new noise
  // is not speech, a syllable pattern is; a single number keeps the old rule.
  assert.equal(speechLikeTick(clickTick(), quietRoom), false, "a click is not speech");
  assert.equal(speechLikeTick(flatNoise(0.01), quietRoom), false, "a fan / vacuum that just switched on is flat");
  assert.equal(speechLikeTick(speechTick(0.004), quietRoom), true, "quiet speech (-48 dBFS) is speech");
  assert.equal(speechLikeTick(speechTick(0.004), 0.004), false, "under its own floor: not speech");
  assert.equal(speechLikeTick(0.02, 0.001), true, "single level: 3.7.28 rule");
  assert.equal(speechLikeTick(0.0002, 0), false, "single level under the absolute floor");

  const driveFrames = (opts, ticks) => {
    let t = 0;
    const reasons = [];
    const dead = [];
    const wd = createSilenceWatchdog({
      now: () => t,
      onFallback: (x) => { reasons.push(x); return opts.keep ? opts.keep(x) : undefined; },
      onStageDead: (x) => dead.push(x),
      setTimer: () => 1,
      clearTimer: () => {},
      ...opts,
    });
    for (let i = 0; i < ticks; i += 1) { t += TICK_MS; wd.step(); }
    return { reasons, dead, wd };
  };
  // A minute of typing while silent, every click removed by the suppressor → never.
  let q = driveFrames({ readRaw: clickTick, readOut: () => Array(FR).fill(1e-7) }, 240);
  assert.deepEqual(q.reasons, [], "typing without talking never swaps the mic");
  // The same clicks seen as one snapshot each (the pre-Dec-2026 meter) counted.
  q = drive({ readRaw: () => 0.03, readOut: () => 1e-7 }, 240);
  assert.deepEqual(q.reasons, ["processed-silent"], "a snapshot that caught a click counted as speech");
  // The meter starts empty (zeros for the first reads): those frames never pull
  // the floor down, so a -70 dBFS room + key clicks right after start is not
  // speech either (live harness, Chromium: GTCRN stepped down with nobody talking).
  {
    const roomClicks = () => Array.from({ length: FR }, (_, i) => (i === 3 || i === 11 ? 0.0033 : 0.00031 * (1 + 0.04 * Math.sin(i * 2.1))));
    let k = 0;
    q = driveFrames({ readRaw: () => (k++ < 2 ? Array(FR).fill(0) : roomClicks()), readOut: () => Array(FR).fill(2e-6) }, 240);
    assert.deepEqual(q.reasons, [], "startup zeros + quiet room + clicks never read as swallowed speech");
    assert.ok(q.wd.last().floor > 0.0002, "floor = the room, not the empty meter");
  }
  // A fan switching on (flat, 30 dB over the room) removed by the suppressor → never.
  q = driveFrames({ readRaw: () => flatNoise(0.01), readOut: () => Array(FR).fill(1e-6) }, 240);
  assert.deepEqual(q.reasons, []);
  // Quiet speech really swallowed → processed-silent after the window.
  q = driveFrames({ readRaw: () => speechTick(0.004), readOut: () => Array(FR).fill(0) }, n(SILENCE_WINDOW_MS) + 2);
  assert.deepEqual(q.reasons, ["processed-silent"]);
  // Quiet speech passing (suppressor -1 dB) → never.
  q = driveFrames({ readRaw: () => speechTick(0.004), readOut: () => speechTick(0.0036) }, 240);
  assert.deepEqual(q.reasons, []);
  // onFallback true = fixed in place (stepped down): keeps watching, can fire again.
  q = driveFrames({ readRaw: () => speechTick(0.004), readOut: () => Array(FR).fill(0), keep: () => true }, 3 * n(SILENCE_WINDOW_MS));
  assert.ok(q.reasons.length >= 2 && !q.wd.fired, "stepped down in place, still watching");
  // Anything else = given up: once, then stopped.
  q = driveFrames({ readRaw: () => speechTick(0.004), readOut: () => Array(FR).fill(0), keep: () => false }, 3 * n(SILENCE_WINDOW_MS));
  assert.deepEqual(q.reasons, ["processed-silent"]);
  assert.ok(q.wd.fired);

  // Dead stage: exact-zero output while fed, judged only after the worklet warm-up.
  const stage = (inRms, outRms) => () => [{ name: "suppressor", inRms, outRms }];
  const warmTicks = Math.ceil(WARMUP_MS / TICK_MS);
  const deadTicks = Math.ceil(DEAD_MS / TICK_MS);
  const roomOnly = { readRaw: () => 0.0005, readOut: () => 0 };
  q = driveFrames({ ...roomOnly, readStages: stage(0.004, 0) }, warmTicks + deadTicks - 1);
  assert.deepEqual(q.dead, [], "no verdict during the worklet warm-up (WASM still compiling)");
  q = driveFrames({ ...roomOnly, readStages: stage(0.004, 0) }, warmTicks + deadTicks + 1);
  assert.deepEqual(q.dead, ["suppressor"], "dead suppressor found 1 s after the warm-up, no talking needed");
  assert.deepEqual(q.reasons, [], "the room alone never reads as swallowed speech");
  // One verdict per swap: a new warm-up starts after it.
  q = driveFrames({ ...roomOnly, readStages: stage(0.004, 0) }, warmTicks + deadTicks + 3);
  assert.deepEqual(q.dead, ["suppressor"]);
  // A live suppressor leaves room noise far down, never exact zero (-110 dBFS in → ~-137 out).
  assert.ok(1.4e-7 > DEAD_OUT_MAX);
  q = driveFrames({ ...roomOnly, readStages: stage(0.004, 1.4e-7) }, 200);
  assert.deepEqual(q.dead, [], "deep suppression is not death");
  // No input (digital silence, unplugged) → no verdict.
  assert.ok(0.000003 < DEAD_IN_MIN);
  q = driveFrames({ ...roomOnly, readStages: stage(0.000003, 0) }, 200);
  assert.deepEqual(q.dead, []);
  // Muted → never.
  q = driveFrames({ readRaw: () => 0.01, readOut: () => 0, isEnabled: () => false, readStages: stage(0.01, 0) }, 200);
  assert.deepEqual(q.dead, []);
  assert.deepEqual(q.reasons, []);
  // rearm() (a stage was swapped) restarts the warm-up.
  {
    let t = 0;
    const dead = [];
    const wd = createSilenceWatchdog({ now: () => t, ...roomOnly, readStages: stage(0.004, 0), onStageDead: (x) => dead.push(x), setTimer: () => 1, clearTimer: () => {} });
    for (let i = 0; i < warmTicks + deadTicks - 1; i += 1) { t += TICK_MS; wd.step(); }
    wd.rearm();
    for (let i = 0; i < warmTicks + deadTicks - 1; i += 1) { t += TICK_MS; wd.step(); }
    assert.deepEqual(dead, [], "rearm restarts the warm-up");
  }

  // Ladder: dead / overload / processorerror walk GTCRN → RNNoise → DSP in
  // place; swallowed speech gets one in-place step, then the raw mic.
  assert.equal(stepDownEngine("gtcrn", "dead"), "rnnoise");
  assert.equal(stepDownEngine("rnnoise", "dead"), "speex", "RNNoise steps to Speex, still a suppressor");
  assert.equal(stepDownEngine("rnnoise", "overload"), "speex");
  assert.equal(stepDownEngine("speex", "overload"), "dsp");
  assert.equal(stepDownEngine("rnnoise", "processor-error"), "speex");
  assert.equal(stepDownEngine("dsp", "dead"), null);
  assert.equal(stepDownEngine("gtcrn", "processed-silent"), "rnnoise");
  assert.equal(stepDownEngine("rnnoise", "processed-silent"), null);

  // Wiring in noiseSuppression.js.
  assert.match(src, /addEventListener\("processorerror"/, "processorerror is handled at once");
  assert.match(src, /readStages: \(\) => stageLevels\(session\)/, "dead-stage check wired");
  assert.match(src, /fftSize = METER_SAMPLES/, "meters read the whole tick, not a 21 ms snapshot");
  assert.match(src, /linkVoiceChain\(graph\)/, "the live chain is wired by voiceChain.js (same code as the harness)");
  const verdict = src.slice(src.indexOf("function onWatchdogFallback"), src.indexOf("export async function fallbackToRawMic"));
  assert.ok(verdict.includes("downgradeEngine") && verdict.indexOf("downgradeEngine") < verdict.indexOf("fallbackToRawMic"), "steps down in place before the raw mic");
  const fb2 = src.slice(src.indexOf("export async function fallbackToRawMic"), src.indexOf("async function reacquireProcessedRawTrack"));
  assert.ok(fb2.indexOf("rawTrack: oldRaw") > -1 && fb2.indexOf("rawTrack: oldRaw") < fb2.indexOf("reacquireProcessedRawTrack(oldRaw)"), "the held capture goes out before the slow re-capture");
  console.log("micFailsafe.selftest Dec 2026 (clicks, dead stages, ladder) ok");
}

// Remembered engine cap (Dec 2026, "@demir hesabımda gürültü engelleme çalışmıyor"):
// dated, expiring, legacy plain strings ignored.
{
  const { encodeEngineCap, decodeEngineCap, ENGINE_CAP_TTL_MS, pickSuppressorOrder: pick } = await import("./micFailsafe.js");
  const t0 = 1_800_000_000_000;
  const DAY = 24 * 60 * 60 * 1000;
  for (const legacy of ["dsp", "rnnoise", "", null, undefined, "{bad json", "[]", "{}"]) {
    assert.equal(decodeEngineCap(legacy, t0), null, `legacy / broken cap ${JSON.stringify(legacy)} is ignored`);
  }
  const over = encodeEngineCap("dsp", "overload", t0);
  assert.equal(decodeEngineCap(over, t0), "dsp");
  assert.equal(decodeEngineCap(over, t0 + 2 * DAY), "dsp", "an overload cap holds for a while");
  assert.equal(decodeEngineCap(over, t0 + ENGINE_CAP_TTL_MS.overload), null, "and expires");
  assert.equal(ENGINE_CAP_TTL_MS.overload <= 3 * DAY, true, "never longer than 3 days");
  const dead = encodeEngineCap("speex", "dead", t0);
  assert.equal(decodeEngineCap(dead, t0 + DAY - 1), "speex");
  assert.equal(decodeEngineCap(dead, t0 + DAY), null, "a dead worklet is retried after a day");
  assert.equal(decodeEngineCap(encodeEngineCap("dsp", "processor-error", t0), t0 + DAY), null);
  assert.equal(encodeEngineCap("dsp", "silent", t0), null, "speech-swallow steps are never remembered");
  assert.equal(encodeEngineCap("gtcrn", "overload", t0), null, "only lighter engines are caps");
  assert.equal(decodeEngineCap(over, t0 - 10 * 60 * 1000), null, "a cap from the future (clock moved back) is dropped");
  assert.deepEqual(pick({ cap: "speex" }).engines, ["speex"]);
  assert.deepEqual(pick({ cap: decodeEngineCap(over, t0 + ENGINE_CAP_TTL_MS.overload) }).engines, ["rnnoise", "speex"], "an expired cap gives the full chain back");
  const nsSrc = (await import("node:fs")).readFileSync(new URL("./noiseSuppression.js", import.meta.url), "utf8");
  assert.match(nsSrc, /removeItem\(LEGACY_ENGINE_CAP_KEY\)/, "the old never-expiring cap is removed");
  assert.match(nsSrc, /persist = reason !== "silent" && pageInFront\(\)/, "a stall in a hidden / background window is not remembered");
  assert.match(nsSrc, /writeEngineCap\(next, reason\)/);
  console.log("micFailsafe engine cap: ok");
}
