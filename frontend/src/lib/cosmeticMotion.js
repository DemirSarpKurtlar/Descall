/**
 * Cosmetic loops run only while they are on screen.
 *
 * Name effects, avatar frames / effects, flares, auras, bubbles, badges and
 * shop previews are infinite CSS animations (the shop screen alone mounts 240+).
 * Chromium keeps ticking an animation that is scrolled out of view: style
 * recalc and paint invalidation every frame for rows nobody sees, and while one
 * such loop runs the page never stops producing frames. Each animated cosmetic
 * root is watched with one IntersectionObserver; out of view it gets
 * data-cx-off and styles/cosmetic-motion.css pauses it and its descendants
 * (paused, not removed: it resumes where it stopped when scrolled back in).
 * Idle / hidden app is handled globally by lib/appVisibility.js (html.app-idle,
 * html.app-hidden). A data attribute, not a class, so a React className update
 * never drops it.
 *
 * iPhone glass (html.glass-ui, Dec 2026, owner report "every animation and
 * every action stutters"): a chat bubble skin animates background-position on
 * its art layer, which is a repaint of the whole bubble every frame (not a
 * compositor animation). A DM full of one skin painted ~215 times a second at
 * rest and dropped the message list to 20 fps on a 4x throttled CPU
 * (e2e/perf/glassCompositor.perf.cjs). So, on glass-ui only
 * (styles/glass/cosmetic-budget.css):
 *   - only the BUBBLE_LIVE_MAX newest on-screen skinned bubbles loop
 *     (data-cx-live); the others hold their art still;
 *   - every cosmetic loop holds still while something scrolls ([data-cx-scrolling] on the scroller,
 *     released SCROLL_SETTLE_MS after the last scroll event), while a full-screen
 *     scrim or the message long-press is open (html.cx-covered: a loop under a
 *     backdrop blur re-blurs the whole screen every frame), while a page slides
 *     (edge swipe / nav ghost) and under glass-lite (Low Power Mode, thermal,
 *     older iPhones).
 */
import "../styles/cosmetic-motion.css";

export const OFF_ATTR = "data-cx-off";
export const LIVE_ATTR = "data-cx-live";
export const BUBBLE_SELECTOR = ".cosmetic-chat-bubble";
/** Skinned bubbles that keep looping at once: the newest ones on screen. */
export const BUBBLE_LIVE_MAX = 3;
export const SCROLL_ATTR = "data-cx-scrolling";
export const SCROLL_SETTLE_MS = 220;
export const COVER_CLASS = "cx-covered";
/** Full-screen scrims (portaled to document.body) that blur the app behind them. */
export const COVER_SELECTOR = [
  ".g-msg-pop",
  ".g-scrim",
  ".g-alert-scrim",
  ".gs-scrim",
  ".g-profile-scrim",
  ".group-info-scrim",
  ".modal-backdrop",
  ".mobile-sheet-backdrop",
  ".settings-overlay",
  ".user-panel-backdrop",
  ".giphy-overlay",
  ".message-media-lightbox",
].join(",");

/** Roots of every infinite cosmetic loop (styles/cosmetics*.css, shop2-c*.css, name-effects-sigil.css). */
export const COSMETIC_ROOT_SELECTOR = [
  ".cosmetic-name-effect",
  ".s2-name-colour",
  ".cosmetic-avatar-effect",
  ".cosmetic-presence-flare",
  ".cosmetic-profile-aura",
  ".cosmetic-chat-bubble",
  ".cosmetic-typing-flare",
  ".ui-avatar-frame-overlay",
  ".s2-badge",
  ".vt2-skin",
  ".vt2-preview",
  ".s2-tile",
  ".shop-theme-swatch",
  ".shop-rarity-mythic",
  ".shop-gift-sparkle",
].join(",");

/** 1 viewport-ish margin would wake rows early; a small one avoids a visible restart at the edge. */
export const ROOT_MARGIN = "48px";

/**
 * The bubbles that may loop: the last `max` of the on-screen ones in document
 * order (the message list renders oldest first, so these are the newest).
 * `before(a, b)` is true when a comes before b in the document.
 */
export function pickLiveBubbles(visible, max = BUBBLE_LIVE_MAX, before = defaultBefore) {
  const list = Array.from(visible || []);
  if (max <= 0 || !list.length) return [];
  list.sort((a, b) => (a === b ? 0 : before(a, b) ? -1 : 1));
  return list.slice(-max);
}

function defaultBefore(a, b) {
  // Node.DOCUMENT_POSITION_FOLLOWING = 4: b follows a.
  return Boolean(a.compareDocumentPosition(b) & 4);
}

