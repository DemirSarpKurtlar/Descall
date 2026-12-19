/**
 * Native haptics (iOS: Capacitor -> UIKit feedback generators; Android:
 * View.performHapticFeedback through window.DescallHaptics, see
 * android/.../DescallHapticsPlugin.java).
 *
 * One helper for the whole app. Every tick goes through one gate
 * (hapticMap.js createHapticGate): at most one tick per 40 ms unless the new
 * one is stronger, the same kind collapses, the same element does not tick
 * twice, and the per-device switch (Ayarlar > Bildirimler > Titreşim,
 * localStorage "descall:haptics") can turn everything off. Web, desktop and
 * Android browsers never tick (the tab bar lift / tick keep their short
 * vibrate on mobile web). Reduce Motion changes animation, not these taps.
 *
 * Taps: installIosHapticHints() ticks every meaningful tap in the app from one
 * delegated click listener (pressKindFor: buttons, rows, links, chips, tabs,
 * switches; data-haptic="off" opts out, data-haptic="<kind>" forces a kind).
 * It runs after the screen's own handlers and stays quiet when the screen
 * already played its own haptic for that gesture, so explicit calls
 * (send = success, long press = medium, ...) never double up. Click only fires
 * on a real tap, never after a scroll, a pan or a tap that stops momentum.
 *
 * Capacitor 8 exposes Light / Medium / Heavy. Rigid is Medium. Selection keeps
 * one prepared UISelectionFeedbackGenerator alive for the session
 * (selectionStart once, then one selectionChanged per tick, which re-prepares
 * it), so a tick is one bridge call instead of three.
 */
import { isNativeAndroid, isNativeIOS } from "../platform.js";
import { shouldEmitHaptic } from "./hapticCoalesce.js";
import {
  createHapticGate,
  HAPTICS_PREF_EVENT,
  HAPTICS_PREF_KEY,
  pressKindFor,
  readHapticsPref,
  sliderStep,
  SOFT_QUIET_MS,
} from "./hapticMap.js";

let plugin = null;
let loading = null;
let selectionArmed = false;
let callLive = false;
let hintsInstalled = false;
let prefCache = null;
const gate = createHapticGate();

function now() {
  try {
    return typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now();
  } catch {
    return Date.now();
  }
}

