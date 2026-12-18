/**
 * Mic failsafe (3.7.27): the noise-suppressed track must never be sent silent.
 *
 * "Ses gitmiyor" (web, also with the mic permission granted): the processed
 * track comes out of an AudioContext. When that context stays "suspended"
 * (created outside the user gesture, resume() rejected, an audio-device or
 * OS interruption) or a stage of the chain swallows everything (a noise gate
 * too strict for a quiet mic), the track stays live / enabled / unmuted but
 * carries zero samples, and the other side hears nothing.
 *
 * Pure parts (timers and readers injected) so micFailsafe.selftest.mjs can
 * drive them:
 *   - createSilenceWatchdog: decides when to give up on the processed track;
 *   - swapToRawTrack: puts the raw mic track on the outgoing stream and on
 *     every RTCRtpSender that was sending the processed one.
 */

/** RMS of a Float32 time-domain buffer. */
export function rms(buf) {
  if (!buf || !buf.length) return 0;
  let sum = 0;
  for (let i = 0; i < buf.length; i += 1) sum += buf[i] * buf[i];
  return Math.sqrt(sum / buf.length);
}

/**
 * 3.7.28: silence is judged relative to the raw mic, not with fixed levels.
 * The old rule (raw ≥ 0.002 and processed ≤ 0.0002) fired on quiet rooms
 * whose steady background (≈ -54 dBFS) the suppressor rightly removed, then
 * sent the raw, un-suppressed mic: hiss / "cızırtı".
 *
 * "Speech-like" raw: ≥ 6 dB over its own slow noise floor (or loud, ≥ -40 dBFS),
 * and above an absolute floor (-70 dBFS). "Swallowed": processed output more
 * than 40 dB below raw. 3 s of speech-like + swallowed ticks → fallback.
 */
export const RAW_ABS_MIN = 0.0003;
export const RAW_LOUD = 0.01;
export const SPEECH_OVER_FLOOR = 2; // 6 dB
export const OUT_BELOW_RAW = 0.01; // 40 dB
/** Kept for older callers: rough -54 / -74 dBFS reference points. */
export const RAW_SIGNAL_MIN = 0.002;
export const OUT_SILENT_MAX = 0.0002;
export const SILENCE_WINDOW_MS = 3000;
export const SUSPENDED_MS = 1500;
export const TICK_MS = 250;
/**
 * Render clock behind the wall clock by more than this (accumulated since the
 * last anchor) = one underrun. Accumulated, so the render callback's own
 * chunking jitter (10-40 ms) never adds up, a graph that keeps missing
 * quanta does. The first WARMUP_MS (worklet compile, device start) are skipped.
 */
export const UNDERRUN_LAG_S = 0.05;
export const WARMUP_MS = 2000;
/** This many underruns within OVERLOAD_WINDOW_MS → the engine cannot keep up. */
export const OVERLOAD_UNDERRUNS = 4;
export const OVERLOAD_WINDOW_MS = 10000;

/**
 * Dec 2026 (raw-fallback in 9 of 22 noise-suppressed sessions): the meters
 * read one 21 ms snapshot per tick, so every key press, mouse click or desk
 * tap louder than the room counted as "speech", and a healthy suppressor
 * takes those 60-70 dB down (GTCRN -40..-47 dB, then the gate floor), so
 * each one counted as "speech swallowed". 30 s of typing without talking
 * swapped the call to the raw mic (e2e/voice-crackle/quiet.mjs, live.mjs).
 *
 * Meters now hand over the whole tick as 20 ms frame levels (METER_SAMPLES
 * per read, ~341 ms at 48 kHz). A tick is speech-like only when the raw mic
 * is active in at least half of its frames (a click is 1-2 frames) and moves
 * like speech (>= 6 dB between its loudest and quietest frame; a fan or
 * vacuum that just switched on is flat). Swallowed = processed energy of the
 * whole tick > 40 dB under the raw energy (lag tolerant).
 */
export const METER_SAMPLES = 16384;
export const FRAME_S = 0.02;
export const MIN_ACTIVE_FRAC = 0.5;
export const MIN_SPREAD = 2; // 6 dB between the loudest and the quietest frame
/**
 * A worklet that died (processorerror, WASM that never finished loading)
 * outputs exact zeros. A live suppressor never does: GTCRN leaves noise
 * ~40-47 dB down (-48 dBFS in → ~-90 dBFS out, -110 in → -137 out), so an
 * output under DEAD_OUT_MAX with an input over DEAD_IN_MIN for DEAD_MS is a
 * dead stage, not suppression.
 */
