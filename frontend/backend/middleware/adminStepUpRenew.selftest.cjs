"use strict";

/**
 * Desktop admin window step-up renewal (owner, Dec 2026: in the Tauri admin window the code is
 * asked once, until the window closes). POST /admin/step-up { window: "admin" } issues a
 * renewable token; POST /admin/step-up/renew swaps a still-valid one for a fresh one with the
 * same chain start, at most 12 hours after the code. Plain tokens never renew.
 *   node frontend/backend/middleware/adminStepUpRenew.selftest.cjs
 */

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = process.env.SUPABASE_URL || "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "placeholder-key";

const assert = require("assert");
const jwt = require("jsonwebtoken");
const { signStepUpToken, verifyToken } = require("../config/jwt");
const asf = require("./adminSecondFactor");
const perms = require("../lib/adminPermissions");

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
let n = 0;

function req({ user = { id: A, sid: "s1" }, header = null, body = {} } = {}) {
  n += 1;
  return {
    user: { ...user },
    body,
    headers: header ? { "x-admin-step-up": header } : {},
    get(name) {
      return this.headers[String(name).toLowerCase()];
    },
  };
}
function res() {
  return {
    statusCode: 200,
    body: null,
    headers: {},
    set(k, v) { this.headers[k] = v; return this; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}
// The renew limiter keys on the user id; give each case its own account.
function uid() {
  return `${String(n + 1).padStart(8, "0")}-1111-4111-8111-111111111111`;
}

// 1) Plain token: valid for changes, never renewable.
{
  const id = uid();
  const plain = signStepUpToken({ id, sid: "s1" });
  const claims = verifyToken(plain);
  assert.equal(claims.win, undefined);
  assert.equal(asf.stepUpValid(req({ user: { id, sid: "s1" }, header: plain })), true);
  const r = res();
  asf.stepUpRenewHandler(req({ user: { id, sid: "s1" }, header: plain }), r);
  assert.equal(r.statusCode, 403);
  assert.equal(r.body.code, "STEP_UP_REQUIRED");
}

// 2) Window token renews with the same chain start, and the new one works for changes.
{
  const id = uid();
  const now = Date.now();
  const win = signStepUpToken({ id, sid: "s1", window: true, chainStart: Math.floor(now / 1000) - 3600 });
  const r = res();
  asf.stepUpRenewHandler(req({ user: { id, sid: "s1" }, header: win }), r, now);
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.equal(r.body.renewable, true);
  assert.equal(r.body.expiresInSec, 900);
  assert.equal(r.headers["Cache-Control"], "no-store");
  const next = verifyToken(r.body.token);
  assert.equal(next.win, 1);
  assert.equal(next.cs, Math.floor(now / 1000) - 3600, "chain start kept");
  assert.equal(asf.stepUpValid(req({ user: { id, sid: "s1" }, header: r.body.token })), true);
  assert.ok(r.body.chainEndsInSec > 10 * 3600 && r.body.chainEndsInSec <= 11 * 3600);
}

// 3) Chain older than 12 hours: refused (the window asks for the code).
{
  const id = uid();
  const now = Date.now();
  const old = signStepUpToken({ id, sid: "s1", window: true, chainStart: Math.floor(now / 1000) - asf.WINDOW_CHAIN_MAX_SEC });
  const r = res();
  asf.stepUpRenewHandler(req({ user: { id, sid: "s1" }, header: old }), r, now);
  assert.equal(r.statusCode, 403);
}

// 4) Another session or another account: refused.
{
  const id = uid();
  const win = signStepUpToken({ id, sid: "s1", window: true });
  const r1 = res();
  asf.stepUpRenewHandler(req({ user: { id, sid: "s2" }, header: win }), r1);
  assert.equal(r1.statusCode, 403, "other session");
  const r2 = res();
  asf.stepUpRenewHandler(req({ user: { id: B, sid: "s1" }, header: win }), r2);
  assert.equal(r2.statusCode, 403, "other account");
}

// 5) Expired token: refused, even inside the 12 hours.
{
  const id = uid();
  const now = Math.floor(Date.now() / 1000);
  const expired = jwt.sign(
    { sub: id, sid: "s1", stepUp: true, win: 1, cs: now - 1200, iat: now - 1200, exp: now - 300 },
    process.env.JWT_SECRET,
    { algorithm: "HS256" },
  );
  const r = res();
  asf.stepUpRenewHandler(req({ user: { id, sid: "s1" }, header: expired }), r);
  assert.equal(r.statusCode, 403);
}

// 6) A chain start in the future (forged clock) is refused; no header at all is refused.
{
  const id = uid();
  const now = Date.now();
  const future = signStepUpToken({ id, sid: "s1", window: true, chainStart: Math.floor(now / 1000) + 3600 });
  const r = res();
  asf.stepUpRenewHandler(req({ user: { id, sid: "s1" }, header: future }), r, now);
  assert.equal(r.statusCode, 403);
  const r2 = res();
  asf.stepUpRenewHandler(req({ user: { id, sid: "s1" } }), r2, now);
  assert.equal(r2.statusCode, 403);
}

// 7) Rate limit: 30 renewals per 15 minutes per account, then 429.
{
  const id = uid();
  const win = signStepUpToken({ id, sid: "s1", window: true });
  let last = null;
  for (let i = 0; i < 31; i += 1) {
    last = res();
    asf.stepUpRenewHandler(req({ user: { id, sid: "s1" }, header: win }), last);
  }
  assert.equal(last.statusCode, 429);
}

// 8) The route needs no step-up itself and no section (exact path only).
assert.equal(asf.stepUpExempt("POST", "/step-up/renew"), true);
assert.equal(asf.stepUpExempt("POST", "/step-up/renew/x"), false);
assert.deepEqual(perms.sectionsForPath("/step-up/renew"), [], "no section needed");
assert.deepEqual(perms.sectionsForPath("/step-up/renewal"), perms.sectionsForPath("/unknown-path"), "only the exact path");

console.log("adminStepUpRenew selftest ok");
