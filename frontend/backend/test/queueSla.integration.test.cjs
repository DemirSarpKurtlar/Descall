"use strict";

/**
 * Kuyruk SLA'ları over real HTTP with the fake Supabase: every admin reads the
 * counts strip (section "overview"), the four queues count open / due soon / overdue
 * against their targets, a missing table reads "not ready" without failing the rest,
 * the timings (median / p90) come from the 7 / 30-day windows, only the owner changes
 * the targets (step-up, settings history + audit "queue_sla_targets"), and
 * Genel Bakış carries the same strip.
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
const REP = id(2); // admin with the reports section only
const KAAN = id(10);
const TOTP_ON = { totp_enabled_at: "2026-10-01T00:00:00.000Z", totp_secret_enc: "enc" };
const now = Date.now();
const hoursAgo = (h) => new Date(now - h * 3600000).toISOString();
const user = (uid, username, extra = {}) => ({ id: uid, username, display_name: username, is_admin: false, is_banned: false, active_sessions: [{ id: `s-${username}` }], created_at: hoursAgo(5000), ...extra });

const missing = ["flagged_messages"];
const fake = createFakeSupabase(
  {
    users: [user(OWNER, "admin", { is_admin: true, ...TOTP_ON }), user(REP, "rep", { is_admin: true, admin_permissions: ["reports"], ...TOTP_ON }), user(KAAN, "kaan")],
    user_reports: [
      { id: id(100), target_id: KAAN, status: "open", created_at: hoursAgo(2) },
      { id: id(101), target_id: KAAN, status: "open", created_at: hoursAgo(20) }, // 20 / 24 h: due soon
      { id: id(102), target_id: KAAN, status: "open", created_at: hoursAgo(30) }, // overdue
      { id: id(103), target_id: KAAN, status: "resolved", created_at: hoursAgo(50), assigned_at: hoursAgo(49), resolved_at: hoursAgo(40) },
      { id: id(104), target_id: KAAN, status: "dismissed", created_at: hoursAgo(10), resolved_at: hoursAgo(6) },
    ],
    user_report_notes: [{ target_id: KAAN, created_at: hoursAgo(9) }],
    ban_appeals: [
      { id: id(200), status: "pending", created_at: hoursAgo(40) }, // 40 / 48 h: due soon
      { id: id(201), status: "approved", created_at: hoursAgo(30), decided_at: hoursAgo(26) },
    ],
    user_feedback: [
      { id: id(300), status: "new", created_at: hoursAgo(80), admin_replies: [] }, // overdue at 72 h
      { id: id(301), status: "in_progress", created_at: hoursAgo(5), admin_replies: [{ isAdmin: true, internal: true, created_at: hoursAgo(4) }] },
      { id: id(302), status: "resolved", created_at: hoursAgo(30), updated_at: hoursAgo(20), admin_replies: [{ isAdmin: true, created_at: hoursAgo(28) }, { type: "system", status: "resolved", created_at: hoursAgo(20) }] },
    ],
    system_settings: [],
    admin_audit: [],
  },
  { missingTables: missing }
);
const supabasePath = require.resolve("../db/supabase");
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const express = require("express");
const { signToken, signStepUpToken } = require("../config/jwt");
const adminRouter = require("../routes/admin");
const state = require("../runtime/sharedState");

function assert(cond, msg) {
  if (!cond) throw new Error("FAIL: " + msg);
}

const emitted = [];
const io = {
  to(room) {
    return { emit: (event, payload) => emitted.push({ room, event, payload }) };
  },
  in() {
    return { fetchSockets: async () => [] };
  },
  sockets: { sockets: new Map(), adapter: { rooms: new Map() } },
};

async function startServer() {
  const app = express();
  app.use(express.json());
  app.set("io", io);
  app.use("/api/admin", adminRouter);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

async function call(base, method, path, { body, token, stepUp } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(stepUp ? { "X-Admin-Step-Up": stepUp } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const raw = await res.text();
  let json = {};
  try {
    json = JSON.parse(raw);
  } catch {
    json = {};
  }
  return { status: res.status, body: json, raw };
}

const session = (uid, username) => signToken({ id: uid, username, sid: `s-${username}` });
const stepUpFor = (uid, username) => signStepUpToken({ id: uid, sid: `s-${username}` });

async function run() {
  const { server, base } = await startServer();
  const owner = session(OWNER, "admin");
  const ownerStep = stepUpFor(OWNER, "admin");
  const rep = session(REP, "rep");
  const repStep = stepUpFor(REP, "rep");
  try {
    /* ---- 1. counts strip: every admin (section overview) ---- */
    let r = await call(base, "GET", "/api/admin/queues/sla", { token: rep });
    assert(r.status === 200, "rep reads the strip " + r.raw);
    assert(r.body.canEdit === false, "only the owner edits");
    assert(JSON.stringify(r.body.targets) === JSON.stringify({ reports: 24, appeals: 48, flagged: 24, feedback: 72 }), "default targets " + JSON.stringify(r.body.targets));
    assert(r.body.limits.min === 1 && r.body.limits.max === 720, "limits");
    const q = r.body.queues;
    assert(q.reports.ready && q.reports.open === 3 && q.reports.ok === 1 && q.reports.soon === 1 && q.reports.overdue === 1, "reports strip " + JSON.stringify(q.reports));
    assert(q.reports.oldestAt === hoursAgo(30), "oldest open report");
    assert(q.appeals.open === 1 && q.appeals.soon === 1 && q.appeals.overdue === 0, "appeals strip " + JSON.stringify(q.appeals));
    assert(q.feedback.open === 2 && q.feedback.overdue === 1 && q.feedback.ok === 1, "feedback strip " + JSON.stringify(q.feedback));
    assert(q.flagged.ready === false, "missing table = not ready, others still answer");
    r = await call(base, "GET", "/api/admin/queues/sla");
    assert(r.status === 401, "needs a session");

    /* ---- 2. timings ---- */
    r = await call(base, "GET", "/api/admin/queues/sla/stats?days=7", { token: rep });
    assert(r.status === 200 && r.body.days === 7, "stats " + r.raw);
    const rs = r.body.queues.reports;
    assert(rs.total === 5 && rs.waiting === 1, "reports window " + JSON.stringify(rs));
    // The case note (9 h ago) answers every report of that account filed before it: 101 (11 h),
    // 102 (21 h), 104 (1 h); 103 was assigned after 1 h. 100 (2 h old) still waits.
    assert(rs.firstResponse.n === 4 && rs.firstResponse.medianMs === 3600000 && rs.firstResponse.p90Ms === 21 * 3600000, "first response " + JSON.stringify(rs.firstResponse));
    assert(rs.resolution.n === 2 && rs.resolution.medianMs === 4 * 3600000 && rs.resolution.p90Ms === 10 * 3600000, "resolution " + JSON.stringify(rs.resolution));
    const fs = r.body.queues.feedback;
    assert(fs.firstResponse.n === 1 && fs.firstResponse.medianMs === 2 * 3600000, "internal notes do not count " + JSON.stringify(fs.firstResponse));
    assert(fs.resolution.medianMs === 10 * 3600000, "feedback resolution");
    assert(r.body.queues.appeals.resolution.medianMs === 4 * 3600000, "appeal decided after 4 h");
    assert(r.body.queues.flagged.ready === false, "flagged not ready");
    r = await call(base, "GET", "/api/admin/queues/sla/stats?days=999", { token: rep });
    assert(r.body.days === 7, "unknown window falls back to 7");

    /* ---- 3. targets: owner only, validated, history + audit ---- */
    r = await call(base, "PUT", "/api/admin/queues/sla/targets", { token: rep, stepUp: repStep, body: { targets: { reports: 12 } } });
    assert(r.status === 403 && r.body.code === "OWNER_ONLY", "non-owner refused " + r.raw);
    r = await call(base, "PUT", "/api/admin/queues/sla/targets", { token: owner, body: { targets: { reports: 12 } } });
    assert(r.status === 403 && r.body.code === "STEP_UP_REQUIRED", "write needs step-up " + r.raw);
    r = await call(base, "PUT", "/api/admin/queues/sla/targets", { token: owner, stepUp: ownerStep, body: { targets: { reports: 0 } } });
    assert(r.status === 400 && r.body.code === "INVALID_TARGET" && r.body.errorVars?.max === 720, "range refused, not clamped " + r.raw);
    r = await call(base, "PUT", "/api/admin/queues/sla/targets", { token: owner, stepUp: ownerStep, body: { targets: {} } });
    assert(r.status === 400 && r.body.code === "EMPTY_PATCH", "empty patch");
    r = await call(base, "PUT", "/api/admin/queues/sla/targets", { token: owner, stepUp: ownerStep, body: { targets: { reports: 12, feedback: "96" }, reason: "Daha hizli" } });
    assert(r.status === 200 && r.body.ok, "owner saves " + r.raw);
    assert(r.body.targets.reports === 12 && r.body.targets.feedback === 96 && r.body.targets.appeals === 48, "saved targets " + JSON.stringify(r.body.targets));
    assert(state.systemConfig.slaReportsHours === 12, "stored as a system setting");
    const audit = state.auditLog.find((e) => e.action === "queue_sla_targets");
    assert(audit, "audited");
    assert(emitted.some((e) => e.room === "admin-room" || /admin/.test(e.room)), "admin room told");

    /* ---- 4. the strip follows the new target ---- */
    r = await call(base, "GET", "/api/admin/queues/sla", { token: owner });
    assert(r.body.canEdit === true, "owner can edit");
    assert(r.body.queues.reports.targetHours === 12, "new target used");
    // 12 h target: 20 h and 30 h are overdue, 2 h is fine (9 h would be due soon).
    assert(r.body.queues.reports.overdue === 2 && r.body.queues.reports.ok === 1, "recount " + JSON.stringify(r.body.queues.reports));
    assert(r.body.queues.feedback.overdue === 0 && r.body.queues.feedback.soon === 1, "feedback at 96 h: 80 h is due soon " + JSON.stringify(r.body.queues.feedback));

    /* ---- 5. Genel Bakış carries the same strip ---- */
    r = await call(base, "GET", "/api/admin/overview", { token: owner });
    assert(r.status === 200, "overview " + r.status);
    assert(r.body.queues && r.body.queues.targets.reports === 12, "overview queues " + JSON.stringify(r.body.queues)?.slice(0, 200));
    assert(r.body.queues.queues.reports.overdue === 2, "overview strip counts");

    console.log("queueSla.integration.test: ok");
  } finally {
    server.close();
  }
}

run().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  }
);
