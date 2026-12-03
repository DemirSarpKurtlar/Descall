"use strict";
// node backend/lib/accountSecurity/model.selftest.cjs
const assert = require("assert");
const m = require("./model");
const { buildAlertEmail, KINDS } = require("./alertEmail");

// prefs
assert.deepStrictEqual(m.prefsFromRow(null), { newDevice: true, failedAttempts: true, channel: "both" });
assert.deepStrictEqual(m.prefsFromRow({ alert_new_device: false, alert_failed: true, alert_channel: "email" }), { newDevice: false, failedAttempts: true, channel: "email" });
assert.equal(m.prefsFromRow({ alert_channel: "sms" }).channel, "both", "unknown channel -> default");
assert.deepStrictEqual(m.cleanPrefsPatch({ newDevice: false, channel: "app" }), { ok: true, patch: { alert_new_device: false, alert_channel: "app" } });
assert.equal(m.cleanPrefsPatch({ newDevice: "no" }).ok, false);
assert.equal(m.cleanPrefsPatch({ channel: "sms" }).ok, false);
assert.equal(m.cleanPrefsPatch({}).ok, false);
assert.equal(m.cleanPrefsPatch(null).ok, false);
assert.ok(m.wantsEmail({ channel: "both" }) && m.wantsApp({ channel: "both" }));
assert.ok(m.wantsEmail({ channel: "email" }) && !m.wantsApp({ channel: "email" }));
assert.ok(!m.wantsEmail({ channel: "app" }) && m.wantsApp({ channel: "app" }));

// devices
const CHROME_WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
const ELECTRON = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Descall/4.2.1 Chrome/156.0 Electron/45.2.3 Safari/537.36";
const IOS_APP = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
const IOS_SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const FIREFOX_MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14.5; rv:132.0) Gecko/20100101 Firefox/132.0";
assert.equal(m.deviceLabel(CHROME_WIN), "Chrome · Windows");
assert.equal(m.deviceLabel(ELECTRON), "Descall · Windows");
assert.equal(m.deviceLabel(IOS_APP), "Descall · iPhone");
assert.equal(m.deviceLabel(IOS_SAFARI), "Safari · iPhone");
assert.equal(m.deviceLabel(FIREFOX_MAC), "Firefox · macOS");
assert.equal(m.deviceLabel(""), "Descall");
assert.equal(m.deviceKey({ deviceHash: "ABCDEF0123456789abcd", userAgent: CHROME_WIN }), "d:abcdef0123456789abcd");
assert.equal(m.deviceKey({ deviceHash: "not hex!", userAgent: CHROME_WIN }), "a:chrome-windows");
assert.equal(m.deviceKey({ userAgent: IOS_APP }), "a:descall-iphone");

// new device verdict
assert.deepStrictEqual(m.newDeviceVerdict({ key: "d:aa", known: [], sessionKeys: ["d:bb"] }), { alert: false, learn: true, reason: "first" });
assert.equal(m.newDeviceVerdict({ key: "d:aa", known: ["d:aa"] }).alert, false);
assert.equal(m.newDeviceVerdict({ key: "d:aa", known: ["d:bb"], sessionKeys: ["d:aa"] }).alert, false, "an open session counts as known");
assert.equal(m.newDeviceVerdict({ key: "d:cc", known: ["d:bb"], sessionKeys: ["d:aa"] }).alert, true);

// throttle
const book = new Map();
const t0 = 1_700_000_000_000;
assert.equal(m.allowAlert(book, "u1", "newDevice", t0), true);
assert.equal(m.allowAlert(book, "u1", "newDevice", t0 + 60_000), false, "within the window");
assert.equal(m.allowAlert(book, "u2", "newDevice", t0 + 60_000), true, "per account");
assert.equal(m.allowAlert(book, "u1", "failed", t0 + 60_000), true, "per kind");
let sent = 1;
for (let i = 1; i < 20; i += 1) if (m.allowAlert(book, "u1", "newDevice", t0 + i * 11 * 60_000)) sent += 1;
assert.equal(sent, m.THROTTLE.newDevice.perDay, "daily cap");
assert.equal(m.allowAlert(book, "u1", "newDevice", t0 + 25 * 3600_000), true, "next day");

