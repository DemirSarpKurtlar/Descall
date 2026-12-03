/**
 * Ayarlar › Gizlilik account switches, client side: "Yazıyor göstergesi" and
 * "Hata raporlarını gönder" (GET / PUT /api/privacy, backend/routes/privacy.js).
 *
 * The server enforces both (no typing relay, no stored error report). The client keeps a
 * local mirror so it stops SENDING at once and from the first moment of the next start:
 * typing:start is not emitted (App.jsx), and Sentry / /api/errors reports are not sent
 * (lib/sentry.js, utils/errorHandler.js, components/ErrorBoundary.jsx).
 * Dependency-free (lib/sentry.js sits in the first-paint entry).
 */

const TYPING_KEY = "descall:typing-indicator";
const ERRORS_KEY = "descall:error-reports";
const listeners = new Set();

function read(key) {
  try {
    return globalThis.localStorage?.getItem(key) !== "0";
  } catch {
    return true;
  }
}

function write(key, on) {
  try {
    globalThis.localStorage?.setItem(key, on ? "1" : "0");
  } catch {
    /* private mode */
  }
}

function notify() {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      /* ignore */
    }
  }
}

/** Does this account show "yazıyor" to others? (on when unknown) */
export function typingIndicatorEnabled() {
  return read(TYPING_KEY);
}

/** May this device send error reports? (on when unknown) */
export function errorReportsEnabled() {
  return read(ERRORS_KEY);
}

/** Mirror the server answer { typingIndicator?, errorReports? } locally. */
export function storePrivacyPrefs(prefs = {}) {
  let changed = false;
  if (typeof prefs.typingIndicator === "boolean" && prefs.typingIndicator !== typingIndicatorEnabled()) {
    write(TYPING_KEY, prefs.typingIndicator);
    changed = true;
  }
  if (typeof prefs.errorReports === "boolean" && prefs.errorReports !== errorReportsEnabled()) {
    write(ERRORS_KEY, prefs.errorReports);
    changed = true;
  }
  if (changed) notify();
}

export function subscribePrivacyPrefs(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Load the account's switches once after sign-in (ChatSheetsHost). Never throws. */
export async function syncPrivacyPrefs(request) {
  try {
    const get = request || (await import("../api/authedHttp")).authedRequest;
    const r = await get("/api/privacy");
    if (r && r.ready !== false) storePrivacyPrefs(r);
    return r || null;
  } catch {
    return null;
  }
}
