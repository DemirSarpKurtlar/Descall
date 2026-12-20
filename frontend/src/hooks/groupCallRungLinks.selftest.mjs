// Call link fixes from the Dec 2026 error log pass (Hata Kayıtları, call links).
//
// Group: the caller pre-creates a link for every member it rings. Camera on,
// screen share start / stop and network-change restarts offered on those links
// while the member had no seat; the server drops such offers, so 8 s later the
// watchdog reported "answer-timeout" (never negotiated, no remote candidate,
// own gathering fine: the shape of nearly every group answer-timeout report),
// and a member who accepted afterwards waited for the next watchdog resend,
// because the accept path skips a link already in have-local-offer.
//
// DM: a candidate the engine refused (an ICE restart's candidates arriving
// while its offer was still being applied) was dropped, and the link report
// read remote candidates from getStats() only (Chrome forgets them once a link
// failed), so "no-remote-cands" was reported for links whose candidates came.
//
// This test fails on the old code. Run from frontend/: node src/hooks/groupCallRungLinks.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const group = readFileSync(join(here, "useGroupCall.js"), "utf8");
const dm = readFileSync(join(here, "useCall.js"), "utf8");

function body(src, startMarker, endMarker) {
  const start = src.indexOf(startMarker);
  assert.ok(start >= 0, `missing ${startMarker}`);
  const end = src.indexOf(endMarker, start + startMarker.length);
  assert.ok(end > start, `missing end of ${startMarker}`);
  return src.slice(start, end);
}

/* ---------------------------------------------- group: rung members' links */
{
  const start = body(group, "const startGroupCall = useCallback(", "const acceptGroupCall = useCallback(");
  assert.match(start, /awaitingJoin:\s*true/, "startGroupCall marks the links of rung members");

  const reneg = body(group, "const renegotiateWithPeer = useCallback(", "}, [activeGroupId, callType]);");
  const guard = reneg.indexOf("linkAwaitsJoin(peerData)");
  assert.ok(guard > 0, "renegotiateWithPeer skips links of members without a seat");
  const firstEmit = reneg.indexOf('emit("group:call:offer"');
  assert.ok(firstEmit > guard, "the skip comes before any offer is sent");
  assert.ok(reneg.indexOf("ensureIceServersForCall") > guard, "and before the restart path");

  const accept = body(group, "const onAccept = async (", "const playAcceptOnce = ");
  assert.match(accept, /awaitingJoin = false/, "accepting clears the mark before the first offer");
  assert.ok(accept.indexOf("awaitingJoin = false") < accept.indexOf('emit("group:call:offer"'));
  const joined = body(group, "const onParticipantJoined = async (", "const onAnswer = async (");
  assert.match(joined, /awaitingJoin = false/, "a joined member's link may be offered on");
  const offer = body(group, "const onOffer = async (", "const onLeft = ");
  assert.match(offer, /awaitingJoin = false/, "an offer from them means they are seated");

  const watchdog = body(group, "const timer = setInterval(() => {", "}, WATCHDOG_TICK_MS);");
  assert.match(watchdog, /linkAwaitsJoin\(peerData\)/, "the watchdog leaves rung members' links alone");
  const network = body(group, "subscribeNetworkChange(() => {", "});");
  assert.match(network, /linkAwaitsJoin\(peerData\)/, "a network change does not restart rung members' links");

  assert.match(group, /filter\(\(\[, peerData\]\) => linkNegotiationStarted\(peerData\?\.pc\)\)/,
    "setup telemetry counts only links that negotiated as link attempts");
}

/* ---------------------------------------------- DM: remote candidates */
{
  assert.match(dm, /flushPendingIce\(pc, pendingIceHolder/, "DM flush keeps refused candidates for the next description");
  const onIce = body(dm, "const onIce = async (", "const onEnded = ");
  assert.match(onIce, /catch \{[\s\S]*pendingIceRef\.current\.push\(candidate\)/, "a refused candidate is parked, not dropped");
  assert.match(onIce, /remoteIceTallyRef\.current\?\.added\("dm", pc, candidate\)/, "added candidates are counted");
  const report = body(dm, "const reportLinkFailure = (trigger) => {", "};");
  assert.match(report, /remote\b/, "the link report passes what really reached the ICE agent");
}

console.log("groupCallRungLinks.selftest ok");
