/**
 * Speaking indicator around a round call avatar (DM, group and server voice tiles).
 *
 * Owner pick "Taslak 1 · Sabit Halka ve Arka Işık" (docs/design/speaking-effect/):
 * a thin --speaking ring that never moves or grows, plus a soft light behind the
 * avatar. The voice level only changes their opacity (ring 0.42-1, back light 0-0.95);
 * nothing scales, shakes or loops. Always mounted: speaking only flips `.is-active`,
 * which fades the layer in fast and out slowly, so VAD flapping never blinks it.
 *
 * Place inside the positioned avatar core (the element exactly the size of the
 * avatar); the ring and the light extend outside it.
 */
export default function SpeakingRings({ speaking = false, level = 0 }) {
  const lvl = speaking ? Math.max(0, Math.min(1, Number(level) || 0)) : 0;
  return (
    <span
      aria-hidden="true"
      className={`speaking-rings${speaking ? " is-active" : ""}`}
      style={{ "--speak-level": lvl.toFixed(3) }}
    >
      <span className="speaking-rings-glow" />
      <span className="speaking-rings-ring" />
    </span>
  );
}
