"use strict";

/**
 * Server emoji and stickers: tables public.server_emojis / public.server_stickers
 * (supabase/migrations/20261204a_server_expressions.sql, service role only) and the
 * images under media/server-expressions/<serverId>/<kind>/<id>.<ext>.
 *
 * Runs before the migration: list answers ready:false with nothing in it, the routes
 * answer writes with 503 not_ready, and a sent token is rewritten to `:name:` text.
 */

const supabase = require("../../db/supabase");
const model = require("./model");

const BUCKET = "media";
const ROOT = "server-expressions";
const TABLE = Object.freeze({ emoji: "server_emojis", sticker: "server_stickers" });
const COLS = Object.freeze({
  emoji: "id, server_id, name, storage_path, animated, created_by, created_at",
  sticker: "id, server_id, name, storage_path, animated, description, created_by, created_at",
});

function isMissingTable(error) {
  if (!error) return false;
  return ["PGRST205", "42P01", "PGRST204", "42703"].includes(error.code) || /does not exist|Could not find the table/i.test(error.message || "");
}

function kindOf(k) {
  return k === "sticker" ? "sticker" : "emoji";
}

function storagePathFor(serverId, kind, id, ext) {
  return `${ROOT}/${serverId}/${kindOf(kind)}/${id}.${ext}`;
}

function publicUrl(path) {
  if (!path) return null;
  try {
    return supabase.storage.from(BUCKET).getPublicUrl(path)?.data?.publicUrl || null;
  } catch {
    return null;
  }
}

/** Public shape (no storage path). `withCreator` adds createdBy for managers. */
function publicItem(kind, row, { withCreator = false, people = null } = {}) {
  if (!row) return null;
  const out = {
    id: row.id,
    serverId: row.server_id,
    kind: kindOf(kind),
    name: row.name,
    animated: Boolean(row.animated),
    url: publicUrl(row.storage_path),
    createdAt: row.created_at || null,
  };
  if (kindOf(kind) === "sticker") out.description = row.description || null;
  if (withCreator) {
    const u = row.created_by ? people?.get(String(row.created_by)) : null;
    out.createdBy = row.created_by
      ? { id: row.created_by, username: u?.username || null, displayName: u?.display_name || u?.username || null, avatarUrl: u?.avatar_url || null }
      : null;
  }
  return out;
}

/** { ready, rows } for one server, oldest first. */
async function listRows(kind, serverId) {
  const k = kindOf(kind);
  const { data, error } = await supabase
    .from(TABLE[k])
    .select(COLS[k])
    .eq("server_id", serverId)
    .order("created_at", { ascending: true })
    .limit(1000);
  if (error) {
    if (isMissingTable(error)) return { ready: false, rows: [] };
    throw error;
  }
  return { ready: true, rows: data || [] };
}

/** One row of THIS server (null when the id belongs elsewhere or is gone). */
async function getRow(kind, serverId, id) {
  const k = kindOf(kind);
  if (!model.isUuid(id)) return { ready: true, row: null };
  const { data, error } = await supabase
    .from(TABLE[k])
    .select(COLS[k])
    .eq("id", String(id).toLowerCase())
    .eq("server_id", serverId)
    .maybeSingle();
  if (error) {
    if (isMissingTable(error)) return { ready: false, row: null };
    throw error;
  }
  return { ready: true, row: data || null };
}

async function countRows(kind, serverId) {
  const { count, error } = await supabase
    .from(TABLE[kindOf(kind)])
    .select("id", { count: "exact", head: true })
    .eq("server_id", serverId);
  if (error) throw error;
  return count || 0;
}

async function usersById(ids) {
  const want = [...new Set((ids || []).filter(Boolean).map(String))];
  const out = new Map();
  if (!want.length) return out;
  const { data } = await supabase.from("users").select("id, username, display_name, avatar_url").in("id", want);
  for (const u of data || []) out.set(String(u.id), u);
  return out;
}

