"use strict";

/**
 * Descall Yılın, Yönetici Paneli › Operasyon (section "ops"), mounted in routes/admin.js after
 * step-up and the section check:
 *   GET  /year-recap        -> { ready, year, window, run, counts }  (every admin with "ops")
 *   POST /year-recap/run { reset }  owner only: compute the summaries now (reset = from the start)
 *
 * Counts only; never a person's summary.
 */

const express = require("express");
const perms = require("../lib/adminPermissions");
const { appendAudit } = require("../runtime/sharedState");
const store = require("../lib/yearRecap/store");
const batch = require("../lib/yearRecap/batch");
const M = require("../lib/yearRecap/model");

const router = express.Router();

function windowInfo() {
  return {
    period: { from: M.PERIOD.fromDay, to: M.PERIOD.toDay },
    computeFrom: new Date(M.COMPUTE_FROM_MS).toISOString(),
    notifyFrom: new Date(M.NOTIFY_FROM_MS).toISOString(),
    showUntil: new Date(M.SHOW_UNTIL_MS).toISOString(),
  };
}

router.get("/year-recap", async (_req, res) => {
  res.set("Cache-Control", "no-store");
  if (!store.ready()) return res.json({ ready: false, year: M.YEAR, window: windowInfo() });
  try {
    const [run, counts] = await Promise.all([store.getRun(M.YEAR), store.counts(M.YEAR)]);
    return res.json({
      ready: true,
      year: M.YEAR,
      window: windowInfo(),
      run: run
        ? { usersDone: Number(run.users_done) || 0, startedAt: run.started_at || null, finishedAt: run.finished_at || null, rankedAt: run.ranked_at || null }
        : null,
      counts,
    });
  } catch (e) {
    if (e.code === "not_ready") return res.json({ ready: false, year: M.YEAR, window: windowInfo() });
    if (e.code === "db_busy") return res.status(503).set("Retry-After", "5").json({ error: "db_busy", code: "db_busy" });
    console.error("[yearRecap] admin status failed:", e?.message || e);
    return res.status(500).json({ error: "failed", code: "failed" });
  }
});

router.post("/year-recap/run", express.json({ limit: "2kb" }), async (req, res) => {
  const row = await perms.loadRow(req.user.id).catch(() => null);
  if (!perms.isOwner(req.user, row)) return res.status(403).json({ error: "owner_only", code: "owner_only" });
  if (!store.ready()) return res.status(503).json({ error: "not_ready", code: "not_ready" });
  const reset = req.body?.reset === true;
  try {
    await batch.runNow({ reset });
    appendAudit(req.user.id, req.user.username, "year_recap_run", `year:${M.YEAR}`, { year: M.YEAR, reset });
    return res.json({ ok: true, reset });
  } catch (e) {
    const status = Number(e?.status) || 500;
    const code = status >= 500 && !["not_ready", "db_busy"].includes(e?.code) ? "failed" : String(e?.code || "failed");
    if (status >= 500 && code === "failed") console.error("[yearRecap] admin run failed:", e?.message || e);
    return res.status(status).json({ error: code, code });
  }
});

module.exports = router;
