"use strict";

/**
 * Admin second factor with a passkey (Dec 2026, owner request): middleware/adminSecondFactor.js
 * with the real passkey service (lib/passkeys/service.js, memory store) and the real
 * @simplewebauthn/server verification, driven by the software authenticator.
 *   node frontend/backend/test/adminStepUpPasskey.unit.test.cjs
 */

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = process.env.SUPABASE_URL || "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "placeholder-key";

const assert = require("assert");
const twoFactor = require("../lib/twoFactorService");
const { readConfig } = require("../lib/passkeys/config");
const { createMemoryStore } = require("../lib/passkeys/store");
const { createPasskeyService } = require("../lib/passkeys/service");
const { createSoftAuthenticator } = require("./softAuthenticator.cjs");
const { verifyToken } = require("../config/jwt");
const asf = require("../middleware/adminSecondFactor");
const perms = require("../lib/adminPermissions");

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";

let clock = Date.now();
const config = readConfig({});
let store = createMemoryStore();
let service = createPasskeyService({ store, config, now: () => clock });
let passkeysEnabled = true;
let storeThrows = false;
asf.__setPasskeyDepsForTests(() => ({
  config: { ...config, enabled: passkeysEnabled },
  store: storeThrows
    ? { available: async () => true, listByUser: async () => { throw Object.assign(new Error("db down"), { code: "DB_ERROR" }); } }
    : store,
  service,
}));

const TOTP_OFF = async () => ({ totp_enabled_at: null, totp_secret_enc: null });
const TOTP_ON = async () => ({ totp_enabled_at: "2026-01-01", totp_secret_enc: "x" });

function mkRes() {
  return {
    statusCode: 200,
    body: null,
    headers: {},
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(b) {
      this.body = b;
      return this;
    },
    set(k, v) {
      this.headers[k] = v;
      return this;
    },
  };
}

function mkReq({ method = "POST", path = "/system/switches", user = A, sid = "sid-1", body = {}, headers = {} } = {}) {
  return { method, path, user: { id: user, username: "u", sid }, body, headers, get: (h) => headers[String(h).toLowerCase()] };
}

/** requireAdmin2fa then requireStepUp, like routes/admin.js. */
async function chain(req) {
  const res = mkRes();
  let passed = false;
  await asf.requireAdmin2fa(req, res, () => {
    asf.requireStepUp(req, res, () => {
      passed = true;
    });
  });
  return { passed, status: res.statusCode, body: res.body };
}

async function call(handler, req) {
  const res = mkRes();
  await handler(req, res);
  return { status: res.statusCode, body: res.body };
}

async function registerPasskey(soft, userId) {
  const opts = await service.registrationOptions({ user: { id: userId, username: `u-${userId.slice(0, 4)}` }, sessionId: "sid-1" });
  return service.verifyRegistration({ user: { id: userId }, sessionId: "sid-1", response: soft.create(opts) });
}

