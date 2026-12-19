/**
 * Haptic map (Dec 2026, owner report "iOS'ta çok çok az titreşim var, Bump
 * uygulaması gibi her şeyde titreşim olmalı"). Pure rules, no DOM globals and
 * no Capacitor, so the selftest runs them in node:
 *
 *   - which kind a tap on an element makes (`pressKindFor`), opt out with
 *     data-haptic="off", force a kind with data-haptic="<kind>"
 *   - the gate (`createHapticGate`): at most one tick per MIN_GAP_MS unless the
 *     new one is stronger, same kind collapses inside COLLAPSE_MS, the same
 *     element does not tick twice inside SAME_TARGET_MS, and a delegated
 *     ("auto") tap tick stays quiet when the screen already played its own
 *     haptic for that gesture
 *   - slider steps (`sliderStep`) and toast kinds (`toastHaptic`)
 *   - the per-device switch (`readHapticsPref`, Ayarlar > Bildirimler > Titreşim)
 *
 * Strengths follow Apple's HIG: selection for tabs / switches / segments /
 * pickers / chips, light impact for buttons and rows, medium for lift
 * (long press, drag pickup, pull-to-refresh threshold, hang up), rigid for a
 * snap / drop, success / warning / error for outcomes, soft (a throttled
 * selection) for a message arriving in the chat on screen.
 */

export const HAPTIC_KINDS = Object.freeze(["soft", "selection", "light", "medium", "rigid", "success", "warning", "error"]);

const PRIORITY = Object.freeze({ soft: 0, selection: 1, light: 2, medium: 3, rigid: 3, success: 4, warning: 4, error: 5 });

/** Never more than one tick in this window, unless the new one is stronger. */
export const MIN_GAP_MS = 40;
/** The same element (e.g. a label and the checkbox it forwards to) ticks once. */
export const SAME_TARGET_MS = 150;
/** Same kind inside this window collapses (an explicit success then the toast that reports it). */
export const COLLAPSE_MS = Object.freeze({
  soft: 1500,
  selection: 40,
  light: 40,
  medium: 90,
  rigid: 90,
  success: 450,
  warning: 450,
  error: 450,
});
/** A message arriving stays quiet right after any other haptic. */
export const SOFT_QUIET_MS = 400;

export const HAPTICS_PREF_KEY = "descall:haptics";
export const HAPTICS_PREF_EVENT = "descall:haptics-pref";

export function isHapticKind(kind) {
  return HAPTIC_KINDS.includes(kind);
}

/** Per-device switch, on unless the user turned it off. */
export function readHapticsPref(storage) {
  try {
    return storage?.getItem?.(HAPTICS_PREF_KEY) !== "off";
  } catch {
    return true;
  }
}

/**
 * The gate every haptic goes through.
 * allow(kind, now, { source: "explicit" | "auto", target, quietAfterMs })
 * startGesture(now): a finger went down; an "auto" tick for that gesture is
 * skipped when an explicit haptic already played since then.
 */
export function createHapticGate() {
  let lastAt = -Infinity;
  let lastPriority = -1;
  let lastTarget = null;
  let gestureAt = -Infinity;
  let explicitAt = -Infinity;
  const byKind = Object.create(null);
  return {
    startGesture(now) {
      gestureAt = now;
    },
    allow(kind, now, { source = "explicit", target = null, quietAfterMs = 0 } = {}) {
      if (!isHapticKind(kind)) return false;
      if (source === "auto" && explicitAt >= gestureAt) return false;
      if (quietAfterMs > 0 && now - lastAt < quietAfterMs) return false;
      const prevKind = byKind[kind];
      if (prevKind !== undefined && now - prevKind < COLLAPSE_MS[kind]) return false;
      if (target && target === lastTarget && now - lastAt < SAME_TARGET_MS) return false;
      if (now - lastAt < MIN_GAP_MS && PRIORITY[kind] <= lastPriority) return false;
      lastAt = now;
      lastPriority = PRIORITY[kind];
      lastTarget = target || null;
      byKind[kind] = now;
      if (source !== "auto") explicitAt = now;
      return true;
    },
    /** An explicit haptic was played elsewhere (kept for callers that bypass allow). */
    noteExplicit(now) {
      explicitAt = now;
    },
  };
}

/* ---- tap classification ---------------------------------------------------- */

const FIELD = "input, textarea, select, [contenteditable='true'], [contenteditable='']";

/** Controls that tick on a tap. */
const INTERACTIVE = [
  "button",
  "a[href]",
  "summary",
  "label",
  "[role='button']",
  "[role='link']",
  "[role='menuitem']",
  "[role='menuitemradio']",
  "[role='menuitemcheckbox']",
  "[role='option']",
  "[role='tab']",
  "[role='switch']",
  "[role='checkbox']",
  "[role='radio']",
  "[role='gridcell']",
  "[onclick]",
].join(",");

/** Selection-style controls: a value changes, nothing is "pressed". */
const SELECTION = [
  "[role='switch']",
  "[role='tab']",
  "[role='checkbox']",
  "[role='radio']",
  "[role='option']",
  "[role='menuitemradio']",
  "[role='menuitemcheckbox']",
  "[aria-pressed]",
  "[aria-checked]",
  ".us-toggle",
  ".g-tab",
  ".mobile-tab",
  ".us-segment",
  ".us-theme-card",
  ".shop-category-tab",
  ".calls-filter-chip",
  ".auth-tab",
  ".us-nav-item",
  ".status-picker-item",
  ".emoji-btn",
  ".emoji-chip",
  ".reaction-chip",
  ".report-reason-chip",
  ".g-activity-seg button",
  ".g-seg button",
  ".svh-seg button",
  ".svh-chip",
  ".chip",
].join(",");

