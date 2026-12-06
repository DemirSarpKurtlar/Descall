// The other side's candidates on a mesh link: parked ones are always added,
// and the report counts what really reached the ICE agent.
// Run from frontend/: node src/lib/meshRemoteIce.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRemoteIceTally, flushPendingIce } from "./meshRemoteIce.js";
import { createMeshIceLog } from "./meshIceReplay.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cand = (n, typ = "host", ufrag = "R1") => ({
  candidate: `candidate:${n} 1 udp 1 192.0.2.${n} ${5000 + n} typ ${typ} ufrag ${ufrag}`,
  sdpMid: "0",
  sdpMLineIndex: 0,
  usernameFragment: ufrag,
});
const sdpWith = (ufrag) => `v=0\r\na=ice-ufrag:${ufrag}\r\n`;

/** A peer connection whose addIceCandidate takes a moment and can refuse. */
function fakePc({ refuse = () => false, ms = 5 } = {}) {
  const added = [];
  return {
    added,
    connectionState: "new",
    iceGatheringState: "complete",
    remoteDescription: { type: "offer", sdp: sdpWith("R1") },
    async addIceCandidate(c) {
      await sleep(ms);
      if (refuse(c)) throw new Error("refused");
      added.push(c.candidate);
    },
  };
}

// 1. Candidates parked while a flush awaits are added too (the old flush
//    replaced the parked list with its own refusals and lost them).
{
  const pc = fakePc();
  const holder = { pendingIce: [cand(1), cand(2)] };
  const run = flushPendingIce(pc, holder);
  await sleep(2);
  holder.pendingIce.push(cand(3)); // onIce while the remote description was being applied
  const n = await run;
  assert.equal(n, 3);
  assert.deepEqual(pc.added.map((c) => c.split(" ")[0]), ["candidate:1", "candidate:2", "candidate:3"]);
  assert.deepEqual(holder.pendingIce, []);
}

// 2. Refused ones stay parked (restart offer still being applied), capped; a failed link keeps none.
{
  const pc = fakePc({ refuse: (c) => c.candidate.startsWith("candidate:2 ") });
  const holder = { pendingIce: [cand(1), cand(2), cand(3)] };
  const seen = [];
  assert.equal(await flushPendingIce(pc, holder, { onAdded: (c) => seen.push(c.candidate.split(" ")[0]) }), 2);
  assert.deepEqual(seen, ["candidate:1", "candidate:3"]);
  assert.equal(holder.pendingIce.length, 1);
  const many = { pendingIce: Array.from({ length: 10 }, (_, i) => cand(i + 10)) };
  await flushPendingIce(fakePc({ refuse: () => true, ms: 0 }), many, { keep: 4 });
  assert.equal(many.pendingIce.length, 4, "at most `keep` refused candidates");
  const failed = fakePc({ refuse: () => true, ms: 0 });
  failed.connectionState = "failed";
  const f = { pendingIce: [cand(1)] };
  await flushPendingIce(failed, f);
  assert.deepEqual(f.pendingIce, []);
  assert.equal(await flushPendingIce(null, { pendingIce: [cand(1)] }), 0);
  assert.equal(await flushPendingIce(pc, { pendingIce: [] }), 0);
}

// 3. The tally counts the other side's candidates per link and remote ICE session.
{
  const tally = createRemoteIceTally();
  const pc = fakePc();
  assert.deepEqual(tally.counts("a", pc), { total: 0, host: 0, srflx: 0, prflx: 0, relay: 0 });
  assert.equal(tally.counts("a", null), null);
  tally.added("a", pc, cand(1, "host"));
  tally.added("a", pc, cand(2, "srflx"));
  tally.added("a", pc, cand(3, "relay"));
  assert.equal(tally.added("a", pc, cand(3, "relay")), false, "a duplicate counts once");
  assert.equal(tally.added("a", pc, { candidate: "", sdpMid: "0" }), false, "end-of-candidates is not a candidate");
  assert.deepEqual(tally.counts("a", pc), { total: 3, host: 1, srflx: 1, prflx: 0, relay: 1 });
  // ICE restart (new remote ufrag): the old session no longer counts.
  pc.remoteDescription = { type: "offer", sdp: sdpWith("R2") };
  assert.equal(tally.counts("a", pc).total, 0);
  tally.added("a", pc, cand(4, "relay", "R2"));
  assert.deepEqual(tally.counts("a", pc), { total: 1, host: 0, srflx: 0, prflx: 0, relay: 1 });
  // A new pc for the same peer starts over.
  assert.equal(tally.counts("a", fakePc()).total, 0);
  tally.drop("a");
  assert.equal(tally.size(), 0);
  // The wire never carries addresses: counts only.
  tally.added("b", pc, cand(5, "host", "R2"));
  assert.ok(!JSON.stringify(tally.counts("b", pc)).includes("192.0.2"));
}

// 4. This side's gathered candidates per link (mesh log): zeros when gathering
//    completed without a single candidate, unknown while it runs / other pc.
{
  const log = createMeshIceLog();
  const pc = fakePc();
  assert.deepEqual(log.gathered("a", pc), { total: 0, host: 0, srflx: 0, prflx: 0, relay: 0 });
  const gathering = { ...fakePc(), iceGatheringState: "gathering" };
  assert.equal(log.gathered("a", gathering), null);
  log.add("a", pc, cand(1, "host", "L1"));
  log.add("a", pc, cand(2, "relay", "L1"));
  assert.deepEqual(log.gathered("a", pc), { total: 2, host: 1, srflx: 0, prflx: 0, relay: 1 });
  assert.equal(log.gathered("a", fakePc()), null, "another pc of the same peer: unknown");
  assert.equal(log.gathered(null, pc), null);
}

// 5. Group call (root cause, Dec 2026): a joiner pre-creates its links, so the
//    offers of the people already in the call land on an existing pc. That path
//    applied the offer and answered without adding the candidates parked while
//    the offer was being applied: the joiner never had them.
{
  const src = readFileSync(new URL("../hooks/useGroupCall.js", import.meta.url), "utf8");
  const start = src.indexOf("const onOffer = async");
  const end = src.indexOf("const onIce = async", start);
  assert.ok(start > 0 && end > start, "onOffer found");
  const onOffer = src.slice(start, end);
  const apply = onOffer.indexOf("await applyRemoteOffer(");
  const answer = onOffer.indexOf("createAnswer()", apply);
  assert.ok(apply > 0 && answer > apply, "existing-link path found");
  assert.match(onOffer.slice(apply, answer), /await flushIce\(peerData\.pc, fromUserId\)/, "parked candidates are added before answering");
  assert.match(src, /const flushIce = async \(pc, userId\) => \{[\s\S]{0,400}flushPendingIce\(/, "group flush drains through flushPendingIce");
  assert.ok(!/peerData\.pendingIce = failedCandidates/.test(src), "no flush overwrites candidates parked meanwhile");
  assert.match(src, /remoteIceTallyRef\.current\?\.added\(fromUserId, peerData\.pc, candidate\)/, "direct adds are counted");
}
{
  const src = readFileSync(new URL("../hooks/useServerVoice.js", import.meta.url), "utf8");
  assert.match(src, /flushPendingIce\(/, "server voice flush drains through flushPendingIce");
  assert.match(src, /remoteIceTallyRef\.current\?\.added\(/, "server voice counts what it added");
}

console.log("meshRemoteIce.selftest ok");
