/**
 * "Okunmadı olarak işaretle" (owner pick draft A "Çizgi taşınır", docs/design/mark-unread/).
 * Pure rules, mirror of backend/lib/unreadMarks/model.js (parity in the selftest).
 *
 * A mark = "for me this chat is unread from message M on". It is mine only: it never
 * rolls back anyone's read state ("Görüldü" stays). The badge of a marked chat is
 *   max(normal unread, others' messages at or after M, at least 1)
 * and the red "Yeni mesajlar" line sits right above M. A list row marks the whole chat:
 * the line goes above the newest message, the badge is at least 1. The mark stays while
 * the chat is open; it goes when the chat is opened again or with "Okundu işaretle".
 */

export const CAP = 99;
export const KINDS = Object.freeze(["dm", "group", "channel"]);
/** Window event: open a message's "mark unread" from outside React trees (shortcut sheet docs). */
export const MARK_UNREAD_EVENT = "descall:mark-unread";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isMarkableId = (v) => UUID.test(String(v || ""));

export function markKey(kind, id) {
  return `${kind}:${id}`;
}

/** Request body for a target (same shape the server reads). */
export function targetBody(target) {
  if (!target?.kind || !target?.id) return null;
  if (target.kind === "dm") return { kind: "dm", peerId: String(target.id) };
  if (target.kind === "group") return { kind: "group", groupId: String(target.id) };
  if (target.kind === "channel") return target.serverId ? { kind: "channel", serverId: String(target.serverId), channelId: String(target.id) } : null;
  return null;
}

export function countFrom(n) {
  const v = Math.floor(Number(n) || 0);
  return Math.min(CAP, Math.max(1, v));
}

const authorOf = (m) => String(m?.from?.id ?? m?.sender_id ?? m?.from_user_id ?? m?.userId ?? "");

/** Index of the marked message in a loaded list (-1 when it is not loaded). */
export function markIndex(messages, fromId) {
  if (!fromId || !Array.isArray(messages)) return -1;
  const want = String(fromId);
  for (let i = messages.length - 1; i >= 0; i -= 1) if (String(messages[i]?.id) === want) return i;
  return -1;
}

/** Badge from the loaded messages: others' messages at or after the marked one, at least 1. null = not loaded. */
export function countLoaded(messages, fromId, myId) {
  const at = markIndex(messages, fromId);
  if (at < 0) return null;
  const mine = myId == null ? "" : String(myId);
  let n = 0;
  for (let i = at; i < messages.length; i += 1) {
    if (mine && authorOf(messages[i]) === mine) continue;
    n += 1;
  }
  return countFrom(n);
}

export function effectiveUnread(normal, mark) {
  const base = Math.max(0, Math.floor(Number(normal) || 0));
  if (!mark) return base;
  return Math.min(CAP, Math.max(base, countFrom(mark.count)));
}

/** { convId: count } of one kind with the marks laid over (badges, rail, tab bar, tray). */
export function overlayCounts(counts, marks, kind) {
  const src = counts || {};
  let out = null;
  for (const key in marks || {}) {
    const m = marks[key];
    if (!m || m.kind !== kind) continue;
    const next = effectiveUnread(src[m.id], m);
    if (next === (src[m.id] || 0)) continue;
    if (!out) out = { ...src };
    out[m.id] = next;
  }
  return out || src;
}

/** Store map + a server event (mark or { cleared }). Returns the same map when nothing changed. */
export function applyMarkEvent(marks, payload) {
  const cur = marks || {};
  if (!payload?.key) return cur;
  if (payload.cleared) {
    if (!cur[payload.key]) return cur;
    const next = { ...cur };
    delete next[payload.key];
    return next;
  }
  if (!KINDS.includes(payload.kind) || !payload.id || !payload.fromId) return cur;
  const mark = {
    key: payload.key,
    kind: payload.kind,
    id: String(payload.id),
    serverId: payload.serverId ? String(payload.serverId) : null,
    fromId: String(payload.fromId),
    fromAt: payload.fromAt || null,
    count: countFrom(payload.count),
    at: payload.at || null,
  };
  const old = cur[payload.key];
  if (old && old.fromId === mark.fromId && old.count === mark.count && old.serverId === mark.serverId) return cur;
  return { ...cur, [payload.key]: mark };
}

/** A new message from someone else in a marked chat: one more unread. */
export function bumpMark(marks, key) {
  const m = marks?.[key];
  if (!m) return marks || {};
  const count = Math.min(CAP, (m.count || 1) + 1);
  if (count === m.count) return marks;
  return { ...marks, [key]: { ...m, count } };
}

/** The open chat's count follows what is loaded (my own messages are never counted). */
export function syncLoaded(marks, key, messages, myId) {
  const m = marks?.[key];
  if (!m) return marks || {};
  const n = countLoaded(messages, m.fromId, myId);
  if (n == null || n === m.count) return marks;
  return { ...marks, [key]: { ...m, count: n } };
}

/** marks list from GET /api/unread-marks -> map. */
export function marksFromList(list) {
  let out = {};
  for (const m of Array.isArray(list) ? list : []) out = applyMarkEvent(out, m);
  return out;
}

/**
 * The open chat's "Yeni mesajlar" marker for MessageList: the line above `fromId`.
 * { key, count, fromId, fromAt, marked }.
 */
export function markerFor(mark) {
  if (!mark) return null;
  return { key: mark.key, count: countFrom(mark.count), fromId: mark.fromId, fromAt: mark.fromAt, marked: true };
}

/** Separator row index: the marked message when loaded, else the count rule (lib/unreadJump). */
export function separatorIndex(messages, fromId, fallback) {
  const at = markIndex(messages, fromId);
  return at >= 0 ? at : fallback;
}

/** Optimistic mark for a message before the server answers. */
export function localMark(target, message, messages, myId) {
  const id = message?.id ? String(message.id) : "";
  if (!target?.kind || !target?.id || !isMarkableId(id)) return null;
  const list = Array.isArray(messages) ? messages : [];
  const count = countLoaded(list, id, myId) ?? 1;
  return {
    key: markKey(target.kind, target.id),
    kind: target.kind,
    id: String(target.id),
    serverId: target.serverId ? String(target.serverId) : null,
    fromId: id,
    fromAt: message.timestamp || message.created_at || message.createdAt || null,
    count,
    at: new Date().toISOString(),
  };
}

/** The newest real message of a list (the whole-chat mark puts the line above it). */
export function newestMessage(messages) {
  const list = Array.isArray(messages) ? messages : [];
  for (let i = list.length - 1; i >= 0; i -= 1) if (isMarkableId(list[i]?.id)) return list[i];
  return null;
}
