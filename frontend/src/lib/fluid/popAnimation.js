import { cssSpring, SPRINGS } from "./springs.js";

/**
 * Pop / materialize motion on the compositor (Web Animations on transform +
 * opacity). framer-motion's independent `scale` and useMaterialize's old
 * per-frame `--g-mat` write ran a JS loop every frame of every menu and sheet
 * opening on the iPhone (50-230 ms frames at 4x CPU); an element.animate()
 * of `transform` / `opacity` runs off the main thread in WebKit and Blink.
 *
 * A state is { opacity?, scale? }; missing keys mean 1. Springs are sampled
 * into a CSS `linear()` easing by cssSpring (same curve as framerSpring).
 */

export const CSS_LINEAR_OK = (() => {
  try {
    return typeof CSS !== "undefined" && CSS.supports("transition-timing-function", "linear(0, 1)");
  } catch {
    return false;
  }
})();

const springCache = new Map();

/** { duration (ms), easing } for a SPRINGS preset; `linear()` where supported. */
export function springTiming(preset = SPRINGS.materialize) {
  const key = `${preset.dampingRatio}:${preset.response}`;
  let hit = springCache.get(key);
  if (!hit) {
    const s = cssSpring(preset);
    hit = Object.freeze({ duration: s.duration, easing: CSS_LINEAR_OK ? s.easing : s.fallback });
    springCache.set(key, hit);
  }
  return hit;
}

/** framer's tween easings, for the short fades that were tweens before. */
export const EASE = Object.freeze({
  easeInOut: "cubic-bezier(0.42, 0, 0.58, 1)",
  easeOut: "cubic-bezier(0, 0, 0.58, 1)",
});

export function tweenTiming(ms, easing = EASE.easeInOut) {
  return { duration: Math.max(0, Math.round(ms)), easing };
}

const num = (v, d = 1) => (Number.isFinite(v) ? v : d);

/** Two keyframes for `from` -> `to`; only the properties either state names. */
export function popKeyframes(from = {}, to = {}) {
  const a = {};
  const b = {};
  if (from.opacity != null || to.opacity != null) {
    a.opacity = num(from.opacity);
    b.opacity = num(to.opacity);
  }
  if (from.scale != null || to.scale != null) {
    a.transform = `scale(${num(from.scale)})`;
    b.transform = `scale(${num(to.scale)})`;
  }
  return [a, b];
}

/** Inline style for a resting state (what the element shows with no animation). */
export function popRestStyle(state = {}) {
  const out = {};
  if (state.opacity != null && state.opacity !== 1) out.opacity = state.opacity;
  if (state.scale != null && state.scale !== 1) out.transform = `scale(${state.scale})`;
  return out;
}

/** What is on screen right now (mid-animation included), for an interrupted pop. */
export function readPopState(el) {
  if (!el || typeof getComputedStyle !== "function") return { opacity: 1, scale: 1 };
  const cs = getComputedStyle(el);
  const opacity = num(Number(cs.opacity));
  let scale = 1;
  const m = /matrix\(([^)]+)\)/.exec(cs.transform || "");
  if (m) {
    const [a, b] = m[1].split(",").map(Number);
    scale = num(Math.hypot(a, b));
  }
  return { opacity, scale };
}

/**
 * Animate `el` from `from` to `to`. Returns the Animation (or null where
 * element.animate is missing: the element simply shows its resting style).
 * `fill: "forwards"` only for exits, which keep the end frame until removal.
 */
export function runPop(el, from, to, timing, fill = "none") {
  if (!el || typeof el.animate !== "function" || !timing) return null;
  try {
    return el.animate(popKeyframes(from, to), { duration: timing.duration, easing: timing.easing, fill });
  } catch {
    return null;
  }
}

/** True when the user asked for reduced motion (read once per call). */
export function prefersReducedMotionNow() {
  try {
    return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}
