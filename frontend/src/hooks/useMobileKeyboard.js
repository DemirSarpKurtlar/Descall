import { useEffect } from "react";
import {
  isTextEditing,
  isTextEntry,
  keyboardModeFor,
  nativeHeightForWidth,
  layoutLeftShort,
  mobileViewportBox,
  nativeSettleMs,
  revealScrollDelta,
  snapGapChange,
} from "../lib/mobileViewport";
import { visibleArea } from "../lib/visibleViewport.js";

/** Points of keyboard covering the web view. 0 on web, Android, and desktop. */
let nativeKeyboardInset = 0;
/** Height of the WKWebView in points (second argument from Swift), 0 if unknown. */
let nativeViewHeight = 0;
/** UIKit's keyboard animation length for the last report (third argument), ms. */
let nativeKeyboardDurationMs = 0;
/**
 * Fourth argument: the bridge removed WebKit's own keyboard handling (iPhone,
 * DescallKeyboardLogic.reportScript). Only then do the bridge paths run (settle
 * frames, relayout requests, the closed-keyboard drop, revealing the field in
 * resize mode). iPad (false / older builds without it) keeps WebKit's handling
 * and the page behaves exactly as before the bridge.
 */
let nativeDetached = false;
/** window.innerWidth when the last report arrived (a rotation makes the height stale). */
let nativeViewWidth = 0;
const nativeKeyboardListeners = new Set();

function setNativeKeyboardInset(px, viewHeight, durationMs, detached) {
  nativeKeyboardInset = Math.max(0, Math.round(Number(px) || 0));
  nativeDetached = detached === true;
  const vh = Math.round(Number(viewHeight) || 0);
  if (vh > 0) {
    nativeViewHeight = vh;
    nativeViewWidth = typeof window !== "undefined" ? Math.round(window.innerWidth || 0) : 0;
  }
  const ms = Math.round(Number(durationMs) || 0);
  if (ms > 0) nativeKeyboardDurationMs = Math.min(ms, 600);
  nativeKeyboardListeners.forEach((fn) => {
    try {
      fn(nativeKeyboardInset);
    } catch {
      /* ignore */
    }
  });
  return nativeKeyboardInset;
}

if (typeof window !== "undefined") {
  window.__descallNativeKeyboard = setNativeKeyboardInset;
}

/** The iPhone app's keyboard channel (DescallKeyboardMessageProxy), or null. */
function keyboardBridge() {
  try {
    const handler = window.webkit?.messageHandlers?.descallKeyboard;
    return handler && typeof handler.postMessage === "function" ? handler : null;
  } catch {
    return null;
  }
}

function inFixedComposer(el) {
  if (!el || typeof el.closest !== "function") return false;
  const bar = el.closest(".composer-container");
  if (!bar) return false;
  try {
    return window.getComputedStyle(bar).position === "fixed";
  } catch {
    return false;
  }
}

function isTextField(el) {
  if (!el || el.nodeType !== 1) return false;
  if (isTextEntry(el)) return true;
  // A tap on a label / wrapper of a text field focuses the field (a checkbox / switch
  // label does not bring up the keys, so it must not switch the mode).
  const host = typeof el.closest === "function" ? el.closest("label") : null;
  const field = host ? host.querySelector("input, textarea, [contenteditable='true']") : null;
  return Boolean(field && isTextEntry(field));
}

let reportedMode = "";
function reportKeyboardMode(target) {
  const bridge = keyboardBridge();
  if (!bridge) return;
  const mode = keyboardModeFor({ isTextField: isTextField(target), inFixedComposer: inFixedComposer(target) });
  if (!mode || mode === reportedMode) return;
  reportedMode = mode;
  try {
    bridge.postMessage({ mode });
  } catch {
    /* ignore */
  }
}

let relayoutAskedAt = 0;
/**
 * Ask the bridge to lay the page out again (keyboard-short layout left behind).
 * `editing` = a text field still has focus. With `editing: false` the bridge also
 * drops a keyboard it still believes is up (a missed hide pinned the short frame)
 * once nothing about the keys arrived for about a second.
 */
