import { isDesktopShell } from "./desktopShell.js";
/**
 * Google Identity Services only runs on an http(s) origin that is registered
 * in the Google client. The packaged Electron app is descall:// (and iOS uses
 * Sign in with Apple), so the button is omitted instead of showing a failed
 * script load. The iPhone app signs in with Google through Safari instead
 * (isGoogleAppHandoffOffered, lib/googleAppHandoff.js).
 */
export function isGoogleSignInOffered(win) {
  const w = win !== undefined ? win : (typeof window !== "undefined" ? window : null);
  if (!w) return true;
  if (isDesktopShell(w)) return false;
  try {
    const cap = w.Capacitor;
    if (
      cap &&
      typeof cap.isNativePlatform === "function" &&
      cap.isNativePlatform() &&
      typeof cap.getPlatform === "function" &&
      cap.getPlatform() === "ios"
    ) {
      return false;
    }
  } catch {
    /* no native bridge */
  }
  return true;
}

/**
 * iPhone app (Dec 2026): "Google ile devam et" runs on descall.com in an
 * ASWebAuthenticationSession (lib/googleAppHandoff.js). Only builds that ship the
 * DescallGoogleSignIn plugin offer it.
 */
export function isGoogleAppHandoffOffered(win) {
  const w = win !== undefined ? win : (typeof window !== "undefined" ? window : null);
  try {
    const cap = w?.Capacitor;
    if (!cap || typeof cap.isNativePlatform !== "function" || !cap.isNativePlatform()) return false;
    if (typeof cap.getPlatform !== "function" || cap.getPlatform() !== "ios") return false;
    return typeof cap.isPluginAvailable === "function" && Boolean(cap.isPluginAvailable("DescallGoogleSignIn"));
  } catch {
    return false;
  }
}

/** A sign-in screen shows "Google ile devam et": GIS on the web, the Safari handoff on iPhone. */
export function isGoogleSignInButtonOffered(win) {
  return isGoogleSignInOffered(win) || isGoogleAppHandoffOffered(win);
}
