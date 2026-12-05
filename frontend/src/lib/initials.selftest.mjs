// Avatar initials with the UI locale. Run: node src/lib/initials.selftest.mjs
import assert from "node:assert/strict";
import { initials, initialLetter, upperForLocale } from "./initials.js";

// Turkish dotted I only in a Turkish UI.
assert.equal(upperForLocale("ivan", "en"), "IVAN");
assert.equal(upperForLocale("ivan", "tr"), "İVAN");
assert.equal(upperForLocale("ivan", "tr-TR"), "İVAN");
assert.equal(upperForLocale("ivan", "de"), "IVAN");
assert.equal(upperForLocale("ivan", ""), "IVAN");

assert.equal(initials("ivan ilyich", { locale: "en" }), "II");
assert.equal(initials("ivan ilyich", { locale: "tr" }), "İİ");
assert.equal(initials("Ada Lovelace", { locale: "en" }), "AL");
assert.equal(initials("Ada Byron Lovelace", { locale: "en" }), "AB");
assert.equal(initials("  @ivan  ", { locale: "en" }), "I");
assert.equal(initials("", { locale: "en" }), "?");
assert.equal(initials(null, { locale: "en", fallback: "D" }), "D");
assert.equal(initials("çağrı öğüt", { locale: "en" }), "ÇÖ");
// Whole graphemes: a decomposed accent stays with its letter.
assert.equal(initials("émile zola", { locale: "fr" }), "ÉZ");
assert.equal(initialLetter("ivan petrov", { locale: "en" }), "I");
assert.equal(initialLetter("ivan petrov", { locale: "tr" }), "İ");
assert.equal(initialLetter("", { locale: "en" }), "?");

// Default locale: the app runtime (English in Node), so plain upper case.
assert.equal(initials("ivan"), "I");
console.log("initials selftest ok");
