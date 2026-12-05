"use strict";

/**
 * KVKK talepleri over real HTTP with the fake Supabase:
 *  - before the migration the list answers ready:false and every write 503 NOT_READY,
 *    and the automatic recorder stays quiet (never throws into the user flow);
 *  - section "privacyRequests" guards every route (sensitive: not in the legacy NULL default);
 *  - manual request: validation, 30-day deadline, assignee must hold the section,
 *    status / assignee change, notes, closure (note required), 409 on a closed one,
 *    every change audited without the person's name or contact;
 *  - contact masked in the list, shown in the detail;
 *  - automatic rows: data export (self / admin), deletion requested -> cancelled ->
 *    requested -> completed (row closed, name replaced, contact cleared, open manual
 *    deletion request gets a timeline line);
 *  - overdue filter + header numbers.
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
const KVKK = id(2); // admin with the privacyRequests section
const LEGACY = id(3); // admin_permissions NULL (pre-3.3.0): every section but the sensitive ones
const REP = id(4); // reports only
const ANNA = id(10);
const BORA = id(11);
const TOTP_ON = { totp_enabled_at: "2026-10-01T00:00:00.000Z", totp_secret_enc: "enc" };
const DAY = 86400000;
const now = Date.now();
const iso = (ms) => new Date(ms).toISOString();
const user = (uid, username, extra = {}) => ({ id: uid, username, display_name: username, is_admin: false, is_banned: false, active_sessions: [{ id: `s-${username}` }], created_at: iso(now - 300 * DAY), ...extra });

const missing = ["privacy_requests", "privacy_request_notes"];
const fake = createFakeSupabase(
  {
    users: [
      user(OWNER, "admin", { is_admin: true, ...TOTP_ON }),
      user(KVKK, "hukuk", { is_admin: true, admin_permissions: ["privacyRequests"], ...TOTP_ON }),
      user(LEGACY, "eski", { is_admin: true, admin_permissions: null, ...TOTP_ON }),
      user(REP, "rep", { is_admin: true, admin_permissions: ["reports"], ...TOTP_ON }),
      user(ANNA, "anna"),
      user(BORA, "bora"),
    ],
    privacy_requests: [],
    privacy_request_notes: [],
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
const recorder = require("../lib/privacyRequests");

function assert(cond, msg) {
  if (!cond) throw new Error("FAIL: " + msg);
}

const io = {
  to() {
    return { emit() {} };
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
  const hukuk = session(KVKK, "hukuk");
  const hukukStep = stepUpFor(KVKK, "hukuk");
  const owner = session(OWNER, "admin");
  const ownerStep = stepUpFor(OWNER, "admin");
  const L = "/api/admin/privacy-requests";
  try {
    /* ---- 1. section guard: sensitive, owner grants it ---- */
    for (const [tok, who] of [[session(REP, "rep"), "reports-only"], [session(LEGACY, "eski"), "legacy NULL"]]) {
      const r = await call(base, "GET", L, { token: tok });
      assert(r.status === 403 && r.body.section === "privacyRequests", `${who} admin refused ` + r.raw);
    }

    /* ---- 2. before the migration ---- */
    let r = await call(base, "GET", L, { token: hukuk });
    assert(r.status === 200 && r.body.ready === false && r.body.requests.length === 0, "not ready list " + r.raw);
    r = await call(base, "POST", L, { token: hukuk, stepUp: hukukStep, body: { kind: "access", summary: "copy please", subjectLabel: "Anna" } });
    assert(r.status === 503 && r.body.code === "NOT_READY", "write before migration " + r.raw);
    r = await call(base, "GET", `${L}/assignees`, { token: hukuk });
    assert(r.status === 503 && r.body.code === "NOT_READY", "assignees before migration");
    recorder.__reset();
    recorder.noteExport({ userId: ANNA, by: "self" });
    recorder.noteDeletionRequested({ userId: ANNA, via: "self" });
    await recorder.__flush();
    // The tables "appear" (migration applied) while the recorder is paused: it stays quiet for 10 min.
    missing.length = 0;
    recorder.noteExport({ userId: ANNA, by: "self" });
    await recorder.__flush();
    r = await call(base, "GET", `${L}?status=all`, { token: hukuk });
    assert(r.body.ready === true && r.body.requests.length === 0, "nothing logged while the table was missing or paused " + r.raw);
    recorder.__reset();

    /* ---- 3. manual request: validation ---- */
    r = await call(base, "POST", L, { token: hukuk, stepUp: hukukStep, body: { kind: "nope", summary: "x" } });
    assert(r.status === 400 && r.body.code === "INVALID", "invalid " + r.raw);
    const fields = r.body.fields.map((f) => f.field).sort().join();
    assert(fields === "kind,subject,summary", "field errors " + fields);
    r = await call(base, "POST", L, { token: hukuk, stepUp: hukukStep, body: { kind: "access", summary: "copy please", userId: id(999) } });
    assert(r.status === 400 && r.body.code === "UNKNOWN_USER", "unknown account " + r.raw);
    r = await call(base, "POST", L, { token: hukuk, stepUp: hukukStep, body: { kind: "access", summary: "copy please", subjectLabel: "A", assigneeId: REP } });
    assert(r.status === 400 && r.body.code === "NOT_ASSIGNABLE", "assignee without the section " + r.raw);
    r = await call(base, "POST", L, { token: hukuk, body: { kind: "access", summary: "copy please", subjectLabel: "A" } });
    assert(r.status === 403 && r.body.code === "STEP_UP_REQUIRED", "writes need step-up");

    /* ---- 4. create (received 25 days ago by post) ---- */
    const received = iso(now - 25 * DAY);
    r = await call(base, "POST", L, {
      token: hukuk,
      stepUp: hukukStep,
      body: { kind: "rectify", channel: "post", receivedAt: received, summary: "Wrong birth date on file", subjectLabel: "Anna Kaya", contact: "anna.kaya@mail.com", userId: ANNA },
    });
    assert(r.status === 201, "create " + r.raw);
    const reqId = r.body.request.id;
    assert(r.body.request.dueAt === iso(Date.parse(received) + 30 * DAY), "due = received + 30 days");
    assert(r.body.request.deadline.state === "soon" && r.body.request.status === "open", "5 days left = due soon " + JSON.stringify(r.body.request.deadline));
    assert(r.body.request.contact === "anna.kaya@mail.com", "detail shows the contact");
    assert(r.body.notes.length === 1 && r.body.notes[0].kind === "create" && r.body.notes[0].author === "hukuk", "create line");
    let audit = state.auditLog.find((e) => e.action === "privacy_request_create");
    assert(audit, "create audited");
    assert(!JSON.stringify(audit).includes("Anna Kaya") && !JSON.stringify(audit).includes("anna.kaya@"), "audit has no name or contact " + JSON.stringify(audit));

    r = await call(base, "GET", L, { token: hukuk });
    assert(r.body.requests.length === 1 && r.body.requests[0].contact === "a***@m***.com", "list masks the contact " + r.raw);
    assert(!r.raw.includes("anna.kaya@mail.com"), "no full contact in the list");
    assert(r.body.summary.open === 1 && r.body.summary.soon === 1 && r.body.summary.unassigned === 1, "header " + JSON.stringify(r.body.summary));

    /* ---- 5. assign (moves to in progress), status, note ---- */
    r = await call(base, "GET", `${L}/assignees`, { token: hukuk });
    const names = r.body.assignees.map((a) => a.username).sort().join();
    assert(names === "admin,hukuk", "only admins who hold the section (owner included) " + names);
    r = await call(base, "PATCH", `${L}/${reqId}`, { token: hukuk, stepUp: hukukStep, body: { assigneeId: KVKK } });
    assert(r.status === 200 && r.body.request.status === "in_progress" && r.body.request.assignee.username === "hukuk", "assign " + r.raw);
    r = await call(base, "PATCH", `${L}/${reqId}`, { token: hukuk, stepUp: hukukStep, body: { status: "waiting" } });
    assert(r.body.request.status === "waiting", "waiting");
    r = await call(base, "PATCH", `${L}/${reqId}`, { token: hukuk, stepUp: hukukStep, body: { status: "completed" } });
    assert(r.status === 400, "closing only through /close");
    r = await call(base, "POST", `${L}/${reqId}/notes`, { token: hukuk, stepUp: hukukStep, body: { body: "Asked for an ID copy by e-mail." } });
    assert(r.status === 201 && r.body.notes.some((n) => n.kind === "note" && n.body === "Asked for an ID copy by e-mail."), "note");
    const kinds = r.body.notes.map((n) => n.kind).join();
    assert(kinds === "create,status,assign,status,note", "timeline " + kinds);
    r = await call(base, "GET", `${L}?assignee=me`, { token: hukuk });
    assert(r.body.requests.length === 1, "assigned to me");
    r = await call(base, "GET", `${L}?assignee=none`, { token: hukuk });
    assert(r.body.requests.length === 0, "none unassigned");

    /* ---- 6. close ---- */
    r = await call(base, "POST", `${L}/${reqId}/close`, { token: hukuk, stepUp: hukukStep, body: { status: "completed", note: "" } });
    assert(r.status === 400, "closure note required");
    r = await call(base, "POST", `${L}/${reqId}/close`, { token: hukuk, stepUp: hukukStep, body: { status: "completed", note: "Birth date corrected, answered by post." } });
    assert(r.status === 200 && r.body.request.status === "completed" && r.body.request.deadline.closedLate === false, "closed on time " + r.raw);
    assert(r.body.request.closedBy.username === "hukuk" && r.body.request.closureNote.startsWith("Birth date"), "closure fields");
    r = await call(base, "POST", `${L}/${reqId}/close`, { token: hukuk, stepUp: hukukStep, body: { status: "rejected", note: "again please" } });
    assert(r.status === 409 && r.body.code === "CLOSED", "closed twice " + r.raw);
    r = await call(base, "PATCH", `${L}/${reqId}`, { token: hukuk, stepUp: hukukStep, body: { status: "open" } });
    assert(r.status === 409, "a closed request cannot change");
    audit = state.auditLog.find((e) => e.action === "privacy_request_close");
    assert(audit && audit.meta?.after?.status === "completed", "close audited");
    r = await call(base, "GET", `${L}/${id(77)}`, { token: hukuk });
    assert(r.status === 404, "unknown request");

    /* ---- 7. overdue ---- */
    r = await call(base, "POST", L, {
      token: owner,
      stepUp: ownerStep,
      body: { kind: "delete", channel: "email", receivedAt: iso(now - 40 * DAY), summary: "Delete everything about me", contact: "bora@example.com", userId: BORA },
    });
    assert(r.status === 201 && r.body.request.deadline.state === "overdue", "overdue on arrival " + r.raw);
    const boraManual = r.body.request.id;
    r = await call(base, "GET", `${L}?status=overdue`, { token: hukuk });
    assert(r.body.requests.length === 1 && r.body.requests[0].id === boraManual, "overdue filter");
    assert(r.body.summary.overdue === 1 && r.body.summary.closed30 === 1, "header overdue + closed " + JSON.stringify(r.body.summary));

    /* ---- 8. automatic rows ---- */
    recorder.noteExport({ userId: ANNA, by: "self" });
    recorder.noteExport({ userId: BORA, by: "admin", actor: { id: OWNER, username: "admin" } });
    await recorder.__flush();
    r = await call(base, "GET", `${L}?status=all&source=auto`, { token: hukuk });
    const exports = r.body.requests.filter((x) => x.kind === "access");
    assert(exports.length === 2 && exports.every((x) => x.status === "completed"), "two completed access rows " + r.raw);
    assert(exports.some((x) => x.source === "self_export" && x.user.username === "anna"), "self export");
    assert(exports.some((x) => x.source === "admin_export" && x.closedBy?.username === "admin"), "admin export");

    // Deletion: requested, cancelled by signing in, requested again (idempotent), completed.
    recorder.noteDeletionRequested({ userId: BORA, via: "self", purgeAfter: iso(now + 30 * DAY) });
    await recorder.__flush();
    recorder.noteDeletionCancelled({ userId: BORA });
    await recorder.__flush();
    recorder.noteDeletionRequested({ userId: BORA, via: "age_gate" });
    recorder.noteDeletionRequested({ userId: BORA, via: "age_gate" });
    await recorder.__flush();
    r = await call(base, "GET", `${L}?status=all&kind=delete`, { token: hukuk });
    const autoDel = r.body.requests.filter((x) => x.auto);
    assert(autoDel.length === 2, "one withdrawn + one open automatic deletion " + JSON.stringify(autoDel.map((x) => [x.source, x.status])));
    assert(autoDel.some((x) => x.status === "withdrawn" && x.source === "self_delete"), "cancelled by signing in");
    const open = autoDel.find((x) => x.status === "in_progress");
    assert(open && open.source === "age_gate", "age gate closure, requested once");

    recorder.noteDeletionCompleted({ userId: BORA, anonymizedUsername: "deleted_abc123" });
    await recorder.__flush();
    r = await call(base, "GET", `${L}/${open.id}`, { token: hukuk });
    assert(r.body.request.status === "completed" && r.body.request.subjectLabel === "deleted_abc123", "completed + name replaced " + r.raw);
    assert(r.body.notes.some((n) => n.kind === "auto" && n.meta.code === "deletion_completed"), "completed line");
    r = await call(base, "GET", `${L}/${boraManual}`, { token: hukuk });
    assert(r.body.request.contact === null && r.body.request.subjectLabel === "deleted_abc123", "manual row loses name + contact " + r.raw);
    assert(r.body.notes.some((n) => n.kind === "auto" && n.meta.code === "account_deleted"), "manual deletion request gets the line");
    assert(r.body.notes.some((n) => n.kind === "auto" && n.meta.code === "deletion_requested"), "and the requested line");
    assert(r.body.request.status !== "completed", "a manual request still needs its own closure");

    /* ---- 9. a recorder failure never throws into the caller ---- */
    let threw = false;
    try {
      recorder.noteExport({ userId: "not-a-uuid", by: "self" });
      recorder.noteDeletionCompleted(null);
    } catch {
      threw = true;
    }
    await recorder.__flush();
    assert(!threw, "fire-and-forget");

    console.log("privacyRequests.integration.test: ok");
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
