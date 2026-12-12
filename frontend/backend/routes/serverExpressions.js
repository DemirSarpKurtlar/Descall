"use strict";

/**
 * Server emoji and stickers (Descall+ level slots, docs/design/server-emoji/, owner pick draft C).
 *
 *   GET    /servers/:id/emojis                       members: { ready, emojis, limits (+ ladder) }
 *   POST   /servers/:id/emojis                       multipart file (+ name): MANAGE_EMOJIS_AND_STICKERS
 *   POST   /servers/:id/emojis/from-message          { channelId, messageId, name, requestMessageId? }
 *   PATCH  /servers/:id/emojis/:itemId               { name }
 *   DELETE /servers/:id/emojis/:itemId               moves it to the 7-day archive
 *   GET    /servers/:id/emojis/archive               managers: what can still be restored
 *   POST   /servers/:id/emojis/archive/:itemId/restore
 *   ...and the same under /servers/:id/stickers (stickers also take a description).
 *   GET    /servers/:id/emojis/requests              #emoji-istekleri: pending requests with votes
 *   POST   /servers/:id/emojis/requests/:messageId/dismiss
 *   GET    /servers/expressions/mine                 picker: other servers' emoji (usable with Descall+)
 *   GET    /servers/expressions/favorites            pinned emoji / starred stickers of the account
 *   PUT    /servers/expressions/favorites            { kind, id, on }
 *   GET    /servers/expressions/:kind/:itemId/image  public 302 to the image (DMs, other servers)
 *
 * Server scope (AGENTS.md 2.11.15): every item id is loaded with server_id = :id, a channel or
 * message id with server_id = :id (+ channel), so an id of another server is 404 and nothing is
 * touched. Uploads are PNG / GIF / WebP by their bytes, emoji <= 256 KB, sticker <= 512 KB,
 * resized on the server (lib/serverExpressions/image.js). Slots follow the server's Descall+ level
 * (lib/serverExpressions/model.js slotLimits). Every change writes server_audit_logs and emits
 * server:emojis:updated to the server room (members only).
 * Before the migrations: lists answer ready:false and writes 503 not_ready; before the extras
 * migration (20261206i) delete is a hard delete, archive / favourites / requests read empty.
 */

const crypto = require("crypto");
const mediaSafety = require("../lib/mediaSafety");
const express = require("express");
const multer = require("multer");
const supabase = require("../db/supabase");
const { requireAuth } = require("../middleware/auth");
const {
  Permissions,
  hasPermission,
  resolveMemberPermissions,
  resolveChannelPermissions,
  isTimeoutRestricted,
} = require("../lib/serverPermissions");
const { canonId } = require("../lib/serverMemberState");
const { acquireCapLock } = require("../lib/capLock");
const { apiError } = require("../lib/apiError");
const model = require("../lib/serverExpressions/model");
const extras = require("../lib/serverExpressions/extras");
const store = require("../lib/serverExpressions/store");
const extrasStore = require("../lib/serverExpressions/extrasStore");
const { processUpload, ImageError } = require("../lib/serverExpressions/image");

const router = express.Router();

for (const name of ["id", "itemId", "messageId"]) {
  router.param(name, (req, _res, next, value) => {
    req.params[name] = canonId(value);
    next();
  });
}

const upload = multer({
  storage: multer.memoryStorage(),
  // Browsers send the file name as UTF-8 ("Gülen Yüz.png" names the emoji Gulen_Yuz).
  defParamCharset: "utf8",
  limits: { fileSize: model.MAX_BYTES.sticker, files: 1, fields: 6, fieldSize: 4096 },
});

const WRITE_LIMIT = { windowMs: 10 * 60 * 1000, max: 60 };
const FAVORITE_LIMIT = { windowMs: 60 * 1000, max: 60 };
const NOT_MEMBER = "You are not a member of this server.";
const AUDIT = {
  emoji: { create: "EMOJI_CREATE", update: "EMOJI_UPDATE", delete: "EMOJI_DELETE", restore: "EMOJI_RESTORE" },
  sticker: { create: "STICKER_CREATE", update: "STICKER_UPDATE", delete: "STICKER_DELETE", restore: "STICKER_RESTORE" },
};

