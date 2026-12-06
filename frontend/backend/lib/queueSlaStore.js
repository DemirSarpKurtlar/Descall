"use strict";

/**
 * Kuyruk SLA'ları, database side (rules in lib/queueSla.js).
 *
 * counts(targets): per queue three head counts on the (status, created_at) indexes
 * plus the oldest open item (one row): never a scan. Cached 30 s per target set
 * (single flight), so Genel Bakış polling every 20 s and every queue page asking
 * at once cost one round of queries.
 *
 * stats(days): items created in the window (7 or 30 days), only the columns the
 * timings need, capped (MAX_ROWS). Cached 5 min per window. A queue whose table
 * is missing reports { ready: false } and the others still answer.
 * Both caches are off under NODE_ENV=test.
 */

const sla = require("./queueSla");
const { createCachedLoader } = require("./dbLoad/cachedLoader");

const QUERY_MS = 5000;
const MAX_ROWS = 2000;
const MAX_NOTES = 4000;

let dbOverride = null;
const db = () => dbOverride || require("../db/supabase");

const TEST = () => process.env.NODE_ENV === "test";

function isMissing(error) {
  const code = String(error?.code || "");
  const msg = String(error?.message || "");
  return code === "42P01" || code === "PGRST205" || code === "42703" || /does not exist|schema cache|Could not find the table/i.test(msg);
}

function withTimeout(promise, ms, fallback) {
  let timer;
  return Promise.race([
    Promise.resolve(promise).finally(() => clearTimeout(timer)),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(fallback), ms);
      timer.unref?.();
    }),
  ]);
}

const TIMEOUT = { data: null, count: null, error: { message: "timeout" } };

/** Open-item filter per queue: the same rule the queue pages list as "open". */
const OPEN = {
  reports: { table: "user_reports", apply: (q) => q.eq("status", "open") },
  appeals: { table: "ban_appeals", apply: (q) => q.eq("status", "pending") },
  flagged: { table: "flagged_messages", apply: (q) => q.eq("status", "pending") },
  feedback: { table: "user_feedback", apply: (q) => q.in("status", ["new", "in_progress"]) },
};

async function countQueue(queue, targetHours, now = Date.now()) {
  const spec = OPEN[queue];
  const { soonBefore, overdueBefore } = sla.cutoffs(targetHours, now);
  const head = () => spec.apply(db().from(spec.table).select("id", { count: "exact", head: true }));
  const [openRes, soonRes, dueRes, oldestRes] = await Promise.all([
    withTimeout(head(), QUERY_MS, TIMEOUT),
    withTimeout(head().lt("created_at", soonBefore), QUERY_MS, TIMEOUT),
    withTimeout(head().lt("created_at", overdueBefore), QUERY_MS, TIMEOUT),
    withTimeout(spec.apply(db().from(spec.table).select("created_at")).order("created_at", { ascending: true }).limit(1), QUERY_MS, TIMEOUT),
  ]);
  if ([openRes, soonRes, dueRes, oldestRes].some((r) => r?.error && isMissing(r.error))) {
    return { ready: false, open: 0, ok: 0, soon: 0, overdue: 0, oldestAt: null, targetHours };
  }
  const partial = [openRes, soonRes, dueRes].some((r) => r?.error);
  const strip = sla.stripFromCounts({ open: openRes?.count, pastSoon: soonRes?.count, pastDue: dueRes?.count });
  const oldestAt = !oldestRes?.error && Array.isArray(oldestRes?.data) && oldestRes.data[0] ? oldestRes.data[0].created_at || null : null;
  return { ready: true, ...strip, oldestAt, targetHours, ...(partial ? { partial: true } : {}) };
}

async function loadCounts(targets) {
  const now = Date.now();
  const entries = await Promise.all(
    sla.QUEUES.map(async (q) => {
      try {
        return [q, await countQueue(q, targets[q], now)];
      } catch (err) {
        console.warn("[queueSla] count", q, err?.message || err);
        return [q, { ready: true, partial: true, open: 0, ok: 0, soon: 0, overdue: 0, oldestAt: null, targetHours: targets[q] }];
      }
    })
  );
  return { generatedAt: new Date(now).toISOString(), queues: Object.fromEntries(entries) };
}

