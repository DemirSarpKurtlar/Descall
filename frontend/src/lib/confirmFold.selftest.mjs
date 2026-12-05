// Typed-name confirmation fold, frontend + backend twin.
// Run: node src/lib/confirmFold.selftest.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { foldConfirm, confirmMatches } from "./confirmFold.js";

const require = createRequire(import.meta.url);
const backend = require("../../backend/lib/confirmFold.js");

const yes = [
  ["ışık", "IŞIK"], ["IŞIK", "ışık"], ["isik", "ISIK"], ["istanbul", "İSTANBUL"],
  ["İstanbul", "istanbul"], ["ISTANBUL", "İstanbul"], ["  Oyun   Gecesi ", "Oyun Gecesi"],
  ["descall topluluk", "Descall Topluluk"], ["İstanbul", "İstanbul"], ["Kuzey", "KUZEY"],
];
const no = [
  ["", ""], ["   ", "x"], ["Oyun", "Oyun Gecesi"], ["sus", "şuş"], ["x", ""], [null, "a"],
];
for (const impl of [{ foldConfirm, confirmMatches }, backend]) {
  for (const [a, b] of yes) assert.equal(impl.confirmMatches(a, b), true, `match ${a} / ${b}`);
  for (const [a, b] of no) assert.equal(impl.confirmMatches(a, b), false, `no match ${a} / ${b}`);
}
for (const s of ["IŞIK", "İzmir Sohbet", "  a  b ", "Çağrı ÖĞÜT", "ıiIİ", "Ünal Ev"]) {
  assert.equal(backend.foldConfirm(s), foldConfirm(s), `parity ${s}`);
}
assert.equal(foldConfirm("ıiIİ"), "iiii");
console.log("confirmFold selftest ok");
