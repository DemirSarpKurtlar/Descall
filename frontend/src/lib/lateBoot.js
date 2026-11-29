/**
 * Work that can wait until after first paint, in its own chunk so the marketing first-paint
 * bundle stays inside its budget: the desktop app's smooth Ctrl + wheel zoom, and reporting of
 * uncaught errors to admin > Error logs (after 3 s on the web; at once in the desktop apps,
 * which have no marketing first paint to protect and whose page can die within those seconds).
 */
import { isDesktopShell } from "./desktopShell.js";

export const WEB_REPORTING_DELAY_MS = 3000;

/** Delay before uncaught-error reporting starts: none in the desktop shells. */
export function reportingDelayMs(win = typeof window !== "undefined" ? window : undefined) {
  return win && isDesktopShell(win) ? 0 : WEB_REPORTING_DELAY_MS;
}

export function lateBoot() {
  if (window.electronAPI?.zoom) {
    import("./smoothZoom.js").then((m) => m.installSmoothZoom()).catch(() => {});
  }
  window.setTimeout(() => {
    import("../utils/errorHandler.js").then((m) => m.installGlobalErrorReporting()).catch(() => {});
  }, reportingDelayMs(window));
}
