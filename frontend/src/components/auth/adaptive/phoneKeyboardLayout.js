import { mobileViewportBox } from "../../../lib/mobileViewport.js";

/** Visible height under which the keyboard layout drops the sign-in buttons (iPhone SE, mini). */
export const KB_TIGHT_PX = 460;
/** A layout or visual viewport this much shorter than at rest is a keyboard (Android resizes). */
export const KB_SHRINK_PX = 150;

/**
 * Where the phone page goes while a field has the keyboard up, from the viewport numbers
 * (pure, see adaptiveAuthKeyboard.selftest.mjs). Same geometry as the chat composer
 * (lib/mobileViewport.js): iOS 26 shrinks the layout viewport itself (resizes-content), older
 * iOS overlays a full-height layout and the Swift bridge reports the overlap, Android
 * resizes. Returns { open, height, top, tight }: the page is fixed to that visible box.
 */
export function phoneKeyboardLayout({ editing, innerHeight, vvHeight, offsetTop = 0, nativeInset = 0, nativeViewHeight = 0, rest = {} }) {
  const layoutH = Math.max(0, Math.round(Number(innerHeight) || 0));
  const visibleH = Math.max(0, Math.round(Number(vvHeight) || layoutH));
  const box = mobileViewportBox({
    innerHeight: layoutH,
    vvHeight: visibleH,
    offsetTop,
    editing,
    nativeInset,
    fixedBottom: layoutH,
    restHeight: rest.h || 0,
    fullHeight: nativeViewHeight || rest.layout || 0,
  });
  const shrunk = Math.max((rest.layout || 0) - layoutH, (rest.h || 0) - visibleH) > KB_SHRINK_PX;
  const open = Boolean(editing) && (box.open || shrunk);
  if (!open) return { open: false, height: 0, top: 0, tight: false };
  const height = box.open ? box.height : visibleH;
  const top = box.open ? box.top : Math.max(0, Math.round(Number(offsetTop) || 0));
  return { open: true, height, top, tight: height < KB_TIGHT_PX };
}
