/** Most quick-dial cards the Calls view draws in its horizontal strip. */
export const QUICK_DIAL_MAX = 12;

/**
 * Pure: friends that can be called right now (online / idle / dnd) for the
 * Calls view quick dial. `onlineFriends` is capped for the strip, `onlineCount`
 * is the real number for the "{count} online" label next to it.
 */
export function quickDialFriends(friends, statusOf, max = QUICK_DIAL_MAX) {
  const list = Array.isArray(friends) ? friends : [];
  const reachable = list.filter((f) => {
    if (!f || f.id == null) return false;
    const st = statusOf(f.id);
    return Boolean(st) && st !== "offline" && st !== "invisible";
  });
  return { onlineFriends: reachable.slice(0, Math.max(0, max)), onlineCount: reachable.length };
}
