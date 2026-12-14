"use strict";

/**
 * Admin gap analysis Dec 2026, items 6 and 7, on the real /api/admin chain over the fake db:
 *  - Genel Bakış: many admins / tabs asking at once cost ONE database build, and a refresh
 *    inside the TTL costs none; per-viewer filtering still applies to the shared build.
 *  - Analitik: one build for parallel opens, users read once.
 *  - Removed legacy tools (friend graph, in-memory chat + export, DM block, old error log,
 *    /permissions) answer 410 LEGACY_TOOL_REMOVED to any admin, with no access_denied entry.
 * Runs with the caches ON (NODE_ENV is not "test" here), like production.
 */

process.env.NODE_ENV = "development";
process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.JWT_EXPIRES_IN = "7d";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
process.env.DB_BREAKER = "off";
process.env.CONNECT_WAVE = "off";

const http = require("http");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const OWNER = "00000000-0000-4000-8000-000000000001";
const LIMITED = "00000000-0000-4000-8000-000000000004";
const MEMBER = "00000000-0000-4000-8000-000000000005";

function user(id, username, extra = {}) {
  return { id, username, is_admin: false, created_at: new Date().toISOString(), active_sessions: [{ id: `s-${username}` }], ...extra };
}

const fake = createFakeSupabase({
  users: [
    user(OWNER, "admin", { is_admin: true, is_super_admin: true }),
    user(LIMITED, "annconly", { is_admin: true, admin_permissions: ["announcements"] }),
    user(MEMBER, "uye"),
  ],
  admin_audit: [],
  user_feedback: [{ id: "f1", status: "in_progress", username: "uye", message: "Mesaj sesi gelmiyor", updated_at: new Date().toISOString() }],
  user_reports: [],
  analytics_visitor_days: [],
  analytics_events: [],
});
const calls = {};
const db = {
  ...fake,
  from(name) {
    calls[name] = (calls[name] || 0) + 1;
    const q = fake.from(name);
    if (name === "users") {
      // The analytics read is the one that asks for first_message_at.
      const select = q.select.bind(q);
      q.select = (cols, opts) => {
        if (String(cols || "").includes("first_message_at")) calls.analyticsUsers = (calls.analyticsUsers || 0) + 1;
        return select(cols, opts);
      };
    }
    return q;
  },
};
const supabasePath = require.resolve("../db/supabase");
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: db };

const express = require("express");
const { signToken } = require("../config/jwt");
const adminRouter = require("../routes/admin");
const state = require("../runtime/sharedState");

function assert(cond, msg) {
  if (!cond) throw new Error("FAIL: " + msg);
}

