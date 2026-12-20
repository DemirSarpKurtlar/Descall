"use strict";

/**
 * The card message of a game: a normal row in dm_messages / group_messages / server_messages
 * with media_type "chat_game" and content "__game__:<kind>:<gameId>" (lib/chatGames/model.js
 * previewToken). Clients draw the live card for that row; older clients and the chat list show
 * the token mapped to a short line ("XOX · sıra sende"). Clients can never send this media type
 * themselves (dm:send, group:message and server:channel:message clear it) or edit the row.
 *
 * The emitted shapes match the ones those handlers send, so every list updates as for a
 * normal message: DM `dm:message` to both user rooms (+ unread sync), group `group:message`
 * to group:<id>, server `server:channel:message` to the VIEW-checked server-channel:<id> room
 * (+ unread counts).
 */

const MEDIA_TYPE = "chat_game";

function db() {
  return require("../../db/supabase");
}

async function loadSender(userId) {
  const { getCachedPublicUser, pickChatCosmetics, ensureCosmeticsCached } = require("../userProfile");
  await ensureCosmeticsCached([userId]).catch(() => {});
  const cached = getCachedPublicUser(userId);
  if (cached && cached.username) {
    return {
      id: userId,
      username: cached.username,
      displayName: cached.displayName || null,
      display_name: cached.displayName || null,
      avatar_url: cached.avatarUrl || null,
      avatarUrl: cached.avatarUrl || null,
      ...pickChatCosmetics(cached),
    };
  }
  const { data } = await db().from("users").select("id, username, display_name, avatar_url").eq("id", userId).maybeSingle();
  return {
    id: userId,
    username: data?.username || null,
    displayName: data?.display_name || null,
    display_name: data?.display_name || null,
    avatar_url: data?.avatar_url || null,
    avatarUrl: data?.avatar_url || null,
  };
}

function iso(v) {
  try {
    return require("../datetime").toUtcIso(v) || v;
  } catch {
    return v;
  }
}

/** Inserts the card and tells everyone in the chat. Returns { messageId, sender }. */
async function postCard(io, { row, senderId, content }) {
  const sender = await loadSender(senderId);
  if (row.scope === "server") {
    const { data, error } = await db()
      .from("server_messages")
      .insert({ server_id: row.server_id, channel_id: row.channel_id, sender_id: senderId, content, media_type: MEDIA_TYPE })
      .select("id, created_at")
      .single();
    if (error || !data) throw error || new Error("insert failed");
    const message = {
      id: data.id,
      server_id: row.server_id,
      channel_id: row.channel_id,
      sender_id: senderId,
      content,
      media_type: MEDIA_TYPE,
      created_at: iso(data.created_at),
      sender,
    };
    io?.to(`server-channel:${row.channel_id}`).emit("server:channel:message", { serverId: row.server_id, channelId: row.channel_id, message });
    try {
      require("../../socket/serverChannelHandlers").bumpChannelUnreadForMembers(row.server_id, row.channel_id, senderId);
    } catch {
      /* counts are best effort */
    }
    return { messageId: data.id, sender };
  }
  if (row.scope === "group") {
    const { data, error } = await db()
      .from("group_messages")
      .insert({ group_id: row.group_id, sender_id: senderId, content, media_type: MEDIA_TYPE, message_type: "text" })
      .select("id, created_at")
      .single();
    if (error || !data) throw error || new Error("insert failed");
    const message = { id: data.id, group_id: row.group_id, sender_id: senderId, content, media_type: MEDIA_TYPE, created_at: iso(data.created_at), sender };
    io?.to(`group:${row.group_id}`).emit("group:message", { groupId: row.group_id, message });
    io?.to(`user:${senderId}`).emit("group:message", { groupId: row.group_id, message });
    return { messageId: data.id, sender };
  }
  // DM
  const other = String(senderId) === String(row.dm_user_lo) ? String(row.dm_user_hi) : String(row.dm_user_lo);
  const { data, error } = await db()
    .from("dm_messages")
    .insert({ from_user_id: senderId, to_user_id: other, content, media_type: MEDIA_TYPE })
    .select("id, created_at")
    .single();
  if (error || !data) throw error || new Error("insert failed");
  const payload = { id: data.id, from: { ...sender }, text: content, mediaType: MEDIA_TYPE, timestamp: iso(data.created_at) };
  try {
    const dm = require("../dmMessages");
    dm.cacheDmMessages(dm.convKey(senderId, other), [{ ...payload, to: { id: other } }]);
    require("../cluster").invalidate("dmConv", dm.convKey(senderId, other));
  } catch {
    /* history cache is best effort */
  }
  let unread = null;
  try {
    const s = require("../../runtime/sharedState");
    if (s.dmUnreadByUser) {
      if (!s.dmUnreadByUser.has(other)) s.dmUnreadByUser.set(other, new Map());
      const map = s.dmUnreadByUser.get(other);
      unread = (map.get(String(senderId)) || 0) + 1;
      map.set(String(senderId), unread);
    }
  } catch {
    unread = null;
  }
  io?.to(`user:${other}`).emit("dm:message", { ...payload, convWith: senderId });
  io?.to(`user:${senderId}`).emit("dm:message", { ...payload, convWith: other });
  if (unread != null) io?.to(`user:${other}`).emit("dm:unread:sync", { peerId: senderId, count: unread });
  return { messageId: data.id, sender };
}

/** Removes a card whose game could not be saved (best effort). */
async function dropCard(row, messageId) {
  try {
    const table = row.scope === "server" ? "server_messages" : row.scope === "group" ? "group_messages" : "dm_messages";
    await db().from(table).delete().eq("id", messageId);
  } catch {
    /* best effort */
  }
}

module.exports = { MEDIA_TYPE, postCard, dropCard, loadSender };
