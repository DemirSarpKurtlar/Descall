// node src/lib/groupCallResume.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { planGroupResume } from "./groupCallResume.js";

const base = { activeGroupId: "g1", inCall: true, myId: "me", localPeerIds: ["a", "b"] };

// Seat kept: links stay, ICE replayed, people who left meanwhile dropped (no one else).
assert.deepEqual(
  planGroupResume({ ...base, payload: { groupId: "g1", rejoin: true, participants: ["a", "c"] } }),
  { action: "keep", drop: ["b"], replay: true }
);
// Seat lost: every old link goes, nothing replayed (the peers closed theirs).
assert.deepEqual(
  planGroupResume({ ...base, payload: { groupId: "g1", rejoin: false, participants: ["a", "b"] } }),
  { action: "reset", drop: ["a", "b"], replay: false }
);
// Call gone.
assert.equal(planGroupResume({ ...base, payload: { groupId: "g1", rejoin: false, ended: true } }).action, "end");
// Another group / not in a call / no payload: nothing.
assert.equal(planGroupResume({ ...base, payload: { groupId: "g2", rejoin: true, participants: [] } }).action, "ignore");
assert.equal(planGroupResume({ ...base, inCall: false, payload: { groupId: "g1", ended: true } }).action, "ignore");
assert.equal(planGroupResume({ ...base }).action, "ignore");
// Our own id in the roster never counts as a peer; ids compare as strings.
assert.deepEqual(
  planGroupResume({ ...base, localPeerIds: [1, "me"], payload: { groupId: "g1", rejoin: true, participants: ["me", "1"] } }),
  { action: "keep", drop: [], replay: true }
);

// The hook replays ICE only on a kept seat (not on every connect), and handles the answer.
const hook = readFileSync(new URL("../hooks/useGroupCall.js", import.meta.url), "utf8");
assert.ok(hook.includes('socket.on("group:call:resumed"'), "useGroupCall listens for group:call:resumed");
assert.ok(hook.includes("planGroupResume("), "useGroupCall uses planGroupResume");
const onUp = hook.slice(hook.indexOf("const onUp = () =>"), hook.indexOf('socket.on("connect", onUp)'));
assert.ok(onUp.length > 0 && !onUp.includes("replayPlan"), "connect no longer replays ICE before the seat is confirmed");

console.log("groupCallResume selftest: ok");