async function startServer() {
  const app = express();
  app.use(express.json());
  app.set("io", { to: () => ({ emit() {} }), emit() {}, sockets: { sockets: new Map(), adapter: { rooms: new Map() } } });
  app.use("/api/admin", adminRouter);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

async function call(base, method, path, { body, token } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = {};
  try {
    json = await res.json();
  } catch {
    json = {};
  }
  return { status: res.status, body: json };
}

const session = (id, username) => signToken({ id, username, sid: `s-${username}` });
const delta = (table, before) => (calls[table] || 0) - (before[table] || 0);

(async () => {
  const { server, base } = await startServer();
  const owner = session(OWNER, "admin");
  const limited = session(LIMITED, "annconly");
  let exitCode = 0;
  try {
    /* ---- Genel Bakış: one build for many viewers ---- */
    let before = { ...calls };
    const many = await Promise.all([
      call(base, "GET", "/api/admin/overview", { token: owner }),
      call(base, "GET", "/api/admin/overview", { token: owner }),
      call(base, "GET", "/api/admin/overview", { token: limited }),
      call(base, "GET", "/api/admin/overview", { token: owner }),
    ]);
    assert(many.every((r) => r.status === 200), `overview: ${many.map((r) => r.status)}`);
    const feedbackPerBuild = delta("user_feedback", before);
    // 2 overview reads + the Kuyruk SLA'ları strip for the feedback queue (3 head counts + the oldest row).
    assert(feedbackPerBuild === 6, `one build for four parallel requests (user_feedback reads ${feedbackPerBuild})`);
    const ownerBody = many[0].body;
    const limitedBody = many[2].body;
    assert(ownerBody.product?.feedbackFocus?.id === "f1", "owner sees the feedback excerpt " + JSON.stringify(ownerBody.product));
    assert(limitedBody.product?.feedbackFocus == null, "limited admin still loses closed blocks on the shared build");
    assert(limitedBody.product?.feedbackInProgress === 1, "counts stay for the limited admin");
    assert(ownerBody.product?.feedbackFocus?.id === "f1", "filtering one viewer never touches the cached build");

    before = { ...calls };
    for (let i = 0; i < 3; i += 1) {
      const r = await call(base, "GET", "/api/admin/overview", { token: i % 2 ? limited : owner });
      assert(r.status === 200, `refresh ${i}`);
    }
    // (users is also read by the auth / permission chain, so the overview-only tables tell.)
    const overviewReads = ["user_feedback", "moderation_actions", "user_reports", "system_settings"].map((t) => delta(t, before));
    assert(overviewReads.every((x) => x === 0), `refresh within the TTL reads nothing: ${overviewReads}`);
    const overviewMod = require("../routes/adminOverview");
    assert(overviewMod.OVERVIEW_TTL_MS >= 15000 && overviewMod.OVERVIEW_TTL_MS <= 30000, "overview TTL 15-30 s");
    overviewMod.overviewCache.clear();
    before = { ...calls };
    assert((await call(base, "GET", "/api/admin/overview", { token: owner })).status === 200, "after clear");
    assert(delta("user_feedback", before) === 2, "a cleared cache builds again");

    /* ---- Analitik: one build, users read once ---- */
    before = { ...calls };
    const an = await Promise.all([1, 2, 3].map(() => call(base, "GET", "/api/admin/analytics", { token: owner })));
    assert(an.every((r) => r.status === 200 && r.body.totalSignups === 3), `analytics: ${an.map((r) => `${r.status}:${r.body.totalSignups}`)}`);
    assert(delta("analyticsUsers", before) === 1, `users read once for three opens: ${delta("analyticsUsers", before)}`);
    assert(delta("analytics_visitor_days", before) === 1, "visitor rows read once (no SQL function in the fake db)");
    assert(delta("analytics_events", before) === 1, "signup_started counted once");
    before = { ...calls };
    assert((await call(base, "GET", "/api/admin/analytics", { token: owner })).status === 200, "analytics again");
    assert(delta("analyticsUsers", before) === 0 && delta("analytics_events", before) === 0, "analytics reused within 5 minutes");
    const r403 = await call(base, "GET", "/api/admin/analytics", { token: limited });
    assert(r403.status === 403 && r403.body.section === "analytics", "analytics still needs its section");

    /* ---- removed legacy tools: 410 for any admin, no access_denied ---- */
    const deniedBefore = state.auditLog.filter((e) => e.action === "access_denied").length;
    for (const [method, path] of [
      ["GET", "/friends/graph"],
      ["GET", "/messages"],
      ["DELETE", "/messages/m1"],
      ["PATCH", "/messages/m1"],
      ["DELETE", "/messages/user/u1"],
      ["POST", "/messages/m1/flag"],
      ["GET", "/export/messages"],
      ["POST", "/dm/block"],
      ["POST", "/dm/unblock"],
      ["GET", "/errors"],
      ["POST", "/errors"],
      ["GET", "/errors/stats"],
      ["GET", "/errors/export?format=csv"],
      ["DELETE", "/errors/e1"],
      ["POST", "/errors/bulk-delete"],
      ["POST", "/errors/archive"],
      ["POST", "/errors/bulk-archive"],
      ["GET", "/permissions"],
    ]) {
      for (const token of [owner, limited]) {
        const r = await call(base, method, `/api/admin${path}`, { token, body: method === "GET" ? undefined : { userIdA: OWNER, userIdB: MEMBER, ids: ["e1"] } });
        assert(r.status === 410 && r.body.code === "LEGACY_TOOL_REMOVED" && r.body.errorKey === r.body.error, `${method} ${path}: ${r.status} ${JSON.stringify(r.body)}`);
      }
    }
    assert(state.dmBlockPairs.size === 0, "no in-memory DM block was written");
    assert(state.auditLog.filter((e) => e.action === "access_denied").length === deniedBefore, "old clients leave no access_denied rows");
    // Neighbours still work.
    let r = await call(base, "GET", "/api/admin/me/permissions", { token: limited });
    assert(r.status === 200, "me/permissions unchanged " + r.status);
    r = await call(base, "GET", "/api/admin/error-groups", { token: limited });
    assert(r.status === 403 && r.body.section === "errors", "Hata Kayıtları keeps its section " + JSON.stringify(r.body));

    // Owner report: sometimes only Genel Bakış loaded. A failed permissions read must be a
    // 503 the panel retries, never an empty list or a false "no access".
    {
      const perms = require("../lib/adminPermissions");
      // The permissions store sees an overloaded database (the rest of the app does not).
      const failing = {
        from() {
          const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } }) };
          return q;
        },
      };
      perms.__setDbForTests(failing);
      try {
        let r2 = await call(base, "GET", "/api/admin/me/permissions", { token: limited });
        assert(r2.status === 503 && r2.body.code === "PERMISSIONS_UNAVAILABLE", "failed read = 503 for a limited admin " + r2.status + " " + JSON.stringify(r2.body));
        r2 = await call(base, "GET", "/api/admin/error-groups", { token: limited });
        assert(r2.status === 503, "failed read on a section = 503, not 403 " + r2.status);
        r2 = await call(base, "GET", "/api/admin/me/permissions", { token: owner });
        assert(r2.status === 200 && Array.isArray(r2.body.sections) && r2.body.sections.includes("audit"), "the owner needs no row " + r2.status);
      } finally {
        perms.__setDbForTests(null);
      }
    }

    console.log("adminCaches.integration.test: ok");
  } catch (err) {
    console.error(err);
    exitCode = 1;
  } finally {
    server.close();
    // Background timers of production-mode modules must not keep the test alive.
    setTimeout(() => process.exit(exitCode), 50).unref();
    process.exitCode = exitCode;
  }
})();
