// Owner report (Dec 2026, "biri mesaj isteği gönderince gönderdiği mesajlar gelmiyor
// kabul edince"): the sender's request rows must merge with the thread the server
// hands over after the accept, never show twice and lose the request note.
// Run: node src/lib/messageRequestThread.selftest.mjs
import assert from "node:assert/strict";
import { markRequestRow, clearRequestPending } from "./messageRequestThread.js";
import { reconcileHistoryWindow, isOptimistic } from "./chatCache.js";

const temp = { id: "temp-1", text: "selam", sending: true, timestamp: "2026-12-05T10:00:00.000Z", from: { id: "me" } };
const other = { id: "m0", text: "eski", timestamp: "2026-12-01T10:00:00.000Z", from: { id: "me" } };

// dm:request:sent adopts the stored id and server time, keeps the note.
let rows = markRequestRow([other, temp], "temp-1", { messageId: "m1", timestamp: "2026-12-05T10:00:01.000Z", requestName: "Ayşe" });
const marked = rows.find((r) => r.id === "m1");
assert.ok(marked, "the row takes the stored id");
assert.equal(marked.requestPending, true);
assert.equal(marked.sending, false);
assert.equal(marked.requestName, "Ayşe");
assert.equal(marked.timestamp, "2026-12-05T10:00:01.000Z");
assert.equal(rows.find((r) => r.id === "m0"), other, "other rows untouched");

// Older servers send no id: the temp row stays, marked.
const legacy = markRequestRow([temp], "temp-1", { requestName: "" });
assert.equal(legacy[0].id, "temp-1");
assert.equal(legacy[0].requestPending, true);
// Unknown temp id: same array back.
const same = [temp];
assert.equal(markRequestRow(same, "temp-9", { messageId: "m9" }), same);
// The stored id already arrived (fan-out on another path): keep the temp id, no duplicate ids.
const dup = markRequestRow([{ id: "m1", text: "selam" }, temp], "temp-1", { messageId: "m1" });
assert.equal(dup.filter((r) => r.id === "m1").length, 1);

// Before the accept the sender's history is empty: the request row survives a refresh.
assert.equal(isOptimistic(marked), true, "a request row counts as local");
const refreshed = reconcileHistoryWindow(rows, []);
assert.ok(refreshed.some((r) => r.id === "m1" && r.requestPending), "an empty history keeps the request row");

// After the accept the server sends the thread with the same id: one row, no note.
const serverRow = { id: "m1", text: "selam", timestamp: "2026-12-05T10:00:01.000Z", from: { id: "me" }, deliveredAt: null };
const merged = reconcileHistoryWindow(rows, [serverRow]);
assert.equal(merged.filter((r) => r.id === "m1").length, 1, "the stored message is not shown twice");
const m1 = merged.find((r) => r.id === "m1");
assert.equal(m1.requestPending, undefined, "a request row returned by the friends-only history is a normal message");
assert.equal(m1.requestName, undefined);
const inc = reconcileHistoryWindow(rows, [serverRow], { incremental: true });
assert.equal(inc.find((r) => r.id === "m1").requestPending, undefined, "incremental merges clear it too");

// dm:request:accepted clears every note of that thread.
const cleared = clearRequestPending(rows);
assert.ok(cleared.every((r) => !r.requestPending && !("requestName" in r)));
const plain = [other];
assert.equal(clearRequestPending(plain), plain, "nothing to clear: same array");
assert.deepEqual(clearRequestPending(undefined), []);

console.log("messageRequestThread selftest OK");
