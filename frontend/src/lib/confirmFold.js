/**
 * Typed-name confirmation fold (ownership transfer, server delete, owner leave).
 * The client button and the server check must agree, so both use this rule:
 * NFC, trim, collapse inner whitespace, every i / I / İ / ı folds to "i", then
 * lower case. "ışık" typed for "IŞIK" matches, so does "istanbul" for "İSTANBUL".
 * Mirror of backend/lib/confirmFold.js (same rules, checked by confirmFold.selftest.mjs).
 */
export function foldConfirm(value) {
  return String(value ?? "")
    .normalize("NFC")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[İIı]/g, "i")
    .toLowerCase()
    .replace(/̇/g, "");
}

/** True when `typed` names `name` (both non-empty after folding). */
export function confirmMatches(typed, name) {
  const a = foldConfirm(typed);
  return a.length > 0 && a === foldConfirm(name);
}
