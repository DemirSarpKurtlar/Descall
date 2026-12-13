import { useEffect, useMemo, useRef } from "react";
import { isDesktopShell } from "../lib/desktopShell.js";
import { flushSync } from "react-dom";
import { Capacitor } from "@capacitor/core";
import {
  PHASE,
  SWIPE_BACK_DEFAULTS,
  classifyStart,
  createSwipeBackMachine,
  layerFrame,
} from "../lib/edgeSwipeBack";
import { hapticLight, primeHaptics } from "../lib/haptics";
import { NAV_FADE_MS, NAV_SPRING, navCleanupDelay, navCleanupStep, navCurve, navFadeAt, navKeyframeTimes } from "../lib/navTransition.js";

/**
 * iOS-style interactive swipe-back for inner mobile screens.
 *
 *   useEdgeSwipeBack({
 *     enabled,                 // only where the main nav is hidden
 *     onBack,                  // the screen's own back handler (same as its ‹ button)
 *     surfaceRef | getSurface, // the page that follows the finger
 *     underlayRef | getUnderlay, // the live previous screen (parallax + dim), optional
 *     placeholder,             // no live previous screen → skeleton placeholder
 *     priority,                // nested screens: the highest enabled one wins
 *     canGoBack,               // false = no previous page: edge drag rubber-bands and returns
 *   })
 *
 * Motion follows /workspace/design/apple-design.md: 10px hysteresis, 1:1
 * tracking, commit by release-velocity sign + momentum projection, the finger's
 * velocity handed to a critically damped spring, interruptible from the live
 * position, haptic in the same frame as the commit, reduced motion = cross-fade.
 *
 * One shared touch driver serves every registered screen, so nested screens
 * never both react. Frames are transform/opacity only, written straight to
 * the DOM (no React render per frame). Disabled on desktop / Electron (no touch
 * input, and callers pass enabled=false there) and in the Android app, where the
 * system back gesture already runs the same back handler.
 */

// Anything open on top of the page owns the touch: modals, sheets, menus,
// pickers, the full-screen call view.
export const SWIPE_BACK_BLOCKERS = [
  "[aria-modal='true']",
  "[role='dialog']",
  "[role='alertdialog']",
  "[role='menu']",
  "[data-swipe-back-block]",
  "[data-call-overlay]",
  ".vc-mobile-overlay",
  ".video-conference",
  ".voice-call-overlay",
  ".incoming-call-card",
  ".modal-backdrop",
  ".server-modal-overlay",
  ".add-modal-backdrop",
  ".login-modal-overlay",
  ".report-modal-overlay",
  ".invite-modal-overlay",
  ".legal-modal-backdrop",
  ".age-gate-backdrop",
  ".conv-confirm-overlay",
  ".feedback-overlay",
  ".shop-gift-backdrop",
  ".settings-overlay",
  ".voice-effects-panel-overlay",
  ".server-icon-picker-overlay",
  ".server-voice-menu-backdrop",
  ".members-panel-backdrop",
  ".img-crop-overlay",
  ".giphy-overlay",
  ".message-media-lightbox",
  ".reaction-picker",
  ".message-inline-picker",
  ".emoji-picker",
  ".status-picker-portal",
  ".profile-popover",
  ".user-profile-card",
  ".g-profile-scrim",
  ".g-alert-scrim",
  ".g-profile-sheet",
  ".pfs-scrim",
  ".rps-overlay",
  ".user-settings-shell",
].join(",");

// Non-blocking banners that happen to use role="dialog".
const NON_BLOCKING = ".ios-pwa-banner, .dc-consent, .mobile-drawer-backdrop";

// Starting a body-zone swipe on these never steals the touch (edge still works).
const NO_SWIPE_TARGETS =
  "input, textarea, select, [contenteditable='true'], [contenteditable=''], input[type='range'], [role='slider'], video, canvas, [data-no-swipe-back], .swipe-reveal-row, .conv-group-wrap.is-swipeable";

const SPRING_COMPLETE_MS = 300;
const SPRING_CANCEL_MS = 340;
const FADE_MS = 200;

function isVisible(el) {
  if (!el || el.nodeType !== 1 || !el.isConnected) return false;
  const rects = el.getClientRects();
  if (!rects.length) return false;
  const style = window.getComputedStyle(el);
  if (style.visibility === "hidden" || style.display === "none") return false;
  if (Number(style.opacity) === 0) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 1 && rect.height > 1;
}

/**
 * isVisible() from style alone (no layout pass). A push starts in the layout
 * effect of the commit that shows the screen, before its first frame: a
 * getClientRects() there laid the whole new chat out a second time (the
 * composer had already resized it after the list's own measurement).
 */
function isShownByStyle(el) {
  if (!el || el.nodeType !== 1 || !el.isConnected) return false;
  if (typeof el.checkVisibility !== "function") return isVisible(el);
  return el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
}

/** The first visible overlay that is not the screen's own container, or null. */
export function findBlockingOverlay(surface, doc = typeof document !== "undefined" ? document : null) {
  if (!doc) return null;
  const candidates = doc.querySelectorAll(SWIPE_BACK_BLOCKERS);
  for (const el of candidates) {
    if (el.matches(NON_BLOCKING)) continue;
    // The settings sheet itself is a dialog, it only blocks screens beneath it.
    if (surface && el.contains(surface)) continue;
    if (isVisible(el)) return el;
  }
  // Mobile members panel slides over the chat as a fixed sheet.
  const members = doc.querySelector(".members-panel");
  if (members && (!surface || !members.contains(surface)) && isVisible(members) && window.getComputedStyle(members).position === "fixed") {
    return members;
  }
  return null;
}

