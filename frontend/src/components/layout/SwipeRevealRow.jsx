import { useEffect, useMemo, useRef, useState } from "react";
import useGlassUi from "../../hooks/useGlassUi";
import useDragSpring from "../../hooks/useDragSpring";
import { hapticLight } from "../../lib/haptics";
import { isFullLeadSwipe, isFullSwipe, leadRevealFor, revealFor, swipeActionsWidth, trackTransform } from "../../lib/swipeReveal";

export { swipeActionsWidth };

/**
 * Mobile swipe-to-reveal: front + actions as flex siblings (same row height).
 * Shared by group and DM conversation rows.
 * Glass (iPhone): 1:1 tracking + velocity snap via useDragSpring.
 * Everywhere else: the pre-2.9.155 touch handler, unchanged.
 */
export default function SwipeRevealRow(props) {
  const glass = useGlassUi();
  if (glass) return <FluidSwipeRevealRow {...props} />;
  return <LegacySwipeRevealRow {...props} />;
}

function prefersReducedMotion() {
  try {
    return Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  } catch {
    return false;
  }
}

/**
 * iPhone glass swipe row (iOS Mail style). ONE element moves: the track. The
 * row front fills the viewport and the action strip hangs off the track's
 * trailing edge (left: 100%), so a single translate3d(x) drives both and they
 * can never drift apart. Neither part has a transition; all motion comes from
 * the drag (1:1) and the velocity-inheriting spring. Past full reveal the drag
 * rubber-bands and the strip widens to fill the uncovered gap; dragging far past
 * it (when `onFullSwipe` is given) highlights and fires the destructive action.
 */
