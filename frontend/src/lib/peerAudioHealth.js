/**
 * Per-peer inbound audio health (28 Nov 2026, in-call "ses gelmiyor" indicator).
 *
 * A peer is flagged when, while that peer is NOT muted:
 *   - "no_packets": no inbound audio bytes arrived for `silentMs` (Opus DTX
 *     still sends a comfort-noise packet every 400 ms, so a live but quiet
 *     sender never looks like this), or
 *   - "silent":     packets arrive but the decoded level stays at digital zero
 *     for `silentMs` (the sender's capture or noise-suppression context is
 *     suspended / interrupted: a live, enabled, silent track), or
 *   - "failed":     the peer's transport is in connectionState "failed".
 * Our own capture never sends digital zero while unmuted: the soft gate keeps a
 * -30 / -40 dB floor (voiceProfile.gateSettings), so zero means broken.
 *
 * getStats differs per browser, so the level is read in this order:
 *   1. totalAudioEnergy / totalSamplesDuration delta (Chrome, Edge, Safari),
 *   2. inbound-rtp `audioLevel` (Chrome, Edge, Safari),
 *   3. RTCRtpReceiver.getSynchronizationSources()[].audioLevel (Firefox: its
 *      inbound-rtp has no audioLevel / totalAudioEnergy in older releases),
 *   4. unknown: only the packet check applies.
 * Firefox may also report `mediaType` instead of `kind`. Pure (no DOM).
 */

export const SILENT_MS = 10_000;
export const ZERO_LEVEL = 1e-5;

function isAudioInbound(st) {
  return st?.type === "inbound-rtp" && (st.kind === "audio" || st.mediaType === "audio");
}

/** { bytes, packets, level, energy, duration } of the busiest audio inbound-rtp, or null. */
export function readInboundAudio(report, receiver = null) {
  let best = null;
  report?.forEach?.((st) => {
    if (!isAudioInbound(st)) return;
    if (!best || Number(st.bytesReceived || 0) > Number(best.bytesReceived || 0)) best = st;
  });
  let ssrcLevel = null;
  try {
    const sources = receiver?.getSynchronizationSources?.() || [];
    for (const s of sources) {
      if (typeof s?.audioLevel === "number") ssrcLevel = Math.max(ssrcLevel ?? 0, s.audioLevel);
    }
  } catch {
    /* not supported */
  }
  if (!best && ssrcLevel == null) return null;
  return {
    bytes: Number(best?.bytesReceived || 0),
    packets: Number(best?.packetsReceived || 0),
    level: typeof best?.audioLevel === "number" ? best.audioLevel : ssrcLevel,
    ssrcLevel,
    energy: typeof best?.totalAudioEnergy === "number" ? best.totalAudioEnergy : null,
    duration: typeof best?.totalSamplesDuration === "number" ? best.totalSamplesDuration : null,
    hasStats: Boolean(best),
  };
}

/** Level over the last interval: energy delta when both samples have it, else the instant level. */
/**
 * The decoded level (energy / audioLevel) is only computed while our side plays the
 * track out; the SSRC level comes from the sender's RTP header extension. Any of them
 * above zero means the peer is not sending silence, so the loudest one counts.
 */
export function intervalLevel(prev, cur) {
  if (!cur) return null;
  const levels = [];
  if (prev && cur.energy != null && prev.energy != null && cur.duration != null && prev.duration != null) {
    const dd = cur.duration - prev.duration;
    if (dd > 0) levels.push(Math.sqrt(Math.max(0, cur.energy - prev.energy) / dd));
  }
  if (!levels.length && typeof cur.level === "number") levels.push(cur.level);
  if (typeof cur.ssrcLevel === "number") levels.push(cur.ssrcLevel);
  return levels.length ? Math.max(...levels) : null;
}

/**
 * Tracks peers over samples. sample(peerId, { at, inbound, muted, connectionState })
 * returns "ok" | "wait" | "silent" | "no_packets" | "failed".
 */
export function createPeerSilenceTracker({ silentMs = SILENT_MS, zeroLevel = ZERO_LEVEL } = {}) {
  const peers = new Map();

  function sample(peerId, { at = Date.now(), inbound = null, muted = false, connectionState = "" } = {}) {
    const key = String(peerId);
    if (connectionState === "failed") {
      peers.delete(key);
      return "failed";
    }
    let s = peers.get(key);
    if (!s) {
      s = { prev: null, quietSince: null, noPacketsSince: null, firstAt: at };
      peers.set(key, s);
    }
    if (muted) {
      s.prev = inbound;
      s.quietSince = null;
      s.noPacketsSince = null;
      return "ok";
    }
    const prev = s.prev;
    s.prev = inbound;
    if (!inbound) {
      if (s.noPacketsSince == null) s.noPacketsSince = s.firstAt;
      return at - s.noPacketsSince >= silentMs ? "no_packets" : "wait";
    }
    const flowing = !prev || !inbound.hasStats || inbound.bytes > prev.bytes;
    if (!flowing) {
      if (s.noPacketsSince == null) s.noPacketsSince = at;
    } else {
      s.noPacketsSince = null;
    }
    const level = intervalLevel(prev, inbound);
    if (level != null && level <= zeroLevel) {
      if (s.quietSince == null) s.quietSince = at;
    } else if (level != null) {
      s.quietSince = null;
    }
    if (s.noPacketsSince != null && at - s.noPacketsSince >= silentMs) return "no_packets";
    if (s.quietSince != null && at - s.quietSince >= silentMs) return "silent";
    if (!prev) return "wait";
    return "ok";
  }

  function forget(peerId) {
    peers.delete(String(peerId));
  }

  function retain(ids) {
    const keep = new Set([...ids].map(String));
    for (const key of [...peers.keys()]) if (!keep.has(key)) peers.delete(key);
  }

  return { sample, forget, retain, size: () => peers.size };
}

/** Transport state of a receiver (DTLS / ICE), or "" when the browser does not expose it. */
export function receiverTransportState(receiver) {
  try {
    const t = receiver?.transport;
    const state = t?.state || t?.iceTransport?.state || "";
    return state === "failed" ? "failed" : String(state || "");
  } catch {
    return "";
  }
}