function fail(res, status, code, extra = {}) {
  return res.status(status).json({ error: code, code, ...extra });
}

function handleError(res, err, where) {
  if (err instanceof ImageError) return fail(res, err.status, err.code);
  if (store.isMissingTable(err)) return fail(res, 503, "not_ready");
  if (err?.status && err.status < 500) return res.status(err.status).json({ error: err.message, code: err.code || null });
  console.error(`[SERVER_EXPRESSIONS] ${where} error:`, err?.message || err);
  return fail(res, 500, "server_error");
}

async function writeAudit({ serverId, actorId, action, targetId, changes }) {
  const { error } = await supabase.from("server_audit_logs").insert({
    server_id: serverId,
    actor_id: actorId || null,
    action,
    target_type: action.startsWith("STICKER_") ? "sticker" : "emoji",
    target_id: targetId ? String(targetId) : null,
    changes: changes || null,
    reason: null,
  });
  if (error) console.warn("[SERVER_EXPRESSIONS] audit insert failed:", error.message);
}

/** Member of :id (403 otherwise). Sets req.exprResolved. */
async function requireMember(req, res, next) {
  try {
    const resolved = await resolveMemberPermissions(supabase, req.params.id, req.user.id);
    if (!resolved.isMember) return res.status(403).json(apiError(NOT_MEMBER, null, { code: "NOT_MEMBER" }));
    req.exprResolved = resolved;
    return next();
  } catch (err) {
    return handleError(res, err, "member check");
  }
}

/** MANAGE_EMOJIS_AND_STICKERS (owner / ADMINISTRATOR included), not timed out, rate limited. */
function requireManager(req, res, next) {
  const resolved = req.exprResolved;
  if (!hasPermission(resolved?.bits || 0n, Permissions.MANAGE_EMOJIS_AND_STICKERS)) {
    return fail(res, 403, "MISSING_PERMISSION");
  }
  if (isTimeoutRestricted(resolved)) return fail(res, 403, "TIMED_OUT", { until: resolved.timeoutUntil || null });
  const { recordFailure, rejectIfLimited } = require("../lib/rateLimit");
  if (rejectIfLimited(res, [recordFailure(`server-expr-write:${req.user.id}`, WRITE_LIMIT)])) return undefined;
  return next();
}

/** Managers only, without spending a write (reads of the archive). */
function requireManagerRead(req, res, next) {
  if (!hasPermission(req.exprResolved?.bits || 0n, Permissions.MANAGE_EMOJIS_AND_STICKERS)) return fail(res, 403, "MISSING_PERMISSION");
  return next();
}

function receiveFile(req, res, next) {
  upload.single("file")(req, res, (err) => {
    if (!err) return next();
    if (err.code === "LIMIT_FILE_SIZE") return fail(res, 413, "too_large", { maxBytes: model.MAX_BYTES[req.exprKind] });
    return fail(res, 400, "upload_failed");
  });
}

function canManage(resolved) {
  return hasPermission(resolved?.bits || 0n, Permissions.MANAGE_EMOJIS_AND_STICKERS);
}

function limitsPayload(limits, kind, used, manage) {
  const ladder = extras.ladderSteps({ levels: limits.levels || [], boostCount: limits.boostCount });
  return {
    level: limits.level,
    boostCount: limits.boostCount,
    slots: model.slotsFor(kind, limits),
    used,
    emojiSlots: limits.emojiSlots,
    stickerSlots: limits.stickerSlots,
    stickersUnlocked: limits.stickers,
    canManage: manage,
    ladder: ladder.map((s) => ({ level: s.level, boosts: s.boosts, emojiSlots: s.emojiSlots, stickerSlots: s.stickerSlots, reached: s.reached, current: s.current })),
  };
}

