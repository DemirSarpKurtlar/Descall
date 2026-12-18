// node src/lib/badgeSecret.selftest.mjs
import assert from "node:assert/strict";
import { KONAMI, konamiStep, logoTap, LOGO_TAPS, LOGO_GAP_MS } from "./badgeSecretKeys.js";

const run = (keys) => keys.reduce((p, k) => (p === KONAMI.length ? p : konamiStep(p, k)), 0);
const K = ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"];
assert.equal(run(K), KONAMI.length, "the code");
assert.equal(run(K.map((k) => k.toUpperCase())), KONAMI.length, "caps lock B A");
assert.equal(run(["ArrowUp", ...K]), KONAMI.length, "an extra ↑ first");
assert.equal(run(["x", ...K]), KONAMI.length, "noise first");
assert.notEqual(run(K.slice(0, 9)), KONAMI.length, "missing A");
assert.equal(run(["ArrowUp", "ArrowUp", "b"]), 0, "wrong key resets");
assert.notEqual(run([...K.slice(0, 5), "x", ...K.slice(5)]), KONAMI.length, "a key in the middle breaks it");
let t = null;
for (let i = 0; i < LOGO_TAPS; i++) t = logoTap(t, 1000 + i * (LOGO_GAP_MS - 10));
assert.equal(t.n, LOGO_TAPS, "7 quick taps");
t = logoTap(t, t.last + LOGO_GAP_MS + 1);
assert.equal(t.n, 1, "a pause starts over");
console.log("badgeSecret selftest: ok");
