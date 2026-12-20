"use strict";

/**
 * Chat games: who may see and who may play. Same rules as sending a message in that chat:
 *   DM      one of the pair, accepted friends, not blocked either way, not banned / timed out.
 *   group   a member of the group (group_members row), not banned / timed out.
 *   server  the channel is loaded by its id and the server comes from the channel (another
 *           server's channel = 404, AGENTS.md server scope); seeing needs VIEW_CHANNEL +
 *           READ_MESSAGE_HISTORY, playing needs SEND_MESSAGES through the same check as a
 *           channel message (assertTextChannelAccess: announcement rule, site-wide and server
 *           timeouts, rules screening).
 * Errors carry { status, code }: 404 NOT_FOUND hides chats the caller cannot see.
 */

const { Permissions } = require("../serverPermissions");

function db() {
  return require("../../db/supabase");
}

function accessError(status, code, message = code) {
  const e = new Error(message);
  e.status = status;
  e.code = code;
  return e;
}

/** Ids are uuids in production; any short [A-Za-z0-9-] id is safe in a PostgREST filter. */
function isUuid(v) {
  return typeof v === "string" && /^[A-Za-z0-9-]{1,64}$/.test(v);
}

function banned(userId) {
  try {
    return require("../../runtime/sharedState").bannedUserIds.has(String(userId));
  } catch {
    return false;
  }
}

function platformTimeout(userId) {
  try {
    return require("../moderation").getActiveTimeout(userId) || null;
  } catch {
    return null;
  }
}

function assertCanWrite(userId) {
  if (banned(userId)) throw accessError(403, "BANNED");
  if (platformTimeout(userId)) throw accessError(403, "TIMED_OUT");
}

async function dmAllowed(userId, peerId) {
  const { isAcceptedFriend } = require("../dmMessages");
  const { isBlockedEitherWay } = require("../blocking");
  if (!(await isAcceptedFriend(String(userId), String(peerId)))) return false;
  if (await isBlockedEitherWay(String(userId), String(peerId))) return false;
  return true;
}

async function isGroupMember(groupId, userId) {
  const { data, error } = await db().from("group_members").select("group_id").eq("group_id", groupId).eq("user_id", userId).maybeSingle();
  if (error) {
    if (String(error.code || "") === "DB_CIRCUIT_OPEN") throw accessError(503, "db_busy");
    throw accessError(500, "db_error");
  }
  return Boolean(data);
}

async function channelAccess(userId, channelId, flag) {
  const { assertTextChannelAccess } = require("../../socket/serverChannelHandlers");
  try {
    return await assertTextChannelAccess(userId, channelId, flag);
  } catch (err) {
    const status = Number(err?.status) || 500;
    if (status === 404 || (status === 403 && (err.code === "MISSING_PERMISSION" || !err.code) && flag === Permissions.READ_MESSAGE_HISTORY)) {
      throw accessError(404, "NOT_FOUND");
    }
    if (status === 400) throw accessError(400, err.code || "NOT_TEXT_CHANNEL");
    if (status === 403) throw accessError(403, err.code || "MISSING_PERMISSION");
    throw err;
  }
}

/**
 * The chat a new game goes into. input: { scope, peerId | groupId | serverId + channelId }.
 * Returns { scope, convKey, peerId, dmLo, dmHi, groupId, serverId, channelId }.
 */
async function resolveChatForStart(userId, input = {}) {
  const uid = String(userId);
  const scope = input.scope;
  assertCanWrite(uid);
  if (scope === "dm") {
    const peerId = String(input.peerId || "");
    if (!isUuid(peerId) || peerId === uid) throw accessError(400, "BAD_TARGET");
    if (!(await dmAllowed(uid, peerId))) throw accessError(403, "NOT_FRIENDS");
    const [dmLo, dmHi] = [uid, peerId].sort();
    return { scope, peerId, dmLo, dmHi, convKey: `dm:${dmLo}:${dmHi}` };
  }
  if (scope === "group") {
    const groupId = String(input.groupId || "");
    if (!isUuid(groupId)) throw accessError(400, "BAD_TARGET");
    if (!(await isGroupMember(groupId, uid))) throw accessError(404, "NOT_FOUND");
    return { scope, groupId, convKey: `group:${groupId}` };
  }
  if (scope === "server") {
    const channelId = String(input.channelId || "");
    if (!isUuid(channelId)) throw accessError(400, "BAD_TARGET");
    // Seeing first (404 for a hidden channel), then the send check.
    await channelAccess(uid, channelId, Permissions.READ_MESSAGE_HISTORY);
    const { channel, permissions } = await channelAccess(uid, channelId, Permissions.SEND_MESSAGES);
    if (input.serverId && String(input.serverId) !== String(channel.server_id)) throw accessError(404, "NOT_FOUND");
    // channel + bits ride along for the slow mode check of the card message (index.js).
    return { scope, serverId: String(channel.server_id), channelId, convKey: `channel:${channelId}`, channel, channelBits: permissions };
  }
  throw accessError(400, "BAD_SCOPE");
}

/** May `userId` see this game's card (and its state)? Never throws for "no". */
async function canSee(userId, row) {
  const uid = String(userId || "");
  if (!uid || !row) return false;
  if (row.scope === "dm") return uid === String(row.dm_user_lo) || uid === String(row.dm_user_hi);
  if (row.scope === "group") return isGroupMember(row.group_id, uid);
  if (row.scope === "server") {
    try {
      const { channel } = await channelAccess(uid, row.channel_id, Permissions.READ_MESSAGE_HISTORY);
      return String(channel.server_id) === String(row.server_id);
    } catch (err) {
      if (err.status === 404 || err.status === 403 || err.status === 400) return false;
      throw err;
    }
  }
  return false;
}

/** Throws unless `userId` may act in this game's chat (accept, join, move, rematch). */
async function assertCanPlay(userId, row) {
  const uid = String(userId || "");
  if (!(await canSee(uid, row))) throw accessError(404, "NOT_FOUND");
  assertCanWrite(uid);
  if (row.scope === "dm") {
    const other = uid === String(row.dm_user_lo) ? row.dm_user_hi : row.dm_user_lo;
    if (!(await dmAllowed(uid, String(other)))) throw accessError(403, "NOT_FRIENDS");
    return;
  }
  if (row.scope === "server") {
    await channelAccess(uid, row.channel_id, Permissions.SEND_MESSAGES);
  }
}

/** Is `opponentId` someone who could play in this chat (group / server picked opponent)? */
async function opponentAllowed(chat, opponentId) {
  const oid = String(opponentId || "");
  if (!isUuid(oid)) return false;
  if (chat.scope === "group") return isGroupMember(chat.groupId, oid);
  if (chat.scope === "server") {
    try {
      await channelAccess(oid, chat.channelId, Permissions.SEND_MESSAGES);
      return true;
    } catch (err) {
      if (err.status >= 400 && err.status < 500) return false;
      throw err;
    }
  }
  return false;
}

module.exports = { accessError, isUuid, resolveChatForStart, canSee, assertCanPlay, opponentAllowed, assertCanWrite };