function scrollsHorizontally(el) {
  if (!(el.scrollWidth > el.clientWidth + 2)) return false;
  const overflowX = window.getComputedStyle(el).overflowX;
  return overflowX === "auto" || overflowX === "scroll" || overflowX === "overlay";
}

/** Walks from the touch target up to the surface: horizontal scrollers / sliders / inputs. */
export function inspectTouchTarget(target, surface) {
  let onHorizontalScroller = false;
  let onNoSwipeTarget = false;
  let el = target && target.nodeType === 1 ? target : target?.parentElement;
  while (el && el !== surface && el !== document.body) {
    if (!onNoSwipeTarget && el.matches?.(NO_SWIPE_TARGETS)) onNoSwipeTarget = true;
    if (!onHorizontalScroller && scrollsHorizontally(el)) onHorizontalScroller = true;
    if (onHorizontalScroller && onNoSwipeTarget) break;
    el = el.parentElement;
  }
  return { onHorizontalScroller, onNoSwipeTarget };
}

function hasTextSelection() {
  try {
    const sel = window.getSelection?.();
    return Boolean(sel && !sel.isCollapsed && String(sel).trim().length > 0);
  } catch {
    return false;
  }
}

let safeAreaProbe = null;
/** Left safe-area inset (landscape notch / Dynamic Island side), widens the edge band. */
/** Screen-left band that always belongs to swipe-back (edge width + landscape inset). */
export function swipeBackEdgeBand() {
  return SWIPE_BACK_DEFAULTS.edgeWidth + safeAreaLeft();
}

/**
 * A reply swipe that has locked calls this while swipe-back may still be
 * pending on the same finger. Only a not-yet-locked back gesture stands down.
 * An edge swipe that already owns the page (DRAGGING) is left alone.
 */
export function cancelSwipeBackIfPending() {
  if (candidate && candidate.resolved === false) {
    candidate = null;
    return true;
  }
  if (machine.state.phase !== PHASE.PENDING) return false;
  machine.reset();
  candidate = null;
  return true;
}

// Read on every touchstart on a message bubble (reply swipe edge band): a
// getComputedStyle there forced a style recalc of the whole page at the start
// of each scroll. The inset only changes with the viewport width (rotation), so
// the value is cached until a resize that changes the width. The keyboard
// resizes the height only (iOS 26 resizes-content): clearing on every resize
// re-read it on the first touch after each keyboard open / close.
let safeAreaLeftCache = null;
let safeAreaLeftWidth = -1;
let safeAreaLeftWatch = false;

function safeAreaLeft() {
  if (safeAreaLeftCache != null) return safeAreaLeftCache;
  const n = readSafeAreaLeft();
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    if (!safeAreaLeftWatch) {
      safeAreaLeftWatch = true;
      const reset = (e) => {
        if (e?.type === "resize" && window.innerWidth === safeAreaLeftWidth) return;
        safeAreaLeftCache = null;
      };
      window.addEventListener("resize", reset, { passive: true });
      window.addEventListener("orientationchange", reset, { passive: true });
    }
    safeAreaLeftCache = n;
    safeAreaLeftWidth = window.innerWidth;
  }
  return n;
}

function readSafeAreaLeft() {
  try {
    if (!safeAreaProbe || !safeAreaProbe.isConnected) {
      safeAreaProbe = document.createElement("div");
      safeAreaProbe.setAttribute("aria-hidden", "true");
      safeAreaProbe.style.cssText =
        "position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;padding-left:env(safe-area-inset-left,0px)";
      document.body.appendChild(safeAreaProbe);
    }
    const n = Number.parseFloat(window.getComputedStyle(safeAreaProbe).paddingLeft);
    return Number.isFinite(n) ? n : 0;
  } catch {
    return 0;
  }
}

function prefersReducedMotion() {
  try {
    // The in-app "Reduce motion" setting (html.reduce-motion) counts like the system one.
    if (document.documentElement.classList.contains("reduce-motion")) return true;
    return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
  } catch {
    return false;
  }
}

/** Touch-capable mobile runtimes only. Electron and the Android app opt out. */
export function swipeBackSupported() {
  if (typeof window === "undefined") return false;
  if (isDesktopShell()) return false;
  if (/Electron/i.test(navigator.userAgent || "")) return false;
  try {
    if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android") return false;
  } catch {
    /* web */
  }
  return "ontouchstart" in window || (navigator.maxTouchPoints || 0) > 0;
}

/* ───────────────────────── registry ───────────────────────── */

const entries = new Set();
let registrationOrder = 0;

function resolve(ref, getter) {
  if (typeof getter === "function") return getter() || null;
  return ref?.current || null;
}

function entrySurface(entry) {
  const props = entry.props.current;
  return resolve(props.surfaceRef, props.getSurface);
}

function entryUnderlay(entry) {
  const props = entry.props.current;
  return resolve(props.underlayRef, props.getUnderlay);
}

/** The screen a new touch belongs to: highest priority, then most recently mounted. */
function entryCanGoBack(entry) {
  const props = entry.props.current;
  return props.canGoBack !== false && typeof props.onBack === "function";
}

/** Cheap first check: the finger landed inside an open overlay (closest(), no style reads). */
function targetInOverlay(target) {
  const el = target && target.nodeType === 1 ? target : target?.parentElement;
  const hit = el?.closest?.(SWIPE_BACK_BLOCKERS);
  return Boolean(hit && !hit.matches(NON_BLOCKING));
}