/** VIEW_CHANNEL + READ_MESSAGE_HISTORY on a channel of :id (a channel of another server = 0 bits). */
async function canReadChannel(serverId, userId, channelId) {
  if (!model.isUuid(channelId)) return false;
  const resolved = await resolveChannelPermissions(supabase, serverId, userId, String(channelId).toLowerCase());
  if (!resolved?.isMember || resolved.channelMissing) return false;
  return hasPermission(resolved.bits, Permissions.VIEW_CHANNEL) && hasPermission(resolved.bits, Permissions.READ_MESSAGE_HISTORY);
}

/**
 * Create one emoji / sticker from image bytes (upload, chat image, request). Answers the
 * response itself; returns the created row on success, else null.
 */
async function createFromBuffer(req, res, { kind, serverId, buffer, rawName, description = null, auditExtra = null }) {
  let release = null;
  let storedPath = null;
  try {
    if (!model.isValidName(rawName)) {
      fail(res, 400, "invalid_name");
      return null;
    }
    release = await acquireCapLock(`server-expr:${kind}:${serverId}`);
    const [{ ready, rows }, limits] = await Promise.all([store.listRows(kind, serverId), store.limitsForServer(serverId)]);
    if (!ready) {
      fail(res, 503, "not_ready");
      return null;
    }
    if (kind === "sticker" && !limits.stickers) {
      fail(res, 403, "stickers_locked", { level: limits.level });
      return null;
    }
    const slots = model.slotsFor(kind, limits);
    if (rows.length >= slots) {
      fail(res, 409, "slots_full", { used: rows.length, slots, level: limits.level });
      return null;
    }
    if (rows.some((r) => model.nameKey(r.name) === model.nameKey(rawName))) {
      fail(res, 409, "name_taken");
      return null;
    }

    const img = await processUpload(buffer, kind);
    // Medya güvenliği: the re-encoded image is checked before it is stored (lib/mediaSafety).
    const scan = await mediaSafety.screen(img.buffer, { mime: img.mime, userId: req.user.id, purpose: kind === "sticker" ? "server_sticker" : "server_emoji" });
    if (scan.status === "block") {
      mediaSafety.sendBlocked(res);
      return null;
    }
    const id = crypto.randomUUID();
    storedPath = store.storagePathFor(serverId, kind, id, img.ext);
    await store.uploadObject(storedPath, img.buffer, img.mime);
    mediaSafety.noteStored(scan, { bucket: mediaSafety.PUBLIC_BUCKET, path: storedPath });

    const insert = {
      id,
      server_id: serverId,
      name: rawName,
      storage_path: storedPath,
      animated: img.animated,
      created_by: req.user.id,
      ...(kind === "sticker" ? { description } : {}),
    };
    const { data: row, error } = await supabase.from(store.TABLE[kind]).insert(insert).select(store.COLS[kind]).single();
    if (error) {
      await store.removeObjects([storedPath]);
      storedPath = null;
      if (error.code === "23505") {
        fail(res, 409, "name_taken");
        return null;
      }
      throw error;
    }
    // Cross-instance backstop for the count-then-insert cap (acquireCapLock is per process).
    const after = await store.countRows(kind, serverId);
    if (after > slots) {
      await supabase.from(store.TABLE[kind]).delete().eq("id", id).eq("server_id", serverId);
      await store.removeObjects([storedPath]);
      storedPath = null;
      fail(res, 409, "slots_full", { used: after - 1, slots, level: limits.level });
      return null;
    }
    storedPath = null;

    await writeAudit({
      serverId,
      actorId: req.user.id,
      action: AUDIT[kind].create,
      targetId: id,
      changes: { name: row.name, animated: Boolean(row.animated), ...(auditExtra || {}) },
    });
    const people = await store.usersById([req.user.id]);
    const item = { ...store.publicItem(kind, row, { withCreator: true, people }), useCount: 0 };
    store.emitUpdated(req.app?.get?.("io"), serverId, { kind, action: "create", item: store.publicItem(kind, row) });
    res.status(201).json({ [kind]: item, limits: limitsPayload(limits, kind, rows.length + 1, true) });
    return row;
  } catch (err) {
    if (storedPath) await store.removeObjects([storedPath]);
    handleError(res, err, `create ${kind}`);
    return null;
  } finally {
    if (release) release();
  }
}

