/**
 * iOS-style push / pop screen transitions on phones (Messages style):
 * the new screen slides in from the right over the previous one, which moves
 * ~30% left and dims; back plays the same thing in reverse. Bottom tab
 * switches are instant like UITabBarController: the new page is on screen
 * in the tap's frame and only eases in from TAB_OPACITY_FROM on the
 * compositor (never from 0, never two pages at once). Reduce Motion: push /
 * pop = short cross-fade, tab switch = no motion at all.
 *
 * Pure decisions + frame math only (no DOM, no React), unit-tested in
 * navTransition.selftest.mjs. The DOM drivers are hooks/useEdgeSwipeBack.js
 * (conversation + settings screens, the same engine as the finger swipe, so a
 * tap on ‹ looks exactly like a completed swipe) and lib/navGhost.js (screens
 * that replace each other inside one container, e.g. server list ↔ server).
 *
 * Units: px, ms.
 */

import { SPRINGS, physicsSpring } from "./fluid/springs.js";
import { clamp } from "./fluid/physics.js";

/** iOS-like, ~0.35 s, critically damped (settles softly, no overshoot). */
export const NAV_SPRING = Object.freeze(physicsSpring(SPRINGS.default));
/** Programmatic transitions stop once they are within a pixel and nearly still. */
export const NAV_REST = Object.freeze({ restDelta: 1, restSpeed: 0.05 });
/** Reduce Motion: cross-fade length. */
export const NAV_FADE_MS = 200;
/** A transition that never got its frames (page hidden, frozen rAF) lands here. */
export const NAV_WATCHDOG_MS = 1400;
/**
 * Tab switch (4.4.12 owner report "sekmeler takılıyor, iki ekran üst üste"):
 * the old page is gone in the tap's frame and the new one is painted at
 * TAB_OPACITY_FROM, reaching 1 in TAB_FADE_MS. It used to start at opacity 0
 * with a list scale driven by a JS spring on the main thread: one blank frame,
 * then ~0.35 s (much longer on a busy phone) of a half transparent list.
 */
export const TAB_OPACITY_FROM = 0.4;
/** Tab switch fade length (compositor, opacity only). */
export const TAB_FADE_MS = 140;
/** iOS ease-out. */
export const TAB_FADE_EASING = "cubic-bezier(0.2, 0, 0, 1)";

/**
 * A push / pop ends where the curve is this close to its target (share of the
 * travel, at least 0.5 px), then lands exactly on it. The open-ended spring
 * spent its last ~250 ms creeping over the final 20-30 px, and on a phone
 * that strip of the old screen next to the new one read as "two screens on
 * top of each other, then they switch".
 */
export const NAV_SETTLE_SHARE = 0.015;
/** Keyframes per second of motion for the compositor (WAAPI) animation. */
export const NAV_KEYFRAMES_PER_S = 60;

/**
 * Critically damped spring (dampingRatio 1) in closed form, truncated where it
 * is NAV_SETTLE_SHARE of the travel away and rescaled to land exactly on `to`
 * at `duration`. The same numbers drive the compositor keyframes and the
 * "where is it now" read when a finger or a second tap interrupts the run.
 *
 * x(t) = to + (c1 + c2 t) e^(-w t), c1 = from - to, c2 = v0 + w c1
 * (v0 in px/ms, positive = towards larger x). A release velocity that would
 * carry it past `to` (or out of [min, max]) ends at the first crossing.
 *
 * Returns { from, to, duration, at(t) → { x, v } } (t, duration in ms).
 */
export function navCurve({ from, to, velocity = 0, response = NAV_SPRING.response, min = -Infinity, max = Infinity, settleShare = NAV_SETTLE_SHARE } = {}) {
  const travel = Math.abs(to - from);
  const w = (2 * Math.PI) / Math.max(1, response);
  const c1 = from - to;
  const c2 = velocity + w * c1;
  const raw = (t) => to + (c1 + c2 * t) * Math.exp(-w * t);
  const rawV = (t) => (c2 - w * (c1 + c2 * t)) * Math.exp(-w * t);
  const lo = Math.min(min, from, to);
  const hi = Math.max(max, from, to);
  const tol = Math.max(0.5, settleShare * Math.max(travel, 1));
  if (travel < 0.5 && Math.abs(velocity) < 0.02) {
    return { from, to, duration: 0, at: () => ({ x: to, v: 0 }) };
  }
  // Walk the curve in 1 ms steps (cheap, < 2000 steps) for the end time.
  let end = 0;
  let crossed = false;
  const limit = Math.max(200, response * 4);
  for (let t = 1; t <= limit; t += 1) {
    const x = raw(t);
    if ((to - from) * (x - to) > 0 || x < lo || x > hi) {
      // Overshoot (or out of bounds): stop on the target at this crossing.
      end = t;
      crossed = true;
      break;
    }
    if (Math.abs(x - to) <= tol) {
      end = t;
      break;
    }
    end = t;
  }
  const xEnd = crossed ? to : raw(end);
  // Rescale the remaining distance so x(end) is exactly `to`.
  const span = xEnd - from;
  const scale = Math.abs(span) > 1e-6 ? (to - from) / span : 1;
  const at = (t) => {
    if (!(t > 0)) return { x: from, v: velocity };
    if (t >= end) return { x: to, v: 0 };
    let x = from + (raw(t) - from) * scale;
    if (x < lo) x = lo;
    if (x > hi) x = hi;
    return { x, v: rawV(t) * scale };
  };
  return { from, to, duration: end, at };
}

