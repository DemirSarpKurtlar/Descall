"use strict";

/**
 * Yönetici bildirimleri (lib/adminNotify + routes/adminNotify.js) over real HTTP with the fake
 * Supabase:
 *  - before the migration: prefs read-only (ready:false, PUT 503 NOT_READY), inbox in memory,
 *    deliveries still reach the section holders + owner (socket admin:notify, in-app, push)
 *  - recipients by section, throttle with "+N more", non-admins refused (403)
 *  - after the migration: prefs saved (no step-up code needed), quiet hours hold back push for
 *    info events and let critical through, inbox stored and marked read, test notification
 *  - hooks: reports (urgent + hot account), step-up failures, staff changes, audit big grant,
 *    database breaker, optional sources of other branches
 *  - push builders: iOS admin-notify text per language, critical = time-sensitive and passes
 *    Rahatsız etme; web push payload deep link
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
const REPORTS = id(2); // admin granted reports only
const SYSTEM = id(3); // admin granted system + security
const USER = id(9);

const TOTP_ON = { totp_enabled_at: "2026-10-01T00:00:00.000Z", totp_secret_enc: "enc" };
function user(uid, username, extra = {}) {
  return {
    id: uid,
    username,
    display_name: username,
    email: `${username}@example.com`,
    is_admin: false,
    is_banned: false,
    language: "en",
    active_sessions: [{ id: `s-${username}` }],
    created_at: "2026-01-01T00:00:00.000Z",
    ...extra,
  };
}
const users = () => [
  user(OWNER, "admin", { is_admin: true, language: "tr", ...TOTP_ON }),
  user(REPORTS, "raporcu", { is_admin: true, admin_permissions: ["reports"], ...TOTP_ON }),
  user(SYSTEM, "sistemci", { is_admin: true, admin_permissions: ["system", "security", "errors"], presence_status: "dnd", ...TOTP_ON }),
  user(USER, "ada"),
];

// Main database (auth, permissions): the notification tables exist.
const fake = createFakeSupabase({ users: users(), admin_notify_prefs: [], admin_notify_inbox: [] });
// The same accounts on a database without the migration.
const bare = createFakeSupabase({ users: users() }, { missingTables: ["admin_notify_prefs", "admin_notify_inbox"] });
const supabasePath = require.resolve("../db/supabase");
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const express = require("express");
const { signToken } = require("../config/jwt");
const adminRouter = require("../routes/admin");
const adminNotify = require("../lib/adminNotify");
const ios = require("../lib/iosAlertPush");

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
const pushes = [];
const inApp = [];
let clock = Date.parse("2026-12-05T10:00:00Z"); // 13:00 Istanbul
const deps = (db) => ({
  db,
  io,
  now: () => clock,
  push: async (ids, n) => pushes.push({ ids: [...ids].sort(), ...n }),
  inApp: (uid, entry) => inApp.push({ uid, ...entry }),
});
const settle = () => new Promise((r) => setTimeout(r, 20));
const live = (kind) => emitted.filter((e) => e.event === "admin:notify" && e.payload.kind === kind);

async function startServer() {
  const app = express();
  app.use(express.json());
  app.set("io", io);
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

async function run() {
  const { server, base } = await startServer();
  const tokR = session(REPORTS, "raporcu");
  const tokS = session(SYSTEM, "sistemci");
  const tokO = session(OWNER, "admin");
  try {
    /* ---- 0. off under NODE_ENV=test until a test enables it ---- */
    assert(adminNotify.emit("reportNew", {}) === false, "disabled in tests by default");
    let r0 = await adminNotify.notify("reportNew", {});
    assert(r0.skipped === "disabled", "notify skipped while disabled");

    /* ---- 1. before the migration ---- */
    adminNotify.__enableForTests(deps(bare));
    let r = await call(base, "GET", "/api/admin/notify/prefs", { token: tokR });
    assert(r.status === 200 && r.body.ready === false, "prefs read-only before the migration " + r.raw);
    const kinds = r.body.kinds.map((k) => k.kind);
    assert(kinds.includes("reportUrgent") && kinds.includes("reportHot"), "reports kinds listed");
    assert(!kinds.includes("dbBreakerOpen") && !kinds.includes("tokenAlert"), "other sections / owner-only kinds not listed");
    assert(r.body.kinds.find((k) => k.kind === "reportUrgent").push === true, "default push on for urgent");
    r = await call(base, "PUT", "/api/admin/notify/prefs", { token: tokR, body: { kinds: { reportNew: { push: true } } } });
    assert(r.status === 503 && r.body.code === "NOT_READY", "PUT 503 before the migration (and no step-up asked) " + r.raw);

    let out = await adminNotify.notify("reportUrgent", { vars: { reason: "threats", username: "leak" }, dedupeKey: "t:1" });
    assert(out.recipients.sort().join() === [OWNER, REPORTS].sort().join(), "urgent report: owner + reports holder " + JSON.stringify(out));
    assert(out.delivered.inbox === 2 && out.delivered.live === 2 && out.delivered.push === 2, "inbox + live + push " + JSON.stringify(out.delivered));
    const ev = live("reportUrgent");
    assert(ev.length === 2 && ev.every((e) => e.payload.vars.reason === "threats" && !("username" in e.payload.vars)), "socket payload: codes only");
    assert(ev.some((e) => e.room === `user:${REPORTS}`), "sent to the admin's own room");
    const ownerEntry = inApp.find((e) => e.uid === OWNER);
    assert(ownerEntry && ownerEntry.title === "Acil rapor" && ownerEntry.body === "Sebep: Tehdit. Hemen incele.", "in-app text in the owner's language " + JSON.stringify(ownerEntry));
    assert(inApp.find((e) => e.uid === REPORTS).body === "Reason: Threats. Review it now.", "in-app text in English");
    assert(pushes[0].kind === "reportUrgent" && pushes[0].severity === "critical" && pushes[0].tab === "reports", "push payload");
    r = await call(base, "GET", "/api/admin/notify/inbox", { token: tokR });
    assert(r.status === 200 && r.body.ready === false && r.body.items.length === 1 && r.body.unread === 1, "memory inbox " + r.raw);
    assert(r.body.items[0].tab === "reports" && r.body.items[0].severity === "critical", "inbox item shape");

    // Throttle: same key inside the window is held, the next one carries +N.
    out = await adminNotify.notify("reportUrgent", { vars: { reason: "doxxing" }, dedupeKey: "t:1" });
    assert(out.skipped === "throttled", "throttled");
    clock += 11 * 60 * 1000;
    out = await adminNotify.notify("reportUrgent", { vars: { reason: "doxxing" }, dedupeKey: "t:1" });
    assert(!out.skipped, "delivered after the window");
    assert(inApp.filter((e) => e.uid === REPORTS).pop().body === "Reason: Doxxing. Review it now. (+1 more)", "+1 more on the next delivery");

    // Section routing: the system holder gets the breaker, the reports holder does not.
    pushes.length = 0;
    adminNotify.noteBreaker({ from: "closed", to: "open" });
    adminNotify.noteBreaker({ from: "half_open", to: "open" });
    await settle();
    const brk = live("dbBreakerOpen");
    assert(brk.length === 2 && brk.every((e) => [`user:${OWNER}`, `user:${SYSTEM}`].includes(e.room)), "breaker: owner + system holder once " + JSON.stringify(brk.map((e) => e.room)));
    adminNotify.noteBreaker({ from: "half_open", to: "closed" });
    await settle();
    assert(live("dbBreakerRecovered").length === 2, "recovery once");

    // Non-admin refused.
    r = await call(base, "GET", "/api/admin/notify/inbox", { token: session(USER, "ada") });
    assert(r.status === 403, "non-admin refused " + r.status);

    /* ---- 2. after the migration ---- */
    adminNotify.__enableForTests(deps(fake));
    emitted.length = 0;
    pushes.length = 0;
    inApp.length = 0;
    r = await call(base, "GET", "/api/admin/notify/prefs", { token: tokR });
    assert(r.status === 200 && r.body.ready === true, "ready after the migration " + r.raw);
    r = await call(base, "PUT", "/api/admin/notify/prefs", { token: tokR, body: { kinds: { reportNew: { push: true } }, global: { quietStart: "00:00", quietEnd: "23:59", tz: "UTC" } } });
    assert(r.status === 200 && r.body.ready === true, "prefs saved without a step-up code " + r.raw);
    assert(r.body.global.quietStart === 0 && r.body.global.quietEnd === 1439 && r.body.global.tz === "UTC", "quiet hours echoed");
    assert(r.body.kinds.find((k) => k.kind === "reportNew").push === true, "reportNew push on");
    assert(fake._tables.admin_notify_prefs.rows.length === 2, "two rows stored (kind + global)");
    r = await call(base, "PUT", "/api/admin/notify/prefs", { token: tokR, body: { global: { quietStart: "29:00" } } });
    assert(r.status === 400 && r.body.code === "BAD_TIME", "bad time refused");
    r = await call(base, "PUT", "/api/admin/notify/prefs", { token: tokR, body: { kinds: { dmPeek: { push: true } } } });
    assert(r.status === 400 && r.body.code === "BAD_KIND", "unknown kind refused");

    // Info event in quiet hours: no push for the reports holder; the owner (no quiet hours, push off by default) none either.
    await adminNotify.notify("reportNew", { vars: { reason: "spam" } });
    assert(pushes.length === 0, "info: no push inside quiet hours " + JSON.stringify(pushes));
    assert(live("reportNew").length === 2, "still live in the panel");
    // Critical bypasses quiet hours.
    clock += 1000;
    await adminNotify.notify("reportUrgent", { vars: { reason: "self_harm" }, dedupeKey: "t:2" });
    assert(pushes.length === 1 && pushes[0].ids.includes(REPORTS), "critical: push through quiet hours");
    assert(fake._tables.admin_notify_inbox.rows.filter((x) => x.user_id === REPORTS).length === 2, "inbox stored in the table");

    r = await call(base, "GET", "/api/admin/notify/inbox", { token: tokR });
    assert(r.status === 200 && r.body.ready === true && r.body.items.length === 2 && r.body.unread === 2, "stored inbox " + r.raw);
    assert(r.body.items[0].kind === "reportUrgent", "newest first");
    r = await call(base, "POST", "/api/admin/notify/inbox/read", { token: tokR, body: { ids: [r.body.items[0].id] } });
    assert(r.status === 200, "mark one read " + r.raw);
    r = await call(base, "GET", "/api/admin/notify/inbox", { token: tokR });
    assert(r.body.unread === 1, "one left unread");
    r = await call(base, "POST", "/api/admin/notify/inbox/read", { token: tokR, body: { all: true } });
    r = await call(base, "GET", "/api/admin/notify/inbox", { token: tokR });
    assert(r.body.unread === 0, "all read");
    r = await call(base, "POST", "/api/admin/notify/inbox/read", { token: tokR, body: {} });
    assert(r.status === 400, "empty read body refused");

    // Test notification: only the caller.
    pushes.length = 0;
    r = await call(base, "POST", "/api/admin/notify/test", { token: tokS });
    assert(r.status === 200 && r.body.ok === true, "test sent " + r.raw);
    assert(pushes.length === 1 && pushes[0].ids.join() === SYSTEM && pushes[0].kind === "test", "test push to the caller only");
    r = await call(base, "POST", "/api/admin/notify/test", { token: tokS });
    assert(r.status === 429, "test throttled for 10 s");

    /* ---- 3. hooks ---- */
    emitted.length = 0;
    adminNotify.reportCreated({ reason: "child_safety", openCount: 3, targetId: USER });
    await settle();
    assert(live("reportUrgent").length === 2 && live("reportHot").length === 2, "urgent + hot account from one report");
    for (let i = 0; i < 3; i += 1) adminNotify.noteStepUp(REPORTS, false);
    await settle();
    const su = live("stepUpFailures");
    assert(su.length === 2 && su.every((e) => [`user:${OWNER}`, `user:${SYSTEM}`].includes(e.room)), "3 wrong codes: security holders " + JSON.stringify(su.map((e) => e.room)));
    adminNotify.noteAudit({ id: "a1", at: new Date(clock).toISOString(), action: "descoin_grant", actorId: REPORTS, meta: { amount: 10000 } });
    await settle();
    assert(live("economyBigGrant").length === 1 && live("economyBigGrant")[0].payload.vars.amount === 10000, "big grant to the economy holder (owner)");
    adminNotify.emit("staffChanged", { to: [REPORTS] });
    await settle();
    assert(live("staffChanged").length === 1 && live("staffChanged")[0].room === `user:${REPORTS}`, "staff change to that admin only");

    // Optional sources of other branches: attached when present, skipped when missing.
    let handler = null;
    const attached = adminNotify.attachOptionalSources((p) => {
      if (p === "../opsJobs") return { onAdminAlert: (fn) => (handler = fn) };
      throw Object.assign(new Error("Cannot find module"), { code: "MODULE_NOT_FOUND" });
    });
    assert(attached.join() === "../opsJobs" && typeof handler === "function", "opsJobs attached, the rest skipped");
    handler("jobFailed", { vars: { job: "backup" } });
    await settle();
    assert(live("jobFailed").length === 2 && live("jobFailed")[0].payload.vars.job === "backup", "ops job failure delivered");

    /* ---- 4. push builders ---- */
    const reqTr = ios.buildAlertRequest({ type: "admin-notify", kind: "reportUrgent", severity: "critical", vars: { reason: "threats" }, more: 2 }, "tr");
    assert(reqTr.body.aps.alert.title === "Acil rapor", "iOS title in Turkish " + JSON.stringify(reqTr.body.aps));
    assert(reqTr.body.aps.alert.body === "Sebep: Tehdit. Hemen incele. (+2 daha)", "iOS body with +N " + reqTr.body.aps.alert.body);
    assert(reqTr.body.aps["interruption-level"] === "time-sensitive" && reqTr.body.aps.sound === "default", "critical = time-sensitive");
    assert(reqTr.body.type === "admin-notify" && reqTr.body.tab === "reports" && reqTr.body.kind === "reportUrgent", "tap data");
    assert(reqTr.collapseId === "admin-notify-reportUrgent", "collapse id");
    const reqDe = ios.buildAlertRequest({ type: "admin-notify", kind: "signupSurge", severity: "info", vars: { count: 61 } }, "de");
    assert(reqDe.body.aps.alert.body === "61 neue Konten in der letzten Stunde.", "German plural " + reqDe.body.aps.alert.body);
    assert(!reqDe.body.aps["interruption-level"], "info: normal");
    assert(ios.buildAlertRequest({ type: "admin-notify", kind: "nope" }, "en") === null, "unknown kind dropped");

    const webPush = require("../lib/webPush");
    const dndInfo = await webPush.withoutDndRecipients([SYSTEM, OWNER], { type: "admin-notify", severity: "info" });
    assert(!dndInfo.includes(SYSTEM), "info: Rahatsız etme respected");
    const dndCrit = await webPush.withoutDndRecipients([SYSTEM, OWNER], { type: "admin-notify", severity: "critical" });
    assert(dndCrit.includes(SYSTEM), "critical passes Rahatsız etme");
    console.log("adminNotify.integration: ok");
  } finally {
    adminNotify.__disableForTests();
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