function requestNativeRelayout(editing) {
  const bridge = keyboardBridge();
  const now = Date.now();
  if (!bridge || now - relayoutAskedAt < 1000) return;
  relayoutAskedAt = now;
  try {
    bridge.postMessage({ relayout: true, editing: Boolean(editing) });
  } catch {
    /* ignore */
  }
}

function activeIsTextEntry() {
  try {
    return isTextEntry(document.activeElement);
  } catch {
    return false;
  }
}

// Missed hide (iPhone app): focus left every text field but the bridge still
// reports the keys up. WebKit dismisses the keyboard on blur, so after a moment
// the bridge is asked to drop its stale keyboard and give the frame back.
let missedHideTimer = 0;
function checkMissedHide() {
  missedHideTimer = 0;
  if (!nativeDetached || nativeKeyboardInset < 50 || activeIsTextEntry()) return;
  requestNativeRelayout(false);
}

// The mode has to reach the bridge before keyboardWillShow: a touch goes out
// before WebKit focuses the field (same connection, in order), focusin covers
// programmatic focus (reply, edit) and fields reached with Tab.
if (typeof document !== "undefined" && typeof window !== "undefined" && keyboardBridge()) {
  const onPress = (e) => reportKeyboardMode(e.target);
  document.addEventListener("touchstart", onPress, { capture: true, passive: true });
  document.addEventListener("pointerdown", onPress, { capture: true, passive: true });
  document.addEventListener("focusin", (e) => reportKeyboardMode(e.target), true);
  document.addEventListener(
    "focusout",
    () => {
      window.clearTimeout(missedHideTimer);
      missedHideTimer = window.setTimeout(checkMissedHide, 1200);
    },
    true,
  );
}

/** What Swift last reported: keyboard overlap and web view height, in points. */
export function nativeKeyboardState() {
  return { inset: nativeKeyboardInset, viewHeight: nativeViewHeight, detached: nativeDetached };
}

/** Called on every native keyboard report; returns the unsubscribe. */
export function subscribeNativeKeyboard(fn) {
  nativeKeyboardListeners.add(fn);
  return () => nativeKeyboardListeners.delete(fn);
}

/**
 * What the user sees right now (fixed-overlay coordinates), keyboard taken off
 * once (lib/visibleViewport.js). Long-press menus place themselves in it.
 */
export function readVisibleArea() {
  if (typeof window === "undefined") return { top: 0, bottom: 0, height: 0, keyboard: false };
  const vv = window.visualViewport;
  return visibleArea({
    innerHeight: window.innerHeight || document.documentElement?.clientHeight || 0,
    vvHeight: vv?.height || 0,
    vvOffsetTop: vv?.offsetTop || 0,
    nativeInset: nativeKeyboardInset,
    nativeViewHeight,
  });
}

/**
 * Calls `fn` (at most once per frame) whenever the visible area may have
 * changed: visual viewport, window size, native keyboard report. Returns the
 * unsubscribe.
 */
export function watchVisibleArea(fn) {
  if (typeof window === "undefined") return () => {};
  let raf = 0;
  const run = () => {
    raf = 0;
    fn();
  };
  const schedule = () => {
    if (!raf) raf = requestAnimationFrame(run);
  };
  const vv = window.visualViewport;
  vv?.addEventListener("resize", schedule);
  vv?.addEventListener("scroll", schedule);
  window.addEventListener("resize", schedule);
  nativeKeyboardListeners.add(schedule);
  return () => {
    if (raf) cancelAnimationFrame(raf);
    vv?.removeEventListener("resize", schedule);
    vv?.removeEventListener("scroll", schedule);
    window.removeEventListener("resize", schedule);
    nativeKeyboardListeners.delete(schedule);
  };
}

function resetScroll() {
  try {
    window.scrollTo(0, 0);
    if (document.documentElement) {
      document.documentElement.scrollTop = 0;
      document.documentElement.scrollLeft = 0;
    }
    if (document.body) {
      document.body.scrollTop = 0;
      document.body.scrollLeft = 0;
    }
    // iOS sometimes leaves a residual visualViewport offset after blur.
    if (window.visualViewport && (window.visualViewport.offsetTop || window.visualViewport.offsetLeft)) {
      window.scrollTo(0, 0);
    }
  } catch {
    /* ignore */
  }
}

