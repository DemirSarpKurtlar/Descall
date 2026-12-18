/**
 * Server rail of the new desktop navigation (owner pick draft A, docs/design/desktop-nav/
 * draft-a.*): pure rules for components/layout/desknav/DeskServerRail.jsx.
 *
 * Order: the member's own server order (servers array = listPosition order, the one drag and
 * drop writes). A folder sits where its first server is (Discord style); an empty folder goes
 * last so it stays reachable (drop a server on it). Folders start closed; which ones are open
 * is remembered on this device.
 */

export const RAIL_FOLDERS_KEY = "descall:desknav:folders-open";

function id(v) {
  return v == null ? "" : String(v);
}

/**
 * [{ kind: "server", server }, { kind: "folder", folder, servers: [...] }] in rail order.
 * A server whose folder id is unknown is shown on its own.
 */
export function buildRailItems(servers = [], folders = []) {
  const folderById = new Map((folders || []).filter((f) => f && f.id != null).map((f) => [id(f.id), f]));
  const items = [];
  const folderItems = new Map();
  for (const server of servers || []) {
    if (!server || server.id == null) continue;
    const fid = server.folderId != null ? id(server.folderId) : "";
    if (fid && folderById.has(fid)) {
      let item = folderItems.get(fid);
      if (!item) {
        item = { kind: "folder", folder: folderById.get(fid), servers: [] };
        folderItems.set(fid, item);
        items.push(item);
      }
      item.servers.push(server);
    } else {
      items.push({ kind: "server", server });
    }
  }
  const empty = [...folderById.values()]
    .filter((f) => !folderItems.has(id(f.id)))
    .sort((a, b) => (Number(a.position) || 0) - (Number(b.position) || 0));
  for (const folder of empty) items.push({ kind: "folder", folder, servers: [] });
  return items;
}

/**
 * True when a text / announcement channel of the server has unread messages. A muted server
 * never; a muted channel (or a channel under a muted category: `channelMuted(ch)`) is skipped.
 */
export function serverHasUnread(server, channelUnread = {}, muted = false, channelMuted = null) {
  if (!server || muted) return false;
  for (const ch of server.channels || []) {
    if (ch?.type !== "text" && ch?.type !== "announcement") continue;
    if ((Number(channelUnread?.[ch.id]) || 0) <= 0) continue;
    if (typeof channelMuted === "function" && channelMuted(ch)) continue;
    return true;
  }
  return false;
}

/**
 * Rail state of a tile: { unread, mentions, muted }. `mentionsOf(serverId)` and `isMuted(serverId)`
 * come from lib/serverMentions.js and the server mute store; `channelMuted(channel)` from
 * lib/serverChannelMutes.js (a channel or its category).
 * Discord rule (owner, 17 Dec 2026): a muted server shows no white unread dot, but its
 * mentions keep the red count until they are read. Level "muted" ("Hiçbiri") never counts
 * mentions (the backend does not count them; `levelOf` guards stale local counts).
 */
export function serverTileState(server, { channelUnread = {}, isMuted = () => false, mentionsOf = () => 0, channelMuted = null } = {}) {
  const muted = Boolean(isMuted(server?.id));
  const none = String(server?.notificationLevel || "").toLowerCase() === "muted";
  return {
    unread: serverHasUnread(server, channelUnread, muted, channelMuted),
    mentions: none ? 0 : Math.max(0, Number(mentionsOf(server?.id)) || 0),
    muted,
  };
}

/**
 * A channel row (desktop column, phone / old column): { unread, mentions } to draw.
 * Unread = bold + white pill, never on the open channel or a muted channel / category;
 * mentions stay red on a muted channel (Discord).
 */
export function channelRowState({ unread = 0, mentions = 0, active = false, muted = false } = {}) {
  return {
    unread: (Number(unread) || 0) > 0 && !active && !muted,
    mentions: Math.max(0, Number(mentions) || 0),
  };
}

/** The level a server acts on now: a mute makes "all" act like "mentions"; "muted" stays. */
export function effectiveServerLevel(level, serverMuted = false) {
  const lv = String(level || "all").toLowerCase();
  const known = lv === "mentions" || lv === "muted" ? lv : "all";
  return known === "all" && serverMuted ? "mentions" : known;
}

/**
 * What a plain (not mentioning me) server message does on this device: the white dot
 * (`unread`) on every level, unless the channel / category is muted or open; sound and the
 * desktop card only on the effective level "all" and not for a silent send.
 */
export function plainMessageEffects({ level = "all", channelMuted = false, active = false, silent = false } = {}) {
  if (channelMuted) return { unread: false, sound: false, card: false };
  const all = level === "all" && !silent;
  return { unread: !active, sound: !active && all, card: all };
}

