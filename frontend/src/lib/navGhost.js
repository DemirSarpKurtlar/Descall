/**
 * DOM driver for push / pop transitions between screens that REPLACE each
 * other inside one container (server list ↔ server channel list in the
 * servers drawer), plus the in-place fade of a bottom tab switch.
 *
 * Those screens are one React tree that swaps its content, so the outgoing
 * screen cannot stay mounted. Instead it is kept as a visual snapshot: a deep
 * clone of its DOM (scroll positions copied, inert, aria-hidden, ids and test
 * ids stripped) taken just before the state change, laid over the exact spot
 * it occupied. After the commit the live new screen and the snapshot move
 * like UINavigationController (lib/navTransition.navFrame): push = new screen
 * in from the right over the old one (30% parallax + dim), pop = the snapshot
 * slides off to the right revealing the new screen coming back from -30%.
 *
 * Transform / opacity only, rAF + critically damped spring (~0.35 s), every
 * inline style restored afterwards, a watchdog lands it if frames stop.
 * Conversations and settings use hooks/useEdgeSwipeBack.js instead (their
 * previous screen stays mounted, and a finger can grab those transitions).
 */

import { createSpring, clamp } from "./fluid/physics.js";
import { SPRINGS, physicsSpring } from "./fluid/springs.js";
import {
  NAV_FADE_MS,
  NAV_SPRING,
  NAV_WATCHDOG_MS,
  TAB_FADE_MS,
  createNavRun,
  navCleanupDelay,
  navCleanupStep,
  navCurve,
  navFadeAt,
  navFrame,
  navKeyframeTimes,
  navTravel,
  tabFrame,
} from "./navTransition.js";

const PENDING_TTL_MS = 1200;
const TAB_SPRING = physicsSpring(SPRINGS.materialize);

function reducedMotion() {
  try {
    if (document.documentElement.classList.contains("reduce-motion")) return true;
    return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
  } catch {
    return false;
  }
}

function isTransparent(cs) {
  const bg = cs.backgroundColor || "";
  const clear = bg === "transparent" || /rgba\([^)]*,\s*0\)$/.test(bg);
  return clear && (!cs.backgroundImage || cs.backgroundImage === "none");
}

/**
 * The page's own paint, or the container's when the page is see-through
 * (the glass list pages draw on the shell's ambient). A moving page must be
 * opaque or the screen under it shows through.
 */
function paintOf(el, host) {
  try {
    const own = window.getComputedStyle(el);
    const cs = isTransparent(own) && host ? window.getComputedStyle(host) : own;
    if (isTransparent(cs)) return null;
    return {
      backgroundColor: cs.backgroundColor,
      backgroundImage: cs.backgroundImage,
      backgroundSize: cs.backgroundSize,
      backgroundPosition: cs.backgroundPosition,
      backgroundRepeat: cs.backgroundRepeat,
    };
  } catch {
    return null;
  }
}