const countsCache = createCachedLoader({
  name: "queueSla.counts",
  ttlMs: 30_000,
  staleMs: 5 * 60_000,
  max: 16,
  load: (_key, targets) => loadCounts(targets),
});

/** Counts strip of every queue for these targets ({ queues: { reports: {...}, ... } }). */
function counts(targets) {
  const t = { ...sla.DEFAULT_TARGET_HOURS, ...(targets || {}) };
  if (TEST()) return loadCounts(t);
  return countsCache.get(sla.QUEUES.map((q) => t[q]).join(","), t);
}

async function rowsSince(table, cols, sinceIso, limit = MAX_ROWS) {
  const res = await withTimeout(
    db().from(table).select(cols).gte("created_at", sinceIso).order("created_at", { ascending: false }).limit(limit),
    QUERY_MS,
    TIMEOUT
  );
  if (res?.error) {
    if (isMissing(res.error)) return { ready: false, rows: [] };
    throw new Error(res.error.message || "query failed");
  }
  return { ready: true, rows: res?.data || [], capped: (res?.data || []).length >= limit };
}

async function samplesOf(queue, sinceIso) {
  if (queue === "reports") {
    const r = await rowsSince("user_reports", "id, target_id, status, created_at, assigned_at, resolved_at", sinceIso);
    if (!r.ready) {
      // Before 20261101_report_workflow.sql there is no assigned_at: resolution only.
      const plain = await rowsSince("user_reports", "id, target_id, status, created_at, resolved_at", sinceIso);
      return plain.ready ? { ready: true, capped: plain.capped, samples: sla.reportSamples(plain.rows) } : plain;
    }
    const notes = await rowsSince("user_report_notes", "target_id, created_at", sinceIso, MAX_NOTES).catch(() => ({ ready: false, rows: [] }));
    return { ready: true, capped: r.capped, samples: sla.reportSamples(r.rows, notes.rows) };
  }
  if (queue === "appeals" || queue === "flagged") {
    const r = await rowsSince(queue === "appeals" ? "ban_appeals" : "flagged_messages", "status, created_at, decided_at", sinceIso);
    return r.ready ? { ready: true, capped: r.capped, samples: sla.decidedSamples(r.rows, "pending") } : r;
  }
  const r = await rowsSince("user_feedback", "status, created_at, updated_at, admin_replies", sinceIso, 1000);
  return r.ready ? { ready: true, capped: r.capped, samples: sla.feedbackSamples(r.rows) } : r;
}

async function loadStats(days) {
  const now = Date.now();
  const sinceIso = new Date(now - days * sla.DAY_MS).toISOString();
  const entries = await Promise.all(
    sla.QUEUES.map(async (q) => {
      try {
        const s = await samplesOf(q, sinceIso);
        if (!s.ready) return [q, { ready: false }];
        return [q, { ready: true, ...(s.capped ? { capped: true } : {}), ...sla.windowStats(s.samples, { days, now }) }];
      } catch (err) {
        console.warn("[queueSla] stats", q, err?.message || err);
        return [q, { ready: true, failed: true, total: 0, waiting: 0, firstResponse: sla.durationStats([]), resolution: sla.durationStats([]) }];
      }
    })
  );
  return { days, generatedAt: new Date(now).toISOString(), queues: Object.fromEntries(entries) };
}

const statsCache = createCachedLoader({
  name: "queueSla.stats",
  ttlMs: 5 * 60_000,
  staleMs: 30 * 60_000,
  max: 4,
  load: (key) => loadStats(Number(key)),
});

function stats(days) {
  const d = sla.cleanDays(days);
  if (TEST()) return loadStats(d);
  return statsCache.get(String(d));
}

/** After a target change the counts for the old targets are simply not asked for again. */
function __setDbForTests(client) {
  dbOverride = client;
}

module.exports = { counts, stats, countQueue, __setDbForTests };
