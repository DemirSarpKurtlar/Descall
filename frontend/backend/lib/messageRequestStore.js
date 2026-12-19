"use strict";

/**
 * Pending message requests from people who are not friends yet.
 * The in-memory map is the source of truth for this process. Postgres is
 * written when the table exists; a missing relation must not turn the send
 * back into a delivered DM.
 */

const memory = new Map();

function pairKey(fromUserId, toUserId) {
  return `${fromUserId}::${toUserId}`;
}

function isMissingRelation(error) {
  if (!error) return false;
  const code = String(error.code || "");
  const msg = `${error.message || ""} ${error.details || ""}`;
  return code === "42P01" || code === "PGRST205" || /does not exist|schema cache/i.test(msg);
}

function messageRequestPreview({ text, mediaType, mediaUrl } = {}) {
  if (mediaType === "voice" || mediaType === "audio") return "Voice message";
  if (mediaUrl) return "Attachment";
  // Spoiler parts are masked before the cut (lib/spoiler.js).
  const body = require("./spoiler").maskSpoilers(String(text || "").replace(/^__voice__:\d+$/, "").trim());
  return body.slice(0, 140);
}

function publicRequest(row) {
  if (!row) return null;
  return {
    id: row.fromUserId,
    requestId: row.id || null,
    username: row.username || "Someone",
    avatarUrl: row.avatarUrl || null,
    avatar_url: row.avatarUrl || null,
    preview: row.preview || "",
    createdAt: row.createdAt || null,
  };
}

function remember(row) {
  memory.set(pairKey(row.fromUserId, row.toUserId), row);
  return row;
}

async function upsertMessageRequest(supabase, { fromUserId, toUserId, username, avatarUrl, preview } = {}) {
  if (!fromUserId || !toUserId || fromUserId === toUserId) return null;
  const now = new Date().toISOString();
  const existing = memory.get(pairKey(fromUserId, toUserId));
  const row = remember({
    id: existing?.id || null,
    fromUserId,
    toUserId,
    username: username || existing?.username || "Someone",
    avatarUrl: avatarUrl || existing?.avatarUrl || null,
    preview: String(preview || "").slice(0, 140),
    createdAt: existing?.createdAt || now,
  });
  try {
    const { data, error } = await supabase
      .from("dm_message_requests")
      .upsert(
        {
          from_user_id: fromUserId,
          to_user_id: toUserId,
          preview: row.preview,
          from_username: row.username,
          from_avatar_url: row.avatarUrl,
          updated_at: now,
        },
        { onConflict: "from_user_id,to_user_id" },
      )
      .select("id, created_at")
      .maybeSingle();
    if (error) {
      if (!isMissingRelation(error)) {
        console.warn("[DM request] upsert failed:", error.message || error);
      }
    } else if (data) {
      row.id = data.id || row.id;
      row.createdAt = data.created_at || row.createdAt;
      remember(row);
    }
  } catch (err) {
    console.warn("[DM request] upsert failed:", err?.message || err);
  }
  return publicRequest(row);
}

async function listMessageRequests(supabase, userId) {
  const merged = new Map();
  for (const row of memory.values()) {
    if (row.toUserId === userId) merged.set(row.fromUserId, publicRequest(row));
  }
  if (!supabase || !userId) return [...merged.values()];
  try {
    const { data, error } = await supabase
      .from("dm_message_requests")
      .select("id, from_user_id, to_user_id, preview, from_username, from_avatar_url, created_at")
      .eq("to_user_id", userId);
    if (error) {
      if (!isMissingRelation(error)) {
        console.warn("[DM request] list failed:", error.message || error);
      }
      return [...merged.values()];
    }
    for (const record of data || []) {
      const row = remember({
        id: record.id,
        fromUserId: record.from_user_id,
        toUserId: record.to_user_id,
        username: record.from_username,
        avatarUrl: record.from_avatar_url,
        preview: record.preview || "",
        createdAt: record.created_at,
      });
      merged.set(row.fromUserId, publicRequest(row));
    }
  } catch (err) {
    console.warn("[DM request] list failed:", err?.message || err);
  }
  return [...merged.values()];
}

