"use strict";

/**
 * Hesap yönetimi tab (Dec 2026, owner pick draft A): /admin/accounts on the real /api/admin
 * chain. Owner only; lists every account (own + admins first) with filters and search; works
 * on the owner's own account (fixed "admin" username, own password with the current one,
 * other sessions closed) and on admins (temporary password chosen by the owner or random,
 * close all sessions, reset two-step); every write needs the step-up and is audited without
 * the password.
 */

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.JWT_EXPIRES_IN = "7d";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";

const http = require("http");
const bcrypt = require("bcryptjs");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const OWNER = "00000000-0000-4000-8000-000000000001";
const MOD = "00000000-0000-4000-8000-000000000002";
const OTHER_ADMIN = "00000000-0000-4000-8000-000000000003";
const KAAN = "00000000-0000-4000-8000-000000000004";
const AYSE = "00000000-0000-4000-8000-000000000005";

const totp = { totp_enabled_at: "2026-11-01T00:00:00.000Z", totp_secret_enc: "enc", totp_recovery_hashes: [], totp_last_step: null };
function user(id, username, extra = {}) {
  return { id, username, is_admin: false, active_sessions: [{ id: `s-${username}` }], descoin_balance: 0, ...totp, ...extra };
}

const fakeOpts = { missingColumns: {} };
const fake = createFakeSupabase(
  {
    users: [
      user(OWNER, "admin", { is_admin: true, is_super_admin: true }),
      user(MOD, "mod1", { is_admin: true, admin_permissions: ["moderation", "people", "reports"] }),
      user(OTHER_ADMIN, "mod2", { is_admin: true, admin_permissions: ["people"] }),
      user(KAAN, "kaan", { avatar_url: "https://x.example/k.png", display_name: "Kaan", email: null, email_confirmed_at: null, password_hash: null, google_id: "g-1", auth_provider: "google" }),
      user(AYSE, "ayse", { email: "ayse@example.com", email_confirmed_at: "2026-01-01T00:00:00.000Z" }),
    ],
    admin_audit: [],
  },
  fakeOpts
);
const supabasePath = require.resolve("../db/supabase");
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const state = require("../runtime/sharedState");
const audits = [];
const origAppend = state.appendAudit;
state.appendAudit = function (...args) {
  audits.push(args);
  return origAppend.apply(this, args);
};

const express = require("express");
const { signToken, signStepUpToken } = require("../config/jwt");
const adminRouter = require("../routes/admin");

function assert(cond, msg) {
  if (!cond) throw new Error("FAIL: " + msg);
}

