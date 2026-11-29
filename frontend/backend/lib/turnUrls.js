"use strict";

/**
 * ICE server URL grammar every WebRTC engine accepts (RFC 7064 / 7065):
 *   stun:host[:port]  stuns:host[:port]
 *   turn:host[:port][?transport=udp|tcp]  turns:host[:port][?transport=udp|tcp]
 * Chromium throws from the RTCPeerConnection constructor ("ICE server parsing
 * failed") on any other query, so one bad entry made every call and voice
 * channel fail at once.
 */
const ICE_URL_RE = /^(stuns?|turns?):(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(:\d{1,5})?(\?transport=(udp|tcp))?$/i;

function isValidIceUrl(url) {
  const text = String(url || "").trim();
  if (!ICE_URL_RE.test(text)) return false;
  // STUN takes no transport parameter.
  if (/^stuns?:/i.test(text) && text.includes("?")) return false;
  return true;
}

/**
 * List a UDP TURN URL ahead of a TLS one so ICE can prefer UDP and still
 * fall back to turns:. An existing turn: URL is left as-is.
 *
 * Only a bare `turns:host[:port]` gets the UDP twin. A TLS URL that already
 * names its transport (`turns:host:443?transport=tcp`, the usual form) is
 * kept as it is: appending a second `transport=` produced
 * `turn:host:443?transport=tcp&transport=udp`, which Chromium refuses, and
 * every RTCPeerConnection built with it threw (voice dead everywhere).
 * Invalid URLs are dropped.
 */
function expandTurnUrls(urls) {
  const list = Array.isArray(urls) ? urls : [urls];
  const out = [];
  for (const item of list) {
    const text = String(item || "").trim();
    if (!text || !isValidIceUrl(text)) continue;
    if (/^turns:/i.test(text) && !text.includes("?")) {
      const udp = `${text.replace(/^turns:/i, "turn:")}?transport=udp`;
      if (!out.includes(udp)) out.push(udp);
    }
    if (!out.includes(text)) out.push(text);
  }
  return out;
}

function liveKitEndpoints() {
  const primary = String(process.env.LIVEKIT_URL || "").trim();
  const extra = String(process.env.LIVEKIT_URLS || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  return [...new Set([primary, ...extra].filter(Boolean))];
}

module.exports = { expandTurnUrls, isValidIceUrl, liveKitEndpoints };
