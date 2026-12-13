// Shared opening animation for the chat-list right-click / long-press menus
// (Groups and DMs) and GlassActionMenu. Spring materialize from the pointer
// (transform-origin = click point inside the menu), opacity-only fade under
// prefers-reduced-motion. Props for components/ui/PopMotion.jsx: the pop runs
// on the compositor (Web Animations on transform + opacity), not as framer's
// per-frame `scale` on the main thread (50-230 ms frames at 4x CPU on iPhone).
import { SPRINGS } from "./fluid/springs";
import { springTiming, tweenTiming } from "./fluid/popAnimation";

const FULL = Object.freeze({
  initial: Object.freeze({ opacity: 0, scale: 0.6 }),
  animate: Object.freeze({}),
  exit: Object.freeze({ opacity: 0, scale: 0.8 }),
});
const REDUCED = Object.freeze({
  initial: Object.freeze({ opacity: 0 }),
  animate: Object.freeze({}),
  exit: Object.freeze({ opacity: 0 }),
});

export function rowMenuMotion(reduceMotion) {
  if (reduceMotion) {
    const fade = tweenTiming(150);
    return { ...REDUCED, timing: fade, exitTiming: fade };
  }
  return { ...FULL, timing: springTiming(SPRINGS.materialize), exitTiming: tweenTiming(140) };
}

// transform-origin for a menu placed at (left, top) that opened from point (x, y).
export function rowMenuOrigin(x, y, left, top, w, h) {
  const ox = Math.max(0, Math.min(w, x - left));
  const oy = Math.max(0, Math.min(h, y - top));
  return `${ox}px ${oy}px`;
}
