"use strict";

/**
 * Small in-process read cache for read-mostly rows (DB incident 29 Nov 2026).
 *
 *   const sessions = createCachedLoader({ name: "sessions", ttlMs: 30_000, staleMs: 600_000, load: (id) => ... });
 *   await sessions.get(userId);   // fresh hit, else ONE load per key no matter how many callers wait
 *   sessions.invalidate(userId);  // after a write
 *
 * - Single flight: concurrent callers for the same key share one load (a reconnect wave of
 *   2 tabs x 5 requests is one query, not ten).
 * - TTL: a value younger than ttlMs is returned without a load.
 * - Stale on error: when the load throws and the last value is younger than staleMs, that
 *   value is returned instead (a slow or failing database does not turn into errors for
 *   data that was fine a minute ago). staleMs 0 = throw.
 * - An invalidate() while a load is in flight wins: that load's result is not stored.
 * - Bounded: at most `max` keys, the oldest written key goes first.
 * Pure Node, no timers; `now` is injectable for tests.
 */
function createCachedLoader({ name = "cache", ttlMs, staleMs = 0, max = 20_000, load, now = () => Date.now(), cacheIf = null } = {}) {
  if (typeof load !== "function") throw new Error(`${name}: load is required`);
  if (!(ttlMs >= 0)) throw new Error(`${name}: ttlMs is required`);
  const entries = new Map(); // key -> { value, at }
  const inflight = new Map(); // key -> { promise, gen }
  const gens = new Map(); // key -> invalidation generation
  let hits = 0;
  let loads = 0;
  let staleServed = 0;

  const genOf = (key) => gens.get(key) || 0;

  function store(key, value) {
    entries.delete(key);
    entries.set(key, { value, at: now() });
    while (entries.size > max) entries.delete(entries.keys().next().value);
  }

  function get(rawKey, ...args) {
    const key = String(rawKey);
    const hit = entries.get(key);
    if (hit && now() - hit.at < ttlMs) {
      hits += 1;
      return Promise.resolve(hit.value);
    }
    const running = inflight.get(key);
    if (running) {
      hits += 1;
      return running.promise;
    }
    const gen = genOf(key);
    loads += 1;
    const promise = Promise.resolve()
      .then(() => load(rawKey, ...args))
      .then(
        (value) => {
          if (genOf(key) === gen && (!cacheIf || cacheIf(value))) store(key, value);
          return value;
        },
        (err) => {
          const old = entries.get(key);
          if (staleMs > 0 && old && now() - old.at < staleMs && genOf(key) === gen) {
            staleServed += 1;
            return old.value;
          }
          throw err;
        }
      )
      .finally(() => {
        if (inflight.get(key)?.promise === promise) inflight.delete(key);
      });
    inflight.set(key, { promise, gen });
    return promise;
  }

  /** The cached value (fresh or not) without loading; undefined when unknown. */
  function peek(rawKey) {
    return entries.get(String(rawKey))?.value;
  }

  function set(rawKey, value) {
    const key = String(rawKey);
    gens.set(key, genOf(key) + 1);
    store(key, value);
  }

  function invalidate(rawKey) {
    if (rawKey == null) {
      entries.clear();
      for (const k of inflight.keys()) gens.set(k, genOf(k) + 1);
      return;
    }
    const key = String(rawKey);
    entries.delete(key);
    gens.set(key, genOf(key) + 1);
    if (gens.size > max * 2) {
      // Generations only matter for keys with a load in flight.
      for (const k of gens.keys()) if (!inflight.has(k)) gens.delete(k);
    }
  }

  return {
    name,
    get,
    peek,
    set,
    invalidate,
    clear: () => invalidate(null),
    size: () => entries.size,
    stats: () => ({ name, size: entries.size, inflight: inflight.size, hits, loads, staleServed }),
  };
}

module.exports = { createCachedLoader };
