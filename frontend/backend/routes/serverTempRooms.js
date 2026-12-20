"use strict";

/**
 * Geçici sesli odalar (owner pick draft A, docs/design/temp-voice-rooms/). Mounted by
 * routes/servers.js:
 *
 *   GET    /servers/:id/channels/:channelId/temp-creator   creator settings (MANAGE_CHANNELS there)
 *   PUT    /servers/:id/channels/:channelId/temp-creator   { enabled, config: { template, placement,
 *                                                          categoryId, userLimit, emptyMode, perms } }
 *   POST   /servers/:id/temp-rooms                         { creatorId } -> 201 { channel, reused }
 *   PATCH  /servers/:id/temp-rooms/:roomId                 { name?, userLimit?, locked?, hidden? }
 *   POST   /servers/:id/temp-rooms/:roomId/kick            { userId }
 *   POST   /servers/:id/temp-rooms/:roomId/transfer        { userId }
 *   POST   /servers/:id/temp-rooms/:roomId/invite          { userId }
 *   POST   /servers/:id/temp-rooms/:roomId/invitable       { userIds } -> { invitable, refused } (invite rule)
 *   DELETE /servers/:id/temp-rooms/:roomId                 "Odayı kapat"
 *
 * Server scope: every channel / room / category id is loaded with server_id = :id (another
 * server's id = 404). A room you cannot see is 404. Before migration 20261219f the GET answers
 * ready:false and every write 503 not_ready. Rules in lib/tempVoiceRooms.
 */

const express = require("express");
const { requireAuth } = require("../middleware/auth");
const { canonId } = require("../lib/serverMemberState");
const temp = require("../lib/tempVoiceRooms");
const { requestLang } = require("../lib/i18n");

const router = express.Router();

for (const name of ["id", "channelId", "roomId"]) {
  router.param(name, (req, _res, next, value) => {
    req.params[name] = canonId(value);
    next();
  });
}

function io(req) {
  return req.app?.get?.("io") || null;
}

function send(res, err, where) {
  const status = Number(err?.status) || 500;
  if (status >= 500 && err?.code !== "not_ready") console.error(`[TEMP_ROOMS] ${where} error:`, err?.message || err);
  const body = { error: status >= 500 && err?.code !== "not_ready" ? "server_error" : err?.message || "error", code: err?.code || (status >= 500 ? "server_error" : null) };
  if (err?.retryAfterSec) body.retryAfterSec = err.retryAfterSec;
  return res.status(status).json(body);
}

const pub = (row) => require("./servers").publicChannel(row);
const targetOf = (req) => (req.body?.userId ? canonId(String(req.body.userId)) : null);

router.get("/:id/channels/:channelId/temp-creator", requireAuth, async (req, res) => {
  try {
    const out = await temp.getCreator({ serverId: req.params.id, channelId: req.params.channelId, actorId: req.user.id, lang: requestLang(req, "tr") });
    return res.json(out);
  } catch (err) {
    return send(res, err, "GET temp-creator");
  }
});

router.put("/:id/channels/:channelId/temp-creator", requireAuth, async (req, res) => {
  try {
    const row = await temp.setCreator({
      io: io(req),
      serverId: req.params.id,
      channelId: req.params.channelId,
      actorId: req.user.id,
      enabled: req.body?.enabled === true,
      config: req.body?.config || {},
      lang: requestLang(req, "tr"),
    });
    return res.json({ channel: pub(row) });
  } catch (err) {
    return send(res, err, "PUT temp-creator");
  }
});

router.post("/:id/temp-rooms", requireAuth, async (req, res) => {
  try {
    const creatorId = req.body?.creatorId ? canonId(String(req.body.creatorId)) : null;
    if (!creatorId) return res.status(400).json({ error: "creatorId_required", code: "BAD_REQUEST" });
    const { room, reused } = await temp.openRoom({ io: io(req), serverId: req.params.id, creatorId, userId: req.user.id });
    return res.status(reused ? 200 : 201).json({ channel: pub(room), reused });
  } catch (err) {
    return send(res, err, "POST temp-rooms");
  }
});

router.patch("/:id/temp-rooms/:roomId", requireAuth, async (req, res) => {
  try {
    const b = req.body || {};
    const row = await temp.updateRoom({
      io: io(req),
      serverId: req.params.id,
      roomId: req.params.roomId,
      actorId: req.user.id,
      patch: { name: b.name, userLimit: b.userLimit, locked: b.locked, hidden: b.hidden },
    });
    return res.json({ channel: pub(row) });
  } catch (err) {
    return send(res, err, "PATCH temp-room");
  }
});

// Which members an invite would accept (the room's invite list marks the others).
router.post("/:id/temp-rooms/:roomId/invitable", requireAuth, async (req, res) => {
  try {
    const userIds = Array.isArray(req.body?.userIds) ? req.body.userIds.map((id) => canonId(String(id))) : [];
    const out = await temp.invitable({ serverId: req.params.id, roomId: req.params.roomId, actorId: req.user.id, userIds });
    return res.json(out);
  } catch (err) {
    return send(res, err, "POST temp-room invitable");
  }
});

for (const action of ["kick", "transfer", "invite"]) {
  router.post(`/:id/temp-rooms/:roomId/${action}`, requireAuth, async (req, res) => {
    try {
      const targetId = targetOf(req);
      if (!targetId) return res.status(400).json({ error: "userId_required", code: "BAD_REQUEST" });
      const out = await temp[action]({ io: io(req), serverId: req.params.id, roomId: req.params.roomId, actorId: req.user.id, targetId });
      return res.json(out && out.id ? { channel: pub(out) } : { ok: true });
    } catch (err) {
      return send(res, err, `POST temp-room ${action}`);
    }
  });
}

router.delete("/:id/temp-rooms/:roomId", requireAuth, async (req, res) => {
  try {
    await temp.closeRoom({ io: io(req), serverId: req.params.id, roomId: req.params.roomId, actorId: req.user.id, reason: "closed" });
    return res.json({ ok: true });
  } catch (err) {
    return send(res, err, "DELETE temp-room");
  }
});

module.exports = router;
