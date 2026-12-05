"use strict";

/**
 * Per-user memory of today's positive ledger rows (UTC day), so the earning
 * caps stop costing three ledger reads per message / voice heartbeat
 * (DB incident 4-5 Dec 2026: descoin_ledger was ~9k reads an hour at peak).
 *
 * One load per user per TTL; credits made on this node are appended at once,
 * credits made on another node show up after the TTL (the caps are soft by
 * design: a few coins of drift at worst, never a missed write).
 * Windows that start before today's UTC midnight are not served (caller reads
 * the database for those).
 */

const DEFAULT_TTL_MS = 60_000;
const MAX_USERS = 20_000;

function utcDayStartMs(now) {
  const d = new Date(now);
  d.setUTCHours(0, 0, 0, 0);
  return d.getTime();
}

function createTodayCache({ load, ttlMs = DEFAULT_TTL_MS, now = () => Date.now(), maxUsers = MAX_USERS } = {}) {
  if (typeof load !== "function") throw new Error("load is required");
  const entries = new Map(); // userId -> { day, at, rows: [{ amount, reason, t }] }
  const inflight = new Map(); // userId -> Promise

  function fresh(entry, t) {
    return entry && entry.day === utcDayStartMs(t) && t - entry.at < ttlMs;
  }

  async function rowsFor(userId) {
    const key = String(userId);
    const t = now();
    const cur = entries.get(key);
    if (fresh(cur, t)) return cur.rows;
    if (inflight.has(key)) return inflight.get(key);
    const day = utcDayStartMs(t);
    const p = (async () => {
      try {
        const raw = await load(key, new Date(day).toISOString());
        const rows = (Array.isArray(raw) ? raw : []).map((r) => ({
          amount: Number(r.amount) || 0,
          reason: r.reason,
          t: Date.parse(r.created_at) || t,
        }));
        entries.delete(key);
        entries.set(key, { day, at: t, rows });
        if (entries.size > maxUsers) entries.delete(entries.keys().next().value);
        return rows;
      } finally {
        inflight.delete(key);
      }
    })();
    inflight.set(key, p);
    return p;
  }

  /**
   * Sum of today's positive rows since `sinceIso` matching `filter(reason)`.
   * Returns null when the window starts before today (caller falls back).
   */
  async function sumSince(userId, sinceIso, filter) {
    const since = Date.parse(sinceIso);
    if (!Number.isFinite(since) || since < utcDayStartMs(now())) return null;
    const rows = await rowsFor(userId);
    let sum = 0;
    for (const r of rows) {
      if (r.amount > 0 && r.t >= since && filter(r.reason)) sum += r.amount;
    }
    return sum;
  }

  /** A credit this node just wrote. Ignored when the user has no entry for today. */
  function note(userId, amount, reason, at = now()) {
    const entry = entries.get(String(userId));
    if (!entry || entry.day !== utcDayStartMs(at)) return;
    const n = Number(amount) || 0;
    if (n <= 0) return;
    entry.rows.push({ amount: n, reason, t: at });
  }

  function forget(userId) {
    entries.delete(String(userId));
  }

  function clear() {
    entries.clear();
  }

  return { sumSince, note, forget, clear, size: () => entries.size };
}

module.exports = { createTodayCache, utcDayStartMs };
