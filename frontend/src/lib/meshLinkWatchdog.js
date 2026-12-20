/**
 * Mesh link watchdog (voice reliability pass, 28 Nov 2026). Pure helpers used
 * by hooks/useServerVoice.js and hooks/useGroupCall.js; tested by
 * meshLinkWatchdog.selftest.mjs.
 *
 * Owner report: "many people cannot hear some of the others". In a mesh every
 * pair of people has its own RTCPeerConnection, and the recovery code only
 * reacted to a link that reached `disconnected` / `failed`. A pair whose
 * negotiation never finished never got there:
 *   - the offer or the answer was lost (socket drop, server relay refused it
 *     while the seat was still being written, a node switch): the offerer sat
 *     in `have-local-offer` forever and the other side had no link at all;
 *   - the ICE candidates were lost: both sides `stable`, ICE `new` /
 *     `checking` forever (without remote candidates Chromium never fails);
 *   - the member-joined event was missed: nobody created the link.
 * Those two people never heard each other for the whole session. This module
 * decides when such a link is stuck and what to do about it.
 */

/** An offer without an answer for this long is treated as lost. */
export const OFFER_ANSWER_TIMEOUT_MS = 8_000;
/** A negotiated link (both descriptions set) that has not connected after this long. */
export const CONNECT_TIMEOUT_MS = 15_000;
/** A roster member we have no link with for this long gets an offer from us. */
export const MISSING_LINK_GRACE_MS = 5_000;
/** The polite side waits this much longer, so normally only one side offers. */
export const MISSING_LINK_POLITE_EXTRA_MS = 3_000;
/** How often the hooks run the watchdog. */
export const WATCHDOG_TICK_MS = 2_000;

function isUp(connectionState, iceConnectionState) {
  return (
    connectionState === "connected" ||
    (!connectionState && (iceConnectionState === "connected" || iceConnectionState === "completed"))
  );
}

/**
 * What to do with one existing peer connection.
 *   { action: "ok" }                 connected or closed: nothing to do
 *   { action: "wait" }               still within its time
 *   { action: "stalled", reason, linkUp }  stuck: run the link recovery now
 *                                    reason "answer-timeout" | "connect-timeout";
 *                                    linkUp: media still flows (only the
 *                                    renegotiation was lost: offer again, no ICE restart)
 * `offeredAt`: when our current local offer was set (null when none).
 * `negotiatedAt`: when the last offer/answer exchange completed.
 * `inRecovery`: the regular recovery already handles a disconnected / failed link.
 */
export function linkWatchdogDecision({
  signalingState,
  connectionState,
  iceConnectionState,
  hasRemoteDescription = false,
  offeredAt = null,
  negotiatedAt = null,
  inRecovery = false,
  nowMs = Date.now(),
  offerTimeoutMs = OFFER_ANSWER_TIMEOUT_MS,
  connectTimeoutMs = CONNECT_TIMEOUT_MS,
} = {}) {
  if (signalingState === "closed" || connectionState === "closed") return { action: "ok" };
  const up = isUp(connectionState, iceConnectionState);
  // Checked first: a renegotiation offer (camera, screen share) lost on a live
  // link left it in have-local-offer, and every later renegotiation waited for
  // "stable" and gave up, so that pair never saw the next screen share.
  if (signalingState === "have-local-offer") {
    if (offeredAt != null && nowMs - offeredAt >= offerTimeoutMs) return { action: "stalled", reason: "answer-timeout", linkUp: up };
    return up ? { action: "ok" } : { action: "wait" };
  }
  if (up) return { action: "ok" };
  if (inRecovery) return { action: "wait" };
  if (connectionState === "failed" || connectionState === "disconnected") return { action: "wait" };
  if (signalingState !== "stable" || !hasRemoteDescription) return { action: "wait" };
  if (negotiatedAt != null && nowMs - negotiatedAt >= connectTimeoutMs) return { action: "stalled", reason: "connect-timeout" };
  return { action: "wait" };
}

/**
 * Roster members we should open a link to now because nobody did.
 * `missingSince` (Map id -> ms) is updated in place: entries appear when a
 * member without a link is first seen and are removed once the link exists.
 * Returns the ids to offer to.
 */
export function missingLinkPeers({
  rosterIds = [],
  linkedIds = [],
  myId = null,
  missingSince,
  nowMs = Date.now(),
  isPolite = () => false,
  graceMs = MISSING_LINK_GRACE_MS,
  politeExtraMs = MISSING_LINK_POLITE_EXTRA_MS,
} = {}) {
  const linked = new Set((linkedIds || []).map((id) => String(id)));
  const roster = new Set();
  const due = [];
  for (const raw of rosterIds || []) {
    if (raw == null) continue;
    const id = String(raw);
    if (myId != null && id === String(myId)) continue;
    roster.add(id);
    if (linked.has(id)) {
      missingSince.delete(id);
      continue;
    }
    if (!missingSince.has(id)) {
      missingSince.set(id, nowMs);
      continue;
    }
    const wait = graceMs + (isPolite(id) ? politeExtraMs : 0);
    if (nowMs - missingSince.get(id) >= wait) {
      due.push(id);
      // Give the new link a fresh grace before asking again.
      missingSince.set(id, nowMs);
    }
  }
  for (const id of [...missingSince.keys()]) if (!roster.has(id)) missingSince.delete(id);
  return due;
}

