"use strict";

/**
 * Message translation (owner pick draft A "Yerinde çeviri", docs/design/message-translate/).
 *
 *   GET  /api/translate/status   { enabled, ready, limits }  (button shown only when enabled)
 *   POST /api/translate/message  { kind: dm|group|server, peerId | groupId | serverId+channelId,
 *                                  messageId, target? }  -> { id, text, source, target, truncated, same }
 *
 * The client sends ids only; the text is read from the database with the history rules
 * (lib/messageScope.js: DM = accepted friend, group = member / removed until, channel =
 * VIEW_CHANNEL + READ_MESSAGE_HISTORY, another server's channel = 404). Target = the
 * reader's app language (body `target`, else Accept-Language), live languages only.
 * Refusals: 422 NOT_TRANSLATABLE, 429 TRANSLATE_RATE_LIMITED (+ retryAfter seconds),
 * 503 TRANSLATE_OFF / TRANSLATE_BUDGET / TRANSLATE_FAILED (breaker), 502 TRANSLATE_FAILED.
 */

const express = require("express");
const { requireAuth } = require("../middleware/auth");
const { recordFailure } = require("../lib/rateLimit");
const svc = require("../lib/messageTranslate");
const model = require("../lib/messageTranslate/model");

const router = express.Router();

const MESSAGES = {
  BAD_REQUEST: "Invalid request.",
  NOT_FOUND: "Message not found.",
  NOT_TRANSLATABLE: "This message cannot be translated.",
  TRANSLATE_RATE_LIMITED: "Too many translations. Wait a moment and try again.",
  TRANSLATE_OFF: "Translation is turned off right now.",
  TRANSLATE_BUDGET: "Translation is paused for today.",
  TRANSLATE_FAILED: "Could not translate this message.",
  SERVER_ERROR: "Could not translate this message.",
};

function ipLimited(req) {
  const ip = String(req.ip || req.socket?.remoteAddress || "unknown");
  return recordFailure(`translate-ip:${ip}`, { windowMs: 60_000, max: model.LIMITS.ipPerMinute });
}

function targetOf(req) {
  const fromBody = model.normTarget(req.body?.target);
  if (fromBody) return fromBody;
  const header = String(req.headers["accept-language"] || "").split(",")[0];
  return model.normTarget(header) || "en";
}

router.get("/status", requireAuth, (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json(svc.status());
});

router.post("/message", requireAuth, async (req, res) => {
  const ip = ipLimited(req);
  if (!ip.ok) {
    res.set("Retry-After", String(ip.retryAfterSec || 60));
    return res.status(429).json({ error: MESSAGES.TRANSLATE_RATE_LIMITED, code: "TRANSLATE_RATE_LIMITED", retryAfter: ip.retryAfterSec || 60 });
  }
  try {
    const out = await svc.translateMessage({ userId: req.user.id, body: req.body || {}, target: targetOf(req) });
    res.set("Cache-Control", "no-store");
    res.json(out);
  } catch (e) {
    const status = Number(e?.status) || 500;
    const code = MESSAGES[e?.code] ? e.code : "SERVER_ERROR";
    if (status >= 500 && code === "SERVER_ERROR") console.warn("[translate] failed:", e?.code || e?.message || "error");
    const body = { error: MESSAGES[code], code };
    if (e?.retryAfterSec) {
      body.retryAfter = e.retryAfterSec;
      res.set("Retry-After", String(e.retryAfterSec));
    }
    res.status(status).json(body);
  }
});

module.exports = router;