/** Offsets (0..1) and sample times for the keyframes of a curve of `duration` ms. */
export function navKeyframeTimes(duration, perSecond = NAV_KEYFRAMES_PER_S) {
  const n = Math.max(2, Math.min(90, Math.ceil((Math.max(0, duration) / 1000) * perSecond) + 1));
  const out = [];
  for (let i = 0; i < n; i += 1) {
    const offset = i / (n - 1);
    out.push({ offset, t: offset * duration });
  }
  return out;
}

/** Reduce Motion: progress 0..1 of the cross-fade at t ms (ease-out cubic over NAV_FADE_MS). */
export function navFadeAt(t, duration = NAV_FADE_MS) {
  const k = duration > 0 ? clamp(t / duration, 0, 1) : 1;
  return 1 - (1 - k) ** 3;
}

/**
 * When the transition layers come off: the compositor animation ends at
 * `duration`; the cleanup timer allows one frame on top so the final frame is
 * on screen first. A busy main thread only delays the cleanup, never the
 * motion (the compositor holds the end frame meanwhile).
 */
export function navCleanupDelay(duration) {
  return Math.max(0, Math.round(duration)) + 20;
}

/**
 * Cleanup timer decision. The compositor starts the animation at the first
 * frame after the call, which can be hundreds of ms later when the commit
 * that triggered it was heavy (a chat mounting). A timer counted from the
 * call cut such a run short and the page jumped the rest of the way, so the
 * timer re-checks the animation's own clock:
 *   elapsed     = ms since the call, played = the animation's currentTime
 *                 (null while it has not started)
 * Returns { end: true } or { end: false, wait } (ms until the next check).
 * Past duration + NAV_WATCHDOG_MS since the call it always ends (frames
 * stopped: page hidden, frozen compositor).
 */
export function navCleanupStep({ duration, elapsed, played }) {
  if (elapsed >= duration + NAV_WATCHDOG_MS) return { end: true };
  if (played == null) return { end: false, wait: navCleanupDelay(duration) };
  const left = duration - played;
  if (left <= 1) return { end: true };
  return { end: false, wait: navCleanupDelay(left) };
}

/** "slide" (spring push / pop), "fade" (Reduce Motion) or "none". */
export function navMotionMode({ enabled = true, reduceMotion = false } = {}) {
  if (!enabled) return "none";
  return reduceMotion ? "fade" : "slide";
}

/**
 * Two-layer frame for a push / pop at "x" = how far the top (newer) screen is
 * pushed to the right (0 = fully on screen, width = fully off). Same geometry
 * as the edge swipe (lib/edgeSwipeBack.layerFrame): parallax 30%, dim 0.32.
 */
export function navFrame(x, width, { parallax = 0.3, dimOpacity = 0.32 } = {}, reduceMotion = false) {
  const p = width > 0 ? clamp(x / width, 0, 1) : 0;
  if (reduceMotion) {
    return { progress: p, topX: 0, topOpacity: 1 - p, underX: 0, dim: dimOpacity * (1 - p), shadow: 0 };
  }
  return {
    progress: p,
    topX: clamp(x, 0, width),
    topOpacity: 1,
    underX: -parallax * width * (1 - p),
    dim: dimOpacity * (1 - p),
    shadow: 1 - 0.6 * p,
  };
}

/** Where "x" starts and ends for each kind. Push: in from the right. Pop: out to the right. */
export function navTravel(kind, width) {
  if (kind === "push") return { from: width, to: 0 };
  if (kind === "pop") return { from: 0, to: width };
  return { from: 0, to: 0 };
}

/**
 * Tab switch frame for progress t (0..1, already eased): opacity
 * TAB_OPACITY_FROM → 1, no scale (a scaled list re-rasters every row).
 * Reduced motion: the final frame at once.
 */
export function tabFrame(t, reduceMotion = false) {
  if (reduceMotion) return { opacity: 1, scale: 1 };
  const k = clamp(t, 0, 1);
  return { opacity: TAB_OPACITY_FROM + (1 - TAB_OPACITY_FROM) * k, scale: 1 };
}

/**
 * Web Animations spec for the tab fade (runs on the compositor in WebKit and
 * Chromium, so a busy main thread does not stretch it). null = no animation.
 */
export function tabFadeAnimation(reduceMotion = false) {
  if (reduceMotion) return null;
  return {
    keyframes: [{ opacity: tabFrame(0).opacity }, { opacity: 1 }],
    options: { duration: TAB_FADE_MS, easing: TAB_FADE_EASING, fill: "none" },
  };
}

/* ───────────────── conversation push (list → chat) ───────────────── */

