/**
 * Spring presets in Apple's two designer parameters (apple-design.md §4):
 *   dampingRatio, 1.0 = critically damped (default), < 1 bounces
 *   response    , seconds to (roughly) reach the target; not a duration
 *
 * Bounce (ζ ≈ 0.8) is reserved for motion that a gesture threw (flick, sheet).
 */
export const SPRINGS = Object.freeze({
  /** Everyday UI: buttons, lenses, fades with movement. */
  default: Object.freeze({ dampingRatio: 1, response: 0.35 }),
  /** Repositioning (PiP-like moves, tab lens). */
  move: Object.freeze({ dampingRatio: 1, response: 0.4 }),
  /** Drawers / sheets released by a gesture. */
  sheet: Object.freeze({ dampingRatio: 0.8, response: 0.3 }),
  /** Anything the user flicked (carries momentum). */
  flick: Object.freeze({ dampingRatio: 0.8, response: 0.35 }),
  /** Press feedback release (fast, no overshoot). */
  press: Object.freeze({ dampingRatio: 1, response: 0.22 }),
  /** Glass surfaces materializing (blur + scale together). */
  materialize: Object.freeze({ dampingRatio: 1, response: 0.32 }),
});

/**
 * framer-motion spring options from (dampingRatio, response), unit mass:
 *   stiffness = (2π / response)²,  damping = 4π·ζ / response
 * Pass the gesture's release velocity (px/s) as `velocity` for the handoff.
 */
export function framerSpring(preset = SPRINGS.default, velocity) {
  const { dampingRatio, response } = preset;
  const r = Math.max(0.01, response);
  const out = {
    type: "spring",
    mass: 1,
    stiffness: (2 * Math.PI / r) ** 2,
    damping: (4 * Math.PI * dampingRatio) / r,
    restDelta: 0.01,
    restSpeed: 0.01,
  };
  if (Number.isFinite(velocity)) out.velocity = velocity;
  return out;
}

/** Options for lib/fluid/physics.createSpring (response in ms). */
export function physicsSpring(preset = SPRINGS.default) {
  return { dampingRatio: preset.dampingRatio, response: preset.response * 1000 };
}

/** Reduced motion: short cross-fade instead of any spring (apple-design.md §14). */
export const REDUCED_MOTION_FADE = Object.freeze({ type: "tween", duration: 0.2, ease: "easeOut" });

/**
 * The same spring as a CSS easing, so a transition / animation of transform or
 * opacity runs on the compositor instead of a per-frame JS loop (framer's
 * independent `scale` / `x` / `y` and useMaterialize's `--g-mat` are main-thread
 * work every frame). Returns { duration (ms), easing: "linear(...)" } sampled
 * from the unit step response; `fallback` is for engines without linear().
 */
export function cssSpring(preset = SPRINGS.default, samples = 24) {
  const { dampingRatio: z, response } = preset;
  const w0 = (2 * Math.PI) / Math.max(0.01, response);
  const at = (t) => {
    if (z >= 1) return 1 - (1 + w0 * t) * Math.exp(-w0 * t);
    const wd = w0 * Math.sqrt(1 - z * z);
    return 1 - Math.exp(-z * w0 * t) * (Math.cos(wd * t) + ((z * w0) / wd) * Math.sin(wd * t));
  };
  // Settled: within 0.2 % of the target from here on (checked on a 4 ms grid).
  let end = 1;
  for (let t = 1; t > 0; t -= 0.004) {
    if (Math.abs(1 - at(t)) > 0.002) {
      end = Math.min(1, t + 0.004);
      break;
    }
  }
  const pts = [];
  for (let i = 0; i <= samples; i += 1) {
    const v = i === samples ? 1 : at((end * i) / samples);
    pts.push(Number(v.toFixed(4)));
  }
  return {
    duration: Math.round(end * 1000),
    easing: `linear(${pts.join(", ")})`,
    fallback: z >= 1 ? "cubic-bezier(0.2, 0.9, 0.25, 1)" : "cubic-bezier(0.3, 1.3, 0.5, 1)",
  };
}