export function installCosmeticMotion(win = typeof window !== "undefined" ? window : undefined) {
  const doc = win?.document;
  if (!doc?.body || typeof win.IntersectionObserver !== "function" || typeof win.MutationObserver !== "function") {
    return () => {};
  }
  const root = doc.documentElement;
  const raf = typeof win.requestAnimationFrame === "function" ? win.requestAnimationFrame.bind(win) : (fn) => win.setTimeout(fn, 16);
  const watched = new WeakSet();
  const visibleBubbles = new Set();
  const scrolling = new Set();
  let live = new Set();
  let liveQueued = false;

  const syncLive = () => {
    liveQueued = false;
    // Mid-scroll every skin holds still anyway; re-pick once it settles.
    if (scrolling.size) return;
    for (const el of visibleBubbles) if (!el.isConnected) visibleBubbles.delete(el);
    const next = new Set(pickLiveBubbles(visibleBubbles));
    for (const el of live) if (!next.has(el)) el.removeAttribute(LIVE_ATTR);
    for (const el of next) if (!el.hasAttribute(LIVE_ATTR)) el.setAttribute(LIVE_ATTR, "");
    live = next;
  };
  const queueLive = () => {
    if (liveQueued) return;
    liveQueued = true;
    raf(syncLive);
  };

  const io = new win.IntersectionObserver(
    (entries) => {
      let bubbles = false;
      for (const e of entries) {
        const el = e.target;
        const bubble = el.matches(BUBBLE_SELECTOR);
        if (!el.isConnected) {
          io.unobserve(el);
          watched.delete(el);
          if (bubble && visibleBubbles.delete(el)) bubbles = true;
          continue;
        }
        if (e.isIntersecting) {
          if (el.hasAttribute(OFF_ATTR)) el.removeAttribute(OFF_ATTR);
          if (bubble && !visibleBubbles.has(el)) {
            visibleBubbles.add(el);
            bubbles = true;
          }
        } else {
          if (!el.hasAttribute(OFF_ATTR)) el.setAttribute(OFF_ATTR, "");
          if (bubble && visibleBubbles.delete(el)) bubbles = true;
        }
      }
      if (bubbles) queueLive();
    },
    { rootMargin: ROOT_MARGIN }
  );
  const watch = (el) => {
    if (watched.has(el)) return;
    watched.add(el);
    io.observe(el);
  };
  const scan = (node) => {
    if (node.nodeType !== 1) return;
    if (node.matches(COSMETIC_ROOT_SELECTOR)) watch(node);
    if (node.firstElementChild) node.querySelectorAll(COSMETIC_ROOT_SELECTOR).forEach(watch);
  };
  const onAttr = (el) => {
    // A row re-rendered with a newly equipped cosmetic (className change).
    if (!watched.has(el) && el.matches(COSMETIC_ROOT_SELECTOR)) watch(el);
  };

  // Full-screen scrims are portaled straight into <body>: only those
  // mutations can change the answer, checked once per frame.
  let coverQueued = false;
  const syncCover = () => {
    coverQueued = false;
    const covered = Boolean(doc.querySelector(COVER_SELECTOR));
    if (covered !== root.classList.contains(COVER_CLASS)) root.classList.toggle(COVER_CLASS, covered);
  };
  const touchesCover = (nodes) => {
    for (const n of nodes || []) {
      if (n?.nodeType !== 1) continue;
      if (n.matches(COVER_SELECTOR) || n.querySelector(COVER_SELECTOR)) return true;
    }
    return false;
  };
  const queueCover = () => {
    if (coverQueued) return;
    coverQueued = true;
    raf(syncCover);
  };

  const mo = new win.MutationObserver((records) => {
    for (const r of records) {
      if (r.type === "attributes") onAttr(r.target);
      else {
        // Most scrims are portaled straight into <body>; a few (a sheet's
        // .modal-backdrop) open in place, so a scrim added or removed
        // anywhere re-checks too, or cx-covered stayed on after it closed.
        if (r.target === doc.body || touchesCover(r.addedNodes) || touchesCover(r.removedNodes)) queueCover();
        for (const n of r.addedNodes) scan(n);
      }
    }
  });
  mo.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  scan(doc.body);

  // Scrolling: an attribute on the element that scrolls (the body for the
  // page itself) for the whole gesture, momentum included, dropped once no
  // scroll event came for SCROLL_SETTLE_MS. Never a class on <html>: that
  // restyled the whole document twice per gesture (style recalc 200 ms ->
  // 750-1300 ms on a chat list scroll, e2e/perf/glassCompositor.perf.cjs).
  let scrollTimer = 0;
  const settle = () => {
    scrollTimer = 0;
    for (const el of scrolling) el.removeAttribute(SCROLL_ATTR);
    scrolling.clear();
    queueLive();
  };
  const onScroll = (e) => {
    if (!root.classList.contains("glass-ui")) return;
    const t = e?.target;
    const el = t && t.nodeType === 1 && t !== root ? t : doc.body;
    if (!scrolling.has(el)) {
      scrolling.add(el);
      el.setAttribute(SCROLL_ATTR, "");
    }
    if (scrollTimer) win.clearTimeout(scrollTimer);
    scrollTimer = win.setTimeout(settle, SCROLL_SETTLE_MS);
  };
  doc.addEventListener("scroll", onScroll, { capture: true, passive: true });

  return () => {
    mo.disconnect();
    io.disconnect();
    doc.removeEventListener("scroll", onScroll, { capture: true });
    if (scrollTimer) win.clearTimeout(scrollTimer);
    for (const el of scrolling) el.removeAttribute(SCROLL_ATTR);
    scrolling.clear();
    root.classList.remove(COVER_CLASS);
    doc.querySelectorAll(`[${OFF_ATTR}],[${LIVE_ATTR}]`).forEach((el) => {
      el.removeAttribute(OFF_ATTR);
      el.removeAttribute(LIVE_ATTR);
    });
  };
}
