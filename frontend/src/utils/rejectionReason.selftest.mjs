/**
 * Unhandled rejections with a non-Error reason are reported with what fired them.
 * Production (Dec 2026): "[object Event]" from the iPhone app (errorHandler.js
 * `new Error(String(event.reason))`). See rejectionReason.js.
 * Run: node src/utils/rejectionReason.selftest.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { rejectionError, safeUrl } from "./rejectionReason.js";

const here = dirname(fileURLToPath(import.meta.url));

// Node 24 has Event / EventTarget; DOM elements are plain stand-ins with a tagName.
function eventOn(type, target) {
  const ev = new Event(type);
  Object.defineProperty(ev, "target", { value: target });
  return ev;
}

// Errors pass through untouched.
const e = new TypeError("boom");
assert.deepEqual(rejectionError(e), { error: e, skip: false });

// The production case: an Event. Type and element are named, the URL has no query.
{
  const audio = { tagName: "AUDIO", currentSrc: "https://cdn.example.com/voice/a.m4a?token=SECRET#t=1" };
  const { error, skip } = rejectionError(eventOn("error", audio));
  assert.equal(skip, false);
  assert.equal(error.message, "Unhandled rejection: error event on <audio src=https://cdn.example.com/voice/a.m4a>");
  assert.ok(!error.message.includes("SECRET"));
  assert.notEqual(error.message, "[object Event]");
}
// A socket / reader without a tag: its class name.
{
  class FileReader {}
  const { error } = rejectionError(eventOn("error", new FileReader()));
  assert.equal(error.message, "Unhandled rejection: error event on FileReader");
}
// Duck-typed events (other realms) still count as events.
{
  const fake = { type: "abort", target: { tagName: "VIDEO", src: "blob:https://descall.com/1234" }, preventDefault() {} };
  assert.equal(rejectionError(fake).error.message, "Unhandled rejection: abort event on <video src=blob:>");
}
// Image load failures are skipped: they say nothing about our code.
assert.equal(rejectionError(eventOn("error", { tagName: "IMG", src: "data:image/jpeg;base64,AAAA" })).skip, true);

// Other non-Errors.
assert.equal(rejectionError({ message: "nope", name: "AbortError" }).error.name, "AbortError");
assert.equal(rejectionError({ code: 1, detail: "x" }).error.message, "Unhandled rejection with a Object {code,detail}");
assert.equal(rejectionError("plain").error.message, "plain");
assert.equal(rejectionError(undefined).error.message, "undefined");

// URL reduction.
assert.equal(safeUrl("data:image/png;base64,iVBOR"), "data:image/png");
assert.equal(safeUrl("https://a.b/c/d?x=1"), "https://a.b/c/d");
assert.equal(safeUrl("/assets/x.js?v=2"), "/assets/x.js");
assert.equal(safeUrl(""), "");

// Both reporters use it (no String(event.reason) left).
const handler = readFileSync(join(here, "errorHandler.js"), "utf8");
assert.ok(!/new Error\(String\(event\.reason\)\)/.test(handler), "errorHandler.js still stringifies the rejection reason");
assert.equal(handler.split("rejectionError(event.reason)").length - 1, 2);

// The hub cropper's image loader rejects with an Error, not the DOM event, and its confirm
// catches a failed crop instead of leaving an unhandled rejection.
const crop = readFileSync(join(here, "..", "lib", "cropImage.js"), "utf8");
assert.ok(!/addEventListener\("error", \(err\) => reject\(err\)\)/.test(crop), "cropImage loadImage rejects with the raw event");
const cropper = readFileSync(join(here, "..", "components", "servers", "hub", "Cropper.jsx"), "utf8");
assert.match(cropper, /try \{\s*file = await getCroppedImageFile\(/);

console.log("rejectionReason selftest OK");
