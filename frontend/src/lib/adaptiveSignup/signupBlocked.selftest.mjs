// node src/lib/adaptiveSignup/signupBlocked.selftest.mjs
// The card's blocked-submit beacon: closed codes only, once per card and reason, and the
// list matches the server's (backend lib/signupStats.js BLOCKED_REASONS).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BLOCKED_REASONS, blockedReason, reportSignupBlocked, __resetSignupBlocked } from "./signupBlocked.js";

const sent = [];
const send = (b) => sent.push(b);
__resetSignupBlocked();
assert.equal(reportSignupBlocked({ reason: "terms_missing", surface: "modal", platform: "ios", cardKey: "c1" }, send), true);
assert.equal(reportSignupBlocked({ reason: "terms_missing", surface: "modal", platform: "ios", cardKey: "c1" }, send), false, "once per card and reason");
assert.equal(reportSignupBlocked({ reason: "birth_date_invalid", surface: "nope", cardKey: "c1" }, send), true);
assert.equal(reportSignupBlocked({ reason: "a@b.c", cardKey: "c1" }, send), false, "free text never sent");
assert.equal(reportSignupBlocked({ reason: "terms_missing", cardKey: "c2" }, send), true, "another card counts again");
assert.deepEqual(sent[0], { reason: "terms_missing", surface: "modal", platform: "ios" });
assert.deepEqual(sent[1], { reason: "birth_date_invalid", surface: "site" }, "unknown surface -> site");
assert.equal(sent.length, 3);
assert.equal(blockedReason("PASSWORD_SHORT"), "password_short");
assert.equal(reportSignupBlocked({ reason: "under_age", cardKey: "c3" }, () => { throw new Error("offline"); }), true, "a failing send never throws");

// Same codes as the server accepts.
const stats = readFileSync(new URL("../../../backend/lib/signupStats.js", import.meta.url), "utf8");
const block = stats.slice(stats.indexOf("const BLOCKED_REASONS = new Set(["), stats.indexOf("]);", stats.indexOf("const BLOCKED_REASONS = new Set([")));
const server = [...block.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
assert.deepEqual([...server].sort(), [...BLOCKED_REASONS].sort(), "client and server lists match");
// Every code is one of the server's sign-up failure details (Kayıt İstatistikleri labels).
const rules = readFileSync(new URL("../../../backend/lib/signupRules.js", import.meta.url), "utf8");
for (const code of BLOCKED_REASONS) assert.ok(rules.includes(`"${code}"`), code);
console.log("signupBlocked selftest ok");
