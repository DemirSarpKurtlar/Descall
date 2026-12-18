/**
 * Server channel read state helpers (Discord-style indicators, 17 Dec 2026).
 *
 * - markChannelReadRow: the one "read" write (unread_count and mention_count to 0).
 *   Before supabase/migrations/20261218_server_mention_counts.sql runs, the
 *   mention_count column does not exist: the write is retried without it.
 * - bumpChannelMentions: +1 mention_count (RPC bump_channel_mentions); a missing
 *   function is remembered and skipped.
 * - emitChannelRead: tells the reader's other devices (socket room user:<id>) so the
 *   white dot / red count clears everywhere at once, not on the next fetch.
 */

let mentionRpcMissing = false;
let mentionColumnMissing = false;

function isMissingColumn(error) {
  const code = String(error?.code || "");
  const text = `${error?.message || ""} ${error?.details || ""}`;
  return code === "PGRST204" || code === "42703" || /mention_count/.test(text);
}

function isMissingFunction(error, name) {
  if (!error) return false;
  const code = String(error.code || "");
  const text = `${error.message || ""} ${error.details || ""} ${error.hint || ""}`;
  if (code === "PGRST202" || code === "42883") return true;
  return /could not find the function|function .* does not exist/i.test(text) && text.includes(name);
}

async function markChannelReadRow(db, { userId, channelId, lastMessageId = null, at = new Date().toISOString() }) {
  const row = { user_id: userId, channel_id: channelId, last_read_at: at, last_read_message_id: lastMessageId, unread_count: 0 };
  if (!mentionColumnMissing) {
    const { error } = await db.from("server_channel_reads").upsert({ ...row, mention_count: 0 }, { onConflict: "user_id,channel_id" });
    if (!error) return;
    if (!isMissingColumn(error)) throw error;
    mentionColumnMissing = true;
  }
  const { error } = await db.from("server_channel_reads").upsert(row, { onConflict: "user_id,channel_id" });
  if (error) throw error;
}

async function bumpChannelMentions(db, channelId, userIds) {
  const ids = [...new Set((userIds || []).filter(Boolean))];
  if (!channelId || !ids.length || mentionRpcMissing) return 0;
  const { data, error } = await db.rpc("bump_channel_mentions", { p_channel_id: channelId, p_user_ids: ids });
  if (!error) return Number(data) || 0;
  if (isMissingFunction(error, "bump_channel_mentions")) {
    mentionRpcMissing = true;
    return 0;
  }
  throw error;
}

function emitChannelRead(io, userId, { serverId = null, channelId }) {
  if (!io || !userId || !channelId) return;
  try {
    io.to(`user:${userId}`).emit("server:channel:read", { serverId, channelId });
  } catch {
    /* socket layer down: the next unread fetch catches up */
  }
}

function __reset() {
  mentionRpcMissing = false;
  mentionColumnMissing = false;
}

module.exports = { markChannelReadRow, bumpChannelMentions, emitChannelRead, isMissingColumn, __reset };
