import { useLayoutEffect, useRef } from "react";
import { positionContextMenu } from "../lib/contextMenuPlacement";
import { popIn } from "../lib/listMotion";

/**
 * Keep a `position: fixed` context menu at its anchor ({x, y, rect?} from
 * contextMenuAnchor) and inside the window. Places it before paint, and again when the
 * menu changes size (a submenu opens, a page switches) or the window is resized.
 * `deps` re-run the placement (e.g. a submenu flag). Do not also set left/top in JSX.
 * `pop` (motion phase 3): the menu opens with a short scale + fade from the corner
 * nearest its anchor, once per opening (a re-placement never replays it).
 */
export default function useContextMenuPlacement(ref, anchor, { enabled = true, margin, setOrigin = false, pop = false, deps = [] } = {}) {
  const poppedRef = useRef(null);
  const ax = anchor?.x;
  const ay = anchor?.y;
  const rect = anchor?.rect || null;
  const rl = rect?.left;
  const rt = rect?.top;
  const rb = rect?.bottom;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!enabled || !el || ax == null || ay == null || typeof window === "undefined") {
      poppedRef.current = null;
      return undefined;
    }
    const at = { x: ax, y: ay, rect: rect ? { left: rl, top: rt, bottom: rb } : null };
    const place = () => positionContextMenu(el, at, { margin, setOrigin });
    const placed = place();
    const prev = poppedRef.current;
    if (pop && (!prev || prev.el !== el || prev.x !== ax || prev.y !== ay)) {
      poppedRef.current = { el, x: ax, y: ay };
      popIn(el, { origin: placed?.origin });
    }
    window.addEventListener("resize", place);
    let ro = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => place());
      // Children too: a submenu that grows inside a capped box does not resize the box.
      ro.observe(el);
      for (const child of el.children) ro.observe(child);
    }
    return () => {
      window.removeEventListener("resize", place);
      ro?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, ax, ay, rl, rt, rb, margin, setOrigin, ...deps]);
}
