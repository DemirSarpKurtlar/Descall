// Glare handling for a remote offer (perfect negotiation).
// Run from frontend/: node src/lib/webrtcNegotiation.selftest.mjs
import assert from "node:assert/strict";
import { applyRemoteOffer } from "./webrtcNegotiation.js";

globalThis.RTCSessionDescription ??= class {
  constructor(init) {
    Object.assign(this, init);
  }
};

/** Signaling-state machine with the browser's rule: no rollback in "stable". */
function fakePc(state = "stable") {
  const pc = {
    signalingState: state,
    remoteDescription: null,
    calls: [],
    async setLocalDescription(desc) {
      pc.calls.push(`sld:${desc?.type}`);
      if (desc?.type === "rollback") {
        if (pc.signalingState === "stable") throw new Error("InvalidStateError: rollback in stable");
        pc.signalingState = "stable";
      }
    },
    async setRemoteDescription(desc) {
      pc.calls.push(`srd:${desc?.type}`);
      pc.remoteDescription = desc;
      if (desc?.type === "offer") pc.signalingState = "have-remote-offer";
    },
  };
  return pc;
}
const offer = { type: "offer", sdp: "v=0" };

// No glare: applied as is.
{
  const pc = fakePc();
  assert.deepEqual(await applyRemoteOffer(pc, offer, { polite: false, makingOffer: false }), { accepted: true, rolledBack: false });
  assert.deepEqual(pc.calls, ["srd:offer"]);
}

// Our offer is on the wire (have-local-offer): impolite keeps it, polite rolls back.
{
  const imp = fakePc("have-local-offer");
  assert.deepEqual(await applyRemoteOffer(imp, offer, { polite: false, makingOffer: false }), { accepted: false, rolledBack: false });
  assert.deepEqual(imp.calls, []);
  const pol = fakePc("have-local-offer");
  assert.deepEqual(await applyRemoteOffer(pol, offer, { polite: true, makingOffer: false }), { accepted: true, rolledBack: true });
  assert.equal(pol.signalingState, "have-remote-offer");
}

// Dec 2026: we are still inside createOffer (makingOffer, state "stable"). The
// polite side used to roll back a stable pc: the rollback threw, the whole
// apply rejected and the other side never got an answer ("answer-timeout").
// Now the offer is applied without a rollback; our own offer then fails to
// commit (state moved on) and is reported as superseded so it is sent again.
{
  const pc = fakePc("stable");
  const res = await applyRemoteOffer(pc, offer, { polite: true, makingOffer: true });
  assert.deepEqual(res, { accepted: true, rolledBack: true });
  assert.deepEqual(pc.calls, ["srd:offer"], "no rollback of a stable pc");
  assert.equal(pc.signalingState, "have-remote-offer", "ready to answer");
  const imp = fakePc("stable");
  assert.deepEqual(await applyRemoteOffer(imp, offer, { polite: false, makingOffer: true }), { accepted: false, rolledBack: false }, "impolite ignores it");
}

// have-remote-offer (a second offer before we answered): polite applies the newer one.
{
  const pc = fakePc("have-remote-offer");
  assert.deepEqual(await applyRemoteOffer(pc, offer, { polite: true, makingOffer: false }), { accepted: true, rolledBack: false });
}

assert.deepEqual(await applyRemoteOffer(null, offer, { polite: true }), { accepted: false, rolledBack: false });

// Server voice (Dec 2026): glare was detected only in "have-local-offer", never
// while our offer was still being created. The impolite side then answered the
// remote offer, its own offer failed to commit, and offerToPeer's catch closed
// the link it had just answered on: the other side waited for an answer that
// never came ("answer-timeout") until the watchdog re-offered.
{
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../hooks/useServerVoice.js", import.meta.url), "utf8");
  const start = src.indexOf("const onOffer = async");
  const onOffer = src.slice(start, src.indexOf("const onAnswer = async", start));
  assert.match(onOffer, /applyRemoteOffer\(peer\.pc, offer, \{[\s\S]{0,160}makingOffer: Boolean\(peer\.makingOffer\)/, "onOffer sees an offer still being made");
  const offerTo = src.slice(src.indexOf("const offerToPeer = useCallback("), src.indexOf("mesh link recovery (voice-drops-03)"));
  assert.match(offerTo, /peer\.makingOffer = true;/, "offerToPeer flags its offer");
  assert.match(offerTo, /finally \{\s*peer\.makingOffer = false;/);
  assert.match(offerTo, /pcMapRef\.current\.get\(user\.id\) === peer && !pc\.remoteDescription/, "never closes a link a remote offer took over");
  const reneg = src.slice(src.indexOf("const renegotiateWithPeer = useCallback("), src.indexOf("const offerToPeer = useCallback("));
  assert.match(reneg, /peerData\.makingOffer = true;/, "restarts / renegotiations flag their offer");
}

console.log("webrtcNegotiation.selftest ok");
