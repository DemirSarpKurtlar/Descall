"use strict";
// node backend/lib/privacyRequests/model.selftest.cjs
// KVKK talepleri, pure rules: 30-day deadline, validation, masking, summary, sort.

const assert = require("node:assert/strict");
const m = require("./model");

const DAY = m.DAY_MS;
const NOW = Date.parse("2026-12-05T12:00:00Z");
const iso = (ms) => new Date(ms).toISOString();
const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";

// Deadline: 30 days from receipt.
assert.equal(m.DEADLINE_DAYS, 30);
assert.equal(m.dueAtFor("2026-12-01T10:00:00Z"), "2026-12-31T10:00:00.000Z");

// deadlineState.
const open = (dueOffsetDays) => ({ status: "open", due_at: iso(NOW + dueOffsetDays * DAY) });
assert.equal(m.deadlineState(open(20), NOW).state, "ok");
assert.equal(m.deadlineState(open(20), NOW).daysLeft, 20);
assert.equal(m.deadlineState(open(7), NOW).state, "soon");
assert.equal(m.deadlineState(open(0.5), NOW).state, "soon");
assert.equal(m.deadlineState(open(0), NOW).state, "overdue");
assert.equal(m.deadlineState(open(-3), NOW).state, "overdue");
assert.equal(m.deadlineState({ status: "waiting", dueAt: iso(NOW - DAY) }, NOW).state, "overdue", "camelCase rows too");
const closedLate = m.deadlineState({ status: "completed", due_at: iso(NOW - 2 * DAY), closed_at: iso(NOW - DAY) }, NOW);
assert.deepEqual(closedLate, { state: "closed", remainingMs: null, daysLeft: null, closedLate: true });
assert.equal(m.deadlineState({ status: "rejected", due_at: iso(NOW), closed_at: iso(NOW - DAY) }, NOW).closedLate, false);

// Masking.
assert.equal(m.maskContact("demir@example.com"), "d***@e***.com");
assert.equal(m.maskContact("+905551112233"), "+9***33");
assert.equal(m.maskContact("abc"), "a***");
assert.equal(m.maskContact(""), null);
assert.equal(m.maskContact(null), null);

// cleanText strips control and bidi characters.
assert.equal(m.cleanText("  a\u0000b‮c  ", 10), "abc");
assert.equal(m.cleanText("x".repeat(50), 5), "xxxxx");

// validateManual: happy path.
const good = m.validateManual({ kind: "access", channel: "email", receivedAt: iso(NOW - 2 * DAY), summary: "Wants a copy of all data", contact: "a@b.co" }, NOW);
assert.deepEqual(good.errors, []);
assert.equal(good.value.status, "open");
assert.equal(good.value.source, "manual");
assert.equal(good.value.due_at, iso(NOW - 2 * DAY + 30 * DAY));
assert.equal(good.value.user_id, null);
const assigned = m.validateManual({ kind: "delete", summary: "Delete my account", userId: U1, assigneeId: U2 }, NOW);
assert.equal(assigned.value.status, "in_progress", "an assignee starts the work");
assert.equal(assigned.value.received_at, iso(NOW), "no date = today");
assert.equal(assigned.value.channel, "email");

// validateManual: every rule.
const codes = (body) => m.validateManual(body, NOW).errors.map((e) => `${e.field}:${e.code}`).sort();
assert.deepEqual(codes({}), ["kind:invalid", "subject:required", "summary:required"]);
assert.deepEqual(codes({ kind: "x", summary: "ok!", subjectLabel: "A" }), ["kind:invalid"]);
assert.deepEqual(codes({ kind: "other", channel: "fax", summary: "ok!", subjectLabel: "A" }), ["channel:invalid"]);
assert.deepEqual(codes({ kind: "other", summary: "ok!", subjectLabel: "A", receivedAt: "nope" }), ["receivedAt:invalid"]);
assert.deepEqual(codes({ kind: "other", summary: "ok!", subjectLabel: "A", receivedAt: iso(NOW + DAY) }), ["receivedAt:future"]);
assert.deepEqual(codes({ kind: "other", summary: "ok!", subjectLabel: "A", receivedAt: iso(NOW - 400 * DAY) }), ["receivedAt:too_old"]);
assert.deepEqual(codes({ kind: "other", summary: "x".repeat(2001), subjectLabel: "A" }), ["summary:too_long"]);
assert.deepEqual(codes({ kind: "other", summary: "ok!", userId: "not-a-uuid" }), ["userId:invalid"]);
assert.deepEqual(codes({ kind: "other", summary: "ok!", subjectLabel: "A", assigneeId: "1" }), ["assigneeId:invalid"]);
assert.deepEqual(codes({ kind: "object", summary: "ok!", contact: "x@y.z" }), []);
assert.deepEqual(codes({ kind: "rectify", summary: "ok!", userId: U1 }), []);
assert.equal(m.validateManual({ kind: "other", summary: "ok!", subjectLabel: "A", receivedAt: iso(NOW + 60 * 1000) }, NOW).value.received_at, iso(NOW), "clock skew of a minute is clamped to now");

