"use strict";

/**
 * Server emoji and stickers (Descall+ level slots, docs/design/server-emoji/).
 *
 *   GET    /servers/:id/emojis                 members: { ready, emojis, limits }
 *   POST   /servers/:id/emojis                 multipart file (+ name): MANAGE_EMOJIS_AND_STICKERS
 *   PATCH  /servers/:id/emojis/:itemId         { name }
 *   DELETE /servers/:id/emojis/:itemId
 *   ...and the same under /servers/:id/stickers (stickers also take a description).
 *
 * Server scope (AGENTS.md 2.11.15): every item id is loaded with server_id = :id, so an
 * id of another server is 404 and nothing is touched. Uploads are PNG / GIF / WebP by
 * their bytes, emoji <= 256 KB, sticker <= 512 KB, resized on the server
 * (lib/serverExpressions/image.js). Slots follow the server's Descall+ level
 * (lib/serverExpressions/model.js slotLimits). Every change writes server_audit_logs and
 * emits server:emojis:updated to the server room (members only).
 * Before the migration: lists answer ready:false and writes 503 not_ready.
 */

const crypto = require("crypto");
const express = require("express");
const multer = require("multer");
const supabase = require("../db/supabase");
const { requireAuth } = require("../middleware/auth");
const {
  Permissions,
  hasPermission,
  resolveMemberPermissions,
  isTimeoutRestricted,
} = require("../lib/serverPermissions");
const { canonId } = require("../lib/serverMemberState");
const { acquireCapLock } = require("../lib/capLock");
const { apiError } = require("../lib/apiError");
const model = require("../lib/serverExpressions/model");
const store = require("../lib/serverExpressions/store");
const { processUpload, ImageError } = require("../lib/serverExpressions/image");

const router = express.Router();

for (const name of ["id", "itemId"]) {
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
const NOT_MEMBER = "You are not a member of this server.";
const AUDIT = {
  emoji: { create: "EMOJI_CREATE", update: "EMOJI_UPDATE", delete: "EMOJI_DELETE" },
  sticker: { create: "STICKER_CREATE", update: "STICKER_UPDATE", delete: "STICKER_DELETE" },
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
  return {
    level: limits.level,
    boostCount: limits.boostCount,
    slots: model.slotsFor(kind, limits),
    used,
    emojiSlots: limits.emojiSlots,
    stickerSlots: limits.stickerSlots,
    stickersUnlocked: limits.stickers,
    canManage: manage,
  };
}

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
      const people = manage ? await store.usersById(rows.map((r) => r.created_by)) : null;
      res.set("Cache-Control", "private, no-store");
      return res.json({
        ready,
        [listKey]: rows.map((r) => store.publicItem(kind, r, { withCreator: manage, people })),
        limits: limitsPayload(limits, kind, rows.length, manage),
      });
    } catch (err) {
      return handleError(res, err, `GET ${base}`);
    }
  });

  router.post(`/:id/${base}`, requireAuth, setKind, requireMember, requireManager, receiveFile, async (req, res) => {
    const serverId = req.params.id;
    let release = null;
    let storedPath = null;
    try {
      if (!req.file?.buffer?.length) return fail(res, 400, "no_file");
      if (req.file.size > model.MAX_BYTES[kind]) return fail(res, 413, "too_large", { maxBytes: model.MAX_BYTES[kind] });
      const rawName = typeof req.body?.name === "string" && req.body.name.trim() ? req.body.name.trim() : model.suggestName(req.file.originalname);
      if (!model.isValidName(rawName)) return fail(res, 400, "invalid_name");
      const description = kind === "sticker" ? model.cleanDescription(req.body?.description) : null;

      release = await acquireCapLock(`server-expr:${kind}:${serverId}`);
      const [{ ready, rows }, limits] = await Promise.all([store.listRows(kind, serverId), store.limitsForServer(serverId)]);
      if (!ready) return fail(res, 503, "not_ready");
      if (kind === "sticker" && !limits.stickers) {
        return fail(res, 403, "stickers_locked", { level: limits.level });
      }
      const slots = model.slotsFor(kind, limits);
      if (rows.length >= slots) return fail(res, 409, "slots_full", { used: rows.length, slots, level: limits.level });
      if (rows.some((r) => model.nameKey(r.name) === model.nameKey(rawName))) return fail(res, 409, "name_taken");

      const img = await processUpload(req.file.buffer, kind);
      const id = crypto.randomUUID();
      storedPath = store.storagePathFor(serverId, kind, id, img.ext);
      await store.uploadObject(storedPath, img.buffer, img.mime);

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
        if (error.code === "23505") return fail(res, 409, "name_taken");
        throw error;
      }
      // Cross-instance backstop for the count-then-insert cap (acquireCapLock is per process).
      const after = await store.countRows(kind, serverId);
      if (after > slots) {
        await supabase.from(store.TABLE[kind]).delete().eq("id", id).eq("server_id", serverId);
        await store.removeObjects([storedPath]);
        storedPath = null;
        return fail(res, 409, "slots_full", { used: after - 1, slots, level: limits.level });
      }
      storedPath = null;

      await writeAudit({
        serverId,
        actorId: req.user.id,
        action: AUDIT[kind].create,
        targetId: id,
        changes: { name: row.name, animated: Boolean(row.animated) },
      });
      const people = await store.usersById([req.user.id]);
      const item = store.publicItem(kind, row, { withCreator: true, people });
      store.emitUpdated(req.app?.get?.("io"), serverId, { kind, action: "create", item: store.publicItem(kind, row) });
      return res.status(201).json({ [kind]: item, limits: limitsPayload(limits, kind, rows.length + 1, true) });
    } catch (err) {
      if (storedPath) await store.removeObjects([storedPath]);
      return handleError(res, err, `POST ${base}`);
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

  router.delete(`/:id/${base}/:itemId`, requireAuth, setKind, requireMember, requireManager, async (req, res) => {
    const serverId = req.params.id;
    try {
      const { ready, row } = await store.getRow(kind, serverId, req.params.itemId);
      if (!ready) return fail(res, 503, "not_ready");
      if (!row) return fail(res, 404, "not_found");
      const { error } = await supabase.from(store.TABLE[kind]).delete().eq("id", row.id).eq("server_id", serverId);
      if (error) throw error;
      await store.removeObjects([row.storage_path]);
      await writeAudit({
        serverId,
        actorId: req.user.id,
        action: AUDIT[kind].delete,
        targetId: row.id,
        changes: { name: row.name },
      });
      store.emitUpdated(req.app?.get?.("io"), serverId, { kind, action: "delete", id: row.id });
      return res.json({ ok: true, id: row.id });
    } catch (err) {
      return handleError(res, err, `DELETE ${base}`);
    }
  });
}

mount("emoji");
mount("sticker");

module.exports = router;
