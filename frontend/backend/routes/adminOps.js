"use strict";

/**
 * Yönetici Paneli › Operasyon (section "ops", Dec 2026, admin gap analysis item 9).
 *
 *   GET /admin/ops   every live node's report (lib/opsReport.js): background jobs, the
 *                    database breaker, rate-limit refusals per limiter, runtime. Cached 5 s
 *                    for everyone (one build per 5 s however many admins watch). Other
 *                    nodes come from the cluster key-value store (each node publishes its
 *                    own report every 15 s); a single node shows itself.
 *
 * Read only, nothing about a person. The desktop migration console (routes/
 * adminDesktopMigration.js) lives under the same section and screen.
 */

const express = require("express");
const { apiError } = require("../lib/apiError");
const opsReport = require("../lib/opsReport");
const { createCachedLoader } = require("../lib/dbLoad/cachedLoader");

const router = express.Router();
const CACHE_MS = 5_000;

let shared = false;
function shareOnce() {
  if (shared) return;
  shared = true;
  try {
    require("../lib/cluster").shareReport("ops", () => opsReport.buildNodeReport());
  } catch {
    /* single node */
  }
}
shareOnce();

async function build() {
  const now = Date.now();
  const self = { ...opsReport.buildNodeReport({ now }), self: true };
  let others = {};
  try {
    others = await require("../lib/cluster").readReports("ops");
  } catch {
    others = {};
  }
  const nodes = [self];
  for (const [id, report] of Object.entries(others || {})) {
    if (!report || typeof report !== "object") continue;
    const at = Date.parse(report.at || 0) || 0;
    nodes.push({ ...report, node: { ...(report.node || {}), id: report.node?.id || id }, self: false, stale: now - at > opsReport.STALE_MS });
  }
  // This node first, then by id: a stable order for the node switcher.
  nodes.sort((a, b) => (a.self === b.self ? 0 : a.self ? -1 : 1) || String(a.node?.id).localeCompare(String(b.node?.id)));
  return { generatedAt: new Date(now).toISOString(), cacheMs: CACHE_MS, summary: opsReport.summarize(nodes, { now }), nodes };
}

const cache = createCachedLoader({ name: "adminOps", ttlMs: process.env.NODE_ENV === "test" ? 0 : CACHE_MS, max: 1, load: build });

router.get("/ops", async (req, res) => {
  try {
    const body = await cache.get("ops");
    res.set("Cache-Control", "no-store");
    return res.json(body);
  } catch (err) {
    console.warn("[admin-ops]", err?.message || err);
    return res.status(500).json(apiError("Something went wrong.", null, { code: "OPS_FAILED" }));
  }
});

module.exports = router;
module.exports.__build = build;
