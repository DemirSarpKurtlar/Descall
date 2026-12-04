"use strict";

/**
 * Ayarlar v4 Hesabım + Güvenlik (routes/accountSecurity.js, lib/accountSecurity/*):
 *   - before the migration: overview ready:false, writes 503 NOT_READY, sign-in unchanged
 *   - alert choices: validation, save, channel respected
 *   - new-device alert: learns on the first sign-in, alerts on a new device, throttled
 *   - three wrong passwords in a row = one alert
 *   - link / unlink Google (step-up, provider used elsewhere, never the last way in)
 *   - trusted device: skips the second step only on that device, cleared by "Temizle"
 *     and by a new password
 *   - freeze: password required, signs out everywhere, profile unavailable to others,
 *     next sign-in reactivates with a notice
 *   node backend/test/accountSecurity.integration.test.cjs
 */

process.env.PASSWORD_HIBP = "0";
process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.JWT_EXPIRES_IN = "7d";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
process.env.RESEND_API_KEY = "test-resend-key";
process.env.FEEDBACK_EMAIL_FROM = "support@descall.com";
process.env.GOOGLE_CLIENT_ID = "test-google-client";

const http = require("http");
const assert = require("node:assert/strict");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const sentEmails = [];
const realFetch = global.fetch;
global.fetch = async (url, opts) => {
  if (url === "https://api.resend.com/emails") {
    sentEmails.push(JSON.parse(opts.body));
    return { ok: true, json: async () => ({ id: "fake_email_id" }) };
  }
  return realFetch(url, opts);
};

const MIGRATION_TABLES = ["account_security", "user_known_devices", "user_trusted_devices"];
const fakeOpts = { missingTables: [...MIGRATION_TABLES] };
const fake = createFakeSupabase({ users: [] }, fakeOpts);
const supabasePath = require.resolve("../db/supabase");
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const express = require("express");
const authRouter = require("../routes/auth");
const security = require("../lib/accountSecurity");
const notices = [];
security.__setTransportForTests({ notice: (_io, userId, n) => notices.push({ userId: String(userId), ...n }) });
security.__googleVerify = async (token) => {
  if (token === "bad") throw new Error("bad token");
  return { sub: token, email_verified: true };
};

const D1 = "d_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const D2 = "d_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const D3 = "d_cccccccccccccccccccccccccccccccc";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

const users = () => fake._tables.users.rows;
const row = (username) => users().find((u) => u.username === username);
const table = (name) => (fake._tables[name] ? fake._tables[name].rows : []);
const flush = () => new Promise((r) => setTimeout(r, 60));
const mailsTo = (addr, re) => sentEmails.filter((m) => m.to[0] === addr && (!re || re.test(m.subject)));

