"use strict";

// lib/passwordlessSignup.js: which accounts have no way in, and which the sign-up card may
// close again (POST /auth/register/abandon). The routes run in
// test/adaptiveSignup.integration.test.cjs.
//   node frontend/backend/lib/passwordlessSignup.selftest.cjs

const assert = require("node:assert/strict");
const pls = require("./passwordlessSignup");

const NOW = Date.parse("2026-12-10T12:00:00Z");
const fresh = { id: "u1", auth_provider: "passkey", password_hash: null, google_id: null, apple_sub: null, created_at: new Date(NOW - 60 * 1000).toISOString(), deleted_at: null };

// lacksSignInMethod: passwordless, no password, no Google / Apple, no passkey.
assert.equal(pls.lacksSignInMethod(fresh, 0), true);
assert.equal(pls.lacksSignInMethod(fresh, 1), false, "a passkey is a way in");
assert.equal(pls.lacksSignInMethod(fresh, null), false, "unknown passkey count: never flagged");
assert.equal(pls.lacksSignInMethod({ ...fresh, password_hash: "h" }, 0), false);
assert.equal(pls.lacksSignInMethod({ ...fresh, google_id: "g" }, 0), false);
assert.equal(pls.lacksSignInMethod({ ...fresh, apple_sub: "a" }, 0), false);
assert.equal(pls.lacksSignInMethod({ ...fresh, auth_provider: "google" }, 0), false, "only passwordless sign-ups");
assert.equal(pls.lacksSignInMethod({ ...fresh, deleted_at: "x" }, 0), false);
assert.equal(pls.lacksSignInMethod(null, 0), false);

// abandonVerdict: only a brand-new account with no way in.
assert.equal(pls.abandonVerdict(fresh, 0, NOW), "ok");
assert.equal(pls.abandonVerdict(fresh, 1, NOW), "has_passkey");
assert.equal(pls.abandonVerdict(fresh, null, NOW), "unknown");
assert.equal(pls.abandonVerdict({ ...fresh, password_hash: "h" }, 0, NOW), "has_sign_in");
assert.equal(pls.abandonVerdict({ ...fresh, google_id: "g" }, 0, NOW), "has_sign_in");
assert.equal(pls.abandonVerdict({ ...fresh, auth_provider: "local" }, 0, NOW), "has_sign_in");
assert.equal(pls.abandonVerdict({ ...fresh, deleted_at: "x" }, 0, NOW), "not_found");
assert.equal(pls.abandonVerdict({ ...fresh, deletion_requested_at: "x" }, 0, NOW), "not_found");
assert.equal(pls.abandonVerdict(null, 0, NOW), "not_found");
assert.equal(pls.abandonVerdict({ ...fresh, created_at: new Date(NOW - pls.ABANDON_WINDOW_MS - 1000).toISOString() }, 0, NOW), "too_old");
assert.equal(pls.abandonVerdict({ ...fresh, created_at: "not a date" }, 0, NOW), "too_old");

// signInMethodState against a stand-in database: a failed lookup is never "no way in".
function db({ user, count, countError, userError }) {
  return {
    from(table) {
      const q = {
        select() { return q; },
        eq() { return q; },
        async maybeSingle() { return userError ? { data: null, error: userError } : { data: user, error: null }; },
        then(res, rej) { return Promise.resolve(table === "passkey_credentials" ? (countError ? { count: null, error: countError } : { count, error: null }) : { data: null }).then(res, rej); },
      };
      return q;
    },
  };
}
(async () => {
  assert.equal((await pls.signInMethodState("u1", { db: db({ user: fresh, count: 0 }) })).noWayIn, true);
  assert.equal((await pls.signInMethodState("u1", { db: db({ user: fresh, count: 2 }) })).noWayIn, false);
  assert.equal((await pls.signInMethodState("u1", { db: db({ user: fresh, countError: { code: "42P01", message: "relation does not exist" } }) })).noWayIn, true, "no passkey table: no passkeys");
  assert.equal((await pls.signInMethodState("u1", { db: db({ user: fresh, countError: { code: "57014", message: "timeout" } }) })).noWayIn, false, "a database error never blocks");
  assert.equal((await pls.signInMethodState("u1", { db: db({ userError: { message: "down" } }) })).noWayIn, false);
  assert.equal((await pls.signInMethodState("u1", { db: db({ user: { ...fresh, password_hash: "h" }, count: 0 }) })).noWayIn, false);
  console.log("passwordlessSignup selftest ok");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