const notices = [];
async function startServer() {
  const app = express();
  app.use(express.json());
  const io = {
    to: (room) => ({ emit: (ev, payload) => notices.push({ room, ev, payload }) }),
    emit() {},
    in: () => ({ fetchSockets: async () => [] }),
    fetchSockets: async () => [],
    sockets: { sockets: new Map(), adapter: { rooms: new Map() } },
  };
  app.set("io", io);
  app.use("/api/admin", adminRouter);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

async function call(base, method, path, { body, as, stepUp = true } = {}) {
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${signToken({ id: as.id, username: as.username, sid: `s-${as.username}` })}` };
  if (stepUp) headers["X-Admin-Step-Up"] = signStepUpToken({ id: as.id, sid: `s-${as.username}` });
  const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let json = {};
  try {
    json = await res.json();
  } catch {
    json = {};
  }
  return { status: res.status, body: json, raw: JSON.stringify(json) };
}

const owner = { id: OWNER, username: "admin" };
const mod = { id: MOD, username: "mod1" };
const row = (id) => fake._tables.users.rows.find((u) => u.id === id);


const emre = { id: OTHER_ADMIN, username: "mod2" };
(async () => {
  const { server, base } = await startServer();
  try {
    /* owner only */
    let r = await call(base, "GET", `/api/admin/accounts`, { as: mod });
    assert(r.status === 403, `another admin cannot list: ${r.status} ${r.raw.slice(0, 160)}`);
    r = await call(base, "POST", `/api/admin/accounts/${KAAN}/temp-password`, { as: mod, body: { password: "hello1234" } });
    assert(r.status === 403 && !row(KAAN).password_hash, `another admin cannot set one: ${r.status}`);

    /* list + filters + search */
    r = await call(base, "GET", `/api/admin/accounts`, { as: owner });
    assert(r.status === 200 && r.body.items.length === 5, `list: ${r.status} ${r.raw.slice(0, 200)}`);
    assert(r.body.items[0].id === OWNER && r.body.items[0].isSelf && r.body.items[0].isOwner, "own account first");
    assert(!r.raw.includes("password_hash") && !r.raw.includes("@example.com"), "no hashes or e-mail addresses in the list");
    r = await call(base, "GET", `/api/admin/accounts?filter=admins`, { as: owner });
    assert(r.status === 200 && r.body.items.length === 3 && r.body.items.every((x) => x.isAdmin || x.isOwner), `admins filter: ${r.raw.slice(0, 200)}`);
    r = await call(base, "GET", `/api/admin/accounts?filter=noEmail`, { as: owner });
    assert(r.status === 200 && r.body.items.some((x) => x.id === KAAN) && !r.body.items.some((x) => x.id === AYSE), `noEmail filter: ${r.raw.slice(0, 200)}`);
    r = await call(base, "GET", `/api/admin/accounts?q=${encodeURIComponent("@ays")}`, { as: owner });
    assert(r.status === 200 && r.body.items.length === 1 && r.body.items[0].id === AYSE, `search: ${r.raw.slice(0, 200)}`);
    r = await call(base, "GET", `/api/admin/accounts?q=${encodeURIComponent("a,b(c)")}`, { as: owner });
    assert(r.status === 200, `odd search text is safe: ${r.status}`);

    /* details work on the owner and on admins */
    r = await call(base, "GET", `/api/admin/accounts/${OWNER}`, { as: owner });
    assert(r.status === 200 && r.body.account.isSelf && r.body.account.isOwner && r.body.account.totp === true && r.body.account.sessions === 1, `own detail: ${r.status} ${r.raw.slice(0, 200)}`);
    r = await call(base, "GET", `/api/admin/accounts/${OTHER_ADMIN}`, { as: owner });
    assert(r.status === 200 && r.body.account.isAdmin && !r.body.account.isSelf, `admin detail: ${r.status} ${r.raw.slice(0, 200)}`);
    r = await call(base, "GET", `/api/admin/accounts/${KAAN}`, { as: owner });
    assert(r.body.account.avatarUrl === "https://x.example/k.png", "avatar");

    /* step-up on writes */
    r = await call(base, "PATCH", `/api/admin/accounts/${OTHER_ADMIN}`, { as: owner, stepUp: false, body: { displayName: "Emre" } });
    assert(r.status === 403 && r.body.code === "STEP_UP_REQUIRED", `step-up: ${r.status}`);

    /* rename an admin; the owner's username is fixed, display name is not */
    r = await call(base, "PATCH", `/api/admin/accounts/${OTHER_ADMIN}`, { as: owner, body: { displayName: "Emre Yildiz" } });
    assert(r.status === 200 && row(OTHER_ADMIN).display_name === "Emre Yildiz", `admin display name: ${r.status} ${r.raw.slice(0, 200)}`);
    r = await call(base, "PATCH", `/api/admin/accounts/${OWNER}`, { as: owner, body: { username: "demir" } });
    assert(r.status === 400 && r.body.code === "owner_username_fixed" && row(OWNER).username === "admin", `owner username fixed: ${r.status} ${r.raw.slice(0, 200)}`);
    r = await call(base, "PATCH", `/api/admin/accounts/${OWNER}`, { as: owner, body: { username: "admin", displayName: "Demir" } });
    assert(r.status === 200 && row(OWNER).display_name === "Demir", `owner display name: ${r.status} ${r.raw.slice(0, 200)}`);

    /* temporary password: chosen by the owner, or random; never for the owner */
    r = await call(base, "POST", `/api/admin/accounts/${OWNER}/temp-password`, { as: owner });
    assert(r.status === 400 && r.body.code === "SELF", `no temp password for yourself: ${r.status}`);
    r = await call(base, "POST", `/api/admin/accounts/${OTHER_ADMIN}/temp-password`, { as: owner, body: { password: "short" } });
    assert(r.status === 400 && r.body.code === "password_length", `too short: ${r.status} ${r.raw.slice(0, 160)}`);
    r = await call(base, "POST", `/api/admin/accounts/${OTHER_ADMIN}/temp-password`, { as: owner, body: { password: " spaced123" } });
    assert(r.status === 400 && r.body.code === "password_spaces", `spaces: ${r.status}`);
    const before = audits.length;
    r = await call(base, "POST", `/api/admin/accounts/${OTHER_ADMIN}/temp-password`, { as: owner, body: { password: "Emre-2026!" } });
    assert(r.status === 200 && r.body.chosen === true && r.body.password === "Emre-2026!", `chosen password: ${r.status} ${r.raw.slice(0, 160)}`);
    assert(row(OTHER_ADMIN).must_change_password === true && (await bcrypt.compare("Emre-2026!", row(OTHER_ADMIN).password_hash)), "chosen password stored as a hash, change required");
    const ta = audits.slice(before).find((x) => x[2] === "admin_account_temp_password");
    assert(ta && ta[4].chosen === true && ta[4].targetAdmin === true && !JSON.stringify(ta).includes("Emre-2026!"), `audited without the password: ${JSON.stringify(ta)}`);
    r = await call(base, "POST", `/api/admin/accounts/${AYSE}/temp-password`, { as: owner, body: {} });
    assert(r.status === 200 && r.body.chosen === false && r.body.password.length === 14, `random password: ${r.raw.slice(0, 160)}`);
    r = await call(base, "GET", `/api/admin/accounts?filter=temp`, { as: owner });
    assert(r.body.items.length === 2 && r.body.counts.temp === 2, `temp filter: ${r.raw.slice(0, 200)}`);

    /* own password: current + new */
    row(OWNER).password_hash = await bcrypt.hash("old-pass-1", 4);
    row(OWNER).active_sessions = [{ id: "s-admin" }, { id: "s-phone" }];
    r = await call(base, "POST", `/api/admin/accounts/me/password`, { as: owner, body: { current: "wrong", next: "new-pass-22" } });
    assert(r.status === 400 && r.body.code === "wrong_password", `wrong current: ${r.status}`);
    r = await call(base, "POST", `/api/admin/accounts/me/password`, { as: owner, body: { current: "old-pass-1", next: "new-pass-22", closeOthers: true } });
    assert(r.status === 200 && r.body.closedSessions === 1, `own password: ${r.status} ${r.raw.slice(0, 160)}`);
    assert(await bcrypt.compare("new-pass-22", row(OWNER).password_hash), "own password saved");
    assert(row(OWNER).active_sessions.length === 1 && row(OWNER).active_sessions[0].id === "s-admin", "this device stays, others closed");

    /* sessions + 2FA on an admin */
    row(OTHER_ADMIN).active_sessions = [{ id: "a" }, { id: "b" }];
    r = await call(base, "POST", `/api/admin/accounts/${OTHER_ADMIN}/sessions/revoke-all`, { as: owner });
    assert(r.status === 200 && r.body.removed === 2 && row(OTHER_ADMIN).active_sessions.length === 0, `revoke all: ${r.status} ${r.raw.slice(0, 160)}`);
    r = await call(base, "POST", `/api/admin/accounts/${OTHER_ADMIN}/two-factor/reset`, { as: owner });
    assert(r.status === 200 && !row(OTHER_ADMIN).totp_enabled_at && !row(OTHER_ADMIN).totp_secret_enc, `2fa reset: ${r.status}`);
    const kinds = (state.notificationsByUser.get(OTHER_ADMIN) || []).map((n) => n.meta.kind);
    assert(["admin_password", "admin_sessions", "admin_twoFactor"].every((k) => kinds.includes(k)), `notices: ${kinds}`);

    /* history */
    r = await call(base, "GET", `/api/admin/accounts/${OTHER_ADMIN}`, { as: owner });
    const acts = r.body.account.history.map((h) => h.action);
    assert(["admin_account_2fa_reset", "admin_account_sessions_revoke", "admin_account_temp_password", "admin_account_update"].every((a) => acts.includes(a)), `history: ${acts}`);
  } finally {
    server.close();
  }
  console.log("admin accounts tab integration: ok");
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
