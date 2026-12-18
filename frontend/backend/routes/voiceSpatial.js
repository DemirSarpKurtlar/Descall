"use strict";

/**
 * 3D Ses (desktop spatial voice, Dec 2026): the account's saved layout, signed in, under
 * /api/voice-spatial:
 *   GET /   -> { ready: true, layout, updatedAt } (default layout + updatedAt null when none
 *              saved) | { ready: false } before the migration
 *   PUT /   { layout } -> { ready: true, layout, updatedAt } (sanitized as stored)
 *              | 400 invalid_layout { reason } | 429 | 503 not_ready before the migration
 * Rules: lib/voiceSpatial/model.js. Table: public.voice_spatial_layouts
 * (supabase/migrations/20261218q_voice_spatial_layouts.sql, service role only). The row is
 * always the caller's own (req.user.id); nothing in the body picks the account.
 */

const express = require("express");
const { requireAuth } = require("../middleware/auth");
const { recordFailure, rejectIfLimited } = require("../lib/rateLimit");
const M = require("../lib/voiceSpatial/model");

const router = express.Router();
const TABLE = "voice_spatial_layouts";
const WRITE_LIMIT = { windowMs: 10 * 60 * 1000, max: 60 };

function db() {
  return require("../db/supabase");
}

function isMissingTable(err) {
  const code = String(err?.code || "");
  if (code === "42P01" || code === "PGRST205") return true;
  return /relation .* does not exist|could not find the table/i.test(String(err?.message || ""));
}

function fail(res, status, code, extra = {}) {
  return res.status(status).json({ ok: false, error: code, code, ...extra });
}

function serverError(res, err, label) {
  console.error(`[voice-spatial] ${label} failed:`, err?.message || err);
  return fail(res, 500, "failed");
}

/** A stored row back to the client shape; a row that no longer passes the rules reads as default. */
function viewOf(row) {
  const checked = row ? M.sanitizeLayout(row.layout) : null;
  return {
    ready: true,
    layout: checked?.ok ? checked.layout : M.defaultLayout(),
    updatedAt: row?.updated_at || null,
  };
}

router.get("/", requireAuth, async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const { data, error } = await db().from(TABLE).select("layout, updated_at").eq("user_id", req.user.id).maybeSingle();
    if (error) {
      if (isMissingTable(error)) return res.json({ ready: false });
      return serverError(res, error, "read");
    }
    return res.json(viewOf(data));
  } catch (e) {
    return serverError(res, e, "read");
  }
});

router.put("/", requireAuth, express.json({ limit: "64kb" }), async (req, res) => {
  res.set("Cache-Control", "no-store");
  const checked = M.sanitizeLayout(req.body?.layout);
  if (!checked.ok) return fail(res, 400, "invalid_layout", { reason: checked.error });
  if (rejectIfLimited(res, [recordFailure(`voice-spatial-write:${req.user.id}`, WRITE_LIMIT)])) return undefined;
  try {
    const row = { user_id: req.user.id, layout: checked.layout, updated_at: new Date().toISOString() };
    const { data, error } = await db().from(TABLE).upsert(row, { onConflict: "user_id" }).select("layout, updated_at").single();
    if (error) {
      if (isMissingTable(error)) return fail(res, 503, "not_ready");
      return serverError(res, error, "save");
    }
    return res.json(viewOf(data || row));
  } catch (e) {
    return serverError(res, e, "save");
  }
});

module.exports = router;