function storage() {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

/** Ayarlar > Bildirimler > Titreşim (this device, on by default). */
export function hapticsEnabled() {
  if (prefCache === null) prefCache = readHapticsPref(storage());
  return prefCache;
}

export function setHapticsEnabled(on) {
  prefCache = Boolean(on);
  try {
    if (on) storage()?.removeItem(HAPTICS_PREF_KEY);
    else storage()?.setItem(HAPTICS_PREF_KEY, "off");
  } catch {
    /* private mode: the session value still applies */
  }
  try {
    window.dispatchEvent(new CustomEvent(HAPTICS_PREF_EVENT, { detail: { on: prefCache } }));
  } catch {
    /* no window */
  }
  if (prefCache) hapticSelection();
}

/** Whether this device can tick at all (the switch is shown only there). */
export function hapticsSupported() {
  return isNativeIOS() || hasAndroidSystemHaptics();
}

function armSelection(mod) {
  if (selectionArmed || !mod?.Haptics) return;
  selectionArmed = true;
  try {
    mod.Haptics.selectionStart()?.catch?.(() => {});
  } catch {
    selectionArmed = false;
  }
}

export function primeHaptics() {
  if (!isNativeIOS()) return Promise.resolve(null);
  if (!loading) {
    loading = import("@capacitor/haptics")
      .then((mod) => {
        plugin = mod;
        armSelection(mod);
        return mod;
      })
      .catch(() => {
        loading = null;
        return null;
      });
  }
  return loading;
}

/**
 * Android shell bridge: synchronous, so the tick reaches the UI thread in the
 * same frame as the press (no Capacitor message queue, no promise).
 */
function androidBridge() {
  try {
    const bridge = typeof window !== "undefined" ? window.DescallHaptics : null;
    return bridge && typeof bridge.perform === "function" ? bridge : null;
  } catch {
    return null;
  }
}

/** Android shell with crisp system haptics (new APK). */
export function hasAndroidSystemHaptics() {
  return isNativeAndroid() && Boolean(androidBridge());
}

function performAndroid(kind) {
  const bridge = androidBridge();
  if (!bridge) return false;
  try {
    bridge.perform(kind === "soft" ? "selection" : kind);
    return true;
  } catch {
    return false;
  }
}

/** Gate + switch: true when this tick may play now. */
function mark(kind, opts) {
  if (!hapticsEnabled()) return false;
  return gate.allow(kind, now(), opts);
}

export { shouldEmitHaptic };

function runIos(mod, kind) {
  if (!mod?.Haptics) return;
  try {
    if (kind === "selection" || kind === "soft") {
      armSelection(mod);
      mod.Haptics.selectionChanged()?.catch?.(() => {});
      return;
    }
    if (kind === "light" || kind === "medium" || kind === "rigid") {
      const style = kind === "light" ? mod.ImpactStyle.Light : mod.ImpactStyle.Medium;
      mod.Haptics.impact({ style })?.catch?.(() => {});
      return;
    }
    const type = kind === "warning"
      ? mod.NotificationType.Warning
      : kind === "error"
        ? mod.NotificationType.Error
        : mod.NotificationType.Success;
    mod.Haptics.notification({ type })?.catch?.(() => {});
  } catch {
    /* old shell without the plugin */
  }
}

function play(kind, opts) {
  if (!isNativeIOS()) {
    if (hasAndroidSystemHaptics() && mark(kind, opts)) performAndroid(kind);
    return;
  }
  if (!mark(kind, opts)) return;
  if (plugin) runIos(plugin, kind);
  else primeHaptics().then((mod) => runIos(mod, kind));
}

/** UISelectionFeedback: tabs, chips, toggles, pickers, segments, slider steps. */
export function hapticSelection() {
  play("selection");
}

/** UIImpact light: buttons, rows, sheets, reactions, threshold commits. */
export function hapticImpactLight() {
  play("light");
}

/** UIImpact medium: long-press menus, pin, drag pickup, pull-to-refresh, hang up. */
export function hapticImpactMedium() {
  play("medium");
}

/** Capacitor has no Rigid style; medium is that collision (snap, drop). */
export function hapticImpactRigid() {
  play("rigid");
}

/** A message arrived in the chat on screen: one soft tick, never more than one per 1.5 s. */
export function hapticReceive() {
  try {
    if (typeof document !== "undefined" && document.visibilityState && document.visibilityState !== "visible") return;
  } catch {
    /* no document */
  }
  play("soft", { quietAfterMs: SOFT_QUIET_MS });
}

function vibrate(ms) {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") navigator.vibrate(ms);
  } catch {
    /* missing or blocked outside a gesture */
  }
}

/** Capacitor haptics on the native shells; a short vibrate on mobile web. */
function playAnywhere(kind, vibrateMs) {
  if (isNativeIOS()) {
    play(kind);
    return;
  }
  if (isNativeAndroid()) {
    if (!mark(kind)) return;
    if (performAndroid(kind)) return;
    const run = (mod) => {
      if (!mod?.Haptics) return;
      try {
        if (kind === "selection") {
          mod.Haptics.selectionStart();
          mod.Haptics.selectionChanged();
          mod.Haptics.selectionEnd();
          return;
        }
        const style = kind === "medium" ? mod.ImpactStyle.Medium : mod.ImpactStyle.Light;
        mod.Haptics.impact({ style })?.catch?.(() => {});
      } catch {
        /* old shell */
      }
    };
    if (plugin) run(plugin);
    else {
      import("@capacitor/haptics")
        .then((mod) => {
          plugin = mod;
          run(mod);
        })
        .catch(() => {});
    }
    return;
  }
  if (!mark(kind)) return;
  vibrate(vibrateMs);
}

/** Tab pill lifts off the bar. Medium impact on iOS/Android, a short vibrate on the web. */
export function hapticTabLift() {
  playAnywhere("medium", 14);
}

