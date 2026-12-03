// node src/lib/securityScore.selftest.mjs
import assert from "node:assert/strict";
import { securityScore, scoreIfDone, coreLevel, staleSessions, idleDays, signInMethodCount, CHECKS } from "./securityScore.js";
import { parseAgent, sessionKind, sessionTitleParts, maskIp, orderSessions, lastSignIn } from "./sessionDevice.js";

const NOW = Date.parse("2026-11-30T12:00:00Z");
const ago = (d) => new Date(NOW - d * 86400000).toISOString();

assert.equal(CHECKS.reduce((n, c) => n + c.weight, 0), 100, "weights add up to 100");

// Everything on: 100, 4/4, no suggestions.
const full = securityScore({
  now: NOW, emailVerified: true, hasPassword: true, twoFactorMethod: "totp", recoveryLeft: 8, passkeys: 2,
  sessions: [{ id: "a", current: true, lastActiveAt: ago(0) }, { id: "b", lastActiveAt: ago(2) }],
  alerts: { newDevice: true }, alertsReady: true,
});
assert.equal(full.score, 100);
assert.deepEqual(full.core, { passed: 4, total: 4 });
assert.equal(full.level, "good");
assert.deepEqual(full.suggestions, []);

// Owner's example: low backup codes + a stale session -> 3/4 and two suggestions.
const ex = securityScore({
  now: NOW, emailVerified: true, hasPassword: true, twoFactorMethod: "totp", recoveryLeft: 2, passkeys: 2,
  sessions: [{ id: "a", current: true, lastActiveAt: ago(0) }, { id: "old", lastActiveAt: ago(12) }],
  alerts: { newDevice: true }, alertsReady: true,
});
assert.deepEqual(ex.core, { passed: 3, total: 4 });
assert.equal(ex.score, 80);
assert.deepEqual(ex.suggestions.map((s) => s.action), ["regenCodes", "closeSession"]);
assert.equal(ex.suggestions[1].session.id, "old");
assert.equal(scoreIfDone(ex, ex.suggestions), 100);
assert.equal(ex.checks.find((c) => c.id === "recovery").level, "low");

// The current device never counts as stale; idle days from lastActiveAt, then createdAt.
assert.equal(staleSessions([{ current: true, lastActiveAt: ago(30) }], NOW).length, 0);
assert.equal(idleDays({ createdAt: ago(9) }, NOW), 9);
assert.equal(idleDays({}, NOW), 0);

// E-mail code as second step: partial points, suggestion to set up the app.
const email2fa = securityScore({ now: NOW, emailVerified: true, hasPassword: true, twoFactorMethod: "email", alertsReady: true, alerts: { newDevice: true }, passkeys: 0 });
assert.equal(email2fa.checks.find((c) => c.id === "twoStep").points, 15);
assert.equal(email2fa.checks.find((c) => c.id === "recovery").level, "none");
assert.ok(email2fa.suggestions.some((s) => s.action === "setupApp"));
assert.equal(email2fa.suggestions[0].action, "setupApp", "biggest gain first");

// Bare account.
const bare = securityScore({ now: NOW, hasPassword: true, alertsReady: true, alerts: { newDevice: false } });
assert.equal(bare.core.passed, 1);
assert.equal(bare.level, "weak");
assert.ok(bare.suggestions.some((s) => s.action === "verifyEmail"));
assert.ok(bare.suggestions.some((s) => s.action === "alertsOn"));

// Google-only account: sign-in check passes without a password.
const google = securityScore({ now: NOW, googleLinked: true, emailVerified: true, alertsReady: true });
assert.ok(google.checks.find((c) => c.id === "signIn").ok);
assert.equal(signInMethodCount({ googleLinked: true, passkeys: 1 }), 2);

// Unavailable checks leave the score (no points nobody can win back).
const noMig = securityScore({ now: NOW, emailVerified: true, hasPassword: true, twoFactorMethod: "totp", recoveryLeft: 9, passkeys: 1, alertsReady: false, passkeysAvailable: true, sessions: [] });
assert.equal(noMig.score, 100, "alerts not ready: scaled over the rest");
assert.ok(!noMig.suggestions.some((s) => s.action === "alertsOn"));
const noPk = securityScore({ now: NOW, emailVerified: true, hasPassword: true, twoFactorMethod: "totp", recoveryLeft: 9, passkeys: 0, passkeysAvailable: false, alertsReady: true, alerts: { newDevice: true } });
assert.ok(!noPk.suggestions.some((s) => s.action === "addPasskey"));

assert.equal(coreLevel(4), "great");
assert.equal(coreLevel(3), "good");
assert.equal(coreLevel(2), "fair");
assert.equal(coreLevel(0), "weak");

// Session naming.
const ELECTRON = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Descall/4.2.1 Chrome/156.0 Electron/45.2.3 Safari/537.36";
const IOS_APP = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
const CHROME_MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
assert.deepEqual(parseAgent(ELECTRON), { os: "windows", client: "descall" });
assert.deepEqual(sessionKind({ userAgent: IOS_APP }), { os: "iphone", client: "descall", kind: "phone" });
assert.deepEqual(sessionTitleParts({ userAgent: ELECTRON }), { system: "Windows", appKey: "desktop", browser: "" });
assert.deepEqual(sessionTitleParts({ userAgent: CHROME_MAC }), { system: "macOS", appKey: null, browser: "Chrome" });
assert.deepEqual(sessionKind({ device: "Chrome on Windows" }), { os: "windows", client: "chrome", kind: "browser" });
assert.deepEqual(sessionKind({ device: "Safari on iOS" }), { os: "iphone", client: "safari", kind: "phone" });
assert.deepEqual(sessionKind({ device: "Descall Desktop" }), { os: "windows", client: "descall", kind: "desktop" });
assert.equal(maskIp("85.105.1.2"), "85.105.•••.•••");
assert.equal(maskIp("unknown"), "");
const ordered = orderSessions([{ id: "x", lastActiveAt: ago(1) }, { id: "cur", current: true, lastActiveAt: ago(3) }, { id: "y", lastActiveAt: ago(0) }]);
assert.deepEqual(ordered.map((s) => s.id), ["cur", "y", "x"]);
assert.equal(lastSignIn([{ createdAt: ago(3) }, { createdAt: ago(1) }]), ago(1));
assert.equal(lastSignIn([]), null);

console.log("securityScore selftest: ok");
