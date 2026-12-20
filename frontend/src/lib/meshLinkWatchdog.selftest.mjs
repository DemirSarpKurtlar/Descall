// Mesh link watchdog: stuck negotiation, missing links, early ICE buffer,
// candidate re-queue. Run from frontend/: node src/lib/meshLinkWatchdog.selftest.mjs
import assert from "node:assert/strict";
import {
  CONNECT_TIMEOUT_MS,
  MISSING_LINK_GRACE_MS,
  MISSING_LINK_POLITE_EXTRA_MS,
  OFFER_ANSWER_TIMEOUT_MS,
  addCandidates,
  createEarlyIceBuffer,
  linkAwaitsJoin,
  linkNegotiationStarted,
  linkWatchdogDecision,
  missingLinkPeers,
  staleOfferPlan,
} from "./meshLinkWatchdog.js";

/* ------------------------------------------------ linkWatchdogDecision */
{
  const base = { nowMs: 100_000 };
  assert.deepEqual(linkWatchdogDecision({ ...base, connectionState: "connected", signalingState: "stable" }), { action: "ok" });
  assert.deepEqual(linkWatchdogDecision({ ...base, connectionState: "closed", signalingState: "closed" }), { action: "ok" });
  // Firefox without connectionState: ICE connected counts.
  assert.deepEqual(linkWatchdogDecision({ ...base, iceConnectionState: "completed", signalingState: "stable" }), { action: "ok" });

  // Offer without an answer: lost after OFFER_ANSWER_TIMEOUT_MS.
  const offered = { ...base, connectionState: "new", signalingState: "have-local-offer" };
  assert.equal(linkWatchdogDecision({ ...offered, offeredAt: base.nowMs - OFFER_ANSWER_TIMEOUT_MS + 1 }).action, "wait");
  assert.deepEqual(linkWatchdogDecision({ ...offered, offeredAt: base.nowMs - OFFER_ANSWER_TIMEOUT_MS }), { action: "stalled", reason: "answer-timeout", linkUp: false });
  // A renegotiation offer (screen share) lost on a live link: offer again, media stays up.
  const live = { ...base, connectionState: "connected", signalingState: "have-local-offer" };
  assert.equal(linkWatchdogDecision({ ...live, offeredAt: base.nowMs - 1000 }).action, "ok");
  assert.deepEqual(linkWatchdogDecision({ ...live, offeredAt: base.nowMs - OFFER_ANSWER_TIMEOUT_MS }), { action: "stalled", reason: "answer-timeout", linkUp: true });
  // Also while a regular recovery runs (its restart offer can be lost the same way).
  assert.equal(linkWatchdogDecision({ ...offered, inRecovery: true, offeredAt: 0 }).action, "stalled");

  // Negotiated but ICE never connects (lost candidates): connect-timeout.
  const negotiated = { ...base, connectionState: "connecting", iceConnectionState: "checking", signalingState: "stable", hasRemoteDescription: true };
  assert.equal(linkWatchdogDecision({ ...negotiated, negotiatedAt: base.nowMs - 1000 }).action, "wait");
  assert.deepEqual(linkWatchdogDecision({ ...negotiated, negotiatedAt: base.nowMs - CONNECT_TIMEOUT_MS }), { action: "stalled", reason: "connect-timeout" });
  assert.equal(linkWatchdogDecision({ ...negotiated, connectionState: "new", iceConnectionState: "new", negotiatedAt: 0 }).action, "stalled");
  // The regular recovery owns disconnected / failed links.
  assert.equal(linkWatchdogDecision({ ...negotiated, connectionState: "failed", negotiatedAt: 0 }).action, "wait");
  assert.equal(linkWatchdogDecision({ ...negotiated, connectionState: "disconnected", negotiatedAt: 0 }).action, "wait");
  assert.equal(linkWatchdogDecision({ ...negotiated, inRecovery: true, negotiatedAt: 0 }).action, "wait");
  // A connection that was never negotiated (group call pre-creates one per member) is left alone.
  assert.equal(linkWatchdogDecision({ ...negotiated, hasRemoteDescription: false, negotiatedAt: 0 }).action, "wait");
  // Answering side mid-negotiation.
  assert.equal(linkWatchdogDecision({ ...negotiated, signalingState: "have-remote-offer", negotiatedAt: 0 }).action, "wait");
}