/** Nearest ancestor that scrolls vertically (the form / sheet body), or null. */
function scrollParentOf(el) {
  for (let p = el?.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
    if (p.scrollHeight <= p.clientHeight + 1) continue;
    let oy = "";
    try {
      oy = window.getComputedStyle(p).overflowY;
    } catch {
      /* ignore */
    }
    if (oy === "auto" || oy === "scroll" || oy === "overlay") return p;
  }
  return null;
}

/**
 * iPhone app, resize mode: WebKit no longer scrolls the focused field into view
 * (the bridge removed its keyboard observers), so do it: the smallest scroll of
 * the field's own scroll container that puts it above the new bottom edge.
 * Never for the fixed glass composer (overlay: it rides on the keys).
 */
function revealFocusedField() {
  const el = document.activeElement;
  if (!el || !isTextEntry(el) || inFixedComposer(el)) return;
  const scroller = scrollParentOf(el);
  if (!scroller) return;
  const f = el.getBoundingClientRect();
  const s = scroller.getBoundingClientRect();
  const delta = revealScrollDelta({
    fieldTop: f.top,
    fieldBottom: f.bottom,
    areaTop: Math.max(0, s.top),
    areaBottom: Math.min(window.innerHeight || s.bottom, s.bottom),
  });
  if (delta) scroller.scrollTop += delta;
}

const KB_CLOSE_ANIM_MS = 280;
/** UIKit's usual keyboard slide when a build does not send its length yet. */
const KB_NATIVE_ANIM_MS = 250;

/**
 * The focused field rides on a fixed bar that slides with the keyboard on its
 * own (the glass chat composer). While the keyboard comes up the shell keeps
 * its full height, so the list is not re-laid out and nothing behind the keys
 * is left unpainted; it shrinks once the keys are in place.
 */
function followsKeyboard(active) {
  if (!active || typeof active.closest !== "function") return false;
  const bar = active.closest(".composer-container");
  if (!bar) return false;
  // Only the floating glass capsule (iPhone) is fixed and slides by itself; an
  // in-flow composer (iPad, classic layout) needs the shell to shrink at once.
  try {
    return window.getComputedStyle(bar).position === "fixed";
  } catch {
    return false;
  }
}

/**
 * Invisible fixed box (top:0, bottom:0). Its bottom edge is the edge that
 * fixed elements such as the composer lift from, read straight from layout
 * instead of trusting window.innerHeight (iOS sometimes shrinks it along with
 * the keyboard, which reported no keyboard and left the composer behind it).
 */
function createFixedProbe() {
  if (typeof document === "undefined" || !document.body) return null;
  const el = document.createElement("div");
  el.setAttribute("aria-hidden", "true");
  el.dataset.kbProbe = "";
  el.style.cssText =
    "position:fixed;top:0;bottom:0;left:0;width:0;visibility:hidden;pointer-events:none;";
  document.body.appendChild(el);
  return el;
}

function readFixedBottom(probe) {
  if (!probe || !probe.isConnected) return 0;
  try {
    const r = probe.getBoundingClientRect();
    return r.bottom > 0 ? r.bottom : 0;
  } catch {
    return 0;
  }
}

/**
 * Keep the mobile shell aligned to the visual viewport while the keyboard
 * is open, and smooth-reset when it closes (composer slides down with the KB).
 */
