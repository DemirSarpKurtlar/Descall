// Browser side of the two-peer voice reliability e2e (bundled by run.cjs).
// Real engine modules (peer factory, perfect negotiation, recovery machine,
// link watchdog, failure reporter) and the real backend group-call relay; the
// peer bookkeeping below mirrors hooks/useGroupCall.js without React.
import { io } from "socket.io-client";
import { createPeerConnection, attachLocalTracks, commitLocalDescription } from "../../src/lib/webrtcPeerFactory.js";
import { applyRemoteOffer, isPolitePeer } from "../../src/lib/webrtcNegotiation.js";
import { createCallRecovery } from "../../src/lib/callConnectionMachine.js";
import { WATCHDOG_TICK_MS, linkWatchdogDecision, staleOfferPlan } from "../../src/lib/meshLinkWatchdog.js";
import { createLinkFailureReporter } from "../../src/lib/linkFailureReport.js";

const log = (...a) => console.log(`[peer ${window.__me || "?"}]`, ...a);

window.startPeer = async ({ me, peer, groupId, initiator, iceServers }) => {
  window.__me = me;
  const st = { me, peer, groupId, pd: null, dropAnswers: 0, dropOffers: 0, reports: [], restarts: 0 };
  window.__st = st;
  const socket = io(window.location.origin, { auth: { userId: me }, transports: ["websocket"], reconnectionDelay: 300, reconnectionDelayMax: 600 });
  st.socket = socket;
  await new Promise((r) => socket.once("connect", r));
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
  const reporter = createLinkFailureReporter({ send: (s) => st.reports.push(s), kind: "group", platform: () => "web" });

  const emit = (name, payload) => {
    if (name === "group:call:answer" && st.dropAnswers > 0) { st.dropAnswers -= 1; log("test: answer dropped"); return; }
    if (name === "group:call:offer" && st.dropOffers > 0) { st.dropOffers -= 1; log("test: offer dropped"); return; }
    socket.emit(name, payload);
  };

  async function renegotiate(opts = {}) {
    const pd = st.pd;
    if (!pd || !socket.connected) return;
    const pc = pd.pc;
    if (opts.iceRestart && !pd.makingOffer) {
      const plan = staleOfferPlan(pc);
      if (plan === "resend") {
        emit("group:call:offer", { groupId, toUserId: peer, offer: pc.localDescription, callType: "voice" });
        pd.offeredAt = Date.now();
        return;
      }
      if (plan === "rollback") {
        try { await pc.setLocalDescription({ type: "rollback" }); } catch { /* ignore */ }
      }
    }
    for (let i = 0; i < 10 && pc.signalingState !== "stable"; i += 1) await new Promise((r) => setTimeout(r, 100));
    if (pc.signalingState !== "stable") { log("WebRTC renegotiate skipped:", pc.signalingState); return; }
    pd.makingOffer = true;
    try {
      const offer = await pc.createOffer(opts.iceRestart ? { iceRestart: true } : undefined);
      await commitLocalDescription(pc, offer);
      log("WebRTC offer", opts.iceRestart ? "restart" : "plain", /a=ice-ufrag:(\S+)/.exec(offer.sdp)?.[1], /a=ice-ufrag:(\S+)/.exec(pc.localDescription.sdp)?.[1]);
      emit("group:call:offer", { groupId, toUserId: peer, offer: pc.localDescription, callType: "voice" });
    } finally {
      pd.makingOffer = false;
    }
  }

  function buildPc() {
    const pc = createPeerConnection({ iceServers });
    attachLocalTracks(pc, stream);
    const pd = { pc, pendingIce: st.early || [], offeredAt: null, negotiatedAt: null, makingOffer: false };
    st.early = null;
    st.pd = pd;
    pc.onicecandidate = (e) => { if (e.candidate && socket.connected) socket.emit("group:call:ice", { groupId, toUserId: peer, candidate: e.candidate }); };
    pc.ontrack = (e) => {
      const el = new Audio();
      el.srcObject = e.streams[0] || new MediaStream([e.track]);
      // Played (not muted): inbound totalAudioEnergy only grows while the audio is rendered.
      el.play().catch(() => {});
    };
    pc.onsignalingstatechange = () => {
      if (pc.signalingState === "have-local-offer") pd.offeredAt = Date.now();
      else if (pc.signalingState === "stable") { pd.offeredAt = null; if (pc.remoteDescription) pd.negotiatedAt = Date.now(); }
    };
    pd.recovery = createCallRecovery({
      polite: isPolitePeer(me, peer),
      restart: () => { st.restarts += 1; renegotiate({ iceRestart: true }).catch((e) => log("WebRTC restart failed:", e?.message || e)); },
    });
    pd.recovery.socketChanged(socket.connected);
    const onState = () => {
      if (pc.connectionState === "connected") reporter.connected(peer);
      else if (pc.connectionState === "failed") void reporter.report(peer, pc, { trigger: "failed" });
      pd.recovery.update({ connectionState: pc.connectionState, iceConnectionState: pc.iceConnectionState });
    };
    pc.onconnectionstatechange = onState;
    pc.oniceconnectionstatechange = onState;
    return pd;
  }

  async function flush(pd) {
    const list = pd.pendingIce.splice(0);
    for (const c of list) await pd.pc.addIceCandidate(c).catch(() => {});
  }

  socket.on("connect", () => st.pd?.recovery.socketChanged(true));
  socket.on("disconnect", () => st.pd?.recovery.socketChanged(false));
  socket.on("group:call:accepted", async () => {
    const pd = st.pd || buildPc();
    pd.makingOffer = true;
    try {
      const offer = await pd.pc.createOffer();
      await commitLocalDescription(pd.pc, offer);
      emit("group:call:offer", { groupId, toUserId: peer, offer: pd.pc.localDescription, callType: "voice" });
    } finally {
      pd.makingOffer = false;
    }
  });
  socket.on("group:call:offer", async ({ fromUserId, offer }) => {
    if (fromUserId !== peer) return;
    const pd = st.pd || buildPc();
    const { accepted } = await applyRemoteOffer(pd.pc, offer, { polite: isPolitePeer(me, peer), makingOffer: pd.makingOffer });
    if (!accepted) return;
    await flush(pd);
    const answer = await pd.pc.createAnswer();
    await commitLocalDescription(pd.pc, answer);
    emit("group:call:answer", { groupId, toUserId: peer, answer: pd.pc.localDescription });
  });
  socket.on("group:call:answer", async ({ fromUserId, answer }) => {
    const pd = st.pd;
    if (fromUserId !== peer || !pd || pd.pc.signalingState !== "have-local-offer") return;
    await pd.pc.setRemoteDescription(answer);
    await flush(pd);
  });
  socket.on("group:call:ice", async ({ fromUserId, candidate }) => {
    const pd = st.pd;
    if (fromUserId !== peer) return;
    if (!pd || !pd.pc.remoteDescription) { (pd ? pd.pendingIce : (st.early ||= [])).push(candidate); return; }
    try { await pd.pc.addIceCandidate(candidate); } catch { if (pd.pendingIce.length < 64) pd.pendingIce.push(candidate); }
  });

  // The link watchdog, as in useGroupCall.
  setInterval(() => {
    const pd = st.pd;
    if (!pd || !socket.connected || pd.makingOffer) return;
    const pc = pd.pc;
    const d = linkWatchdogDecision({
      signalingState: pc.signalingState,
      connectionState: pc.connectionState,
      iceConnectionState: pc.iceConnectionState,
      hasRemoteDescription: Boolean(pc.remoteDescription),
      offeredAt: pd.offeredAt,
      negotiatedAt: pd.negotiatedAt,
    });
    if (d.action !== "stalled") return;
    if (d.linkUp) {
      pd.offeredAt = Date.now();
      void (async () => { try { await pc.setLocalDescription({ type: "rollback" }); } catch { /* */ } await renegotiate(); })();
      return;
    }
    if (pd.recovery.stalled()) { log("watchdog:", d.reason); void reporter.report(peer, pc, { trigger: d.reason }); }
  }, WATCHDOG_TICK_MS);

  if (initiator) socket.emit("group:call:start", { groupId, callType: "voice", memberIds: [peer] });
  return true;
};