/* ------------------------------------------------ missingLinkPeers */
{
  const since = new Map();
  const isPolite = (id) => id === "p";
  let now = 1000;
  const run = (rosterIds, linkedIds) => missingLinkPeers({ rosterIds, linkedIds, myId: "me", missingSince: since, nowMs: now, isPolite });
  // First sighting only starts the grace; me and linked members never count.
  assert.deepEqual(run(["me", "a", "p", "l"], ["l"]), []);
  assert.deepEqual([...since.keys()].sort(), ["a", "p"]);
  now += MISSING_LINK_GRACE_MS - 1;
  assert.deepEqual(run(["me", "a", "p", "l"], ["l"]), []);
  now += 1;
  // The impolite side goes first; the polite side waits longer.
  assert.deepEqual(run(["me", "a", "p", "l"], ["l"]), ["a"]);
  now += MISSING_LINK_POLITE_EXTRA_MS;
  assert.deepEqual(run(["me", "a", "p", "l"], ["l"]), ["p"]);
  // Asked again only after a fresh grace.
  assert.deepEqual(run(["me", "a", "p", "l"], ["l"]), []);
  // Linked now / left the roster: forgotten.
  run(["me", "p"], ["p", "l"]);
  assert.deepEqual([...since.keys()], []);
  // Numeric ids compare as strings.
  const s2 = new Map();
  missingLinkPeers({ rosterIds: [7], linkedIds: [], missingSince: s2, nowMs: 0 });
  assert.deepEqual(missingLinkPeers({ rosterIds: [7], linkedIds: ["7"], missingSince: s2, nowMs: 99_999 }), []);
}

/* ------------------------------------------------ createEarlyIceBuffer */
{
  let t = 0;
  const buf = createEarlyIceBuffer({ maxPerPeer: 3, ttlMs: 10_000, now: () => t });
  const c = (ufrag, n) => ({ candidate: `candidate:${n} 1 udp 1 192.0.2.1 ${5000 + n} typ host ufrag ${ufrag}`, sdpMid: "0", usernameFragment: ufrag });
  assert.equal(buf.push("u1", c("aaaa", 1)), true);
  buf.push("u1", c("aaaa", 2));
  buf.push(5, c("x", 1));
  assert.equal(buf.size("u1"), 2);
  // A new ICE session (restart) replaces the old session's candidates.
  buf.push("u1", c("bbbb", 3));
  assert.deepEqual(buf.take("u1").map((x) => x.usernameFragment), ["bbbb"]);
  assert.deepEqual(buf.take("u1"), [], "taken once");
  // Bounded.
  for (let i = 0; i < 5; i += 1) buf.push("u2", c("cccc", i));
  assert.equal(buf.size("u2"), 3);
  // Too old candidates are dropped.
  t = 20_000;
  assert.deepEqual(buf.take("u2"), []);
  assert.equal(buf.take("5").length, 0, "expired too");
  assert.equal(buf.push(null, c("a", 1)), false);
  buf.push("u3", c("d", 1));
  buf.drop("u3");
  assert.equal(buf.size("u3"), 0);
}

/* ------------------------------------------------ addCandidates */
{
  const added = [];
  const pc = {
    async addIceCandidate(cand) {
      if (cand.usernameFragment !== "cur") throw new Error("Unknown ufrag");
      added.push(cand.candidate);
    },
  };
  const refused = await addCandidates(pc, [
    { candidate: "a", usernameFragment: "cur" },
    { candidate: "b", usernameFragment: "next" },
    { candidate: "c", usernameFragment: "cur" },
  ]);
  assert.deepEqual(added, ["a", "c"]);
  assert.deepEqual(refused.map((x) => x.candidate), ["b"], "a candidate for the coming ICE session is handed back");
}

/* ------------------------------------------------ staleOfferPlan */
{
  const offer = { type: "offer", sdp: "v=0" };
  assert.equal(staleOfferPlan(null), "none");
  assert.equal(staleOfferPlan({ signalingState: "stable", localDescription: offer }), "none");
  // First offer of the connection: resend it unchanged (a rollback renumbers the m-lines).
  assert.equal(staleOfferPlan({ signalingState: "have-local-offer", localDescription: offer, currentRemoteDescription: null }), "resend");
  // Later offer: roll back to the agreed state.
  assert.equal(staleOfferPlan({ signalingState: "have-local-offer", localDescription: offer, currentRemoteDescription: { type: "answer" } }), "rollback");
}

/* ------------------------------------------------ linkAwaitsJoin / linkNegotiationStarted */
{
  const offer = { type: "offer", sdp: "v=0" };
  const fresh = { signalingState: "stable", localDescription: null, remoteDescription: null };
  assert.equal(linkAwaitsJoin(null), false);
  // Pre-created link of a rung member: no offer until they accept.
  assert.equal(linkAwaitsJoin({ pc: fresh, awaitingJoin: true }), true);
  // Any other link (joined member, link created on their offer) may be offered on.
  assert.equal(linkAwaitsJoin({ pc: fresh }), false);
  assert.equal(linkAwaitsJoin({ pc: fresh, awaitingJoin: false }), false);
  // Once anything was negotiated the flag no longer holds the link back.
  assert.equal(linkAwaitsJoin({ pc: { ...fresh, localDescription: offer }, awaitingJoin: true }), false);
  assert.equal(linkAwaitsJoin({ pc: { ...fresh, remoteDescription: offer }, awaitingJoin: true }), false);

  assert.equal(linkNegotiationStarted(null), false);
  assert.equal(linkNegotiationStarted(fresh), false, "a rung member's stub is not a link attempt");
  assert.equal(linkNegotiationStarted({ ...fresh, localDescription: offer }), true);
  assert.equal(linkNegotiationStarted({ ...fresh, remoteDescription: offer }), true);
}

console.log("meshLinkWatchdog.selftest ok");
