/**
 * Last loaded member list per server, kept in memory so the typing strip
 * (lib/typingPeople.js) can find a typer's photo and server nickname without a
 * request of its own. ServerMembersPanel writes it after every load; nothing
 * subscribes (ChatPanel reads it when the typing set changes). Small: at most
 * MAX_SERVERS lists, oldest dropped first; never persisted.
 */

const MAX_SERVERS = 12;
const lists = new Map();

/** @param {string} serverId @param {object[]} members rows of GET /servers/:id/members */
export function noteServerMembers(serverId, members) {
  if (!serverId || !Array.isArray(members)) return;
  const key = String(serverId);
  lists.delete(key);
  lists.set(
    key,
    members
      .filter((m) => m && (m.userId || m.id))
      .map((m) => ({
        id: String(m.userId ?? m.id),
        username: m.username || "",
        nickname: m.nickname || "",
        displayName: m.displayName || m.display_name || "",
        avatarUrl: m.avatarUrl || m.avatar_url || "",
      }))
  );
  while (lists.size > MAX_SERVERS) lists.delete(lists.keys().next().value);
}

/** @returns {{ id: string, username: string, nickname: string, displayName: string, avatarUrl: string }[]} */
export function serverMembersOf(serverId) {
  return (serverId && lists.get(String(serverId))) || [];
}

/** Server nickname of a member, or "". */
export function serverNicknameOf(serverId, userId) {
  if (!serverId || userId == null) return "";
  const row = serverMembersOf(serverId).find((m) => m.id === String(userId));
  return row?.nickname || "";
}
