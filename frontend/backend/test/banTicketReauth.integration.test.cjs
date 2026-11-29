"use strict";

/**
 * Regression (security audit 29 Nov 2026): requireAuth answers a banned account's session with
 * a ban ticket, and the ticket alone exported the KVKK data and deleted the account. A stolen
 * session token was therefore enough for both. Export and delete now confirm the owner again:
 * the password (banExperience.integration.test.cjs), or for an account without one the e-mail
 * code of POST /api/auth/ban/reauth-code (single use, wrong codes refused), and an account with
 * neither a password nor a verified e-mail gets 403 reauth_unavailable.
 * Run: node test/banTicketReauth.integration.test.cjs
 */

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
process.env.RESEND_API_KEY = "test-resend-key";
process.env.FEEDBACK_EMAIL_FROM = "support@descall.com";

const assert = require("assert");
const http = require("http");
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

const GOOGLE = "00000000-0000-4000-8000-0000000000a1";
const BARE = "00000000-0000-4000-8000-0000000000a2";
const banned = {
  is_banned: true,
  ban_category: "spam",
  ban_reason: "Spam",
  ban_message: null,
  banned_at: "2026-11-20T10:00:00.000Z",
  banned_by: null,
  ban_expires_at: null,
};
const fake = createFakeSupabase({
  users: [
    // Google sign-in: no password, verified e-mail.
    { id: GOOGLE, username: "googler", password_hash: null, email: "googler@example.com", email_confirmed_at: "2026-01-01T00:00:00.000Z", active_sessions: [{ id: "s-g" }], ...banned },
    // No password and no verified e-mail.
    { id: BARE, username: "bare", password_hash: null, email: null, email_confirmed_at: null, active_sessions: [{ id: "s-b" }], ...banned },
  ],
  ban_appeals: [],
  auth_code_attempts: [],
});
const supabasePath = require.resolve("../db/supabase");
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

// The export content is not under test here.
let exported = 0;
const dataExportPath = require.resolve("../lib/dataExport");
require.cache[dataExportPath] = {
  id: dataExportPath,
  filename: dataExportPath,
  loaded: true,
  exports: {
    buildExport: async (id) => {
      exported += 1;
      return { filename: `export-${id}.json`, data: { account: { id } } };
    },
  },
};
require("../lib/twoFactorService").loadTotp = async () => ({ totp_enabled_at: null, totp_secret_enc: null });

const express = require("express");
const { signBanTicket } = require("../config/jwt");
const app = express();
app.use(express.json());
app.use("/api/auth", require("../routes/auth"));

(async () => {
  const srv = http.createServer(app);
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${srv.address().port}/api/auth`;
  const call = async (method, path, ticket, body) => {
    const r = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${ticket}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  const row = (id) => fake._tables.users.rows.find((u) => u.id === id);
  try {
    const g = signBanTicket({ id: GOOGLE });
    let r = await call("GET", "/ban/status", g);
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.reauth?.method, "email", "the ban screen learns how to confirm");
    assert.ok(/^go•+@example\.com$/.test(r.body.reauth.emailHint || ""), `masked address ${r.body.reauth.emailHint}`);

    r = await call("GET", "/ban/export", g);
    assert.strictEqual(r.status, 428, "the ticket alone never exports (old GET)");
    r = await call("POST", "/ban/export", g, {});
    assert.strictEqual(r.status, 428, "the ticket alone never exports");
    assert.strictEqual(r.body.code, "reauth_required");
    assert.strictEqual(r.body.method, "email");
    r = await call("POST", "/ban/delete", g, { confirm: "DELETE" });
    assert.strictEqual(r.status, 428, "the ticket alone never deletes");
    assert.ok(!row(GOOGLE).deletion_requested_at, "not deleted");
    assert.strictEqual(exported, 0);

    r = await call("POST", "/ban/reauth-code", g, {});
    assert.strictEqual(r.status, 200, "the code is sent " + JSON.stringify(r.body));
    const mail = sentEmails.find((m) => m.to[0] === "googler@example.com");
    assert.ok(mail, "an e-mail went to the verified address");
    const code = /\b(\d{6})\b/.exec(mail.text)?.[1];
    assert.ok(code, "the e-mail has a 6-digit code");

    r = await call("POST", "/ban/export", g, { code: code === "000000" ? "111111" : "000000" });
    assert.strictEqual(r.status, 401, "a wrong code is refused");
    assert.strictEqual(exported, 0);
    r = await call("POST", "/ban/export", g, { code });
    assert.strictEqual(r.status, 200, "the right code exports " + JSON.stringify(r.body));
    assert.strictEqual(exported, 1);
    r = await call("POST", "/ban/delete", g, { confirm: "DELETE", code });
    assert.strictEqual(r.status, 401, "the code is single use");
    assert.ok(!row(GOOGLE).deletion_requested_at, "not deleted with a used code");

    sentEmails.length = 0;
    r = await call("POST", "/ban/reauth-code", g, {});
    assert.strictEqual(r.status, 200);
    const code2 = /\b(\d{6})\b/.exec(sentEmails[0]?.text || "")?.[1];
    r = await call("POST", "/ban/delete", g, { confirm: "DELETE", code: code2 });
    assert.strictEqual(r.status, 200, "a fresh code deletes " + JSON.stringify(r.body));
    assert.ok(row(GOOGLE).deletion_requested_at, "deletion requested");

    const b = signBanTicket({ id: BARE });
    r = await call("POST", "/ban/export", b, {});
    assert.strictEqual(r.status, 403, "no password and no verified e-mail: refused");
    assert.strictEqual(r.body.code, "reauth_unavailable");
    r = await call("POST", "/ban/delete", b, { confirm: "DELETE" });
    assert.strictEqual(r.status, 403);
    r = await call("POST", "/ban/reauth-code", b, {});
    assert.strictEqual(r.status, 409, "no e-mail to send a code to");
    assert.strictEqual(exported, 1);
    assert.ok(!row(BARE).deletion_requested_at);
    console.log("banTicketReauth integration: ok");
  } finally {
    srv.close();
  }
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
