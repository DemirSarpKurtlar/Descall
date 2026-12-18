/**
 * Perf (toplu/performans): one member list per server, shared by every screen that needs it
 * (member panel, hub, roles, channel permissions, mentions, desktop column). Calls that
 * overlap share one request; the last answer is kept so a screen can paint at once
 * (peek) and then revalidate. The server still decides who sees what: this only reuses
 * what this account already got. Pure (no imports), tested by serverMembersCache.selftest.mjs.
 */
export const MEMBERS_KEEP_MS = 10 * 60 * 1000;

export function createMembersCache(fetchMembers, { now = () => Date.now(), scope = () => "" } = {}) {
  const kept = new Map(); // scope|serverId -> { at, data }
  const flight = new Map(); // scope|serverId -> Promise
  // Lists are kept per signed-in account (scope): a moderator's list carries timeout notes
  // another account on the same device must never see, even for a moment.
  const keyOf = (serverId) => `${scope() || ""}|${String(serverId)}`;

  /** Last list this session got for the server (or null), without a request. */
  function peek(serverId, { maxAgeMs = MEMBERS_KEEP_MS } = {}) {
    const hit = kept.get(keyOf(serverId));
    if (!hit || now() - hit.at > maxAgeMs) return null;
    return hit.data;
  }

  /** Forget one server's list, or every list (sign-out) with no argument. */
  function invalidate(serverId) {
    if (serverId == null) kept.clear();
    else kept.delete(keyOf(serverId));
  }

  /** maxAgeMs > 0 answers from a younger kept list; 0 (default) always asks, shared. */
  function get(serverId, { maxAgeMs = 0 } = {}) {
    const key = keyOf(serverId);
    const hit = kept.get(key);
    if (maxAgeMs > 0 && hit && now() - hit.at <= maxAgeMs) return Promise.resolve(hit.data);
    const running = flight.get(key);
    if (running) return running;
    const pending = Promise.resolve()
      .then(() => fetchMembers(serverId))
      .then((data) => {
        if (Array.isArray(data?.members)) kept.set(key, { at: now(), data });
        return data;
      })
      .finally(() => {
        if (flight.get(key) === pending) flight.delete(key);
      });
    flight.set(key, pending);
    return pending;
  }

  return { get, peek, invalidate };
}
