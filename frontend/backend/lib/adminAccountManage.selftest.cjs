"use strict";
// Run: node lib/adminAccountManage.selftest.cjs
// Hesabı yönet: the owner's account fixes keep the basic rules (format, length, reserved and
// staff-looking names) and the temporary password helpers (lib/forcedPasswordChange.js).

process.env.JWT_SECRET = process.env.JWT_SECRET || "selftest-jwt-secret-selftest-jwt-secret";

const assert = require("node:assert/strict");
const m = require("./adminAccountManage");
const f = require("./forcedPasswordChange");

const cur = { username: "kaan", display_name: "Kaan", email: null, email_confirmed_at: null };

// Usernames.
assert.deepEqual(m.planChanges({ username: "kaan_2" }, cur), { ok: true, changes: { username: "kaan_2" } });
assert.deepEqual(m.planChanges({ username: "  kaan  " }, cur), { ok: true, changes: {} }, "same name = nothing");
for (const bad of ["admin", "Admin", "ad.min", "a_d_m_i_n", "administrator", "superadmin1", "descall", "descall_team", "DescallOfficial", "support", "root"]) {
  const r = m.planChanges({ username: bad }, cur);
  assert.equal(r.ok, false, `refused: ${bad}`);
  assert.equal(r.code, "username_reserved", `reserved: ${bad}`);
  assert.equal(r.field, "username");
}
assert.equal(m.planChanges({ username: "a" }, cur).code, "username_short");
assert.equal(m.planChanges({ username: "x".repeat(25) }, cur).code, "username_long");
assert.equal(m.planChanges({ username: "bad name" }, cur).code, "username_chars");
assert.equal(m.planChanges({ username: 5 }, cur).ok, false);

// Display names.
assert.deepEqual(m.planChanges({ displayName: "  Ayşe   Yılmaz \u200b" }, cur).changes, { displayName: "Ayşe Yılmaz" });
assert.deepEqual(m.planChanges({ displayName: "" }, cur).changes, { displayName: null }, "empty clears it");
assert.deepEqual(m.planChanges({ displayName: "Kaan" }, cur).changes, {}, "unchanged");
assert.equal(m.planChanges({ displayName: "x".repeat(33) }, cur).code, "display_name_long");
assert.equal(m.planChanges({ displayName: "ş".repeat(32) }, cur).ok, true, "32 characters with Turkish letters fit");
for (const bad of ["Admin", "Descall Team", "D e s c a l l", "Yönetici admin", "Support"]) {
  assert.equal(m.planChanges({ displayName: bad }, cur).code, "display_name_reserved", `display name refused: ${bad}`);
}
assert.equal(m.planChanges({ displayName: 3 }, cur).ok, false);

// E-mail.
let r = m.planChanges({ email: " Kaan@Example.COM " }, cur);
assert.deepEqual(r.changes, { email: "kaan@example.com", emailVerified: true }, "verified by default");
r = m.planChanges({ email: "kaan@example.com", emailVerified: false }, cur);
assert.deepEqual(r.changes, { email: "kaan@example.com", emailVerified: false });
assert.equal(m.planChanges({ email: "not-an-email" }, cur).code, "email_invalid");
assert.equal(m.planChanges({ email: "" }, { ...cur, email: "a@b.co" }).code, "email_missing", "cannot remove");
assert.deepEqual(m.planChanges({ email: "" }, cur).changes, {}, "empty on an account without e-mail = nothing");
const withMail = { ...cur, email: "a@b.co", email_confirmed_at: "2026-01-01T00:00:00Z" };
assert.deepEqual(m.planChanges({ email: "A@B.co" }, withMail).changes, {}, "same address, still verified");
assert.deepEqual(m.planChanges({ email: "a@b.co", emailVerified: false }, withMail).changes, { email: "a@b.co", emailVerified: false }, "unverify only");

// Several at once.
r = m.planChanges({ username: "kaan.new", displayName: "Kaan N", email: "k@n.co" }, cur);
assert.deepEqual(r, { ok: true, changes: { username: "kaan.new", displayName: "Kaan N", email: "k@n.co", emailVerified: true } });

// Temporary password helpers.
const seen = new Set();
for (let i = 0; i < 200; i += 1) {
  const p = f.generateTempPassword();
  assert.match(p, /^[A-HJ-NP-Za-km-np-z2-9]{4}-[A-HJ-NP-Za-km-np-z2-9]{4}-[A-HJ-NP-Za-km-np-z2-9]{4}$/, `format ${p}`);
  assert.ok(!/[0O1lI]/.test(p), "no look-alike characters");
  seen.add(p);
}
assert.equal(seen.size, 200, "no repeats in 200");
assert.ok(f.generateTempPassword().length >= 8, "meets the minimum length");
assert.equal(f.TEMP_TTL_MS, 24 * 3600 * 1000);

const now = Date.parse("2026-12-10T10:00:00Z");
assert.deepEqual(f.flagState(null, now), { required: false, expired: false, expiresAt: null });
assert.deepEqual(f.flagState({ must_change_password: false, temp_password_expires_at: "2026-12-11T10:00:00Z" }, now).required, false);
assert.deepEqual(f.flagState({ must_change_password: true, temp_password_expires_at: "2026-12-11T10:00:00Z" }, now), { required: true, expired: false, expiresAt: "2026-12-11T10:00:00.000Z" });
assert.equal(f.flagState({ must_change_password: true, temp_password_expires_at: "2026-12-10T09:59:59Z" }, now).expired, true);

assert.equal(f.isMissingColumn({ code: "42703", message: "column users.must_change_password does not exist" }), true);
assert.equal(f.isMissingColumn({ code: "PGRST204", message: "Could not find the 'must_change_password' column of 'users' in the schema cache" }), true);
assert.equal(f.isMissingColumn({ code: "23505", message: "duplicate" }), false);
assert.equal(f.isMissingColumn(null), false);

// Change token: scoped, bound to the hash it was issued for.
const tok = f.signChangeToken({ id: "u1", password_hash: "$2b$12$abc" });
const d = f.readChangeToken(tok);
assert.equal(d.sub, "u1");
assert.equal(d.ph, f.hashFingerprint("$2b$12$abc"));
assert.notEqual(d.ph, f.hashFingerprint("$2b$12$abd"));
assert.equal(f.readChangeToken("garbage"), null);
const session = require("../config/jwt").signToken({ id: "u1", username: "kaan", sid: "s1" });
assert.equal(f.readChangeToken(session), null, "a session token is not a change token");

console.log("adminAccountManage.selftest: ok");
