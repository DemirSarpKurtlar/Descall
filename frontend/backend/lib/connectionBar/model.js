"use strict";

/**
 * Connection bar (owner pick draft A "Kutucuk rozeti", docs/design/connection-bar/).
 * Every member of a call measures its own link (RTCPeerConnection.getStats on the
 * device) and shares a tiny summary with the people in the same call, so everyone
 * sees everyone's four signal bars. Only numbers travel: level, round trip, loss,
 * jitter and whether the path is relayed. Never an address, a candidate or an id.
 *
 * Wire shape (client src/lib/connectionBar/model.js encodeWire, kept in step):
 *   { l: 0..4, r?: ms, p?: loss x10 (0..1000), j?: ms, d?: 0|1 }
 *   l = 4 excellent, 3 good, 2 fair, 1 poor, 0 not measured yet.
 */

const MAX_RTT_MS = 10000;
const MAX_JITTER_MS = 5000;
const MAX_LOSS_X10 = 1000;

/** One report per socket per window; the client sends on change and every 10 s. */
const RATE_MAX = 4;
const RATE_WINDOW_MS = 8000;
/** A level change re-sends the voice channel state (channel list outside the call) at most this often per seat. */
const SEAT_STATE_MIN_GAP_MS = 15000;

function intIn(v, lo, hi) {
  if (v == null || v === "") return undefined;
  const n = Number(v);
  if (!Number.isFinite(n)) return undefined;
  const r = Math.round(n);
  if (r < lo || r > hi) return undefined;
  return r;
}

/** Whitelist + clamp a client report. Returns null when it carries nothing usable. */
function sanitizeQuality(q) {
  if (!q || typeof q !== "object" || Array.isArray(q)) return null;
  const l = intIn(q.l, 0, 4);
  if (l === undefined) return null;
  const out = { l };
  const r = intIn(q.r, 0, MAX_RTT_MS);
  if (r !== undefined) out.r = r;
  const p = intIn(q.p, 0, MAX_LOSS_X10);
  if (p !== undefined) out.p = p;
  const j = intIn(q.j, 0, MAX_JITTER_MS);
  if (j !== undefined) out.j = j;
  if (q.d === 0 || q.d === 1 || q.d === true || q.d === false) out.d = q.d ? 1 : 0;
  return out;
}

/**
 * Should this seat's report re-send the voice channel state (the channel list of
 * people outside the call)? Only when the level differs from the one the list last
 * got, and at most once per SEAT_STATE_MIN_GAP_MS per seat. A change held back by the
 * gap goes out with the next report after it.
 */
function seatStateDue(broadcastLevel, next, lastAt, now = Date.now()) {
  if (!next) return false;
  const prev = Number.isFinite(broadcastLevel) ? broadcastLevel : null;
  if (prev === next.l) return false;
  return !lastAt || now - lastAt >= SEAT_STATE_MIN_GAP_MS;
}

module.exports = {
  sanitizeQuality,
  seatStateDue,
  RATE_MAX,
  RATE_WINDOW_MS,
  SEAT_STATE_MIN_GAP_MS,
  MAX_RTT_MS,
  MAX_LOSS_X10,
  MAX_JITTER_MS,
};
