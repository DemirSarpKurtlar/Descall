"use strict";

/**
 * Ses kalitesi store (Dec 2026). `note(summary)` is called for every sanitized
 * `call:telemetry` summary (socket/handlers.js); it only adds to in-memory
 * hourly counters (model.js). Once a minute the counters are written with ONE
 * call to `call_quality_add(p_rows)` (supabase/migrations/20261206d_call_quality.sql),
 * which adds them to public.call_quality_hourly, so every node can flush its own
 * share (no leader needed) and nothing is written per event.
 *
 * - Breaker open (lib/dbLoad/dbBreaker.js): the flush is skipped, counters stay in memory.
 * - Any other write error: the rows go back into memory (bounded) for the next minute.
 * - Table / function missing (before the migration): the flush pauses 10 minutes and the
 *   buffered counters are dropped, so memory stays flat; `load` answers `{ ready: false }`.
 * No ids, IPs or names are stored: kind, platform, hour and counts only.
 */

const model = require("./model");

const FLUSH_MS = 60 * 1000;
const MISSING_PAUSE_MS = 10 * 60 * 1000;
const SELECT_COLS = ["hour", "kind", "platform", ...model.COUNTERS, ...model.FLOATS, ...model.MAPS].join(", ");

function isMissing(err) {
  const code = String(err?.code || "");
  const msg = String(err?.message || err || "");
  return (
    code === "42P01" ||
    code === "42883" ||
    code === "PGRST202" ||
    code === "PGRST205" ||
    /relation .* does not exist/i.test(msg) ||
    /could not find the (table|function)/i.test(msg)
  );
}

function defaultBreakerOpen() {
  try {
    return require("../dbLoad/dbBreaker").breaker.isOpen();
  } catch {
    return false;
  }
}

function createCallQualityStore({
  getDb = () => require("../../db/supabase"),
  now = () => Date.now(),
  log = console,
  breakerOpen = defaultBreakerOpen,
  flushMs = FLUSH_MS,
} = {}) {
  const agg = model.createAggregator({ now });
  let timer = null;
  let flushing = null;
  let pausedUntil = 0;
  let warned = false;
  let ready = null; // null = not known yet, false = migration missing, true = table answered

  function note(summary) {
    if (now() < pausedUntil) return false;
    return agg.add(summary);
  }

  async function flushOnce() {
    if (now() < pausedUntil) {
      agg.drain();
      return 0;
    }
    if (breakerOpen()) return 0;
    const rows = agg.drain();
    if (!rows.length) return 0;
    let res;
    try {
      res = await getDb().rpc("call_quality_add", { p_rows: rows });
    } catch (err) {
      res = { error: err };
    }
    if (res?.error) {
      if (isMissing(res.error)) {
        ready = false;
        pausedUntil = now() + MISSING_PAUSE_MS;
        if (!warned) {
          warned = true;
          log.warn?.("[CallQuality] call_quality_add missing (apply 20261206d_call_quality.sql); counters paused for 10 min");
        }
        return 0;
      }
      agg.restore(rows);
      log.warn?.("[CallQuality] flush failed:", res.error?.message || res.error);
      return 0;
    }
    ready = true;
    return rows.length;
  }

  /** Write the buffered counters now (single flight). Never throws. */
  function flush() {
    if (!flushing) {
      flushing = flushOnce()
        .catch(() => 0)
        .finally(() => {
          flushing = null;
        });
    }
    return flushing;
  }

  /** Rows with hour >= sinceIso, read in pages. `{ ready:false }` before the migration. */
  async function load({ sinceIso }) {
    const db = getDb();
    const out = [];
    for (let from = 0; from < 50000; from += 1000) {
      const { data, error } = await db
        .from("call_quality_hourly")
        .select(SELECT_COLS)
        .gte("hour", sinceIso)
        .order("hour", { ascending: true })
        .order("kind", { ascending: true })
        .order("platform", { ascending: true })
        .range(from, from + 999);
      if (error) {
        if (isMissing(error)) {
          ready = false;
          return { ready: false, rows: [] };
        }
        throw error;
      }
      out.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    ready = true;
    pausedUntil = 0;
    return { ready: true, rows: out };
  }

  function start() {
    if (timer) return;
    timer = setInterval(() => {
      void flush();
    }, flushMs);
    timer.unref?.();
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  return { note, flush, load, start, stop, isReady: () => ready, pending: () => agg.size() };
}

let shared = null;
function store() {
  if (!shared) shared = createCallQualityStore();
  return shared;
}

/** socket/handlers.js: one sanitized summary. Never throws. */
function note(summary) {
  try {
    return store().note(summary);
  } catch {
    return false;
  }
}

module.exports = { createCallQualityStore, store, note, isMissing, FLUSH_MS, MISSING_PAUSE_MS, model };
