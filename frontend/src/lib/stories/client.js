/**
 * The story calls the viewer and the composer make. Every call goes to the stories API module
 * (src/api/stories.js) when it exports the function, else straight to the REST path of the build
 * spec (docs/design/in-app-stories/BUILD_SPEC.md), so the windows never depend on one export name.
 */
import * as api from "../../api/stories.js";
import { authedRequest } from "../../api/authedHttp";
import * as store from "./store.js";

const enc = encodeURIComponent;
const pick = (...names) => {
  for (const n of names) if (typeof api[n] === "function") return api[n];
  return null;
};

export function fetchUserStories(userId) {
  const fn = pick("getUserStories", "fetchUserStories");
  return fn ? fn(userId) : authedRequest(`/api/stories/user/${enc(userId)}`);
}
export function removeStory(id) {
  const fn = pick("deleteStory", "removeStory");
  return fn ? fn(id) : authedRequest(`/api/stories/${enc(id)}`, { method: "DELETE" });
}
export function sendReaction(id, reaction) {
  const fn = pick("reactStory", "reactToStory", "sendStoryReaction");
  return fn ? fn(id, reaction) : authedRequest(`/api/stories/${enc(id)}/react`, { method: "POST", body: { reaction } });
}
export function sendReply(id, text) {
  const fn = pick("replyStory", "replyToStory", "sendStoryReply");
  return fn ? fn(id, text) : authedRequest(`/api/stories/${enc(id)}/reply`, { method: "POST", body: { text } });
}
export function fetchViewers(id) {
  const fn = pick("getStoryViewers", "fetchStoryViewers");
  return fn ? fn(id) : authedRequest(`/api/stories/${enc(id)}/viewers`);
}
export function muteUser(userId) {
  const fn = pick("muteStoryUser", "muteStories");
  return fn ? fn(userId) : authedRequest(`/api/stories/mutes/${enc(userId)}`, { method: "PUT", body: {} });
}
export function unmuteUser(userId) {
  const fn = pick("unmuteStoryUser", "unmuteStories");
  return fn ? fn(userId) : authedRequest(`/api/stories/mutes/${enc(userId)}`, { method: "DELETE" });
}

// ---- feed store helpers -----------------------------------------------------------------------
// The feed store (lib/stories/store.js) may offer optimistic edits; when it does, they keep the
// rings and the strip right at once, otherwise the feed is reloaded.
const storeFn = (name) => (typeof store[name] === "function" ? store[name] : null);

/** Reload the feed now (the store's 60 s focus floor does not apply to our own changes). */
export function reloadFeed() {
  try {
    return store.refreshStories({ force: true });
  } catch {
    return null;
  }
}

/** A story of ours was deleted. */
export function forgetStory(storyId, userId = null) {
  const fn = storeFn("removeStoryLocal");
  if (fn) fn(storyId, userId);
  else reloadFeed();
}

/** A story was just shared (POST answer). */
export function rememberStory(story) {
  const fn = storeFn("addOwnStory");
  if (fn && story?.id) fn(story);
  reloadFeed();
}

/**
 * Mute a friend's stories. When the store owns muting (optimistic + its own "Geri al" toast)
 * it does everything and this returns { toast: false }; otherwise the API is called here and
 * the caller shows the toast.
 */
export async function muteFriend(user) {
  const fn = storeFn("muteStories");
  if (fn) {
    const ok = await fn(user);
    if (ok === false) throw new Error("mute_failed");
    return { toast: false };
  }
  await muteUser(user?.id);
  reloadFeed();
  return { toast: true };
}
export async function unmuteFriend(userId) {
  const fn = storeFn("unmuteStories");
  if (fn) return fn(userId, { silent: true });
  await unmuteUser(userId);
  reloadFeed();
  return true;
}

/** Store snapshot -> { ready, loading, me, people } (works with both snapshot shapes). */
export function feedOf(snap) {
  if (snap && snap.feed && typeof snap.feed === "object") {
    return {
      ready: Boolean(snap.feed.ready),
      loading: !snap.loaded,
      me: snap.feed.me || { stories: [] },
      people: Array.isArray(snap.people) ? snap.people : snap.feed.people || [],
    };
  }
  return snap || { ready: false, loading: false, me: { stories: [] }, people: [] };
}
