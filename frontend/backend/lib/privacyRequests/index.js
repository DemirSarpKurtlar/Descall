"use strict";

/**
 * KVKK talepleri: the automatic recorder the user flows call. Every call is
 * fire-and-forget (setImmediate, never awaited, never throws into the caller):
 * an export or an account deletion must never fail or slow down because the log
 * could not be written. A missing table (migration 20261206c not applied) is
 * reported once and then skipped for 10 minutes.
 *
 *   noteExport({ userId, by: "self"|"admin", actor?, via?, username? })
 *   noteDeletionRequested({ userId, via: "self"|"ban_screen"|"age_gate", requestedAt?, purgeAfter?, username? })
 *   noteDeletionCancelled({ userId })
 *   noteDeletionCompleted({ userId, anonymizedUsername? })
 */

const PAUSE_MS = 10 * 60 * 1000;
let pausedUntil = 0;
let warned = false;
const pending = new Set();

function store() {
  return require("./store");
}

function run(label, fn) {
  if (Date.now() < pausedUntil) return;
  let done;
  const p = new Promise((resolve) => {
    done = resolve;
  });
  pending.add(p);
  setImmediate(async () => {
    try {
      await fn();
    } catch (err) {
      if (err?.code === "NOT_READY") {
        pausedUntil = Date.now() + PAUSE_MS;
        if (!warned) {
          warned = true;
          console.warn("[privacyRequests] table missing (apply 20261206c_privacy_requests.sql); automatic log paused");
        }
      } else {
        console.warn(`[privacyRequests] ${label}:`, err?.message || err);
      }
    } finally {
      pending.delete(p);
      done();
    }
  });
}

function noteExport(args) {
  run("export", () => store().recordExport(args || {}));
}

function noteDeletionRequested(args) {
  run("deletion requested", async () => {
    const res = await store().recordDeletionRequested(args || {});
    // KVKK talepleri holders get "new privacy request" (adminNotify kvkkRequest, no names).
    try {
      require("../adminNotify").emit("kvkkRequest", {});
    } catch {
      /* alerts are best effort */
    }
    return res;
  });
}

function noteDeletionCancelled(args) {
  run("deletion cancelled", () => store().recordDeletionCancelled(args || {}));
}

function noteDeletionCompleted(args) {
  run("deletion completed", () => store().recordDeletionCompleted(args || {}));
}

/** Tests: wait for every queued write. */
async function __flush() {
  while (pending.size) await Promise.all([...pending]);
}

function __reset() {
  pausedUntil = 0;
  warned = false;
}

module.exports = { noteExport, noteDeletionRequested, noteDeletionCancelled, noteDeletionCompleted, __flush, __reset };
