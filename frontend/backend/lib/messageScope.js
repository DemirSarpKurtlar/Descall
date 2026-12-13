"use strict";

/**
 * Which conversation a caller may read, with the history endpoints' rules
 * (shared by /api/search and /api/translate):
 *   dm      accepted friend (peerId)
 *   group   member, or removed with read_until (groupId)
 *   channel VIEW_CHANNEL (hidden = 404) + READ_MESSAGE_HISTORY (serverId + channelId)
 * Returns { table, cols, authorCol, scope(q) } or { status, body }.
 */

const supabase = require("../db/supabase");
const { isAcceptedFriend } = require("./dmMessages");
const removals = require("./groupRemovals");
const { resolveChannelPermissions, hasPermission, Permissions } = require("./serverPermissions");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v) => UUID.test(String(v || ""));

async function resolveConversationScope(params, me) {
  const p = params || {};
  const kind = String(p.kind || "");
  if (kind === "dm") {
    const peerId = String(p.peerId || "");
    if (!isUuid(peerId) || peerId === me) return { status: 400, body: { error: "Invalid conversation." } };
    if (!(await isAcceptedFriend(me, peerId))) return { status: 200, body: { results: [], nextBefore: null, messages: [] } };
    return {
      table: "dm_messages",
      cols: "id, from_user_id, content, media_type, created_at",
      authorCol: "from_user_id",
      scope: (q) => q.or(`and(from_user_id.eq.${me},to_user_id.eq.${peerId}),and(from_user_id.eq.${peerId},to_user_id.eq.${me})`),
    };
  }
  if (kind === "group") {
    const groupId = String(p.groupId || "");
    if (!isUuid(groupId)) return { status: 400, body: { error: "Invalid group." } };
    const { data: member } = await supabase.from("group_members").select("group_id").eq("group_id", groupId).eq("user_id", me).maybeSingle();
    let readUntil = null;
    if (!member) {
      const removal = await removals.getActiveRemoval(groupId, me);
      if (!removal) return { status: 403, body: { error: "You're not a member of this group." } };
      readUntil = removal.read_until || removal.removed_at;
    }
    return {
      table: "group_messages",
      cols: "id, sender_id, content, media_type, created_at",
      authorCol: "sender_id",
      scope: (q) => {
        let out = q.eq("group_id", groupId);
        if (readUntil) out = out.lte("created_at", readUntil);
        return out;
      },
    };
  }
  if (kind === "channel") {
    const serverId = String(p.serverId || "");
    const channelId = String(p.channelId || "");
    if (!isUuid(serverId) || !isUuid(channelId)) return { status: 400, body: { error: "Invalid channel." } };
    const perms = await resolveChannelPermissions(supabase, serverId, me, channelId);
    if (!perms.isMember || perms.channelMissing || !hasPermission(perms.bits, Permissions.VIEW_CHANNEL)) {
      return { status: 404, body: { error: "Channel not found." } };
    }
    if (!hasPermission(perms.bits, Permissions.READ_MESSAGE_HISTORY)) return { status: 200, body: { results: [], nextBefore: null, messages: [] } };
    return {
      table: "server_messages",
      cols: "id, sender_id, content, media_type, created_at, message_type",
      authorCol: "sender_id",
      scope: (q) => q.eq("server_id", serverId).eq("channel_id", channelId),
    };
  }
  return { status: 400, body: { error: "Invalid search." } };
}

module.exports = { resolveConversationScope, isUuid };
