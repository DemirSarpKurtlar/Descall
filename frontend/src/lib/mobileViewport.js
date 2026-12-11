/** While typing, a smaller lift is already the keyboard (composer follows it). */
const GAP_EDITING = 50;
/** iOS pans the visual viewport instead of shrinking it. */
const PAN_EDITING = 24;
/**
 * The tab bar only goes away for a real software keyboard: a field is focused
 * AND the visual viewport shrank by more than this. Safari 26's expanded
 * floating toolbar alone is ~145pt (address row + buttons + home indicator),
 * hardware-keyboard shortcut bars ~55-75pt, real keyboards 260pt and up.
 */
const KB_REAL = 150;
/** A fixed box running past the visual viewport by more than this is stale
 *  keyboard residue (iOS 26 leaves it after dismiss), not a toolbar. */
const LIFT_MAX = 200;

function isTextEditing(active) {
  if (!active || active === document?.body || active === document?.documentElement) return false;
  const tag = String(active.tagName || "").toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return Boolean(active.isContentEditable);
}

/**
 * Where the mobile shell should sit, and whether the tab bar may hide.
 *
 * Fail-safe: nothing is "open" unless a text field is focused (web) or the
 * native keyboard plugin reports an inset (iOS app). No viewport geometry on
 * its own (Safari toolbars, stale visual viewports) can hide the tab bar.
 *
 * While typing, follow the visual viewport so the composer stays above the
 * keyboard. After dismiss, ignore a leftover pan and use the full layout
 * height, iOS otherwise leaves the page shifted down on a black band.
 */
export function mobileViewportBox({
  innerHeight,
  vvHeight,
  offsetTop = 0,
  offsetLeft = 0,
  editing = false,
  nativeInset = 0,
  fixedBottom = 0,
  restHeight = 0,
  fullHeight = 0,
  nativeFullHeight = 0,
  staleFloor = null,
} = {}) {
  const layoutH = Math.max(0, Math.round(Number(innerHeight) || 0));
  // Bottom edge of the box fixed elements are laid out in (measured). iOS can
  // report an innerHeight that already shrank with the keyboard, or one that
  // differs from that box by the toolbar. Fixed things lift from this bottom.
  const fixedMeasured = Math.max(0, Math.round(Number(fixedBottom) || 0));
  const fixedH = editing || Number(nativeInset) > 0 ? fixedMeasured : 0;
  const refH = fixedH > 0 ? fixedH : layoutH;
  const visibleH = Math.max(0, Math.round(Number(vvHeight) || layoutH));
  const top = Math.max(0, Math.round(Number(offsetTop) || 0));
  const left = Math.max(0, Math.round(Number(offsetLeft) || 0));
  const gap = Math.max(0, refH - visibleH - top);
  // UIKit overlap when WKWebView does not shrink for the keyboard. Already
  // included in `gap` when the visual viewport did shrink, never add both.
  const native = Math.max(0, Math.round(Number(nativeInset) || 0));
  // The native overlap is measured against the WKWebView's frame, which never
  // shrinks. With interactive-widget=resizes-content (index.html) iOS 26
  // WebKit shrinks the layout viewport itself: innerHeight, the visual
  // viewport and the fixed box all end at the keyboard top, so `gap` is 0 and
  // the full overlap was taken off a second time (composer floating mid
  // screen, an empty band the size of the keyboard under it, the list pushed
  // up behind the header). Only the part of the overlap that is still inside
  // the layout counts. `fullHeight` is the web view's height (native) or the
  // tallest resting layout seen at this width.
  const full = Math.max(0, Math.round(Number(fullHeight) || 0));
  const layoutShrink = full > 0 ? Math.max(0, full - refH) : 0;
  const nativeInLayout = Math.max(0, native - layoutShrink);
  const covered = Math.max(gap, nativeInLayout);
  // Keyboard size against the tallest resting visual viewport (same width):
  // browser toolbars are in both numbers and cancel out.
  const rest = Math.max(0, Math.round(Number(restHeight) || 0));
  const shrink = rest > 0 ? Math.max(0, rest - visibleH) : gap;
  const nativeKb = native >= GAP_EDITING;
  const open = nativeKb || (editing && (covered >= GAP_EDITING || top >= PAN_EDITING));
  const hideBar = nativeKb || (editing && Math.min(shrink, covered + top) > KB_REAL);

  if (!open) {
    // iOS app: the web view's own height (from Swift) is the floor. Some iOS 26
    // builds leave innerHeight and the visual viewport at the keyboard-open
    // height after dismiss (WebKit 301857); the shell stayed short with an
    // empty dark block under it (owner report, Dec 2026, Ajan screen).
    const nativeFull = Math.max(0, Math.round(Number(nativeFullHeight) || 0));
    const baseHeight = Math.max(visibleH, layoutH, nativeFull);
    // Where fixed elements actually land vs. what the user sees: Safari 26
    // can lay the fixed box out under its floating toolbar. Fixed bottom
    // chrome (the tab bar) lifts by that strip so it is never behind Safari.
    const strip = fixedMeasured > 0 ? fixedMeasured - (visibleH + top) : 0;
    let lift = strip > 0 && strip <= LIFT_MAX ? strip : 0;
    // Browsers (no Swift relayout): iOS 26/27 WebKit can keep the keyboard-open
    // viewport after the keyboard closes (FB19889436, WebKit 301857). The fixed
    // layer, innerHeight and often the visual viewport stay keyboard-short;
    // the shell and the composer sat at the keyboard-open height over a dark
    // block (owner report, Dec 2026, Safari DM chat). `staleFloor` is what the
    // page measured at rest before the keyboard (useMobileKeyboard): a drop
    // of more than a toolbar (KB_REAL) since then is that leftover, never a
    // Safari toolbar change. The shell keeps the resting height and bottom
    // chrome moves down by `drop` (negative, added to --g-bar-bottom) to where
    // it sat before the keyboard.
    let height = baseHeight;
    let drop = 0;
    let stale = false;
    if (staleFloor && !nativeFull) {
      const floorH = Math.max(0, Math.round(Number(staleFloor.height) || 0));
      const floorFixed = Math.max(0, Math.round(Number(staleFloor.fixedBottom) || 0));
      if (floorH - height > KB_REAL) {
        height = floorH;
        stale = true;
      }
      if (floorFixed > 0 && fixedMeasured > 0 && floorFixed - fixedMeasured > KB_REAL) {
        drop = fixedMeasured - floorFixed;
        lift = Math.max(0, Math.round(Number(staleFloor.lift) || 0));
        stale = true;
      }
    }
    return { open: false, hideBar: false, top: 0, left: 0, height, kb: 0, gap: 0, lift, drop, stale };
  }

  const extra = Math.max(0, nativeInLayout - gap);
  const base = Math.min(visibleH > 0 ? visibleH : refH, Math.max(160, refH - top));
  const height = Math.max(160, base - extra);
  return {
    open: true,
    hideBar,
    top,
    left,
    height,
    kb: Math.max(covered, top),
    // Lift from the fixed-box bottom. A pan (offsetTop) is not added again.
    gap: covered,
    lift: 0,
    drop: 0,
    stale: false,
  };
}

export { isTextEditing, KB_REAL, LIFT_MAX };
