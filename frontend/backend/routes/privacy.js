"use strict";

/**
 * Ayarlar › Gizlilik (Settings v4) account switches, lib/privacySettings.js.
 *   GET /api/privacy  → { typingIndicator, errorReports, ready }
 *   PUT /api/privacy { typingIndicator?: boolean, errorReports?: boolean }
 *                     → { ok, typingIndicator, errorReports } | 503 { error: "not_ready" } before the migration
 *
 * typingIndicator off: socket/handlers.js relays none of this user's typing:start events.
 * errorReports off: routes/errors.js keeps none of this account's error reports.
 * Activity audience, kinds and the "never share" list stay on /api/activity/settings.
 */

const express = require("express");
const { requireAuth } = require("../middleware/auth");
const { recordFailure, rejectIfLimited } = require("../lib/rateLimit");
const privacy = require("../lib/privacySettings");

const router = express.Router();

router.get("/", requireAuth, async (req, res) => {
  const out = await privacy.loadPrefs(req.user.id);
  res.set("Cache-Control", "no-store");
  return res.json({ typingIndicator: out.typingIndicator, errorReports: out.errorReports, ready: out.ready });
});

router.put("/", requireAuth, async (req, res) => {
  if (rejectIfLimited(res, [recordFailure(`privacy-prefs:${req.user.id}`, { windowMs: 60 * 1000, max: 30 })])) return;
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const patch = {};
  for (const key of ["typingIndicator", "errorReports"]) {
    if (body[key] === undefined) continue;
    if (typeof body[key] !== "boolean") return res.status(400).json({ ok: false, error: "bad_value", code: "bad_value" });
    patch[key] = body[key];
  }
  if (!Object.keys(patch).length) return res.status(400).json({ ok: false, error: "nothing_to_save", code: "nothing_to_save" });
  const out = await privacy.savePrefs(req.user.id, patch);
  if (!out.ok) {
    const status = out.error === "not_ready" ? 503 : 500;
    return res.status(status).json({ ok: false, error: out.error, code: out.error });
  }
  return res.json(out);
});

module.exports = router;
