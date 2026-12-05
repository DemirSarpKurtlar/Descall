"use strict";
/**
 * Typed-name confirmation fold (ownership transfer, server delete, owner leave).
 * NFC, trim, collapse inner whitespace, every i / I / İ / ı folds to "i", then
 * lower case. Mirror of src/lib/confirmFold.js (same rules, checked by
 * src/lib/confirmFold.selftest.mjs).
 */
function foldConfirm(value) {
  return String(value ?? "")
    .normalize("NFC")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[İIı]/g, "i")
    .toLowerCase()
    .replace(/̇/g, "");
}

function confirmMatches(typed, name) {
  const a = foldConfirm(typed);
  return a.length > 0 && a === foldConfirm(name);
}

module.exports = { foldConfirm, confirmMatches };
