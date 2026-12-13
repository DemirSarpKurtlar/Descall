import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { SPRINGS } from "../lib/fluid/springs";
import { EASE, prefersReducedMotionNow, readPopState, runPop, springTiming, tweenTiming } from "../lib/fluid/popAnimation";

const SHOWN = Object.freeze({ opacity: 1, scale: 1 });
const HIDDEN = Object.freeze({ opacity: 0, scale: 0.96 });
const HIDDEN_REDUCED = Object.freeze({ opacity: 0 });
const SHOWN_REDUCED = Object.freeze({ opacity: 1 });

/**
 * Glass surfaces materialize instead of just fading (apple-design.md §12):
 * scale 0.96 -> 1 and opacity 0 -> 1 from one spring, exit the same path
 * backwards, interruptible (a re-open mid-exit continues from what is on
 * screen).
 *
 * Compositor only: a Web Animation of `transform` + `opacity` on the element
 * (lib/fluid/popAnimation.js). The backdrop blur keeps its full radius from
 * the first frame; the fading layer carries it in, so it reads as the blur
 * coming up. The old version wrote `--g-mat` every frame and CSS derived the
 * blur radius from it: a new backdrop-filter radius per frame makes WebKit
 * re-rasterize the blur every frame (the most expensive thing it can do), on
 * the main thread, on every status menu and the sign-in card.
 * Reduced motion: 200 ms opacity fade only.
 *
 *   const { ref, mounted } = useMaterialize(open);
 *   {mounted && <div ref={ref} className="g-materialize">…</div>}
 */
export function useMaterialize(open, { preset = SPRINGS.materialize, appear = true } = {}) {
  const ref = useRef(null);
  const [mounted, setMounted] = useState(open);
  // 0..1 at rest (kept for callers that read it; no longer driven per frame).
  const progressRef = useRef(open && !appear ? 1 : 0);
  const animRef = useRef(null);
  const firstRef = useRef(true);

  useEffect(() => {
    if (open) setMounted(true);
  }, [open]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!mounted) {
      animRef.current = null;
      firstRef.current = true;
      return undefined;
    }
    const first = firstRef.current;
    firstRef.current = false;
    const reduced = prefersReducedMotionNow();
    if (el) el.toggleAttribute("data-reduced-motion", reduced);
    const shown = reduced ? SHOWN_REDUCED : SHOWN;
    const hidden = reduced ? HIDDEN_REDUCED : HIDDEN;
    const timing = reduced ? tweenTiming(200, EASE.easeInOut) : springTiming(preset);
    let cancelled = false;

    if (open && first && progressRef.current >= 1) return undefined; // appear: false, already at rest
    const running = animRef.current;
    const from = running && el ? readPopState(el) : open ? hidden : shown;
    running?.cancel();
    const a = runPop(el, from, open ? shown : hidden, timing, open ? "none" : "forwards");
    animRef.current = a;
    const settle = () => {
      if (cancelled || animRef.current !== a) return;
      animRef.current = null;
      progressRef.current = open ? 1 : 0;
      if (!open) setMounted(false);
    };
    if (!a) {
      settle();
      return () => {
        cancelled = true;
      };
    }
    a.onfinish = settle;
    // Never keep a closed surface mounted when the page stops animating (hidden tab).
    const t = open ? 0 : setTimeout(settle, timing.duration + 250);
    return () => {
      cancelled = true;
      if (t) clearTimeout(t);
    };
  }, [open, mounted, preset]);

  useEffect(() => () => animRef.current?.cancel(), []);

  return { ref, mounted, progress: progressRef };
}

export default useMaterialize;
