"use strict";

const supabase = require("../db/supabase");
const { userLastLoginAt, lastSeenByUserId } = require("../runtime/sharedState");

/** Avoid hammering Postgres on rapid reconnects / multi-tab sockets. */
// 2.11.4: 60 s → 5 min. DB incident 29 Nov 2026: 5 → 10 min. Memory is always current;
// disconnect still records the moment the person went offline (urgent, below).
const MIN_INTERVAL_MS = 10 * 60_000;
// performance-11: the per-user UPDATE users SET last_seen was the most expensive statement
// in the database (12.7k calls, mean 19 ms, max 2.6 s: users is wide and last_seen is
// indexed, so no update is HOT). Throttled touches now queue and go out as ONE
// `update ... in (ids)` per flush.
// DB incident 29 Nov 2026 (19k calls, mean 28.6 ms): disconnects wrote one UPDATE each and
// a deploy disconnects everybody at once. They now join the batch too ("urgent": past the
// throttle, flushed within URGENT_FLUSH_MS). Only `force` (sign-up / login) writes at once.
const FLUSH_MS = 30_000;
const URGENT_FLUSH_MS = 5_000;
const MAX_BATCH = 500;
const lastDbWriteAt = new Map();
const pending = new Set();
let flushTimer = null;
let flushDueAt = 0;

async function writeLastSeen(ids, iso) {
  if (!ids.length) return;
  try {
    const q = supabase.from("users").update({ last_seen: iso });
    const { error } = ids.length === 1 ? await q.eq("id", ids[0]) : await q.in("id", ids);
    if (error) console.warn("[presence] last_seen update failed:", error.message);
  } catch (err) {
    console.warn("[presence] last_seen update failed:", err?.message || err);
  }
}

/** Write every queued user now (one statement per MAX_BATCH ids). */
async function flushLastSeen() {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
    flushDueAt = 0;
  }
  if (!pending.size) return 0;
  const ids = [...pending];
  pending.clear();
  const iso = new Date().toISOString();
  for (let i = 0; i < ids.length; i += MAX_BATCH) {
    await writeLastSeen(ids.slice(i, i + MAX_BATCH), iso);
  }
  return ids.length;
}

function scheduleFlush(delayMs = FLUSH_MS) {
  const due = Date.now() + delayMs;
  if (flushTimer && flushDueAt <= due) return;
  if (flushTimer) clearTimeout(flushTimer);
  flushDueAt = due;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushDueAt = 0;
    flushLastSeen().catch(() => {});
  }, delayMs);
  flushTimer.unref?.();
}

/**
 * Record that a user was active now.
 * Updates in-memory maps always; persists to users.last_seen:
 *   default  throttled (once per MIN_INTERVAL_MS per user) and batched (FLUSH_MS)
 *   urgent   past the throttle, batched within URGENT_FLUSH_MS (disconnect)
 *   force    one UPDATE at once (sign-up, login)
 */
async function touchLastSeen(userId, { force = false, urgent = false } = {}) {
  if (!userId) return null;
  const nowIso = new Date().toISOString();
  userLastLoginAt.set(userId, nowIso);
  lastSeenByUserId.set(userId, nowIso);

  const prev = lastDbWriteAt.get(userId) || 0;
  if (!force && !urgent && Date.now() - prev < MIN_INTERVAL_MS) {
    return nowIso;
  }
  lastDbWriteAt.set(userId, Date.now());
  if (lastDbWriteAt.size > 100_000) lastDbWriteAt.delete(lastDbWriteAt.keys().next().value);

  if (force) {
    pending.delete(userId);
    await writeLastSeen([userId], nowIso);
    return nowIso;
  }
  pending.add(userId);
  scheduleFlush(urgent ? URGENT_FLUSH_MS : FLUSH_MS);
  return nowIso;
}

module.exports = { touchLastSeen, flushLastSeen, MIN_INTERVAL_MS, URGENT_FLUSH_MS, _pendingLastSeen: pending };
