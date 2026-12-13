/**
 * The viewport meta content for this page (mirrors the inline script after the
 * viewport meta in index.html, which runs before the first layout).
 *
 * iPhone / iPad browsers drop interactive-widget=resizes-content: with it iOS 26
 * WebKit shrinks the layout viewport for the keyboard and can leave it short
 * after the keyboard closes (WebKit 301857), so fixed bars (the chat composer,
 * the tab bar) stayed at the keyboard-open height over a dark block (owner
 * report, Dec 2026, Safari DM chat). The iOS app keeps it: on iPhone WebKit
 * no longer hears about the keyboard at all (DescallKeyboardLogic.swift, the
 * bridge moves the page), so it has nothing to resize; iPad keeps WebKit's
 * handling and the Swift relayout after the keyboard. Android keeps it.
 */
export function isIosBrowser({ userAgent = "", maxTouchPoints = 0, nativeApp = false } = {}) {
  if (nativeApp) return false;
  const ua = String(userAgent || "");
  return /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && (Number(maxTouchPoints) || 0) > 1);
}

export function viewportContentFor(content, env = {}) {
  const value = String(content || "");
  if (!isIosBrowser(env)) return value;
  return value.replace(/,\s*interactive-widget=[a-z-]+/i, "");
}
