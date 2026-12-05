"use strict";

/**
 * Yönetici bildirimleri (Dec 2026): the panel bell and the Bildirimler card.
 * Mounted inside routes/admin.js (requireAuth, requireAdmin, 2FA, step-up, section check):
 * every path is section "overview" (each admin reads and changes only their own list and
 * preferences), and the writes are step-up exempt (they change nothing on the platform).
 *
 *   GET  /notify/inbox?limit=        → { ready, items, unread }
 *   POST /notify/inbox/read { ids }  → mark these (or every item with all: true) read
 *   GET  /notify/prefs               → { ready, global, kinds: [{ kind, section, tab, severity, push, inApp }] }
 *   PUT  /notify/prefs { kinds: { <kind>: { push, inApp } }, global: { push, inApp, quietStart, quietEnd, tz } }
 *        → 503 NOT_READY before supabase/migrations/20261206e_admin_notify_prefs.sql
 *   POST /notify/test                → one "test" notification to the caller only
 */

const express = require("express");
const perms = require("../lib/adminPermissions");
const adminNotify = require("../lib/adminNotify");
const R = require("../lib/adminNotify/rules");
const { apiError } = require("../lib/apiError");

const router = express.Router();

async function viewer(req) {
  const row = await perms.loadRow(req.user.id).catch(() => null);
  return { id: req.user.id, username: req.user.username, is_admin: true, is_super_admin: Boolean(row?.is_super_admin || req.user.is_super_admin), admin_permissions: row ? row.admin_permissions : null };
}

router.get("/notify/inbox", async (req, res) => {
  res.set("Cache-Control", "no-store");
  const out = await adminNotify.listInbox(req.user.id, { limit: req.query.limit });
  return res.json(out);
});

router.post("/notify/inbox/read", async (req, res) => {
  const all = req.body?.all === true;
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String).filter((x) => /^[A-Za-z0-9-]{1,64}$/.test(x)).slice(0, 200) : [];
  if (!all && !ids.length) return res.status(400).json(apiError("Nothing to mark.", null, { code: "BAD_REQUEST" }));
  await adminNotify.markRead(req.user.id, all ? null : ids);
  return res.json({ ok: true });
});

router.get("/notify/prefs", async (req, res) => {
  res.set("Cache-Control", "no-store");
  const [v, prefs] = await Promise.all([viewer(req), adminNotify.readPrefs(req.user.id)]);
  return res.json({ ready: prefs.ready, ...R.prefsView(prefs.rows, R.kindsForAdmin(v)) });
});

router.put("/notify/prefs", async (req, res) => {
  let rows;
  try {
    rows = R.normalizePrefsBody(req.body || {});
  } catch (err) {
    return res.status(400).json(apiError("Invalid notification settings.", null, { code: err.code || "BAD_REQUEST" }));
  }
  if (!rows.length) return res.status(400).json(apiError("Nothing to save.", null, { code: "BAD_REQUEST" }));
  try {
    const v = await viewer(req);
    const saved = await adminNotify.savePrefs(req.user.id, rows);
    return res.json({ ready: saved.ready, ...R.prefsView(saved.rows, R.kindsForAdmin(v)) });
  } catch (err) {
    if (err.code === "NOT_READY") {
      return res.status(503).json(apiError("Notification settings are not set up yet.", null, { code: "NOT_READY" }));
    }
    return res.status(500).json(apiError("Could not save notification settings.", null, { code: "SAVE_FAILED" }));
  }
});

router.post("/notify/test", async (req, res) => {
  if (!adminNotify.enabled()) return res.status(503).json(apiError("Admin notifications are off.", null, { code: "DISABLED" }));
  const out = await adminNotify.notify("test", { to: [String(req.user.id)], dedupeKey: String(req.user.id) });
  if (out.skipped === "throttled") return res.status(429).json(apiError("Wait a few seconds.", null, { code: "THROTTLED" }));
  return res.json({ ok: !out.skipped, delivered: out.delivered });
});

module.exports = router;