/** Exclusive controls already current: tapping them changes nothing, so they stay quiet. */
const EXCLUSIVE_CURRENT = [
  "[aria-current='page']",
  "[role='tab'][aria-selected='true']",
  "[role='radio'][aria-checked='true']",
  "[role='menuitemradio'][aria-checked='true']",
  "[role='option'][aria-selected='true']",
  ".g-tab[aria-current='page']",
  ".mobile-tab.active",
  ".us-segment.selected",
  ".us-theme-card.selected",
  ".shop-category-tab.active",
  ".calls-filter-chip.active",
  ".auth-tab.active",
  ".us-nav-item.active",
  ".status-picker-item.active",
  ".report-reason-chip.active",
  ".g-activity-seg button.on",
].join(",");

/** How far up an element with cursor: pointer (a clickable div with no role) is looked for. */
const POINTER_DEPTH = 6;

function attr(el, name) {
  try {
    return typeof el?.getAttribute === "function" ? el.getAttribute(name) : null;
  } catch {
    return null;
  }
}

function isDisabled(el) {
  if (!el) return false;
  if (el.disabled === true) return true;
  if (attr(el, "aria-disabled") === "true") return true;
  try {
    if (typeof el.closest === "function" && el.closest("fieldset[disabled], [aria-disabled='true'], [inert]")) return true;
  } catch {
    /* selector support */
  }
  return false;
}

function matches(el, sel) {
  try {
    return typeof el?.matches === "function" && el.matches(sel);
  } catch {
    return false;
  }
}

/**
 * Which haptic a tap on `target` makes, or null.
 * opts.cursorOf(el) -> computed cursor (the DOM installer passes getComputedStyle);
 * it finds clickable divs and rows that have no role.
 */
export function pressKindFor(target, { cursorOf } = {}) {
  if (!target || typeof target.closest !== "function") return null;
  const forced = target.closest("[data-haptic]");
  if (forced) {
    const v = attr(forced, "data-haptic");
    if (v === "off" || v === "none") return null;
    if (isHapticKind(v)) return isDisabled(forced) ? null : v;
  }
  const field = target.closest(FIELD);
  if (field) {
    const tag = String(field.tagName || "").toUpperCase();
    const type = String(attr(field, "type") || "").toLowerCase();
    if (tag === "INPUT" && (type === "checkbox" || type === "radio")) {
      if (isDisabled(field)) return null;
      if (type === "radio" && field.checked === true) return null;
      return "selection";
    }
    if (tag === "INPUT" && (type === "button" || type === "submit" || type === "reset")) {
      return isDisabled(field) ? null : "light";
    }
    return null;
  }
  let control = target.closest(INTERACTIVE);
  if (!control && typeof cursorOf === "function") {
    let el = target;
    for (let i = 0; el && i < POINTER_DEPTH; i += 1) {
      const tag = String(el.tagName || "").toUpperCase();
      if (tag === "BODY" || tag === "HTML") break;
      let cursor = "";
      try {
        cursor = cursorOf(el) || "";
      } catch {
        cursor = "";
      }
      if (cursor === "pointer") {
        control = el;
        break;
      }
      el = el.parentElement || null;
    }
  }
  if (!control) return null;
  if (isDisabled(control)) return null;
  if (String(control.tagName || "").toUpperCase() === "LABEL") {
    // A label forwards to its control: a checkbox / radio ticks once (as itself),
    // a text field only gets focus (the keyboard is feedback enough).
    const forwarded = control.control;
    if (forwarded) {
      const type = String(attr(forwarded, "type") || "").toLowerCase();
      return type === "checkbox" || type === "radio" ? (isDisabled(forwarded) ? null : "selection") : null;
    }
  }
  const selection = target.closest(SELECTION);
  if (selection && (selection === control || (typeof control.contains === "function" && control.contains(selection)) || (typeof selection.contains === "function" && selection.contains(control)))) {
    if (matches(selection, EXCLUSIVE_CURRENT) || matches(control, EXCLUSIVE_CURRENT)) return null;
    return "selection";
  }
  if (matches(control, EXCLUSIVE_CURRENT)) return null;
  return "light";
}

/* ---- sliders, toasts -------------------------------------------------------- */

export const SLIDER_STEPS = 10;

/**
 * Bucket of a slider value (0..steps). A tick plays when the bucket changes,
 * so dragging a 0-100 slider ticks every 10 and at both ends.
 */
export function sliderStep(value, min = 0, max = 100, steps = SLIDER_STEPS) {
  const lo = Number(min);
  const hi = Number(max);
  const v = Number(value);
  if (!Number.isFinite(v) || !Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) return 0;
  const f = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
  return Math.round(f * steps);
}

/** Toast kind -> haptic (info / progress / presence stay quiet). */
export function toastHaptic(kind) {
  if (kind === "error") return "error";
  if (kind === "warning") return "warning";
  if (kind === "success") return "success";
  return null;
}
