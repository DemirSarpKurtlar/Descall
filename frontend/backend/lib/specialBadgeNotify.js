"use strict";

/**
 * Tells a holder that a special badge arrived or was taken back. Rows stay "unnotified"
 * until a live socket got the event, so someone who was offline sees it on the next connect
 * (same deferred pattern as shop gifts).
 */

const specialBadges = require("./specialBadges");

function isOnline(io, userId) {
  return Boolean(io?.sockets?.adapter?.rooms?.get(`user:${userId}`)?.size) || require("./cluster").hasRemoteUser(userId);
}

const REASON_KEY_RE = /^badges\.auto\.[a-z0-9]{2,32}$/;

/** The stored reason of an automatic grant, checked; falls back to the badge's own reason key. */
function autoReason(row) {
  const r = row?.autoReason;
  const fallback = { key: `badges.auto.${row?.id}`, vars: {} };
  if (!r || typeof r !== "object" || !REASON_KEY_RE.test(String(r.key || ""))) return fallback;
  const vars = {};
  if (r.vars && typeof r.vars === "object" && !Array.isArray(r.vars)) {
    for (const [k, v] of Object.entries(r.vars)) {
      if (/^[a-zA-Z]{1,24}$/.test(k) && (typeof v === "number" || (typeof v === "string" && v.length <= 40))) vars[k] = v;
    }
  }
  return { key: r.key, vars };
}

/** `target` is an io (checks the room first) or a single socket (already connected). */
async function deliverPending(target, userId, { socket = null } = {}) {
  if (!userId) return 0;
  if (!socket && !isOnline(target, userId)) return 0;
  const { granted, revoked } = await specialBadges.pendingFor(userId);
  if (!granted.length && !revoked.length) return 0;
  const emit = (event, payload) => (socket ? socket.emit(event, payload) : target.to(`user:${userId}`).emit(event, payload));
  for (const g of granted) {
    const payload = { id: g.id, serial: g.serial, via: g.via, from: g.from || null };
    // Automatic badges (lib/autoBadges) say why: { key: "badges.auto.<id>", vars } for the popup.
    if (g.via === "auto") payload.reason = autoReason(g);
    // When it was granted: a badge given while the app was closed opens as a closed card.
    if (g.at && Number.isFinite(Date.parse(g.at))) payload.grantedAt = new Date(Date.parse(g.at)).toISOString();
    emit("special-badge:granted", payload);
  }
  for (const r of revoked) emit("special-badge:revoked", { id: r.id, serial: r.serial, reason: r.reason || null });
  await specialBadges.markNotified(userId, [...granted, ...revoked].map((row) => row.rowId));
  return granted.length + revoked.length;
}

async function broadcastProfile(io, userId) {
  if (!io) return;
  try {
    const { broadcastUserProfileUpdate } = require("./userProfile");
    await broadcastUserProfileUpdate(io, userId);
  } catch (err) {
    console.warn("[special-badges] profile broadcast failed:", err?.message || err);
  }
}

module.exports = { deliverPending, broadcastProfile, isOnline, autoReason };
