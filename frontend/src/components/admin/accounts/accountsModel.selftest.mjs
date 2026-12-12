import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canEditUsername, canTempPassword, emptyForm, errorKey, formChanges, historyText, passwordProblem, rowChips } from "./accountsModel.js";

// Chips: you / owner / admin first, then the sign-in problem.
assert.deepEqual(rowChips({ isSelf: true, isOwner: true, hasEmail: true, emailVerified: true }), ["self", "owner"]);
assert.deepEqual(rowChips({ isAdmin: true, hasEmail: true, emailVerified: true }), ["admin"]);
assert.deepEqual(rowChips({ hasEmail: false }), ["noEmail"]);
assert.deepEqual(rowChips({ tempPending: true, hasEmail: false }), ["temp"]);
assert.deepEqual(rowChips({ hasEmail: true, emailVerified: false }), ["unverified"]);
assert.deepEqual(rowChips({ hasEmail: true, emailVerified: true, google: true }), ["google"]);

// Passwords the owner types (same rule as the server: 8-72, no leading / trailing space).
assert.equal(passwordProblem("short"), "acm.pwShort");
assert.equal(passwordProblem("x".repeat(73)), "acm.pwLong");
assert.equal(passwordProblem(" spaced123"), "acm.pwSpaces");
assert.equal(passwordProblem("Emre-2026!"), "");

// Owner account: no temporary password, fixed username; admins and members get both.
assert.equal(canTempPassword({ isOwner: true, isSelf: true }), false);
assert.equal(canTempPassword({ isAdmin: true }), true);
assert.equal(canEditUsername({ isOwner: true }), false);
assert.equal(canEditUsername({ isAdmin: true }), true);

// Form diff: only what changed; the owner's username never goes out.
const owner = { isOwner: true, username: "admin", displayName: "Demir", email: "d@x.com", emailVerified: true };
assert.deepEqual(formChanges(owner, { ...emptyForm(owner), username: "other", displayName: "Demir K" }), { displayName: "Demir K" });
const member = { username: "mert", displayName: "", email: null, emailVerified: false };
assert.deepEqual(formChanges(member, emptyForm(member)), {});
assert.deepEqual(formChanges(member, { ...emptyForm(member), email: " Mert@X.com " }), { email: "mert@x.com", emailVerified: true });

// History lines and server error codes all have copy.
assert.equal(historyText({ action: "admin_account_temp_password", chosen: true }).key, "acm.hTempChosen");
assert.equal(historyText({ action: "admin_account_update", fromUsername: "a", toUsername: "b" }).key, "acm.hUsername");
const tr = readFileSync(new URL("../../../i18n/locales/acm.tr.js", import.meta.url), "utf8");
const keys = new Set([...tr.matchAll(/"([A-Za-z0-9_]+)":/g)].map((m) => m[1]));
for (const a of ["admin_account_temp_password", "admin_account_own_password", "admin_account_sessions_revoke", "admin_account_2fa_reset", "admin_account_update", "x"]) {
  const k = historyText({ action: a, chosen: false }).key.replace(/^acm\./, "");
  assert.ok(keys.has(k), `history copy ${k}`);
}
for (const c of ["username_reserved", "username_taken", "email_taken", "owner_username_fixed", "wrong_password", "same_password", "password_length", "password_spaces", "NOT_READY"]) {
  assert.ok(keys.has(errorKey(c).replace(/^acm\./, "")), `error copy ${c}`);
}
// Every acm.* key the screen uses exists in Turkish (the other locales are checked by the i18n gate).
const ui = readFileSync(new URL("./AdminAccounts.jsx", import.meta.url), "utf8") + readFileSync(new URL("./accountsModel.js", import.meta.url), "utf8");
for (const m of ui.matchAll(/["`]acm\.([A-Za-z0-9_]+)["`]/g)) assert.ok(keys.has(m[1]), `acm.${m[1]}`);
for (const m of ui.matchAll(/t\(`acm\.(f|chip)_\$\{/g)) assert.ok(m);
for (const f of ["all", "noEmail", "unverified", "temp", "admins"]) assert.ok(keys.has(`f_${f}`), `filter ${f}`);
for (const c of ["self", "owner", "admin", "temp", "noEmail", "unverified", "google", "apple"]) assert.ok(keys.has(`chip_${c}`), `chip ${c}`);
// No emoji in the copy (owner rule).
assert.ok(!/\p{Extended_Pictographic}/u.test(tr), "no emoji");

console.log("accountsModel.selftest: ok");