/** Descall+ level of the server and its slots (boost counts fail soft to 0). */
async function limitsForServer(serverId) {
  let levels = [];
  try {
    const cfg = await require("../plus/config").load();
    levels = Array.isArray(cfg?.levels) ? cfg.levels : [];
  } catch {
    levels = require("../plus/config").DEFAULTS.levels;
  }
  let boostCount = 0;
  if (model.isUuid(serverId)) {
    try {
      const counts = await require("../plus/service").boostCounts([serverId]);
      boostCount = Number(counts?.[serverId]) || 0;
    } catch {
      boostCount = 0;
    }
  }
  return model.slotLimits({ levels, boostCount });
}

async function uploadObject(path, buffer, mime) {
  const { error } = await supabase.storage.from(BUCKET).upload(path, buffer, { contentType: mime, upsert: false, cacheControl: "31536000" });
  if (error) throw error;
}

async function removeObjects(paths) {
  const list = (paths || []).filter(Boolean);
  if (!list.length) return 0;
  try {
    const { error } = await supabase.storage.from(BUCKET).remove(list);
    if (error) throw error;
    return list.length;
  } catch (err) {
    console.warn("[serverExpressions] storage remove failed:", err?.message || err);
    return 0;
  }
}

/** Every object of a deleted server (rows are gone with the server's FK cascade). */
async function removeServerObjects(serverId) {
  if (!serverId) return 0;
  let removed = 0;
  for (const kind of model.KINDS) {
    const folder = `${ROOT}/${serverId}/${kind}`;
    try {
      const { data, error } = await supabase.storage.from(BUCKET).list(folder, { limit: 1000 });
      if (error) throw error;
      removed += await removeObjects((data || []).map((o) => `${folder}/${o.name}`));
    } catch (err) {
      console.warn("[serverExpressions] server cleanup failed:", err?.message || err);
    }
  }
  return removed;
}

/**
 * Maps of the expressions a message references that belong to `serverId`:
 * { emojis: Map, stickers: Map } keyed by lower-case id. Missing tables = empty maps.
 */
async function knownForMessage(serverId, text) {
  const { emojiIds, stickerIds } = model.referencedIds(text);
  const emojis = new Map();
  const stickers = new Map();
  const load = async (kind, ids, into) => {
    if (!ids.length || !serverId) return;
    const { data, error } = await supabase
      .from(TABLE[kind])
      .select("id, name, animated")
      .eq("server_id", serverId)
      .in("id", ids.slice(0, 100));
    if (error) {
      if (isMissingTable(error)) return;
      throw error;
    }
    for (const r of data || []) into.set(String(r.id).toLowerCase(), { id: String(r.id).toLowerCase(), name: r.name, animated: Boolean(r.animated) });
  };
  await Promise.all([load("emoji", emojiIds, emojis), load("sticker", stickerIds, stickers)]);
  return { emojis, stickers };
}

/**
 * Outgoing server message text with only this server's expressions kept (others become
 * `:name:`). A lookup error drops the tokens too (fail closed); the message still sends.
 */
async function sanitizeServerMessage(serverId, text) {
  if (typeof text !== "string" || !text.includes("<")) return text;
  const { emojiIds, stickerIds } = model.referencedIds(text);
  if (!emojiIds.length && !stickerIds.length) return text;
  let known = { emojis: new Map(), stickers: new Map() };
  try {
    known = await knownForMessage(serverId, text);
  } catch (err) {
    console.warn("[serverExpressions] token lookup failed:", err?.message || err);
  }
  return model.rewriteForServer(text, known).text;
}

/** Live update to the server's members (server:<id> room: members only, server:subscribe). */
function emitUpdated(io, serverId, payload) {
  if (!io || !serverId) return;
  try {
    io.to(`server:${serverId}`).emit("server:emojis:updated", { serverId, ...payload });
  } catch (err) {
    console.warn("[serverExpressions] emit failed:", err?.message || err);
  }
}

module.exports = {
  BUCKET,
  ROOT,
  TABLE,
  COLS,
  isMissingTable,
  storagePathFor,
  publicUrl,
  publicItem,
  listRows,
  getRow,
  countRows,
  usersById,
  limitsForServer,
  uploadObject,
  removeObjects,
  removeServerObjects,
  knownForMessage,
  sanitizeServerMessage,
  emitUpdated,
};
