/**
 * KVKK talepleri, client helpers (pure). Server rules: backend/lib/privacyRequests/model.js
 * (the constants below are checked against it in privacyRequests.selftest.mjs).
 */

export const KINDS = ["access", "delete", "rectify", "object", "other"];
export const CHANNELS = ["in_app", "email", "post", "phone", "other"];
export const OPEN_STATUSES = ["open", "in_progress", "waiting"];
export const CLOSED_STATUSES = ["completed", "rejected", "withdrawn"];
export const STATUSES = [...OPEN_STATUSES, ...CLOSED_STATUSES];
export const SOURCES = ["manual", "self_export", "admin_export", "self_delete", "age_gate"];
export const LIST_FILTERS = ["open", "overdue", "closed", "all"];
export const SOURCE_FILTERS = ["", "manual", "auto"];
export const DEADLINE_DAYS = 30;
export const SUMMARY_MAX = 2000;
export const NOTE_MAX = 2000;

const DAY_MS = 24 * 60 * 60 * 1000;

export function isOpen(status) {
  return OPEN_STATUSES.includes(status);
}

/** Query string of the list filter (empty values left out). */
export function listQuery({ status = "open", kind = "", source = "", assignee = "", q = "" } = {}) {
  const p = new URLSearchParams();
  p.set("status", LIST_FILTERS.includes(status) ? status : "open");
  if (KINDS.includes(kind)) p.set("kind", kind);
  if (source === "manual" || source === "auto") p.set("source", source);
  if (assignee === "me" || assignee === "none") p.set("assignee", assignee);
  const s = String(q || "").trim().slice(0, 64);
  if (s) p.set("q", s);
  return p.toString();
}

/**
 * Deadline line of a request as [key, vars] for t():
 * closed: on time / late; open: overdue by n days / n days left / due today.
 */
export function deadlineLabel(req, now = Date.now()) {
  const due = Date.parse(req?.dueAt || "");
  if (!isOpen(req?.status)) {
    return req?.deadline?.closedLate ? ["preq.deadline.closedLate"] : ["preq.deadline.closedOnTime"];
  }
  if (!Number.isFinite(due)) return ["preq.deadline.unknown"];
  const left = due - now;
  if (left <= 0) return ["preq.deadline.overdue", { n: Math.max(1, Math.ceil(-left / DAY_MS)) }];
  const days = Math.ceil(left / DAY_MS);
  if (days <= 1) return ["preq.deadline.today"];
  return ["preq.deadline.left", { n: days }];
}

/** Tone of the deadline chip: red overdue, amber due within 7 days, green closed on time. */
export function deadlineTone(req, now = Date.now()) {
  if (!isOpen(req?.status)) return req?.deadline?.closedLate ? "red" : "green";
  const due = Date.parse(req?.dueAt || "");
  if (!Number.isFinite(due)) return "gray";
  const left = due - now;
  if (left <= 0) return "red";
  if (left <= 7 * DAY_MS) return "amber";
  return "blue";
}

/** yyyy-mm-dd of today (local) for the date input; received dates are whole days. */
export function todayInput(now = new Date()) {
  const d = new Date(now);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Date input -> ISO at local noon (a whole day, never in the future for today). */
export function receivedIso(value, now = Date.now()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(Math.min(d.getTime(), now)).toISOString();
}

/** Due date shown in the form preview (received + 30 days). */
export function dueFrom(receivedAtIso) {
  const t = Date.parse(receivedAtIso || "");
  return Number.isFinite(t) ? new Date(t + DEADLINE_DAYS * DAY_MS).toISOString() : null;
}

/**
 * Manual request form -> POST body, or the field errors the client can see
 * before asking the server (same rules as the server's validateManual).
 */
export function manualBody(form, now = Date.now()) {
  const errors = {};
  const kind = KINDS.includes(form?.kind) ? form.kind : null;
  if (!kind) errors.kind = "preq.err.kind";
  const channel = CHANNELS.includes(form?.channel) ? form.channel : "email";
  const receivedAt = receivedIso(form?.received, now);
  if (!receivedAt) errors.received = "preq.err.received";
  else if (Date.parse(receivedAt) < now - 365 * DAY_MS) errors.received = "preq.err.tooOld";
  const summary = String(form?.summary || "").trim();
  if (summary.length < 3) errors.summary = "preq.err.summary";
  else if (summary.length > SUMMARY_MAX) errors.summary = "preq.err.tooLong";
  const subjectLabel = String(form?.subject || "").trim().slice(0, 120);
  const contact = String(form?.contact || "").trim().slice(0, 200);
  const userId = String(form?.userId || "").trim();
  if (userId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) errors.userId = "preq.err.userId";
  if (!subjectLabel && !contact && !userId) errors.subject = "preq.err.subject";
  if (Object.keys(errors).length) return { body: null, errors };
  return {
    body: {
      kind,
      channel,
      receivedAt,
      summary,
      ...(subjectLabel ? { subjectLabel } : {}),
      ...(contact ? { contact } : {}),
      ...(userId ? { userId } : {}),
      ...(form?.assigneeId ? { assigneeId: form.assigneeId } : {}),
    },
    errors,
  };
}

/** Close form -> body or error key. */
export function closeBody(form) {
  const status = CLOSED_STATUSES.includes(form?.status) ? form.status : null;
  const note = String(form?.note || "").trim();
  if (!status) return { body: null, error: "preq.err.closeStatus" };
  if (note.length < 3) return { body: null, error: "preq.err.closeNote" };
  return { body: { status, note: note.slice(0, NOTE_MAX) }, error: null };
}

/** Who the request is about, for the list: @username, the label, or "unknown". */
export function subjectOf(req) {
  if (req?.user?.username) return { key: null, text: `@${req.user.username}` };
  if (req?.subjectLabel) return { key: null, text: req.subjectLabel };
  if (req?.contact) return { key: null, text: req.contact };
  return { key: "preq.unknownSubject", text: "" };
}

/** Timeline line of one note as [key, vars]; free text goes in the body. */
export function noteLine(note) {
  const who = note?.author ? `@${note.author}` : null;
  switch (note?.kind) {
    case "create":
      return ["preq.tl.create", { who: who || "-" }];
    case "status":
      return ["preq.tl.status", { who: who || "-", status: note?.meta?.status || "" }];
    case "assign":
      return note?.meta?.to ? ["preq.tl.assign", { who: who || "-", to: `@${note.meta.to}` }] : ["preq.tl.unassign", { who: who || "-" }];
    case "close":
      return ["preq.tl.close", { who: who || "-", status: note?.meta?.status || "" }];
    case "auto":
      return [`preq.auto.${AUTO_NOTES.includes(note?.meta?.code) ? note.meta.code : "unknown"}`, { who: who || "-" }];
    default:
      return ["preq.tl.note", { who: who || "-" }];
  }
}

/** Codes of the automatic timeline lines (same list as the server's AUTO_NOTES). */
export const AUTO_NOTES = ["export_self", "export_admin", "deletion_requested", "deletion_cancelled", "deletion_completed", "account_deleted"];
