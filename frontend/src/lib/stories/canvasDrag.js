/**
 * Story composer: pointer bookkeeping for anything placed on the canvas by
 * { x, y, scale, rotation } (the photo caption, the text of a text story). Pure (no React, no
 * DOM beyond the event fields), so canvasDrag.selftest.mjs can drive it with fake events.
 *
 *   one pointer   drag = move (moveCaption, clamped inside the canvas)
 *   two pointers  pinch = scale + rotate (pinchCaption)
 *   a press that never travels more than TAP_SLOP px = tap (opts.onTap)
 *
 * Every pointer leaves the bookkeeping on pointerup, pointercancel and lostpointercapture, so
 * a pointerup the page never saw (released outside the window, a system gesture, a capture
 * lost to another element) can not leave a ghost pointer behind that turns the next one-finger
 * drag into a pinch. A mouse is one pointer: a new mouse press always starts clean.
 *
 * opts (read live on every event, the hook refreshes them each render):
 *   get() -> current placement, onChange(next | updater), rect() -> canvas box, onTap(e)?
 */
import { moveCaption, pinchCaption } from "./composerModel.js";

export const TAP_SLOP = 5;

export function createCanvasDrag(initial = {}) {
  const pointers = new Map();
  let start = null;
  const api = {
    opts: { get: () => null, onChange: () => {}, rect: () => ({ width: 1, height: 1 }), onTap: null, ...initial },
  };
  const pt = (e) => ({ x: e.clientX, y: e.clientY });

  api.down = (e) => {
    if (e.pointerType === "mouse") pointers.clear();
    try {
      e.currentTarget?.setPointerCapture?.(e.pointerId);
    } catch {
      /* the pointer is already gone */
    }
    pointers.set(e.pointerId, pt(e));
    const pts = [...pointers.values()];
    start = {
      cap: api.opts.get(),
      pts: pts.map((p) => ({ ...p })),
      last: pt(e),
      down: pt(e),
      mode: pts.length >= 2 ? "pinch" : "move",
      moved: pts.length >= 2,
    };
  };

  api.move = (e) => {
    if (!pointers.has(e.pointerId) || !start) return;
    pointers.set(e.pointerId, pt(e));
    const st = start;
    const pts = [...pointers.values()];
    if (!st.moved && Math.hypot(e.clientX - st.down.x, e.clientY - st.down.y) > TAP_SLOP) st.moved = true;
    if (st.mode === "pinch" && pts.length >= 2 && st.pts.length >= 2) {
      const [a0, b0] = st.pts;
      api.opts.onChange(pinchCaption(st.cap, a0, b0, pts[0], pts[1]));
    } else if (st.mode === "move") {
      const r = api.opts.rect() || { width: 1, height: 1 };
      const dx = e.clientX - st.last.x;
      const dy = e.clientY - st.last.y;
      st.last = pt(e);
      api.opts.onChange((prev) => moveCaption(prev, dx, dy, r.width, r.height));
    }
  };

  const release = (e, tap) => {
    if (!pointers.has(e.pointerId)) return;
    const st = start;
    const wasTap = tap && st && !st.moved && pointers.size === 1;
    pointers.delete(e.pointerId);
    if (!pointers.size) start = null;
    else if (st) {
      // One finger left: keep moving from where it is.
      const [p] = [...pointers.values()];
      start = { cap: api.opts.get(), pts: [{ ...p }], last: { ...p }, down: { ...p }, mode: "move", moved: true };
    }
    if (wasTap) api.opts.onTap?.(e);
  };
  api.up = (e) => release(e, true);
  api.cancel = (e) => release(e, false);
  /**
   * lostpointercapture: only the capturing element's own loss ends the gesture. A touch starts
   * implicitly captured to the element under the finger (often a child: the text, a span), and
   * setPointerCapture on the box moves it, which fires lostpointercapture on that child; the
   * event bubbles to the box and must not cancel the drag that is just starting.
   */
  api.lost = (e) => {
    if (e && e.target && e.currentTarget && e.target !== e.currentTarget) return;
    release(e, false);
  };

  /** For tests: how many pointers are tracked and what the gesture is. */
  api.state = () => ({ pointers: pointers.size, mode: start ? start.mode : null });
  return api;
}