/** Finger crossed onto another tab. Selection tick; coalesced so a fast flick does not buzz every frame. */
export function hapticTabTick() {
  playAnywhere("selection", 8);
}

export function hapticSuccess() {
  play("success");
}

export function hapticWarning() {
  play("warning");
}

export function hapticError() {
  play("error");
}

/** Toast by kind (ToastContext): error / warning / success; collapses with the screen's own outcome haptic. */
export function hapticForToast(kind) {
  if (kind === "error") play("error");
  else if (kind === "warning") play("warning");
  else if (kind === "success") play("success");
}

/** One success per live call. Reset when the call actually ends. */
export function hapticCallConnected() {
  if (callLive) return;
  callLive = true;
  hapticSuccess();
}

/**
 * The call ended. When it had connected, a medium tick says so (the other side
 * hung up, the link dropped); stays quiet right after the hang-up button's own tick.
 */
export function resetCallHaptic() {
  const wasLive = callLive;
  callLive = false;
  if (wasLive) play("medium", { quietAfterMs: 700 });
}

/** Back-compat for the reply-swipe and swipe-back commits. */
export function hapticLight() {
  hapticImpactLight();
}

/** Back-compat (pre Dec 2026 name): the kind a press on `target` makes. */
export function hapticKindForElement(target) {
  return pressKindFor(target);
}

function cursorOf(el) {
  try {
    return window.getComputedStyle(el).cursor;
  } catch {
    return "";
  }
}

/**
 * Every meaningful tap ticks (see the header). Plus slider steps
 * (input[type=range]: one selection tick per tenth and at both ends).
 */
export function installIosHapticHints() {
  if (typeof document === "undefined" || hintsInstalled) return;
  // Android only with the system-haptics bridge: the Capacitor vibrator fallback
  // is a 50-100 ms buzz, too heavy for every chip and toggle.
  if (!isNativeIOS() && !hasAndroidSystemHaptics()) return;
  hintsInstalled = true;
  primeHaptics();
  document.addEventListener("pointerdown", (event) => {
    if (event.button > 0 || event.isPrimary === false) return;
    gate.startGesture(now());
  }, { capture: true, passive: true });
  document.addEventListener("click", (event) => {
    if (event.button > 0 || !event.isTrusted) return;
    if (!hapticsEnabled()) return;
    const target = event.target;
    const kind = pressKindFor(target, { cursorOf });
    if (!kind) return;
    // After the screen's own handlers (React's root listeners run after this
    // capture listener): an explicit haptic played for this gesture wins.
    setTimeout(() => play(kind, { source: "auto", target }), 0);
  }, { capture: true, passive: true });
  // Drag reorder (rules, roles, channels, servers): lift on pickup, a rigid
  // snap on drop. Same-kind explicit ticks in the handlers collapse with these.
  let reordering = false;
  document.addEventListener("dragstart", (event) => {
    const t = event.target;
    // Only the app's own reorderable rows, never a dragged image or link.
    reordering = Boolean(t?.closest?.("[draggable='true']")) && !t?.closest?.("[data-haptic='off']");
    if (reordering) play("medium", { target: null });
  }, { capture: true, passive: true });
  document.addEventListener("dragend", () => {
    reordering = false;
  }, { capture: true, passive: true });
  document.addEventListener("drop", () => {
    if (reordering) play("rigid", { target: null });
  }, { capture: true, passive: true });
  const steps = new WeakMap();
  document.addEventListener("input", (event) => {
    const el = event.target;
    if (!el || String(el.tagName || "").toUpperCase() !== "INPUT" || String(el.type || "").toLowerCase() !== "range") return;
    if (el.closest?.("[data-haptic='off']")) return;
    const step = sliderStep(el.value, el.min === "" ? 0 : el.min, el.max === "" ? 100 : el.max);
    const prev = steps.get(el);
    steps.set(el, step);
    if (prev !== undefined && prev !== step) play("selection", { target: null });
  }, { capture: true, passive: true });
}