/* ------------------------------------------------------------------ account-wide */

router.get("/expressions/mine", requireAuth, async (req, res) => {
  try {
    const exceptServerId = model.isUuid(req.query.except) ? String(req.query.except).toLowerCase() : null;
    const [{ ready, servers }, plus] = await Promise.all([
      extrasStore.expressionsOfMember(req.user.id, { exceptServerId }),
      extrasStore.isPlus(req.user.id),
    ]);
    res.set("Cache-Control", "private, no-store");
    return res.json({ ready, plus, servers });
  } catch (err) {
    return handleError(res, err, "GET expressions/mine");
  }
});

router.get("/expressions/favorites", requireAuth, async (req, res) => {
  try {
    const { ready, items } = await extrasStore.listFavorites(req.user.id);
    res.set("Cache-Control", "private, no-store");
    return res.json({ ready, items, max: extras.FAVORITES_MAX });
  } catch (err) {
    return handleError(res, err, "GET favorites");
  }
});

router.put("/expressions/favorites", requireAuth, async (req, res) => {
  try {
    const fav = extras.cleanFavorite(req.body);
    if (!fav) return fail(res, 400, "invalid");
    const { recordFailure, rejectIfLimited } = require("../lib/rateLimit");
    if (rejectIfLimited(res, [recordFailure(`server-expr-fav:${req.user.id}`, FAVORITE_LIMIT)])) return undefined;
    const on = req.body?.on !== false;
    const out = await extrasStore.setFavorite(req.user.id, fav, on);
    if (!out.ready) return fail(res, 503, "not_ready");
    if (out.notFound) return fail(res, 404, "not_found");
    if (out.full) return fail(res, 409, "favorites_full", { max: extras.FAVORITES_MAX });
    return res.json({ ok: true, kind: fav.kind, id: fav.id, on, serverId: out.serverId || null });
  } catch (err) {
    return handleError(res, err, "PUT favorites");
  }
});

/** Public image of one expression (ids are random uuids; the images are public objects). */
router.get("/expressions/:kind/:itemId/image", async (req, res) => {
  try {
    const kind = req.params.kind === "sticker" ? "sticker" : req.params.kind === "emoji" ? "emoji" : null;
    if (!kind) return fail(res, 404, "not_found");
    const hit = await extrasStore.imageOf(kind, req.params.itemId);
    if (!hit?.url) {
      res.set("Cache-Control", "public, max-age=300");
      return fail(res, 404, "not_found");
    }
    res.set("Cache-Control", "public, max-age=3600");
    return res.redirect(302, hit.url);
  } catch (err) {
    return handleError(res, err, "GET image");
  }
});

/* ------------------------------------------------------------------ requests */

router.get("/:id/emojis/requests", requireAuth, requireMember, async (req, res) => {
  try {
    const serverId = req.params.id;
    const channel = await extrasStore.findRequestChannel(serverId);
    res.set("Cache-Control", "private, no-store");
    if (!channel) return res.json({ ready: true, channel: null, items: [] });
    if (!(await canReadChannel(serverId, req.user.id, channel.id))) return res.json({ ready: true, channel: null, items: [] });
    const [em, st] = await Promise.all([store.listRows("emoji", serverId), store.listRows("sticker", serverId)]);
    const names = new Set([...em.rows, ...st.rows].map((r) => model.nameKey(r.name)));
    const { ready, items } = await extrasStore.listRequests(serverId, channel.id, names);
    return res.json({ ready, channel, items, canManage: canManage(req.exprResolved) });
  } catch (err) {
    return handleError(res, err, "GET requests");
  }
});

