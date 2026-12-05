"use strict";

/**
 * Special badges, admin side (mounted inside routes/admin.js after requireAuth + requireAdmin):
 *   GET  /api/admin/special-badges                  KPIs + catalog with rules and counts
 *   GET  /api/admin/special-badges/audit            latest grants / take-backs
 *   GET  /api/admin/special-badges/:badgeId/holders holders by serial
 *   POST /api/admin/special-badges/:badgeId/grant   { userId, note? }
 *   POST /api/admin/special-badges/:badgeId/revoke  { userId, reason? }
 *   GET  /api/admin/special-badges/auto             automatic rules (?counts=1 adds the dry run)
 *   PUT  /api/admin/special-badges/auto/:badgeId    { enabled } turn one rule on / off
 *   POST /api/admin/special-badges/auto/:badgeId/run run one enabled rule now
 */

const express = require("express");
const state = require("../runtime/sharedState");
const specialBadges = require("../lib/specialBadges");
const { deliverPending, broadcastProfile } = require("../lib/specialBadgeNotify");
const autoBadges = require("../lib/autoBadges");

const router = express.Router();

function sendError(res, err, label) {
  if (err instanceof specialBadges.SpecialBadgeError && err.status < 500) {
    return res.status(err.status).json({ error: err.code });
  }
  console.error(`[admin special-badges] ${label}:`, err?.cause?.message || err?.message || err);
  return res.status(500).json({ error: "server_error" });
}

function audit(actor, action, target, meta) {
  try {
    return state.appendAudit(actor.id, actor.username, action, target, meta);
  } catch {
    return null;
  }
}

router.get("/special-badges", async (req, res) => {
  try {
    const [rows, kpis] = await Promise.all([specialBadges.catalog({ fresh: true }), specialBadges.overview()]);
    res.set("Cache-Control", "no-store");
    res.json({ kpis, badges: rows.map((row) => specialBadges.publicCatalogRow(row, { admin: true })) });
  } catch (err) {
    sendError(res, err, "overview");
  }
});

router.get("/special-badges/audit", async (req, res) => {
  try {
    const badgeId = req.query.badgeId ? String(req.query.badgeId) : null;
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    res.set("Cache-Control", "no-store");
    res.json({ entries: await specialBadges.auditLog({ limit, badgeId }) });
  } catch (err) {
    sendError(res, err, "audit");
  }
});

// ---- automatic rules (lib/autoBadges). Registered before /:badgeId so "auto" is never a badge id.
const AUTO_STATUS = { rule_not_found: 404, rule_disabled: 409, not_ready: 503 };

router.get("/special-badges/auto", async (req, res) => {
  try {
    const counts = req.query.counts === "1" || req.query.counts === "true";
    const fresh = req.query.fresh === "1";
    res.set("Cache-Control", "no-store");
    res.json(await autoBadges.listRules({ counts, fresh }));
  } catch (err) {
    console.error("[admin special-badges] auto list:", err?.message || err);
    res.status(500).json({ error: "server_error" });
  }
});

router.put("/special-badges/auto/:badgeId", async (req, res) => {
  const badgeId = String(req.params.badgeId || "");
  if (typeof req.body?.enabled !== "boolean") return res.status(400).json({ error: "invalid_input" });
  try {
    const row = await autoBadges.setEnabled(badgeId, req.body.enabled, req.user.id);
    audit(req.user, "special_badge_auto_toggle", badgeId, { badgeId, enabled: req.body.enabled });
    res.json({ ok: true, id: badgeId, enabled: Boolean(row?.enabled) });
  } catch (err) {
    const status = AUTO_STATUS[err?.code];
    if (status) return res.status(status).json({ error: err.code });
    console.error("[admin special-badges] auto toggle:", err?.cause?.message || err?.message || err);
    res.status(500).json({ error: "server_error" });
  }
});

router.post("/special-badges/auto/:badgeId/run", async (req, res) => {
  const badgeId = String(req.params.badgeId || "");
  try {
    const result = await autoBadges.runRule(badgeId, { io: req.app.get("io") });
    if (!result.ok) return res.status(AUTO_STATUS[result.error] || 400).json({ error: result.error });
    audit(req.user, "special_badge_auto_run", badgeId, {
      badgeId, granted: result.granted, eligible: result.eligible, remaining: result.remaining, stopped: result.stopped || null,
    });
    res.json(result);
  } catch (err) {
    console.error("[admin special-badges] auto run:", err?.message || err);
    res.status(500).json({ error: "server_error" });
  }
});

router.get("/special-badges/:badgeId/holders", async (req, res) => {
  try {
    res.set("Cache-Control", "no-store");
    res.json({ holders: await specialBadges.holders(String(req.params.badgeId)) });
  } catch (err) {
    sendError(res, err, "holders");
  }
});

router.post("/special-badges/:badgeId/grant", async (req, res) => {
  try {
    const badgeId = String(req.params.badgeId);
    const userId = String(req.body?.userId || "");
    const result = await specialBadges.grant({ userId, badgeId, actorId: req.user.id, note: req.body?.note });
    audit(req.user, "special_badge_grant", userId, { badgeId, serial: result.serial });
    const io = req.app.get("io");
    if (io) await deliverPending(io, userId).catch(() => {});
    res.json({ ok: true, serial: result.serial });
  } catch (err) {
    sendError(res, err, "grant");
  }
});

router.post("/special-badges/:badgeId/revoke", async (req, res) => {
  try {
    const badgeId = String(req.params.badgeId);
    const userId = String(req.body?.userId || "");
    const result = await specialBadges.revoke({ userId, badgeId, actorId: req.user.id, reason: req.body?.reason });
    audit(req.user, "special_badge_revoke", userId, { badgeId, serial: result.serial });
    const io = req.app.get("io");
    if (io) {
      await deliverPending(io, userId).catch(() => {});
      if (result.wasEquipped) await broadcastProfile(io, userId);
    }
    res.json({ ok: true, serial: result.serial, wasEquipped: result.wasEquipped });
  } catch (err) {
    sendError(res, err, "revoke");
  }
});

module.exports = router;
