"use strict";

// node backend/lib/sanctionReason.selftest.cjs
// lib/moderation.js (the real category list) loads the Supabase client; no request is made.
process.env.SUPABASE_URL = process.env.SUPABASE_URL || "http://127.0.0.1:9";
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "selftest";
process.env.JWT_SECRET = process.env.JWT_SECRET || "selftest-secret";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { resolveSanctionReason, isWatchClient, MIN_OTHER } = require("./sanctionReason");

const ids = new Set(["spam", "harassment", "other"]);
const req = (body, headers = {}) => ({ body, headers: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])) });

// A known category is enough.
assert.deepStrictEqual(resolveSanctionReason(req({ category: "spam" }), { ids }), { ok: true, category: "spam", otherText: null, defaulted: null });
// Category plus text keeps both.
assert.strictEqual(resolveSanctionReason(req({ category: "harassment", otherText: "  ilk   uyarı " }), { ids }).otherText, "ilk uyarı");
// "other" needs text of MIN_OTHER characters; `reason` is the older name.
assert.strictEqual(MIN_OTHER, 3);
assert.deepStrictEqual(resolveSanctionReason(req({ category: "other", otherText: "ab" }), { ids }), { ok: false, code: "REASON_REQUIRED" });
assert.deepStrictEqual(resolveSanctionReason(req({ category: "other", reason: "flood bot" }), { ids }), { ok: true, category: "other", otherText: "flood bot", defaulted: null });
// Text without a category becomes "other".
assert.strictEqual(resolveSanctionReason(req({ otherText: "scam links" }), { ids }).category, "other");
// Unknown category without text is refused.
assert.strictEqual(resolveSanctionReason(req({ category: "made_up" }), { ids }).ok, false);
assert.strictEqual(resolveSanctionReason(req({}), { ids }).ok, false);
assert.strictEqual(resolveSanctionReason({}, { ids }).ok, false);
// Text is capped at 300 characters.
assert.strictEqual(resolveSanctionReason(req({ otherText: "x".repeat(400) }), { ids }).otherText.length, 300);

// Only the Watch bridge gets the default.
assert.strictEqual(isWatchClient(req({}, { "X-Descall-Client": "watch" })), true);
assert.strictEqual(isWatchClient(req({}, { "X-Descall-Client": " Watch " })), true);
assert.strictEqual(isWatchClient(req({}, { "X-Descall-Client": "web" })), false);
assert.strictEqual(isWatchClient(req({})), false);
assert.deepStrictEqual(resolveSanctionReason(req({ presetId: "1h" }, { "X-Descall-Client": "watch" }), { ids }), { ok: true, category: "other", otherText: "Watch", defaulted: "watch" });
// A Watch request that does carry a reason keeps it (no default flag).
assert.strictEqual(resolveSanctionReason(req({ category: "spam" }, { "X-Descall-Client": "watch" }), { ids }).defaulted, null);
// express-style req.get() is honoured.
assert.strictEqual(isWatchClient({ get: (h) => (h.toLowerCase() === "x-descall-client" ? "watch" : undefined) }), true);

// The real moderation categories load.
assert.strictEqual(resolveSanctionReason(req({ category: "spam" })).ok, require("./moderation").MOD_CATEGORIES.some((c) => c.id === "spam"));

// The iPhone bridge really sends the header the default depends on.
const bridge = path.join(__dirname, "..", "..", "ios", "App", "App", "DescallWatchBridge.swift");
if (fs.existsSync(bridge)) {
  assert(/X-Descall-Client/.test(fs.readFileSync(bridge, "utf8")) && /"watch"/.test(fs.readFileSync(bridge, "utf8")), "DescallWatchBridge.swift must send X-Descall-Client: watch");
}

// Every sanction route uses the rule.
const adminSrc = fs.readFileSync(path.join(__dirname, "..", "routes", "admin.js"), "utf8");
assert((adminSrc.match(/resolveSanctionReason\(req\)/g) || []).length >= 3, "ban, timeout and bulk call resolveSanctionReason");

console.log("sanctionReason selftest ok");
