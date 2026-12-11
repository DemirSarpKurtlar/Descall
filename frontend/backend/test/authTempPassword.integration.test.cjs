"use strict";

/**
 * Admin-set temporary password, sign-in side (lib/forcedPasswordChange.js): the right temporary
 * password answers passwordChangeRequired + a change token (no session); the change endpoint
 * refuses the same password, sets the new one, turns the flag off and signs in; an expired one
 * no longer signs in; the token does not work as a session or twice; before the migration the
 * login is unchanged.
 */

process.env.PASSWORD_HIBP = "0";
process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.JWT_EXPIRES_IN = "7d";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";

const http = require("http");
const bcrypt = require("bcryptjs");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const KAAN = "00000000-0000-4000-8000-0000000000a1";
const TEMP = "hT4q-8MzK-p2Wd";
const fakeOpts = { missingColumns: {} };
const fake = createFakeSupabase({ users: [] }, fakeOpts);
const supabasePath = require.resolve("../db/supabase");
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const express = require("express");
const authRouter = require("../routes/auth");

function assert(cond, msg) {
  if (!cond) throw new Error("FAIL: " + msg);
}

async function startServer() {
  const app = express();
  app.use(express.json());
  app.set("io", { sockets: { sockets: new Map() } });
  app.use("/api/auth", authRouter);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  return { server, base: `http://127.0.0.1:${server.address().port}/api/auth` };
}

async function post(base, urlPath, body, token) {
  const res = await fetch(base + urlPath, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body || {}),
  });
  let json = {};
  try {
    json = await res.json();
  } catch {
    json = {};
  }
  return { status: res.status, body: json, raw: JSON.stringify(json) };
}

async function seed({ expiresInMs = 3600e3, flag = true } = {}) {
  fake._tables.users.rows.length = 0;
  fake._tables.users.rows.push({
    id: KAAN,
    username: "kaan",
    password_hash: await bcrypt.hash(TEMP, 4),
    email: null,
    email_confirmed_at: null,
    two_factor_enabled: false,
    is_admin: false,
    active_sessions: [{ id: "old-session" }],
    must_change_password: flag,
    temp_password_expires_at: new Date(Date.now() + expiresInMs).toISOString(),
  });
}
const row = () => fake._tables.users.rows[0];

(async () => {
  const { server, base } = await startServer();
  try {
    await seed();
    let r = await post(base, "/login", { username: "kaan", password: TEMP });
    assert(r.status === 200 && r.body.passwordChangeRequired === true && r.body.changeToken && !r.body.token, `temp password asks for a new one: ${r.status} ${r.raw.slice(0, 200)}`);
    const changeToken = r.body.changeToken;

    // The change token is not a session.
    const me = await fetch(base + "/me", { headers: { Authorization: `Bearer ${changeToken}` } });
    assert(me.status === 401 || me.status === 403, `change token is refused as a session: ${me.status}`);

    // Wrong password still fails the normal way.
    r = await post(base, "/login", { username: "kaan", password: "wrong-password-1" });
    assert(r.status === 401 && !r.body.passwordChangeRequired, `wrong password: ${r.status}`);

    r = await post(base, "/password/change-required", { changeToken, newPassword: TEMP });
    assert(r.status === 400 && r.body.code === "same_password", `same as the temporary one: ${r.status} ${r.raw.slice(0, 160)}`);
    r = await post(base, "/password/change-required", { changeToken, newPassword: "short" });
    assert(r.status === 400 && r.body.code === "weak_password", `too short: ${r.status} ${r.raw.slice(0, 160)}`);
    r = await post(base, "/password/change-required", { changeToken: "nope", newPassword: "Yeni-sifre-2026" });
    assert(r.status === 401 && r.body.code === "CHANGE_TOKEN_INVALID", `bad token: ${r.status}`);

    r = await post(base, "/password/change-required", { changeToken, newPassword: "Yeni-sifre-2026" });
    assert(r.status === 200 && r.body.token && r.body.user, `new password signs in: ${r.status} ${r.raw.slice(0, 200)}`);
    assert(row().must_change_password === false && row().temp_password_expires_at === null, "flag off");
    assert(await bcrypt.compare("Yeni-sifre-2026", row().password_hash), "new hash stored");
    assert(/^\$2[aby]\$12\$/.test(row().password_hash), "bcrypt cost 12");
    assert(row().active_sessions.some((s) => s.id === "old-session"), "existing sessions are kept");

    r = await post(base, "/password/change-required", { changeToken, newPassword: "Baska-sifre-2026" });
    assert(r.status === 401 && r.body.code === "CHANGE_TOKEN_INVALID", `token works once (bound to the old hash): ${r.status}`);
    r = await post(base, "/login", { username: "kaan", password: TEMP });
    assert(r.status === 401, `temporary password no longer works: ${r.status}`);
    r = await post(base, "/login", { username: "kaan", password: "Yeni-sifre-2026" });
    assert(r.status === 200 && r.body.token && !r.body.passwordChangeRequired, `normal sign-in after the change: ${r.status}`);

    // Expired temporary password.
    await seed({ expiresInMs: -1000 });
    r = await post(base, "/login", { username: "kaan", password: TEMP });
    assert(r.status === 401 && r.body.code === "TEMP_PASSWORD_EXPIRED" && !r.body.token, `expired: ${r.status} ${r.raw.slice(0, 160)}`);

    // Before the migration: the flag columns are missing, sign-in is unchanged.
    await seed({ flag: false });
    fakeOpts.missingColumns = { users: ["must_change_password", "temp_password_expires_at"] };
    r = await post(base, "/login", { username: "kaan", password: TEMP });
    assert(r.status === 200 && r.body.token && !r.body.passwordChangeRequired, `login works before the migration: ${r.status} ${r.raw.slice(0, 160)}`);
    fakeOpts.missingColumns = {};
  } finally {
    server.close();
  }
  console.log("auth temp password integration: ok");
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
