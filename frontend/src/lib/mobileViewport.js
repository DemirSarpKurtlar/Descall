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

/** Input types that bring up the text keyboard (iOS shows a picker or nothing for the rest). */
const TEXT_ENTRY_TYPES = new Set(["", "text", "search", "email", "url", "tel", "password", "number"]);

/**
 * A field that types text with the keyboard: textarea, contenteditable, or an input of a
 * text-entry type. Checkboxes, radios, ranges, files, buttons, colour / date pickers and
 * SELECT are not (they used to switch the iPhone bridge to "resize" mode on a tap).
 */
function isTextEntry(el) {
  if (!el || el.nodeType !== 1) return false;
  const tag = String(el.tagName || "").toUpperCase();
  if (tag === "TEXTAREA") return !el.readOnly && !el.disabled;
  if (tag === "INPUT") {
    const type = String(el.getAttribute?.("type") || el.type || "").toLowerCase();
    return TEXT_ENTRY_TYPES.has(type) && !el.readOnly && !el.disabled;
  }
  return Boolean(el.isContentEditable);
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
  nativeDetached = false,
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
    // iPhone app: the same leftover with the web view height known. The bridge
    // lays the page out again (layoutLeftShort -> {relayout: true}); until that
    // landed the fixed box still ends above the web view's bottom and the
    // capsule / tab bar sat the keyboard height up over a dark band (harness
    // "stuck" mode: 336 px). Bottom chrome moves down to the web view bottom.
    // Only where the bridge took the keyboard over from WebKit (`nativeDetached`, iPhone):
    // on iPad WebKit still shrinks and gives back the layout itself, and right after
    // willHide (inset 0) the layout is short for a moment by design.
    if (nativeDetached && nativeFull > 0 && native === 0 && fixedMeasured > 0 && nativeFull - fixedMeasured > 2) {
      drop = fixedMeasured - nativeFull;
      stale = true;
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

/**
 * iPhone app (DescallBridgeViewController + DescallKeyboardLogic.swift): WebKit
 * no longer handles the keyboard there, the bridge does, in one of two modes
 * the page asks for before the keys come up.
 *  - "overlay": the web view keeps its full frame, the glass chat composer
 *    (fixed capsule) slides up by the reported overlap on UIKit's timing.
 *  - "resize": the web view's frame ends at the keyboard top; every sheet and
 *    form fits without knowing about the keyboard.
 * `inFixedComposer` = the field sits in a position:fixed .composer-container.
 * null = this touch / focus says nothing (not a text field): keep the mode.
 */
function keyboardModeFor({ isTextField = false, inFixedComposer = false } = {}) {
  if (inFixedComposer) return "overlay";
  if (isTextField) return "resize";
  return null;
}

/**
 * Closed keyboard, but the fixed box (layout viewport) still ends above the web
 * view's bottom: a WebKit build kept a keyboard-short layout. Content past it
 * is not painted (the dark block of the owner's screenshots), no CSS can fill
 * it; the bridge lays the page out again (`{relayout: true}`).
 */
function layoutLeftShort({ native = false, open = false, fixedBottom = 0, viewHeight = 0 } = {}) {
  if (!native || open) return false;
  const fixed = Math.round(Number(fixedBottom) || 0);
  const view = Math.round(Number(viewHeight) || 0);
  return fixed > 0 && view > 0 && fixed < view - 2;
}

/**
 * iPhone app: the composer / attach sheet slide on `bottom` (kb-native) so they
 * ride with UIKit's keys. That slide is only right when the keyboard moved.
 * When --kb-gap changes because the layout under the fixed box moved (a WebKit
 * build that still shrinks the layout viewport after the native report, or
 * gives it back), the capsule must land in the same frame: animating that
 * change ran the capsule up from where the double lift put it (the keyboard
 * taken off twice for one frame, then eased back: 223-332 px overshoot in the
 * ios26 harness mode). true = switch the transition off for this change.
 */
function snapGapChange({ native = false, prevInset = 0, inset = 0, prevGap = 0, gap = 0 } = {}) {
  if (!native) return false;
  const a = Math.round(Number(prevGap) || 0);
  const b = Math.round(Number(gap) || 0);
  if (Math.abs(a - b) < 1) return false;
  return Math.round(Number(prevInset) || 0) === Math.round(Number(inset) || 0);
}

/** How long after a native report the page keeps re-measuring every frame
 *  (the frame / layout settles during and right after UIKit's slide). */
function nativeSettleMs(animMs) {
  const ms = Math.round(Number(animMs) || 0);
  return Math.min(900, Math.max(250, ms) + 300);
}

/**
 * iPhone app, "resize" mode: the bridge took WebKit's keyboard handling away, and with it
 * WebKit's scroll-the-focused-field-into-view. The web view's frame now ends on the keys,
 * so a field low on a long form (Settings, server settings, a tall sheet) sat under the new
 * bottom edge. How far its scroll container has to scroll (positive = down) so the field is
 * inside [areaTop + margin, areaBottom - margin]; 0 when it already is. A field taller than
 * the area keeps its top in view.
 */
function revealScrollDelta({ fieldTop = 0, fieldBottom = 0, areaTop = 0, areaBottom = 0, margin = 12 } = {}) {
  const ft = Number(fieldTop) || 0;
  const fb = Number(fieldBottom) || 0;
  const top = (Number(areaTop) || 0) + margin;
  const bottom = (Number(areaBottom) || 0) - margin;
  if (bottom <= top || fb <= ft) return 0;
  if (ft < top) return Math.round(ft - top);
  if (fb > bottom) return Math.round(Math.min(fb - bottom, ft - top));
  return 0;
}

/**
 * The web view height Swift last reported, only while the page still has the width it had
 * then. Rotating with the keys down sends no keyboard report, so the portrait height (932)
 * outlived the turn to landscape (430 tall) and the closed-keyboard drop pushed the tab bar /
 * capsule 502 px below the screen. A report taken at another width is unknown (0) until the
 * bridge sends the new one (viewDidLayoutSubviews).
 */
function nativeHeightForWidth({ viewHeight = 0, reportedWidth = 0, width = 0 } = {}) {
  const h = Math.max(0, Math.round(Number(viewHeight) || 0));
  const rw = Math.round(Number(reportedWidth) || 0);
  const w = Math.round(Number(width) || 0);
  if (!h) return 0;
  if (rw > 0 && w > 0 && Math.abs(rw - w) > 1) return 0;
  return h;
}

export { isTextEditing, isTextEntry, nativeHeightForWidth, KB_REAL, LIFT_MAX, keyboardModeFor, layoutLeftShort, nativeSettleMs, revealScrollDelta, snapGapChange };
