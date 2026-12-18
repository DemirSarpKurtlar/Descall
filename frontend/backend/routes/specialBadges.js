"use strict";

/**
 * Special badges, signed-in side:
 *   GET  /api/special-badges/catalog          36 badges with live holder counts
 *   GET  /api/special-badges/users/:userId    someone's badges (read-only for others)
 *   PUT  /api/special-badges/me/equipped      { badgeId | null } wear one or none
 *   GET  /api/special-badges/auto             ids of the automatic rules that are on (lib/autoBadges)
 *   GET  /api/special-badges/me/progress      { progress: { id: { have, need } } } for the vault ("18/25")
 *   POST /api/special-badges/me/secret        { code } in-app secret (Gizli Geçit); always { ok: true }
 * There is no purchase route on purpose: special badges cannot be bought with DesCoin.
 */

const express = require("express");
const { requireAuth } = require("../middleware/auth");
const specialBadges = require("../lib/specialBadges");
const { broadcastProfile } = require("../lib/specialBadgeNotify");

const router = express.Router();
router.use(requireAuth);

function sendError(res, err, label) {
  if (err instanceof specialBadges.SpecialBadgeError && err.status < 500) {
    return res.status(err.status).json({ error: err.code });
  }
  console.error(`[special-badges] ${label}:`, err?.cause?.message || err?.message || err);
  return res.status(500).json({ error: "server_error" });
}

router.get("/catalog", async (req, res) => {
  try {
    const rows = await specialBadges.catalog();
    res.set("Cache-Control", "private, max-age=30");
    res.json({ badges: rows.map((row) => specialBadges.publicCatalogRow(row)) });
  } catch (err) {
    sendError(res, err, "catalog");
  }
});

// Automatic rules that are on right now (the "Sıradaki" card of the badge celebration).
// Read from the engine's 60 s switch cache: no extra query per request.
router.get("/auto", async (req, res) => {
  try {
    const s = await require("../lib/autoBadges").loadSwitches();
    const enabled = s.ready ? [...s.rows.values()].filter((r) => r.enabled === true).map((r) => String(r.badge_id)) : [];
    res.set("Cache-Control", "private, max-age=60");
    res.json({ enabled });
  } catch {
    res.json({ enabled: [] });
  }
});

// Vault progress of the switched-on counter rules (lib/autoBadges progressFor: one SQL call, cached 2 min).
router.get("/me/progress", async (req, res) => {
  try {
    const progress = await require("../lib/autoBadges").progressFor(req.user.id);
    res.set("Cache-Control", "private, no-store");
    res.json({ progress });
  } catch {
    res.json({ progress: {} });
  }
});

// In-app secret (Konami code / 7 taps on the logo). Answers the same whatever happens, so the
// response never tells whether a code exists; one try per person every 10 s.
const SECRET_GAP_MS = 10_000;
const secretSeen = new Map();
router.post("/me/secret", async (req, res) => {
  const now = Date.now();
  const last = secretSeen.get(req.user.id) || 0;
  if (now - last >= SECRET_GAP_MS) {
    if (secretSeen.size > 20_000) secretSeen.clear();
    secretSeen.set(req.user.id, now);
    const code = typeof req.body?.code === "string" ? req.body.code.slice(0, 16) : "";
    await require("../lib/autoBadges").noteSecret(req.user.id, code, { io: req.app.get("io") }).catch(() => null);
  }
  res.set("Cache-Control", "no-store");
  res.json({ ok: true });
});

router.get("/users/:userId", async (req, res) => {
  try {
    const userId = req.params.userId === "me" ? req.user.id : req.params.userId;
    if (!specialBadges.isUuid(userId)) return res.status(400).json({ error: "invalid_input" });
    const rows = await specialBadges.badgesForUser(userId);
    const equipped = rows.find((row) => row.equipped)?.id || null;
    res.set("Cache-Control", "private, no-store");
    res.json({
      userId,
      equipped,
      badges: rows.map((row) => ({
        id: row.id,
        serial: row.serial,
        grantedAt: row.grantedAt,
        via: row.via === "promo" ? "promo" : "admin",
        grantedBy: row.grantedBy ? { id: row.grantedBy.id, username: row.grantedBy.username, displayName: row.grantedBy.displayName || null } : null,
        equipped: Boolean(row.equipped),
        // Bug Avcısı level and the tooltip numbers ("12 gerçek bug buldu · Kasım 2026'dan beri").
        ...(row.id === "bughunter" ? { level: row.level || 1, bugs: row.bugs || 0, also: row.also || 0, severity: row.severity || null, since: row.since || null } : {}),
      })),
    });
  } catch (err) {
    sendError(res, err, "user badges");
  }
});

router.put("/me/equipped", async (req, res) => {
  try {
    const raw = req.body?.badgeId;
    const badgeId = raw === null || raw === undefined || raw === "" ? null : String(raw);
    const result = await specialBadges.equip(req.user.id, badgeId);
    const io = req.app.get("io");
    if (io) {
      io.to(`user:${req.user.id}`).emit("special-badge:equipped", { badgeId: result.equipped });
      await broadcastProfile(io, req.user.id);
    }
    res.json({ ok: true, equipped: result.equipped, previous: result.previous });
  } catch (err) {
    sendError(res, err, "equip");
  }
});

module.exports = router;