function pickEntry(target) {
  if (target && targetInOverlay(target)) return null;
  const ordered = [...entries]
    .filter((entry) => entry.props.current.enabled && (entryCanGoBack(entry) || entry.props.current.canGoBack === false))
    .sort((a, b) => (b.props.current.priority || 0) - (a.props.current.priority || 0) || b.order - a.order);
  for (const entry of ordered) {
    const surface = entrySurface(entry);
    if (!surface || !isVisible(surface)) continue;
    if (findBlockingOverlay(surface)) return null;
    return { entry, surface };
  }
  return null;
}

/* ───────────────────────── driver ───────────────────────── */

const machine = createSwipeBackMachine(SWIPE_BACK_DEFAULTS);
let candidate = null; // { entry, surface, touchId }
let session = null; // visual session (layers + saved styles)
let anim = null; // { raf, kind }
let frameRaf = 0;
let pendingX = null;
let listenersOn = false;

function saveStyles(el, props) {
  // A transition still held off by restoreWithoutTransition is the element's
  // real value: put it back before reading, or the next restore keeps "none".
  releaseHeldTransition(el);
  const saved = {};
  for (const prop of props) saved[prop] = el.style[prop];
  return saved;
}

function restoreStyles(el, saved) {
  if (!el || !saved) return;
  for (const [prop, value] of Object.entries(saved)) el.style[prop] = value;
}

/**
 * Hands the previous screen back to its stylesheet position in one jump. The
 * list drawer has a 0.38 s CSS transform transition: restoring its inline
 * parallax offset (-30%) with that transition live slid the list over the
 * chat it had just been covered by (cancelled swipe, finished push). The
 * jump is invisible: the screen on top still covers it at this point.
 *
 * The transition stays "none" until the next frame has been styled and is
 * given back two frames later. No getComputedStyle() to commit it at once:
 * that forced a full style pass of the list (and of the chat still mounted
 * next to it) at the end of every pop, 75-110 ms at 4x CPU.
 */
const heldTransitions = new Map(); // element -> inline transition to give back
let heldRaf = 0;
function releaseHeldTransition(el) {
  if (!heldTransitions.has(el)) return;
  el.style.transition = heldTransitions.get(el);
  heldTransitions.delete(el);
}
function releaseHeldTransitions() {
  heldRaf = 0;
  for (const el of [...heldTransitions.keys()]) releaseHeldTransition(el);
}
function restoreWithoutTransition(el, saved) {
  if (!el || !saved) return;
  const { transition = "", ...rest } = saved;
  el.style.transition = "none";
  for (const [prop, value] of Object.entries(rest)) el.style[prop] = value;
  heldTransitions.set(el, transition);
  if (heldRaf) return;
  heldRaf = requestAnimationFrame(() => {
    heldRaf = requestAnimationFrame(releaseHeldTransitions);
  });
}

function zIndexOf(el) {
  const z = Number.parseInt(window.getComputedStyle(el).zIndex, 10);
  return Number.isFinite(z) ? z : 0;
}

function createPlaceholder() {
  const el = document.createElement("div");
  el.className = "edge-swipe-placeholder";
  el.setAttribute("aria-hidden", "true");
  const rows = Array.from({ length: 9 }, () => '<div class="esp-row"><span class="esp-avatar"></span><span class="esp-lines"><span></span><span></span></span></div>').join("");
  el.innerHTML = `<div class="esp-rail"></div><div class="esp-list"><div class="esp-head"><span></span></div>${rows}</div>`;
  return el;
}

function isVerticalScroller(el) {
  if (!(el.scrollHeight > el.clientHeight + 1)) return false;
  const oy = window.getComputedStyle(el).overflowY;
  return oy === "auto" || oy === "scroll" || oy === "overlay";
}

/**
 * The touchmove listeners are passive, so a recognised swipe cannot rely on
 * preventDefault to keep the list under the finger still (WebKit fixes a
 * sequence's dispatch mode at touchstart). Instead the scrollers between the
 * touch target and the page stop being user-scrollable while the page moves.
 * Once per swipe, only the target's ancestors.
 */
function freezeScrollers(target, surface) {
  const frozen = [];
  let el = target && target.nodeType === 1 ? target : target?.parentElement;
  while (el && el !== document.body && el !== document.documentElement) {
    if (isVerticalScroller(el)) {
      frozen.push([el, el.style.overflowY]);
      el.style.overflowY = "hidden";
    }
    if (el === surface) break;
    el = el.parentElement;
  }
  return frozen;
}

function unfreezeScrollers(frozen) {
  if (!frozen) return;
  for (const [el, value] of frozen) el.style.overflowY = value;
}

/** Text selection off while a finger drags a page (html-wide, so only for gestures). */
function markGesture(on) {
  const cl = document.documentElement.classList;
  // user-select is inherited: toggling it on <html> restyles the whole document,
  // and even a no-op remove() fires attribute observers, so only touch it on a change.
  if (on && !cl.contains("edge-swipe-active")) cl.add("edge-swipe-active");
  else if (!on && cl.contains("edge-swipe-active")) cl.remove("edge-swipe-active");
}