(async () => {
  // ---- exemptions: exact paths only --------------------------------------------------------
  for (const p of ["/step-up", "/step-up/", "/step-up/methods", "/step-up/passkey/options", "/step-up/passkey/options/"]) {
    assert.equal(asf.stepUpExempt("POST", p), true, `POST ${p} is the step-up itself`);
  }
  for (const p of ["/step-up/passkey", "/step-up/passkey/options/x", "/x/step-up/passkey/options", "/step-up/methodsx", "/users/step-up", "/step-up/passkey/optionsx"]) {
    assert.equal(asf.stepUpExempt("POST", p), false, `POST ${p} needs the code`);
    assert.equal(asf.stepUpExempt("DELETE", p), false, `DELETE ${p} needs the code`);
  }
  assert.equal(perms.sectionForPath("/step-up/passkey/options"), null);
  assert.equal(perms.sectionForPath("/step-up/methods"), null);
  assert.equal(perms.sectionForPath("/step-up/passkey/optionsx"), "system");

  // ---- requireAdmin2fa: TOTP off and no passkey -> setup gate ------------------------------
  twoFactor.loadTotp = TOTP_OFF;
  let out = await chain(mkReq({ method: "GET", path: "/overview" }));
  assert.equal(out.passed, false);
  assert.equal(out.status, 403);
  assert.equal(out.body.code, "ADMIN_2FA_REQUIRED", "neither factor: the panel asks for setup");
  assert.deepEqual(out.body.methods, ["passkey", "totp"]);

  // Passkeys switched off: only the authenticator counts.
  const softA = createSoftAuthenticator();
  const credA = await registerPasskey(softA, A);
  passkeysEnabled = false;
  asf.__setPasskeyDepsForTests(asf.__passkeyDepsFnForTests || (() => ({ config: { ...config, enabled: passkeysEnabled }, store, service })));
  out = await chain(mkReq({ method: "GET", path: "/overview" }));
  assert.equal(out.body?.code, "ADMIN_2FA_REQUIRED", "passkeys off: a passkey does not count");
  passkeysEnabled = true;
  asf.__setPasskeyDepsForTests(() => ({ config: { ...config, enabled: passkeysEnabled }, store: storeThrows ? { available: async () => true, listByUser: async () => { throw Object.assign(new Error("db down"), { code: "DB_ERROR" }); } } : store, service }));

  // ---- passkey-only admin: panel opens, writes need the step-up ----------------------------
  out = await chain(mkReq({ method: "GET", path: "/overview" }));
  assert.equal(out.passed, true, "passkey only: reads pass");
  out = await chain(mkReq({ method: "PATCH" }));
  assert.equal(out.passed, false);
  assert.equal(out.body.code, "STEP_UP_REQUIRED", "passkey only: a write needs the step-up");

  // Methods.
  out = await call(asf.stepUpMethodsHandler, mkReq({ method: "GET", path: "/step-up/methods" }));
  assert.deepEqual(out.body, { totp: false, passkey: true });

  // ---- passkey step-up issues the same token ----------------------------------------------
  let opts = await call(asf.stepUpPasskeyOptionsHandler, mkReq({ path: "/step-up/passkey/options" }));
  assert.equal(opts.status, 200);
  assert.equal(opts.body.userVerification, "required");
  assert.deepEqual(opts.body.allowCredentials.map((c) => c.id), [credA.credential_id], "only this admin's passkeys");
  let assertion = softA.get(opts.body);
  out = await call(asf.stepUpHandler, mkReq({ path: "/step-up", body: { passkey: assertion } }));
  assert.equal(out.status, 200, JSON.stringify(out.body));
  assert.equal(out.body.via, "passkey");
  const tok = verifyToken(out.body.token);
  assert.equal(tok.stepUp, true);
  assert.equal(tok.sub, A);
  assert.equal(tok.sid, "sid-1");
  out = await chain(mkReq({ method: "PATCH", headers: { "x-admin-step-up": out.body.token } }));
  assert.equal(out.passed, true, "the passkey step-up token opens writes");

  // Replay: the same assertion (its challenge was used) is refused.
  out = await call(asf.stepUpHandler, mkReq({ path: "/step-up", body: { passkey: assertion } }));
  assert.equal(out.status, 400);
  assert.equal(out.body.code, "CHALLENGE_EXPIRED", "a used challenge never works twice");

  // Expired challenge.
  opts = await call(asf.stepUpPasskeyOptionsHandler, mkReq({ path: "/step-up/passkey/options" }));
  clock += 6 * 60 * 1000;
  out = await call(asf.stepUpHandler, mkReq({ path: "/step-up", body: { passkey: softA.get(opts.body) } }));
  assert.equal(out.body.code, "CHALLENGE_EXPIRED", "an expired challenge is refused");

  // Another session's challenge.
  opts = await call(asf.stepUpPasskeyOptionsHandler, mkReq({ path: "/step-up/passkey/options", sid: "sid-other" }));
  out = await call(asf.stepUpHandler, mkReq({ path: "/step-up", body: { passkey: softA.get(opts.body) } }));
  assert.equal(out.body.code, "CHALLENGE_MISMATCH", "bound to the session that asked");

  // A plain passkey re-auth challenge (Settings) is not an admin step-up challenge.
  const plain = await service.authenticationOptions({ purpose: "reauth", userId: A, sessionId: "sid-1" });
  out = await call(asf.stepUpHandler, mkReq({ path: "/step-up", body: { passkey: softA.get(plain) } }));
  assert.equal(out.body.code, "CHALLENGE_MISMATCH", "scope admin_step_up only");
  // ...and an admin step-up challenge does not answer the Settings re-auth.
  opts = await call(asf.stepUpPasskeyOptionsHandler, mkReq({ path: "/step-up/passkey/options" }));
  await assert.rejects(
    service.verifyAuthentication({ response: softA.get(opts.body), purpose: "reauth", userId: A, sessionId: "sid-1" }),
    (e) => e.code === "CHALLENGE_MISMATCH"
  );

  // Without user verification: refused.
  opts = await call(asf.stepUpPasskeyOptionsHandler, mkReq({ path: "/step-up/passkey/options" }));
  out = await call(asf.stepUpHandler, mkReq({ path: "/step-up", body: { passkey: softA.get(opts.body, { uv: false }) } }));
  assert.equal(out.status, 400);
  assert.equal(out.body.code, "UV_REQUIRED");

  // Another user's credential on this admin's challenge: refused.
  const softB = createSoftAuthenticator();
  await registerPasskey(softB, B);
  opts = await call(asf.stepUpPasskeyOptionsHandler, mkReq({ path: "/step-up/passkey/options" }));
  out = await call(asf.stepUpHandler, mkReq({ path: "/step-up", body: { passkey: softB.get(opts.body) } }));
  assert.equal(out.status, 400);
  assert.equal(out.body.code, "WRONG_ACCOUNT", "another account's passkey never steps this admin up");
  // B's challenge answered by A's passkey: the challenge belongs to B.
  opts = await call(asf.stepUpPasskeyOptionsHandler, mkReq({ path: "/step-up/passkey/options", user: B }));
  out = await call(asf.stepUpHandler, mkReq({ path: "/step-up", body: { passkey: softA.get(opts.body) } }));
  assert.equal(out.body.code, "CHALLENGE_MISMATCH");

  // No passkey: options say so.
  out = await call(asf.stepUpPasskeyOptionsHandler, mkReq({ path: "/step-up/passkey/options", user: C }));
  assert.equal(out.status, 400);
  assert.equal(out.body.code, "NO_PASSKEYS");

  // Admin Token: passkeys are for signed-in devices only.
  const tokReq = mkReq({ path: "/step-up/passkey/options" });
  tokReq.apiToken = { id: "t" };
  out = await call(asf.stepUpPasskeyOptionsHandler, tokReq);
  assert.equal(out.body.code, "SESSION_REQUIRED");

  // ---- TOTP only: unchanged ------------------------------------------------------------------
  twoFactor.loadTotp = TOTP_ON;
  out = await chain(mkReq({ method: "PATCH", user: C }));
  assert.equal(out.body.code, "STEP_UP_REQUIRED", "TOTP only: a write needs the code");
  out = await call(asf.stepUpMethodsHandler, mkReq({ method: "GET", path: "/step-up/methods", user: C }));
  assert.deepEqual(out.body, { totp: true, passkey: false });
  // Codes still go through verifySecondFactor (the watch path).
  const realVerify = twoFactor.verifySecondFactor;
  twoFactor.verifySecondFactor = async (uid, code) => (code === "123456" ? { ok: true, via: "totp", recoveryLeft: 10 } : { ok: false, reason: "mismatch" });
  out = await call(asf.stepUpHandler, mkReq({ path: "/step-up", user: C, body: { code: "123456" } }));
  assert.equal(out.body.via, "totp");
  assert.ok(out.body.token);
  // Both: either works.
  out = await call(asf.stepUpMethodsHandler, mkReq({ method: "GET", path: "/step-up/methods", user: A }));
  assert.deepEqual(out.body, { totp: true, passkey: true });
  out = await call(asf.stepUpHandler, mkReq({ path: "/step-up", user: A, body: { code: "123456" } }));
  assert.equal(out.body.via, "totp", "TOTP + passkey: the code still works");
  twoFactor.verifySecondFactor = realVerify;

  // ---- lookups ------------------------------------------------------------------------------
  // TOTP migration missing: stands down as before (even with a passkey).
  twoFactor.loadTotp = async () => null;
  out = await chain(mkReq({ method: "PATCH", user: A }));
  assert.equal(out.passed, true, "migration not applied: enforcement stands down");
  // Passkey lookup fails for an admin without TOTP: reads go on, writes 503 (never waved through).
  twoFactor.loadTotp = TOTP_OFF;
  storeThrows = true;
  asf.__setPasskeyDepsForTests(() => ({ config, store: { available: async () => true, listByUser: async () => { throw Object.assign(new Error("db down"), { code: "DB_ERROR" }); } }, service }));
  out = await chain(mkReq({ method: "PATCH", user: C }));
  assert.equal(out.passed, false);
  assert.equal(out.status, 503);
  assert.equal(out.body.code, "ADMIN_2FA_CHECK_FAILED");
  out = await chain(mkReq({ method: "GET", path: "/overview", user: C }));
  assert.equal(out.passed, true, "reads continue during a lookup error");
  // Passkey tables not migrated: no passkey, so the setup gate.
  asf.__setPasskeyDepsForTests(() => ({ config, store: createMemoryStore({ unavailable: true }), service }));
  out = await chain(mkReq({ method: "GET", path: "/overview", user: C }));
  assert.equal(out.body.code, "ADMIN_2FA_REQUIRED");

  console.log("adminStepUpPasskey.unit: ok");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
