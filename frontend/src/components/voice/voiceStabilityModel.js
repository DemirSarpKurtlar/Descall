/**
 * Pure helpers for VoiceStabilityLayer.jsx: browser tag for the telemetry and
 * per-surface lookups (is this peer muted, what is their name).
 */

/** Short token for call:telemetry `platform` (no version, nothing personal). */
export function browserTag(ua = typeof navigator !== "undefined" ? navigator.userAgent || "" : "") {
  const s = String(ua);
  if (/iPhone|iPad|iPod/i.test(s)) return "web-ios";
  if (/Edg\//.test(s)) return "web-edge";
  if (/Firefox\//.test(s)) return "web-firefox";
  if (/Chrome\/|Chromium\//.test(s)) return "web-chrome";
  if (/Safari\//.test(s)) return "web-safari";
  return "web";
}

function findById(list, peerId) {
  const id = String(peerId);
  return (list || []).find((p) => p && String(p.id) === id) || null;
}

/** A muted (or deafened / server-muted) peer is expected to be silent. */
export function peerMutedIn({ call, groupCall, serverVoice } = {}, source, peerId) {
  if (source === "server") {
    const p = findById(serverVoice?.participants, peerId);
    return Boolean(!p || p.muted || p.serverMuted || p.deafened || p.serverDeafened);
  }
  if (source === "group") {
    const p = findById(groupCall?.participants, peerId);
    return Boolean(!p || p.isMuted || p.isDeafened);
  }
  if (source === "dm") return Boolean(call?.remoteMuted || call?.remoteDeafened);
  // Screen-share audio is often silent on purpose.
  return true;
}

export function peerNameIn({ call, groupCall, serverVoice } = {}, source, peerId) {
  const pick = (u) => (u ? u.displayName || u.display_name || u.username || "" : "");
  if (source === "server") return pick(findById(serverVoice?.participants, peerId));
  if (source === "group") return pick(findById(groupCall?.participants, peerId));
  if (source === "dm") return pick(call?.peer);
  return "";
}
