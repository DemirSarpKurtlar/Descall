"use strict";

/**
 * KVKK talepleri, pure rules (no database). Store: ./store.js, route:
 * routes/adminPrivacyRequests.js, table: supabase/migrations/20261206c_privacy_requests.sql.
 *
 * A request is due DEADLINE_DAYS (30) after it was received (KVKK md. 13 / GDPR art. 12).
 * Open = open | in_progress | waiting. Closed = completed | rejected | withdrawn.
 * Deadline state of an open request: "ok", "soon" (DUE_SOON_DAYS or less left),
 * "overdue" (past due). A closed request is "closed" and remembers whether it
 * closed late.
 */

const KINDS = Object.freeze(["access", "delete", "rectify", "object", "other"]);
const SOURCES = Object.freeze(["manual", "self_export", "admin_export", "self_delete", "age_gate"]);
const CHANNELS = Object.freeze(["in_app", "email", "post", "phone", "other"]);
const STATUSES = Object.freeze(["open", "in_progress", "waiting", "completed", "rejected", "withdrawn"]);
const OPEN_STATUSES = Object.freeze(["open", "in_progress", "waiting"]);
const CLOSED_STATUSES = Object.freeze(["completed", "rejected", "withdrawn"]);
const NOTE_KINDS = Object.freeze(["note", "status", "assign", "close", "create", "auto"]);
/** Codes of automatic timeline lines (the client shows preq.auto.<code>). */
const AUTO_NOTES = Object.freeze([
  "export_self",
  "export_admin",
  "deletion_requested",
  "deletion_cancelled",
  "deletion_completed",
  "account_deleted",
]);

const DEADLINE_DAYS = 30;
const DUE_SOON_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
const SUMMARY_MAX = 2000;
const NOTE_MAX = 2000;
const LABEL_MAX = 120;
const CONTACT_MAX = 200;
/** A manual request may be backdated up to a year (a letter found late), never dated ahead. */
const BACKDATE_MAX_DAYS = 365;
const FUTURE_SLACK_MS = 10 * 60 * 1000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(v) {
  return typeof v === "string" && UUID_RE.test(v);
}

function toMs(v) {
  if (v == null || v === "") return NaN;
  if (v instanceof Date) return v.getTime();
  if (typeof v === "number") return v;
  return Date.parse(String(v));
}

/** Plain text: control characters dropped, whitespace collapsed at the ends, capped. */
function cleanText(value, max) {
  if (value == null) return "";
  return String(value)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F‪-‮⁦-⁩]/g, "")
    .trim()
    .slice(0, max);
}

function dueAtFor(receivedAt) {
  const t = toMs(receivedAt);
  return new Date((Number.isFinite(t) ? t : Date.now()) + DEADLINE_DAYS * DAY_MS).toISOString();
}

function isOpen(status) {
  return OPEN_STATUSES.includes(status);
}

/**
 * @returns {{ state: "ok"|"soon"|"overdue"|"closed", remainingMs: number|null, daysLeft: number|null, closedLate: boolean }}
 */
function deadlineState(row, now = Date.now()) {
  const due = toMs(row?.due_at ?? row?.dueAt);
  if (!isOpen(row?.status)) {
    const closed = toMs(row?.closed_at ?? row?.closedAt);
    return { state: "closed", remainingMs: null, daysLeft: null, closedLate: Number.isFinite(closed) && Number.isFinite(due) && closed > due };
  }
  if (!Number.isFinite(due)) return { state: "ok", remainingMs: null, daysLeft: null, closedLate: false };
  const remainingMs = due - now;
  const daysLeft = Math.ceil(remainingMs / DAY_MS);
  const state = remainingMs <= 0 ? "overdue" : remainingMs <= DUE_SOON_DAYS * DAY_MS ? "soon" : "ok";
  return { state, remainingMs, daysLeft, closedLate: false };
}

/** "d***@g***.com": enough for the team to recognise an address, nothing more. */
function maskContact(value) {
  const s = cleanText(value, CONTACT_MAX);
  if (!s) return null;
  const at = s.indexOf("@");
  if (at > 0) {
    const local = s.slice(0, at);
    const domain = s.slice(at + 1);
    const dot = domain.lastIndexOf(".");
    const host = dot > 0 ? domain.slice(0, dot) : domain;
    const tld = dot > 0 ? domain.slice(dot) : "";
    return `${local[0]}***@${host ? host[0] : ""}***${tld}`;
  }
  if (s.length <= 4) return `${s[0]}***`;
  return `${s.slice(0, 2)}***${s.slice(-2)}`;
}

function err(field, code) {
  return { field, code };
}

/**
 * A manual request from the admin form.
 * @returns {{ value: object|null, errors: {field, code}[] }}
 */