// validatePatch / validateClose / validateNote.
assert.deepEqual(m.validatePatch({ status: "waiting" }), { patch: { status: "waiting" }, errors: [] });
assert.deepEqual(m.validatePatch({ assigneeId: null }), { patch: { assignee_id: null }, errors: [] });
assert.deepEqual(m.validatePatch({ assigneeId: U1 }).patch, { assignee_id: U1 });
assert.equal(m.validatePatch({ status: "completed" }).errors[0].field, "status", "closing goes through /close");
assert.equal(m.validatePatch({}).errors[0].code, "empty");
assert.deepEqual(m.validateClose({ status: "completed", note: "Sent the export by e-mail." }).value, { status: "completed", closure_note: "Sent the export by e-mail." });
assert.equal(m.validateClose({ status: "open", note: "done" }).errors[0].field, "status");
assert.equal(m.validateClose({ status: "rejected", note: " " }).errors[0].code, "required");
assert.equal(m.validateNote({ body: "  hi " }).value, "hi");
assert.equal(m.validateNote({ body: "" }).errors[0].code, "required");
assert.equal(m.validateNote({ body: "x".repeat(2001) }).errors[0].code, "too_long");

// cleanFilter.
assert.deepEqual(m.cleanFilter({}), { status: "open", kind: null, source: null, assignee: null, search: null });
assert.deepEqual(m.cleanFilter({ status: "overdue", kind: "delete", source: "auto", assignee: "me", q: " anna " }), {
  status: "overdue",
  kind: "delete",
  source: "auto",
  assignee: "me",
  search: "anna",
});
assert.equal(m.cleanFilter({ source: "age_gate" }).source, "age_gate");
assert.equal(m.cleanFilter({ status: "drop table" }).status, "open");

// publicRow: masked contact by default, revealed on the detail, meta whitelisted.
const row = {
  id: "r1",
  kind: "access",
  source: "manual",
  channel: "email",
  user_id: U1,
  subject_label: "Anna",
  contact: "anna@mail.com",
  received_at: iso(NOW - 40 * DAY),
  due_at: iso(NOW - 10 * DAY),
  status: "open",
  assignee_id: U2,
  summary: "copy",
  meta: { via: "self", secret: "x", byUsername: "boss", purgeAfter: "2027-01-01T00:00:00Z" },
};
const people = new Map([[U1, { id: U1, username: "anna" }], [U2, { id: U2, username: "admin2" }]]);
const pub = m.publicRow(row, { now: NOW, people });
assert.equal(pub.contact, "a***@m***.com");
assert.equal(m.publicRow(row, { now: NOW, reveal: true }).contact, "anna@mail.com");
assert.equal(pub.user.username, "anna");
assert.equal(pub.assignee.username, "admin2");
assert.equal(pub.deadline.state, "overdue");
assert.equal(pub.auto, false);
assert.deepEqual(pub.meta, { via: "self", purgeAfter: "2027-01-01T00:00:00Z", byUsername: "boss" });
assert.equal(m.publicRow(null), null);
assert.deepEqual(m.publicNote({ id: "n", kind: "auto", author_username: null, meta: { code: "export_self", extra: 1 }, created_at: "t" }).meta, {
  status: null,
  to: null,
  code: "export_self",
});

