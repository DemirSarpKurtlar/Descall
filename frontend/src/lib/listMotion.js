/**
 * List choreography (motion phase 3, Dec 2026): rows of a keyed list appear
 * with a short stagger the first time the list shows, new rows fade in where
 * they land, removed rows fade out where they were while their neighbours
 * slide into the gap, and rows that moved (a chat jumping to the top) glide
 * from their old place (FLIP). Transform and opacity only, Web Animations
 * API (compositor), nothing runs at rest.
 *
 * This file holds the pure decisions (unit tested in listMotion.selftest.mjs)
 * and the DOM helpers the hook (hooks/useListMotion.js) runs. Rows are the
 * elements carrying `data-lm-key`; the key is the row's list key.
 */

/** iOS-like ease out, shared with the message rise (MessageList). */
export const LIST_EASE = "cubic-bezier(0.2, 0.9, 0.25, 1)";
export const LIST_EASE_ARRAY = [0.2, 0.9, 0.25, 1];
/** Row slides (FLIP) and the own message rise use the same duration (ms). */
export const MOVE_MS = 300;
export const ENTER_MS = 220;
export const EXIT_MS = 190;
/** First mount stagger: total (last delay + ENTER_MS) stays near 250 ms. */
export const STAGGER_STEP_MS = 12;
export const STAGGER_MAX_DELAY_MS = 48;
/** Only the rows a person can see take part; more is wasted work. */
export const MAX_ANIMATED_ROWS = 40;
/** A bigger change is a reload / filter / page of history: no choreography. */
export const MAX_ADDED = 6;
export const MAX_REMOVED = 4;
export const KEY_ATTR = "data-lm-key";

/** Cheap signature of a key list (React keys are strings or numbers). */
export function keysSignature(keys) {
  if (!Array.isArray(keys) || keys.length === 0) return "";
  return keys.map((k) => String(k)).join("\u0001");
}

/**
 * What changed between two committed key lists.
 * `added` keeps the order of `next`; `appendedTail` = every added key sits
 * after the last key that was already there (a page loaded at the end, the
 * progressive row limit growing): those are not insertions a person caused.
 */
export function diffKeys(prev = [], next = []) {
  const before = new Set((prev || []).map(String));
  const after = new Set((next || []).map(String));
  const added = [];
  const removed = [];
  let lastKeptIndex = -1;
  (next || []).forEach((k, i) => {
    const s = String(k);
    if (before.has(s)) lastKeptIndex = i;
    else added.push(s);
  });
  (prev || []).forEach((k) => {
    const s = String(k);
    if (!after.has(s)) removed.push(s);
  });
  const nextList = (next || []).map(String);
  const appendedTail = added.length > 0 && added.every((k) => nextList.indexOf(k) > lastKeptIndex);
  return { added, removed, appendedTail };
}

/**
 * none  : same keys
 * bulk  : too many rows came or went (reload, search, history page): leave it
 * small : a few rows came, went or moved: animate
 */
export function classifyChange(diff, { maxAdded = MAX_ADDED, maxRemoved = MAX_REMOVED } = {}) {
  if (!diff) return "none";
  const { added = [], removed = [] } = diff;
  if (added.length > maxAdded || removed.length > maxRemoved) return "bulk";
  return "small";
}

/** Delay of the i-th visible row in the first mount stagger (ms). */
export function staggerDelay(index, { step = STAGGER_STEP_MS, maxDelay = STAGGER_MAX_DELAY_MS } = {}) {
  const i = Number.isFinite(index) && index > 0 ? Math.floor(index) : 0;
  return Math.min(maxDelay, i * step);
}

/** Movement worth animating (sub pixel shifts are layout noise). */
export function flipDelta(oldRect, newRect) {
  if (!oldRect || !newRect) return null;
  const dx = Math.round((oldRect.left - newRect.left) * 100) / 100;
  const dy = Math.round((oldRect.top - newRect.top) * 100) / 100;
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return null;
  return { dx, dy };
}

/** A row's own movement, minus what its moving list row parent already shows. */
export function relativeDelta(delta, parentDelta) {
  if (!delta) return null;
  if (!parentDelta) return delta;
  return flipDelta({ left: delta.dx - parentDelta.dx, top: delta.dy - parentDelta.dy }, { left: 0, top: 0 });
}

/** Does a rect touch the visible band (window height plus a margin)? */
export function rectVisible(rect, viewportHeight, margin = 80) {
  if (!rect) return false;
  if (!(rect.width > 0 || rect.height > 0)) return false;
  return rect.bottom > -margin && rect.top < viewportHeight + margin;
}

/**
 * Index range of the rows (sorted top to bottom) that can be on screen,
 * by binary search over their tops / bottoms so a 500-row list is not
 * measured whole. `rectAt(i)` returns row i's rect.
 */
