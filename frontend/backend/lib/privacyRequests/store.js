"use strict";

/**
 * KVKK talepleri, database side. Rules: ./model.js. Tables (service role only):
 * privacy_requests, privacy_request_notes (supabase/migrations/20261206c_privacy_requests.sql).
 * Before the migration: reads answer { ready: false }, writes throw 503 NOT_READY,
 * and the automatic recorder stays quiet (one warning, then a 10 minute pause).
 */

const model = require("./model");
const perms = require("../adminPermissions");

const ROW_COLS =
  "id, kind, source, channel, user_id, subject_label, contact, received_at, due_at, status, assignee_id, summary, closure_note, closed_at, closed_by, auto_ref, meta, created_by, created_at, updated_at";
const LIST_LIMIT = 200;
const SUMMARY_LIMIT = 2000;
const SECTION = "privacyRequests";

let dbOverride = null;
const db = () => dbOverride || require("../../db/supabase");

function isMissing(error) {
  const code = String(error?.code || "");
  const msg = String(error?.message || "");
  return code === "42P01" || code === "PGRST205" || code === "42703" || /privacy_request/.test(msg) && /does not exist|schema cache|Could not find/i.test(msg);
}

function httpError(status, message, code, extra = {}) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  Object.assign(err, extra);
  return err;
}

function notReady() {
  return httpError(503, "Privacy requests are not set up yet (migration 20261206c_privacy_requests.sql).", "NOT_READY");
}

/** Throws NOT_READY for a missing table, the database error otherwise. */
function check(res) {
  if (res?.error) {
    if (isMissing(res.error)) throw notReady();
    throw httpError(500, res.error.message || "query failed", "DB_ERROR");
  }
  return res;
}

function nowIso() {
  return new Date().toISOString();
}

/** username / display name of the people a list mentions, one query. */
async function peopleOf(ids) {
  const unique = [...new Set(ids.filter(Boolean).map(String))];
  const out = new Map();
  if (!unique.length) return out;
  const res = await db().from("users").select("id, username, display_name, deleted_at").in("id", unique);
  for (const u of res?.data || []) {
    out.set(String(u.id), { id: String(u.id), username: u.username || null, displayName: u.display_name || null, deleted: Boolean(u.deleted_at) });
  }
  return out;
}

function peopleIdsOf(rows) {
  const ids = [];
  for (const r of rows) ids.push(r.user_id, r.assignee_id, r.closed_by);
  return ids;
}

/**
 * List + header numbers.
 * @returns {Promise<{ ready: boolean, requests: object[], summary: object|null, truncated?: boolean }>}
 */
