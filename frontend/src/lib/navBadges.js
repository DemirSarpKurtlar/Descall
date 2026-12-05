/**
 * The red count badges of the main navigation, one map for every surface: the
 * desktop rail (NavigationRail), the iPhone / Android glass tab bar
 * (GlassTabBar + the native iOS tab bar) and the classic mobile tab bar.
 *
 * Owner report (Dec 2026, "gelen arkadaş isteklerinin simgesi burda kırmızı 1
 * olarak gözükmüyor diğer kısımlarda olduğu gibi"): the friends count was only
 * added for the glass tab bar, so the desktop rail's Arkadaşlar icon never showed
 * a pending request. Friends = incoming friend requests + message requests, the
 * same number the Arkadaşlar list header shows (ServerSidebar).
 */

function sumCounts(map) {
  let sum = 0;
  for (const value of Object.values(map || {})) {
    const count = Number(value) || 0;
    if (count > 0) sum += count;
  }
  return sum;
}

function listLength(list) {
  return Array.isArray(list) ? list.length : 0;
}

export function pendingFriendBadge({ friendRequests, messageRequests } = {}) {
  return listLength(friendRequests) + listLength(messageRequests);
}

/** pendingFriends: pendingFriendBadge(...) (a number, so callers can memo on it). */
export function buildNavBadges({ dmUnread, groupUnread, channelUnread, pendingFriends = 0 } = {}) {
  const friends = Number(pendingFriends) || 0;
  return {
    chat: sumCounts(dmUnread),
    groups: sumCounts(groupUnread),
    servers: sumCounts(channelUnread),
    friends: friends > 0 ? friends : 0,
  };
}

/** Text inside a badge: nothing for 0, "99+" past 99. */
export function badgeLabel(count) {
  const n = Number(count) || 0;
  if (n <= 0) return "";
  return n > 99 ? "99+" : String(n);
}
