"use strict";

/**
 * "Okunmadı olarak işaretle" (draft A "Çizgi taşınır"), lib/unreadMarks.
 *
 *   GET    /api/unread-marks  -> { ready, marks: [{ key, kind, id, serverId, fromId, fromAt, count, at }] }
 *   PUT    /api/unread-marks  { kind: dm|group|channel, peerId | groupId | serverId+channelId, messageId? }
 *                             -> { mark }  (no messageId = the whole chat, line above its newest message)
 *   DELETE /api/unread-marks  { same target }  -> { cleared }
 *
 * Refusals: 400 BAD_REQUEST, 404 NOT_FOUND (not a friend / member, hidden channel, a
 * channel of another server, a message of another conversation), 422 EMPTY (whole chat
 * with no messages), 429 RATE_LIMITED, 503 not_ready before the migration.
 * Nothing is sent to the other people; the caller's own devices get unread:mark.
 */

const express = require("express");
const { requireAuth } = require("../middleware/auth");
const { recordFailure, rejectIfLimited } = require("../lib/rateLimit");
const marks = require("../lib/unreadMarks");

const router = express.Router();

const MESSAGES = {
  BAD_REQUEST: "Invalid request.",
  NOT_FOUND: "Conversation not found.",
  EMPTY: "This chat has no messages yet.",
  not_ready: "not_ready",
  SERVER_ERROR: "Could not update the unread mark.",
};

function send(res, err) {
  const status = Number(err?.status) || 500;
  const code = MESSAGES[err?.code] ? err.code : "SERVER_ERROR";
  if (code === "SERVER_ERROR") console.warn("[unreadMarks] failed:", err?.message || err);
  return res.status(code === "SERVER_ERROR" ? 500 : status).json({ error: MESSAGES[code], code });
}

function limited(req, res) {
  return rejectIfLimited(res, [recordFailure(`unread-marks:${req.user.id}`, { windowMs: 60_000, max: 60 })]);
}

router.get("/", requireAuth, async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    return res.json(await marks.list(req.user.id));
  } catch (err) {
    return send(res, err);
  }
});

router.put("/", requireAuth, async (req, res) => {
  if (limited(req, res)) return undefined;
  try {
    return res.json(await marks.set(req.user.id, req.body || {}, req.app.get("io")));
  } catch (err) {
    return send(res, err);
  }
});

router.delete("/", requireAuth, async (req, res) => {
  if (limited(req, res)) return undefined;
  try {
    return res.json(await marks.clear(req.user.id, { ...(req.query || {}), ...(req.body || {}) }, req.app.get("io")));
  } catch (err) {
    return send(res, err);
  }
});

module.exports = router;
