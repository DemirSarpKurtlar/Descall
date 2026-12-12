/**
 * Desktop session token isolation, page side (docs/desktop/token-isolation.md).
 *
 * In the Electron app electronAPI.secureToken.get() answers an opaque handle
 * ("dsh1.<43 base64url>", "dsh1a." for an admin-token session) instead of the JWT. Every
 * `Authorization: Bearer ${getToken()}` keeps working: main swaps the token in on requests
 * to the API origins only. Sockets cannot send a header on a WebSocket, so they carry the
 * handle in the query (dh=) and main adds the header to their handshake requests.
 *
 * Same shape as electron/tokenHandle.cjs and backend/lib/desktopTokenHandle.js
 * (electron/tokenHandle.selftest.mjs compares them). Web, Android, iOS and the Tauri app
 * never see a handle: getToken() is the raw token there and nothing here changes anything.
 */

export const TOKEN_HANDLE_RE = /^dsh1a?\.[A-Za-z0-9_-]{43}$/;
export const ADMIN_HANDLE_PREFIX = "dsh1a.";
/** requireAuth answers this when a handle reached the server (main's hook did not run). */
export const UNRESOLVED_HANDLE_CODE = "DESKTOP_HANDLE_UNRESOLVED";

export function isTokenHandle(value) {
  return typeof value === "string" && TOKEN_HANDLE_RE.test(value);
}

/** Extra socket.io-client options for a handle session; {} otherwise. */
export function socketHandleOptions(token) {
  if (!isTokenHandle(token)) return {};
  return { query: { dh: token } };
}

export function isUnresolvedHandleError(err) {
  return Boolean(err) && (err.code === UNRESOLVED_HANDLE_CODE || err?.body?.code === UNRESOLVED_HANDLE_CODE);
}

/**
 * Ask main to switch this app version back to raw tokens. True only when main agreed (its
 * request hook never resolved a request this run); the caller then reloads the page.
 */
export function reportUnresolvedHandle(win = typeof window !== "undefined" ? window : null) {
  try {
    const fn = win?.electronAPI?.secureToken?.reportUnresolved;
    return typeof fn === "function" ? fn() === true : false;
  } catch {
    return false;
  }
}