// summarize.
const rows = [
  { status: "open", kind: "access", due_at: iso(NOW - DAY), assignee_id: null },
  { status: "in_progress", kind: "delete", due_at: iso(NOW + 3 * DAY), assignee_id: U1 },
  { status: "waiting", kind: "delete", due_at: iso(NOW + 20 * DAY), assignee_id: U1 },
  { status: "completed", kind: "access", due_at: iso(NOW) }, // not open: ignored in the open counts
];
const closed = [
  { status: "completed", received_at: iso(NOW - 12 * DAY), closed_at: iso(NOW - 10 * DAY), due_at: iso(NOW + 18 * DAY) },
  { status: "rejected", received_at: iso(NOW - 50 * DAY), closed_at: iso(NOW - 5 * DAY), due_at: iso(NOW - 20 * DAY) },
  { status: "completed", received_at: iso(NOW - 90 * DAY), closed_at: iso(NOW - 60 * DAY), due_at: iso(NOW - 60 * DAY) },
];
const sum = m.summarize(rows, closed, NOW);
assert.equal(sum.open, 3);
assert.equal(sum.overdue, 1);
assert.equal(sum.soon, 1);
assert.equal(sum.unassigned, 1);
assert.equal(sum.byKind.delete, 2);
assert.equal(sum.byKind.rectify, 0);
assert.equal(sum.closed30, 2);
assert.equal(sum.closedLate30, 1);
assert.equal(sum.medianCloseDays, 2);
assert.equal(m.summarize([], [], NOW).medianCloseDays, null);

// sortRows: open by due date first, then closed newest first.
const sorted = m.sortRows([
  { id: "c-old", status: "completed", closed_at: iso(NOW - 9 * DAY) },
  { id: "o-late", status: "open", due_at: iso(NOW + 9 * DAY) },
  { id: "c-new", status: "rejected", closed_at: iso(NOW - DAY) },
  { id: "o-urgent", status: "waiting", due_at: iso(NOW - DAY) },
]);
assert.deepEqual(sorted.map((r) => r.id), ["o-urgent", "o-late", "c-new", "c-old"]);

// Automatic rows.
assert.equal(m.autoRef.export(U1, "2026-12-05T00:00:00.000Z", "self"), `export:self:${U1}:2026-12-05T00:00:00.000Z`);
assert.equal(m.autoRef.deletion(U1, "t"), `delete:${U1}:t`);
assert.equal(m.deletionSource("age_gate"), "age_gate");
assert.equal(m.deletionSource("ban_screen"), "self_delete");
assert.equal(m.deletionSource(undefined), "self_delete");
for (const s of ["self_export", "admin_export", "self_delete", "age_gate"]) assert.ok(m.SOURCES.includes(s));

// Lists match the migration's check constraints.
const fs = require("node:fs");
const path = require("node:path");
const sql = fs.readFileSync(path.join(__dirname, "../../../../supabase/migrations/20261206c_privacy_requests.sql"), "utf8");
// Every "CHECK (col IN (...))" of the file, in order (kind appears twice: requests, then notes).
const checkLists = (col) =>
  [...sql.matchAll(new RegExp(`CHECK \\(${col} IN \\(([^)]*)\\)\\)`, "gi"))].map((hit) => [...hit[1].matchAll(/'([^']+)'/g)].map((x) => x[1]).sort());
const sorted0 = (list) => [...list].sort();
assert.deepEqual(checkLists("kind"), [sorted0(m.KINDS), sorted0(m.NOTE_KINDS)]);
assert.deepEqual(checkLists("source"), [sorted0(m.SOURCES)]);
assert.deepEqual(checkLists("channel"), [sorted0(m.CHANNELS)]);
assert.deepEqual(checkLists("status"), [sorted0(m.STATUSES)]);
assert.equal((sql.match(/ENABLE ROW LEVEL SECURITY/g) || []).length, 2, "RLS on both tables");
assert.match(sql, /REVOKE ALL ON TABLE public\.privacy_requests FROM anon, authenticated/);
assert.match(sql, /REVOKE ALL ON TABLE public\.privacy_request_notes FROM anon, authenticated/);
assert.doesNotMatch(sql, /GRANT [^;]* TO (anon|authenticated)/i, "no grants to anon / authenticated");
assert.doesNotMatch(sql, /CREATE POLICY/i, "service role only: no policies");

console.log("privacyRequests model.selftest ok");
