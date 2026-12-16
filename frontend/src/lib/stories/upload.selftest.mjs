// node src/lib/stories/upload.selftest.mjs (pure part: server answer -> message key)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("./upload.js", import.meta.url), "utf8");
// Pull uploadErrorOf out without loading the browser-only imports.
const body = src.slice(src.indexOf("export function uploadErrorOf"), src.indexOf("function onBeforeUnload"));
const uploadErrorOf = new Function(`${body.replace("export ", "")}; return uploadErrorOf;`)();

assert.equal(uploadErrorOf(0, null), "network");
assert.equal(uploadErrorOf(409, { code: "too_many" }), "tooMany");
assert.equal(uploadErrorOf(429, { ok: false, error: "daily_limit", code: "daily_limit", limit: 40 }), "daily");
assert.equal(uploadErrorOf(429, { code: "rate_limited" }), "rateLimited");
assert.equal(uploadErrorOf(422, { code: "too_long" }), "videoLong");
assert.equal(uploadErrorOf(409, { code: "streak_unavailable" }), "streakGone");
assert.equal(uploadErrorOf(503, { code: "db_busy" }), "notReady");
assert.equal(uploadErrorOf(422, { code: "MEDIA_BLOCKED", errorKey: "media.blocked" }), "blocked");
assert.equal(uploadErrorOf(409, { code: "nothing_playing" }), "nothingLive");
assert.equal(uploadErrorOf(503, { code: "not_ready" }), "notReady");
assert.equal(uploadErrorOf(413, {}), "tooLarge");
assert.equal(uploadErrorOf(413, { code: "too_complex" }), "tooComplex");
assert.equal(uploadErrorOf(415, { code: "unsupported_media" }), "type");
assert.equal(uploadErrorOf(415, {}), "type");
assert.equal(uploadErrorOf(500, {}), "failed");

// guards the rules the composer depends on
assert.match(src, /beforeunload/, "leaving during an upload asks first");
assert.match(src, /xhr\.upload|req\.upload/, "real upload progress");
assert.match(src, /setUploadState/, "progress goes to the stories store");
console.log("upload selftest ok");
