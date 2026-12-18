"use strict";

/**
 * In-app stories (draft B, docs/design/in-app-stories/BUILD_SPEC.md), signed in, under
 * /api/stories:
 *   GET    /feed                 -> { ready, me: { stories }, people: [{ user, stories, latestAt, allSeen, muted }] }
 *   GET    /user/:userId         -> { ready, user, stories, muted } (self or a visible friend, else 404)
 *   POST   /                     multipart: file (photo / video) + meta = JSON { kind, body } -> 201 { ok, story }
 *   DELETE /:id                  own only, media removed at once
 *   POST   /:id/view             records a view (not for own; idempotent)
 *   POST   /:id/react            { reaction } (heart | fire | handsclapping | smileywink | sparkle | thumbsup)
 *   POST   /:id/reply            { text } 1..1000 -> a DM to the owner (403 replies_off)
 *   GET    /:id/viewers          own only -> { count, reactions, replies, viewers }
 *   GET    /:id/thumb            -> { url, kind, expiresAt } owner or the viewer who replied / reacted
 *   POST   /:id/stickers/:stickerId  { choice | value | text | join } answer a poll / slider / question /
 *                                voice invite (story editor draft A; not the owner) -> { ok, result, results }
 *   GET    /:id/stickers         -> { ready, owner, results } (viewer: totals + own answers; owner: people too)
 *   GET    /settings             -> { ready, hideFrom, replies, notifyReplies, notifyNew }
 *   PUT    /settings             same keys (any subset)
 *   PUT    /mutes/:userId, DELETE /mutes/:userId
 *
 * Errors: { ok: false, error: <code>, code: <code> } with codes not_ready (503), not_found (404),
 * bad_* (400), too_many (409), daily_limit (429), nothing_playing / streak_unavailable /
 * badge_unavailable (409), replies_off (403), too_large / too_complex (413), unsupported_media (415),
 * too_long (422), rate_limited (429), db_busy (503). Blocked media: 422 MEDIA_BLOCKED
 * (lib/mediaSafety sendBlocked).
 */

const express = require("express");
const multer = require("multer");
const { requireAuth } = require("../middleware/auth");
const { uploadConcurrencyGate } = require("../lib/uploadGuard");
const mediaSafety = require("../lib/mediaSafety");
const stories = require("../lib/stories");
const media = require("../lib/stories/media");
const M = require("../lib/stories/model");

const router = express.Router();
const uploadGate = uploadConcurrencyGate({ maxPerUser: 2 });

const upload = multer({
  storage: multer.memoryStorage(),
  // meta carries the editor layers (drawing included): the body is capped at 48 KB after
  // normalising (lib/stories/layers.js), the raw field at 64 KB.
  limits: { fileSize: M.LIMITS.videoBytes, files: 1, fields: 4, fieldSize: 64 * 1024, parts: 6 },
  fileFilter: (_req, file, cb) => {
    const mime = media.mimeOf(file.mimetype, file.originalname);
    if (media.kindOfMime(mime)) {
      file.mimetype = mime;
      return cb(null, true);
    }
    const e = new Error("unsupported_media");
    e.code = "unsupported_media";
    e.status = 415;
    cb(e);
  },
});

const limits = {
  read: M.createLimiter({ windowMs: 60_000, max: 240 }),
  create: M.createLimiter({ windowMs: 60_000, max: 10 }),
  view: M.createLimiter({ windowMs: 60_000, max: 600 }),
  react: M.createLimiter({ windowMs: 60_000, max: 60 }),
  reply: M.createLimiter({ windowMs: 60_000, max: 30 }),
  write: M.createLimiter({ windowMs: 60_000, max: 60 }),
};

function limited(name) {
  return (req, res, next) => {
    if (limits[name].hit(String(req.user?.id || req.ip))) {
      res.set("Retry-After", "30");
      return res.status(429).json({ ok: false, error: "rate_limited", code: "rate_limited" });
    }
    return next();
  };
}

function fail(res, e, label) {
  let status = Number(e?.status) || 500;
  let code = e?.code ? String(e.code) : "failed";
  if (code === "LIMIT_FILE_SIZE") {
    status = 413;
    code = "too_large";
  } else if (/^LIMIT_/.test(code)) {
    status = 400;
    code = "bad_upload";
  }
  if (code === "too_long") status = 422;
  if (status >= 500 && !["not_ready", "db_busy"].includes(code)) {
    console.error(`[stories] ${label} failed:`, e?.cause?.message || e?.message || e);
    code = status === 502 ? code : "failed";
  }
  if (code === "db_busy") res.set("Retry-After", "5");
  const body = { ok: false, error: code, code };
  if (e?.limit) body.limit = e.limit;
  return res.status(status).json(body);
}

const ioOf = (req) => req.app?.get?.("io") || null;

router.use(requireAuth);
router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

router.get("/feed", limited("read"), async (req, res) => {
  try {
    res.json(await stories.feed(req.user.id));
  } catch (e) {
    fail(res, e, "feed");
  }
});