/**
 * Snapshot of the phone shell used to decide whether a conversation was just
 * pushed over the list. `key` = lib/mobileDrawer.conversationKey().
 */
export function shellSnapshot({
  isMobile = false,
  phoneLayout = false,
  drawerOpen = false,
  inConversation = false,
  settingsOpen = false,
  view = "",
  key = "",
} = {}) {
  return {
    isMobile: Boolean(isMobile),
    phoneLayout: Boolean(phoneLayout),
    drawerOpen: Boolean(drawerOpen),
    inConversation: Boolean(inConversation),
    settingsOpen: Boolean(settingsOpen),
    view: String(view || ""),
    key: String(key || ""),
  };
}

/** The conversation on screen ("" when the list or something else is). */
export function shownConversation(s) {
  return s && s.inConversation && !s.drawerOpen && s.key ? s.key : "";
}

/**
 * Conversation navigation reducer. state = { snap, coveredKey } (or null on
 * the first render). Returns { state, action } with action:
 *   "push"   a conversation just came on screen from the list: slide it in
 *   "cancel" the conversation changed under a running transition: drop it
 *   null     nothing to animate
 *
 * coveredKey remembers the chat a side drawer was opened over (classic
 * layout), so closing that drawer again is not a push of the same chat. A
 * notification / deep link that opens a chat while the list is up closes the
 * drawer one render later; that still counts as a push.
 */
export function conversationNavStep(state, nextSnap) {
  const next = shellSnapshot(nextSnap);
  if (!state || !state.snap) {
    return { state: { snap: next, coveredKey: next.drawerOpen && next.inConversation ? next.key : "" }, action: null };
  }
  const prev = state.snap;
  const coveredKey = next.drawerOpen
    ? prev.drawerOpen
      ? state.coveredKey
      : next.inConversation
        ? next.key
        : ""
    : "";
  const shownBefore = shownConversation(prev);
  const shownNow = shownConversation(next);
  let action = null;
  const eligible =
    next.isMobile &&
    next.phoneLayout &&
    !next.settingsOpen &&
    next.view !== "activity";
  if (eligible && !shownBefore && shownNow && prev.drawerOpen && shownNow !== state.coveredKey) {
    action = "push";
  } else if (prev.key !== next.key && prev.key && next.key) {
    // One chat replaced another under a running push / pop (notification tap).
    action = "cancel";
  }
  return { state: { snap: next, coveredKey }, action };
}

/* ───────────────── server list ↔ server (channel list) ───────────────── */

/**
 * The servers drawer swaps its whole tree when a server opens or closes.
 * "push" = list → server, "pop" = server → list, null = server → other server
 * (the rail) or nothing changed.
 */
export function serverNavKind(prevServerId, nextServerId) {
  const a = prevServerId == null ? "" : String(prevServerId);
  const b = nextServerId == null ? "" : String(nextServerId);
  if (a === b) return null;
  if (!a && b) return "push";
  if (a && !b) return "pop";
  return null;
}

/* ───────────────── bottom tab switch ───────────────── */

/**
 * True when a root tab change should play the in-place fade + scale: phone
 * layout, a root page on screen (no conversation, no settings sheet) and a
 * real change of tab.
 */
export function shouldFadeTab({ prevView, nextView, isMobile, phoneLayout, inConversation, settingsOpen }) {
  if (!isMobile || !phoneLayout || inConversation || settingsOpen) return false;
  if (!prevView || !nextView) return false;
  return String(prevView) !== String(nextView);
}

/* ───────────────── one transition at a time ───────────────── */

export const NAV_PHASE = Object.freeze({ IDLE: "idle", RUNNING: "running" });

/**
 * Tiny run-state machine shared by the DOM drivers: one transition per
 * container at a time. A new transition interrupts the running one (the old
 * one jumps to its end state first), a cancel drops it where it is, and
 * end() only closes the run it belongs to (a stale timer cannot end a newer
 * run).
 */
export function createNavRun() {
  let phase = NAV_PHASE.IDLE;
  let id = 0;
  let kind = null;
  return {
    get phase() {
      return phase;
    },
    get kind() {
      return kind;
    },
    get id() {
      return id;
    },
    /** Starts a run; returns { id, interrupted } (interrupted = a run was still going). */
    begin(nextKind) {
      const interrupted = phase === NAV_PHASE.RUNNING;
      id += 1;
      phase = NAV_PHASE.RUNNING;
      kind = nextKind || null;
      return { id, interrupted };
    },
    /** True if `runId` was the live run (and is now over). */
    end(runId) {
      if (phase !== NAV_PHASE.RUNNING || runId !== id) return false;
      phase = NAV_PHASE.IDLE;
      kind = null;
      return true;
    },
    /** Drops the live run, whatever it is. True if one was running. */
    cancel() {
      if (phase !== NAV_PHASE.RUNNING) return false;
      phase = NAV_PHASE.IDLE;
      kind = null;
      id += 1;
      return true;
    },
    isLive(runId) {
      return phase === NAV_PHASE.RUNNING && runId === id;
    },
  };
}