function setImportant(el, styles) {
  for (const [prop, value] of Object.entries(styles)) {
    if (value == null) continue;
    el.style.setProperty(prop.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`), String(value), "important");
  }
}

/** Fixed descendants are laid out against a transformed / contained ancestor, not the viewport. */
function fixedOrigin(host) {
  try {
    const cs = window.getComputedStyle(host);
    const contain = String(cs.contain || "");
    const traps =
      (cs.transform && cs.transform !== "none") ||
      (cs.filter && cs.filter !== "none") ||
      (cs.perspective && cs.perspective !== "none") ||
      /paint|layout|strict|content/.test(contain) ||
      /transform|filter/.test(String(cs.willChange || ""));
    if (!traps) return { top: 0, left: 0 };
    const r = host.getBoundingClientRect();
    return { top: r.top, left: r.left };
  } catch {
    return { top: 0, left: 0 };
  }
}

function viewportSize() {
  const de = document.documentElement;
  return {
    width: window.innerWidth || de.clientWidth || 0,
    height: window.innerHeight || de.clientHeight || 0,
  };
}

/** Deep visual copy of `el`: inert, hidden from assistive tech, same scroll offsets. */
function snapshot(el) {
  const clone = el.cloneNode(true);
  clone.setAttribute("aria-hidden", "true");
  clone.setAttribute("inert", "");
  clone.classList.add("nav-ghost-page");
  if (clone.id) clone.removeAttribute("id");
  for (const node of clone.querySelectorAll("[id], [data-testid], [autofocus], [autoplay]")) {
    node.removeAttribute("id");
    node.removeAttribute("data-testid");
    node.removeAttribute("autofocus");
    node.removeAttribute("autoplay");
  }
  return clone;
}

function copyScroll(from, to) {
  try {
    const a = from.querySelectorAll("*");
    const b = to.querySelectorAll("*");
    const n = Math.min(a.length, b.length);
    if (from.scrollTop || from.scrollLeft) {
      to.scrollTop = from.scrollTop;
      to.scrollLeft = from.scrollLeft;
    }
    for (let i = 0; i < n; i += 1) {
      const src = a[i];
      if (src.scrollTop || src.scrollLeft) {
        b[i].scrollTop = src.scrollTop;
        b[i].scrollLeft = src.scrollLeft;
      }
    }
  } catch {
    /* best effort */
  }
}

function saveInline(el, props) {
  const saved = {};
  for (const prop of props) saved[prop] = el.style.getPropertyValue(prop);
  const priorities = {};
  for (const prop of props) priorities[prop] = el.style.getPropertyPriority(prop);
  return { saved, priorities };
}

function restoreInline(el, record) {
  if (!el || !record) return;
  for (const [prop, value] of Object.entries(record.saved)) {
    if (value) el.style.setProperty(prop, value, record.priorities[prop] || "");
    else el.style.removeProperty(prop);
  }
}

const INCOMING_PROPS = [
  "transform",
  "translate",
  "opacity",
  "z-index",
  "will-change",
  "transition",
  "position",
  "background-color",
  "background-image",
  "background-size",
  "background-position",
  "background-repeat",
];

/* ───────────────── run state ───────────────── */

const run = createNavRun();
let pending = null; // { kind, host, layer, ... } waiting for the commit
let active = null; // the running transition
let ttl = 0;

function removeLayer(t) {
  if (!t) return;
  t.layer?.remove();
  t.shadow?.remove();
  t.scrim?.remove();
  if (t.incoming) restoreInline(t.incoming, t.incomingSaved);
  document.documentElement.classList.remove("nav-ghost-active");
}

function cancelAnimations(t) {
  if (!t?.animations) return;
  for (const a of t.animations) {
    try {
      a.cancel();
    } catch {
      /* detached */
    }
  }
  t.animations = null;
}

function stopActive() {
  if (!active) return;
  if (active.raf) cancelAnimationFrame(active.raf);
  if (active.watchdog) clearTimeout(active.watchdog);
  cancelAnimations(active);
  removeLayer(active);
  active = null;
}

/** Drops a prepared or running snapshot transition at once (tab change, failed navigation). */
export function cancelGhostNav() {
  if (ttl) clearTimeout(ttl);
  ttl = 0;
  if (pending) removeLayer(pending);
  pending = null;
  stopActive();
  run.cancel();
}

/**
 * Before the state change: freeze the outgoing screen as a snapshot laid
 * exactly over it (so the swap underneath is invisible), for kind "push" or
 * "pop". Returns false (and does nothing) when it cannot.
 */
export function prepareGhostNav({ kind, host, outgoing } = {}) {
  cancelGhostNav();
  if (kind !== "push" && kind !== "pop") return false;
  if (typeof window === "undefined" || !host || !outgoing || !outgoing.isConnected) return false;
  let rect;
  try {
    rect = outgoing.getBoundingClientRect();
  } catch {
    return false;
  }
  if (!(rect.width > 1) || !(rect.height > 1)) return false;
  // Full-screen pages only (the phone list page). A side drawer narrower than
  // the screen would show the sliding page past its own edge.
  const vp0 = viewportSize();
  if (vp0.width > 0 && rect.width < vp0.width * 0.9) return false;
  const origin = fixedOrigin(host);
  const vp = viewportSize();
  const reduceMotion = reducedMotion();

  // Viewport-sized window, so fixed bars inside the snapshot (the glass list
  // head on phone web) stay where they were while it moves.
  const layer = document.createElement("div");
  layer.className = `nav-ghost nav-ghost-${kind}`;
  layer.setAttribute("aria-hidden", "true");
  setImportant(layer, {
    position: "fixed",
    top: `${-origin.top}px`,
    left: `${-origin.left}px`,
    width: `${vp.width}px`,
    height: `${vp.height}px`,
    margin: "0",
    padding: "0",
    overflow: "hidden",
    pointerEvents: "none",
    zIndex: kind === "push" ? 0 : 3,
    transform: "translate3d(0px,0px,0px)",
    willChange: reduceMotion ? "opacity" : "transform",
    contain: "none",
  });

  const page = snapshot(outgoing);
  setImportant(page, {
    position: "absolute",
    top: `${rect.top}px`,
    left: `${rect.left}px`,
    right: "auto",
    bottom: "auto",
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    maxHeight: "none",
    margin: "0",
    transform: "none",
    transition: "none",
    animation: "none",
  });
  // The page on top during a pop has to hide the screen coming back under it.
  if (kind === "pop") {
    const paint = paintOf(outgoing, host);
    if (paint) setImportant(page, paint);
  }
  layer.appendChild(page);

  let scrim = null;
  let shadow = null;
  if (kind === "push") {
    // The old screen dims under the new one: the dim rides on the snapshot.
    scrim = document.createElement("div");
    scrim.className = "nav-ghost-scrim";
    setImportant(scrim, { position: "absolute", inset: "0", opacity: "0", pointerEvents: "none" });
    layer.appendChild(scrim);
  } else if (!reduceMotion) {
    shadow = document.createElement("div");
    shadow.className = "nav-ghost-shadow";
    setImportant(shadow, { position: "absolute", top: "0", bottom: "0", left: `${rect.left - 26}px`, width: "26px" });
    layer.appendChild(shadow);
  }

  host.appendChild(layer);
  copyScroll(outgoing, page);
  document.documentElement.classList.add("nav-ghost-active");

  pending = { kind, host, layer, page, scrim: null, shadow: null, layerScrim: scrim, layerShadow: shadow, rect, origin, reduceMotion, width: rect.width };
  // The state change never came (the screen refused to open): fade the copy away.
  ttl = setTimeout(() => {
    ttl = 0;
    if (pending) cancelGhostNav();
  }, PENDING_TTL_MS);
  return true;
}

/** The elements of a run and what each one animates: [el, frame → keyframe props]. */
function motionTargets(t) {
  const top = t.kind === "push" ? t.incoming : t.layer;
  const under = t.kind === "push" ? t.layer : t.incoming;
  const out = [];
  // The individual `translate` property, not `transform`: mobile.css pins
  // `.app-sidebar-shell .sidebar-secondary { transform: none !important }`,
  // and an animation never beats an !important declaration (the rAF path
  // writes inline !important instead). translate composes with it.
  if (t.reduceMotion) out.push([top, (f) => ({ opacity: f.topOpacity })]);
  else {
    out.push([top, (f) => ({ translate: `${f.topX}px 0px` })]);
    out.push([under, (f) => ({ translate: `${f.underX}px 0px` })]);
    if (t.shadow) out.push([t.shadow, (f) => ({ translate: `${f.topX}px 0px`, opacity: f.shadow })]);
    if (t.layerShadow) out.push([t.layerShadow, (f) => ({ opacity: f.shadow })]);
  }
  const scrim = t.layerScrim || t.scrim;
  if (scrim) out.push([scrim, (f) => ({ opacity: f.dim })]);
  return out;
}

/**
 * Runs the whole move on the compositor (Web Animations, keyframes sampled
 * from the curve), so the new screen mounting on the main thread cannot
 * stall or stretch it. Null where WAAPI is missing (the rAF path runs then).
 */
function startCompositorMotion(t, curve) {
  const targets = motionTargets(t);
  if (!targets.every(([el]) => el && typeof el.animate === "function")) return null;
  const frames = targets.map(() => []);
  for (const { offset, t: at } of navKeyframeTimes(curve.duration)) {
    const f = navFrame(curve.at(at).x, t.width, undefined, t.reduceMotion);
    targets.forEach(([, pick], i) => frames[i].push({ offset, ...pick(f) }));
  }
  // Inline !important values would win over the animation: the frame
  // properties are only ever written without priority from here on.
  for (const [el] of targets) {
    el.style.removeProperty("translate");
    el.style.removeProperty("opacity");
    // The layer / shadow carry an inline translate3d(0) of their own: keep it neutral.
    if (el.style.getPropertyValue("transform")) el.style.setProperty("transform", "none", "important");
  }
  const out = [];
  try {
    targets.forEach(([el], i) => out.push(el.animate(frames[i], { duration: curve.duration, easing: "linear", fill: "forwards" })));
  } catch {
    for (const a of out) a.cancel();
    return null;
  }
  return out;
}

function applyFrame(t, x) {
  const f = navFrame(x, t.width, undefined, t.reduceMotion);
  const top = t.kind === "push" ? t.incoming : t.layer;
  const under = t.kind === "push" ? t.layer : t.incoming;
  if (t.reduceMotion) {
    top.style.setProperty("opacity", String(f.topOpacity), "important");
  } else {
    top.style.setProperty("transform", `translate3d(${f.topX}px,0px,0px)`, "important");
    under.style.setProperty("transform", `translate3d(${f.underX}px,0px,0px)`, "important");
    if (t.shadow) {
      t.shadow.style.setProperty("transform", `translate3d(${f.topX}px,0px,0px)`, "important");
      t.shadow.style.setProperty("opacity", String(f.shadow), "important");
    }
    if (t.layerShadow) t.layerShadow.style.setProperty("opacity", String(f.shadow), "important");
  }
  const scrim = t.layerScrim || t.scrim;
  if (scrim) scrim.style.setProperty("opacity", String(f.dim), "important");
}

/**
 * After the commit that swapped the screens: animate the live `incoming`
 * screen against the snapshot. Returns false (and removes the snapshot) when
 * there is nothing prepared for this kind.
 */
export function finishGhostNav(kind, incoming) {
  if (!pending || pending.kind !== kind || !incoming || !incoming.isConnected) {
    cancelGhostNav();
    return false;
  }
  if (ttl) clearTimeout(ttl);
  ttl = 0;
  const t = pending;
  pending = null;
  const { id } = run.begin(kind);
  t.id = id;
  t.incoming = incoming;
  t.incomingSaved = saveInline(incoming, INCOMING_PROPS);
  // A pushed screen starts at its top, like iOS. Phone web scrolls the
  // document; the snapshot is fixed, so this jump is never seen.
  try {
    if ((window.scrollY || 0) > 0) window.scrollTo(0, 0);
  } catch {
    /* ignore */
  }
  const cs = window.getComputedStyle(incoming);
  const styles = {
    transition: "none",
    willChange: t.reduceMotion ? "opacity" : "transform",
    zIndex: t.kind === "push" ? 2 : 1,
  };
  if (cs.position === "static") styles.position = "relative";
  if (t.kind === "push") {
    const paint = paintOf(incoming, t.host);
    if (paint) Object.assign(styles, paint);
  }
  setImportant(incoming, styles);

  if (t.kind === "pop") {
    // Dim over the screen coming back, under the snapshot.
    t.scrim = document.createElement("div");
    t.scrim.className = "nav-ghost-scrim";
    setImportant(t.scrim, {
      position: "fixed",
      top: `${-t.origin.top}px`,
      left: `${-t.origin.left}px`,
      width: t.layer.style.width,
      height: t.layer.style.height,
      zIndex: 2,
      opacity: "0",
      pointerEvents: "none",
    });
    t.host.insertBefore(t.scrim, t.layer);
  } else if (!t.reduceMotion) {
    t.shadow = document.createElement("div");
    t.shadow.className = "nav-ghost-shadow";
    setImportant(t.shadow, {
      position: "fixed",
      top: `${t.rect.top - t.origin.top}px`,
      left: `${t.rect.left - t.origin.left - 26}px`,
      height: `${t.rect.height}px`,
      width: "26px",
      zIndex: 1,
      pointerEvents: "none",
    });
    t.host.insertBefore(t.shadow, t.layer.nextSibling);
  }

  active = t;
  const { from, to } = navTravel(kind, t.width);
  // One curve for the whole run: ~0.35 s critically damped, ending exactly
  // on its target (no creeping tail with both screens half on screen).
  const curve = t.reduceMotion
    ? { duration: NAV_FADE_MS, at: (ms) => ({ x: from + (to - from) * navFadeAt(ms, NAV_FADE_MS), v: 0 }) }
    : navCurve({ from, to, velocity: 0, response: NAV_SPRING.response, min: 0, max: t.width });

  const done = () => {
    if (active !== t || !run.isLive(id)) return;
    run.end(id);
    if (t.raf) cancelAnimationFrame(t.raf);
    if (t.watchdog) clearTimeout(t.watchdog);
    active = null;
    // The snapshot and the dim leave in the same task the animations end, so
    // the old screen is gone the moment the new one covers it.
    cancelAnimations(t);
    removeLayer(t);
  };

  t.animations = startCompositorMotion(t, curve);
  if (t.animations) {
    t.animations[0].finished.then(done, () => {});
    // Counted on the animation's own clock: it starts at the first frame
    // after this (heavy) commit, not now (navCleanupStep).
    const started = performance.now();
    const check = () => {
      if (active !== t) return;
      const a = t.animations?.[0];
      const played = a && !a.pending && a.currentTime != null ? Number(a.currentTime) : null;
      const step = navCleanupStep({ duration: curve.duration, elapsed: performance.now() - started, played });
      if (step.end) done();
      else t.watchdog = setTimeout(check, step.wait);
    };
    t.watchdog = setTimeout(check, navCleanupDelay(curve.duration));
    return true;
  }
  applyFrame(t, from);
  const start = performance.now();
  const tick = (now) => {
    if (active !== t) return;
    const ms = now - start;
    applyFrame(t, curve.at(ms).x);
    if (ms >= curve.duration) done();
    else t.raf = requestAnimationFrame(tick);
  };
  t.raf = requestAnimationFrame(tick);
  t.watchdog = setTimeout(done, Math.max(NAV_WATCHDOG_MS, navCleanupDelay(curve.duration)));
  return true;
}

/* ───────────────── tab switch: fade in place + slight scale ───────────────── */

let tabAnim = null;

function stopTab() {
  if (!tabAnim) return;
  if (tabAnim.raf) cancelAnimationFrame(tabAnim.raf);
  if (tabAnim.watchdog) clearTimeout(tabAnim.watchdog);
  restoreInline(tabAnim.page, tabAnim.pageSaved);
  if (tabAnim.inner) restoreInline(tabAnim.inner, tabAnim.innerSaved);
  tabAnim = null;
}

/**
 * The page of the tab just selected fades in where it is, its list body
 * growing from 98.5% (no slide). Opacity goes on the page, the scale only on
 * its scrolling body, so fixed bars inside the page keep their place.
 * Reduce Motion: a short opacity fade.
 */
export function playTabFade(page, { inner = null } = {}) {
  stopTab();
  if (typeof window === "undefined" || !page || !page.isConnected) return false;
  const reduceMotion = reducedMotion();
  const t = {
    page,
    inner: !reduceMotion && inner && page.contains(inner) ? inner : null,
    pageSaved: saveInline(page, ["opacity", "will-change"]),
  };
  if (t.inner) t.innerSaved = saveInline(t.inner, ["transform", "transform-origin", "will-change"]);
  const apply = (k) => {
    const f = tabFrame(k, reduceMotion);
    page.style.setProperty("opacity", String(f.opacity), "important");
    if (t.inner) t.inner.style.setProperty("transform", `scale(${f.scale})`, "important");
  };
  page.style.setProperty("will-change", "opacity", "important");
  if (t.inner) {
    t.inner.style.setProperty("will-change", "transform", "important");
    t.inner.style.setProperty("transform-origin", "50% 0", "important");
  }
  apply(0);
  tabAnim = t;
  const end = () => {
    if (tabAnim !== t) return;
    stopTab();
  };
  if (reduceMotion) {
    const start = performance.now();
    const tick = (now) => {
      if (tabAnim !== t) return;
      const k = clamp((now - start) / TAB_FADE_MS, 0, 1);
      apply(k);
      if (k >= 1) end();
      else t.raf = requestAnimationFrame(tick);
    };
    t.raf = requestAnimationFrame(tick);
  } else {
    const spring = createSpring({ from: 0, to: 1, velocity: 0, response: TAB_SPRING.response, dampingRatio: TAB_SPRING.dampingRatio, restDelta: 0.002, restSpeed: 0.0002 });
    let last = performance.now();
    const tick = (now) => {
      if (tabAnim !== t) return;
      const dt = now - last;
      last = now;
      apply(spring.step(dt));
      if (spring.done) end();
      else t.raf = requestAnimationFrame(tick);
    };
    t.raf = requestAnimationFrame(tick);
  }
  // Never leave a page half transparent when frames stop.
  t.watchdog = setTimeout(end, NAV_WATCHDOG_MS);
  return true;
}

/** Test hook. */
export const __navGhostInternals = {
  get pending() {
    return pending;
  },
  get active() {
    return active;
  },
  get run() {
    return run;
  },
};
