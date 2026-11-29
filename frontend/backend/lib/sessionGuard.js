"use strict";

const supabase = require("../db/supabase");
const { revokedSessionIds } = require("../runtime/sharedState");

/**
 * Tokens minted before this instant may omit `sid` and stay valid until their
 * own 7-day expiry. Tokens minted after it must carry a session id that is
 * still in users.active_sessions. Login already stores `sid`; this cutoff
 * only rejects session-less tokens issued after the release.
 */
const SESSION_LESS_ACCEPT_BEFORE_MS = Date.parse("2026-10-11T12:00:00.000Z");
// DB incident 29 Nov 2026: every REST call and socket handshake of a reconnect wave asked
// for the same row at once. One load per user in flight (single flight), 60 s TTL (sign-out
// and dropped sessions are also in revokedSessionIds and invalidate the entry), the last
// known list for 10 min while the database fails (no 503 storm from a slow database), and
// an unknown sid re-reads once (a session created a moment ago on another node).
const CACHE_MS = 60 * 1000;
const STALE_MS = 10 * 60 * 1000;
const RECHECK_AFTER_MS = 3 * 1000;
const { createCachedLoader } = require("./dbLoad/cachedLoader");
let nowOverride = null;
const clock = () => (nowOverride ? nowOverride() : Date.now());
const cache = createCachedLoader({
  name: "sessions",
  ttlMs: CACHE_MS,
  staleMs: STALE_MS,
  max: 50_000,
  now: clock,
  load: async (userId) => {
    const { data, error } = await supabase
      .from("users")
      .select("active_sessions")
      .eq("id", userId)
      .maybeSingle();
    if (error) throw error;
    return {
      at: clock(),
      ids: new Set(
        (Array.isArray(data?.active_sessions) ? data.active_sessions : [])
          .map((s) => s && s.id)
          .filter(Boolean)
      ),
    };
  },
});

function decideSession(decoded, { cutoffMs = SESSION_LESS_ACCEPT_BEFORE_MS, activeIds = null } = {}) {
  if (!decoded || decoded.pending2fa) return { ok: false, code: "SESSION_REQUIRED" };
  if (!decoded.sid) {
    const iatMs = Number(decoded.iat || 0) * 1000;
    if (iatMs > 0 && iatMs < cutoffMs) return { ok: true, legacy: true };
    return { ok: false, code: "SESSION_REQUIRED" };
  }
  if (activeIds == null) return { ok: true, needsLookup: true };
  const set = activeIds instanceof Set ? activeIds : new Set(activeIds);
  if (!set.has(decoded.sid)) return { ok: false, code: "SESSION_REVOKED" };
  return { ok: true };
}

function invalidateSessionCacheLocal(userId) {
  if (userId) cache.invalidate(userId);
}
// Hybrid server: clearing this cache also clears it on the other nodes (no-op on a single node).
const invalidateSessionCache = require("./cluster").linkInvalidate("sessionCache", invalidateSessionCacheLocal);

function noteDroppedSessions(userId, ids) {
  invalidateSessionCache(userId);
  for (const id of ids || []) {
    if (id) revokedSessionIds.add(id);
  }
}

async function loadActiveIds(userId, { sid = null } = {}) {
  const entry = await cache.get(userId);
  if (sid && !entry.ids.has(sid) && clock() - entry.at >= RECHECK_AFTER_MS) {
    // Not in a list read a while ago: read once more before calling it signed out.
    cache.invalidate(userId);
    return (await cache.get(userId)).ids;
  }
  return entry.ids;
}

async function sessionAllowed(decoded) {
  if (decoded?.sid && revokedSessionIds.has(decoded.sid)) {
    return { ok: false, code: "SESSION_REVOKED" };
  }
  const preliminary = decideSession(decoded);
  if (!preliminary.needsLookup) return preliminary;
  try {
    const ids = await loadActiveIds(decoded.sub, { sid: decoded.sid });
    return decideSession(decoded, { activeIds: ids });
  } catch (err) {
    console.error("[session] active session lookup failed:", err?.message || err);
    return { ok: false, code: "SESSION_CHECK_FAILED" };
  }
}

module.exports = {
  SESSION_LESS_ACCEPT_BEFORE_MS,
  decideSession,
  sessionAllowed,
  invalidateSessionCache,
  noteDroppedSessions,
  loadActiveIds,
  __setNowForTests: (fn) => {
    nowOverride = fn || null;
  },
  _cacheForTests: cache,
};
