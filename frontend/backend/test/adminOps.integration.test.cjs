"use strict";

/**
 * Yönetici Paneli › Operasyon over real HTTP with the fake Supabase: GET /admin/ops is
 * admin + section "ops" only, carries this node's jobs / breaker / rate limits / runtime,
 * and the Genel Bakış error number comes from Hata Kayıtları (error_logs), open issues only.
 *   node backend/test/adminOps.integration.test.cjs
 */

process.env.NODE_ENV = "test";
process.env.PASSWORD_HIBP = "0";
process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.JWT_EXPIRES_IN = "7d";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";

const http = require("http");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const OWNER = id(1);
const OPSADMIN = id(2);
const REPORTSADMIN = id(3);
const ELIF = id(10);
const TOTP_ON = { totp_enabled_at: "2026-10-01T00:00:00.000Z", totp_secret_enc: "enc" };
const user = (uid, username, extra = {}) => ({ id: uid, username, display_name: username, is_admin: false, active_sessions: [{ id: `s-${username}` }], language: "tr", created_at: "2025-01-01T00:00:00.000Z", ...extra });

const eg = require("../lib/errorGroups");
const minsAgo = (m) => new Date(Date.now() - m * 60e3).toISOString();
const errRows = [
  { id: "e1", message: "[11111111] TypeError: x is undefined", stack: "at a (app.js:1:1)", user_id: ELIF, timestamp: minsAgo(3), severity: "error" },
  { id: "e2", message: "[22222222] TypeError: x is undefined", stack: "at a (app.js:1:1)", user_id: OWNER, timestamp: minsAgo(12), severity: "error" },
  { id: "e3", message: "Ignored noise", stack: "", user_id: ELIF, timestamp: minsAgo(8), severity: "error" },
  { id: "e4", message: "Old one", stack: "", user_id: ELIF, timestamp: minsAgo(180), severity: "error" },
];

const fake = createFakeSupabase({
  users: [
    user(OWNER, "admin", { is_admin: true, ...TOTP_ON }),
    user(OPSADMIN, "demir", { is_admin: true, admin_permissions: ["ops"], ...TOTP_ON }),
    user(REPORTSADMIN, "other", { is_admin: true, admin_permissions: ["reports"], ...TOTP_ON }),
    user(ELIF, "elifk"),
  ],
  admin_audit: [],
  error_logs: errRows,
  error_group_state: [{ fingerprint: eg.fingerprint("Ignored noise", ""), status: "ignored" }],
});
const supabasePath = require.resolve("../db/supabase");
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const express = require("express");
const { signToken } = require("../config/jwt");
const adminRouter = require("../routes/admin");
const opsJobs = require("../lib/opsJobs");
const opsRateLimits = require("../lib/opsRateLimits");
const errorPulse = require("../lib/errorPulse");

function assert(cond, msg) {
  if (!cond) throw new Error("FAIL: " + msg);
}
const session = (uid, username) => signToken({ id: uid, username, sid: `s-${username}` });

async function call(base, method, path, { token } = {}) {
  const res = await fetch(base + path, { method, headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const raw = await res.text();
  let body = {};
  try {
    body = JSON.parse(raw);
  } catch {
    body = {};
  }
  return { status: res.status, body, raw };
}

async function run() {
  const app = express();
  app.use(express.json());
  app.use(opsRateLimits.tap());
  app.use("/api/admin", adminRouter);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const job = opsJobs.job("integrationJob", { everyMs: 60_000, where: "leader" });
    job.run(() => {});
    opsJobs.job("integrationSkip", { everyMs: 60_000, where: "leader" }).skip("not_leader");
    opsRateLimits.hit("socket:server-message", { code: "RATE_LIMITED" });

    /* ---- gate ---- */
    let r = await call(base, "GET", "/api/admin/ops");
    assert(r.status === 401, "needs a session");
    r = await call(base, "GET", "/api/admin/ops", { token: session(ELIF, "elifk") });
    assert(r.status === 403, "users refused");
    r = await call(base, "GET", "/api/admin/ops", { token: session(REPORTSADMIN, "other") });
    assert(r.status === 403 && r.body.code === "ADMIN_PERMISSION_DENIED" && r.body.section === "ops", "admins without ops refused " + r.raw);

    /* ---- the report ---- */
    r = await call(base, "GET", "/api/admin/ops", { token: session(OPSADMIN, "demir") });
    assert(r.status === 200, "ops admin reads " + r.raw);
    const self = r.body.nodes.find((n) => n.self);
    assert(self && self.node.id && self.node.leader === true, "this node, the leader on a single node");
    assert(r.body.nodes.length === 1, "single node: only itself");
    const ij = self.jobs.find((j) => j.name === "integrationJob");
    assert(ij && ij.runs === 1 && ij.status === "ok" && ij.where === "leader", "job row " + JSON.stringify(ij));
    assert(self.jobs.find((j) => j.name === "integrationSkip").status === "standby", "not the leader = standby");
    assert(self.limits.some((l) => l.name === "socket:server-message" && l.last5m >= 1), "socket limiter counted");
    assert(self.limits.some((l) => l.name === "burst:x") === false, "nothing invented");
    assert(["closed", "open", "half_open"].includes(self.breaker.state), "breaker state");
    assert(self.runtime.rssMb > 0 && "lagP99" in self.runtime && "sockets" in self.runtime, "runtime");
    assert(r.body.summary.nodes === 1 && typeof r.body.summary.level === "string", "summary");
    assert(!/elifk|demir/.test(r.raw), "no usernames in the report");

    /* ---- owner too (every section) ---- */
    r = await call(base, "GET", "/api/admin/ops", { token: session(OWNER, "admin") });
    assert(r.status === 200, "owner reads");

    /* ---- Genel Bakış errors = Hata Kayıtları open issues, last hour ---- */
    errorPulse.__resetForTests();
    const pulse = await errorPulse.lastHour(fake);
    assert(pulse && pulse.events === 2 && pulse.issues === 1 && pulse.users === 2, "pulse " + JSON.stringify(pulse));
    r = await call(base, "GET", "/api/admin/overview", { token: session(OWNER, "admin") });
    assert(r.status === 200, "overview " + r.raw.slice(0, 200));
    assert(r.body.system.errorsLastHour === 2 && r.body.system.errorIssuesLastHour === 1 && r.body.system.errorsKnown === true, "overview errors from error_logs " + JSON.stringify(r.body.system));
  } finally {
    server.close();
  }
}

run().then(
  () => {
    console.log("adminOps.integration.test ok");
    process.exit(0);
  },
  (err) => {
    console.error(err);
    process.exit(1);
  }
);
