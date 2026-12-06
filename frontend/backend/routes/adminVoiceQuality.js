"use strict";

/**
 * Yönetici Paneli › Ses kalitesi (Dec 2026, section "voiceQuality"). Mounted
 * inside routes/admin.js (requireAdmin + 2FA + step-up + section check).
 *   GET /voice-quality?days=1|7|30
 * Data: public.call_quality_hourly (lib/callQuality, written once a minute from
 * the call telemetry counters; counts only). Math: lib/callQuality/model.js.
 * Before the migration the answer is `{ ready: false }` and the UI says so.
 */

const express = require("express");
const { apiError } = require("../lib/apiError");
const callQuality = require("../lib/callQuality");

const router = express.Router();
const CACHE_MS = 60 * 1000;
const cache = new Map(); // days -> { at, body }

router.get("/voice-quality", async (req, res) => {
  const days = callQuality.model.rangeOf(req.query.days);
  res.set("Cache-Control", "no-store");
  const hit = cache.get(days);
  const nowMs = Date.now();
  if (hit && nowMs - hit.at < CACHE_MS) return res.json(hit.body);
  try {
    // Two days at least: the "last 24 h vs the 24 h before" comparison needs them.
    const sinceIso = new Date(nowMs - Math.max(days, 2) * 24 * 3600e3 - 3600e3).toISOString();
    const loaded = await callQuality.store().load({ sinceIso });
    const body = loaded.ready
      ? callQuality.model.buildReport(loaded.rows, { days, nowMs })
      : { ready: false, days, generatedAt: new Date(nowMs).toISOString() };
    cache.set(days, { at: nowMs, body });
    return res.json(body);
  } catch (err) {
    console.error("[admin-voice-quality]", err?.message || err);
    return res.status(500).json(apiError("Could not load voice quality."));
  }
});

router._resetCache = () => cache.clear();

module.exports = router;
