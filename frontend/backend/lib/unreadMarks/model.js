"use strict";

/**
 * "Okunmadı olarak işaretle" (draft A "Çizgi taşınır"): pure rules, no I/O.
 *
 * A mark says "for me, conversation X is unread from message M on". It is the reader's
 * own and never moves anyone's read state: dm_messages.read_at and group_read_state
 * (the other people's "Görüldü") stay untouched. The badge of a marked conversation is
 *   max(normal unread, others' messages at or after M, at least 1)
 * and the "Yeni mesajlar" line sits right above M. Marking a whole conversation
 * (list row) puts M on its newest message, so the badge is at least 1.
 * Client mirror: frontend/src/lib/unreadMarks.js (parity selftest).
 */

const KINDS = Object.freeze(["dm", "group", "channel"]);
const CAP = 99;
const MAX_MARKS = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isUuid = (v) => UUID.test(String(v || ""));

function markKey(kind, convId) {
  return `${kind}:${convId}`;
}

/**
 * The conversation a request names:
 *   { kind: "dm", peerId } | { kind: "group", groupId } | { kind: "channel", serverId, channelId }
 * -> { kind, convId, serverId } or null. `me` is refused as a DM peer.
 */
function targetOf(body, me = null) {
  const b = body && typeof body === "object" ? body : {};
  const kind = String(b.kind || "");
  if (kind === "dm") {
    const peerId = String(b.peerId || b.id || "");
    if (!isUuid(peerId) || (me && peerId === String(me))) return null;
    return { kind, convId: peerId.toLowerCase(), serverId: null };
  }
  if (kind === "group") {
    const groupId = String(b.groupId || b.id || "");
    if (!isUuid(groupId)) return null;
    return { kind, convId: groupId.toLowerCase(), serverId: null };
  }
  if (kind === "channel") {
    const serverId = String(b.serverId || "");
    const channelId = String(b.channelId || b.id || "");
    if (!isUuid(serverId) || !isUuid(channelId)) return null;
    return { kind, convId: channelId.toLowerCase(), serverId: serverId.toLowerCase() };
  }
  return null;
}

/** lib/messageScope.js params for a target. */
function scopeParams(target) {
  if (!target) return null;
  if (target.kind === "dm") return { kind: "dm", peerId: target.convId };
  if (target.kind === "group") return { kind: "group", groupId: target.convId };
  return { kind: "channel", serverId: target.serverId, channelId: target.convId };
}

/** Optional message id: null = the whole conversation (newest message). */
function messageIdOf(body) {
  const raw = body && typeof body === "object" ? body.messageId : null;
  if (raw == null || raw === "") return { ok: true, id: null };
  return isUuid(raw) ? { ok: true, id: String(raw).toLowerCase() } : { ok: false };
}

/** Unread count of a mark: others' messages at or after the marked one, at least 1, capped. */
function countFrom(n) {
  const v = Math.floor(Number(n) || 0);
  return Math.min(CAP, Math.max(1, v));
}

/** Count rows (oldest..newest or any order) the way the store does: created_at >= fromAt, author != me. */
function countRows(rows, { fromAt, me, authorCol }) {
  const from = Date.parse(fromAt);
  let n = 0;
  for (const r of rows || []) {
    const at = Date.parse(r?.created_at);
    if (!Number.isFinite(at) || !Number.isFinite(from) || at < from) continue;
    if (me && String(r?.[authorCol] || "") === String(me)) continue;
    n += 1;
  }
  return countFrom(n);
}

/** Badge shown for a conversation. */
function effectiveUnread(normal, mark) {
  const base = Math.max(0, Math.floor(Number(normal) || 0));
  if (!mark) return base;
  return Math.min(CAP, Math.max(base, countFrom(mark.count)));
}

/** DB row -> what the app gets. */
function publicMark(row, count) {
  if (!row) return null;
  return {
    key: markKey(row.kind, row.conv_id),
    kind: row.kind,
    id: row.conv_id,
    serverId: row.server_id || null,
    fromId: row.from_message_id,
    fromAt: row.from_at,
    count: countFrom(count),
    at: row.updated_at || row.created_at || null,
  };
}

/** Event payload when a mark goes away. */
function clearedMark(target) {
  return { key: markKey(target.kind, target.convId), kind: target.kind, id: target.convId, serverId: target.serverId || null, cleared: true };
}

function isMissingTable(error) {
  const code = String(error?.code || "");
  const text = `${error?.message || ""} ${error?.details || ""}`;
  return code === "PGRST205" || code === "42P01" || /conversation_unread_marks/.test(text) && /not find|does not exist/i.test(text);
}

/** Merge marks into a { convId: count } map of one kind (native glance, widgets). */
function overlayCounts(counts, marks, kind) {
  const out = { ...(counts || {}) };
  for (const m of marks || []) {
    if (!m || m.kind !== kind) continue;
    out[m.id] = effectiveUnread(out[m.id], m);
  }
  return out;
}

module.exports = {
  KINDS,
  CAP,
  MAX_MARKS,
  isUuid,
  markKey,
  targetOf,
  scopeParams,
  messageIdOf,
  countFrom,
  countRows,
  effectiveUnread,
  publicMark,
  clearedMark,
  isMissingTable,
  overlayCounts,
};
