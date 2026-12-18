/**
 * Server mentions per channel (desktop navigation draft A, docs/design/desktop-nav/draft-a.*):
 * the red number on a server tile in the rail and on a channel row of the open server.
 * A plain unread message only bolds the row; a mention (an @name, a role the member holds,
 * @everyone / @here: the server decides who was pinged) counts here.
 *
 * Fed by the socket handlers in App.jsx (mention:received) and
 * socket/bindServerSocketHandlers.js (server_channel notify with mentioned: true), deduped by
 * message id, so the two paths of one ping count once. A channel's count is cleared when it
 * becomes the open channel, or when its unread count drops to 0 (read on another device,
 * "Okundu olarak işaretle"). The server keeps a counter too (server_channel_reads.mention_count,
 * GET /api/servers/me/unread `mentions`): seedServerMentions() loads it at start / reconnect,
 * so the red count survives a restart and shows on every device.
 */

const byChannel = new Map(); // channelId -> { serverId, base: number (from the server), ids: Set<string> }
const seen = new Set(); // message ids already counted once (bounded)
const SEEN_MAX = 600;
const listeners = new Set();
let version = 0;
let anon = 0;

function key(v) {
  return v == null || v === "" ? "" : String(v);
}

function emit() {
  version += 1;
  for (const fn of [...listeners]) {
    try {
      fn(version);
    } catch {
      /* a listener must not break the others */
    }
  }
}

function remember(id) {
  seen.add(id);
  if (seen.size > SEEN_MAX) seen.delete(seen.values().next().value);
}

/**
 * Count one mention. Returns true when it was new (a message id is counted once, even after
 * its channel was cleared: a late second socket event of the same ping must not bring it back).
 */
export function noteServerMention({ serverId, channelId, messageId } = {}) {
  const sid = key(serverId);
  const cid = key(channelId);
  if (!sid || !cid) return false;
  const mid = key(messageId) || `anon:${cid}:${(anon += 1)}`;
  if (seen.has(mid)) return false;
  remember(mid);
  let row = byChannel.get(cid);
  if (!row) {
    row = { serverId: sid, base: 0, ids: new Set() };
    byChannel.set(cid, row);
  }
  row.serverId = sid;
  row.ids.add(mid);
  emit();
  return true;
}

/** Drop a channel's mentions (it was opened or read). */
export function clearChannelMentions(channelId) {
  const cid = key(channelId);
  if (!cid || !byChannel.has(cid)) return false;
  byChannel.delete(cid);
  emit();
  return true;
}

function countOf(row) {
  return row ? (Number(row.base) || 0) + row.ids.size : 0;
}

export function mentionsForChannel(channelId) {
  return countOf(byChannel.get(key(channelId)));
}

/**
 * Server counts ({ channelId: n }) replace what this device counted for those channels;
 * channels the server no longer lists were read elsewhere and are cleared.
 * `serverOf(channelId)` names the channel's server (null = unknown channel, skipped).
 */
export function seedServerMentions(counts = {}, serverOf = () => null) {
  const next = new Map();
  for (const [cid, n] of Object.entries(counts || {})) {
    const c = key(cid);
    const sid = key(serverOf(c));
    const v = Math.max(0, Math.floor(Number(n) || 0));
    if (!c || !sid || !v) continue;
    next.set(c, { serverId: sid, base: v, ids: new Set() });
  }
  byChannel.clear();
  for (const [c, row] of next) byChannel.set(c, row);
  emit();
}

export function mentionsForServer(serverId) {
  const sid = key(serverId);
  if (!sid) return 0;
  let n = 0;
  for (const row of byChannel.values()) if (row.serverId === sid) n += countOf(row);
  return n;
}

/**
 * Clearing rules, run when the open channel or the unread counts change:
 * the open channel is read; a channel whose unread count went from > 0 to 0 was read
 * somewhere. A channel that never had an unread count keeps its mention (the unread bump of
 * the same socket event may land a render later).
 */
export function syncServerMentions({ activeChannelId = null, channelUnread = {}, prevUnread = null } = {}) {
  let changed = false;
  const active = key(activeChannelId);
  for (const cid of [...byChannel.keys()]) {
    const now = Number(channelUnread?.[cid]) || 0;
    const before = prevUnread ? Number(prevUnread[cid]) || 0 : 0;
    if ((active && cid === active) || (before > 0 && now === 0)) {
      byChannel.delete(cid);
      changed = true;
    }
  }
  if (changed) emit();
  return changed;
}

export function subscribeServerMentions(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function serverMentionsVersion() {
  return version;
}

/** Tests only. */
export function resetServerMentions() {
  byChannel.clear();
  seen.clear();
  listeners.clear();
  version = 0;
  anon = 0;
}
