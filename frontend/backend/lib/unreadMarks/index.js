"use strict";

/**
 * "Okunmadı olarak işaretle" (draft A "Çizgi taşınır"): the reader's own unread marks.
 *
 *   list(userId)            -> { ready, marks: [publicMark] }  (counts read live, 15 s cache)
 *   set(userId, body, io)   -> { mark }   body = target + optional messageId
 *   clear(userId, body, io) -> { cleared }
 *
 * Access follows the history rules (lib/messageScope.js): DM = accepted friend, group =
 * member (or removed with read_until), channel = VIEW_CHANNEL + READ_MESSAGE_HISTORY with
 * the channel loaded inside its server (another server's channel = 404). The marked
 * message must belong to that conversation. dm_messages.read_at and group_read_state are
 * never written here, so nobody's "Görüldü" moves. A channel mark also raises the
 * channel's own unread_count (server_channel_reads, per user) so /servers/me/unread and
 * the white dot follow before the app has its marks.
 * Every change goes to the user's devices (socket room user:<id>, event unread:mark).
 * Before supabase/migrations/20261219d_mark_unread.sql: list answers ready:false,
 * writes throw 503 not_ready.
 */

const supabase = require("../../db/supabase");
const { resolveConversationScope } = require("../messageScope");
const { createCachedLoader } = require("../dbLoad/cachedLoader");
const model = require("./model");

const TABLE = "conversation_unread_marks";
const RETRY_MS = 10 * 60 * 1000;
const COLS = "kind, conv_id, server_id, from_message_id, from_at, created_at, updated_at";
let missingAt = 0;

function fail(status, code) {
  return Object.assign(new Error(code), { status, code });
}

function tableReady() {
  return !missingAt || Date.now() - missingAt > RETRY_MS;
}

function noteMissing(error) {
  if (!model.isMissingTable(error)) return false;
  if (!missingAt) console.warn(`[unreadMarks] ${TABLE} missing; marks are off until the migration runs`);
  missingAt = Date.now();
  return true;
}

/** Scope for a target, or a 404 (not visible, not a friend, other server's channel). */
async function scopeFor(userId, target) {
  const scope = await resolveConversationScope(model.scopeParams(target), userId);
  if (!scope?.table) {
    if (scope?.status === 400) throw fail(400, "BAD_REQUEST");
    throw fail(404, "NOT_FOUND");
  }
  return scope;
}

async function anchorOf(scope, messageId) {
  let q = scope.scope(supabase.from(scope.table).select(`id, ${scope.authorCol}, created_at`));
  if (messageId) {
    const { data, error } = await q.eq("id", messageId).maybeSingle();
    if (error) throw error;
    return data || null;
  }
  const { data, error } = await q.order("created_at", { ascending: false }).limit(1);
  if (error) throw error;
  return Array.isArray(data) ? data[0] || null : data || null;
}

async function countSince(scope, fromAt, userId) {
  const { data, error } = await scope
    .scope(supabase.from(scope.table).select(`id, ${scope.authorCol}, created_at`))
    .gte("created_at", fromAt)
    .neq(scope.authorCol, userId)
    .limit(model.CAP);
  if (error) throw error;
  return model.countFrom((data || []).length);
}

function emit(io, userId, payload) {
  try {
    io?.to?.(`user:${userId}`)?.emit?.("unread:mark", payload);
  } catch {
    /* socket layer down: the other devices catch up on their next list */
  }
}

async function readRows(userId) {
  const { data, error } = await supabase
    .from(TABLE)
    .select(COLS)
    .eq("user_id", userId)
    .order("updated_at", { ascending: false })
    .limit(model.MAX_MARKS);
  if (error) {
    if (noteMissing(error)) return null;
    throw error;
  }
  missingAt = 0;
  return data || [];
}

async function buildList(userId) {
  if (!tableReady()) return { ready: false, marks: [] };
  const rows = await readRows(userId);
  if (rows === null) return { ready: false, marks: [] };
  const marks = [];
  const gone = [];
  for (const row of rows) {
    const target = { kind: row.kind, convId: row.conv_id, serverId: row.server_id || null };
    try {
      const scope = await scopeFor(userId, target);
      marks.push(model.publicMark(row, await countSince(scope, row.from_at, userId)));
    } catch (err) {
      // Not a friend / member any more, or the channel is hidden: the mark goes.
      if (err?.status === 404 || err?.status === 400) gone.push(target);
      else marks.push(model.publicMark(row, 1));
    }
  }
  for (const t of gone) void removeRow(userId, t).catch(() => {});
  return { ready: true, marks };
}

