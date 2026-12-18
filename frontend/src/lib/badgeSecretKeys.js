/** Gizli Geçit steppers (pure; lib/badgeSecret.js wires them to the window). */
export const KONAMI = Object.freeze(["arrowup", "arrowup", "arrowdown", "arrowdown", "arrowleft", "arrowright", "arrowleft", "arrowright", "b", "a"]);
export const LOGO_TAPS = 7;
export const LOGO_GAP_MS = 700;

/** Next position in the Konami sequence for `key` (0 = start); KONAMI.length = done. */
export function konamiStep(pos, key) {
  const k = String(key || "").toLowerCase();
  if (k === KONAMI[pos]) return pos + 1;
  // A wrong key can still be the start of a new try ("↑ ↑ ↑ ↓ ..." keeps two ↑).
  if (k === KONAMI[0]) return pos >= 2 && KONAMI[pos] === "arrowdown" ? pos : 1;
  return 0;
}

/** Tap counter: { n, last } -> next; n reaching LOGO_TAPS means done. */
export function logoTap(prev, now) {
  const p = prev || { n: 0, last: 0 };
  return now - p.last <= LOGO_GAP_MS ? { n: p.n + 1, last: now } : { n: 1, last: now };
}

