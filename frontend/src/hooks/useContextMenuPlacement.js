import { useLayoutEffect } from "react";
import { positionContextMenu } from "../lib/contextMenuPlacement";

/**
 * Keep a `position: fixed` context menu at its anchor ({x, y, rect?} from
 * contextMenuAnchor) and inside the window. Places it before paint, and again when the
 * menu changes size (a submenu opens, a page switches) or the window is resized.
 * `deps` re-run the placement (e.g. a submenu flag). Do not also set left/top in JSX.
 */
export default function useContextMenuPlacement(ref, anchor, { enabled = true, margin, setOrigin = false, deps = [] } = {}) {
  const ax = anchor?.x;
  const ay = anchor?.y;
  const rect = anchor?.rect || null;
  const rl = rect?.left;
  const rt = rect?.top;
  const rb = rect?.bottom;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!enabled || !el || ax == null || ay == null || typeof window === "undefined") return undefined;
    const at = { x: ax, y: ay, rect: rect ? { left: rl, top: rt, bottom: rb } : null };
    const place = () => positionContextMenu(el, at, { margin, setOrigin });
    place();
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