/**
 * Sunucular tab of the phone tab bar (rules table #19): the red number = mentions over every
 * server; with no mention, a small white dot when any server has an unread message.
 */
export function serversTabState(servers = [], opts = {}) {
  let mentions = 0;
  let unread = false;
  for (const s of servers || []) {
    const st = serverTileState(s, opts);
    mentions += st.mentions;
    unread = unread || st.unread;
  }
  return { mentions, dot: mentions === 0 && unread };
}

/** A closed folder shows what its servers have: any unread = the dot, mentions added up. */
export function folderTileState(servers = [], opts = {}) {
  let unread = false;
  let mentions = 0;
  for (const s of servers) {
    const st = serverTileState(s, opts);
    unread = unread || st.unread;
    mentions += st.mentions;
  }
  return { unread, mentions };
}

/** Badge text: 1..99, then "99+". */
export function badgeText(n) {
  const v = Math.max(0, Math.floor(Number(n) || 0));
  if (!v) return "";
  return v > 99 ? "99+" : String(v);
}

/** Folder ids that are open on this device. */
export function readOpenFolders(storage) {
  try {
    const raw = storage?.getItem?.(RAIL_FOLDERS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(list) ? list.map(id).filter(Boolean) : []);
  } catch {
    return new Set();
  }
}

export function writeOpenFolders(storage, open) {
  try {
    storage?.setItem?.(RAIL_FOLDERS_KEY, JSON.stringify([...(open || [])].map(id).filter(Boolean).slice(0, 200)));
  } catch {
    /* storage blocked */
  }
}

/** Toggle one folder; returns the new set (never mutates the old one). */
export function toggleFolder(open, folderId) {
  const next = new Set(open || []);
  const k = id(folderId);
  if (!k) return next;
  if (next.has(k)) next.delete(k);
  else next.add(k);
  return next;
}

/**
 * Drop of a dragged server on a rail target:
 *  - on a folder tile: move into that folder;
 *  - on a server: take its place, joining its folder (or leaving the folder when the target is loose).
 * Returns { folderId: string | null | undefined (no change), order: servers[] | null }.
 */
export function railDropPlan(servers = [], draggedId, target) {
  const list = (servers || []).filter((s) => s && s.id != null);
  const dragged = list.find((s) => id(s.id) === id(draggedId));
  if (!dragged || !target) return { folderId: undefined, order: null };
  const draggedFolder = dragged.folderId != null ? id(dragged.folderId) : null;
  if (target.kind === "folder") {
    const fid = id(target.folderId);
    return { folderId: draggedFolder === fid ? undefined : fid, order: null };
  }
  const over = list.find((s) => id(s.id) === id(target.serverId));
  if (!over || id(over.id) === id(dragged.id)) return { folderId: undefined, order: null };
  const overFolder = over.folderId != null ? id(over.folderId) : null;
  const without = list.filter((s) => id(s.id) !== id(dragged.id));
  const at = without.findIndex((s) => id(s.id) === id(over.id));
  without.splice(at, 0, dragged);
  const folderId = overFolder === draggedFolder ? undefined : overFolder;
  return {
    folderId,
    // The moved server carries its new folder, so the reorder never writes the old one back.
    order: without.map((s, index) =>
      id(s.id) === id(dragged.id) && folderId !== undefined
        ? { ...s, folderId, listPosition: index }
        : { ...s, listPosition: index }
    ),
  };
}

/**
 * "N çevrimiçi" on the server column: members seen online / idle / dnd in live presence,
 * the signed-in member always (same rule as the hub hero). null = members not loaded yet.
 */
export function onlineMemberCount(members, onlineUsers, meId = null) {
  if (!Array.isArray(members)) return null;
  const list = Array.isArray(onlineUsers) ? onlineUsers : Object.values(onlineUsers || {});
  const live = new Set();
  for (const u of list) {
    const uid = u?.id ?? u?.userId;
    if (uid == null) continue;
    const st = String(u?.status || "online").toLowerCase();
    if (st === "invisible" || st === "offline") continue;
    live.add(String(uid));
  }
  let n = 0;
  for (const m of members) {
    const uid = m?.userId ?? m?.id;
    if (uid == null) continue;
    if ((meId != null && String(uid) === String(meId)) || live.has(String(uid))) n += 1;
  }
  return n;
}

/** Voice members of one server (sum over its channels' voice states). */
export function voiceMemberCount(voiceStates = {}) {
  let n = 0;
  for (const st of Object.values(voiceStates || {})) n += Array.isArray(st?.members) ? st.members.length : 0;
  return n;
}