router.post("/:id/emojis/requests/:messageId/dismiss", requireAuth, requireMember, requireManager, async (req, res) => {
  try {
    const serverId = req.params.id;
    const channel = await extrasStore.findRequestChannel(serverId);
    if (!channel || !(await canReadChannel(serverId, req.user.id, channel.id))) return fail(res, 404, "not_found");
    const { data: msg, error } = await supabase
      .from("server_messages")
      .select("id")
      .eq("id", req.params.messageId)
      .eq("channel_id", channel.id)
      .eq("server_id", serverId)
      .maybeSingle();
    if (error) throw error;
    if (!msg) return fail(res, 404, "not_found");
    const out = await extrasStore.decideRequest(serverId, msg.id, { state: "dismissed", actorId: req.user.id });
    if (!out.ready) return fail(res, 503, "not_ready");
    return res.json({ ok: true, messageId: msg.id });
  } catch (err) {
    return handleError(res, err, "POST request dismiss");
  }
});

/* ------------------------------------------------------------------ per kind */

function mount(kind) {
  const base = kind === "sticker" ? "stickers" : "emojis";
  const listKey = base;
  const setKind = (req, _res, next) => {
    req.exprKind = kind;
    next();
  };

  router.get(`/:id/${base}`, requireAuth, setKind, requireMember, async (req, res) => {
    try {
      const serverId = req.params.id;
      const manage = canManage(req.exprResolved);
      const [{ ready, rows }, limits] = await Promise.all([store.listRows(kind, serverId), store.limitsForServer(serverId)]);
      const [people, usage] = await Promise.all([
        manage ? store.usersById(rows.map((r) => r.created_by)) : null,
        manage && ready ? extrasStore.usageFor(kind, serverId, rows.map((r) => r.id)) : new Map(),
      ]);
      // Expired archive rows of this server go here (at most once per 10 min per server).
      if (ready) extrasStore.purgeExpired({ serverId }).catch(() => {});
      res.set("Cache-Control", "private, no-store");
      return res.json({
        ready,
        [listKey]: rows.map((r) => {
          const item = store.publicItem(kind, r, { withCreator: manage, people });
          if (manage) item.useCount = usage.get(String(r.id).toLowerCase()) || 0;
          return item;
        }),
        limits: limitsPayload(limits, kind, rows.length, manage),
      });
    } catch (err) {
      return handleError(res, err, `GET ${base}`);
    }
  });

  router.post(`/:id/${base}`, requireAuth, setKind, requireMember, requireManager, receiveFile, async (req, res) => {
    if (!req.file?.buffer?.length) return fail(res, 400, "no_file");
    if (req.file.size > model.MAX_BYTES[kind]) return fail(res, 413, "too_large", { maxBytes: model.MAX_BYTES[kind] });
    const rawName = typeof req.body?.name === "string" && req.body.name.trim() ? req.body.name.trim() : model.suggestName(req.file.originalname);
    const description = kind === "sticker" ? model.cleanDescription(req.body?.description) : null;
    await createFromBuffer(req, res, { kind, serverId: req.params.id, buffer: req.file.buffer, rawName, description });
    return undefined;
  });

  /**
   * Drop to create: an image already sent in a channel of THIS server. The caller must be able
   * to read that channel (VIEW_CHANNEL + READ_MESSAGE_HISTORY); a message of another server or
   * channel is 404. With requestMessageId the #emoji-istekleri request is marked as added.
   */
  router.post(`/:id/${base}/from-message`, requireAuth, setKind, requireMember, requireManager, async (req, res) => {
    const serverId = req.params.id;
    try {
      const channelId = typeof req.body?.channelId === "string" ? req.body.channelId.toLowerCase() : "";
      const messageId = typeof req.body?.messageId === "string" ? req.body.messageId.toLowerCase() : "";
      if (!model.isUuid(channelId) || !model.isUuid(messageId)) return fail(res, 400, "invalid");
      if (!(await canReadChannel(serverId, req.user.id, channelId))) return fail(res, 404, "not_found");
      const got = await extrasStore.imageOfMessage(serverId, channelId, messageId);
      if (got.reason === "not_found") return fail(res, 404, "not_found");
      if (got.reason) return fail(res, 400, got.reason);
      if (got.buffer.length > model.MAX_BYTES[kind]) return fail(res, 413, "too_large", { maxBytes: model.MAX_BYTES[kind] });
      const rawName = typeof req.body?.name === "string" ? req.body.name.trim() : "";
      const description = kind === "sticker" ? model.cleanDescription(req.body?.description) : null;
      const fromRequest = req.body?.fromRequest === true;
      const row = await createFromBuffer(req, res, {
        kind,
        serverId,
        buffer: got.buffer,
        rawName,
        description,
        auditExtra: { fromMessage: messageId, ...(fromRequest ? { fromRequest: true } : {}) },
      });
      if (row && fromRequest) {
        await extrasStore.decideRequest(serverId, messageId, { state: "added", kind, itemId: row.id, actorId: req.user.id }).catch(() => {});
      }
      return undefined;
    } catch (err) {
      return handleError(res, err, `POST ${base}/from-message`);
    }
  });

  router.get(`/:id/${base}/archive`, requireAuth, setKind, requireMember, requireManagerRead, async (req, res) => {
    try {
      const { ready, rows } = await extrasStore.listArchive(kind, req.params.id);
      res.set("Cache-Control", "private, no-store");
      const now = Date.now();
      return res.json({ ready, items: rows.map((r) => extrasStore.publicArchived(r, now)), days: extras.ARCHIVE_DAYS });
    } catch (err) {
      return handleError(res, err, `GET ${base}/archive`);
    }
  });

  router.post(`/:id/${base}/archive/:itemId/restore`, requireAuth, setKind, requireMember, requireManager, async (req, res) => {
    const serverId = req.params.id;
    let release = null;
    try {
      const { ready, row } = await extrasStore.getArchived(kind, serverId, req.params.itemId);
      if (!ready) return fail(res, 503, "not_ready");
      if (!row || !extras.isRestorable(row)) return fail(res, 404, "not_found");
      release = await acquireCapLock(`server-expr:${kind}:${serverId}`);
      const [{ ready: live, rows }, limits] = await Promise.all([store.listRows(kind, serverId), store.limitsForServer(serverId)]);
      if (!live) return fail(res, 503, "not_ready");
      if (kind === "sticker" && !limits.stickers) return fail(res, 403, "stickers_locked", { level: limits.level });
      const slots = model.slotsFor(kind, limits);
      if (rows.length >= slots) return fail(res, 409, "slots_full", { used: rows.length, slots, level: limits.level });
      if (rows.some((r) => model.nameKey(r.name) === model.nameKey(row.name))) return fail(res, 409, "name_taken");
      let restored;
      try {
        restored = await extrasStore.restoreRow(kind, row);
      } catch (err) {
        if (err?.code === "23505") return fail(res, 409, "name_taken");
        throw err;
      }
      await writeAudit({ serverId, actorId: req.user.id, action: AUDIT[kind].restore, targetId: row.id, changes: { name: row.name } });
      store.emitUpdated(req.app?.get?.("io"), serverId, { kind, action: "create", item: store.publicItem(kind, restored) });
      const people = await store.usersById([restored.created_by]);
      return res.json({
        [kind]: { ...store.publicItem(kind, restored, { withCreator: true, people }), useCount: Number(row.use_count) || 0 },
        limits: limitsPayload(limits, kind, rows.length + 1, true),
      });
    } catch (err) {
      return handleError(res, err, `POST ${base}/restore`);
    } finally {
      if (release) release();
    }
  });

  router.patch(`/:id/${base}/:itemId`, requireAuth, setKind, requireMember, requireManager, async (req, res) => {
    const serverId = req.params.id;
    try {
      const { ready, row } = await store.getRow(kind, serverId, req.params.itemId);
      if (!ready) return fail(res, 503, "not_ready");
      if (!row) return fail(res, 404, "not_found");
      const patch = {};
      const previousName = row.name;
      if (req.body?.name !== undefined) {
        const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
        if (!model.isValidName(name)) return fail(res, 400, "invalid_name");
        if (name !== row.name) patch.name = name;
      }
      if (kind === "sticker" && req.body?.description !== undefined) {
        const description = model.cleanDescription(req.body.description);
        if (description !== (row.description || null)) patch.description = description;
      }
      if (!Object.keys(patch).length) {
        return res.json({ [kind]: store.publicItem(kind, row, { withCreator: true, people: await store.usersById([row.created_by]) }) });
      }
      if (patch.name && model.nameKey(patch.name) !== model.nameKey(row.name)) {
        const { rows } = await store.listRows(kind, serverId);
        if (rows.some((r) => r.id !== row.id && model.nameKey(r.name) === model.nameKey(patch.name))) return fail(res, 409, "name_taken");
      }
      const { data: updated, error } = await supabase
        .from(store.TABLE[kind])
        .update(patch)
        .eq("id", row.id)
        .eq("server_id", serverId)
        .select(store.COLS[kind])
        .maybeSingle();
      if (error) {
        if (error.code === "23505") return fail(res, 409, "name_taken");
        throw error;
      }
      if (!updated) return fail(res, 404, "not_found");
      await writeAudit({
        serverId,
        actorId: req.user.id,
        action: AUDIT[kind].update,
        targetId: row.id,
        changes: { name: updated.name, ...(patch.name ? { previousName } : {}), ...(patch.description !== undefined ? { description: patch.description } : {}) },
      });
      store.emitUpdated(req.app?.get?.("io"), serverId, { kind, action: "update", item: store.publicItem(kind, updated) });
      return res.json({ [kind]: store.publicItem(kind, updated, { withCreator: true, people: await store.usersById([updated.created_by]) }) });
    } catch (err) {
      return handleError(res, err, `PATCH ${base}`);
    }
  });

  /** Delete = archive for ARCHIVE_DAYS (image kept, "Geri al" restores it); before the extras migration a hard delete. */
  router.delete(`/:id/${base}/:itemId`, requireAuth, setKind, requireMember, requireManager, async (req, res) => {
    const serverId = req.params.id;
    try {
      const { ready, row } = await store.getRow(kind, serverId, req.params.itemId);
      if (!ready) return fail(res, 503, "not_ready");
      if (!row) return fail(res, 404, "not_found");
      const { archived } = await extrasStore.archiveRow(kind, row, req.user.id);
      if (!archived) {
        const { error } = await supabase.from(store.TABLE[kind]).delete().eq("id", row.id).eq("server_id", serverId);
        if (error) throw error;
        await store.removeObjects([row.storage_path]);
      }
      await writeAudit({
        serverId,
        actorId: req.user.id,
        action: AUDIT[kind].delete,
        targetId: row.id,
        changes: { name: row.name, ...(archived ? { archived: true } : {}) },
      });
      store.emitUpdated(req.app?.get?.("io"), serverId, { kind, action: "delete", id: row.id });
      const purgeAfter = archived ? new Date(Date.now() + extras.ARCHIVE_MS).toISOString() : null;
      return res.json({
        ok: true,
        id: row.id,
        archived,
        ...(archived ? { archivedItem: { id: row.id, kind, name: row.name, animated: Boolean(row.animated), url: store.publicUrl(row.storage_path), purgeAfter, daysLeft: extras.daysLeft(purgeAfter) } } : {}),
      });
    } catch (err) {
      return handleError(res, err, `DELETE ${base}`);
    }
  });
}

mount("emoji");
mount("sticker");

module.exports = router;
module.exports.__test = { canReadChannel };
