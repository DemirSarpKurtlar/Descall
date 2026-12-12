"use strict";

/**
 * Medya güvenliği: the Medya queue of the moderation desk (section "moderation": every
 * /moderation/* path maps there in lib/adminPermissions.js). Mounted in routes/admin.js after
 * requireAuth, requireAdmin, the admin rate limit, requireAdmin2fa, requireStepUp and
 * requireAdminSection.
 *
 *   GET  /moderation/media?status=pending|decided   flagged uploads (blurred preview only)
 *   POST /moderation/media/:id/view                 5 minute signed link (audited)
 *   POST /moderation/media/:id/decide               { decision: approve|remove|sanctioned, note }
 *
 * approve restores a quarantined object to where it was published; remove takes a published
 * one down (quarantine + messages + pictures, lib/mediaSafety takeDown); sanctioned = remove
 * after the admin banned the uploader with BanDialog. Items in the sexual_minors category are
 * opened and decided by the owner only. Every write is audited (flagged_media_*).
 */

const express = require("express");
const state = require("../runtime/sharedState");
const supabase = require("../db/supabase");
const mediaSafety = require("../lib/mediaSafety");
const store = require("../lib/mediaSafety/store");
const model = require("../lib/mediaSafety/model");
const perms = require("../lib/adminPermissions");

const router = express.Router();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function audit(actor, action, target, meta) {
  return state.appendAudit(actor.id, actor.username, action, target, meta);
}

function notifyRoom(req, payload) {
  try {
    require("../socket/adminHandlers").notifyAdminRoom(req.app.get("io"), payload);
  } catch {
    /* no socket layer */
  }
}

function fail(res, e, label, fallback) {
  const status = e?.status || 500;
  if (status >= 500 && status !== 503) console.error(`[ADMIN] media queue ${label} failed:`, e?.message || e);
  return res.status(status).json({ error: status >= 500 && status !== 503 ? fallback : e.message || fallback, code: e?.code || undefined });
}

function httpError(status, message, code) {
  const e = new Error(message);
  e.status = status;
  e.code = code;
  return e;
}

async function isOwner(req) {
  if (perms.isOwner(req.user, null)) return true;
  const row = await perms.loadRow(req.user.id).catch(() => null);
  return perms.isOwner(req.user, row);
}

function shape(row, users, owner) {
  const u = users.get(String(row.user_id)) || null;
  const minors = row.verdict === "sexual_minors";
  return {
    id: row.id,
    verdict: row.verdict,
    categories: Array.isArray(row.categories) ? row.categories : [],
    action: row.action,
    purpose: row.purpose,
    kind: row.kind,
    preview: minors ? null : row.preview || null,
    urgent: Boolean(row.urgent),
    quarantined: Boolean(row.quarantined),
    hasObject: Boolean(row.object_path),
    source: row.source,
    createdAt: row.created_at,
    review: row.review || null,
    reviewedAt: row.reviewed_at || null,
    reviewNote: row.review_note || null,
    restricted: minors,
    canAct: !minors || owner,
    user: u ? { id: u.id, username: u.username, displayName: u.display_name || null, avatarUrl: u.avatar_url || null } : row.user_id ? { id: row.user_id } : null,
  };
}

router.get("/moderation/media", async (req, res) => {
  try {
    const status = req.query.status === "decided" ? "decided" : "pending";
    const { ready, items } = await store.list({ status, limit: Number(req.query.limit) || 50 });
    const ids = [...new Set(items.map((r) => r.user_id).filter(Boolean).map(String))];
    const users = new Map();
    if (ids.length) {
      const { data } = await supabase.from("users").select("id, username, display_name, avatar_url").in("id", ids);
      for (const u of data || []) users.set(String(u.id), u);
    }
    const owner = await isOwner(req);
    res.set("Cache-Control", "no-store");
    res.json({ ready, items: items.map((r) => shape(r, users, owner)) });
  } catch (e) {
    fail(res, e, "list", "Could not load the media queue.");
  }
});

async function loadScan(req) {
  if (!UUID_RE.test(String(req.params.id || ""))) throw httpError(400, "Invalid item.", "MEDIA_INVALID");
  const row = await store.get(req.params.id);
  if (!row) throw httpError(404, "Item not found.", "MEDIA_NOT_FOUND");
  if (row.verdict === "sexual_minors" && !(await isOwner(req))) throw httpError(403, "Only the owner can open this item.", "OWNER_ONLY");
  return row;
}

router.post("/moderation/media/:id/view", async (req, res) => {
  try {
    const row = await loadScan(req);
    const url = await mediaSafety.signedUrl(row.bucket, row.object_path);
    if (!url) throw httpError(404, "The file is no longer stored.", "MEDIA_GONE");
    audit(req.user, "flagged_media_view", row.id, { user: row.user_id || null, verdict: row.verdict, purpose: row.purpose });
    res.set("Cache-Control", "no-store");
    res.json({ url, kind: row.kind, mime: row.mime || null, expiresInSec: 300 });
  } catch (e) {
    fail(res, e, "view", "Could not open the file.");
  }
});

router.post("/moderation/media/:id/decide", async (req, res) => {
  try {
    const body = req.body || {};
    const decision = String(body.decision || "");
    const review = model.DECISIONS[decision];
    if (!review) throw httpError(400, "Unknown decision.", "DECISION_INVALID");
    const row = await loadScan(req);
    if (row.review) throw httpError(409, "This item was already decided.", "ALREADY_DECIDED");
    const note = String(body.note || "").trim().slice(0, 500) || null;
    const patch = { review, reviewed_by: req.user.id, reviewed_at: new Date().toISOString(), review_note: note };
    let down = null;
    let restored = false;
    if (decision === "approve") {
      if (row.quarantined && row.origin_path) {
        restored = await mediaSafety.restoreObject(row);
        if (restored) Object.assign(patch, { quarantined: false, bucket: row.origin_bucket, object_path: row.origin_path });
      }
      mediaSafety.overrideVerdict(row.sha256, "allow");
    } else {
      if (!row.quarantined && row.origin_path && row.origin_bucket) {
        down = await mediaSafety.takeDown({ bucket: row.origin_bucket, path: row.origin_path, url: row.origin_url, mime: row.mime || "" });
        if (down.quarantinePath) Object.assign(patch, { quarantined: true, bucket: mediaSafety.PRIVATE_BUCKET, object_path: down.quarantinePath });
      }
      mediaSafety.overrideVerdict(row.sha256, "block");
    }
    await store.update(row.id, patch);
    audit(req.user, `flagged_media_${decision === "sanctioned" ? "sanctioned" : decision}`, row.id, {
      user: row.user_id || null,
      verdict: row.verdict,
      purpose: row.purpose,
      restored,
      messagesRemoved: down?.messages || 0,
      picturesCleared: down?.pictures || 0,
    });
    notifyRoom(req, { type: "media_scan_decided", id: row.id, review });
    res.json({ ok: true, id: row.id, review, restored, removed: down ? { messages: down.messages, pictures: down.pictures, scheduled: down.scheduled } : null });
  } catch (e) {
    fail(res, e, "decide", "Could not save the decision.");
  }
});

module.exports = router;
