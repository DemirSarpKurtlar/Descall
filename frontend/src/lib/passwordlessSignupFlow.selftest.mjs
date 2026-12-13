// Passwordless sign-up without its passkey (lib/passwordlessSignupFlow.js) and the wiring
// that keeps the card's passkey step alive (App.jsx, AdaptiveAuthCard.jsx) and asks old
// passkey-less accounts for a way in (SignInMethodGate.jsx).
//   node src/lib/passwordlessSignupFlow.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PASSKEY_SIGNUP_CANCELLED, passkeySignupCancelledError, settleAbandonedSignup } from "./passwordlessSignupFlow.js";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "..");
const noWait = async () => {};
const httpErr = (status, code) => Object.assign(new Error(code || `HTTP ${status}`), { status, code, body: { code } });

// ── settleAbandonedSignup ────────────────────────────────────────────────────
{
  let calls = 0;
  assert.equal(await settleAbandonedSignup("tok", { abandon: async (t) => { calls += 1; assert.equal(t, "tok"); return { status: "closed" }; }, wait: noWait }), "closed");
  assert.equal(calls, 1);
  assert.equal(await settleAbandonedSignup("tok", { abandon: async () => { throw httpErr(409, "abandon_has_passkey"); }, wait: noWait }), "kept", "the key was saved after all");
  assert.equal(await settleAbandonedSignup("tok", { abandon: async () => { throw httpErr(409, "abandon_has_sign_in"); }, wait: noWait }), "kept");
  assert.equal(await settleAbandonedSignup("tok", { abandon: async () => { throw httpErr(409, "abandon_too_old"); }, wait: noWait }), "failed", "not closed: the app asks for a way in");
  assert.equal(await settleAbandonedSignup("tok", { abandon: async () => { throw httpErr(401, null); }, wait: noWait }), "closed", "the session is gone already");
  // Network trouble: tried again, then "failed".
  calls = 0;
  assert.equal(await settleAbandonedSignup("tok", { abandon: async () => { calls += 1; throw Object.assign(new Error("offline"), { code: "transient" }); }, wait: noWait }), "failed");
  assert.equal(calls, 3, "three tries on a network error");
  calls = 0;
  assert.equal(await settleAbandonedSignup("tok", { abandon: async () => { calls += 1; if (calls < 2) throw new Error("offline"); return { status: "closed" }; }, wait: noWait }), "closed", "a retry that works closes it");
  assert.equal(await settleAbandonedSignup("", { abandon: async () => ({ status: "closed" }) }), "failed", "no token: nothing to close with");
  const e = passkeySignupCancelledError(new Error("NotAllowedError"));
  assert.equal(e.code, PASSKEY_SIGNUP_CANCELLED);
  assert.equal(e.cause.message, "NotAllowedError");
}

