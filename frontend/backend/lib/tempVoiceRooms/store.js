"use strict";

/**
 * Geçici sesli odalar: database access (server_channels temp_* columns of migration
 * 20261219f_temp_voice_rooms.sql, server_channel_overrides, server_audit_logs).
 * Before the migration every read reports ready:false and nothing is written.
 * Every id is loaded with server_id = :id (AGENTS.md server scope).
 */

const supabase = require("../../db/supabase");
const model = require("./model");

const TEMP_COLUMNS = ["temp_creator", "temp_room", "temp_parent_id", "temp_owner_id", "temp_locked", "temp_hidden", "temp_invited", "temp_number", "temp_empty_since"];

function isMissingColumn(err) {
  if (!err) return false;
  const code = String(err.code || "");
  const msg = String(err.message || "");
  return (code === "42703" || code === "PGRST204") && /temp_/.test(msg);
}

function notReady() {
  const err = new Error("not_ready");
  err.status = 503;
  err.code = "not_ready";
  return err;
}

let readyState = null; // true | false | null (unknown)
let readyCheckedAt = 0;
const READY_RETRY_MS = 60_000;

/** Is the migration applied? One cheap probe, cached (true forever, false for a minute). */
async function ready() {
  if (readyState === true) return true;
  if (readyState === false && Date.now() - readyCheckedAt < READY_RETRY_MS && process.env.NODE_ENV !== "test") return false;
  const { error } = await supabase.from("server_channels").select("id, temp_room").limit(1);
  readyCheckedAt = Date.now();
  if (!error) {
    readyState = true;
    return true;
  }
  if (isMissingColumn(error)) {
    readyState = false;
    return false;
  }
  throw error;
}

function forgetReady() {
  readyState = null;
  readyCheckedAt = 0;
}

async function requireReady() {
  if (!(await ready())) throw notReady();
}

/** One channel of serverId (any type), or null. */
async function loadChannel(serverId, channelId) {
  if (!serverId || !channelId) return null;
  const { data, error } = await supabase
    .from("server_channels")
    .select("*")
    .eq("id", channelId)
    .eq("server_id", serverId)
    .maybeSingle();
  if (error) throw error;
  return data || null;
}

/** Temp rooms of one server (lightweight columns). */
async function listRooms(serverId) {
  const { data, error } = await supabase
    .from("server_channels")
    .select("id, server_id, name, temp_parent_id, temp_owner_id, temp_number, created_at")
    .eq("server_id", serverId)
    .eq("temp_room", true);
  if (error) {
    if (isMissingColumn(error)) throw notReady();
    throw error;
  }
  return data || [];
}

/** Every temp room (sweeper). */
async function listAllRooms(limit = 500) {
  const { data, error } = await supabase
    .from("server_channels")
    .select("*")
    .eq("temp_room", true)
    .limit(limit);
  if (error) {
    if (isMissingColumn(error)) return { ready: false, rows: [] };
    throw error;
  }
  return { ready: true, rows: data || [] };
}

async function countChannels(serverId) {
  const { count, error } = await supabase
    .from("server_channels")
    .select("id", { count: "exact", head: true })
    .eq("server_id", serverId);
  if (error) throw error;
  return count || 0;
}

async function everyoneRoleId(serverId) {
  const { data, error } = await supabase
    .from("server_roles")
    .select("id")
    .eq("server_id", serverId)
    .eq("is_everyone", true)
    .maybeSingle();
  if (error) throw error;
  return data?.id || null;
}

/** The overwrites that govern `channel`: its own rows, else its category's (synced model). */
async function effectiveRows(channel) {
  const ids = [channel.id, channel.parent_id].filter(Boolean);
  const { data, error } = await supabase
    .from("server_channel_overrides")
    .select("channel_id, target_type, target_id, allow_permissions, deny_permissions")
    .in("channel_id", ids);
  if (error) throw error;
  const own = (data || []).filter((r) => String(r.channel_id) === String(channel.id));
  if (own.length) return own;
  return (data || []).filter((r) => channel.parent_id && String(r.channel_id) === String(channel.parent_id));
}

