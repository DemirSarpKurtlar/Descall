"use strict";

/**
 * Readable push / desktop notification text for server messages (owner report 17 Dec 2026,
 * "<#b12e8c55-…> görünmesi"): the stored message keeps Discord-style tokens, the lines people
 * read on a lock screen or a desktop card must not.
 *
 *   <#channelId>   → "#kanal-adı" (a voice / stage channel without "#"); a channel of another
 *                    server, a deleted one, or one that @everyone may not see → "#…" (a push
 *                    goes to many members: a hidden channel's name must not leak)
 *   <@userId> / <@!userId> → "@kullanıcı-adı" (members of the server only, else "@…")
 *   <@&roleId>     → handled by lib/serverMentions.js roleTokensToText (unchanged)
 *
 * Pure part: `replaceTokens(text, { channelOf, userOf })`. DB part: `resolveNotifyTokens(db,
 * serverId, text)` reads only when the text holds a token (rare: welcome messages).
 */

const UUID_SRC = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const CHANNEL_TOKEN_RE = new RegExp(`<#(${UUID_SRC})>`, "gi");
const USER_TOKEN_RE = new RegExp(`<@!?(${UUID_SRC})>`, "gi");
const VOICE_TYPES = new Set(["voice", "stage"]);
const HIDDEN_CHANNEL = "#…";
const UNKNOWN_USER = "@…";

function hasTokens(text) {
  const s = String(text || "");
  return s.includes("<#") || /<@!?[0-9a-f]/i.test(s);
}

/**
 * `channelOf(id)` → { name, type } | null (null = unknown or not shown); `userOf(id)` →
 * { username } | null. Ids are passed lower-case.
 */
function replaceTokens(text, { channelOf = () => null, userOf = () => null } = {}) {
  const s = String(text ?? "");
  if (!hasTokens(s)) return s;
  return s
    .replace(CHANNEL_TOKEN_RE, (_t, id) => {
      const ch = channelOf(id.toLowerCase());
      if (!ch || !ch.name) return HIDDEN_CHANNEL;
      return VOICE_TYPES.has(String(ch.type || "")) ? String(ch.name) : `#${ch.name}`;
    })
    .replace(USER_TOKEN_RE, (_t, id) => {
      const u = userOf(id.toLowerCase());
      const name = u?.username || u?.display_name;
      return name ? `@${name}` : UNKNOWN_USER;
    });
}

/**
 * Channels of `serverId` that every member can see: no VIEW_CHANNEL deny for the @everyone
 * role on the channel or on its category. `overrides` = server_channel_overrides rows,
 * `everyoneRoleId` = the server's @everyone role id.
 */
function publicChannelIds(channels, overrides, everyoneRoleId, viewBit) {
  const denied = new Set();
  for (const o of overrides || []) {
    if (!o || o.target_type !== "role" || String(o.target_id) !== String(everyoneRoleId)) continue;
    let deny = 0n;
    try {
      deny = BigInt(o.deny_permissions || 0);
    } catch {
      deny = 0n;
    }
    if ((deny & viewBit) === viewBit) denied.add(String(o.channel_id).toLowerCase());
  }
  const out = new Set();
  for (const ch of channels || []) {
    const id = String(ch.id).toLowerCase();
    const parent = ch.parent_id ? String(ch.parent_id).toLowerCase() : null;
    if (denied.has(id) || (parent && denied.has(parent))) continue;
    out.add(id);
  }
  return out;
}

/** The readable text for `text` in `serverId`. Never throws (falls back to "#…" / "@…"). */
async function resolveNotifyTokens(db, serverId, text) {
  const s = String(text ?? "");
  if (!hasTokens(s)) return s;
  const channelIds = [...s.matchAll(CHANNEL_TOKEN_RE)].map((m) => m[1].toLowerCase());
  const userIds = [...new Set([...s.matchAll(USER_TOKEN_RE)].map((m) => m[1].toLowerCase()))].slice(0, 25);
  const channels = new Map();
  const users = new Map();
  try {
    if (channelIds.length && serverId) {
      const { Permissions } = require("./serverPermissions");
      const [{ data: rows }, { data: roles }] = await Promise.all([
        db.from("server_channels").select("id, name, type, parent_id").eq("server_id", serverId),
        db.from("server_roles").select("id").eq("server_id", serverId).eq("is_everyone", true),
      ]);
      const all = rows || [];
      const ids = all.map((c) => c.id);
      let overrides = [];
      if (ids.length && roles?.[0]?.id) {
        const { data } = await db
          .from("server_channel_overrides")
          .select("channel_id, target_type, target_id, deny_permissions")
          .in("channel_id", ids);
        overrides = data || [];
      }
      const open = publicChannelIds(all, overrides, roles?.[0]?.id, BigInt(Permissions.VIEW_CHANNEL));
      for (const ch of all) {
        const id = String(ch.id).toLowerCase();
        if (open.has(id)) channels.set(id, ch);
      }
    }
    if (userIds.length && serverId) {
      const { data: members } = await db.from("server_members").select("user_id").eq("server_id", serverId).in("user_id", userIds);
      const memberIds = (members || []).map((m) => m.user_id).filter(Boolean);
      if (memberIds.length) {
        const { data: rows } = await db.from("users").select("id, username, display_name").in("id", memberIds);
        for (const u of rows || []) users.set(String(u.id).toLowerCase(), u);
      }
    }
  } catch {
    /* unreadable: placeholders below */
  }
  return replaceTokens(s, { channelOf: (id) => channels.get(id) || null, userOf: (id) => users.get(id) || null });
}

module.exports = { CHANNEL_TOKEN_RE, USER_TOKEN_RE, HIDDEN_CHANNEL, UNKNOWN_USER, hasTokens, replaceTokens, publicChannelIds, resolveNotifyTokens };