export function useMobileKeyboard(enabled = true) {
  useEffect(() => {
    if (!enabled || typeof window === "undefined") return undefined;

    const root = document.documentElement;
    const vv = window.visualViewport;
    let raf = 0;
    let lastOpen = false;
    let closeAnimTimer = 0;
    const probe = createFixedProbe();
    // Tallest visual viewport seen at rest (nothing focused) for this width.
    // Keyboard size is measured against it, so browser toolbars cancel out.
    let rest = { w: 0, h: 0, layout: 0 };
    // iOS app: until this time the shell keeps its last full height while the
    // composer slides up with the keyboard (see followsKeyboard).
    let holdHeightUntil = 0;
    let holdTimer = 0;
    let lastAnimMs = 0;
    // Browsers: what the page measured at rest (no field, no keyboard) and
    // whether a keyboard closed since (mobileViewportBox staleFloor).
    let settled = null;
    let afterKeyboard = false;
    // iPhone app: re-measure every frame until this time after a native report
    // (the bridge moves the web view's frame with the keys; nothing may be
    // decided on a layout read before that landed).
    let settleUntil = 0;
    let settleRaf = 0;
    let shortTimer = 0;
    // Last --kb-gap written and the native inset it was computed with
    // (snapGapChange: a gap change the keys did not cause lands at once).
    let lastGap = 0;
    let lastGapInset = 0;
    let snapRaf = 0;

    const apply = () => {
      const layoutH = window.innerHeight || root.clientHeight || 0;
      const layoutW = window.innerWidth || root.clientWidth || 0;
      // Swift's height, unless the page turned since (rotation with the keys down).
      const viewH = nativeHeightForWidth({ viewHeight: nativeViewHeight, reportedWidth: nativeViewWidth, width: layoutW });
      const vvH = vv?.height ?? layoutH;
      const vvW = vv?.width ?? layoutW;
      const editing = isTextEditing(document.activeElement);
      const w = Math.round(vvW);
      if (rest.w !== w) {
        rest = { w, h: 0, layout: 0 };
        settled = null;
      }
      const fixedBottom = readFixedBottom(probe);
      if (!editing && !nativeKeyboardInset && vvH > rest.h) rest.h = Math.round(vvH);
      // Full layout height with no keyboard: what a layout that shrank for the
      // keyboard (resizes-content) is measured against.
      const layoutNow = Math.round(Math.max(fixedBottom, layoutH));
      if (!editing && !nativeKeyboardInset && layoutNow > rest.layout) rest.layout = layoutNow;
      const box = mobileViewportBox({
        innerHeight: layoutH,
        vvHeight: vvH,
        offsetTop: vv?.offsetTop ?? 0,
        offsetLeft: vv?.offsetLeft ?? 0,
        editing,
        nativeInset: nativeKeyboardInset,
        fixedBottom,
        restHeight: rest.h,
        // The web view's own height from Swift is exact; the resting layout is
        // the fallback for an app build that does not send it yet.
        fullHeight: viewH || rest.layout,
        nativeFullHeight: viewH,
        staleFloor: !editing && afterKeyboard && nativeViewHeight <= 0 ? settled : null,
        nativeDetached,
      });
      const open = box.open;
      // From the first keyboard on, a closed page is checked against `settled`
      // (set here before the closing frame, which may already be stale).
      if (open) afterKeyboard = true;
      if (!open && !editing && !nativeKeyboardInset && nativeViewHeight <= 0 && !box.stale) {
        settled = { height: box.height, fixedBottom, lift: box.lift || 0 };
      }
      // iOS app: the composer slides with UIKit's own timing (the native
      // report carries it); the shell height never animates (a height transition re-laid out the whole message list
      // every frame, the lag when the keyboard went away).
      const native = nativeViewHeight > 0;
      // The composer / attach sheet slide (glass chat.css) runs in the iOS app only.
      root.classList.toggle("kb-native", native);
      const animMs = native ? nativeKeyboardDurationMs || KB_NATIVE_ANIM_MS : KB_CLOSE_ANIM_MS;
      if (animMs !== lastAnimMs) {
        lastAnimMs = animMs;
        root.style.setProperty("--kb-anim-ms", `${animMs}ms`);
      }
      const now = Date.now();
      if (native && open && !lastOpen && followsKeyboard(document.activeElement)) {
        holdHeightUntil = now + animMs;
        window.clearTimeout(holdTimer);
        holdTimer = window.setTimeout(schedule, animMs + 16);
      }
      if (!open) holdHeightUntil = 0;
      const holdHeight = open && now < holdHeightUntil;

      // Closing: enable height transition before the VV jump so the composer
      // eases down instead of snapping. Opening stays instant to track the KB.
      // Not in the iOS app: there the shell goes back to full height at once
      // (the keyboard still covers the bottom) and only the composer moves.
      if (!open && lastOpen && !native) {
        root.classList.add("kb-closing");
        window.clearTimeout(closeAnimTimer);
        closeAnimTimer = window.setTimeout(() => {
          root.classList.remove("kb-closing");
        }, KB_CLOSE_ANIM_MS);
      }

      // A 0px visual viewport (iOS, during the fixed splash) collapses the shell
      // to nothing. Leave the 100dvh fallback in place until the height is real.
      // Closed keyboards always restore the full layout height, even if iOS
      // reports a leftover short visual viewport.
      if (holdHeight) {
        /* keep the full height until the keys are in place */
      } else if (box.height >= 160) root.style.setProperty("--vv-height", `${box.height}px`);
      else if (!open) root.style.removeProperty("--vv-height");
      root.style.setProperty("--vv-width", `${Math.round(vvW)}px`);
      root.style.setProperty("--vv-offset-top", `${box.top}px`);
      root.style.setProperty("--vv-offset-left", `${open ? box.left : 0}px`);
      root.style.setProperty("--kb-inset", `${box.kb}px`);
      const gapNow = box.gap || 0;
      if (
        snapGapChange({
          native: native && nativeDetached,
          prevInset: lastGapInset,
          inset: nativeKeyboardInset,
          prevGap: lastGap,
          gap: gapNow,
        })
      ) {
        root.classList.add("kb-snap");
        cancelAnimationFrame(snapRaf);
        snapRaf = requestAnimationFrame(() => {
          snapRaf = requestAnimationFrame(() => {
            snapRaf = 0;
            root.classList.remove("kb-snap");
          });
        });
      }
      lastGap = gapNow;
      lastGapInset = nativeKeyboardInset;
      root.style.setProperty("--kb-gap", `${gapNow}px`);
      root.style.setProperty("--g-vv-lift", `${box.lift || 0}px`);
      root.style.setProperty("--g-vv-drop", `${box.drop || 0}px`);
      root.classList.toggle("kb-open", open);
      // The only switch that hides the tab bar: focused field + real keyboard.
      root.classList.toggle("kb-bar-hidden", Boolean(box.hideBar));

      // iPhone app: keys gone but the layout viewport still keyboard-short (a
      // WebKit build kept it). Ask the bridge to lay the page out again once
      // it stayed short for a moment (not a frame caught mid-restore).
      if (layoutLeftShort({ native: native && nativeDetached, open, fixedBottom, viewHeight: viewH })) {
        if (!shortTimer) {
          shortTimer = window.setTimeout(() => {
            shortTimer = 0;
            const viewNow = nativeHeightForWidth({ viewHeight: nativeViewHeight, reportedWidth: nativeViewWidth, width: window.innerWidth || 0 });
            const stillShort = layoutLeftShort({
              native: viewNow > 0 && nativeDetached,
              open: nativeKeyboardInset >= 50,
              fixedBottom: readFixedBottom(probe),
              viewHeight: viewNow,
            });
            if (stillShort) requestNativeRelayout(activeIsTextEntry());
          }, 350);
        }
      }

      if (open !== lastOpen) {
        lastOpen = open;
        if (!open) {
          // Keyboard closed, clear any iOS focus-scroll residue after the slide.
          resetScroll();
          window.setTimeout(resetScroll, 40);
          window.setTimeout(resetScroll, KB_CLOSE_ANIM_MS);
        } else {
          root.classList.remove("kb-closing");
          window.clearTimeout(closeAnimTimer);
          resetScroll();
        }
      } else if (
        !open &&
        (window.scrollY ||
          window.scrollX ||
          document.documentElement.scrollTop ||
          document.body.scrollTop ||
          (vv?.offsetTop || 0) > 1)
      ) {
        resetScroll();
      } else if (
        window.scrollY ||
        window.scrollX ||
        document.documentElement.scrollTop ||
        document.documentElement.scrollLeft ||
        document.body.scrollTop ||
        document.body.scrollLeft
      ) {
        // iOS pans the document to chase the focused field. The shell is pinned
        // to the visual viewport, so the document itself stays at 0.
        resetScroll();
      }
    };

    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(apply);
    };

    const onFocusOut = () => {
      // Blur path: wait for visualViewport to settle, then let apply() clear
      // kb-open, do not yank the class early (that snaps the composer).
      window.setTimeout(schedule, 40);
      window.setTimeout(schedule, 120);
      // iOS can give the viewport back late (or not at all, staleFloor).
      window.setTimeout(schedule, 320);
      window.setTimeout(schedule, 700);
      window.setTimeout(() => {
        const active = document.activeElement;
        const stillEditing =
          active &&
          (active.tagName === "INPUT" ||
            active.tagName === "TEXTAREA" ||
            active.isContentEditable);
        if (!stillEditing) resetScroll();
      }, KB_CLOSE_ANIM_MS);
    };

    // Resize mode: once the frame settled on the keys, bring the focused field
    // above them (WebKit would have; it no longer hears the keyboard).
    let revealRaf = 0;
    const scheduleReveal = () => {
      if (!nativeDetached || reportedMode !== "resize" || nativeKeyboardInset < 120) return;
      if (!revealRaf) {
        revealRaf = requestAnimationFrame(() => {
          revealRaf = 0;
          if (nativeDetached && reportedMode === "resize" && nativeKeyboardInset >= 120) revealFocusedField();
        });
      }
    };
    const settleFrame = () => {
      settleRaf = 0;
      apply();
      if (Date.now() < settleUntil) settleRaf = requestAnimationFrame(settleFrame);
      else scheduleReveal();
    };

    root.classList.add("mobile-keyboard-lock");
    const onNativeKeyboard = () => {
      schedule();
      // iPad: WebKit still handles the keyboard, one apply per change as before.
      if (!nativeDetached) return;
      settleUntil = Date.now() + nativeSettleMs(nativeKeyboardDurationMs || KB_NATIVE_ANIM_MS);
      if (!settleRaf) settleRaf = requestAnimationFrame(settleFrame);
    };
    nativeKeyboardListeners.add(onNativeKeyboard);
    apply();
    const onFocusIn = () => {
      schedule();
      // Focus moved to another field while the keys stay up (Tab / next field).
      if (nativeDetached && nativeKeyboardInset >= 120) window.setTimeout(scheduleReveal, 60);
    };
    // Typing onto a new line of a growing field, or the caret moving down.
    const onInput = () => scheduleReveal();
    // iPhone app: a resize (the bridge moved the frame, or a WebKit build moved
    // the layout) is applied before this frame paints, not one frame later.
    const onResize = () => {
      if (nativeViewHeight > 0 && nativeDetached) apply();
      schedule();
      // The short frame arrived: the field may now sit under the new bottom edge.
      scheduleReveal();
    };
    if (vv) {
      vv.addEventListener("resize", onResize);
      vv.addEventListener("scroll", schedule);
    }
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", schedule);
    window.addEventListener("focusout", onFocusOut);
    window.addEventListener("focusin", onFocusIn);
    document.addEventListener("input", onInput, true);
    document.addEventListener("visibilitychange", schedule);

    return () => {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(settleRaf);
      window.clearTimeout(shortTimer);
      window.clearTimeout(closeAnimTimer);
      window.clearTimeout(holdTimer);
      if (vv) {
        vv.removeEventListener("resize", onResize);
        vv.removeEventListener("scroll", schedule);
      }
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", schedule);
      window.removeEventListener("focusout", onFocusOut);
      window.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("input", onInput, true);
      cancelAnimationFrame(revealRaf);
      document.removeEventListener("visibilitychange", schedule);
      nativeKeyboardListeners.delete(onNativeKeyboard);
      root.classList.remove("mobile-keyboard-lock");
      root.classList.remove("kb-open");
      root.classList.remove("kb-bar-hidden");
      root.classList.remove("kb-closing");
      root.classList.remove("kb-native");
      root.classList.remove("kb-snap");
      cancelAnimationFrame(snapRaf);
      root.style.removeProperty("--g-vv-lift");
      root.style.removeProperty("--g-vv-drop");
      root.style.removeProperty("--vv-height");
      root.style.removeProperty("--vv-width");
      root.style.removeProperty("--vv-offset-top");
      root.style.removeProperty("--vv-offset-left");
      root.style.removeProperty("--kb-inset");
      root.style.removeProperty("--kb-gap");
      root.style.removeProperty("--kb-anim-ms");
      probe?.remove();
      resetScroll();
    };
  }, [enabled]);
}

export default useMobileKeyboard;
