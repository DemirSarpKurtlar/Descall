// node frontend/src/lib/unreadMarks.selftest.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import * as m from "./unreadMarks.js";

const require = createRequire(import.meta.url);
const server = require("../../backend/lib/unreadMarks/model.js");

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ME = U(1), MERT = U(2);
// Draft A conversation: Mert 20:31, me 20:33, then Mert 20:41 (marked) + 3 more.
const msgs = [
  { id: U(101), from: { id: MERT }, timestamp: "2026-12-19T20:31:00Z" },
  { id: U(102), from: { id: ME }, timestamp: "2026-12-19T20:33:00Z" },
  { id: U(103), from: { id: MERT }, timestamp: "2026-12-19T20:41:00Z" },
  { id: U(104), from: { id: MERT }, timestamp: "2026-12-19T20:42:00Z" },
  { id: U(105), from: { id: MERT }, timestamp: "2026-12-19T20:44:00Z" },
  { id: U(106), from: { id: MERT }, timestamp: "2026-12-19T20:46:00Z" },
];

// counts
assert.equal(m.countLoaded(msgs, U(103), ME), 4, "draft: 4 yeni mesaj");
assert.equal(m.countLoaded(msgs, U(102), ME), 4, "own message: the others after it");
assert.equal(m.countLoaded(msgs, U(106), ME), 1);
assert.equal(m.countLoaded(msgs, U(999), ME), null, "not loaded");
assert.equal(m.markIndex(msgs, U(103)), 2);
assert.equal(m.separatorIndex(msgs, U(103), 5), 2, "line above the marked message");
assert.equal(m.separatorIndex(msgs, U(999), 5), 5, "fallback to the count rule");

// overlay
const marks = m.marksFromList([{ key: `dm:${MERT}`, kind: "dm", id: MERT, fromId: U(103), count: 4 }]);
assert.deepEqual(m.overlayCounts({}, marks, "dm"), { [MERT]: 4 });
const same = { [MERT]: 9 };
assert.equal(m.overlayCounts(same, marks, "dm"), same, "unchanged map is returned as is");
assert.deepEqual(m.overlayCounts({}, marks, "group"), {});

// events
let s = m.applyMarkEvent({}, { key: `group:${U(3)}`, kind: "group", id: U(3), fromId: U(201), count: 0 });
assert.equal(s[`group:${U(3)}`].count, 1, "at least 1");
assert.equal(m.applyMarkEvent(s, { key: `group:${U(3)}`, kind: "group", id: U(3), fromId: U(201), count: 1 }), s, "same mark = same map");
s = m.bumpMark(s, `group:${U(3)}`);
assert.equal(s[`group:${U(3)}`].count, 2);
s = m.applyMarkEvent(s, { key: `group:${U(3)}`, cleared: true });
assert.deepEqual(s, {});
assert.deepEqual(m.applyMarkEvent({}, { key: "x:1", kind: "x", id: "1", fromId: "2" }), {}, "unknown kind ignored");
let live = m.syncLoaded(marks, `dm:${MERT}`, [...msgs, { id: U(107), from: { id: MERT } }], ME);
assert.equal(live[`dm:${MERT}`].count, 5);
live = m.syncLoaded(live, `dm:${MERT}`, [...msgs, { id: U(107), from: { id: MERT } }, { id: U(108), from: { id: ME } }], ME);
assert.equal(live[`dm:${MERT}`].count, 5, "my own reply does not count");

// optimistic + whole chat
const lm = m.localMark({ kind: "dm", id: MERT }, msgs[2], msgs, ME);
assert.equal(lm.count, 4);
assert.equal(lm.fromId, U(103));
assert.equal(m.localMark({ kind: "dm", id: MERT }, { id: "temp-1" }, msgs, ME), null, "optimistic ids cannot be marked");
assert.equal(m.newestMessage([...msgs, { id: "temp-2" }]).id, U(106));
assert.deepEqual(m.markerFor(lm), { key: `dm:${MERT}`, count: 4, fromId: U(103), fromAt: msgs[2].timestamp, marked: true });

// targets
assert.deepEqual(m.targetBody({ kind: "channel", id: U(5), serverId: U(4) }), { kind: "channel", serverId: U(4), channelId: U(5) });
assert.equal(m.targetBody({ kind: "channel", id: U(5) }), null);

// parity with the server rules
for (const n of [-3, 0, 1, 4, 98, 99, 150]) assert.equal(m.countFrom(n), server.countFrom(n), `countFrom(${n})`);
for (const [n, c] of [[0, null], [2, { count: 4 }], [7, { count: 4 }], [0, { count: 0 }]]) assert.equal(m.effectiveUnread(n, c), server.effectiveUnread(n, c));
assert.equal(m.CAP, server.CAP);
assert.deepEqual([...m.KINDS], [...server.KINDS]);
for (const t of [{ kind: "dm", id: MERT }, { kind: "group", id: U(3) }, { kind: "channel", id: U(5), serverId: U(4) }]) {
  const st = server.targetOf(m.targetBody(t), ME);
  assert.equal(m.markKey(t.kind, t.id), server.markKey(st.kind, st.convId), "same key on both sides");
}

console.log("unreadMarks selftest: ok");
