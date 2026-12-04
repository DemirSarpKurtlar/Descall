/**
 * When may a screen move focus into a text field on its own? (owner report, Dec 2026:
 * "in the admin menu the keyboard opens as soon as I enter a page", e.g. a feedback
 * thread focusing its reply box).
 *
 * Focusing an <input> / <textarea> opens the on-screen keyboard on a phone, a tablet or a
 * touch laptop, so there automatic focus never lands in a text field: dialogs, drawers and
 * pages focus their container (or a button) instead and the person taps the field when they
 * want to type. On a desktop with a mouse a field may still take focus, but only after an
 * explicit action that asked for typing (a reason dialog the admin just opened, Ctrl K);
 * passive navigation (opening a page, a thread, a dossier, a drawer, switching tabs) never
 * focuses a text field anywhere.
 *
 * Every admin surface goes through these helpers (src/components/admin/adminFocus.selftest.mjs
 * fails on a raw `autoFocus` / `.focus()` of a text field that does not):
 *   autoFocusText()            -> boolean for `autoFocus={autoFocusText()}` on a field the
 *                                 person just asked for (false on touch devices)
 *   focusInitial(root, opts)   -> moves the first focus into a dialog: its [data-autofocus]
 *                                 element when allowed, else a non-text control or the root
 *   focusTextField(el)         -> el.focus() for a field, skipped on touch devices
 *   ADMIN_MODAL_FOCUS          -> options for hooks/useModalFocus (same rule for its default
 *                                 "first focusable")
 */

const TEXT_INPUT_TYPES = new Set(["", "text", "search", "email", "number", "tel", "url", "password", "date", "datetime-local", "month", "time", "week"]);

function winOf(win) {
  if (win) return win;
  return typeof window !== "undefined" ? window : undefined;
}

function matches(win, query) {
  try {
    return typeof win?.matchMedia === "function" && Boolean(win.matchMedia(query)?.matches);
  } catch {
    return false;
  }
}

/** True on a phone, a tablet, a touch laptop or inside the native app shells. */
export function isTouchLike(win) {
  const w = winOf(win);
  if (!w) return true; // no window: nothing to focus, and never guess "desktop"
  try {
    if (w.Capacitor && typeof w.Capacitor.isNativePlatform === "function" && w.Capacitor.isNativePlatform()) return true;
  } catch {
    /* not the native app */
  }
  if (matches(w, "(pointer: coarse)") || matches(w, "(any-pointer: coarse)") || matches(w, "(hover: none)")) return true;
  const touchPoints = Number(w.navigator?.maxTouchPoints) || 0;
  if (touchPoints > 0) return true;
  const width = Number(w.innerWidth) || 0;
  const height = Number(w.innerHeight) || 0;
  // A narrow phone-sized window behaves like a phone (the admin phone layout).
  if (width > 0 && height > 0 && (width <= 760 || Math.min(width, height) < 500)) return true;
  return false;
}

/** May a text field take focus without a tap right now? (never on touch devices) */
export function shouldAutoFocusText(win) {
  return !isTouchLike(win);
}

/** `autoFocus={autoFocusText()}` for a field the person just asked for (a dialog they opened). */
export function autoFocusText(win) {
  return shouldAutoFocusText(win);
}

/** An element that brings up the on-screen keyboard when focused. */
export function isTextEntry(el) {
  if (!el || typeof el !== "object") return false;
  const tag = String(el.tagName || "").toUpperCase();
  if (tag === "TEXTAREA") return true;
  if (tag === "INPUT") {
    const type = String(el.getAttribute?.("type") ?? el.type ?? "").toLowerCase();
    return TEXT_INPUT_TYPES.has(type);
  }
  if (el.isContentEditable) return true;
  const ce = el.getAttribute?.("contenteditable");
  return ce === "" || ce === "true" || ce === "plaintext-only";
}

/** Whether automatic focus may land on `el`. */
export function mayAutoFocus(el, win) {
  if (!el) return false;
  return !isTextEntry(el) || shouldAutoFocusText(win);
}

/** el.focus() for a text field, skipped on touch devices. Returns whether it focused. */
export function focusTextField(el, { preventScroll = true, select = false, win } = {}) {
  if (!el || typeof el.focus !== "function" || !mayAutoFocus(el, win)) return false;
  el.focus({ preventScroll });
  if (select && typeof el.select === "function") el.select();
  return true;
}

const DEFAULT_FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/**
 * The element a dialog / drawer / menu should focus first:
 * its `selector` element when automatic focus may land there, else (with `fallbackFocusable`)
 * the first focusable that is not a text field, else the root itself.
 */
export function initialFocusTarget(root, { selector = "[data-autofocus]", fallbackFocusable = null, win } = {}) {
  if (!root) return null;
  const auto = selector ? root.querySelector?.(selector) : null;
  if (auto && mayAutoFocus(auto, win)) return auto;
  if (fallbackFocusable) {
    const list = Array.from(root.querySelectorAll?.(fallbackFocusable === true ? DEFAULT_FOCUSABLE : fallbackFocusable) || []);
    const pick = list.find((el) => mayAutoFocus(el, win));
    if (pick) return pick;
  }
  return root;
}

/** Focuses initialFocusTarget(root, opts); a root without tabindex gets tabindex="-1". */
export function focusInitial(root, opts = {}) {
  const target = initialFocusTarget(root, opts);
  if (!target || typeof target.focus !== "function") return null;
  if (target === root && root.getAttribute && !root.hasAttribute("tabindex")) root.setAttribute("tabindex", "-1");
  target.focus({ preventScroll: true });
  return target;
}

/**
 * hooks/useModalFocus options for admin dialogs: never the keyboard on touch devices, and the
 * "first focusable" fallback never picks a text field (a drawer or thread opens on its controls;
 * a field the person asked for marks itself with autoFocus={autoFocusText()} / data-autofocus).
 */
export const ADMIN_MODAL_FOCUS = Object.freeze({ allowTextFocus: () => shouldAutoFocusText(), textFallback: false });
