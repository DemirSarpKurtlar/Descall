"use strict";
// Run: node lib/googleHandoff.selftest.cjs
// iPhone "Google ile giriş" handoff code: 2 minutes, single use, bound to the PKCE verifier,
// opaque (the credential is encrypted, nothing readable rides in descall://auth/google?code=).

process.env.JWT_SECRET = process.env.JWT_SECRET || "selftest-jwt-secret-selftest-jwt-secret";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const h = require("./googleHandoff");

const CRED = "eyJhbGciOiJSUzI1NiJ9." + "a".repeat(900) + ".sig";
const verifier = crypto.randomBytes(32).toString("base64url");
const challenge = h.challengeOf(verifier);

assert.equal(challenge.length, 43, "S256 challenge is 43 base64url characters");
assert.ok(h.validChallenge(challenge));
assert.equal(h.validChallenge("short"), false);
assert.equal(h.validChallenge(null), false);

// Issue + exchange once.
h._resetForTests();
const t0 = 1_800_000_000_000;
const issued = h.issueCode(CRED, challenge, { now: t0 });
assert.ok(issued && issued.code.startsWith("g1."), "code issued");
assert.equal(issued.expiresInSec, 120, "2 minutes");
assert.ok(!issued.code.includes("eyJ"), "the credential is not readable in the code");
assert.ok(/^[A-Za-z0-9._-]+$/.test(issued.code), "URL-safe code");

let r = h.exchangeCode(issued.code, verifier, { now: t0 + 1000 });
assert.deepEqual(r, { ok: true, credential: CRED }, "exchange returns the credential");

// Single use.
r = h.exchangeCode(issued.code, verifier, { now: t0 + 2000 });
assert.equal(r.ok, false);
assert.equal(r.code, "HANDOFF_USED");
assert.equal(r.status, 410);

// Wrong verifier: refused and the code is NOT spent (the right app can still finish).
const second = h.issueCode(CRED, challenge, { now: t0 });
const otherVerifier = crypto.randomBytes(32).toString("base64url");
r = h.exchangeCode(second.code, otherVerifier, { now: t0 + 1000 });
assert.equal(r.code, "HANDOFF_INVALID", "another verifier is refused");
r = h.exchangeCode(second.code, undefined, { now: t0 + 1000 });
assert.equal(r.code, "HANDOFF_INVALID", "no verifier is refused");
r = h.exchangeCode(second.code, verifier, { now: t0 + 1000 });
assert.equal(r.ok, true, "the right verifier still works after a wrong one");

// Expiry: 2 minutes.
const third = h.issueCode(CRED, challenge, { now: t0 });
r = h.exchangeCode(third.code, verifier, { now: t0 + 120_000 });
assert.equal(r.code, "HANDOFF_EXPIRED");
assert.equal(r.status, 410);
r = h.exchangeCode(third.code, verifier, { now: t0 + 119_000 });
assert.equal(r.ok, true, "just inside the window");

// Tampering / garbage.
const fourth = h.issueCode(CRED, challenge, { now: t0 });
const parts = fourth.code.split(".");
const flipped = parts[3][0] === "A" ? "B" + parts[3].slice(1) : "A" + parts[3].slice(1);
r = h.exchangeCode([parts[0], parts[1], parts[2], flipped].join("."), verifier, { now: t0 });
assert.equal(r.code, "HANDOFF_INVALID", "a changed byte fails the GCM tag");
for (const bad of ["", "g1.", "x".repeat(100), null, 42, "g2." + fourth.code.slice(3)]) {
  assert.equal(h.exchangeCode(bad, verifier, { now: t0 }).code, "HANDOFF_INVALID", `garbage ${String(bad).slice(0, 10)}`);
}

// A code made with another secret does not open.
const prev = process.env.JWT_SECRET;
process.env.JWT_SECRET = "another-secret-another-secret-123";
const foreign = h.issueCode(CRED, challenge, { now: t0 });
process.env.JWT_SECRET = prev;
assert.equal(h.exchangeCode(foreign.code, verifier, { now: t0 }).code, "HANDOFF_INVALID", "other key");

// Inputs refused at issue time.
assert.equal(h.issueCode("", challenge), null);
assert.equal(h.issueCode(CRED, "nope"), null);
assert.equal(h.issueCode("x".repeat(5000), challenge), null);

console.log("googleHandoff.selftest: ok");