(async () => {
  const app = express();
  app.use(express.json());
  app.set("io", { sockets: { sockets: new Map() }, to: () => ({ emit() {} }) });
  app.use("/api/auth", authRouter);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;

  async function call(method, path, { body, token, device, lang = "tr" } = {}) {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        "User-Agent": UA,
        "Accept-Language": lang,
        ...(device ? { "X-Descall-Device": device } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  }
  const login = (username, device, password = "password123") => call("POST", "/api/auth/login", { body: { username, password }, device });

  try {
    // ---- accounts ----
    for (const name of ["ayse", "mert"]) {
      const r = await call("POST", "/api/auth/register", {
        body: { username: name, password: "password123", termsAccepted: true, birthDate: "2000-01-15", email: `${name}@example.com` },
        device: D1,
      });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      row(name).email_confirmed_at = new Date().toISOString();
    }

    // ---- before the migration ----
    let r = await login("ayse", D1);
    assert.equal(r.status, 200, "sign-in works without the tables");
    let tok = r.body.token;
    r = await call("GET", "/api/auth/security/overview", { token: tok });
    assert.equal(r.status, 200);
    assert.equal(r.body.ready, false);
    assert.deepEqual(r.body.prefs, { newDevice: true, failedAttempts: true, channel: "both" });
    assert.equal(r.body.account.hasPassword, true);
    assert.equal(r.body.trusted.ready, false);
    assert.equal(r.body.providers.google.available, true);
    assert.ok(!JSON.stringify(r.body).includes("password_hash"), "no secrets");
    r = await call("PUT", "/api/auth/security/alerts", { token: tok, body: { newDevice: false } });
    assert.equal(r.status, 503);
    assert.equal(r.body.code, "NOT_READY");
    r = await call("POST", "/api/auth/security/freeze", { token: tok, body: { password: "password123" } });
    assert.equal(r.status, 503, "freeze waits for the migration");
    assert.equal(r.body.code, "NOT_READY");
    r = await call("GET", "/api/auth/security/overview", { token: tok });
    assert.equal(r.status, 200, "still signed in after a refused freeze");

    // ---- migration applied ----
    fakeOpts.missingTables = [];
    await new Promise((res) => setTimeout(res, 5));
    security.store.__setDbForTests(fake);

    r = await call("PUT", "/api/auth/security/alerts", { token: tok, body: { channel: "sms" } });
    assert.equal(r.status, 400);
    r = await call("PUT", "/api/auth/security/alerts", { token: tok, body: {} });
    assert.equal(r.status, 400);
    r = await call("PUT", "/api/auth/security/alerts", { token: tok, body: { newDevice: true, channel: "email" } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.prefs, { newDevice: true, failedAttempts: true, channel: "email" });
    r = await call("GET", "/api/auth/security/overview", { token: tok });
    assert.equal(r.body.ready, true);
    assert.equal(r.body.prefs.channel, "email");

    // ---- new-device alert ----
    sentEmails.length = 0;
    notices.length = 0;
    r = await login("ayse", D1);
    assert.equal(r.status, 200);
    tok = r.body.token;
    await flush();
    assert.equal(mailsTo("ayse@example.com").length, 0, "first sign-in after the migration only learns");
    assert.ok(table("user_known_devices").some((d) => d.device_key.startsWith("d:")), "device remembered");
    r = await login("ayse", D1);
    await flush();
    assert.equal(mailsTo("ayse@example.com").length, 0, "known device: no alert");
    r = await login("ayse", D2);
    assert.equal(r.status, 200);
    await flush();
    const alertMails = mailsTo("ayse@example.com", /yeni bir giriş/i);
    assert.equal(alertMails.length, 1, `new device alert: ${JSON.stringify(sentEmails.map((m) => m.subject))}`);
    assert.ok(alertMails[0].html.includes("Chrome · Windows"));
    assert.equal(notices.length, 0, "channel e-mail: no in-app notice");
    r = await login("ayse", D3);
    await flush();
    assert.equal(mailsTo("ayse@example.com", /yeni bir giriş/i).length, 1, "throttled within 10 minutes");

    // In-app channel only.
    r = await call("PUT", "/api/auth/security/alerts", { token: tok, body: { channel: "app" } });
    assert.equal(r.status, 200);

    // ---- wrong passwords ----
    sentEmails.length = 0;
    for (let i = 0; i < 3; i += 1) {
      r = await login("ayse", D1, "wrong-password");
      assert.equal(r.status, 401);
    }
    await flush();
    assert.equal(mailsTo("ayse@example.com").length, 0, "app channel: no e-mail");
    assert.equal(notices.filter((n) => n.titleKey === "bot.notify.securityFailedTitle").length, 1, "one in-app failed-attempt notice");
    r = await login("ayse", D1, "wrong-password");
    await flush();
    assert.equal(notices.filter((n) => n.titleKey === "bot.notify.securityFailedTitle").length, 1, "only once per streak");
    r = await call("PUT", "/api/auth/security/alerts", { token: tok, body: { channel: "both" } });
    assert.equal(r.status, 200);

    // ---- Google link / unlink ----
    sentEmails.length = 0;
    r = await call("POST", "/api/auth/security/link/github", { token: tok, body: {} });
    assert.equal(r.status, 404);
    r = await call("POST", "/api/auth/security/link/google", { token: tok, body: { credential: "g-ayse" } });
    assert.equal(r.status, 400, "password needed");
    assert.equal(r.body.code, "password_required");
    r = await call("POST", "/api/auth/security/link/google", { token: tok, body: { credential: "g-ayse", password: "nope" } });
    assert.equal(r.status, 401);
    r = await call("POST", "/api/auth/security/link/google", { token: tok, body: { credential: "bad", password: "password123" } });
    assert.equal(r.status, 401);
    assert.equal(r.body.code, "BAD_TOKEN");
    r = await call("POST", "/api/auth/security/link/google", { token: tok, body: { credential: "g-ayse", password: "password123" } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(row("ayse").google_id, "g-ayse");
    assert.match(String(row("ayse").auth_provider), /google/);
    await flush();
    assert.equal(mailsTo("ayse@example.com", /Google/).length, 1, "link e-mail");
    r = await call("GET", "/api/auth/security/overview", { token: tok });
    assert.equal(r.body.providers.google.linked, true);
    const mertTok = (await login("mert", D1)).body.token;
    r = await call("POST", "/api/auth/security/link/google", { token: mertTok, body: { credential: "g-ayse", password: "password123" } });
    assert.equal(r.status, 409);
    assert.equal(r.body.code, "PROVIDER_IN_USE");
    r = await call("POST", "/api/auth/security/unlink/google", { token: tok, body: { password: "password123" } });
    assert.equal(r.status, 200);
    assert.equal(row("ayse").google_id, null);
    r = await call("POST", "/api/auth/security/unlink/google", { token: tok, body: { password: "password123" } });
    assert.equal(r.status, 409);
    assert.equal(r.body.code, "NOT_LINKED");
    // Google-only account: Google is the last way in.
    row("mert").password_hash = null;
    row("mert").google_id = "g-mert";
    r = await call("POST", "/api/auth/security/unlink/google", { token: mertTok, body: {} });
    assert.equal(r.status, 409);
    assert.equal(r.body.code, "LAST_METHOD");
    assert.equal(row("mert").google_id, "g-mert", "kept");

    // ---- trusted device ----
    r = await call("POST", "/api/auth/security/trusted-device", { token: tok, body: { trust: true } });
    assert.equal(r.status, 400, "needs a second factor");
    assert.equal(r.body.code, "NO_SECOND_FACTOR");
    row("ayse").two_factor_enabled = true;
    r = await login("ayse", D1);
    assert.equal(r.body.requires2fa, true, "second step before trusting");
    r = await call("POST", "/api/auth/security/trusted-device", { token: tok, body: { trust: "yes" } });
    assert.equal(r.status, 400);
    r = await call("POST", "/api/auth/security/trusted-device", { token: tok, body: { trust: true } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(Date.parse(r.body.expiresAt) - Date.now() > 29 * 86400000);
    assert.equal(table("user_trusted_devices").length, 1);
    assert.ok(!JSON.stringify(table("user_trusted_devices")).includes(D1), "raw device id never stored");
    r = await call("GET", "/api/auth/security/overview", { token: tok });
    assert.equal(r.body.trusted.current, true);
    assert.equal(r.body.trusted.devices.length, 1);
    assert.equal(r.body.trusted.devices[0].label, "Chrome · Windows");
    r = await login("ayse", D1);
    assert.equal(r.status, 200);
    assert.ok(r.body.token && !r.body.requires2fa, "trusted device skips the second step");
    tok = r.body.token;
    r = await login("ayse", D2);
    assert.equal(r.body.requires2fa, true, "other device still asked");
    r = await login("ayse", undefined);
    assert.equal(r.body.requires2fa, true, "no device id: asked");
    table("user_trusted_devices")[0].expires_at = new Date(Date.now() - 1000).toISOString();
    r = await login("ayse", D1);
    assert.equal(r.body.requires2fa, true, "expired trust: asked again");
    r = await call("POST", "/api/auth/security/trusted-device", { token: tok, body: { trust: true } });
    assert.equal(r.status, 200);
    r = await call("DELETE", "/api/auth/security/trusted-devices", { token: tok });
    assert.equal(r.status, 200);
    r = await login("ayse", D1);
    assert.equal(r.body.requires2fa, true, "cleared: asked again");
    // A new password forgets trusted devices and records the time.
    r = await call("POST", "/api/auth/security/trusted-device", { token: tok, body: { trust: true } });
    assert.equal(r.status, 200);
    await security.onAccountChange({ req: { headers: {} }, user: { id: row("ayse").id, email: "ayse@example.com", email_confirmed_at: "x" }, kind: "password" });
    assert.equal(table("user_trusted_devices").filter((d) => d.user_id === row("ayse").id).length, 0);
    assert.ok(table("account_security").find((x) => x.user_id === row("ayse").id).password_changed_at);
    row("ayse").two_factor_enabled = false;

    // ---- freeze ----
    sentEmails.length = 0;
    r = await call("POST", "/api/auth/security/freeze", { token: tok, body: {} });
    assert.equal(r.status, 400);
    r = await call("POST", "/api/auth/security/freeze", { token: tok, body: { password: "wrong" } });
    assert.equal(r.status, 401);
    r = await call("POST", "/api/auth/security/freeze", { token: tok, body: { password: "password123" } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(row("ayse").active_sessions, [], "signed out everywhere");
    r = await call("GET", "/api/auth/security/overview", { token: tok });
    assert.equal(r.status, 401, "this session ended too");
    await flush();
    assert.equal(mailsTo("ayse@example.com", /dondur/i).length, 1, "freeze e-mail");
    r = await call("GET", `/api/auth/users/${row("ayse").id}`, { token: mertTok });
    assert.equal(r.status, 200);
    assert.equal(r.body.user.unavailable, true, "others see the account as unavailable");
    assert.equal(r.body.user.avatarUrl, null);
    // Next sign-in wakes it up.
    notices.length = 0;
    r = await login("ayse", D1);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    await flush();
    assert.equal(table("account_security").find((x) => x.user_id === row("ayse").id).frozen_at, null);
    assert.ok(notices.some((n) => n.titleKey === "bot.notify.securityReactivatedTitle"), "in-app notice");
    assert.equal(mailsTo("ayse@example.com", /yeniden etkin/i).length, 1, "reactivated e-mail");
    r = await call("GET", `/api/auth/users/${row("ayse").id}`, { token: mertTok });
    assert.notEqual(r.body.user.unavailable, true, "visible again");

    // Google-only freeze confirms with the username.
    r = await call("POST", "/api/auth/security/freeze", { token: mertTok, body: { confirmUsername: "someone" } });
    assert.equal(r.status, 400);
    assert.equal(r.body.code, "confirm_username");

    // Not signed in.
    r = await call("GET", "/api/auth/security/overview");
    assert.equal(r.status, 401);
    console.log("accountSecurity integration: ok");
  } finally {
    server.close();
  }
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