function FluidSwipeRevealRow({ open, width, onOpenChange, onCloseOthers, front, actions, onFullSwipe, lead = null, leadWidth = 0, onLead = null }) {
  // Optional leading action (swipe right, mark-unread draft A): `lead` is its content,
  // a tap or a full swipe runs `onLead` and the row springs back.
  const hasLead = Boolean(lead && leadWidth > 0 && onLead);
  const leadFullRef = useRef(false);
  const viewportRef = useRef(null);
  const trackRef = useRef(null);
  const reducedMotion = useMemo(prefersReducedMotion, []);
  const openRef = useRef(open);
  openRef.current = open;
  const lastX = useRef(0);
  const fullRef = useRef(false);
  // Stable snap points: a fresh array each render rebuilt the drag controller,
  // so any re-render mid-swipe (presence, clock) dropped the release and the
  // row stayed stuck over-dragged.
  const snapPoints = useMemo(() => (hasLead ? [-width, 0, leadWidth] : [-width, 0]), [width, hasLead, leadWidth]);
  const drag = useDragSpring({
    axis: "x",
    min: -width,
    max: hasLead ? leadWidth : 0,
    snapPoints,
    dimension: Math.max(width, 1),
    rubberBand: true,
    reducedMotion,
    onFrame: (x) => {
      lastX.current = x;
      const el = viewportRef.current;
      if (!el) return;
      const reveal = revealFor(x);
      const leadReveal = hasLead ? leadRevealFor(x) : 0;
      // Same frame, same element: row and actions share this one transform.
      if (trackRef.current) trackRef.current.style.transform = trackTransform(x, hasLead ? Infinity : 0);
      el.style.setProperty("--swipe-reveal", `${reveal}px`);
      if (hasLead) el.style.setProperty("--swipe-lead", `${leadReveal}px`);
      el.classList.toggle("is-revealing", reveal > 0.5 || leadReveal > 0.5);
      if (hasLead) {
        const leadFull = isFullLeadSwipe(x, leadWidth);
        if (leadFull !== leadFullRef.current) {
          leadFullRef.current = leadFull;
          el.classList.toggle("is-lead-full", leadFull);
          if (leadFull) hapticLight();
        }
      }
      const full = Boolean(onFullSwipe) && isFullSwipe(x, width);
      if (full !== fullRef.current) {
        fullRef.current = full;
        el.classList.toggle("is-full-swipe", full);
        if (full) hapticLight();
      }
    },
    onRelease: (r) => {
      if (hasLead && isFullLeadSwipe(lastX.current, leadWidth)) {
        leadFullRef.current = false;
        viewportRef.current?.classList.remove("is-lead-full");
        onLead();
        return 0;
      }
      if (onFullSwipe && isFullSwipe(lastX.current, width)) {
        fullRef.current = false;
        viewportRef.current?.classList.remove("is-full-swipe");
        onFullSwipe();
        return -width; // stay open behind the destructive confirm
      }
      return r.target;
    },
    onSettle: (x) => {
      const shouldOpen = x < -width * 0.5;
      if (shouldOpen && !openRef.current) hapticLight();
      if (shouldOpen !== openRef.current) onOpenChange?.(shouldOpen);
    },
  });

  useEffect(() => {
    drag.springTo(open ? -width : 0);
    // springTo identity is stable for a given width; re-run when the open flag changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, width]);

  return (
    <div
      ref={viewportRef}
      className="group-swipe-viewport is-fluid-reveal"
      style={{ "--swipe-reveal": "0px", "--swipe-width": `${width}px` }}
      {...drag.bind}
      onPointerDown={(e) => {
        onCloseOthers?.();
        drag.bind.onPointerDown(e);
      }}
    >
      <div ref={trackRef} className="group-swipe-track" style={{ transform: trackTransform(lastX.current, hasLead ? Infinity : 0) }}>
        {hasLead ? (
          <div
            className="swipe-lead-actions"
            style={{ "--swipe-lead-width": `${leadWidth}px` }}
            onClick={() => { onLead(); drag.springTo(0); }}
          >
            {lead}
          </div>
        ) : null}
        {front}
        <div className="group-swipe-actions" aria-hidden={!open}>
          <div className="group-swipe-actions-inner">
            {actions}
          </div>
        </div>
      </div>
    </div>
  );
}

function LegacySwipeRevealRow({
  open,
  width,
  onOpenChange,
  onCloseOthers,
  front,
  actions,
}) {
  const startX = useRef(0);
  const startY = useRef(0);
  const startOffset = useRef(0);
  const axisLock = useRef(null);
  const [dragOffset, setDragOffset] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const isDraggingRef = useRef(false);
  const dragOffsetRef = useRef(0);

  const setOffset = (value) => {
    dragOffsetRef.current = value;
    setDragOffset(value);
  };

  const closedX = 0;
  const openX = -width;
  const visualOffset = isDragging ? dragOffset : open ? openX : closedX;

  const onTouchStart = (e) => {
    const touch = e.touches[0];
    startX.current = touch.clientX;
    startY.current = touch.clientY;
    startOffset.current = open ? openX : closedX;
    axisLock.current = null;
    isDraggingRef.current = true;
    setIsDragging(true);
    setOffset(startOffset.current);
    onCloseOthers?.();
  };

  const onTouchMove = (e) => {
    if (!isDraggingRef.current) return;
    const touch = e.touches[0];
    const dx = touch.clientX - startX.current;
    const dy = touch.clientY - startY.current;
    if (!axisLock.current) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      axisLock.current = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      if (axisLock.current === "y") {
        isDraggingRef.current = false;
        setIsDragging(false);
        setOffset(open ? openX : closedX);
        return;
      }
    }
    if (axisLock.current !== "x") return;
    if (e.cancelable) e.preventDefault();
    const next = Math.min(closedX, Math.max(openX, startOffset.current + dx));
    setOffset(next);
  };

  const onTouchEnd = () => {
    if (!isDraggingRef.current) {
      isDraggingRef.current = false;
      setIsDragging(false);
      return;
    }
    const shouldOpen = dragOffsetRef.current < openX * 0.35;
    isDraggingRef.current = false;
    setIsDragging(false);
    onOpenChange?.(shouldOpen);
    setOffset(shouldOpen ? openX : closedX);
  };

  useEffect(() => {
    if (isDraggingRef.current) return;
    setOffset(open ? openX : closedX);
  }, [open, openX, closedX]);

  return (
    <div
      className={`group-swipe-viewport${visualOffset !== 0 ? " is-dragging" : ""}`}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchEnd}
    >
      <div
        className="group-swipe-track"
        style={{
          // At rest no 3D transform: it promoted every row to its own layer.
          transform: visualOffset !== 0 ? `translate3d(${visualOffset}px,0,0)` : "none",
          transition: isDragging ? "none" : "transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1)",
        }}
      >
        {front}
        <div
          className="group-swipe-actions"
          style={{ flex: `0 0 ${width}px`, width, minWidth: width }}
          aria-hidden={!open}
        >
          {actions}
        </div>
      </div>
    </div>
  );
}
