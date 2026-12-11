import { useLayoutEffect, useRef } from "react";
import { GLIDE_MS, LIST_EASE, glideFrom, glideKeyframes, hasPillPaint, motionReduced } from "../lib/listMotion";

const ACTIVE = ':scope > [aria-selected="true"], :scope > [aria-checked="true"], :scope > [aria-pressed="true"], :scope > .on, :scope > .is-on, :scope > .active, :scope > .is-active';

function activeChild(box) {
  try {
    return box.querySelector(ACTIVE);
  } catch {
    return null;
  }
}

function rectIn(box, el) {
  const b = box.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  return {
    left: r.left - b.left - (box.clientLeft || 0) + (box.scrollLeft || 0),
    top: r.top - b.top - (box.clientTop || 0) + (box.scrollTop || 0),
    width: r.width,
    height: r.height,
  };
}

/**
 * Segmented control / tab strip (motion phase 3): when the selection changes
 * the selected pill glides from the old choice to the new one, like an iOS
 * segmented control. The control keeps its own CSS (the selected child's
 * background); during the glide a copy of that paint moves under the labels
 * and both children skip their own background transition, so nothing fades
 * twice. Transform only, one shot, nothing at rest; reduced motion switches
 * at once. `activeKey` is the selected value.
 */
export function useSegmentGlide(ref, activeKey) {
  const prevRef = useRef(null);
  useLayoutEffect(() => {
    const box = ref.current;
    const next = box ? activeChild(box) : null;
    const prev = prevRef.current;
    prevRef.current = next;
    if (!box || !next || !prev || prev === next || !prev.isConnected || prev.parentElement !== box) return undefined;
    if (motionReduced() || typeof next.animate !== "function") return undefined;
    const doc = box.ownerDocument;
    const win = doc?.defaultView;
    if (!win) return undefined;
    // Read the selected paint at rest (a running background transition would
    // report its start value).
    const nextStyle = next.style;
    const prevStyle = prev.style;
    const saved = {
      nextTransition: nextStyle.transition,
      nextBackground: nextStyle.background,
      nextShadow: nextStyle.boxShadow,
      prevTransition: prevStyle.transition,
      boxPosition: box.style.position,
      boxIsolation: box.style.isolation,
    };
    nextStyle.transition = "none";
    prevStyle.transition = "none";
    const cs = win.getComputedStyle(next);
    if (!hasPillPaint(cs)) {
      nextStyle.transition = saved.nextTransition;
      prevStyle.transition = saved.prevTransition;
      return undefined;
    }
    const from = glideFrom(rectIn(box, prev), rectIn(box, next));
    const frames = glideKeyframes(from);
    if (!frames) {
      nextStyle.transition = saved.nextTransition;
      prevStyle.transition = saved.prevTransition;
      return undefined;
    }
    const to = rectIn(box, next);
    const pill = doc.createElement("span");
    pill.setAttribute("aria-hidden", "true");
    const p = pill.style;
    p.position = "absolute";
    p.left = `${to.left}px`;
    p.top = `${to.top}px`;
    p.width = `${to.width}px`;
    p.height = `${to.height}px`;
    p.margin = "0";
    p.padding = "0";
    p.border = "0";
    p.pointerEvents = "none";
    p.zIndex = "-1";
    p.transformOrigin = "0 0";
    p.backgroundColor = cs.backgroundColor;
    p.backgroundImage = cs.backgroundImage;
    p.borderRadius = cs.borderRadius;
    p.boxShadow = cs.boxShadow;
    if (win.getComputedStyle(box).position === "static") box.style.position = "relative";
    // Own stacking context: the pill sits above the track, under the labels.
    box.style.isolation = "isolate";
    nextStyle.background = "transparent";
    nextStyle.boxShadow = "none";
    box.insertBefore(pill, box.firstChild);
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      pill.remove();
      nextStyle.background = saved.nextBackground;
      nextStyle.boxShadow = saved.nextShadow;
      // Land the real paint before transitions come back, so it does not fade in.
      void win.getComputedStyle(next).backgroundColor;
      nextStyle.transition = saved.nextTransition;
      prevStyle.transition = saved.prevTransition;
      box.style.position = saved.boxPosition;
      box.style.isolation = saved.boxIsolation;
    };
    let anim = null;
    try {
      anim = pill.animate(frames, { duration: GLIDE_MS, easing: LIST_EASE });
      anim.onfinish = finish;
      anim.oncancel = finish;
    } catch {
      finish();
      return undefined;
    }
    // A hidden tab never runs the animation to its end.
    const timer = setTimeout(finish, GLIDE_MS + 400);
    return () => {
      clearTimeout(timer);
      finish();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKey]);
}

export default useSegmentGlide;