function beginSession(entry, surface, target = null, { programmatic = false, measure = true } = {}) {
  const props = entry.props.current;
  const parent = surface.parentNode;
  if (!parent) return null;
  // A push (measure: false) slides a full-width phone screen: the window width,
  // without forcing a layout of the screen that has just been committed.
  const width = (measure ? surface.getBoundingClientRect().width : 0) || window.innerWidth;
  const reduceMotion = prefersReducedMotion();
  const options = { ...SWIPE_BACK_DEFAULTS, ...(props.dimOpacity != null ? { dimOpacity: props.dimOpacity } : null) };
  const canGoBack = entryCanGoBack(entry);

  let underlay = canGoBack ? entryUnderlay(entry) : null;
  if (underlay === surface || (underlay && underlay.contains(surface))) underlay = null;
  let placeholder = null;
  if (canGoBack && !underlay && props.placeholder) {
    placeholder = createPlaceholder();
    parent.insertBefore(placeholder, surface);
    underlay = placeholder;
  }

  // Stacking: previous screen < dim + edge shadow < current screen. Only
  // reorder when they share a parent (same stacking context); an underlay in
  // another context (the app under the settings sheet) is already beneath.
  const sibling = Boolean(underlay && underlay.parentNode === parent);
  const baseZ = sibling ? zIndexOf(underlay) : 0;
  const surfaceZ = Math.max(zIndexOf(surface), baseZ + 2);

  const parentStyle = window.getComputedStyle(parent);
  const layerPosition = parentStyle.position === "static" ? "fixed" : "absolute";

  const scrim = document.createElement("div");
  // No previous page: an opaque backdrop shows behind the rubber-banding page.
  scrim.className = canGoBack ? "edge-swipe-scrim" : "edge-swipe-scrim is-void";
  scrim.setAttribute("aria-hidden", "true");
  scrim.style.position = layerPosition;
  scrim.style.zIndex = String(surfaceZ - 1);
  const shadow = document.createElement("div");
  shadow.className = "edge-swipe-shadow";
  shadow.setAttribute("aria-hidden", "true");
  shadow.style.position = layerPosition;
  shadow.style.zIndex = String(surfaceZ - 1);
  if (reduceMotion) shadow.style.display = "none";
  // Appended after the last child, never inserted before the page: an insert
  // in front of it re-matches every sibling selector on the page and restyled
  // the whole chat (~175 ms at 4x CPU) in the commit of an opening chat. The
  // explicit z-index orders them, not the DOM position.
  parent.appendChild(scrim);
  parent.appendChild(shadow);

  const surfaceSaved = saveStyles(surface, ["transform", "transition", "willChange", "zIndex", "opacity", "visibility", "position"]);
  surface.style.transition = "none";
  surface.style.willChange = reduceMotion ? "opacity" : "transform";
  surface.style.zIndex = String(surfaceZ);
  if (window.getComputedStyle(surface).position === "static" && !/flex|grid/.test(parentStyle.display)) {
    surface.style.position = "relative";
  }
  surface.classList.add("edge-swipe-surface");

  let underlaySaved = null;
  if (underlay && underlay !== placeholder) {
    underlaySaved = saveStyles(underlay, ["transform", "transition", "willChange", "pointerEvents"]);
    underlay.style.transition = "none";
    underlay.style.willChange = "transform";
    underlay.classList.add("edge-swipe-underlay");
  }
  if (underlay) underlay.style.pointerEvents = "none";

  parent.classList.add("edge-swipe-host");
  if (!programmatic) markGesture(true);
  const frozen = freezeScrollers(target, surface);

  return {
    entry,
    surface,
    parent,
    underlay,
    placeholder,
    scrim,
    shadow,
    width,
    options,
    reduceMotion,
    surfaceSaved,
    underlaySaved,
    frozen,
    canGoBack,
    x: 0,
    finishing: false,
    committed: false,
  };
}

function renderFrame(s, x) {
  s.x = x;
  const f = layerFrame(x, s.width, s.options, s.reduceMotion);
  if (s.reduceMotion) {
    s.surface.style.opacity = String(f.surfaceOpacity);
  } else {
    s.surface.style.transform = `translate3d(${f.surfaceX}px,0,0)`;
    s.shadow.style.transform = `translate3d(${f.surfaceX}px,0,0)`;
    s.shadow.style.opacity = String(f.shadowOpacity);
  }
  if (s.underlay) s.underlay.style.transform = s.reduceMotion ? "none" : `translate3d(${f.underlayX}px,0,0)`;
  s.scrim.style.opacity = s.canGoBack ? String(f.dimOpacity) : "1";
}

function teardown(s, { keepSurfaceHidden = false } = {}) {
  // Once only: a push can end a back navigation that is still waiting to settle.
  if (!s || s.tornDown) return;
  s.tornDown = true;
  unfreezeScrollers(s.frozen);
  s.frozen = null;
  s.scrim.remove();
  s.shadow.remove();
  if (s.underlay && s.underlay !== s.placeholder) {
    s.underlay.classList.remove("edge-swipe-underlay");
    restoreWithoutTransition(s.underlay, s.underlaySaved);
  }
  if (!keepSurfaceHidden) {
    s.surface.classList.remove("edge-swipe-surface");
    restoreStyles(s.surface, s.surfaceSaved);
    s.parent.classList.remove("edge-swipe-host");
  }
  if (s.placeholder) {
    const ph = s.placeholder;
    if (s.finishing && ph.isConnected) {
      // The real previous screen is mounted underneath now, crossfade to it.
      ph.style.transition = `opacity ${FADE_MS}ms ease`;
      requestAnimationFrame(() => {
        ph.style.opacity = "0";
      });
      window.setTimeout(() => ph.remove(), FADE_MS + 60);
    } else {
      ph.remove();
    }
  }
  if (!session || session === s) markGesture(false);
  // The caller clears `session` right after teardown: run the waiters once it has.
  if (idleWaiters.size) requestAnimationFrame(flushIdleWaiters);
}

/* Work that would compete with a push / pop (the rest of a chat's history after
   its newest screenful) waits until no transition layers are left. */
const idleWaiters = new Set();
function flushIdleWaiters() {
  if (session || !idleWaiters.size) return;
  const list = [...idleWaiters];
  idleWaiters.clear();
  for (const fn of list) {
    try {
      fn();
    } catch (error) {
      console.error("[swipe-back] idle waiter failed", error);
    }
  }
}

