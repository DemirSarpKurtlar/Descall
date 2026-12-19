"use strict";

/**
 * One rule for "is the LiveKit SFU in use". LiveKit needs its three env vars; the
 * ops switch LIVEKIT_DISABLED=1 (or true / on / yes) turns it off without removing
 * them, so server voice goes straight to mesh: /api/webrtc/media-config says
 * mode "mesh", no join or route token is minted, no room API is called. Used when
 * the LiveKit plan's minutes run out (Dec 2026): clients tried the SFU twice before
 * falling back, which slowed every join.
 */
function liveKitDisabled(env = process.env) {
  return /^(1|true|on|yes)$/i.test(String(env.LIVEKIT_DISABLED || "").trim());
}

function liveKitEnabled(env = process.env) {
  if (liveKitDisabled(env)) return false;
  return Boolean(env.LIVEKIT_URL && env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET);
}

module.exports = { liveKitEnabled, liveKitDisabled };
