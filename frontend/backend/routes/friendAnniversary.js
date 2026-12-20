"use strict";

/**
 * Arkadaşlık yıl dönümü (lib/friendAnniversary), signed in:
 *   GET /api/friend-anniversary/today      -> { ready, day, items: [{ peerId, key, kind, n }] }
 *                                             friends with a milestone today (DM list / header chip)
 *   GET /api/friend-anniversary/settings   -> { ready, cards, which, notify, stats, firstMessage, profileLine }
 *   PUT /api/friend-anniversary/settings   -> same shape (booleans, which = month | half | year);
 *                                             503 not_ready before the migration
 *   GET /api/friend-anniversary/:peerId    -> { since, elapsed, next, profileLine, today: card | null }
 *                                             only for the two friends (anyone else: 404); `?fresh=1`
 *                                             after a Kutla
 * Nothing here is part of a public profile payload.
 */

const express = require("express");
const { requireAuth } = require("../middleware/auth");
const anniv = require("../lib/friendAnniversary");

const router = express.Router();

const hits = new Map();
function limited(userId, now = Date.now()) {
  const list = (hits.get(userId) || []).filter((t) => now - t < 60_000);
  list.push(now);
  hits.set(userId, list);
  if (hits.size > 20000) hits.delete(hits.keys().next().value);
  return list.length > 120;
}

function fail(res, e, label) {
  const status = e?.status || 500;
  if (status >= 500 && e?.code !== "not_ready") console.error(`[friend-anniversary] ${label} failed:`, e?.message || e);
  const code = status >= 500 && e?.code !== "not_ready" ? "failed" : e?.code || "failed";
  return res.status(status).json({ ok: false, error: code, code });
}

router.use(requireAuth, (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (limited(String(req.user.id))) return res.status(429).json({ ok: false, error: "rate_limited", code: "rate_limited" });
  return next();
});

router.get("/today", async (req, res) => {
  try {
    res.json(await anniv.today(String(req.user.id)));
  } catch (e) {
    fail(res, e, "today");
  }
});

router.get("/settings", async (req, res) => {
  try {
    res.json(await anniv.getSettings(String(req.user.id)));
  } catch (e) {
    fail(res, e, "settings");
  }
});

router.put("/settings", express.json({ limit: "4kb" }), async (req, res) => {
  try {
    res.json(await anniv.saveSettings(String(req.user.id), req.body));
  } catch (e) {
    fail(res, e, "save settings");
  }
});

router.get("/:peerId", async (req, res) => {
  try {
    res.json(await anniv.detail(String(req.user.id), String(req.params.peerId || ""), { fresh: req.query.fresh === "1" }));
  } catch (e) {
    fail(res, e, "detail");
  }
});

module.exports = router;