/**
 * Runs fn now when no push / pop / swipe is on screen, else once it has
 * landed (at most maxWaitMs later). Returns a cancel function.
 */
export function whenNavMotionIdle(fn, { maxWaitMs = 1500 } = {}) {
  if (!session) {
    fn();
    return () => {};
  }
  let done = false;
  let timer = 0;
  const run = () => {
    if (done) return;
    done = true;
    idleWaiters.delete(run);
    if (timer) clearTimeout(timer);
    fn();
  };
  idleWaiters.add(run);
  timer = setTimeout(run, maxWaitMs);
  return () => {
    done = true;
    idleWaiters.delete(run);
    if (timer) clearTimeout(timer);
  };
}

/** Where a running motion is right now ({ x, v }), read from its compositor clock. */
function motionState(run = anim) {
  if (!run || !run.curve) return null;
  const a = run.animations?.[0];
  const t = a && a.currentTime != null ? Number(a.currentTime) : performance.now() - run.start;
  return run.curve.at(Number.isFinite(t) ? t : 0);
}

/**
 * Stops the running motion where it is: the compositor animations are
 * cancelled and the frame they were showing is written inline in the same
 * task, so nothing jumps (a finger catching the page, a second tap).
 */
function stopAnim() {
  const run = anim;
  anim = null;
  if (!run) return;
  if (run.raf) cancelAnimationFrame(run.raf);
  if (run.timer) clearTimeout(run.timer);
  if (run.animations) {
    const s = run.session;
    const now = motionState(run);
    if (s && !s.tornDown && now) renderFrame(s, now.x);
    for (const a of run.animations) {
      try {
        a.cancel();
      } catch {
        /* detached */
      }
    }
  }
}

/** Reduce Motion: a linear-in-time cross-fade with the same { duration, at } shape as navCurve. */
function fadeCurve(from, to, duration = NAV_FADE_MS) {
  return { from, to, duration, at: (t) => (t >= duration ? { x: to, v: 0 } : { x: from + (to - from) * navFadeAt(t, duration), v: 0 }) };
}

/**
 * The motion runs on the compositor (Web Animations, transform / opacity
 * only, keyframes sampled from the spring), so a busy main thread (the chat
 * mounting under a push, the list re-rendering after a pop) cannot stall or
 * stretch it. Returns the animations, or null where WAAPI is missing.
 */
function startCompositorMotion(s, curve) {
  const els = [s.surface, s.shadow, s.underlay, s.scrim];
  if (!els.every((el) => !el || typeof el.animate === "function")) return null;
  const surface = [];
  const shadow = [];
  const underlay = [];
  const scrim = [];
  for (const { offset, t } of navKeyframeTimes(curve.duration)) {
    const f = layerFrame(curve.at(t).x, s.width, s.options, s.reduceMotion);
    if (s.reduceMotion) surface.push({ offset, opacity: f.surfaceOpacity });
    else {
      surface.push({ offset, transform: `translate3d(${f.surfaceX}px,0,0)` });
      shadow.push({ offset, transform: `translate3d(${f.surfaceX}px,0,0)`, opacity: f.shadowOpacity });
    }
    underlay.push({ offset, transform: s.reduceMotion ? "none" : `translate3d(${f.underlayX}px,0,0)` });
    scrim.push({ offset, opacity: s.canGoBack ? f.dimOpacity : 1 });
  }
  const timing = { duration: curve.duration, easing: "linear", fill: "forwards" };
  const out = [];
  try {
    out.push(s.surface.animate(surface, timing));
    if (!s.reduceMotion) out.push(s.shadow.animate(shadow, timing));
    if (s.underlay) out.push(s.underlay.animate(underlay, timing));
    out.push(s.scrim.animate(scrim, timing));
  } catch {
    for (const a of out) a.cancel();
    return null;
  }
  return out;
}

/**
 * Moves the page from where it is to `to` (0 = on screen, width = gone) and
 * then runs finish(decision). One clock for everything: the compositor
 * animation, a cleanup timer that also lands it when frames stop (page
 * hidden, frozen rAF), and the position read when something interrupts it.
 */
function runMotion(s, { to, velocity = 0, response, decision }) {
  stopAnim();
  const curve = s.reduceMotion
    ? fadeCurve(s.x, to)
    : navCurve({ from: s.x, to, velocity, response, min: 0, max: s.width });
  const run = { kind: decision, session: s, curve, start: performance.now(), animations: null, raf: 0, timer: 0 };
  anim = run;
  const end = () => {
    if (anim !== run) return;
    stopAnim();
    renderFrame(s, to);
    finish(s, decision);
  };
  if (!(curve.duration > 0)) {
    end();
    return;
  }
  run.animations = startCompositorMotion(s, curve);
  if (run.animations) {
    run.animations[0].finished.then(end, () => {});
  } else {
    const tick = (now) => {
      if (anim !== run) return;
      const t = now - run.start;
      renderFrame(s, curve.at(t).x);
      if (t >= curve.duration) end();
      else run.raf = requestAnimationFrame(tick);
    };
    run.raf = requestAnimationFrame(tick);
  }
  // Lands the run when the compositor clock says it is over (or frames stopped).
  const check = () => {
    if (anim !== run) return;
    const a = run.animations?.[0];
    const played = a && !a.pending && a.currentTime != null ? Number(a.currentTime) : run.animations ? null : performance.now() - run.start;
    const step = navCleanupStep({ duration: curve.duration, elapsed: performance.now() - run.start, played });
    if (step.end) end();
    else run.timer = setTimeout(check, step.wait);
  };
  run.timer = setTimeout(check, navCleanupDelay(curve.duration));
}