export function visibleRange(count, rectAt, viewportHeight, margin = 80) {
  if (!count) return [0, -1];
  let lo = 0;
  let hi = count - 1;
  let first = count;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const r = rectAt(mid);
    if (r && r.bottom > -margin) { first = mid; hi = mid - 1; } else lo = mid + 1;
  }
  lo = first;
  hi = count - 1;
  let last = first - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const r = rectAt(mid);
    if (r && r.top < viewportHeight + margin) { last = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return [first, last];
}

/**
 * A message I send rises from the composer (iMessage-like): the list slides
 * up by what the re-pin scrolled (`scrolled`), and the bubble itself rises
 * the rest of the way when the list could not move (a short chat that does
 * not scroll yet). A long jump (sent while reading far above) does not
 * slide: it lands, and only the bubble rises.
 */
export const RISE_LIST_MAX_PX = 600;
export const RISE_BUBBLE_MAX_PX = 140;
export function risePlan({ scrolled = 0, bubbleHeight = 0, gap = 16, maxList = RISE_LIST_MAX_PX, maxBubble = RISE_BUBBLE_MAX_PX } = {}) {
  const s = Number.isFinite(scrolled) ? scrolled : 0;
  const list = s >= 1 && s <= maxList ? Math.round(s) : 0;
  const h = Number.isFinite(bubbleHeight) ? bubbleHeight : 0;
  const want = Math.min(maxBubble, Math.max(0, h + gap));
  const bubble = Math.round(Math.max(0, want - list));
  return { list, bubble: bubble >= 1 ? bubble : 0 };
}

/** In-app switch (html.reduce-motion) or the system setting. */
export function motionReduced(win = typeof window !== "undefined" ? window : null) {
  try {
    if (!win) return true;
    if (win.document?.documentElement?.classList?.contains("reduce-motion")) return true;
    return Boolean(win.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  } catch {
    return false;
  }
}

/**
 * Menus and popovers placed by hand (context menus) open from the corner
 * nearest their anchor: a short scale + fade, iOS-like ~0.2 s. Reduced
 * motion keeps the fade only.
 */
export const POP_MS = 200;
export const POP_SCALE = 0.92;
const ORIGIN_WORDS = /^(left|right|center|top|bottom|-?\d+(\.\d+)?(px|%))( (left|right|center|top|bottom|-?\d+(\.\d+)?(px|%)))?$/;
export function popInKeyframes({ origin = "left top", reduced = false, scale = POP_SCALE } = {}) {
  const o = typeof origin === "string" && ORIGIN_WORDS.test(origin.trim()) ? origin.trim() : "left top";
  if (reduced) return [{ opacity: 0 }, { opacity: 1 }];
  const sc = Number.isFinite(scale) && scale > 0 && scale <= 1 ? scale : POP_SCALE;
  return [
    { opacity: 0, transform: `scale(${sc})`, transformOrigin: o },
    { opacity: 1, transform: "none", transformOrigin: o },
  ];
}

/** transform-origin of a box at (left, top, w, h) opened from point (x, y), clamped inside it. */
export function originFromPoint(x, y, left, top, w, h) {
  const n = (v) => (Number.isFinite(v) ? v : 0);
  const ox = Math.max(0, Math.min(n(w), n(x) - n(left)));
  const oy = Math.max(0, Math.min(n(h), n(y) - n(top)));
  return `${Math.round(ox)}px ${Math.round(oy)}px`;
}

/**
 * Segmented controls / tabs: the selected pill glides from the old choice to
 * the new one (iOS segmented control). `glideFrom` is the FLIP of the pill:
 * where it starts relative to where it lands (origin top left), or null when
 * there is nothing to glide (same place, no rects).
 */
export const GLIDE_MS = 260;
export function glideFrom(prevRect, nextRect) {
  if (!prevRect || !nextRect) return null;
  const ok = (r) => [r.left, r.top, r.width, r.height].every(Number.isFinite) && r.width > 0 && r.height > 0;
  if (!ok(prevRect) || !ok(nextRect)) return null;
  const dx = Math.round((prevRect.left - nextRect.left) * 100) / 100;
  const dy = Math.round((prevRect.top - nextRect.top) * 100) / 100;
  const sx = Math.round((prevRect.width / nextRect.width) * 1000) / 1000;
  const sy = Math.round((prevRect.height / nextRect.height) * 1000) / 1000;
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) return null;
  return { dx, dy, sx, sy };
}
export function glideKeyframes(from) {
  if (!from) return null;
  const scale = Math.abs(from.sx - 1) < 0.01 && Math.abs(from.sy - 1) < 0.01 ? "" : ` scale(${from.sx}, ${from.sy})`;
  return [{ transform: `translate(${from.dx}px, ${from.dy}px)${scale}` }, { transform: "none" }];
}
/** A pill worth copying: some fill, gradient or shadow (not a pseudo-element highlight). */
export function hasPillPaint(cs) {
  if (!cs) return false;
  const bg = String(cs.backgroundColor || "").replace(/\s+/g, "");
  const transparent = !bg || bg === "transparent" || /^rgba\([^)]*,0(\.0+)?\)$/.test(bg);
  const image = cs.backgroundImage && cs.backgroundImage !== "none";
  return !transparent || Boolean(image);
}