function validateManual(body, now = Date.now()) {
  const b = body && typeof body === "object" ? body : {};
  const errors = [];
  const kind = String(b.kind || "");
  if (!KINDS.includes(kind)) errors.push(err("kind", "invalid"));
  const channel = String(b.channel || "email");
  if (!CHANNELS.includes(channel)) errors.push(err("channel", "invalid"));
  let receivedMs = b.receivedAt == null || b.receivedAt === "" ? now : toMs(b.receivedAt);
  if (!Number.isFinite(receivedMs)) {
    errors.push(err("receivedAt", "invalid"));
    receivedMs = now;
  } else if (receivedMs > now + FUTURE_SLACK_MS) {
    errors.push(err("receivedAt", "future"));
  } else if (receivedMs < now - BACKDATE_MAX_DAYS * DAY_MS) {
    errors.push(err("receivedAt", "too_old"));
  }
  const summary = cleanText(b.summary, SUMMARY_MAX + 1);
  if (summary.length < 3) errors.push(err("summary", "required"));
  else if (summary.length > SUMMARY_MAX) errors.push(err("summary", "too_long"));
  const subjectLabel = cleanText(b.subjectLabel, LABEL_MAX) || null;
  const contact = cleanText(b.contact, CONTACT_MAX) || null;
  const userId = b.userId ? String(b.userId) : null;
  if (userId && !isUuid(userId)) errors.push(err("userId", "invalid"));
  const assigneeId = b.assigneeId ? String(b.assigneeId) : null;
  if (assigneeId && !isUuid(assigneeId)) errors.push(err("assigneeId", "invalid"));
  if (!userId && !subjectLabel && !contact) errors.push(err("subject", "required"));
  if (errors.length) return { value: null, errors };
  const receivedAt = new Date(Math.min(receivedMs, now)).toISOString();
  return {
    value: {
      kind,
      source: "manual",
      channel,
      user_id: userId,
      subject_label: subjectLabel,
      contact,
      received_at: receivedAt,
      due_at: dueAtFor(receivedAt),
      status: assigneeId ? "in_progress" : "open",
      assignee_id: assigneeId,
      summary,
    },
    errors,
  };
}

/** Status / assignee change on an open request. assigneeId null = unassign. */
function validatePatch(body) {
  const b = body && typeof body === "object" ? body : {};
  const errors = [];
  const patch = {};
  if (b.status !== undefined) {
    if (!OPEN_STATUSES.includes(b.status)) errors.push(err("status", "invalid"));
    else patch.status = b.status;
  }
  if (b.assigneeId !== undefined) {
    if (b.assigneeId === null || b.assigneeId === "") patch.assignee_id = null;
    else if (!isUuid(String(b.assigneeId))) errors.push(err("assigneeId", "invalid"));
    else patch.assignee_id = String(b.assigneeId);
  }
  if (!errors.length && !Object.keys(patch).length) errors.push(err("patch", "empty"));
  return { patch: errors.length ? null : patch, errors };
}

/** Closing a request: completed / rejected / withdrawn with a closure note (always). */
function validateClose(body) {
  const b = body && typeof body === "object" ? body : {};
  const errors = [];
  const status = String(b.status || "");
  if (!CLOSED_STATUSES.includes(status)) errors.push(err("status", "invalid"));
  const note = cleanText(b.note, NOTE_MAX + 1);
  if (note.length < 3) errors.push(err("note", "required"));
  else if (note.length > NOTE_MAX) errors.push(err("note", "too_long"));
  return { value: errors.length ? null : { status, closure_note: note }, errors };
}

function validateNote(body) {
  const text = cleanText(body?.body, NOTE_MAX + 1);
  if (text.length < 1) return { value: null, errors: [err("body", "required")] };
  if (text.length > NOTE_MAX) return { value: null, errors: [err("body", "too_long")] };
  return { value: text, errors: [] };
}

/** List filter from the query string. */
function cleanFilter(query) {
  const q = query && typeof query === "object" ? query : {};
  const status = ["open", "overdue", "closed", "all"].includes(q.status) ? q.status : "open";
  const kind = KINDS.includes(q.kind) ? q.kind : null;
  const source = q.source === "auto" ? "auto" : SOURCES.includes(q.source) ? q.source : null;
  const assignee = q.assignee === "me" || q.assignee === "none" ? q.assignee : null;
  const search = cleanText(q.q, 64) || null;
  return { status, kind, source, assignee, search };
}

/**
 * The row the panel shows. Contact is masked unless `reveal` (detail view); the
 * deadline state is computed from `now`.
 */
