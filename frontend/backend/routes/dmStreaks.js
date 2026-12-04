"use strict";

/**
 * DM serisi (lib/dmStreaks), signed in:
 *   GET  /api/dm-streaks                  -> { ready, streaks: [view], best, freeRestoresLeft, settings }
 *   POST /api/dm-streaks/:peer/restore    -> { pay?: boolean } free restore of the month, else 100 DesCoin
 *                                            (402 payment_required { price } until pay: true)
 *   GET  /api/dm-streaks/settings         -> { showBest, notifyRisk, notifyBreak }
 *   PUT  /api/dm-streaks/settings         -> same shape, booleans only
 *   GET  /api/dm-streaks/best/:userId     -> { best } ("En uzun seri"; null when the owner hides it)
 */

const express = require("express");
const { requireAuth } = require("../middleware/auth");
const streaks = require("../lib/dmStreaks");

const router = express.Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function attach(req) {
  try {
    require("../lib/reengage/io").setIo(req.app.get("io"));
  } catch {
    /* optional */
  }
}

function fail(res, e, label) {
  const status = e?.status || 500;
  if (status >= 500 && e?.code !== "not_ready") console.error(`[dm-streaks] ${label} failed:`, e?.message || e);
  const body = { ok: false, error: status >= 500 && e?.code !== "not_ready" ? "failed" : e?.code || "failed" };
  body.code = body.error;
  if (e?.price) body.price = e.price;
  return res.status(status).json(body);
}

const restoreHits = new Map();
function restoreLimited(userId, now = Date.now()) {
  const list = (restoreHits.get(userId) || []).filter((t) => now - t < 60_000);
  list.push(now);
  restoreHits.set(userId, list);
  if (restoreHits.size > 20000) restoreHits.delete(restoreHits.keys().next().value);
  return list.length > 10;
}

router.get("/", requireAuth, async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    res.json(await streaks.list(req.user.id));
  } catch (e) {
    fail(res, e, "list");
  }
});

router.get("/settings", requireAuth, async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const out = await streaks.list(req.user.id);
    res.json({ ready: out.ready, ...(out.settings || { showBest: true, notifyRisk: true, notifyBreak: true }) });
  } catch (e) {
    fail(res, e, "settings");
  }
});

router.put("/settings", requireAuth, async (req, res) => {
  const b = req.body || {};
  const patch = {};
  for (const k of ["showBest", "notifyRisk", "notifyBreak"]) if (typeof b[k] === "boolean") patch[k] = b[k];
  if (!Object.keys(patch).length) return res.status(400).json({ ok: false, error: "invalid_input" });
  try {
    res.json({ ok: true, ...(await streaks.saveSettings(req.user.id, patch)) });
  } catch (e) {
    fail(res, e, "save settings");
  }
});

router.get("/best/:userId", requireAuth, async (req, res) => {
  if (!UUID.test(String(req.params.userId))) return res.status(400).json({ ok: false, error: "bad_id" });
  try {
    res.json(await streaks.bestFor(String(req.params.userId), req.user.id));
  } catch (e) {
    fail(res, e, "best");
  }
});

router.post("/:peer/restore", requireAuth, async (req, res) => {
  attach(req);
  if (!UUID.test(String(req.params.peer))) return res.status(400).json({ ok: false, error: "bad_id" });
  if (restoreLimited(String(req.user.id))) return res.status(429).json({ ok: false, error: "rate_limited" });
  try {
    res.json(await streaks.restore(req.user.id, String(req.params.peer), { pay: req.body?.pay === true }));
  } catch (e) {
    fail(res, e, "restore");
  }
});

module.exports = router;
