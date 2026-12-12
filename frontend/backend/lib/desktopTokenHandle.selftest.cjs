"use strict";

// Desktop token isolation, server side (docs/desktop/token-isolation.md).
// Run from frontend/: node backend/lib/desktopTokenHandle.selftest.cjs

process.env.SUPABASE_URL = process.env.SUPABASE_URL || "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "placeholder";
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret-test-secret-test-secret-xx";

const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const H = require("./desktopTokenHandle");

const HANDLE = `dsh1.${"A".repeat(43)}`;
const ADMIN_HANDLE = `dsh1a.${"b".repeat(43)}`;
const JWT = jwt.sign({ sub: "user-1", username: "ada", sid: "sid-1" }, process.env.JWT_SECRET);

// Shape.
assert.ok(H.isDesktopHandle(HANDLE) && H.isDesktopHandle(ADMIN_HANDLE));
for (const v of [JWT, "dsk_admin_x", "", null, `${HANDLE}=`, `dsh1.${"A".repeat(42)}`]) assert.equal(H.isDesktopHandle(v), false);
assert.equal(H.headerBearer({ authorization: `Bearer ${JWT}` }), JWT);
assert.equal(H.headerBearer({ authorization: "Basic abc" }), null);
assert.equal(H.headerBearer({}), null);

// Socket: nothing to do for a raw token (web, iOS, Android, Tauri, raw-mode Electron).
const plain = { handshake: { auth: { token: JWT }, headers: {} } };
assert.deepEqual(H.resolveSocketHandle(plain), { ok: true, swapped: false });
assert.equal(plain.handshake.auth.token, JWT);
// Handle + main's header: swapped, other auth fields kept.
const swapped = { handshake: { auth: { token: HANDLE, platform: "electron" }, headers: { authorization: `Bearer ${JWT}` } } };
assert.deepEqual(H.resolveSocketHandle(swapped), { ok: true, swapped: true });
assert.deepEqual(swapped.handshake.auth, { token: JWT, platform: "electron" });
// Handle without a header, or a header that is itself a handle: refused, not "Authentication failed".
for (const headers of [{}, { authorization: `Bearer ${HANDLE}` }, { authorization: "garbage" }]) {
  const s = { handshake: { auth: { token: HANDLE }, headers } };
  const r = H.resolveSocketHandle(s);
  assert.equal(r.ok, false);
  assert.equal(r.message, H.UNRESOLVED_SOCKET_MESSAGE);
  assert.doesNotMatch(r.message, /authentication/i, "the client must not sign out for it");
  assert.equal(s.handshake.auth.token, HANDLE);
}

(async () => {
  // requireAuth: a handle bearer is never a credential; distinct code so the app falls back.
  const { requireAuth } = require("../middleware/auth");
  for (const handle of [HANDLE, ADMIN_HANDLE]) {
    let status = 0;
    let body = null;
    let nexted = false;
    const res = { status(s) { status = s; return this; }, json(b) { body = b; return this; } };
    await requireAuth({ headers: { authorization: `Bearer ${handle}` }, get: () => null, originalUrl: "/auth/me" }, res, () => { nexted = true; });
    assert.equal(nexted, false);
    assert.equal(status, 401);
    assert.equal(body.code, H.UNRESOLVED_CODE);
  }

  // socketAuth: the swap happens before the JWT is read, so a handle + header authenticates.
  const supabase = require("../db/supabase");
  supabase.from = () => ({
    select() { return this; },
    eq() { return this; },
    maybeSingle: async () => ({ data: { active_sessions: [{ id: "sid-1" }] }, error: null }),
  });
  const { socketAuthMiddleware } = require("../middleware/socketAuth");
  const refused = { handshake: { auth: { token: HANDLE }, headers: {}, address: "203.0.113.9" } };
  await new Promise((resolve) => socketAuthMiddleware(refused, (err) => {
    assert.ok(err instanceof Error);
    assert.equal(err.message, H.UNRESOLVED_SOCKET_MESSAGE);
    assert.ok(!refused.user);
    resolve();
  }));
  const ok = { handshake: { auth: { token: HANDLE }, headers: { authorization: `Bearer ${JWT}` }, address: "203.0.113.9" } };
  await new Promise((resolve) => socketAuthMiddleware(ok, (err) => {
    assert.equal(ok.handshake.auth.token, JWT, "auth.token is the real token after the swap");
    assert.equal(err, undefined, `authenticated (${err?.message || ""})`);
    assert.equal(ok.user?.id, "user-1", "as the token's owner");
    resolve();
  }));

  console.log("desktopTokenHandle.selftest.cjs: ok");
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