// ── App.jsx: the card stays mounted for its passkey step; no passkey, no account ──
{
  const app = readFileSync(join(src, "App.jsx"), "utf8");
  assert.match(app, /if \(getToken\(\) && !signupStepOpen && \(isAuthenticatedAppPath\(location\.pathname\) \|\| nativeOrDesktop\)\)/, "a stored token shows the boot skeleton except while the sign-up step runs");
  const reg = app.slice(app.indexOf("const handleRegister = async"), app.indexOf("const handleLogout = () =>"));
  assert.ok(reg.indexOf("setSignupStepOpen(true)") > -1 && reg.indexOf("setSignupStepOpen(true)") < reg.indexOf("setToken(reg.token)"), "the hold starts before the token is stored");
  assert.match(reg, /catch \(stepError\) \{\s*if \(payload\.passwordless\) \{\s*const outcome = await settleAbandonedSignup\(reg\.token, \{ abandon: abandonPasswordlessSignup \}\);/, "a passkey step that ends without a key closes the account");
  assert.match(reg, /if \(outcome === "closed"\) \{\s*clearToken\(\);\s*throw passkeySignupCancelledError\(stepError\);/, "closed: the token goes and the card is told");
  assert.match(reg, /commitSessionUser\(noWayIn \? \{ \.\.\.reg\.user, needsSignInMethod: true \} : reg\.user\)/, "not closed: it opens with the Passkey ekle step");
  assert.match(reg, /if \(error\?\.code === PASSKEY_SIGNUP_CANCELLED\) throw error;/, "no app-level error for the cancelled sign-up");
  assert.match(reg, /finally \{\s*setSignupStepOpen\(false\);/);
  assert.doesNotMatch(reg, /\/\* the account exists either way \*\//, "the old swallow-everything catch is gone");
  assert.match(app, /<SignInMethodGate\s+me=\{me\}/, "the Passkey ekle step is mounted over the app");
}

// ── site/MarketingBoot.jsx (descall.com sheet): the same rule as App.handleRegister ──
{
  const boot = readFileSync(join(src, "site", "MarketingBoot.jsx"), "utf8");
  const reg = boot.slice(boot.indexOf("const onRegister = useCallback("), boot.indexOf("const onGoogleLogin"));
  assert.doesNotMatch(reg, /\/\* the account exists either way \*\//, "the site no longer keeps a passwordless account without its key");
  assert.match(reg, /if \(payload\.passwordless\) \{\s*const outcome = await settleAbandonedSignup\(res\.token, \{ abandon: abandonPasswordlessSignup \}\);/);
  assert.match(reg, /if \(outcome === "closed"\) \{\s*clearToken\(\);\s*throw passkeySignupCancelledError\(stepError\);/);
  assert.match(reg, /if \(err\?\.code !== PASSKEY_SIGNUP_CANCELLED\) fail\(err, "Registration failed"\);/);
}

// ── AdaptiveAuthCard.jsx: no "skip", unmount and failure end the step without a key ──
{
  const card = readFileSync(join(src, "components", "auth", "adaptive", "AdaptiveAuthCard.jsx"), "utf8");
  assert.doesNotMatch(card, /skipPasskey|Skip for now/, "no skip on the passwordless sign-up");
  assert.match(card, /pkWait\.current = \{ resolve, reject \};/);
  assert.match(card, /useEffect\(\(\) => \(\) => \{[\s\S]{0,200}endPasskeyStep\(new Error\("card closed"\)\);/, "leaving the card ends the step without a key (never commits)");
  const create = card.slice(card.indexOf("const createPasskey = async"), card.indexOf("const cancelPasskey"));
  assert.match(create, /endPasskeyStep\(null\);/);
  assert.match(create, /catch \(err\) \{[\s\S]*endPasskeyStep\(e\);/, "a failed key ends the step (no account)");
  assert.match(card, /code === PASSKEY_SIGNUP_CANCELLED\) \{\s*(\/\/[^\n]*\n\s*)+setStep\("register"\);/, "back to the form with a message");
  // Dec 2026: back with the password field and the submit (they stayed hidden while
  // "passwordless" was still chosen, a dead end for people without a passkey).
  const cancelled = card.slice(card.indexOf("code === PASSKEY_SIGNUP_CANCELLED) {"), card.indexOf('code === "pwned"'));
  assert.match(cancelled, /setPasswordlessChosen\(false\);/, "the password field comes back after a cancelled passkey");
  assert.match(cancelled, /revealField\("asu-password"\)/);
  // In-app browsers (webviews) cannot save a passkey: no passwordless offer there.
  assert.match(card, /const passkeySignup = pk\.available && Boolean\(onRegister\) && !inAppBrowser;/);
  assert.match(card, /data-testid="asu-pk-cancel"/);
}

// ── SignInMethodGate.jsx ─────────────────────────────────────────────────────
{
  const gate = readFileSync(join(src, "components", "auth", "SignInMethodGate.jsx"), "utf8");
  assert.match(gate, /me\.needsSignInMethod === true/);
  assert.match(gate, /<OverlayPortal>/, "rendered through the overlay portal");
  assert.match(gate, /registerPasskey\(undefined, \{\}\)/);
  assert.match(gate, /setFirstPassword\(getToken\(\), password\)/);
  assert.match(gate, /leaving \? onLogout\?\.\(\) : setLeaving\(true\)/, "signing out asks once (it loses the account)");
}

console.log("passwordlessSignupFlow selftest ok");
