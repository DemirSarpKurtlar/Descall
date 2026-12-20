"use strict";

/**
 * Günlük çark (lib/dailyWheel), draft A "Olasılık çarkı":
 *   GET  /api/daily-wheel/odds              -> { odds } public, the same table for everyone
 *   GET  /api/daily-wheel                   -> status (ready:false before the migration)
 *   POST /api/daily-wheel/spin   { seq? }   -> { spin, item, today, status } decided and stored on the server
 *   GET  /api/daily-wheel/try-options       -> { items } pieces a "Ücretsiz deneme" spin may wear
 *   POST /api/daily-wheel/spins/:id/try     { itemId } -> wear it for 24 hours (own spin only, 404 otherwise)
 *   PUT  /api/daily-wheel/settings          { notifyReady } -> "Hazır olunca bildir"
 */

const express = require("express");
const { requireAuth } = require("../middleware/auth");
const wheel = require("../lib/dailyWheel");
const { edgePublicBase } = require("../lib/edgeConfig");

const router = express.Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function base(req) {
  return edgePublicBase() || `${req.protocol}://${req.get("host")}`;
}

function attach(req) {
  try {
    require("../lib/reengage/io").setIo(req.app.get("io"));
  } catch {
    /* optional */
  }
}

function fail(res, e, label) {
  const status = e?.status || 500;
  if (status >= 500 && e?.code !== "not_ready") console.error(`[daily-wheel] ${label} failed:`, e?.message || e);
  const code = status >= 500 && e?.code !== "not_ready" ? "failed" : e?.code || "failed";
  return res.status(status).json({ ok: false, error: code, code });
}

/* Sliding one-minute windows: a person, and the address they come from. */
const limiters = [];
function makeLimiter(max) {
  const hits = new Map();
  limiters.push(hits);
  return (key, now = Date.now()) => {
    const list = (hits.get(key) || []).filter((t) => now - t < 60_000);
    list.push(now);
    hits.set(key, list);
    if (hits.size > 20000) hits.delete(hits.keys().next().value);
    return list.length > max;
  };
}
const userWrites = makeLimiter(8);
const ipWrites = makeLimiter(40);
const userReads = makeLimiter(60);

function limited(req, res, write) {
  const uid = String(req.user?.id || "");
  const over = write ? userWrites(uid) || ipWrites(String(req.ip || "")) : userReads(uid);
  if (!over) return false;
  res.set("Retry-After", "60");
  res.status(429).json({ ok: false, error: "rate_limited", code: "rate_limited" });
  return true;
}

router.get("/odds", (_req, res) => {
  res.set("Cache-Control", "public, max-age=300");
  res.json({ odds: wheel.M.oddsPayload() });
});

router.get("/", requireAuth, async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (limited(req, res, false)) return;
  try {
    res.json(await wheel.status(req.user.id, { base: base(req), fresh: req.query.fresh === "1" }));
  } catch (e) {
    fail(res, e, "status");
  }
});

router.post("/spin", requireAuth, async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (limited(req, res, true)) return;
  attach(req);
  const raw = req.body?.seq;
  const seq = raw == null ? null : Number(raw);
  if (seq != null && (!Number.isInteger(seq) || seq < 1 || seq > 2)) return res.status(400).json({ ok: false, error: "invalid_input", code: "invalid_input" });
  try {
    res.json(await wheel.spin(req.user.id, { seq, base: base(req) }));
  } catch (e) {
    fail(res, e, "spin");
  }
});

router.get("/try-options", requireAuth, async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (limited(req, res, false)) return;
  try {
    res.json(await wheel.tryOptions(req.user.id, { base: base(req) }));
  } catch (e) {
    fail(res, e, "try options");
  }
});

router.post("/spins/:id/try", requireAuth, async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (limited(req, res, true)) return;
  const id = String(req.params.id || "");
  const itemId = String(req.body?.itemId || "");
  if (!UUID.test(id)) return res.status(404).json({ ok: false, error: "not_found", code: "not_found" });
  if (!UUID.test(itemId)) return res.status(400).json({ ok: false, error: "invalid_input", code: "invalid_input" });
  attach(req);
  try {
    res.json(await wheel.useTry(req.user.id, id, itemId));
  } catch (e) {
    fail(res, e, "try");
  }
});

router.put("/settings", requireAuth, async (req, res) => {
  if (limited(req, res, true)) return;
  const b = req.body || {};
  if (typeof b.notifyReady !== "boolean") return res.status(400).json({ ok: false, error: "invalid_input", code: "invalid_input" });
  try {
    res.json({ ok: true, ...(await wheel.saveSettings(req.user.id, { notifyReady: b.notifyReady })) });
  } catch (e) {
    fail(res, e, "settings");
  }
});

/** Tests only: forget the rate-limit windows. */
router._resetLimits = () => limiters.forEach((m) => m.clear());

module.exports = router;
