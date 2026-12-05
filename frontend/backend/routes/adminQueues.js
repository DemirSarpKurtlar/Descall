"use strict";

/**
 * Kuyruk SLA'ları (admin gap analysis item 8, Dec 2026). Mounted inside routes/admin.js
 * (requireAdmin + 2FA + step-up on writes + section "overview": every admin sees the
 * counts, like Genel Bakış).
 *   GET /queues/sla                → { targets, defaults, limits, canEdit, generatedAt, queues }
 *   GET /queues/sla/stats?days=7|30 → { days, generatedAt, queues: { q: { total, waiting, firstResponse, resolution } } }
 *   PUT /queues/sla/targets { targets: { reports?, appeals?, flagged?, feedback? }, reason? }
 *       owner only (403 OWNER_ONLY); stored in system_settings through applySettingsChange
 *       (settings history + audit "queue_sla_targets" + admin room).
 * Rules: lib/queueSla.js, queries: lib/queueSlaStore.js.
 */

const express = require("express");
const state = require("../runtime/sharedState");
const sla = require("../lib/queueSla");
const store = require("../lib/queueSlaStore");
const perms = require("../lib/adminPermissions");
const { apiError } = require("../lib/apiError");
const { applySettingsChange } = require("../lib/systemSettingsChange");

const router = express.Router();

function getIo(req) {
  return req.app?.get?.("io") || null;
}

async function isOwner(req) {
  const row = await perms.loadRow(req.user.id).catch(() => null);
  return perms.isOwner(req.user, row);
}

function limits() {
  return { min: sla.MIN_HOURS, max: sla.MAX_HOURS, dueSoonShare: sla.DUE_SOON_SHARE, windows: sla.STATS_WINDOWS };
}

router.get("/queues/sla", async (req, res) => {
  try {
    const targets = sla.targetsFromConfig(state.systemConfig);
    const [counts, canEdit] = await Promise.all([store.counts(targets), isOwner(req)]);
    res.set("Cache-Control", "no-store");
    res.json({ targets, defaults: sla.DEFAULT_TARGET_HOURS, limits: limits(), canEdit, ...counts });
  } catch (err) {
    console.error("[queue-sla]", err?.message || err);
    res.status(500).json(apiError("Could not load the queue times."));
  }
});

router.get("/queues/sla/stats", async (req, res) => {
  try {
    res.set("Cache-Control", "no-store");
    res.json(await store.stats(req.query.days));
  } catch (err) {
    console.error("[queue-sla] stats", err?.message || err);
    res.status(500).json(apiError("Could not load the queue times."));
  }
});

router.put("/queues/sla/targets", async (req, res) => {
  try {
    if (!(await isOwner(req))) {
      return res.status(403).json(apiError("Only the owner account can change the queue targets.", null, { code: "OWNER_ONLY" }));
    }
    const { patch, errors } = sla.configPatch(req.body?.targets);
    if (errors.length) {
      return res.status(400).json(apiError("Targets must be whole hours between {min} and {max}.", { min: sla.MIN_HOURS, max: sla.MAX_HOURS }, { code: "INVALID_TARGET" }));
    }
    if (!Object.keys(patch).length) {
      return res.status(400).json(apiError("Nothing to change.", null, { code: "EMPTY_PATCH" }));
    }
    const before = sla.targetsFromConfig(state.systemConfig);
    const result = await applySettingsChange({
      patch,
      actor: req.user,
      reason: req.body?.reason || null,
      source: "system",
      action: "queue_sla_targets",
      title: "queue_sla",
      meta: { before, after: sla.targetsFromConfig({ ...state.systemConfig, ...patch }) },
      io: getIo(req),
    });
    const targets = sla.targetsFromConfig(state.systemConfig);
    res.json({ ok: true, changed: result.changes.length, targets, persisted: result.persisted });
  } catch (err) {
    console.error("[queue-sla] targets", err?.message || err);
    res.status(500).json(apiError("Could not save the queue targets."));
  }
});

module.exports = router;