/* ───────────────────────── DOM helpers (browser only) ───────────────────────── */

const animations = typeof WeakMap !== "undefined" ? new WeakMap() : null;

function track(el, anim) {
  if (!animations || !el || !anim) return anim;
  animations.get(el)?.cancel?.();
  animations.set(el, anim);
  const clear = () => { if (animations.get(el) === anim) animations.delete(el); };
  anim.onfinish = clear;
  anim.oncancel = clear;
  return anim;
}

/** Stop a running list animation on `el` so it can be measured at rest. */
export function cancelRowAnimation(el) {
  if (!animations || !el) return;
  const a = animations.get(el);
  if (a) { a.cancel(); animations.delete(el); }
}

function canAnimate(el) {
  return Boolean(el && typeof el.animate === "function");
}

/** Rise the chat after my message: list by `list` px, the bubble by `bubble` more. */
export function riseMessage(listEl, bubbleEl, plan) {
  if (!plan) return;
  if (plan.list) animateMove(listEl, { dx: 0, dy: plan.list });
  if (plan.bubble && bubbleEl) animateMove(bubbleEl, { dx: 0, dy: plan.bubble });
}

/** Glide from where the row was to where it is. */
export function animateMove(el, { dx, dy }, { duration = MOVE_MS } = {}) {
  if (!canAnimate(el)) return null;
  return track(el, el.animate(
    [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }],
    { duration, easing: LIST_EASE },
  ));
}

/** A row that just came: fade in where it landed (with a small drop). */
export function animateEnter(el, { delay = 0, duration = ENTER_MS, y = 6, scale = 1 } = {}) {
  if (!canAnimate(el)) return null;
  const from = scale !== 1 ? `translateY(${y}px) scale(${scale})` : `translateY(${y}px)`;
  return track(el, el.animate(
    [{ opacity: 0, transform: from }, { opacity: 1, transform: "none" }],
    { duration, delay, easing: LIST_EASE, fill: "backwards" },
  ));
}

const GHOST_STRIP = ["id", "data-testid", "data-message-id", KEY_ATTR, "tabindex", "aria-live"];
export const GHOST_CLASS = "lm-ghost";

/**
 * A removed row keeps fading out where it was: a static copy, out of the
 * accessibility tree and hit testing, placed over its old rect in its old
 * parent (so theme selectors still match) and dropped when the fade ends.
 * The copy sits in a plain positioned wrapper, so code that walks a list's
 * rows by class (stickToBottom's anchor rows) never takes it for a row.
 */
export function ghostOut(el, rect, parent, { duration = EXIT_MS, scale = 0.96 } = {}) {
  if (!el || !rect || !parent || !parent.isConnected || typeof el.cloneNode !== "function") return null;
  const doc = parent.ownerDocument;
  if (!doc) return null;
  const wrap = doc.createElement("div");
  const ghost = el.cloneNode(true);
  try {
    for (const a of GHOST_STRIP) ghost.removeAttribute?.(a);
    ghost.querySelectorAll?.("[id],[data-testid],[data-message-id],[data-lm-key],[tabindex],[aria-live]").forEach((n) => {
      for (const a of GHOST_STRIP) n.removeAttribute(a);
    });
    wrap.className = GHOST_CLASS;
    wrap.setAttribute("aria-hidden", "true");
    wrap.setAttribute("inert", "");
    const w = wrap.style;
    w.position = "absolute";
    w.top = "0px";
    w.left = "0px";
    w.width = `${rect.width}px`;
    w.height = `${rect.height}px`;
    w.margin = "0";
    w.padding = "0";
    w.pointerEvents = "none";
    w.zIndex = "0";
    ghost.style.transform = "none";
    wrap.appendChild(ghost);
    parent.appendChild(wrap);
    // Wherever the containing block is, put the copy back on its old rect.
    const at = ghost.getBoundingClientRect();
    w.top = `${rect.top - at.top}px`;
    w.left = `${rect.left - at.left}px`;
  } catch {
    wrap.remove?.();
    return null;
  }
  if (!canAnimate(wrap)) { wrap.remove(); return null; }
  const anim = wrap.animate(
    [{ opacity: 1, transform: "none" }, { opacity: 0, transform: `scale(${scale})` }],
    { duration, easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "forwards" },
  );
  const drop = () => wrap.remove();
  anim.onfinish = drop;
  anim.oncancel = drop;
  // A hidden tab never runs the animation to its end.
  setTimeout(drop, duration + 400);
  return wrap;
}

/** Open a menu / popover from `origin` (see popInKeyframes); one shot, compositor only. */
export function popIn(el, { origin, duration = POP_MS, reduced } = {}) {
  if (!canAnimate(el)) return null;
  const r = reduced == null ? motionReduced() : reduced;
  try {
    return track(el, el.animate(popInKeyframes({ origin, reduced: r }), {
      duration: r ? 150 : duration,
      easing: LIST_EASE,
    }));
  } catch {
    return null;
  }
}