// failure streak
const streaks = new Map();
assert.deepStrictEqual(m.noteFailure(streaks, "u1", t0), { count: 1, alert: false });
assert.deepStrictEqual(m.noteFailure(streaks, "u1", t0 + 1000), { count: 2, alert: false });
assert.deepStrictEqual(m.noteFailure(streaks, "u1", t0 + 2000), { count: 3, alert: true });
assert.deepStrictEqual(m.noteFailure(streaks, "u1", t0 + 3000), { count: 4, alert: false }, "only once per streak");
assert.deepStrictEqual(m.noteFailure(streaks, "u1", t0 + m.FAILED_WINDOW_MS + 5000), { count: 1, alert: false }, "window expired");

// sign-in methods and unlink rule
assert.deepStrictEqual(m.signInMethods({ hasPassword: true, googleLinked: true, passkeys: 2 }), ["password", "google", "passkey"]);
assert.deepStrictEqual(m.canUnlink("google", { hasPassword: false, googleLinked: true, appleLinked: false }), { ok: false, reason: "last_method" });
assert.deepStrictEqual(m.canUnlink("google", { hasPassword: false, googleLinked: true, appleLinked: true }), { ok: true });
assert.deepStrictEqual(m.canUnlink("apple", { hasPassword: true, googleLinked: false, appleLinked: true }), { ok: true });
assert.deepStrictEqual(m.canUnlink("apple", { hasPassword: true, appleLinked: false }), { ok: false, reason: "not_linked" });
assert.deepStrictEqual(m.canUnlink("github", {}), { ok: false, reason: "unknown" });
assert.equal(m.providerAfter("local", "google", true), "local+google");
assert.equal(m.providerAfter("local+google", "google", false), "local");
assert.equal(m.providerAfter("google", "google", false), "local");
assert.equal(m.providerAfter("apple+local", "google", true), "local+google+apple");

// trust + masks
const exp = m.trustExpiry(t0);
assert.equal(Date.parse(exp) - t0, m.TRUST_DAYS * 86400000);
assert.equal(m.isTrustActive({ expires_at: exp }, t0 + 1000), true);
assert.equal(m.isTrustActive({ expires_at: exp }, Date.parse(exp) + 1), false);
assert.equal(m.isTrustActive(null), false);
assert.equal(m.maskIp("85.105.12.34"), "85.105.•••.•••");
assert.equal(m.maskIp("::ffff:176.88.1.2"), "176.88.•••.•••");
assert.equal(m.maskIp("2a02:4e0:2d1::1"), "2a02:4e0:••••");
assert.equal(m.maskIp("unknown"), "");

// alert e-mails in every kind and two languages, no raw placeholders, no emoji
for (const kind of Object.keys(KINDS)) {
  for (const lang of ["tr", "en", "ru"]) {
    const mail = buildAlertEmail({ kind, lang, device: "Chrome · Windows", count: 3, provider: "Google", at: "2026-11-30T10:00:00Z", place: { country: "TR", city: "Istanbul" } });
    for (const part of [mail.subject, mail.text, mail.html]) {
      assert.ok(!/\{[a-z]+\}/i.test(part), `${kind}/${lang}: unfilled placeholder in ${part.slice(0, 80)}`);
      assert.ok(!/[\u{1F300}-\u{1FAFF}]/u.test(part), `${kind}/${lang}: emoji`);
    }
    assert.ok(mail.html.includes("/settings/security"), "links to the security page");
  }
}
const tr = buildAlertEmail({ kind: "newDevice", lang: "tr", device: "Firefox · macOS<script>", place: { country: "TR", city: "Izmir" } });
assert.ok(!tr.html.includes("<script>"), "escaped");
assert.ok(tr.subject.includes("yeni"), "Turkish subject");
assert.throws(() => buildAlertEmail({ kind: "nope" }));

console.log("accountSecurity model selftest: ok");