function publicRow(row, { now = Date.now(), reveal = false, people = new Map() } = {}) {
  if (!row) return null;
  const person = (id) => (id ? people.get(String(id)) || { id: String(id), username: null } : null);
  return {
    id: row.id,
    kind: row.kind,
    source: row.source,
    channel: row.channel,
    auto: row.source !== "manual",
    userId: row.user_id || null,
    user: person(row.user_id),
    subjectLabel: row.subject_label || null,
    contact: reveal ? row.contact || null : maskContact(row.contact),
    receivedAt: row.received_at,
    dueAt: row.due_at,
    status: row.status,
    assignee: person(row.assignee_id),
    summary: row.summary || null,
    closureNote: row.closure_note || null,
    closedAt: row.closed_at || null,
    closedBy: person(row.closed_by),
    meta: publicMeta(row.meta),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deadline: deadlineState(row, now),
  };
}

/** Only the meta keys the panel reads (never ids of other people, never free text). */
function publicMeta(meta) {
  const m = meta && typeof meta === "object" ? meta : {};
  const out = {};
  if (typeof m.via === "string") out.via = m.via.slice(0, 32);
  if (typeof m.purgeAfter === "string") out.purgeAfter = m.purgeAfter;
  if (typeof m.exports === "number") out.exports = m.exports;
  if (typeof m.byUsername === "string") out.byUsername = m.byUsername.slice(0, 64);
  return out;
}

function publicNote(n) {
  return {
    id: n.id,
    kind: n.kind,
    authorId: n.author_id || null,
    author: n.author_username || null,
    body: n.body || null,
    meta: n.meta && typeof n.meta === "object" ? { status: n.meta.status || null, to: n.meta.to || null, code: n.meta.code || null } : {},
    createdAt: n.created_at,
  };
}

/** Header numbers from the open rows (open, overdue, due soon) and recent closures. */
function summarize(openRows, closedRows = [], now = Date.now()) {
  const out = { open: 0, overdue: 0, soon: 0, unassigned: 0, closed30: 0, closedLate30: 0, medianCloseDays: null, byKind: {} };
  for (const k of KINDS) out.byKind[k] = 0;
  for (const r of openRows || []) {
    if (!isOpen(r.status)) continue;
    out.open += 1;
    out.byKind[r.kind] = (out.byKind[r.kind] || 0) + 1;
    if (!r.assignee_id) out.unassigned += 1;
    const s = deadlineState(r, now).state;
    if (s === "overdue") out.overdue += 1;
    else if (s === "soon") out.soon += 1;
  }
  const since = now - 30 * DAY_MS;
  const days = [];
  for (const r of closedRows || []) {
    const closed = toMs(r.closed_at);
    if (isOpen(r.status) || !Number.isFinite(closed) || closed < since) continue;
    out.closed30 += 1;
    if (deadlineState(r, now).closedLate) out.closedLate30 += 1;
    const received = toMs(r.received_at);
    if (Number.isFinite(received)) days.push(Math.max(0, (closed - received) / DAY_MS));
  }
  if (days.length) {
    days.sort((a, b) => a - b);
    out.medianCloseDays = Math.round(days[Math.ceil(days.length / 2) - 1] * 10) / 10;
  }
  return out;
}

/** Sort for the list: open ones by due date (most urgent first), closed ones newest first. */
function sortRows(rows) {
  return [...(rows || [])].sort((a, b) => {
    const ao = isOpen(a.status);
    const bo = isOpen(b.status);
    if (ao !== bo) return ao ? -1 : 1;
    if (ao) return toMs(a.due_at) - toMs(b.due_at);
    return toMs(b.closed_at || b.received_at) - toMs(a.closed_at || a.received_at);
  });
}

/** auto_ref keys of the automatic rows (unique index: one row per event). */
const autoRef = {
  export: (userId, atIso, by) => `export:${by}:${userId}:${atIso}`,
  deletion: (userId, requestedAtIso) => `delete:${userId}:${requestedAtIso}`,
};

/** Automatic deletion sources by the code path that closed the account. */
function deletionSource(via) {
  return via === "age_gate" ? "age_gate" : "self_delete";
}

module.exports = {
  KINDS,
  SOURCES,
  CHANNELS,
  STATUSES,
  OPEN_STATUSES,
  CLOSED_STATUSES,
  NOTE_KINDS,
  AUTO_NOTES,
  DEADLINE_DAYS,
  DUE_SOON_DAYS,
  DAY_MS,
  NOTE_MAX,
  SUMMARY_MAX,
  isUuid,
  cleanText,
  dueAtFor,
  isOpen,
  deadlineState,
  maskContact,
  validateManual,
  validatePatch,
  validateClose,
  validateNote,
  cleanFilter,
  publicRow,
  publicNote,
  publicMeta,
  summarize,
  sortRows,
  autoRef,
  deletionSource,
};