function scheduleFrame(x) {
  pendingX = x;
  if (frameRaf) return;
  frameRaf = requestAnimationFrame(() => {
    frameRaf = 0;
    if (session && pendingX != null) renderFrame(session, pendingX);
    pendingX = null;
  });
}

function isIdentityTransform(value) {
  if (!value || value === "none") return true;
  const m = value.match(/^matrix\(([^)]+)\)$/);
  if (!m) return false;
  const [a, b, c, d, e, f] = m[1].split(",").map((n) => Number.parseFloat(n));
  return a === 1 && b === 0 && c === 0 && d === 1 && Math.abs(e) < 0.5 && Math.abs(f) < 0.5;
}

/**
 * True once the previous screen sits where our layer left it (x = 0, visible)
 * on its own, i.e. the back navigation has committed. Probed by dropping the
 * inline overrides for one synchronous style read (no paint in between).
 */
function underlaySettled(s) {
  const u = s.underlay;
  if (!u || u === s.placeholder || !u.isConnected) return true;
  const { transform, transition } = u.style;
  u.classList.remove("edge-swipe-underlay");
  u.style.transition = "none";
  u.style.transform = s.underlaySaved?.transform || "";
  const cs = window.getComputedStyle(u);
  const ok = cs.display !== "none" && isIdentityTransform(cs.transform);
  u.classList.add("edge-swipe-underlay");
  u.style.transform = transform;
  u.style.transition = transition;
  return ok;
}

/** Runs fn once the back navigation is on screen (or after ~1 s as a fallback). */
function whenSettled(s, fn) {
  let frames = 0;
  const check = () => {
    frames += 1;
    if (underlaySettled(s) || frames > 60) fn();
    else requestAnimationFrame(check);
  };
  requestAnimationFrame(check);
}

function finish(s, decision) {
  stopAnim();
  if (decision !== "complete") {
    teardown(s);
    if (session === s) session = null;
    return;
  }
  s.finishing = true;
  const props = s.entry.props.current;
  // Close the keyboard with the page (like UIKit) instead of leaving it over the list.
  const active = document.activeElement;
  if (active && active !== document.body && s.surface.contains(active)) {
    try {
      active.blur();
    } catch {
      /* ignore */
    }
  }
  // The page is fully off-screen / faded out; keep it from flashing back while React swaps screens.
  s.surface.style.visibility = "hidden";
  try {
    // Commit the back navigation now so the previous screen is in its final
    // state before our layers are removed (no slide-out/slide-in flicker).
    flushSync(() => {
      props.onBack?.({ source: s.programmatic ? "nav-button" : "edge-swipe" });
    });
  } catch (error) {
    console.error("[swipe-back] back handler failed", error);
  }
  whenSettled(s, () => {
    if (s.tornDown) return;
    if (session === s) session = null;
    if (props.persistUntilUnmount) {
      // The surface plays an exit animation (AnimatePresence), keep it hidden until it unmounts.
      teardown(s, { keepSurfaceHidden: true });
      const started = performance.now();
      const wait = () => {
        if (!s.surface.isConnected) return;
        if (performance.now() - started > 1200) {
          s.surface.classList.remove("edge-swipe-surface");
          restoreStyles(s.surface, s.surfaceSaved);
          s.parent.classList.remove("edge-swipe-host");
          return;
        }
        requestAnimationFrame(wait);
      };
      requestAnimationFrame(wait);
      return;
    }
    teardown(s);
  });
}

/** The commit moment: haptic in the same frame the page is released to go back (once per swipe). */
function commitFeedback(s, decision) {
  if (decision !== "complete" || s.committed) return;
  s.committed = true;
  // A tap on ‹ / a push plays the same motion without a tap on the hand (owner: no haptics).
  if (s.programmatic) return;
  hapticLight();
}

function settle(s, decision, velocity) {
  stopAnim();
  commitFeedback(s, decision);
  // The finger's release velocity is handed to a critically damped spring
  // as-is, so the page keeps moving exactly as it was let go.
  runMotion(s, {
    to: decision === "complete" ? s.width : 0,
    velocity: s.reduceMotion ? 0 : velocity,
    response: decision === "complete" ? (s.programmatic ? NAV_SPRING.response : SPRING_COMPLETE_MS) : SPRING_CANCEL_MS,
    decision,
  });
}

function findTouch(list, id) {
  for (let i = 0; i < list.length; i += 1) if (list[i].identifier === id) return list[i];
  return null;
}

function onTouchStart(event) {
  if (event.touches.length > 1) {
    // Pinch / second finger: give up and spring back.
    if (session && !session.finishing && machine.state.phase === PHASE.DRAGGING) {
      machine.end({ cancelled: true });
      settle(session, "cancel", 0);
    } else machine.reset();
    candidate = null;
    return;
  }
  const touch = event.changedTouches[0];
  if (!touch) return;

  // Interruptible: a finger landing while the page is still settling catches it.
  if (session && anim && !session.finishing) {
    stopAnim();
    // A finger that catches a ‹ / push animation turns it into a normal swipe.
    session.programmatic = false;
    session.kind = null;
    markGesture(true);
    machine.grab({
      x: touch.clientX,
      y: touch.clientY,
      t: event.timeStamp,
      width: session.width,
      fromX: session.x,
      canGoBack: session.canGoBack,
    });
    candidate = { entry: session.entry, surface: session.surface, touchId: touch.identifier };
    blockScrollWhileDragging(true);
    return;
  }
  if (session) return; // finishing, ignore until the back navigation lands

  // Nothing is read from the DOM here. A touchstart opens every scroll, so the
  // old overlay scan (querySelectorAll + getComputedStyle per match) and the
  // surface / target layout reads ran on each one, ~300 ms of CPU over a
  // 1000-message scroll on the iPhone profile. The start point is kept and the
  // screen, overlays and target are only inspected once the finger actually
  // moves right (resolveCandidate), i.e. on the rare touch that can become a
  // swipe-back.
  if (!hasEnabledEntry()) {
    candidate = null;
    return;
  }
  candidate = {
    touchId: touch.identifier,
    x0: touch.clientX,
    y0: touch.clientY,
    t0: event.timeStamp,
    target: event.target,
    resolved: false,
  };
}

