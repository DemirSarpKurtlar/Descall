// node src/lib/meshIceReplay.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createMeshIceLog } from "./meshIceReplay.js";

const cand = (n, ufrag = "uA") => ({
  candidate: `candidate:${n} 1 udp 1 10.0.0.${n} 5000 typ relay ufrag ${ufrag}`,
  sdpMid: "0",
  sdpMLineIndex: 0,
  usernameFragment: ufrag,
});
const pcOf = (ice = "checking", conn = "connecting") => ({ iceConnectionState: ice, connectionState: conn });

// Two links: bob still negotiating, carol connected.
{
  const log = createMeshIceLog();
  const bob = pcOf();
  const carol = pcOf("connected", "connected");
  log.add("bob", bob, cand(1));
  log.add("bob", bob, cand(2), { sent: false }); // gathered while the socket was down
  log.add("carol", carol, cand(3));
  log.add("carol", carol, cand(4), { sent: false });

  const plan = log.replayPlan([["bob", bob], ["carol", carol]]);
  assert.deepEqual(plan.map((p) => [p.peerId, p.candidates.map((c) => c.candidate.split(" ")[4])]), [["bob", ["10.0.0.1", "10.0.0.2"]]], "only the link that is not up, with every logged candidate (sent or not)");

  assert.equal(log.takeMissed("bob", bob), true, "bob dropped a candidate while offline: restart");
  assert.equal(log.takeMissed("bob", bob), false, "flag cleared");
  assert.equal(log.takeMissed("carol", carol), false, "a connected link never asks for a restart");
}

// A rebuilt link (new pc) does not replay the old one's candidates.
{
  const log = createMeshIceLog();
  const old = pcOf();
  log.add("bob", old, cand(1), { sent: false });
  const fresh = pcOf();
  assert.deepEqual(log.replayPlan([["bob", fresh]]), [], "other pc: nothing logged for it");
  assert.equal(log.takeMissed("bob", fresh), false);
  log.add("bob", fresh, cand(5));
  assert.equal(log.replayPlan([["bob", fresh]])[0].candidates.length, 1, "new pc, new log");
  assert.equal(log.takeMissed("bob", fresh), false, "the old pc's missed flag went with it");
}

// ICE restart (new ufrag): only the new session is replayed. Ids are compared as strings.
{
  const log = createMeshIceLog();
  const pc = pcOf();
  log.add(7, pc, cand(1, "uA"));
  log.add(7, pc, cand(2, "uB"));
  assert.deepEqual(log.replayPlan([["7", pc]])[0].candidates.map((c) => c.usernameFragment), ["uB"]);
}

// Bounded replays per session, drop / clear, bad input.
{
  const log = createMeshIceLog();
  const pc = pcOf();
  log.add("bob", pc, cand(1));
  for (let i = 0; i < 3; i += 1) assert.equal(log.replayPlan([["bob", pc]]).length, 1);
  assert.deepEqual(log.replayPlan([["bob", pc]]), [], "replay budget spent");
  assert.equal(log.add(null, pc, cand(2)), false);
  assert.equal(log.add("x", null, cand(2)), false);
  assert.equal(log.add("x", pc, null), false);
  log.drop("bob");
  assert.equal(log.size(), 0);
  log.add("a", pc, cand(1));
  log.clear();
  assert.equal(log.size(), 0);
  assert.deepEqual(log.replayPlan(null), []);
}

// The hooks use it: log every candidate, replay on reconnect / rejoin, restart a link that missed one.
{
  const sv = readFileSync(new URL("../hooks/useServerVoice.js", import.meta.url), "utf8");
  assert.match(sv, /meshIceLogRef\.current\?\.add\(userId, pc, e\.candidate, \{ sent \}\)/, "server voice logs every own candidate");
  assert.match(sv, /meshIceLogRef\.current\?\.replayPlan\(/, "server voice replays on rejoin");
  assert.match(sv, /meshIceLogRef\.current\?\.takeMissed\(/, "server voice restarts a link that missed a candidate");
  const gc = readFileSync(new URL("../hooks/useGroupCall.js", import.meta.url), "utf8");
  assert.match(gc, /meshIceLogRef\.current\?\.add\(userId, pc, e\.candidate, \{ sent \}\)/, "group logs every own candidate");
  assert.match(gc, /meshIceLogRef\.current\?\.replayPlan\(/, "group replays on reconnect");
  assert.match(gc, /meshIceLogRef\.current\?\.takeMissed\(/, "group restarts a link that missed a candidate");
}

console.log("meshIceReplay.selftest: ok");
