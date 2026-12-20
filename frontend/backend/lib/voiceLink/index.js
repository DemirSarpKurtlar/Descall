"use strict";

/**
 * Doğrudan ses linki: the live parts (speaking memo, room roster, a newcomer's channel bits).
 * Pure rules live in ./model.js. Nothing here reads the database while nothing changes: the
 * roster comes from the in-memory voice calls, the speaking memo from the DesCoin heartbeat
 * that already arrives every ~15 s while someone talks in server voice.
 */

const model = require("./model");
const { activeServerVoiceCalls } = require("../../runtime/sharedState");
const {
  computeMemberBaseBits,
  computeChannelOverwriteBits,
  hasPermission,
  Permissions,
} = require("../serverPermissions");

/** channelId -> Map(userId -> last verified speaking ms). Bounded, entries expire. */
const speaking = new Map();
const MAX_CHANNELS = 5000;

function noteSpeaking(channelId, userId, now = Date.now()) {
  if (!channelId || !userId) return;
  const key = String(channelId).toLowerCase();
  let m = speaking.get(key);
  if (!m) {
    if (speaking.size >= MAX_CHANNELS) {
      // Drop the oldest channel (Map keeps insertion order).
      const first = speaking.keys().next().value;
      speaking.delete(first);
    }
    m = new Map();
    speaking.set(key, m);
  }
  m.set(String(userId), now);
  for (const [uid, at] of m) if (now - at > model.SPEAKING_WINDOW_MS * 3) m.delete(uid);
}

function speakingFor(channelId) {
  return speaking.get(String(channelId || "").toLowerCase()) || new Map();
}

/** Public roster of a voice channel (model.rosterView over the live seats). */
function channelRoster(channelId, now = Date.now()) {
  const call = activeServerVoiceCalls.get(String(channelId || "").toLowerCase()) || activeServerVoiceCalls.get(String(channelId || ""));
  const participants = call?.participants ? Array.from(call.participants.values()) : [];
  return model.rosterView({ participants, speakingAt: speakingFor(channelId), startTime: call?.startTime || null, now });
}

function seatedCount(channelId) {
  const call = activeServerVoiceCalls.get(String(channelId || "").toLowerCase()) || activeServerVoiceCalls.get(String(channelId || ""));
  return call?.participants ? call.participants.size : 0;
}

function isSeated(channelId, userId) {
  const call = activeServerVoiceCalls.get(String(channelId || "").toLowerCase()) || activeServerVoiceCalls.get(String(channelId || ""));
  if (!call?.participants) return false;
  for (const [k, v] of call.participants) {
    if (String(k) === String(userId) || String(v?.id) === String(userId)) return true;
  }
  return false;
}

/**
 * What a fresh member (only @everyone, no member override) may do in the channel.
 * channel: { id, parent_id }. Loaded with server_id = serverId only.
 */
async function newcomerChannelAccess(supabase, serverId, channel) {
  const parentId = channel?.parent_id || null;
  const ids = parentId ? [parentId, channel.id] : [channel.id];
  const [{ data: roles, error: rErr }, { data: overrides, error: oErr }] = await Promise.all([
    supabase.from("server_roles").select("id, permissions, position, is_everyone").eq("server_id", serverId),
    supabase
      .from("server_channel_overrides")
      .select("id, channel_id, target_type, target_id, allow_permissions, deny_permissions")
      .in("channel_id", ids),
  ]);
  if (rErr) throw rErr;
  if (oErr) throw oErr;
  const baseBits = computeMemberBaseBits(roles || [], []);
  const bits = computeChannelOverwriteBits({ baseBits, roles: roles || [], assigned: [], overrides: overrides || [], channelId: channel.id, parentId, userId: null });
  return { canView: hasPermission(bits, Permissions.VIEW_CHANNEL), canConnect: hasPermission(bits, Permissions.CONNECT) };
}

function _reset() {
  speaking.clear();
}

module.exports = { model, noteSpeaking, channelRoster, seatedCount, isSeated, newcomerChannelAccess, _reset };
