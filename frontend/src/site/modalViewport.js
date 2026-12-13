/**
 * The sign-in / sign-up sheet on phones follows the visible part of the screen.
 *
 * iOS Safari (and the in-app browsers built on it) never shrink the layout viewport for the
 * keyboard, so a `position: fixed; inset: 0` overlay kept its full height: the bottom of the
 * sheet (date of birth, the terms box, "Open my account" and the error above it) stayed
 * under the keys, and because the sheet fit the layout height there was nothing to scroll.
 * Mobile email sign-ups fell from 22 to 2-4 a week after the adaptive card (Dec 2026).
 *
 * While the keyboard covers part of the window, the overlay is placed over the visual
 * viewport (top = offsetTop, height = visual height), so its own scroll reaches every field,
 * and the focused field is scrolled into the middle. Android Chrome already resizes the page
 * (interactive-widget=resizes-content): there the box equals the window and nothing changes.
 */

/** Keyboard (or other UI) taking at least this much height counts as "covering". */
export const COVER_MIN_PX = 80;

/**
 * Where the overlay goes: { top, height } in CSS px while something covers more than
 * COVER_MIN_PX of the window, else null (the stylesheet's inset: 0). Pure.
 */
export function coveredBox(vv, innerHeight) {
  if (!vv || !Number.isFinite(vv.height) || !Number.isFinite(innerHeight) || innerHeight <= 0) return null;
  const height = Math.round(vv.height);
  if (height <= 0 || innerHeight - height < COVER_MIN_PX) return null;
  const top = Math.max(0, Math.round(Number(vv.offsetTop) || 0));
  return { top, height };
}

/** Text-like fields that bring the keyboard up. */
export function isTypingField(el) {
  if (!el || el.nodeType !== 1) return false;
  if (el.isContentEditable) return true;
  const tag = String(el.tagName || "").toUpperCase();
  if (tag === "TEXTAREA") return true;
  if (tag !== "INPUT") return false;
  const type = String(el.getAttribute?.("type") || "text").toLowerCase();
  return !["checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "hidden", "image"].includes(type);
}

/**
 * Keep `overlay` on the visible part of the screen. Touch devices only (a desktop window
 * has no on-screen keyboard). Returns the cleanup.
 */
export function followVisualViewport(overlay, win = typeof window !== "undefined" ? window : null) {
  const vv = win?.visualViewport;
  if (!overlay || !vv || typeof vv.addEventListener !== "function") return () => {};
  const touch = Number(win.navigator?.maxTouchPoints) > 0 || Boolean(win.matchMedia?.("(pointer: coarse)")?.matches);
  if (!touch) return () => {};
  let frame = 0;
  let applied = false;
  const apply = () => {
    frame = 0;
    const box = coveredBox(vv, win.innerHeight);
    if (box) {
      overlay.style.top = `${box.top}px`;
      overlay.style.bottom = "auto";
      overlay.style.height = `${box.height}px`;
      overlay.dataset.kb = "1";
      applied = true;
      const active = win.document?.activeElement;
      if (active && overlay.contains(active) && isTypingField(active)) {
        try {
          active.scrollIntoView({ block: "center" });
        } catch {
          /* old engines */
        }
      }
    } else if (applied) {
      overlay.style.top = "";
      overlay.style.bottom = "";
      overlay.style.height = "";
      delete overlay.dataset.kb;
      applied = false;
    }
  };
  const schedule = () => {
    if (frame) return;
    frame = typeof win.requestAnimationFrame === "function" ? win.requestAnimationFrame(apply) : (apply(), 0);
  };
  // A field focused while the keyboard is already up: the viewport does not change, so
  // scroll it into view after the keys settle.
  const onFocusIn = (e) => {
    if (!isTypingField(e.target)) return;
    win.setTimeout(() => {
      if (overlay.dataset.kb === "1" && win.document?.activeElement === e.target) {
        try {
          e.target.scrollIntoView({ block: "center" });
        } catch {
          /* ignore */
        }
      }
    }, 320);
  };
  vv.addEventListener("resize", schedule, { passive: true });
  vv.addEventListener("scroll", schedule, { passive: true });
  overlay.addEventListener("focusin", onFocusIn);
  schedule();
  return () => {
    vv.removeEventListener("resize", schedule);
    vv.removeEventListener("scroll", schedule);
    overlay.removeEventListener("focusin", onFocusIn);
    if (frame && typeof win.cancelAnimationFrame === "function") win.cancelAnimationFrame(frame);
    overlay.style.top = "";
    overlay.style.bottom = "";
    overlay.style.height = "";
    delete overlay.dataset.kb;
  };
}
