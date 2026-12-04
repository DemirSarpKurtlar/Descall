/**
 * Speaker volume (Settings > Ses ve Görüntü > Hoparlör ses düzeyi), per device.
 *
 * One master level 0..100 % for everything that plays call / voice audio: DM and
 * group calls, server voice and remote screen-share audio. Every remote-audio
 * element already goes through lib/voiceGain.js applyPlaybackGain(), which
 * multiplies the per-person level (0..200 %) by this factor, and re-applies it
 * to the live elements when the level changes. 100 % = the old behaviour.
 * Sound effects (rings, cues) keep their own volume (audioManager).
 */

export const OUTPUT_VOLUME_KEY = "descall:outputVolume";
export const OUTPUT_VOLUME_EVENT = "descall:output-volume";
export const DEFAULT_OUTPUT_VOLUME = 100;

const listeners = new Set();
let cached = null;

function storage() {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

/** Whole percent 0..100; anything unreadable is the default (100). */
export function clampOutputVolume(value) {
  if (value === null || value === undefined || value === "") return DEFAULT_OUTPUT_VOLUME;
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_OUTPUT_VOLUME;
  return Math.max(0, Math.min(100, Math.round(n)));
}

export function readOutputVolume(store = storage()) {
  if (store === storage() && cached !== null) return cached;
  let value = DEFAULT_OUTPUT_VOLUME;
  try {
    value = clampOutputVolume(store?.getItem(OUTPUT_VOLUME_KEY));
  } catch {
    value = DEFAULT_OUTPUT_VOLUME;
  }
  if (store === storage()) cached = value;
  return value;
}

/** 0..1 factor applied on top of each person's own level. */
export function outputGainFactor() {
  return readOutputVolume() / 100;
}

/** Per-person level (0..2) times the master factor, capped like the boost (0..2). */
export function effectivePlaybackGain(level, factor = outputGainFactor()) {
  const l = Math.max(0, Math.min(2, Number(level) || 0));
  const f = Math.max(0, Math.min(1, Number.isFinite(Number(factor)) ? Number(factor) : 1));
  return Math.round(l * f * 10000) / 10000;
}

export function writeOutputVolume(value, store = storage()) {
  const next = clampOutputVolume(value);
  try {
    store?.setItem(OUTPUT_VOLUME_KEY, String(next));
  } catch {
    /* private mode: keep the in-memory value for this session */
  }
  if (store === storage()) cached = next;
  notify(next);
  return next;
}

function notify(next) {
  for (const fn of listeners) {
    try {
      fn(next);
    } catch {
      /* one listener must not stop the others */
    }
  }
  try {
    if (typeof window !== "undefined" && typeof window.dispatchEvent === "function" && typeof CustomEvent !== "undefined") {
      window.dispatchEvent(new CustomEvent(OUTPUT_VOLUME_EVENT, { detail: { volume: next } }));
    }
  } catch {
    /* ignore */
  }
}

export function subscribeOutputVolume(fn) {
  if (typeof fn !== "function") return () => {};
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// Another tab / window of the app changed it.
try {
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("storage", (event) => {
      if (event?.key !== OUTPUT_VOLUME_KEY) return;
      cached = null;
      notify(readOutputVolume());
    });
  }
} catch {
  /* no window (tests) */
}

/** Test hook. */
export function __resetOutputVolumeCache() {
  cached = null;
  listeners.clear();
}