async function list(rawFilter = {}, { actorId = null, now = Date.now() } = {}) {
  const f = model.cleanFilter(rawFilter);
  const iso = new Date(now).toISOString();
  let q = db().from("privacy_requests").select(ROW_COLS);
  if (f.status === "open") q = q.in("status", model.OPEN_STATUSES);
  else if (f.status === "overdue") q = q.in("status", model.OPEN_STATUSES).lt("due_at", iso);
  else if (f.status === "closed") q = q.in("status", model.CLOSED_STATUSES);
  if (f.kind) q = q.eq("kind", f.kind);
  if (f.source === "auto") q = q.neq("source", "manual");
  else if (f.source) q = q.eq("source", f.source);
  if (f.assignee === "me" && actorId) q = q.eq("assignee_id", actorId);
  else if (f.assignee === "none") q = q.is("assignee_id", null);
  if (f.search) {
    if (model.isUuid(f.search)) q = q.eq("user_id", f.search);
    else q = q.ilike("subject_label", `%${f.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
  }
  q = f.status === "open" || f.status === "overdue" ? q.order("due_at", { ascending: true }) : q.order("received_at", { ascending: false });
  const since = new Date(now - 30 * model.DAY_MS).toISOString();
  const [listRes, openRes, closedRes] = await Promise.all([
    q.limit(LIST_LIMIT),
    db().from("privacy_requests").select("id, kind, status, due_at, assignee_id").in("status", model.OPEN_STATUSES).limit(SUMMARY_LIMIT),
    db().from("privacy_requests").select("id, status, received_at, due_at, closed_at").gte("closed_at", since).limit(SUMMARY_LIMIT),
  ]);
  for (const r of [listRes, openRes, closedRes]) {
    if (r?.error && isMissing(r.error)) return { ready: false, requests: [], summary: null };
  }
  check(listRes);
  const rows = listRes.data || [];
  const people = await peopleOf(peopleIdsOf(rows)).catch(() => new Map());
  const summary = model.summarize(openRes?.error ? [] : openRes.data || [], closedRes?.error ? [] : closedRes.data || [], now);
  return {
    ready: true,
    filter: f,
    requests: model.sortRows(rows).map((r) => model.publicRow(r, { now, people })),
    summary,
    ...(rows.length >= LIST_LIMIT ? { truncated: true } : {}),
  };
}

async function loadRow(id) {
  if (!model.isUuid(id)) throw httpError(404, "Request not found.", "NOT_FOUND");
  const res = check(await db().from("privacy_requests").select(ROW_COLS).eq("id", id).maybeSingle());
  if (!res.data) throw httpError(404, "Request not found.", "NOT_FOUND");
  // A copy: update() compares against it after writing (an in-memory client hands out live rows).
  return { ...res.data };
}

async function notesOf(id) {
  const res = check(
    await db().from("privacy_request_notes").select("id, request_id, kind, author_id, author_username, body, meta, created_at").eq("request_id", id).order("created_at", { ascending: true }).limit(500)
  );
  return res.data || [];
}

/** One request with its timeline; the contact is shown in full here. */
async function get(id, { now = Date.now() } = {}) {
  const row = await loadRow(id);
  const notes = await notesOf(id);
  const people = await peopleOf(peopleIdsOf([row])).catch(() => new Map());
  return { request: model.publicRow(row, { now, reveal: true, people }), notes: notes.map(model.publicNote) };
}

async function insertNote(requestId, { kind = "note", actor = null, body = null, meta = {} }) {
  return db()
    .from("privacy_request_notes")
    .insert({
      request_id: requestId,
      kind,
      author_id: actor?.id || null,
      author_username: actor?.username || null,
      body: body ? String(body).slice(0, model.NOTE_MAX) : null,
      meta,
      created_at: nowIso(),
    });
}

/** Admins who may work on privacy requests (section privacyRequests). */
async function listAssignees() {
  let q = await db().from("users").select("id, username, display_name, avatar_url, is_admin, is_super_admin, admin_permissions").eq("is_admin", true).limit(200);
  if (q.error) q = await db().from("users").select("id, username, display_name, avatar_url, is_admin").eq("is_admin", true).limit(200);
  if (q.error) throw httpError(500, q.error.message || "query failed", "DB_ERROR");
  return (q.data || [])
    .filter((u) => perms.canOpen(u, u, SECTION))
    .map((u) => ({ id: u.id, username: u.username, displayName: u.display_name || null, avatarUrl: u.avatar_url || null }))
    .sort((a, b) => String(a.username).localeCompare(String(b.username), "tr"));
}

async function assertAssignable(assigneeId) {
  if (!assigneeId) return null;
  const row = await perms.loadRow(assigneeId);
  if (!row || !perms.canOpen(row, row, SECTION)) {
    throw httpError(400, "This person can't work on privacy requests (no KVKK permission).", "NOT_ASSIGNABLE");
  }
  return { id: row.id, username: row.username };
}

/** A manual request recorded by the team. `value` comes from model.validateManual. */
async function create(value, actor) {
  const assignee = await assertAssignable(value.assignee_id);
  if (value.user_id) {
    const u = await db().from("users").select("id, username").eq("id", value.user_id).maybeSingle();
    if (!u?.data) throw httpError(400, "That account does not exist.", "UNKNOWN_USER");
    if (!value.subject_label) value = { ...value, subject_label: u.data.username || null };
  }
  const stamp = nowIso();
  const res = check(
    await db()
      .from("privacy_requests")
      .insert({ ...value, meta: {}, created_by: actor?.id || null, created_at: stamp, updated_at: stamp })
      .select(ROW_COLS)
      .single()
  );
  const row = Array.isArray(res.data) ? res.data[0] : res.data;
  await insertNote(row.id, { kind: "create", actor, meta: { status: row.status, to: assignee?.username || null } });
  return row;
}

/** Status / assignee change on an open request (model.validatePatch). */
async function update(id, patch, actor) {
  const row = await loadRow(id);
  if (!model.isOpen(row.status)) throw httpError(409, "This request is closed.", "CLOSED");
  const next = { ...patch };
  let assignee = null;
  if (next.assignee_id !== undefined) {
    assignee = await assertAssignable(next.assignee_id);
    // Picking someone moves a fresh request to "in progress" (unless the same call sets the status).
    if (assignee && next.status === undefined && row.status === "open") next.status = "in_progress";
  }
  const res = check(
    await db()
      .from("privacy_requests")
      .update({ ...next, updated_at: nowIso() })
      .eq("id", id)
      .in("status", model.OPEN_STATUSES)
      .select("id")
  );
  if (!(res.data || []).length) throw httpError(409, "This request is closed.", "CLOSED");
  if (next.status !== undefined && next.status !== row.status) {
    await insertNote(id, { kind: "status", actor, meta: { status: next.status } });
  }
  if (next.assignee_id !== undefined && String(next.assignee_id || "") !== String(row.assignee_id || "")) {
    await insertNote(id, { kind: "assign", actor, meta: { to: assignee?.username || null } });
  }
  return { before: row, after: { ...row, ...next } };
}

async function addNote(id, text, actor) {
  await loadRow(id);
  check(await insertNote(id, { kind: "note", actor, body: text }));
  await db().from("privacy_requests").update({ updated_at: nowIso() }).eq("id", id);
}

/** Close (completed / rejected / withdrawn) with the closure note; only an open request. */
async function close(id, value, actor) {
  const row = await loadRow(id);
  if (!model.isOpen(row.status)) throw httpError(409, "This request is already closed.", "CLOSED");
  const stamp = nowIso();
  const res = check(
    await db()
      .from("privacy_requests")
      .update({ status: value.status, closure_note: value.closure_note, closed_at: stamp, closed_by: actor?.id || null, updated_at: stamp })
      .eq("id", id)
      .in("status", model.OPEN_STATUSES)
      .select("id")
  );
  if (!(res.data || []).length) throw httpError(409, "This request is already closed.", "CLOSED");
  await insertNote(id, { kind: "close", actor, body: value.closure_note, meta: { status: value.status } });
  return { before: row, after: { ...row, status: value.status, closed_at: stamp } };
}

/** Readiness probe for the panel (head count, no rows). */
async function ready() {
  const res = await db().from("privacy_requests").select("id", { count: "exact", head: true }).limit(1);
  if (res?.error) {
    if (isMissing(res.error)) return false;
    throw httpError(500, res.error.message || "query failed", "DB_ERROR");
  }
  return true;
}

/* ------------------------- automatic rows ------------------------- */

async function usernameOf(userId) {
  const res = await db().from("users").select("username").eq("id", userId).maybeSingle();
  return res?.data?.username || null;
}

/** Open manual requests of one account and kind (an automatic event adds a timeline line to them). */
async function openManualOf(userId, kind) {
  const res = await db()
    .from("privacy_requests")
    .select("id")
    .eq("user_id", userId)
    .eq("kind", kind)
    .eq("source", "manual")
    .in("status", model.OPEN_STATUSES)
    .limit(20);
  check(res);
  return res.data || [];
}

/** Open automatic deletion rows of one account. */
async function openAutoDeletions(userId) {
  const res = await db()
    .from("privacy_requests")
    .select("id, meta")
    .eq("user_id", userId)
    .eq("kind", "delete")
    .neq("source", "manual")
    .in("status", model.OPEN_STATUSES)
    .limit(20);
  check(res);
  return res.data || [];
}

/**
 * A data export ran: by the account itself ("self", also from the ban screen) or by an
 * admin from the dossier ("admin"). Logged as a completed access request.
 */
async function recordExport({ userId, by = "self", actor = null, via = null, username = null, at = nowIso() }) {
  if (!model.isUuid(String(userId || ""))) return null;
  const isAdmin = by === "admin";
  const label = username || (await usernameOf(userId));
  const res = check(
    await db()
      .from("privacy_requests")
      .insert({
        kind: "access",
        source: isAdmin ? "admin_export" : "self_export",
        channel: "in_app",
        user_id: userId,
        subject_label: label,
        received_at: at,
        due_at: model.dueAtFor(at),
        status: "completed",
        closed_at: at,
        closed_by: isAdmin ? actor?.id || null : null,
        auto_ref: model.autoRef.export(userId, at, isAdmin ? "admin" : "self"),
        meta: { ...(via ? { via } : {}), ...(isAdmin && actor?.username ? { byUsername: actor.username } : {}) },
        created_by: isAdmin ? actor?.id || null : null,
        created_at: at,
        updated_at: at,
      })
      .select("id")
      .single()
  );
  const row = Array.isArray(res.data) ? res.data[0] : res.data;
  const code = isAdmin ? "export_admin" : "export_self";
  if (row?.id) await insertNote(row.id, { kind: "auto", actor: isAdmin ? actor : null, meta: { code } });
  // An open manual access request of the same account gets the line too.
  for (const m of await openManualOf(userId, "access")) {
    await insertNote(m.id, { kind: "auto", actor: isAdmin ? actor : null, meta: { code } });
  }
  return row?.id || null;
}

/** deletion_requested_at was set (self, ban screen or the under-13 age gate). */
async function recordDeletionRequested({ userId, via = "self", requestedAt = nowIso(), purgeAfter = null, username = null }) {
  if (!model.isUuid(String(userId || ""))) return null;
  const open = await openAutoDeletions(userId);
  if (open.length) return open[0].id; // the same closure asked twice (age gate re-check)
  const label = username || (await usernameOf(userId));
  const res = check(
    await db()
      .from("privacy_requests")
      .insert({
        kind: "delete",
        source: model.deletionSource(via),
        channel: "in_app",
        user_id: userId,
        subject_label: label,
        received_at: requestedAt,
        due_at: model.dueAtFor(requestedAt),
        status: "in_progress",
        auto_ref: model.autoRef.deletion(userId, requestedAt),
        meta: { via, ...(purgeAfter ? { purgeAfter } : {}) },
        created_at: requestedAt,
        updated_at: requestedAt,
      })
      .select("id")
      .single()
  );
  const row = Array.isArray(res.data) ? res.data[0] : res.data;
  if (row?.id) await insertNote(row.id, { kind: "auto", meta: { code: "deletion_requested" } });
  for (const m of await openManualOf(userId, "delete")) await insertNote(m.id, { kind: "auto", meta: { code: "deletion_requested" } });
  return row?.id || null;
}

/** The account signed in again within the grace period: the deletion is withdrawn. */
async function recordDeletionCancelled({ userId }) {
  if (!model.isUuid(String(userId || ""))) return 0;
  const open = await openAutoDeletions(userId);
  const stamp = nowIso();
  for (const r of open) {
    await db()
      .from("privacy_requests")
      .update({ status: "withdrawn", closed_at: stamp, updated_at: stamp })
      .eq("id", r.id)
      .in("status", model.OPEN_STATUSES);
    await insertNote(r.id, { kind: "auto", meta: { code: "deletion_cancelled" } });
  }
  return open.length;
}

/**
 * The anonymizer finished: automatic deletion rows are completed, open manual delete
 * requests get a timeline line, and every row of the account loses its name / contact
 * (subject_label becomes the anonymized username, contact is cleared).
 */
async function recordDeletionCompleted({ userId, anonymizedUsername = null }) {
  if (!model.isUuid(String(userId || ""))) return 0;
  const open = await openAutoDeletions(userId);
  const stamp = nowIso();
  for (const r of open) {
    await db()
      .from("privacy_requests")
      .update({ status: "completed", closed_at: stamp, updated_at: stamp })
      .eq("id", r.id)
      .in("status", model.OPEN_STATUSES);
    await insertNote(r.id, { kind: "auto", meta: { code: "deletion_completed" } });
  }
  for (const m of await openManualOf(userId, "delete")) await insertNote(m.id, { kind: "auto", meta: { code: "account_deleted" } });
  const label = anonymizedUsername || `deleted_${String(userId).replace(/-/g, "").slice(0, 12)}`;
  await db().from("privacy_requests").update({ subject_label: label, contact: null }).eq("user_id", userId);
  return open.length;
}

function __setDbForTests(client) {
  dbOverride = client;
}

module.exports = {
  SECTION,
  isMissing,
  notReady,
  list,
  get,
  create,
  update,
  addNote,
  close,
  ready,
  listAssignees,
  recordExport,
  recordDeletionRequested,
  recordDeletionCancelled,
  recordDeletionCompleted,
  __setDbForTests,
};
