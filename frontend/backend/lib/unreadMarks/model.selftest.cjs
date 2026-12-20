"use strict";

// node frontend/backend/lib/unreadMarks/model.selftest.cjs
const assert = require("node:assert/strict");
const m = require("./model");

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

// targets
assert.deepEqual(m.targetOf({ kind: "dm", peerId: U(2) }, U(1)), { kind: "dm", convId: U(2), serverId: null });
assert.equal(m.targetOf({ kind: "dm", peerId: U(1) }, U(1)), null, "not my own DM");
assert.equal(m.targetOf({ kind: "dm", peerId: "x" }), null);
assert.deepEqual(m.targetOf({ kind: "group", groupId: U(3) }), { kind: "group", convId: U(3), serverId: null });
assert.deepEqual(m.targetOf({ kind: "channel", serverId: U(4), channelId: U(5) }), { kind: "channel", convId: U(5), serverId: U(4) });
assert.equal(m.targetOf({ kind: "channel", channelId: U(5) }), null, "a channel needs its server");
assert.equal(m.targetOf({ kind: "server", id: U(5) }), null);
assert.equal(m.targetOf(null), null);
assert.deepEqual(m.scopeParams(m.targetOf({ kind: "channel", serverId: U(4), channelId: U(5) })), { kind: "channel", serverId: U(4), channelId: U(5) });
assert.deepEqual(m.scopeParams(m.targetOf({ kind: "dm", peerId: U(2) })), { kind: "dm", peerId: U(2) });

// message id
assert.deepEqual(m.messageIdOf({}), { ok: true, id: null });
assert.deepEqual(m.messageIdOf({ messageId: U(9) }), { ok: true, id: U(9) });
assert.equal(m.messageIdOf({ messageId: "temp-12" }).ok, false, "optimistic ids are refused");

// counts: at least 1, capped
assert.equal(m.countFrom(0), 1);
assert.equal(m.countFrom(4), 4);
assert.equal(m.countFrom(500), 99);
const rows = [
  { created_at: "2026-12-19T20:31:00Z", sender_id: U(2) },
  { created_at: "2026-12-19T20:33:00Z", sender_id: U(1) },
  { created_at: "2026-12-19T20:41:00Z", sender_id: U(2) },
  { created_at: "2026-12-19T20:42:00Z", sender_id: U(2) },
  { created_at: "2026-12-19T20:44:00Z", sender_id: U(1) },
  { created_at: "2026-12-19T20:45:00Z", sender_id: U(2) },
  { created_at: "2026-12-19T20:46:00Z", sender_id: U(2) },
];
// Draft A: marked on Mert 20:41 -> 4 (my 20:44 reply is not counted).
assert.equal(m.countRows(rows, { fromAt: "2026-12-19T20:41:00Z", me: U(1), authorCol: "sender_id" }), 4);
// Marked on my own message: the others after it, at least 1.
assert.equal(m.countRows(rows, { fromAt: "2026-12-19T20:44:00Z", me: U(1), authorCol: "sender_id" }), 2);
assert.equal(m.countRows(rows.slice(0, 2), { fromAt: "2026-12-19T20:33:00Z", me: U(1), authorCol: "sender_id" }), 1);

// effective badge
assert.equal(m.effectiveUnread(0, null), 0);
assert.equal(m.effectiveUnread(3, null), 3);
assert.equal(m.effectiveUnread(0, { count: 4 }), 4);
assert.equal(m.effectiveUnread(7, { count: 4 }), 7, "a higher live count wins");
assert.equal(m.effectiveUnread(0, { count: 0 }), 1, "a mark is at least 1");

// public shape + clear
const row = { kind: "dm", conv_id: U(2), server_id: null, from_message_id: U(9), from_at: "2026-12-19T20:41:00Z", updated_at: "2026-12-19T21:06:00Z" };
assert.deepEqual(m.publicMark(row, 4), { key: `dm:${U(2)}`, kind: "dm", id: U(2), serverId: null, fromId: U(9), fromAt: row.from_at, count: 4, at: row.updated_at });
assert.deepEqual(m.clearedMark({ kind: "channel", convId: U(5), serverId: U(4) }), { key: `channel:${U(5)}`, kind: "channel", id: U(5), serverId: U(4), cleared: true });

// overlay for the native glance
const marks = [m.publicMark(row, 4), m.publicMark({ ...row, kind: "group", conv_id: U(3) }, 2)];
assert.deepEqual(m.overlayCounts({ [U(2)]: 1, [U(7)]: 3 }, marks, "dm"), { [U(2)]: 4, [U(7)]: 3 });
assert.deepEqual(m.overlayCounts({}, marks, "group"), { [U(3)]: 2 });

// missing table
assert.ok(m.isMissingTable({ code: "PGRST205", message: "x" }));
assert.ok(m.isMissingTable({ code: "42P01" }));
assert.ok(!m.isMissingTable({ code: "23505", message: "dup" }));

console.log("unreadMarks model selftest: ok");