export const DEAD_OUT_MAX = 1e-9;
export const DEAD_IN_MIN = 1e-5;
export const DEAD_MS = 1000;
// Frames at or under this (-120 dBFS) are digital silence: the meter still
// filling after start / a stage swap, or a muted capture. They never move the
// noise floor: a floor pulled to 0 there rose 2 % a tick (~12 s to reach a
// -70 dBFS room), and meanwhile the room itself read as "6 dB over the
// floor", so room + key clicks counted as speech (live harness: GTCRN stepped
// down to RNNoise with nobody talking).
export const SILENT_FRAME = 1e-6;

/** RMS of each `frame`-sample slice of `buf` (the tail that does not fill a frame is dropped). */
export function frameLevels(buf, frame = 960) {
  if (!buf || !buf.length) return [];
  const size = Math.max(1, Math.floor(frame));
  const n = Math.floor(buf.length / size);
  if (!n) return [rms(buf)];
  const out = new Array(n);
  for (let f = 0; f < n; f += 1) {
    let sum = 0;
    for (let i = f * size; i < (f + 1) * size; i += 1) sum += buf[i] * buf[i];
    out[f] = Math.sqrt(sum / size);
  }
  return out;
}

/** Number or frame list → frame list (old callers pass one RMS number). */
function asFrames(v) {
  if (Array.isArray(v)) return v.map((x) => Number(x) || 0);
  if (v && typeof v.length === "number" && typeof v !== "string") return Array.from(v, (x) => Number(x) || 0);
  return [Number(v) || 0];
}

function energyRms(frames) {
  if (!frames.length) return 0;
  let s = 0;
  for (const f of frames) s += f * f;
  return Math.sqrt(s / frames.length);
}

/**
 * Pure: is this tick speech-like, given its raw frame levels and the slow
 * noise floor? A single level (old callers, < 4 frames) keeps the 3.7.28 rule.
 */
export function speechLikeTick(frames, floor, {
  rawAbsMin = RAW_ABS_MIN,
  rawLoud = RAW_LOUD,
  speechOverFloor = SPEECH_OVER_FLOOR,
  minActiveFrac = MIN_ACTIVE_FRAC,
  minSpread = MIN_SPREAD,
} = {}) {
  const list = asFrames(frames);
  const f0 = Number(floor) || 0;
  const active = (x) => x >= rawAbsMin && (x >= rawLoud || x >= f0 * speechOverFloor);
  if (list.length < 4) return active(energyRms(list));
  let n = 0;
  let hi = 0;
  let lo = Infinity;
  for (const x of list) {
    if (active(x)) n += 1;
    if (x > hi) hi = x;
    if (x < lo) lo = x;
  }
  if (n / list.length < minActiveFrac) return false;
  return hi >= Math.max(lo, 1e-9) * minSpread;
}

/**
 * Next suppressor when the current one has to go. "overload" / "dead" walk
 * the in-place ladder GTCRN → RNNoise → DSP (no neural stage); a stage that
 * swallows speech ("processed-silent") gets one in-place step (GTCRN →
 * RNNoise), then the raw mic with the browser's own noise suppression
 * (null = no in-place step left).
 */
export function stepDownEngine(engine, reason = "dead") {
  if (engine === "gtcrn") return "rnnoise";
  if (reason === "processed-silent") return null;
  // Dec 2026: RNNoise steps to Speex (a far lighter suppressor) before the
  // plain DSP chain, which removes no noise at all ("ses raw geliyor").
  if (engine === "rnnoise") return "speex";
  if (engine === "speex") return "dsp";
  return null;
}

/**
 * The remembered engine cap (Dec 2026, owner report "@demir hesabımda gürültü
 * engelleme çalışmıyor, ses raw geliyor"). Until 4.8.x a single overload (four
 * render stalls in 10 s: a game starting, the machine waking up, a busy
 * moment) or one failed worklet wrote "dsp" to this device for good, and every
 * later call ran with no noise suppression. In prod 323 of 630 suppressed
 * sessions in two weeks ran "dsp". Each desktop account window has its own
 * storage, so one account could be stuck while another was fine.
 * Now the cap is a dated record that expires; the old plain-string value is
 * ignored (and removed by the caller), so every stuck device starts over.
 */