async function deleteMessageRequest(supabase, fromUserId, toUserId) {
  let prev = memory.get(pairKey(fromUserId, toUserId)) || null;
  memory.delete(pairKey(fromUserId, toUserId));
  if (supabase && fromUserId && toUserId) {
    try {
      // The deleted row comes back, so a node that never saw this request (the
      // other node, a restart) still knows it existed and when it started.
      const { data, error } = await supabase
        .from("dm_message_requests")
        .delete()
        .eq("from_user_id", fromUserId)
        .eq("to_user_id", toUserId)
        .select("id, preview, from_username, from_avatar_url, created_at");
      if (error && !isMissingRelation(error)) {
        console.warn("[DM request] delete failed:", error.message || error);
      }
      const record = Array.isArray(data) ? data[0] : data;
      if (record && !prev) {
        prev = {
          id: record.id,
          fromUserId,
          toUserId,
          username: record.from_username,
          avatarUrl: record.from_avatar_url,
          preview: record.preview || "",
          createdAt: record.created_at,
        };
      } else if (record && record.created_at) {
        // The table's start time wins over this node's first sighting.
        prev = { ...prev, id: record.id || prev.id, createdAt: record.created_at };
      }
    } catch (err) {
      console.warn("[DM request] delete failed:", err?.message || err);
    }
  }
  return publicRequest(prev);
}

/**
 * Messages written while a request is pending are stored in dm_messages like any
 * DM; history and previews stay hidden until the two are friends (dm:history,
 * dm:fetch, buildDmPreviewMaps and dmUnread are friends only). The request's
 * window starts at its first message, with slack for clock skew between this
 * node and the database.
 */
const PENDING_WINDOW_SLACK_MS = 5000;

function pendingWindowStart(since) {
  const ms = Date.parse(String(since || ""));
  if (!Number.isFinite(ms)) return null;
  return new Date(ms - PENDING_WINDOW_SLACK_MS).toISOString();
}

/** A declined (or blocked) request takes its messages with it. */
async function dropPendingRequestMessages(supabase, { fromUserId, toUserId, since } = {}) {
  const start = pendingWindowStart(since);
  if (!supabase || !fromUserId || !toUserId || !start) return 0;
  try {
    const { data, error } = await supabase
      .from("dm_messages")
      .delete()
      .eq("from_user_id", fromUserId)
      .eq("to_user_id", toUserId)
      .gte("created_at", start)
      .select("id");
    if (error) {
      console.warn("[DM request] message cleanup failed:", error.message || error);
      return 0;
    }
    return Array.isArray(data) ? data.length : 0;
  } catch (err) {
    console.warn("[DM request] message cleanup failed:", err?.message || err);
    return 0;
  }
}

/** Unread messages of an accepted request: the recipient's badge right after accepting. */
function countPendingUnread(messages, { fromUserId, since } = {}) {
  const start = pendingWindowStart(since);
  const startMs = start ? Date.parse(start) : null;
  let n = 0;
  for (const m of Array.isArray(messages) ? messages : []) {
    const sender = m?.from && typeof m.from === "object" ? m.from.id : m?.from;
    if (String(sender || m?.from_user_id || "") !== String(fromUserId || "")) continue;
    if (m.readAt || m.read_at) continue;
    if (startMs != null) {
      const at = Date.parse(m.timestamp || m.created_at || "");
      if (Number.isFinite(at) && at < startMs) continue;
    }
    n += 1;
  }
  return n;
}

function resetMessageRequests() {
  memory.clear();
}

module.exports = {
  messageRequestPreview,
  upsertMessageRequest,
  listMessageRequests,
  deleteMessageRequest,
  dropPendingRequestMessages,
  countPendingUnread,
  pendingWindowStart,
  resetMessageRequests,
  isMissingRelation,
};
