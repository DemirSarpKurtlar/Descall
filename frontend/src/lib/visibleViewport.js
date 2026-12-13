/**
 * The part of the window the user can see right now, in the coordinates of
 * position: fixed overlays (layout viewport). Pure, so node selftests run it.
 *
 * Long-press menus (message lift, hub LiftMenu, conversation row menus) used
 * `window.innerHeight`, or only the visual viewport, as the bottom edge. In the
 * iPhone app WKWebView often keeps a full-height layout and visual viewport
 * while the keyboard is up (only Swift's overlap, window.__descallNativeKeyboard,
 * says where the keys are), so a menu below the pressed bubble was drawn behind
 * the keyboard. iOS 26 shrinks the layout viewport instead: then the overlap is
 * already outside it and must not be taken off a second time.
 *
 *   innerHeight       layout viewport height
 *   vvHeight          visual viewport height (0 / missing = innerHeight)
 *   vvOffsetTop       visual viewport offset (iOS pans to the focused field)
 *   nativeInset       keyboard overlap of the web view from Swift (0 = none)
 *   nativeViewHeight  height of the web view from Swift (0 = unknown)
 *
 * The keyboard covers the bottom `nativeInset` px of the web view, which is
 * also the bottom of what the visual viewport shows, so the visible bottom is
 * min(visual viewport bottom, top + webViewHeight - inset). Never both.
 */
export function visibleArea({ innerHeight, vvHeight = 0, vvOffsetTop = 0, nativeInset = 0, nativeViewHeight = 0 } = {}) {
  const layoutH = Math.max(0, Number(innerHeight) || 0);
  const vh = Number(vvHeight) > 0 ? Number(vvHeight) : layoutH;
  const top = Math.max(0, Number(vvOffsetTop) || 0);
  let bottom = top + vh;
  const inset = Math.max(0, Number(nativeInset) || 0);
  const keyboard = inset > 0;
  if (keyboard) {
    // Swift measures against the web view frame; before the first report with
    // a height, the visual viewport (or layout) height stands in for it.
    const frame = Number(nativeViewHeight) > 0 ? Number(nativeViewHeight) : Math.max(vh, layoutH);
    bottom = Math.min(bottom, top + frame - inset);
  }
  // A visual viewport that shrank by more than a toolbar is a keyboard too
  // (browsers, and the app with resizes-content).
  const shrunk = layoutH > 0 && Number(vvHeight) > 0 && layoutH - (top + Number(vvHeight)) > 120;
  bottom = Math.max(top + 1, Math.round(bottom));
  return { top: Math.round(top), bottom, height: bottom - Math.round(top), keyboard: keyboard || shrunk };
}

/**
 * Space to keep from the bottom edge: the home indicator when the area ends at
 * the bottom of the screen, a small gap when it ends on the keyboard.
 */
export function bottomClearance(area, homeIndicator = 34) {
  return area?.keyboard ? 8 : homeIndicator;
}