function hasEnabledEntry() {
  for (const entry of entries) if (entry.props.current.enabled) return true;
  return false;
}

/**
 * Pre-filter on the raw movement: still inside the slop (wait), or clearly not
 * a rightward, horizontal-enough drag for any zone (drop, no DOM work). Edge
 * dominance is the loosest of the two zones, so nothing the machine could lock
 * is dropped here.
 */
function preLock(dx, dy) {
  const slop = SWIPE_BACK_DEFAULTS.lockSlop;
  if (Math.abs(dx) < slop && Math.abs(dy) < slop) return "wait";
  if (dx > 0 && Math.abs(dx) > Math.abs(dy) * SWIPE_BACK_DEFAULTS.edgeDominance) return "resolve";
  return "drop";
}

/** The deferred touchstart: pick the screen, check overlays, classify the start zone. */
function resolveCandidate(c) {
  const picked = pickEntry(c.target);
  if (!picked) return null;
  const canGoBack = entryCanGoBack(picked.entry);
  // Nothing to go back to: only the very edge reacts (a rubber-band "end of
  // the stack"), and not at all with reduced motion.
  if (!canGoBack && prefersReducedMotion()) return null;
  const rect = picked.surface.getBoundingClientRect();
  const width = rect.width || window.innerWidth;
  const x = c.x0 - rect.left;
  const zone = classifyStart(
    {
      x,
      width,
      hasSelection: hasTextSelection(),
      edgeInset: safeAreaLeft(),
      ...(x > SWIPE_BACK_DEFAULTS.edgeWidth ? inspectTouchTarget(c.target, picked.surface) : null),
    },
    canGoBack ? SWIPE_BACK_DEFAULTS : { ...SWIPE_BACK_DEFAULTS, bodyZoneRatio: 0 },
  );
  if (!zone) return null;
  machine.begin({ x: c.x0, y: c.y0, t: c.t0, width, zone, canGoBack });
  return { entry: picked.entry, surface: picked.surface, touchId: c.touchId, target: c.target, resolved: true };
}

function onTouchMove(event) {
  if (!candidate) return;
  const touch = findTouch(event.changedTouches, candidate.touchId);
  if (!touch) return;
  if (candidate.resolved === false) {
    const step = preLock(touch.clientX - candidate.x0, touch.clientY - candidate.y0);
    if (step === "wait") return;
    candidate = step === "resolve" ? resolveCandidate(candidate) : null;
    if (!candidate) return;
  }
  const phaseBefore = machine.state.phase;
  if (phaseBefore === PHASE.PENDING && hasTextSelection()) {
    machine.reset();
    candidate = null;
    return;
  }
  const result = machine.move({ x: touch.clientX, y: touch.clientY, t: event.timeStamp });
  if (result.type === "abort") {
    candidate = null;
    return;
  }
  if (result.type === "lock") {
    session = beginSession(candidate.entry, candidate.surface, candidate.target);
    if (!session) {
      machine.reset();
      candidate = null;
      return;
    }
    renderFrame(session, 0);
    blockScrollWhileDragging(true);
    // Load the haptics plugin now so the commit tap fires in the release frame.
    if (session.canGoBack) primeHaptics();
  }
  if (machine.state.phase === PHASE.DRAGGING && session) {
    // We own this touch now: no page scroll, no rubber-banding, no text selection.
    if (event.cancelable) event.preventDefault();
    if (result.type === "drag") scheduleFrame(result.x);
  }
}

function onTouchEnd(event) {
  if (!candidate) return;
  const touch = findTouch(event.changedTouches, candidate.touchId);
  if (!touch) return;
  const cancelled = event.type === "touchcancel";
  const result = candidate.resolved === false ? { type: "none" } : machine.end({ t: event.timeStamp, cancelled });
  candidate = null;
  blockScrollWhileDragging(false);
  if (frameRaf) {
    cancelAnimationFrame(frameRaf);
    frameRaf = 0;
    if (session && pendingX != null) renderFrame(session, pendingX);
    pendingX = null;
  }
  if (result.type === "none" || !session) return;
  // touchcancel = the system took the touch (e.g. Safari's own back swipe): never navigate.
  settle(session, result.type, result.velocity);
}

function preventWhileDragging(event) {
  if (machine.state.phase === PHASE.DRAGGING && session && event.cancelable) event.preventDefault();
}

let blockingOn = false;
function blockScrollWhileDragging(on) {
  if (on === blockingOn || typeof document === "undefined") return;
  blockingOn = on;
  if (on) document.addEventListener("touchmove", preventWhileDragging, { capture: true, passive: false });
  else document.removeEventListener("touchmove", preventWhileDragging, { capture: true, passive: false });
}

