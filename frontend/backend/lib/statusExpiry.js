"use strict";

/**
 * Settings v4 "Profil": "Durumu temizle" timer. Every minute (cluster leader only, skipped while
 * the database breaker is open) the custom statuses whose timer passed are emptied
 * (lib/profilePrivacy.js sweepExpired, conditional on the same timer) and the profile is
 * re-broadcast, so friends and open profile cards see the change. Payloads already hide an
 * expired status before the sweep runs (lib/profileExtras.js applyVisibility).
 */

const privacy = require("./profilePrivacy");

const EVERY_MS = 60 * 1000;
let timer = null;

async function runOnce({ io, getDb, now } = {}) {
  const cleared = await privacy.sweepExpired({ ...(getDb ? { getDb } : {}), ...(now ? { now } : {}) });
  if (!cleared.length) return cleared;
  const { broadcastUserProfileUpdate, userProfileById } = require("./userProfile");
  for (const id of cleared) {
    const cached = userProfileById.get(id);
    if (cached) cached.custom_status = null;
    if (io) await broadcastUserProfileUpdate(io, id).catch(() => {});
  }
  return cleared;
}

function start({ getIo }) {
  if (timer) return;
  // Leader only, breaker-aware; lib/opsJobs.js records the skips.
  const job = require("./opsJobs").job("statusExpiry", { everyMs: EVERY_MS, where: "leader" });
  timer = setInterval(() => {
    if (!job.gate({ leader: true, breaker: true })) return;
    job.run(() => runOnce({ io: getIo?.() }), { onError: (err) => console.warn("[status-expiry] sweep failed:", err?.message || err) });
  }, EVERY_MS);
  timer.unref?.();
}

function stop() {
  if (timer) clearInterval(timer);
  timer = null;
}

module.exports = { runOnce, start, stop };