/**
 * ICE candidates that arrive before their peer connection exists (or before
 * its remote description is set). Server voice used to drop them, so the
 * link could only use the candidates that came later.
 * Bounded per peer and in age; a new ICE session (other ufrag) replaces the
 * candidates of the old one.
 */
export function createEarlyIceBuffer({ maxPerPeer = 64, ttlMs = 30_000, now = () => Date.now() } = {}) {
  const byPeer = new Map(); // id -> [{ c, at }]

  function ufragOf(c) {
    if (c && typeof c.usernameFragment === "string" && c.usernameFragment) return c.usernameFragment;
    const m = /\bufrag\s+(\S+)/.exec(String(c?.candidate || ""));
    return m ? m[1] : "";
  }

  function push(peerId, candidate) {
    if (peerId == null || !candidate) return false;
    const key = String(peerId);
    const t = now();
    let list = (byPeer.get(key) || []).filter((e) => t - e.at < ttlMs);
    const u = ufragOf(candidate);
    if (u && list.some((e) => ufragOf(e.c) && ufragOf(e.c) !== u)) {
      list = list.filter((e) => ufragOf(e.c) === u || !ufragOf(e.c));
    }
    if (list.length >= maxPerPeer) list.shift();
    list.push({ c: candidate, at: t });
    byPeer.set(key, list);
    return true;
  }

  /** All fresh candidates of a peer, removed from the buffer. */
  function take(peerId) {
    if (peerId == null) return [];
    const key = String(peerId);
    const t = now();
    const list = (byPeer.get(key) || []).filter((e) => t - e.at < ttlMs).map((e) => e.c);
    byPeer.delete(key);
    return list;
  }

  function drop(peerId) {
    if (peerId != null) byPeer.delete(String(peerId));
  }

  function clear() {
    byPeer.clear();
  }

  return { push, take, drop, clear, size: (peerId) => (byPeer.get(String(peerId)) || []).length };
}

/**
 * Add remote candidates without losing any: a candidate the engine refuses
 * right now (its ICE session is not the current remote one yet, e.g. it came
 * a moment before the restart offer it belongs to) is handed back so the
 * caller can keep it for the next remote description.
 */
export async function addCandidates(pc, candidates, { makeCandidate = (c) => c } = {}) {
  const refused = [];
  for (const c of candidates || []) {
    try {
      await pc.addIceCandidate(makeCandidate(c));
    } catch {
      refused.push(c);
    }
  }
  return refused;
}

/**
 * Group calls pre-create a link for every member the caller rings
 * (useGroupCall startGroupCall, `awaitingJoin`), so the first offer can go out
 * the moment someone accepts. Until that member takes a seat the server drops
 * every offer to them (group relays need both people in the call). Camera on,
 * screen share start / stop and network-change restarts used to offer on those
 * links anyway: the offer vanished, the watchdog reported "answer-timeout" 8 s
 * later (most of the group answer-timeout reports, Dec 2026: never negotiated,
 * no remote candidate, own gathering fine), and a member who accepted after it
 * waited for the next watchdog resend before they heard anyone, because the
 * accept path skips a link that is already in have-local-offer.
 * True while such a link has not negotiated anything yet: do not offer on it.
 * The tracks added to it meanwhile go out with the accept path's first offer.
 */
export function linkAwaitsJoin(peerData) {
  if (!peerData || !peerData.awaitingJoin) return false;
  const pc = peerData.pc;
  return !pc?.localDescription && !pc?.remoteDescription;
}

/**
 * Has this link started negotiating (an offer or answer on either side)? The
 * setup telemetry counts only those as link attempts: the pre-created links of
 * rung members who never joined read as failed links ("peers" without audio).
 */
export function linkNegotiationStarted(pc) {
  return Boolean(pc && (pc.localDescription || pc.remoteDescription));
}

/**
 * What to do with an offer that never got its answer before offering again.
 *   "resend"   the very first offer of this connection: send the same offer
 *              again. Rolling it back drops the transceivers' mids, the next
 *              offer numbers its m-lines differently, and a peer that did apply
 *              the first one refuses it ("order of m-lines ... doesn't match"),
 *              so the link could never be set up (found by the two-peer e2e).
 *   "rollback" a later offer (restart, camera, screen share): roll back to the
 *              last agreed state and make a new one.
 *   "none"     no offer pending.
 */
export function staleOfferPlan(pc) {
  if (!pc || pc.signalingState !== "have-local-offer") return "none";
  if (!pc.currentRemoteDescription && pc.localDescription?.type === "offer") return "resend";
  return "rollback";
}