function syncListeners() {
  const want = swipeBackSupported() && [...entries].some((entry) => entry.props.current.enabled);
  if (want === listenersOn) return;
  listenersOn = want;
  const method = want ? "addEventListener" : "removeEventListener";
  // All passive: a non-passive document touchmove made every scroll in the app
  // wait for the main thread (iOS dispatches the whole sequence synchronously).
  // The blocking listener is added only for a recognised swipe
  // (blockScrollWhileDragging) and the scrollers under the finger are frozen
  // for its duration, since an engine may treat a listener added mid-sequence
  // as passive. Installed only while a registered screen is enabled (never on
  // desktop / Electron).
  document[method]("touchstart", onTouchStart, { capture: true, passive: true });
  document[method]("touchmove", onTouchMove, { capture: true, passive: true });
  document[method]("touchend", onTouchEnd, { capture: true, passive: true });
  document[method]("touchcancel", onTouchEnd, { capture: true, passive: true });
}

function dropEntry(entry) {
  entries.delete(entry);
  if (candidate?.entry === entry) {
    candidate = null;
    machine.reset();
  }
  if (session?.entry === entry && !session.finishing) {
    stopAnim();
    teardown(session);
    session = null;
  }
  syncListeners();
}

/* ──────────────── programmatic push / pop (‹ button, opening a screen) ──────────────── */

/**
 * Push / pop transitions run outside touch devices too (the Android app, a
 * phone browser): only desktop shells are left out. The touch listeners keep
 * their own, stricter gate (swipeBackSupported).
 */
export function navTransitionsSupported() {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  if (isDesktopShell()) return false;
  if (/Electron/i.test(navigator.userAgent || "")) return false;
  return true;
}

function entryReady(entry) {
  if (!entry || !navTransitionsSupported()) return false;
  const props = entry.props.current;
  return Boolean(props.enabled) && props.animate !== false && typeof props.onBack === "function";
}

/**
 * ‹ tapped: the same motion as a finger swipe released at the left edge with
 * no velocity (critically damped spring, ~0.35 s), then the screen's own back
 * handler in the commit frame, so the outgoing screen stays mounted and
 * untouched until it is off screen. Returns false when it did not animate
 * (the caller then goes back at once).
 */
function playBack(entry) {
  if (!entryReady(entry)) return false;
  if (session) {
    if (session.entry !== entry) return false;
    // Already on its way back, or a finger owns the page.
    if (session.finishing || machine.state.phase === PHASE.DRAGGING) return true;
    // A push still settling: reverse from where it is, keeping its momentum.
    const velocity = motionState()?.v || 0;
    session.programmatic = true;
    session.kind = "pop";
    settle(session, "complete", velocity);
    return true;
  }
  const surface = entrySurface(entry);
  if (!surface || !isVisible(surface)) return false;
  // Something open on top (sheet, menu) closes first, as with the swipe.
  if (findBlockingOverlay(surface)) return false;
  const s = beginSession(entry, surface, null, { programmatic: true });
  if (!s) return false;
  s.programmatic = true;
  s.kind = "pop";
  session = s;
  renderFrame(s, 0);
  settle(s, "complete", 0);
  return true;
}

/**
 * A screen just came on top of its previous screen (conversation opened from
 * the list, settings section opened from the menu): slide it in from the
 * right while the previous screen moves 30% left and dims. Call from a layout
 * effect of the commit that shows it, so its first painted frame is already
 * off to the right. Any finger can catch it mid-way (interruptible).
 */
function playPush(entry) {
  if (!entryReady(entry)) return false;
  if (session) {
    // A back navigation of this screen that has landed but not settled yet
    // (the next chat opened in the same frame): end it now and push.
    if (session.entry !== entry || !session.finishing || entry.props.current.persistUntilUnmount) return false;
    const done = session;
    session = null;
    teardown(done);
  }
  const surface = entrySurface(entry);
  if (!surface || !isShownByStyle(surface)) return false;
  const s = beginSession(entry, surface, null, { programmatic: true, measure: false });
  if (!s) return false;
  s.programmatic = true;
  s.kind = "push";
  session = s;
  renderFrame(s, s.width);
  // "cancel" = the screen comes to rest on top (the same end as a swipe that springs back).
  runMotion(s, { to: 0, velocity: 0, response: NAV_SPRING.response, decision: "cancel" });
  return true;
}

/** Drops a running push / ‹ animation of this screen where it is (its content changed). */
function cancelEntry(entry) {
  if (!session || session.entry !== entry || session.finishing) return false;
  if (machine.state.phase === PHASE.DRAGGING) return false;
  stopAnim();
  teardown(session);
  session = null;
  return true;
}

/* ───────────────────────── hook ───────────────────────── */

export function useEdgeSwipeBack(props) {
  const propsRef = useRef(props);
  propsRef.current = props;
  const entryRef = useRef(null);

  useEffect(() => {
    const entry = { props: propsRef, order: (registrationOrder += 1) };
    entryRef.current = entry;
    entries.add(entry);
    syncListeners();
    return () => dropEntry(entry);
  }, []);

  const enabled = Boolean(props.enabled);
  useEffect(() => {
    syncListeners();
    // Screen changed under an active swipe (socket navigation etc.): let go cleanly.
    if (!enabled && session?.entry === entryRef.current && !session.finishing) {
      stopAnim();
      machine.reset();
      candidate = null;
      teardown(session);
      session = null;
    }
  }, [enabled]);

  // Controller for the screen's own buttons: back() animates its ‹ like a
  // completed swipe, push() slides the screen in, cancel() drops either.
  return useMemo(
    () => ({
      back: () => playBack(entryRef.current),
      push: () => playPush(entryRef.current),
      cancel: () => cancelEntry(entryRef.current),
      isAnimating: () => Boolean(session && session.entry === entryRef.current),
    }),
    [],
  );
}

/** Test hook: driver internals. */
export const __edgeSwipeInternals = {
  get entries() {
    return entries;
  },
  get session() {
    return session;
  },
  pickEntry,
};