async function insertRoom(row) {
  const { data, error } = await supabase.from("server_channels").insert(row).select("*").single();
  if (error) {
    if (isMissingColumn(error)) throw notReady();
    throw error;
  }
  return data;
}

/** Replace the room's overwrites (rows from model.accessRows). */
async function writeAccess(roomId, rows) {
  const { error: delErr } = await supabase.from("server_channel_overrides").delete().eq("channel_id", roomId);
  if (delErr) throw delErr;
  const payload = model.toOverrideRows(roomId, rows);
  if (!payload.length) return;
  const { error } = await supabase.from("server_channel_overrides").insert(payload);
  if (error) throw error;
}

async function updateChannel(serverId, channelId, patch) {
  const { data, error } = await supabase
    .from("server_channels")
    .update(patch)
    .eq("id", channelId)
    .eq("server_id", serverId)
    .select("*")
    .maybeSingle();
  if (error) {
    if (isMissingColumn(error)) throw notReady();
    throw error;
  }
  return data || null;
}

/** Delete a room (overwrites cascade) and the reactions keyed by its id. */
async function deleteRoom(serverId, roomId) {
  const { error } = await supabase
    .from("server_channels")
    .delete()
    .eq("id", roomId)
    .eq("server_id", serverId)
    .eq("temp_room", true);
  if (error) throw error;
  const { error: reactErr } = await supabase
    .from("reactions")
    .delete()
    .eq("conversation_type", "server")
    .eq("conversation_id", String(roomId));
  if (reactErr) console.warn("[TEMP_ROOMS] reaction cleanup failed:", reactErr.message);
}

/** Display name in this server: nickname, else display name, else username. */
async function displayNameIn(serverId, userId) {
  const [{ data: member }, { data: user }] = await Promise.all([
    supabase.from("server_members").select("nickname").eq("server_id", serverId).eq("user_id", userId).maybeSingle(),
    supabase.from("users").select("username, display_name").eq("id", userId).maybeSingle(),
  ]);
  return String(member?.nickname || user?.display_name || user?.username || "").trim();
}

/**
 * The owner's current game for {oyun}, only when their activity reaches others (privacy
 * rules, invisible = nothing). Any failure = no game.
 */
async function currentGame(userId) {
  try {
    const { data } = await supabase
      .from("user_presence")
      .select("app_name, app_type, display_name")
      .eq("user_id", userId)
      .maybeSingle();
    if (!data || String(data.app_type || "") !== "game") return "";
    const privacy = require("../../socket/activityHandlers");
    if (privacy.isInvisible?.(userId)) return "";
    const privacySettings = require("../privacySettings");
    const [{ activityShareable, broadcastPlan }, { settings }] = await Promise.all([
      privacySettings.rules(),
      privacySettings.loadActivitySettings(userId),
    ]);
    if (!activityShareable(data, settings)) return "";
    if (broadcastPlan({ settings, activity: data, invisible: false }) !== "update") return "";
    return String(data.display_name || data.app_name || "").slice(0, 40);
  } catch {
    return "";
  }
}

async function writeAudit({ serverId, actorId, action, targetId, changes }) {
  const { error } = await supabase.from("server_audit_logs").insert({
    server_id: serverId,
    actor_id: actorId || null,
    action,
    target_type: "channel",
    target_id: targetId ? String(targetId) : null,
    changes: changes || null,
    reason: null,
  });
  if (error) console.warn("[TEMP_ROOMS] audit insert failed:", error.message);
}

module.exports = {
  TEMP_COLUMNS,
  isMissingColumn,
  notReady,
  ready,
  forgetReady,
  requireReady,
  loadChannel,
  listRooms,
  listAllRooms,
  countChannels,
  everyoneRoleId,
  effectiveRows,
  insertRoom,
  writeAccess,
  updateChannel,
  deleteRoom,
  displayNameIn,
  currentGame,
  writeAudit,
};
