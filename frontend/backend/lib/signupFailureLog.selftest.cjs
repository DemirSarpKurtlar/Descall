"use strict";
// node backend/lib/signupFailureLog.selftest.cjs
// One log line a minute with counts and closed codes only (no database needed).
const assert = require("node:assert/strict");
const { createFailureLog, platformOf } = require("./signupFailureLog");

const lines = [];
const log = createFailureLog({ log: (l) => lines.push(l), timers: false });
assert.equal(log.flush(), "", "nothing failed: no line");
log.note({ flow: "card", reason: "terms_missing", platform: "ios", stage: "client" });
log.note({ flow: "card", reason: "terms_missing", platform: "ipad", stage: "client" });
log.note({ flow: "classic", reason: "password_short", platform: "web", stage: "server" });
log.noteDbWriteFailed();
const out = log.flush();
assert.equal(lines.length, 1);
assert.equal(out, "[signup-fail] 60s total=3 flow=card:2,classic:1 reason=terms_missing:2,password_short:1 platform=ios:2,web:1 stage=client:2,server:1 dbWriteFailed=1");
assert.equal(log.flush(), "", "the window resets");

// Personal data never reaches the line: free text becomes "other".
log.note({ flow: "card", reason: "someone@example.com", platform: "Mozilla/5.0 (iPhone)", stage: "x" });
const leak = log.flush();
assert.ok(!/example|Mozilla|@/.test(leak), leak);
assert.match(leak, /reason=other:1 platform=other:1 stage=other:1/);

assert.equal(platformOf("ipad"), "ios");
assert.equal(platformOf("tauri"), "tauri");
assert.equal(platformOf("watch"), "other");

// Only the database outage: still a line, so missing rows are visible.
log.noteDbWriteFailed();
assert.equal(log.flush(), "[signup-fail] 60s total=0 dbWriteFailed=1");
console.log("signupFailureLog selftest ok");
