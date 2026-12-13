/**
 * Where the iPhone / iPad long-press menu (servers hub LiftMenu) goes next to the lifted row.
 * Pure, so node selftests can check it.
 *
 * Never under the status bar / Dynamic Island or the home indicator (safeTop / safeBottom),
 * never over the lifted row: below it when it fits, else above it, else in the larger of the
 * two gaps with its own scroll (maxH). Only when both gaps are tiny does it use the whole
 * safe height.
 *
 * rect = the pressed row ({ x, y, width, height }), W / H = window size, h = the menu's full
 * height, insetTop / insetBottom = safe area insets in px.
 */
export const LIFT_GAP = 10;
export const EDGE = 12;
export const MENU_W = 270;
const MIN_SCROLL_H = 220;

export function liftMenuPlacement({ rect, W, H, h, insetTop = 0, insetBottom = 0 }) {
  const top0 = Math.max(EDGE, insetTop + 8);
  const bottom0 = H - Math.max(EDGE, insetBottom + 8);
  const left = Math.max(EDGE, Math.min(rect.x + 4, W - MENU_W));
  const belowTop = rect.y + rect.height + LIFT_GAP;
  const below = bottom0 - belowTop;
  const above = rect.y - LIFT_GAP - top0;
  if (h <= below) return { left, top: belowTop, origin: "top left", maxH: null };
  if (h <= above) return { left, top: rect.y - LIFT_GAP - h, origin: "bottom left", maxH: null };
  if (Math.max(below, above) >= MIN_SCROLL_H) {
    if (below >= above) return { left, top: belowTop, origin: "top left", maxH: below };
    return { left, top: top0, origin: "bottom left", maxH: above };
  }
  const full = bottom0 - top0;
  return { left, top: top0, origin: "top left", maxH: Math.min(h, full) };
}

let probe = null;
/** Safe area insets in px (0 in a browser without notch). */
export function safeInsets() {
  if (typeof document === "undefined" || !document.body) return { top: 0, bottom: 0 };
  if (!probe || !probe.isConnected) {
    probe = document.createElement("div");
    probe.setAttribute("aria-hidden", "true");
    probe.style.cssText = "position:fixed;left:0;top:0;width:0;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)";
    document.body.appendChild(probe);
  }
  const cs = getComputedStyle(probe);
  return { top: parseFloat(cs.paddingTop) || 0, bottom: parseFloat(cs.paddingBottom) || 0 };
}