export const ENGINE_CAP_TTL_MS = Object.freeze({
  overload: 3 * 24 * 60 * 60 * 1000,
  dead: 24 * 60 * 60 * 1000,
  "processor-error": 24 * 60 * 60 * 1000,
});
const CAP_ENGINES = new Set(["rnnoise", "speex", "dsp"]);

/** JSON for the cap record; null when this reason is never remembered. */
export function encodeEngineCap(cap, reason, now = Date.now()) {
  if (!CAP_ENGINES.has(cap) || !ENGINE_CAP_TTL_MS[reason]) return null;
  return JSON.stringify({ v: 2, cap, reason, at: Math.round(now) });
}

/** Stored value -> cap still in force, or null (missing, legacy, unknown, expired, from the future). */
export function decodeEngineCap(raw, now = Date.now()) {
  if (typeof raw !== "string" || !raw.startsWith("{")) return null;
  let rec;
  try { rec = JSON.parse(raw); } catch { return null; }
  if (!rec || rec.v !== 2 || !CAP_ENGINES.has(rec.cap)) return null;
  const ttl = ENGINE_CAP_TTL_MS[rec.reason];
  const at = Number(rec.at);
  if (!ttl || !Number.isFinite(at)) return null;
  if (at > now + 60_000 || now - at >= ttl) return null;
  return rec.cap;
}

/**
 * Suppressor order for this device. RNNoise first everywhere (Dec 2026, owner
 * report "sesli aramalarda ses çok cızırtılı ve boğuk geliyor", Descall Dev on
 * Windows): GTCRN is no longer a default stage. Its 48 kHz path runs a 16 kHz
 * model (48k -> 16k -> 48k), so nothing above 8 kHz survives, and on a clean
 * voiced test signal it also took 2-4 kHz down ~19 dB and 4-7.5 kHz ~31 dB
 * (RNNoise: -0.6 / -3.2 dB; e2e/voice-crackle/bands.mjs): voices sounded
 * muffled. It runs the whole network in one of every six 128-sample render
 * quanta (p99 1.4 ms of the 2.67 ms budget vs 0.28 ms for RNNoise on a server
 * core), the crackle risk the underrun watchdog was built for, and it adds
 * ~32 ms vs RNNoise ~21 ms. In prod Tauri server voice it was also the engine
 * that most often "swallowed" speech (processed-silent -> raw mic swap mid-call).
 * A device that measured overload before starts at its saved cap ("rnnoise" or
 * "dsp" = no neural stage).
 */
export function pickSuppressorOrder({ firefox = false, cap = null } = {}) {
  if (cap === "dsp") return { engines: [], reason: "overload-cap" };
  if (cap === "speex") return { engines: ["speex"], reason: "overload-cap" };
  if (cap === "rnnoise") return { engines: ["rnnoise", "speex"], reason: "overload-cap" };
  if (firefox) return { engines: ["rnnoise", "speex"], reason: "firefox" };
  return { engines: ["rnnoise", "speex"], reason: "default" };
}

/**
 * Watches one processed-mic session. Calls `onFallback(reason)` once, when
 *   - the context is not "running" for SUSPENDED_MS and resume() did not help
 *     ("context-suspended"), or
 *   - speech-like raw signal is swallowed (processed > 40 dB below raw) for
 *     SILENCE_WINDOW_MS in total within that run ("processed-silent").
 * Muted (track disabled) time never counts.
 * With `readClock` (AudioContext.currentTime, seconds) it also counts render
 * underruns (the audio clock falling behind the wall clock: the graph, e.g. a
 * neural worklet, cannot keep up) → `onUnderrun(total)`, and once
 * OVERLOAD_UNDERRUNS land within OVERLOAD_WINDOW_MS → `onOverload(total)`.
 */
