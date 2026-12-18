/**
 * MediaStream -> Web Audio delay drain (voice latency, Dec 2026, owner report:
 * "arkadaşımı gerçekte duyduktan çok sonra uygulamada duyuyorum").
 *
 * Chromium feeds a MediaStreamAudioSourceNode through a FIFO
 * (blink WebAudioMediaStreamAudioSink: up to 6 batch reads, i.e. 60 ms with a
 * 10 ms output buffer, more with a larger one). It has no drift control: data
 * that arrives in a burst (a capture or render hiccup, a GC pause, the window
 * coming back from the background) or faster than the context renders it (mic
 * and output device on different clocks) stays in the FIFO, and that delay is
 * never given back until the node goes away. e2e/voice-latency measured one
 * 150 ms stall upstream of a source: +95 ms on that path for the rest of the
 * run; a new source node for the same track had the original delay again.
 *
 * The voice paths that run through such a node: the noise-suppression chain
 * (mic -> AudioContext -> sent track, noiseSuppression.js) and the receive
 * graph of a boosted / 3D Ses voice (voiceGain.js). Both swap in a fresh
 * source node from time to time, only in a quiet moment (nobody speaking on
 * that path), so the swap is never heard. This module is the pure timing rule.
 */

export const SOURCE_DRAIN = Object.freeze({
  /** First drain possible this long after the path starts. */
  firstAfterMs: 3000,
  /** At most one drain per path in this window. */
  everyMs: 20000,
  /**
   * Extra quiet time on top of the meter window. 0: the meter's whole window
   * (~341 ms, every 20 ms frame under quietDbfs) is enough. A swap drops only
   * the old FIFO's backlog, which is that same silence; requiring a longer
   * pause found no moment in a lively conversation (700 ms needed ~1 s gaps).
   */
  quietMs: 0,
  /** Loudest 20 ms frame under this (dBFS) = quiet. */
  quietDbfs: -50,
});

export const QUIET_LINEAR = Math.pow(10, SOURCE_DRAIN.quietDbfs / 20);

/** Frame levels (linear RMS per 20 ms frame) -> quiet? Empty / missing = not quiet. */
export function framesAreQuiet(frames, threshold = QUIET_LINEAR) {
  if (!frames || !frames.length) return false;
  for (let i = 0; i < frames.length; i += 1) {
    const v = Number(frames[i]);
    if (!Number.isFinite(v) || v >= threshold) return false;
  }
  return true;
}

/** Linear RMS of each `frame`-sample frame of `buf` (an analyser's time-domain window). */
export function frameLevelsOf(buf, frame = 960) {
  const n = buf ? Math.floor(buf.length / frame) : 0;
  const out = new Array(n);
  for (let f = 0; f < n; f += 1) {
    let sum = 0;
    for (let i = f * frame; i < (f + 1) * frame; i += 1) sum += buf[i] * buf[i];
    out[f] = Math.sqrt(sum / frame);
  }
  return out;
}

/**
 * `tick()` (call it every few hundred ms): runs `drain()` once the path has been
 * quiet for `quietMs` and the last drain is `everyMs` old. A drain that returns
 * false (nothing swapped) is retried on the next quiet tick.
 */
export function createSourceDrain({
  isQuiet,
  drain,
  now = () => Date.now(),
  firstAfterMs = SOURCE_DRAIN.firstAfterMs,
  everyMs = SOURCE_DRAIN.everyMs,
  quietMs = SOURCE_DRAIN.quietMs,
} = {}) {
  let lastDrain = now() - everyMs + firstAfterMs;
  let quietSince = null;
  let count = 0;
  return {
    tick() {
      const t = now();
      let quiet = false;
      try {
        quiet = Boolean(isQuiet?.());
      } catch {
        quiet = false;
      }
      if (!quiet) {
        quietSince = null;
        return false;
      }
      if (quietSince == null) quietSince = t;
      if (t - quietSince < quietMs || t - lastDrain < everyMs) return false;
      let ok = false;
      try {
        ok = drain?.() !== false;
      } catch {
        ok = false;
      }
      if (!ok) return false;
      lastDrain = t;
      quietSince = null;
      count += 1;
      return true;
    },
    get count() {
      return count;
    },
  };
}
