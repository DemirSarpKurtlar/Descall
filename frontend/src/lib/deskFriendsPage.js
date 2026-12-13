/**
 * Arkadaşlar page of the new desktop navigation (draft A, lib/deskNav.js): with the new
 * left column the friends list, requests, Etkinlik and Aramalar live in the main area as
 * three tabs of one page (components/layout/desknav/DeskFriendsPage.jsx). Pure rules.
 */

export const DESK_FRIENDS_TABS = ["friends", "activity", "calls"];

/** The page shows for the three views while no conversation is open, only under deskNav. */
export function showDeskFriendsPage({ deskNav = false, activeView, conversationOpen = false } = {}) {
  return Boolean(deskNav) && !conversationOpen && DESK_FRIENDS_TABS.includes(activeView);
}

/** Tab for a view ("friends" when the view is not one of the three). */
export function deskFriendsTab(activeView) {
  return DESK_FRIENDS_TABS.includes(activeView) ? activeView : "friends";
}

/** Next tab for an arrow key in the segmented control (wraps), or null for other keys. */
export function deskFriendsTabKey(current, key) {
  const i = Math.max(0, DESK_FRIENDS_TABS.indexOf(current));
  const n = DESK_FRIENDS_TABS.length;
  if (key === "ArrowRight") return DESK_FRIENDS_TABS[(i + 1) % n];
  if (key === "ArrowLeft") return DESK_FRIENDS_TABS[(i - 1 + n) % n];
  if (key === "Home") return DESK_FRIENDS_TABS[0];
  if (key === "End") return DESK_FRIENDS_TABS[n - 1];
  return null;
}

/** Badge on the Arkadaşlar tab: incoming friend + message requests. */
export function deskFriendsBadge({ friendRequests, messageRequests } = {}) {
  const a = Array.isArray(friendRequests) ? friendRequests.length : 0;
  const b = Array.isArray(messageRequests) ? messageRequests.length : 0;
  return a + b;
}

/**
 * Status of a friend for the dot and the subtitle. `statusOf(id)` = the live status from
 * the presence list or null. Invisible reads as offline to others.
 */
export function friendDotStatus(raw) {
  const s = String(raw || "").toLowerCase();
  if (s === "online" || s === "idle" || s === "dnd") return s;
  if (s === "away") return "idle";
  if (s === "busy") return "dnd";
  return "offline";
}

/** STATUS_META label key for a dot status (lib/presence.js labels). */
export function friendStatusLabel(status) {
  if (status === "idle") return "Idle";
  if (status === "dnd") return "Do Not Disturb";
  if (status === "online") return "Online";
  return "Offline";
}

/** Subtitle under a friend's name: their custom status, else the status label (caller translates). */
export function friendSubtitle(friend, status, t = (s) => s) {
  const custom = String(friend?.customStatus || friend?.custom_status || "").trim();
  if (custom) return custom;
  return t(friendStatusLabel(status));
}
