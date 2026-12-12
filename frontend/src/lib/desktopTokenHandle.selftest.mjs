// Desktop token isolation, page side (docs/desktop/token-isolation.md).
// Run from frontend/: node src/lib/desktopTokenHandle.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  isTokenHandle,
  socketHandleOptions,
  isUnresolvedHandleError,
  reportUnresolvedHandle,
  UNRESOLVED_HANDLE_CODE,
} from "./desktopTokenHandle.js";
import { isTokenSession } from "../components/admin/tokens/tokenModel.js";

const HANDLE = `dsh1.${"x".repeat(43)}`;
const ADMIN_HANDLE = `dsh1a.${"Y".repeat(43)}`;
const JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1In0.c2ln";

assert.ok(isTokenHandle(HANDLE) && isTokenHandle(ADMIN_HANDLE));
assert.equal(isTokenHandle(JWT), false);

// Sockets: only a handle adds the dh query; raw tokens (web, iOS, Android, Tauri) unchanged.
assert.deepEqual(socketHandleOptions(HANDLE), { query: { dh: HANDLE } });
assert.deepEqual(socketHandleOptions(JWT), {});
assert.deepEqual(socketHandleOptions(null), {});

// Boot fallback: only the distinct server code, from either error shape.
assert.equal(isUnresolvedHandleError({ status: 401, code: UNRESOLVED_HANDLE_CODE }), true);
assert.equal(isUnresolvedHandleError({ status: 401, body: { code: UNRESOLVED_HANDLE_CODE } }), true);
assert.equal(isUnresolvedHandleError({ status: 401, code: null }), false);
assert.equal(isUnresolvedHandleError(null), false);

// reportUnresolved is true only when main says so; any other bridge = false (no reload loop).
assert.equal(reportUnresolvedHandle({ electronAPI: { secureToken: { reportUnresolved: () => true } } }), true);
assert.equal(reportUnresolvedHandle({ electronAPI: { secureToken: { reportUnresolved: () => false } } }), false);
assert.equal(reportUnresolvedHandle({ electronAPI: { secureToken: { reportUnresolved: () => "true" } } }), false);
assert.equal(reportUnresolvedHandle({ electronAPI: { secureToken: { reportUnresolved: () => { throw new Error("x"); } } } }), false);
assert.equal(reportUnresolvedHandle({ electronAPI: { secureToken: {} } }), false);
assert.equal(reportUnresolvedHandle({}), false);
assert.equal(reportUnresolvedHandle(null), false);

// The admin "Admin Token session" banner still recognises such a session on desktop.
assert.equal(isTokenSession(ADMIN_HANDLE), true);
assert.equal(isTokenSession(HANDLE), false);
assert.equal(isTokenSession("dsk_admin_abc"), true);

// Wiring: the edge hub is skipped for handle sessions (its subprotocol cannot be rewritten),
// the boot check falls back before signing out, RUM never sends a handle.
const socketJs = readFileSync(new URL("../socket.js", import.meta.url), "utf8");
assert.match(socketJs, /options\.edgeUrl && !isTokenHandle\(token\)/);
const app = readFileSync(new URL("../App.jsx", import.meta.url), "utf8");
const boot = app.indexOf("isUnresolvedHandleError(result.error) && reportUnresolvedHandle()");
assert.ok(boot > 0, "boot check handles the unresolved code");
assert.ok(boot < app.indexOf("clearToken();", boot), "before the sign-out");
const rum = readFileSync(new URL("./perf/rum.js", import.meta.url), "utf8");
assert.match(rum, /isTokenHandle/);

console.log("desktopTokenHandle.selftest: ok");