const listCache = createCachedLoader({
  name: "unreadMarks",
  ttlMs: process.env.NODE_ENV === "test" ? 0 : 15_000,
  staleMs: 120_000,
  max: 5000,
  load: (userId) => buildList(String(userId)),
});

async function list(userId) {
  if (!model.isUuid(userId)) return { ready: tableReady(), marks: [] };
  return listCache.get(String(userId));
}

async function removeRow(userId, target) {
  const { error } = await supabase
    .from(TABLE)
    .delete()
    .eq("user_id", userId)
    .eq("kind", target.kind)
    .eq("conv_id", target.convId);
  if (error) {
    if (noteMissing(error)) throw fail(503, "not_ready");
    throw error;
  }
}

/** Channel mark: the channel's own per-user unread_count follows (never read state of others). */
async function raiseChannelCount(userId, target, count) {
  try {
    const { data } = await supabase
      .from("server_channel_reads")
      .select("unread_count")
      .eq("user_id", userId)
      .eq("channel_id", target.convId)
      .maybeSingle();
    const cur = Math.max(0, Number(data?.unread_count) || 0);
    if (cur >= count) return;
    const row = { user_id: userId, channel_id: target.convId, unread_count: count };
    if (data) {
      await supabase.from("server_channel_reads").update({ unread_count: count }).eq("user_id", userId).eq("channel_id", target.convId);
    } else {
      await supabase.from("server_channel_reads").upsert(row, { onConflict: "user_id,channel_id" });
    }
  } catch (err) {
    console.warn("[unreadMarks] channel count:", err?.message || err);
  }
}

async function set(userId, body, io) {
  if (!tableReady()) throw fail(503, "not_ready");
  const target = model.targetOf(body, userId);
  if (!target) throw fail(400, "BAD_REQUEST");
  const mid = model.messageIdOf(body);
  if (!mid.ok) throw fail(400, "BAD_REQUEST");
  const scope = await scopeFor(userId, target);
  const anchor = await anchorOf(scope, mid.id);
  if (!anchor) throw fail(mid.id ? 404 : 422, mid.id ? "NOT_FOUND" : "EMPTY");
  const now = new Date().toISOString();
  const row = {
    user_id: userId,
    kind: target.kind,
    conv_id: target.convId,
    server_id: target.serverId,
    from_message_id: String(anchor.id),
    from_at: anchor.created_at,
    updated_at: now,
  };
  const { data, error } = await supabase.from(TABLE).upsert(row, { onConflict: "user_id,kind,conv_id" }).select(COLS).maybeSingle();
  if (error) {
    if (noteMissing(error)) throw fail(503, "not_ready");
    throw error;
  }
  listCache.invalidate(userId);
  const count = await countSince(scope, anchor.created_at, userId).catch(() => 1);
  const mark = model.publicMark(data || { ...row, created_at: now }, count);
  if (target.kind === "channel") await raiseChannelCount(userId, target, mark.count);
  emit(io, userId, mark);
  return { mark };
}

async function clear(userId, body, io) {
  if (!tableReady()) throw fail(503, "not_ready");
  const target = model.targetOf(body, userId);
  if (!target) throw fail(400, "BAD_REQUEST");
  await removeRow(userId, target);
  listCache.invalidate(userId);
  const out = model.clearedMark(target);
  emit(io, userId, out);
  return { cleared: out };
}

/** Marks of one kind as { convId: count } (native glance); {} when off or failing. */
async function countsOf(userId, kind) {
  try {
    const { marks } = await list(userId);
    return model.overlayCounts({}, marks, kind);
  } catch {
    return {};
  }
}

function __resetForTests() {
  missingAt = 0;
  listCache.clear();
}

module.exports = { list, set, clear, countsOf, TABLE, __resetForTests, _cache: listCache };
