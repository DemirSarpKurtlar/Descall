/**
 * Shared WebRTC peer-connection helpers (mesh calls: DM, group, server voice).
 *
 * Every mesh call site was independently constructing `new RTCPeerConnection(...)`,
 * wiring up local tracks, and closing peers with slightly different (and
 * sometimes missing) guards. This module centralizes those primitives so the
 * three mesh hooks (`useCall`, `useGroupCall`, `useServerVoice`) share one
 * implementation. It intentionally stays low-level, callers keep owning
 * `ontrack` / negotiation logic, which differs enough per call type that
 * folding it in here would just move complexity, not remove it.
 *
 * Exports:
 * - createPeerConnection({ iceServers, onIceCandidate, onTrack, onConnectionStateChange })
 *     Builds an RTCPeerConnection, defaulting `iceServers` to getIceServers().
 *     Any of the handler callbacks are optional, pass none and wire the
 *     usual `pc.onicecandidate` / `pc.ontrack` / etc. yourself afterward.
 * - attachLocalTracks(pc, stream)
 *     Adds every track of `stream` to `pc` via addTrack(track, stream).
 * - safeClosePeer(pc)
 *     Closes a peer connection, swallowing errors from an already-closed pc.
 * - replaceSenderTrack(pc, kind, track)
 *     Finds the first sender whose current track matches `kind` and calls
 *     replaceTrack(track) on it. Returns the sender, or null if none found.
 */

import { forcedIceTransportPolicy, getIceServers, normalizeIceServers, trackPeerConnection } from "./iceConfig.js";
import { preferVoiceCodecs, tuneAudioReceiver } from "./voiceProfile.js";
import { tuneLocalDescriptionSdp } from "./opusSdpPlan.js";

export function createPeerConnection({
  iceServers,
  onIceCandidate,
  onTrack,
  onConnectionStateChange,
} = {}) {
  const relay = forcedIceTransportPolicy();
  const config = {
    // Only URLs every engine accepts (lib/iceConfig.js isValidIceUrl): one bad
    // entry made the constructor throw and the whole call or channel failed.
    iceServers: normalizeIceServers(iceServers || getIceServers()),
    ...(relay ? { iceTransportPolicy: relay } : {}),
    // One transport for audio + video + data (fewer TURN allocations, faster
    // ICE) and RTCP on the same port.
    bundlePolicy: "max-bundle",
    rtcpMuxPolicy: "require",
    // No pre-gathered candidate pool (voice reliability pass, 28 Nov 2026).
    // With iceCandidatePoolSize 2, Chromium (Chrome, Edge, Electron, Android
    // WebView) ignores the ICE restart of an offer: createOffer({ iceRestart })
    // and restartIce() keep the old ufrag / pwd, so no new candidates are
    // gathered and every "restart" after a Wi-Fi <-> cellular switch, a sleep or
    // a dead TURN allocation healed nothing (proved by
    // e2e/voiceReliability/run.cjs and webrtcPeerFactory.selftest.mjs).
    iceCandidatePoolSize: 0,
  };
  let pc;
  try {
    pc = new RTCPeerConnection(config);
  } catch (err) {
    // Last resort: an engine that still refuses the list (credentials it
    // dislikes, a pool size it does not take) gets a call without TURN rather than no call.
    console.warn("[WebRTC] peer config refused, retrying with STUN only:", err?.name || err);
    pc = new RTCPeerConnection({ iceServers: normalizeIceServers([]), ...(relay ? { iceTransportPolicy: relay } : {}) });
  }
  // Refreshed short-lived TURN credentials reach this pc via setConfiguration (next ICE restart).
  trackPeerConnection(pc);

  if (onIceCandidate) {
    pc.onicecandidate = (e) => onIceCandidate(e.candidate, e);
  }
  if (onTrack) {
    pc.ontrack = (event) => {
      if (event?.track?.kind === "audio") tuneAudioReceiver(event.receiver);
      onTrack(event);
    };
  }
  if (onConnectionStateChange) {
    pc.onconnectionstatechange = () => onConnectionStateChange(pc.connectionState, pc);
  }

  return pc;
}

export function attachLocalTracks(pc, stream) {
  if (!pc || !stream) return [];
  const senders = stream.getTracks().map((track) => pc.addTrack(track, stream));
  try {
    pc.getTransceivers?.().forEach((transceiver) => {
      if (transceiver?.sender?.track?.kind === "audio" || transceiver?.receiver?.track?.kind === "audio") {
        preferVoiceCodecs(transceiver);
      }
    });
  } catch {
    /* codec preferences are a hint */
  }
  return senders;
}

/**
 * setLocalDescription with the Opus settings of every audio m-line
 * (lib/opusSdpPlan.js): voice on the mic line, stereo music on screen-audio
 * lines. The fmtp of MY description is what the other side encodes TO ME, so
 * this runs for every offer and answer (first offers, renegotiations, ICE
 * restarts, glare answers) and callers send pc.localDescription, never the
 * untuned createOffer / createAnswer result.
 */
export async function commitLocalDescription(pc, description) {
  if (!pc || !description) return;
  if (!description.sdp) {
    await pc.setLocalDescription(description);
    return;
  }
  const tuned = {
    type: description.type,
    sdp: tuneLocalDescriptionSdp(pc, description.sdp),
  };
  await pc.setLocalDescription(tuned);
}

export function safeClosePeer(pc) {
  if (!pc) return;
  try {
    pc.close();
  } catch {
    /* already closed / never fully opened, nothing to do */
  }
}

export function replaceSenderTrack(pc, kind, track) {
  if (!pc || !kind) return null;
  const sender = pc.getSenders().find((s) => s.track?.kind === kind);
  if (!sender) return null;
  sender.replaceTrack(track).catch(() => {});
  return sender;
}

/**
 * Dev-only smoke test, exercises the factory against a real RTCPeerConnection
 * when available (browser/jsdom), otherwise no-ops. Not wired into any test
 * runner; call manually from a console if you want a quick sanity check:
 *   import { __selfTest } from "./webrtcPeerFactory"; __selfTest();
 */
export function __selfTest() {
  if (typeof RTCPeerConnection === "undefined") return "skipped: no RTCPeerConnection in this env";
  const pc = createPeerConnection({});
  const ok =
    pc instanceof RTCPeerConnection &&
    typeof attachLocalTracks === "function" &&
    typeof replaceSenderTrack === "function";
  safeClosePeer(pc);
  return ok ? "ok" : "failed";
}
