"use strict";

/**
 * Regression (security audit 29 Nov 2026): POST /api/me/data-export asked for the password, or
 * the authenticator code when there is no password, and nothing at all from an account with
 * neither (Google / Apple sign-in without the authenticator app): a stolen session token was
 * enough for the full KVKK export. Such an account now confirms with the e-mail code of
 * POST /api/auth/email/reauth (single use, five wrong codes lock it), and an account with no
 * way to confirm gets 403 reauth_unavailable.
 * Run: node test/dataExportStepUp.integration.test.cjs
 */

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";

const assert = require("assert");
const http = require("http");
const express = require("express");
const { createFakeSupabase } = require("./fakeSupabase.cjs");
const { hashCode } = require("../lib/authCodes");

const users = [
  // Google account: no password, no authenticator app, verified e-mail.
  { id: "u-google", username: "gg", password_hash: null, email: "gg@example.com", email_confirmed_at: "2026-01-01T00:00:00Z", active_sessions: [{ id: "s-gg" }] },
  // No password, no authenticator app, no verified e-mail.
  { id: "u-bare", username: "bare", password_hash: null, email: null, email_confirmed_at: null, active_sessions: [{ id: "s-bare" }] },
];
const fake = createFakeSupabase({ users, auth_code_attempts: [] });
require.cache[require.resolve("../db/supabase")] = { id: "s", filename: "s", loaded: true, exports: fake };

// The export itself is not under test: a small stand-in.
let built = 0;
const dataExportPath = require.resolve("../lib/dataExport");
require.cache[dataExportPath] = {
  id: dataExportPath,
  filename: dataExportPath,
  loaded: true,
  exports: {
    buildExport: async (id) => {
      built += 1;
      return { filename: `export-${id}.json`, data: { account: { id } } };
    },
  },
};
const twoFactor = require("../lib/twoFactorService");
twoFactor.loadTotp = async () => ({ totp_enabled_at: null, totp_secret_enc: null });

const { signToken } = require("../config/jwt");
const app = express();
app.use(express.json());
app.use("/api/me", require("../routes/dataExport"));

(async () => {
  const srv = http.createServer(app);
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const post = async (who, body) => {
    const u = users.find((x) => x.username === who);
    const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/me/data-export`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${signToken({ id: u.id, username: who, sid: `s-${who}` })}` },
      body: JSON.stringify(body || {}),
    });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  try {
    let r = await post("gg", {});
    assert.strictEqual(r.status, 428, "no password and no authenticator: the session alone does not export");
    assert.strictEqual(r.body.code, "reauth_required");
    assert.strictEqual(r.body.method, "email");
    assert.strictEqual(built, 0);

    const row = fake._tables.users.rows.find((u) => u.id === "u-google");
    row.reauthentication_token = hashCode("482913");
    row.reauthentication_sent_at = new Date().toISOString();
    r = await post("gg", { emailCode: "000000" });
    assert.strictEqual(r.status, 401, "a wrong e-mail code is refused");
    assert.strictEqual(r.body.code, "bad_code");
    assert.strictEqual(built, 0);

    r = await post("gg", { emailCode: "482913" });
    assert.strictEqual(r.status, 200, "the right e-mail code exports");
    assert.strictEqual(built, 1);
    assert.strictEqual(row.reauthentication_token, null, "the code is single use");
    r = await post("gg", { emailCode: "482913" });
    assert.strictEqual(r.status, 401, "the same code does not work twice");
    assert.strictEqual(built, 1);

    r = await post("bare", {});
    assert.strictEqual(r.status, 403, "no way to confirm: refused");
    assert.strictEqual(r.body.code, "reauth_unavailable");
    assert.strictEqual(built, 1);
    console.log("dataExportStepUp integration: ok");
  } finally {
    srv.close();
  }
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
