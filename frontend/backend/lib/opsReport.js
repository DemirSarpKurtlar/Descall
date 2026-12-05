"use strict";

/**
 * Yönetici Paneli › Operasyon: one node's health report (Dec 2026, admin gap analysis item 9).
 *
 *   buildNodeReport()  this process: who it is (id, role, leader, version, uptime), runtime
 *                      (CPU, memory, heap, event loop lag, sockets; lib/systemHealth.js), the
 *                      database breaker (state, counters, recent trips), the background jobs
 *                      (lib/opsJobs.js) and the rate-limit refusals (lib/opsRateLimits.js).
 *   summarize(nodes)   pure: the header line over every node's report.
 *
 * The cluster shares the report (cluster.shareReport("ops", ...), 15 s, 60 s TTL), so GET
 * /admin/ops shows every live node; a single node shows itself. Numbers and names only:
 * no user id, no IP, no payload. Bounded: at most LIMITS_KEPT limiters and TRIPS_KEPT trips.
 */

const opsJobs = require("./opsJobs");
const opsRateLimits = require("./opsRateLimits");

const LIMITS_KEPT = 40;
const SERIES_KEPT = 30;
const MB = 1048576;

function mb(n) {
  return Number.isFinite(n) ? Math.round((n / MB) * 10) / 10 : null;
}

function tail(list, n = SERIES_KEPT) {
  return Array.isArray(list) ? list.slice(-n) : [];
}

function selfInfo() {
  try {
    const cluster = require("./cluster");
    const info = typeof cluster.selfInfo === "function" ? cluster.selfInfo() : {};
    return {
      id: info.id || "local",
      role: info.role || "primary",
      version: info.version || null,
      startedAt: info.startedAt || null,
      leader: typeof cluster.isLeader === "function" ? cluster.isLeader() !== false : true,
      clustered: typeof cluster.enabled === "function" ? Boolean(cluster.enabled()) : false,
    };
  } catch {
    return { id: "local", role: "primary", version: null, startedAt: null, leader: true, clustered: false };
  }
}

function runtimeOf() {
  const mem = process.memoryUsage();
  let snap = null;
  try {
    snap = require("./systemHealth").snapshot();
  } catch {
    snap = null;
  }
  const cur = snap?.current || {};
  return {
    cpu: cur.cpu ?? null,
    cores: cur.cores ?? null,
    rssMb: Math.round(mem.rss / MB),
    memLimitMb: cur.memLimitMb ?? null,
    heapUsedMb: mb(mem.heapUsed),
    heapTotalMb: mb(mem.heapTotal),
    externalMb: mb(mem.external),
    lagMs: cur.lagMs ?? null,
    lagP99: cur.lagP99 ?? null,
    sockets: cur.sockets ?? 0,
    edgeSockets: cur.edgeSockets ?? 0,
    dbMs: cur.dbMs ?? null,
    uptimeSec: Math.round(process.uptime()),
    nodeVersion: process.version,
    levels: snap?.levels || null,
    sampleMs: snap?.sampleMs ?? null,
    series: {
      cpu: tail(snap?.series?.cpu),
      rss: tail(snap?.series?.rss),
      lag: tail(snap?.series?.lag),
      sockets: tail(snap?.series?.sockets),
      at: tail(snap?.series?.at),
    },
  };
}

function breakerOf() {
  try {
    const s = require("./dbLoad/dbBreaker").breaker.stats();
    return {
      state: s.state,
      openUntil: s.openUntil || null,
      totalOpens: s.totalOpens || 0,
      rejected: s.rejected || 0,
      lastOpenedAt: s.lastOpenedAt || null,
      lastClosedAt: s.lastClosedAt || null,
      counts: s.counts || { ok: 0, overload: 0, other: 0 },
      trips: Array.isArray(s.trips) ? s.trips.slice(-20) : [],
      window: s.window || null,
      config: s.config || null,
    };
  } catch {
    return { state: "unknown", totalOpens: 0, rejected: 0, trips: [], counts: { ok: 0, overload: 0, other: 0 } };
  }
}

function buildNodeReport({ now = Date.now() } = {}) {
  return {
    at: new Date(now).toISOString(),
    node: selfInfo(),
    runtime: runtimeOf(),
    breaker: breakerOf(),
    jobs: opsJobs.list({ at: now }),
    limits: opsRateLimits.list({ at: now }).slice(0, LIMITS_KEPT),
  };
}

/** A report older than this is shown as stale (the node stopped publishing). */
const STALE_MS = 45_000;

/**
 * Header over every node (pure). nodes = [{ ...report, self?: boolean }].
 * jobs.byStatus counts each job once per node; worst = the worst status anywhere.
 */
function summarize(nodes, { now = Date.now() } = {}) {
  const list = Array.isArray(nodes) ? nodes.filter(Boolean) : [];
  const byStatus = {};
  let worst = null;
  let breakerOpen = 0;
  let limit5m = 0;
  let limit1h = 0;
  let sockets = 0;
  let stale = 0;
  let maxLag = null;
  for (const n of list) {
    for (const j of n.jobs || []) {
      byStatus[j.status] = (byStatus[j.status] || 0) + 1;
      if (worst == null || (opsJobs.STATUS_RANK[j.status] ?? 99) < (opsJobs.STATUS_RANK[worst] ?? 99)) worst = j.status;
    }
    if (n.breaker && n.breaker.state && n.breaker.state !== "closed" && n.breaker.state !== "unknown") breakerOpen += 1;
    for (const l of n.limits || []) {
      limit5m += Number(l.last5m) || 0;
      limit1h += Number(l.last1h) || 0;
    }
    sockets += Number(n.runtime?.sockets) || 0;
    const lag = Number(n.runtime?.lagP99);
    if (Number.isFinite(lag)) maxLag = maxLag == null ? lag : Math.max(maxLag, lag);
    if (!n.self && n.at && now - Date.parse(n.at) > STALE_MS) stale += 1;
  }
  const attention = (byStatus.stuck || 0) + (byStatus.failing || 0) + (byStatus.late || 0);
  let level = "ok";
  if (breakerOpen || byStatus.stuck || byStatus.failing) level = "bad";
  else if (attention || stale || (maxLag != null && maxLag >= 200)) level = "warn";
  return {
    nodes: list.length,
    level,
    jobs: { byStatus, worst, attention },
    breakerOpen,
    limits: { last5m: limit5m, last1h: limit1h },
    sockets,
    maxLagP99: maxLag,
    staleNodes: stale,
  };
}

module.exports = { buildNodeReport, summarize, STALE_MS, LIMITS_KEPT };
