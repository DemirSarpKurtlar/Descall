"use strict";

/**
 * Hesabı yönet (Dec 2026), on the real /api/admin chain: only the owner account changes a
 * member's username, display name, e-mail or gives a temporary password; other admins get 403,
 * admin targets are refused even for the owner, every write needs the step-up, the temporary
 * password is shown once and never written to the audit, sessions stay, and before the
 * migration the temporary password is refused (NOT_READY) without touching the password.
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
      user(KAAN, "kaan", { display_name: "Kaan", email: null, email_confirmed_at: null, password_hash: null, google_id: "g-1", auth_provider: "google" }),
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

(async () => {
  const { server, base } = await startServer();
  try {
    /* only the owner */
    let r = await call(base, "GET", `/api/admin/people/${KAAN}/account`, { as: mod });
    assert(r.status === 403, `another admin cannot read it: ${r.status} ${r.raw.slice(0, 160)}`);
    r = await call(base, "POST", `/api/admin/people/${KAAN}/account/temp-password`, { as: mod });
    assert(r.status === 403, `another admin cannot set a temporary password: ${r.status}`);
    assert(!row(KAAN).password_hash, "nothing written");
    r = await call(base, "PATCH", `/api/admin/people/${KAAN}/account`, { as: mod, body: { username: "kaan2" } });
    assert(r.status === 403 && row(KAAN).username === "kaan", `another admin cannot rename: ${r.status}`);

    /* step-up on writes */
    r = await call(base, "PATCH", `/api/admin/people/${KAAN}/account`, { as: owner, stepUp: false, body: { username: "kaan2" } });
    assert(r.status === 403 && r.body.code === "STEP_UP_REQUIRED", `writes need the step-up: ${r.status} ${r.raw.slice(0, 160)}`);

    /* admin targets refused even for the owner; own account refused */
    r = await call(base, "GET", `/api/admin/people/${OTHER_ADMIN}/account`, { as: owner });
    assert(r.status === 403 && r.body.code === "ADMIN_PROTECTED", `admin target refused: ${r.status} ${r.raw.slice(0, 160)}`);
    r = await call(base, "POST", `/api/admin/people/${MOD}/account/temp-password`, { as: owner });
    assert(r.status === 403 && r.body.code === "ADMIN_PROTECTED", `no temporary password for an admin: ${r.status}`);
    r = await call(base, "PATCH", `/api/admin/people/${OWNER}/account`, { as: owner, body: { displayName: "x" } });
    assert(r.status === 400 && r.body.code === "SELF", `own account refused: ${r.status} ${r.raw.slice(0, 160)}`);

    /* read */
    r = await call(base, "GET", `/api/admin/people/${KAAN}/account`, { as: owner });
    assert(r.status === 200 && r.body.account.username === "kaan" && r.body.account.hasPassword === false && r.body.account.google === true, `owner reads: ${r.status} ${r.raw.slice(0, 200)}`);
    assert(!r.raw.includes("password_hash"), "no hash in the answer");
    assert(r.body.account.tempPassword.ready === true, "flag columns present");

    /* validation */
    for (const bad of ["admin", "Ad.min", "descall_team", "support"]) {
      r = await call(base, "PATCH", `/api/admin/people/${KAAN}/account`, { as: owner, body: { username: bad } });
      assert(r.status === 400 && r.body.code === "username_reserved" && r.body.field === "username", `reserved ${bad}: ${r.status} ${r.raw.slice(0, 160)}`);
    }
    r = await call(base, "PATCH", `/api/admin/people/${KAAN}/account`, { as: owner, body: { username: "AYSE" } });
    assert(r.status === 409 && r.body.code === "username_taken", `taken (case-insensitive): ${r.status} ${r.raw.slice(0, 160)}`);
    r = await call(base, "PATCH", `/api/admin/people/${KAAN}/account`, { as: owner, body: { email: "Ayse@Example.com" } });
    assert(r.status === 409 && r.body.code === "email_taken", `e-mail taken: ${r.status} ${r.raw.slice(0, 160)}`);
    r = await call(base, "PATCH", `/api/admin/people/${KAAN}/account`, { as: owner, body: { displayName: "Descall Team" } });
    assert(r.status === 400 && r.body.code === "display_name_reserved", `staff display name: ${r.status}`);
    r = await call(base, "PATCH", `/api/admin/people/${KAAN}/account`, { as: owner, body: {} });
    assert(r.status === 400 && r.body.code === "NO_CHANGES", `nothing to change: ${r.status}`);

    /* change all three, no cooldown, no code, sessions kept */
    const before = audits.length;
    r = await call(base, "PATCH", `/api/admin/people/${KAAN}/account`, { as: owner, body: { username: "kaan.new", displayName: "Kaan Yeni", email: "Kaan@Mail.com" } });
    assert(r.status === 200 && r.body.ok, `owner saves: ${r.status} ${r.raw.slice(0, 200)}`);
    const k = row(KAAN);
    assert(k.username === "kaan.new" && k.display_name === "Kaan Yeni" && k.email === "kaan@mail.com" && k.email_confirmed_at, "row updated, e-mail verified");
    assert(k.active_sessions.length === 1, "sessions stay signed in");
    const a = audits.slice(before).find((x) => x[2] === "admin_account_update");
    assert(a && a[0] === OWNER && a[3] === KAAN && a[4].fields.join(",") === "username,displayName,email" && a[4].fromUsername === "kaan", `audited: ${JSON.stringify(a)}`);
    const kinds = (state.notificationsByUser.get(KAAN) || []).map((n) => n.meta.kind);
    assert(["admin_username", "admin_displayName", "admin_email"].every((x) => kinds.includes(x)), `in-app notices: ${kinds}`);

    r = await call(base, "PATCH", `/api/admin/people/${KAAN}/account`, { as: owner, body: { email: "kaan@mail.com", emailVerified: false } });
    assert(r.status === 200 && !row(KAAN).email_confirmed_at, `unverify: ${r.status}`);

    /* temporary password before the migration: refused, nothing written */
    fakeOpts.missingColumns = { users: ["must_change_password", "temp_password_expires_at"] };
    r = await call(base, "GET", `/api/admin/people/${KAAN}/account`, { as: owner });
    assert(r.status === 200 && r.body.account.tempPassword.ready === false, `read degrades: ${r.status} ${r.raw.slice(0, 200)}`);
    r = await call(base, "POST", `/api/admin/people/${KAAN}/account/temp-password`, { as: owner });
    assert(r.status === 503 && r.body.code === "NOT_READY", `NOT_READY before the migration: ${r.status} ${r.raw.slice(0, 160)}`);
    assert(!row(KAAN).password_hash, "no password written without the flag");
    fakeOpts.missingColumns = {};

    /* temporary password: shown once, bcrypt 12, flag + 24 h, not in the audit */
    const before2 = audits.length;
    r = await call(base, "POST", `/api/admin/people/${KAAN}/account/temp-password`, { as: owner });
    assert(r.status === 200 && typeof r.body.password === "string" && r.body.password.length === 14, `temporary password: ${r.status} ${r.raw.slice(0, 160)}`);
    const pw = r.body.password;
    const k2 = row(KAAN);
    assert(k2.must_change_password === true, "flag on");
    const left = Date.parse(k2.temp_password_expires_at) - Date.now();
    assert(left > 23.9 * 3600e3 && left <= 24 * 3600e3, "expires in 24 hours");
    assert(/^\$2[aby]\$12\$/.test(k2.password_hash), "bcrypt cost 12");
    assert(await bcrypt.compare(pw, k2.password_hash), "hash matches");
    assert(k2.active_sessions.length === 1, "sessions still kept");
    const t = audits.slice(before2).find((x) => x[2] === "admin_account_temp_password");
    assert(t && !JSON.stringify(t).includes(pw), "audited without the password");
    assert(!JSON.stringify(fake._tables.admin_audit.rows).includes(pw), "durable audit has no password");
    const notice = (state.notificationsByUser.get(KAAN) || [])[0];
    assert(notice.meta.kind === "admin_password" && notice.type === "security_alert" && !JSON.stringify(notice).includes(pw), "notice without the password");
    assert(/temporary password/.test(notice.title) && notice.i18n?.title?.key === "bot.notify.securityAdminPasswordTitle", `notice text: ${JSON.stringify(notice).slice(0, 200)}`);
  } finally {
    server.close();
  }
  console.log("admin account manage integration: ok");
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
