/**
 * Media skeleton shimmer only while it can be seen (iPhone idle CPU, Dec 2026).
 *
 * A chat image is loading="lazy": one that sits off screen never starts loading,
 * so its skeleton (`.chat-media-skeleton`, an infinite shimmer) ran forever and the
 * page never went quiet with a chat open (69-174 ms/s of main-thread work at rest
 * in the iPhone profile at 4x CPU). The CSS pause only covered rows far off screen
 * (`.message-group.is-offscreen`), and html.app-idle keeps skeletons running on
 * purpose (they mean "loading").
 *
 * One shared IntersectionObserver: a skeleton outside the viewport gets an inline
 * `animation-play-state: paused`, back to the stylesheet value when it scrolls in.
 * Observed only while its media is loading (the caller stops when ready / error).
 */

let observer = null;
const watched = new Set();

/** Inline play state for a skeleton: paused off screen, the stylesheet's own value on screen. */
export function shimmerPlayState(isIntersecting) {
  return isIntersecting ? "" : "paused";
}

function apply(el, isIntersecting) {
  const want = shimmerPlayState(isIntersecting);
  if (el.style.animationPlayState !== want) el.style.animationPlayState = want;
}

function getObserver() {
  if (observer || typeof IntersectionObserver !== "function") return observer;
  observer = new IntersectionObserver((entries) => {
    for (const e of entries) apply(e.target, e.isIntersecting);
  });
  return observer;
}

/** Start pausing `el`'s shimmer while it is off screen. Returns a cleanup. */
export function watchShimmer(el) {
  const io = getObserver();
  if (!el || !io) return () => {};
  watched.add(el);
  io.observe(el);
  return () => {
    if (!watched.delete(el)) return;
    io.unobserve(el);
    el.style.animationPlayState = "";
    if (!watched.size) {
      io.disconnect();
      observer = null;
    }
  };
}