export function createSilenceWatchdog({
  readRaw,
  readOut,
  isEnabled = () => true,
  getCtxState = () => "running",
  tryResume = () => {},
  onFallback = () => {},
  readClock = null,
  readUnderrunEvents = null,
  onUnderrun = () => {},
  onOverload = () => {},
  readStages = null,
  onStageDead = () => {},
  deadMs = DEAD_MS,
  now = () => Date.now(),
  setTimer = (fn, ms) => setInterval(fn, ms),
  clearTimer = (id) => clearInterval(id),
  windowMs = SILENCE_WINDOW_MS,
  suspendedMs = SUSPENDED_MS,
  tickMs = TICK_MS,
  rawAbsMin = RAW_ABS_MIN,
  rawLoud = RAW_LOUD,
  speechOverFloor = SPEECH_OVER_FLOOR,
  outBelowRaw = OUT_BELOW_RAW,
} = {}) {
  let silentMs = 0;
  let lastTick = null;
  let suspendedSince = null;
  let fired = false;
  let timer = null;
  let floor = null;
  let underruns = 0;
  let recentUnderruns = [];
  let clockRef = null; // { wall, audio }
  let lastUnderrunEvents = null;
  let runningSince = null;
  const deadFor = new Map();
  let stagesFrom = null;
  let last = { raw: 0, out: 0, state: "running", floor: 0, underruns: 0 };

  /**
   * `onFallback` returning true = the caller fixed it in place (stepped the
   * suppressor down): start counting again. Anything else = given up, stop.
   */
  function fire(reason) {
    if (fired) return;
    let keep = false;
    try {
      keep = onFallback(reason) === true;
    } catch {
      /* the caller logs */
    }
    if (keep) {
      silentMs = 0;
      suspendedSince = null;
      return;
    }
    fired = true;
    stop();
  }

  /** Worklet stages that output exact zeros while fed (processor died / never loaded). */
  function checkStages(dt, t) {
    if (!readStages) return;
    // A worklet compiles its WASM after it is created and outputs zeros until
    // then: no verdict during the warm-up (also after each stage swap, rearm()).
    if (stagesFrom == null) stagesFrom = t + WARMUP_MS;
    if (t < stagesFrom) return;
    let stages = [];
    try {
      stages = readStages() || [];
    } catch {
      return;
    }
    for (const st of stages) {
      if (!st || !st.name) continue;
      const dead = Number(st.inRms) >= DEAD_IN_MIN && !(Number(st.outRms) > DEAD_OUT_MAX);
      const ms = dead ? (deadFor.get(st.name) || 0) + dt : 0;
      deadFor.set(st.name, ms);
      if (ms >= deadMs) {
        deadFor.set(st.name, 0);
        stagesFrom = t + WARMUP_MS;
        try {
          onStageDead(st.name);
        } catch {
          /* the caller logs */
        }
      }
    }
  }

  function noteUnderruns(t, count) {
    for (let i = 0; i < count; i += 1) {
      underruns += 1;
      recentUnderruns.push(t);
    }
    try { onUnderrun(underruns); } catch { /* ignore */ }
    recentUnderruns = recentUnderruns.filter((x) => t - x <= OVERLOAD_WINDOW_MS);
    if (recentUnderruns.length >= OVERLOAD_UNDERRUNS) {
      recentUnderruns = [];
      try { onOverload(underruns); } catch { /* ignore */ }
    }
  }

  /**
   * Polish 3.9.x (calls-07): Chromium keeps AudioContext.currentTime in step
   * with the wall clock even when the graph glitches, so the clock check alone
   * never fired under heavy load. AudioContext.playbackStats.underrunEvents
   * (Chromium) counts the real output glitches; new ones count as underruns.
   */
  function checkUnderrunEvents(t) {
    if (!readUnderrunEvents) return;
    const n = Number(readUnderrunEvents());
    if (!Number.isFinite(n)) return;
    if (runningSince == null || t - runningSince < WARMUP_MS || lastUnderrunEvents == null || n < lastUnderrunEvents) {
      lastUnderrunEvents = n;
      return;
    }
    const added = n - lastUnderrunEvents;
    lastUnderrunEvents = n;
    if (added > 0) noteUnderruns(t, added);
  }

  function checkClock(t) {
    if (!readClock) return;
    const audio = Number(readClock());
    if (!Number.isFinite(audio)) return;
    if (runningSince == null) runningSince = t;
    if (t - runningSince < WARMUP_MS) return;
    if (!clockRef) {
      clockRef = { wall: t, audio };
      return;
    }
    const lag = (t - clockRef.wall) / 1000 - (audio - clockRef.audio);
    if (lag > UNDERRUN_LAG_S) {
      // Re-anchor: count each stall once.
      clockRef = { wall: t, audio };
      noteUnderruns(t, 1);
    } else if (lag < 0) {
      // Clock ahead (a chunk landed early): re-anchor, never count it.
      clockRef = { wall: t, audio };
    }
  }

  function step() {
    if (fired) return null;
    const t = now();
    const dt = lastTick == null ? tickMs : Math.min(t - lastTick, tickMs * 4);
    lastTick = t;
    const state = getCtxState();
    last.state = state;
    if (state === "closed") {
      stop();
      return null;
    }
    if (state !== "running") {
      clockRef = null;
      runningSince = null;
      lastUnderrunEvents = null;
      if (suspendedSince == null) {
        suspendedSince = t;
        tryResume();
      }
      if (t - suspendedSince >= suspendedMs) fire("context-suspended");
      return last;
    }
    suspendedSince = null;
    if (runningSince == null) runningSince = t;
    checkClock(t);
    checkUnderrunEvents(t);
    if (!isEnabled()) {
      silentMs = 0;
      deadFor.clear();
      return last;
    }
    checkStages(dt, t);
    if (fired) return null;
    const rawFrames = asFrames(readRaw());
    const outFrames = asFrames(readOut());
    const raw = energyRms(rawFrames);
    const out = energyRms(outFrames);
    // Slow noise floor from the quiet end of the tick: falls at once, rises ~2 % per tick.
    const sorted = rawFrames.filter((x) => x > SILENT_FRAME).sort((a, b) => a - b);
    if (sorted.length) {
      const quiet = sorted[Math.floor((sorted.length - 1) * 0.1)];
      if (floor == null || quiet < floor) floor = quiet;
      else floor += (quiet - floor) * 0.02;
    }
    const speechLike = speechLikeTick(rawFrames, floor || 0, { rawAbsMin, rawLoud, speechOverFloor });
    const swallowed = out < raw * outBelowRaw;
    last = { raw, out, state, floor: floor || 0, underruns };
    if (speechLike && swallowed) {
      silentMs += dt;
      if (silentMs >= windowMs) fire("processed-silent");
    } else if (speechLike && !swallowed) {
      silentMs = 0;
    }
    // Not speech-like (quiet room, steady noise): keep the count as it is.
    return last;
  }

  function start() {
    if (timer != null || fired) return;
    timer = setTimer(step, tickMs);
  }

  function stop() {
    if (timer != null) clearTimer(timer);
    timer = null;
  }

  /** A stage was swapped (engine step-down, gate removed): fresh counts and warm-up. */
  function rearm() {
    silentMs = 0;
    deadFor.clear();
    stagesFrom = null;
  }

  return { start, stop, step, rearm, get fired() { return fired; }, get underruns() { return underruns; }, last: () => ({ ...last }) };
}

/**
 * Put `rawTrack` where `processedTrack` was: on `stream` (the MediaStream the
 * call hooks hold as their local stream) and on every sender of `peers`.
 * Keeps the mute state (enabled) of the processed track.
 * Returns the number of senders switched.
 */
export async function swapToRawTrack({ stream, processedTrack, rawTrack, peers = [] }) {
  if (!rawTrack || !processedTrack || rawTrack === processedTrack) return 0;
  rawTrack.enabled = processedTrack.enabled;
  try {
    if (stream && stream.getAudioTracks().includes(processedTrack)) {
      stream.removeTrack(processedTrack);
      if (!stream.getAudioTracks().includes(rawTrack)) stream.addTrack(rawTrack);
    }
  } catch {
    /* the senders below are what the peer hears */
  }
  let switched = 0;
  for (const pc of peers) {
    if (!pc || pc.signalingState === "closed" || pc.connectionState === "closed") continue;
    let senders = [];
    try {
      senders = pc.getSenders();
    } catch {
      continue;
    }
    for (const sender of senders) {
      if (sender?.track !== processedTrack) continue;
      try {
        await sender.replaceTrack(rawTrack);
        switched += 1;
      } catch {
        /* sender gone with its pc */
      }
    }
  }
  return switched;
}
