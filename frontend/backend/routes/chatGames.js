"use strict";

/**
 * Chat games (Sohbet içi mini oyunlar, draft A "Sohbet kartı"), signed in, under /api/chat-games:
 *   GET  /status                        -> { ready }
 *   GET  /messages?ids=a,b              -> { ready, games: [game] } cards of a chat page (only
 *                                          games the caller may see; another chat's ids drop out)
 *   GET  /games?ids=a,b                 -> { ready, games } by game id (chat list previews)
 *   GET  /open?scope=dm&peerId=         -> { ready, game | null } (also groupId / serverId+channelId)
 *   GET  /score/:peerId                 -> { ready, total, byKind, recent } (header chip, score card)
 *   GET  /:id                           -> { game } (404 when not visible)
 *   POST /start                         { scope, kind, peerId | groupId | serverId+channelId,
 *                                         opponentId? | opponentUsername?, lang? } -> 201 { game }
 *   POST /:id/accept | decline | cancel | join | leave | begin | forfeit   -> { game }
 *   POST /:id/move                      { cell } (xox) | { col } (c4) | { word } | { pick } (quiz)
 *   POST /:id/rematch                   -> 201 { game } (a new card in the same chat)
 *
 * Errors: { ok: false, error: <code>, code: <code> }: not_ready / db_busy (503), NOT_FOUND (404:
 * a chat or game the caller cannot see, another server's channel), NOT_FRIENDS / BANNED /
 * TIMED_OUT / MISSING_PERMISSION / ANNOUNCEMENT_READ_ONLY / RULES_REQUIRED / CHAT_FROZEN /
 * DMS_DISABLED (403), GAME_OPEN (409, gameId), game rule codes (409: NOT_YOUR_TURN, CELL_TAKEN,
 * GAME_OVER, ...), RATE_LIMITED / SLOWMODE (429, retryAfterSeconds). A refused move also carries the current `game` so the card can resync.
 * Points only: no credits, DesCoin, stakes or prizes.
 */

const express = require("express");
const { requireAuth } = require("../middleware/auth");
const games = require("../lib/chatGames");

const router = express.Router();
router.use(requireAuth);

function io() {
  return require("../lib/reengage/io").getIo();
}

function fail(res, e, label) {
  const status = Number(e?.status) || 500;
  const code = e?.code ? String(e.code) : "failed";
  if (status >= 500 && code !== "not_ready" && code !== "db_busy") console.warn(`[chatGames] ${label}:`, e?.message || e);
  if (status === 503) res.set("Retry-After", "30");
  const body = { ok: false, error: code, code };
  if (code === "RULES_REQUIRED" && e?.errorKey) body.errorKey = e.errorKey;
  if (e?.gameId) body.gameId = e.gameId;
  if (e?.retryAfterSeconds) {
    body.retryAfterSeconds = e.retryAfterSeconds;
    res.set("Retry-After", String(e.retryAfterSeconds));
  }
  if (e?.game) body.game = e.game;
  return res.status(status).json(body);
}

function me(req) {
  return { id: String(req.user?.id || ""), username: req.user?.username || null };
}

router.get("/status", async (_req, res) => {
  try {
    res.json(await games.status());
  } catch (e) {
    fail(res, e, "status");
  }
});

router.get("/messages", async (req, res) => {
  try {
    const ids = String(req.query.ids || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    res.set("Cache-Control", "no-store");
    res.json(await games.forMessages(io(), me(req), ids));
  } catch (e) {
    fail(res, e, "messages");
  }
});

router.get("/games", async (req, res) => {
  try {
    const ids = String(req.query.ids || "")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    res.set("Cache-Control", "no-store");
    res.json(await games.forGames(io(), me(req), ids));
  } catch (e) {
    fail(res, e, "games");
  }
});

router.get("/open", async (req, res) => {
  try {
    const q = req.query || {};
    res.json(await games.openFor(io(), me(req), { scope: q.scope, peerId: q.peerId, groupId: q.groupId, serverId: q.serverId, channelId: q.channelId }));
  } catch (e) {
    fail(res, e, "open");
  }
});

router.get("/score/:peerId", async (req, res) => {
  try {
    res.set("Cache-Control", "no-store");
    res.json(await games.scoreWith(me(req), req.params.peerId));
  } catch (e) {
    fail(res, e, "score");
  }
});

router.post("/start", async (req, res) => {
  try {
    const b = req.body || {};
    const game = await games.start(io(), me(req), {
      scope: b.scope,
      kind: b.kind,
      peerId: b.peerId,
      groupId: b.groupId,
      serverId: b.serverId,
      channelId: b.channelId,
      opponentId: b.opponentId || null,
      opponentUsername: typeof b.opponentUsername === "string" ? b.opponentUsername.slice(0, 40) : null,
      lang: b.lang,
    });
    res.status(201).json({ ok: true, game });
  } catch (e) {
    fail(res, e, "start");
  }
});

router.get("/:id", async (req, res) => {
  try {
    res.set("Cache-Control", "no-store");
    res.json({ ok: true, game: await games.getOne(io(), me(req), req.params.id) });
  } catch (e) {
    fail(res, e, "get");
  }
});

router.post("/:id/rematch", async (req, res) => {
  try {
    const game = await games.rematch(io(), me(req), req.params.id, { lang: req.body?.lang });
    res.status(201).json({ ok: true, game });
  } catch (e) {
    fail(res, e, "rematch");
  }
});

function movePayload(body = {}) {
  const out = {};
  if (Number.isInteger(body.cell)) out.cell = body.cell;
  if (Number.isInteger(body.col)) out.col = body.col;
  if (typeof body.word === "string") out.word = body.word.slice(0, 64);
  if (Number.isInteger(body.pick)) out.pick = body.pick;
  return out;
}

for (const op of ["accept", "decline", "cancel", "join", "leave", "begin", "move", "forfeit"]) {
  router.post(`/:id/${op}`, async (req, res) => {
    try {
      const game = await games.act(io(), me(req), req.params.id, op, op === "move" ? movePayload(req.body) : {});
      res.json({ ok: true, game });
    } catch (e) {
      fail(res, e, op);
    }
  });
}

module.exports = router;
