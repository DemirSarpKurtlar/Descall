/**
 * Desktop session token isolation, server side (docs/desktop/token-isolation.md).
 *
 * The Electron app's pages hold an opaque handle ("dsh1.<43 base64url>", "dsh1a." for an
 * admin-token session) instead of the JWT; main swaps the real token into the
 * Authorization header on requests to the API. A handle is never a credential here:
 *  - socketAuth: auth.token that is a handle is replaced by the handshake's Authorization
 *    bearer (main adds it to the WebSocket upgrade / the polling requests), so everything
 *    after that sees the real token exactly as before;
 *  - requireAuth: a handle bearer means main's hook did not run; answer
 *    DESKTOP_HANDLE_UNRESOLVED so the app can switch to raw tokens instead of signing out.
 * Same shape as electron/tokenHandle.cjs and src/lib/desktopTokenHandle.js.
 */

const HANDLE_RE = /^dsh1a?\.[A-Za-z0-9_-]{43}$/;
const UNRESOLVED_CODE = "DESKTOP_HANDLE_UNRESOLVED";
const UNRESOLVED_SOCKET_MESSAGE = "Desktop session handle was not resolved.";

function isDesktopHandle(value) {
  return typeof value === "string" && HANDLE_RE.test(value);
}

function headerBearer(headers) {
  const raw = String((headers && (headers.authorization || headers.Authorization)) || "");
  const m = /^Bearer\s+(\S+)\s*$/i.exec(raw);
  return m ? m[1] : null;
}

/**
 * Swap a handle in socket.handshake.auth.token for the handshake bearer. Returns
 * { ok: true } (nothing to do, or swapped) or { ok: false, message }.
 */
function resolveSocketHandle(socket) {
  const auth = socket?.handshake?.auth;
  if (!auth || !isDesktopHandle(auth.token)) return { ok: true, swapped: false };
  const bearer = headerBearer(socket.handshake.headers);
  if (!bearer || isDesktopHandle(bearer)) return { ok: false, message: UNRESOLVED_SOCKET_MESSAGE };
  socket.handshake.auth = { ...auth, token: bearer };
  return { ok: true, swapped: true };
}

module.exports = { HANDLE_RE, UNRESOLVED_CODE, UNRESOLVED_SOCKET_MESSAGE, isDesktopHandle, headerBearer, resolveSocketHandle };