router.get("/settings", limited("read"), async (req, res) => {
  try {
    res.json(await stories.getSettings(req.user.id));
  } catch (e) {
    fail(res, e, "settings");
  }
});

router.put("/settings", express.json({ limit: "32kb" }), limited("write"), async (req, res) => {
  try {
    res.json({ ok: true, ...(await stories.saveSettings(req.user.id, req.body)) });
  } catch (e) {
    fail(res, e, "save settings");
  }
});

router.put("/mutes/:userId", limited("write"), async (req, res) => {
  try {
    res.json(await stories.setMute(req.user.id, String(req.params.userId), true));
  } catch (e) {
    fail(res, e, "mute");
  }
});

router.delete("/mutes/:userId", limited("write"), async (req, res) => {
  try {
    res.json(await stories.setMute(req.user.id, String(req.params.userId), false));
  } catch (e) {
    fail(res, e, "unmute");
  }
});

router.get("/user/:userId", limited("read"), async (req, res) => {
  try {
    res.json(await stories.userStories(req.user.id, String(req.params.userId)));
  } catch (e) {
    fail(res, e, "user stories");
  }
});

function parseUpload(req, res) {
  return new Promise((resolve) => {
    upload.single("file")(req, res, (err) => resolve(err || null));
  });
}

router.post("/", limited("create"), uploadGate, async (req, res) => {
  const err = await parseUpload(req, res);
  if (err) return fail(res, err, "upload");
  let meta;
  try {
    meta = typeof req.body?.meta === "string" ? JSON.parse(req.body.meta) : req.body?.meta;
  } catch {
    meta = null;
  }
  if (!meta || typeof meta !== "object") return res.status(400).json({ ok: false, error: "bad_meta", code: "bad_meta" });
  const file = req.file || null;
  try {
    const plan = await stories.prepare(req.user.id, meta, { hasFile: Boolean(file), fileKind: file ? media.kindOfMime(file.mimetype) : null });
    let processed = null;
    let scan = null;
    if (file) {
      processed = plan.kind === "photo" ? await media.processPhoto(file.buffer, file.mimetype) : await media.processVideo(file.buffer, file.mimetype);
      // Medya guvenligi: the file that will be stored is checked before it is stored.
      scan = await mediaSafety.screen(processed.buffer, { mime: processed.mimeType, userId: req.user.id, purpose: "story" });
      if (scan.status === "block") return mediaSafety.sendBlocked(res);
    }
    const out = await stories.commit(req.user.id, plan, processed);
    if (scan && out.paths.media) mediaSafety.noteStored(scan, { bucket: "media-private", path: out.paths.media });
    return res.status(201).json({ ok: true, story: out.story });
  } catch (e) {
    return fail(res, e, "create");
  }
});

router.delete("/:id", limited("write"), async (req, res) => {
  try {
    res.json(await stories.remove(req.user.id, String(req.params.id)));
  } catch (e) {
    fail(res, e, "delete");
  }
});

router.post("/:id/view", limited("view"), async (req, res) => {
  try {
    res.json(await stories.view(req.user.id, String(req.params.id)));
  } catch (e) {
    fail(res, e, "view");
  }
});

router.post("/:id/react", express.json({ limit: "4kb" }), limited("react"), async (req, res) => {
  try {
    res.json(await stories.react(req.user.id, String(req.params.id), req.body?.reaction, { io: ioOf(req) }));
  } catch (e) {
    fail(res, e, "react");
  }
});

router.post("/:id/reply", express.json({ limit: "16kb" }), limited("reply"), async (req, res) => {
  try {
    res.json(await stories.reply(req.user.id, String(req.params.id), req.body?.text, { io: ioOf(req) }));
  } catch (e) {
    fail(res, e, "reply");
  }
});

router.get("/:id/viewers", limited("read"), async (req, res) => {
  try {
    res.json(await stories.viewers(req.user.id, String(req.params.id)));
  } catch (e) {
    fail(res, e, "viewers");
  }
});

router.get("/:id/thumb", limited("read"), async (req, res) => {
  try {
    res.json(await stories.thumb(req.user.id, String(req.params.id)));
  } catch (e) {
    fail(res, e, "thumb");
  }
});

router.get("/:id/stickers", limited("read"), async (req, res) => {
  try {
    res.json(await stories.stickerResults(req.user.id, String(req.params.id)));
  } catch (e) {
    fail(res, e, "sticker results");
  }
});

router.post("/:id/stickers/:stickerId", express.json({ limit: "4kb" }), limited("react"), async (req, res) => {
  try {
    res.json(await stories.respond(req.user.id, String(req.params.id), String(req.params.stickerId), req.body || {}));
  } catch (e) {
    fail(res, e, "sticker answer");
  }
});

router.delete("/:id/stickers/:stickerId", limited("react"), async (req, res) => {
  try {
    res.json(await stories.unrespond(req.user.id, String(req.params.id), String(req.params.stickerId)));
  } catch (e) {
    fail(res, e, "sticker answer undo");
  }
});

/** Tests: forget the per-user request counts. */
router.__resetLimitsForTests = () => {
  for (const l of Object.values(limits)) l.clear();
};

module.exports = router;