window.peerAccept = ({ groupId, toUserId }) => { window.__st.socket.emit("group:call:accept", { groupId, toUserId }); };
window.testDrop = ({ answers = 0, offers = 0 }) => { window.__st.dropAnswers = answers; window.__st.dropOffers = offers; };
window.forceNetworkChange = () => window.__st.pd?.recovery.networkChanged();
window.socketDown = () => window.__st.socket.disconnect();
window.socketUp = () => window.__st.socket.connect();

window.linkInfo = async () => {
  const st = window.__st;
  const pc = st?.pd?.pc;
  if (!pc) return { state: "none" };
  let received = 0;
  let energy = 0;
  let sent = 0;
  const stats = await pc.getStats();
  stats.forEach((r) => {
    if (r.type === "inbound-rtp" && r.kind === "audio") { received += r.packetsReceived || 0; energy += r.totalAudioEnergy || 0; }
    if (r.type === "outbound-rtp" && r.kind === "audio") sent += r.packetsSent || 0;
  });
  const ufrag = /a=ice-ufrag:(\S+)/.exec(pc.localDescription?.sdp || "")?.[1] || "";
  let pair = "?/?";
  const byId = new Map();
  stats.forEach((r) => byId.set(r.id, r));
  stats.forEach((r) => {
    if (r.type === "transport" && r.selectedCandidatePairId) {
      const cp = byId.get(r.selectedCandidatePairId);
      pair = `${byId.get(cp?.localCandidateId)?.candidateType || "?"}/${byId.get(cp?.remoteCandidateId)?.candidateType || "?"}`;
    }
  });
  return { pair, state: pc.connectionState, signaling: pc.signalingState, received, sent, energy, ufrag, restarts: st.restarts, reports: st.reports, socket: st.socket.connected };
};
