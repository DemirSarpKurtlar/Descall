/**
 * In-app stories feed store (draft B, docs/design/in-app-stories/BUILD_SPEC.md).
 * One GET /api/stories/feed per session, then socket updates (story:new / story:deleted /
 * story:viewed), a refetch on window focus at most every 60 s, and one timer that sleeps
 * until the next story expires (no polling). Every ring in the app reads `useStoryRing`,
 * a per-user string selector, so a change re-renders only the avatars whose ring changed.
 *
 * Exported API (the viewer / composer build against these exact names):
 *
 *   subscribeStories(fn) -> unsubscribe()            listen to every change
 *   getStoriesState() -> Snapshot                     current snapshot (stable until a change)
 *     Snapshot = { ready, loaded, meId, feed, people, newCount, upload, version }
 *       feed    = server feed after optimistic edits ({ ready, me: { stories }, people })
 *       people  = feed.people in strip / viewer order (unseen, seen, muted last)
 *       upload  = { active, progress (0..1 | null), phase ("upload" | "processing"), kind } | null
 *   useStoryFeed() -> Snapshot                        React hook over the snapshot
 *   useStoryRing(userId) -> "none" | "unseen" | "seen" | "own-none" | "own" | "uploading"
 *   useStoryPerson(userId) -> { user, stories, latestAt, allSeen, muted } | null
 *   useStoryUpload() -> Snapshot.upload
 *   markStorySeen(storyId) -> void                    optimistic seen + POST /:id/view once per story
 *   refreshStories({ force = false } = {}) -> Promise<Snapshot>   reload the feed (60 s floor unless forced)
 *   attachStoriesSocket(socket, meId) -> cleanup()   wire story:* events (App.jsx, on every new socket)
 *   setStoriesMe(meId) -> void                        who "me" is (own ring states)
 *   resetStories() -> void                            sign-out: forget everything
 *   openStoryViewer({ userId, storyId? } = {})        dispatches window "descall:story-view" { detail: { userId, storyId } };
 *                                                     storyId alone (deep link /?story=<id>): owner looked up in the
 *                                                     feed (waits for its first load, max 8 s); userId null if unknown
 *   ownerOfStory(storyId) -> userId | null            owner of a story in the current feed
 *   openStoryComposer({ kind? } = {})                 dispatches window "descall:story-compose" { detail: { kind } }
 *   setUploadState(patch | null)                      own uploading ring + "Hikâyen paylaşılıyor · %64" bar;
 *                                                     patch = { active, progress, phase, kind } (merged), null = done
 *   addOwnStory(story) / removeStoryLocal(storyId, userId?)   after a POST / DELETE
 *   muteStories(user, { silent, icon }) / unmuteStories(userId, { silent })  optimistic mute + "… sessize alındı · Geri al" toast
 *   onStoryViewed(fn) -> unsubscribe()               fn({ storyId, viewer, reaction, replied }) for the owner's open viewer
 *
 * When the server says `ready: false` or the feed cannot load, every ring is "none" and the
 * strip renders nothing: the app looks exactly like it did before stories.
 */
import { useSyncExternalStore } from "react";
import { getStoryFeed, muteStoryUser, unmuteStoryUser, viewStory } from "../../api/stories";
import {
  addOwnStory as addOwnStoryToFeed,
  applyMute,
  applySeen,
  newPeopleCount,
  nextExpiry,
  orderPeople,
  pruneExpired,
  removeStory,
  ringIndex,
} from "./model";
import { showToast } from "../toastBus";
import { t as tRuntime, getLocale } from "../../i18n/runtime";
import { trGenitive } from "../trSuffix";

const FOCUS_FLOOR_MS = 60000;
const NEW_DEBOUNCE_MS = 400;

const EMPTY_FEED = Object.freeze({ ready: false, me: { stories: [] }, people: [] });

let feed = EMPTY_FEED;
let loaded = false;
let meId = null;
let upload = null;
let version = 0;
let rings = new Map();
let personIndex = new Map();
let snapshot = build();
const listeners = new Set();
let loading = null;
let lastLoad = 0;
let expiryTimer = null;
let newTimer = null;
const seenSent = new Set();
const viewedListeners = new Set();
const viewedSeen = new Set(); // `${storyId}:${viewerId}` already counted this session

function build() {
  const people = feed.ready ? orderPeople(feed.people || []) : [];
  return {
    ready: Boolean(feed.ready),
    loaded,
    meId,
    feed,
    people,
    newCount: feed.ready ? newPeopleCount(feed) : 0,
    upload,
    version,
  };
}

function publish() {
  version += 1;
  rings = ringIndex(feed, { meId, uploading: Boolean(upload?.active) });
  personIndex = new Map();
  for (const p of feed.people || []) personIndex.set(String(p.user?.id ?? ""), p);
  snapshot = build();
  scheduleExpiry();
  for (const fn of [...listeners]) {
    try {
      fn();
    } catch {
      /* one listener must not stop the others */
    }
  }
}

function setFeed(next) {
  if (next === feed) return;
  feed = next;
  publish();
}

function scheduleExpiry() {
  if (expiryTimer) {
    clearTimeout(expiryTimer);
    expiryTimer = null;
  }
  if (!feed.ready || typeof window === "undefined") return;
  const at = nextExpiry(feed);
  if (!at) return;
  // setTimeout caps near 24.8 days; stories live 24 h, so the delay always fits.
  const delay = Math.max(250, at - Date.now() + 50);
  expiryTimer = setTimeout(() => {
    expiryTimer = null;
    setFeed(pruneExpired(feed));
  }, delay);
}

export function subscribeStories(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getStoriesState() {
  return snapshot;
}

function normalizeFeed(out) {
  if (!out || out.ready !== true) return { ready: false, me: { stories: [] }, people: [] };
  const people = Array.isArray(out.people) ? out.people.filter((p) => p && p.user && p.user.id != null && Array.isArray(p.stories) && p.stories.length) : [];
  return pruneExpired({
    ready: true,
    me: { stories: Array.isArray(out.me?.stories) ? out.me.stories : [] },
    people,
  });
}

/** Reload the feed. At most once per 60 s unless forced; one request in flight at a time. */
export function refreshStories({ force = false } = {}) {
  if (loading) return loading;
  if (!force && loaded && Date.now() - lastLoad < FOCUS_FLOOR_MS) return Promise.resolve(snapshot);
  lastLoad = Date.now();
  loading = getStoryFeed()
    .then((out) => {
      loaded = true;
      // Keep stories this session already marked seen while the request was out.
      let next = normalizeFeed(out);
      for (const id of seenSent) next = applySeen(next, id);
      feed = next;
      publish();
      return snapshot;
    })
    .catch(() => {
      // A failed first load shows nothing (exactly like before stories); a failed refresh
      // keeps what is on screen.
      if (!loaded) {
        loaded = true;
        feed = EMPTY_FEED;
        publish();
      }
      return snapshot;
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

export function setStoriesMe(id) {
  const next = id == null || id === "" ? null : String(id);
  if (next === meId) return;
  meId = next;
  publish();
}

/** Optimistic "seen" + one POST /:id/view per story for this session. Own stories are skipped. */
export function markStorySeen(storyId) {
  if (!storyId) return;
  const id = String(storyId);
  if ((feed.me?.stories || []).some((s) => String(s.id) === id)) return;
  setFeed(applySeen(feed, id));
  if (seenSent.has(id)) return;
  seenSent.add(id);
  viewStory(id).catch(() => {
    /* the ring stays seen on this device; the next load tells the truth */
  });
}

export function addOwnStory(story) {
  if (!story?.id || !feed.ready) return;
  setFeed(addOwnStoryToFeed(feed, story));
}

export function removeStoryLocal(storyId, userId = null) {
  setFeed(removeStory(feed, storyId, userId));
}

export function setUploadState(patch) {
  if (!patch) {
    if (!upload) return;
    upload = null;
    publish();
    return;
  }
  upload = { active: true, progress: null, phase: "upload", kind: null, ...(upload || {}), ...patch };
  if (upload.active === false) upload = null;
  publish();
}

export function onStoryViewed(fn) {
  viewedListeners.add(fn);
  return () => viewedListeners.delete(fn);
}

function nameOf(user) {
  return String(user?.displayName || user?.display_name || user?.name || user?.username || "").trim();
}

/** Mute a friend's stories: grey ring, last in the strip; toast with Geri al. */
export function muteStories(user, { silent = false, icon = null } = {}) {
  const id = user?.id != null ? String(user.id) : "";
  if (!id) return Promise.resolve(false);
  setFeed(applyMute(feed, id, true));
  if (!silent) {
    const name = nameOf(user) || tRuntime("sto.someone");
    const nameGen = String(getLocale() || "").startsWith("tr") ? trGenitive(name) : name;
    showToast(tRuntime("sto.mute.toast", { name, nameGen }), "info", {
      ...(icon ? { icon } : {}),
      subtitle: tRuntime("sto.mute.toastSub"),
      actionLabel: tRuntime("sto.undo"),
      action: "undo",
      onOpen: () => {
        void unmuteStories(id, { silent: true });
      },
    });
  }
  return muteStoryUser(id)
    .then(() => true)
    .catch(() => {
      setFeed(applyMute(feed, id, false));
      showToast(tRuntime("sto.err.save"), "error");
      return false;
    });
}

export function unmuteStories(userId, { silent = false } = {}) {
  const id = userId != null ? String(userId) : "";
  if (!id) return Promise.resolve(false);
  setFeed(applyMute(feed, id, false));
  return unmuteStoryUser(id)
    .then(() => {
      if (!silent) showToast(tRuntime("sto.mute.undone"), "success");
      return true;
    })
    .catch(() => {
      setFeed(applyMute(feed, id, true));
      showToast(tRuntime("sto.err.save"), "error");
      return false;
    });
}

export function resetStories() {
  feed = EMPTY_FEED;
  loaded = false;
  upload = null;
  lastLoad = 0;
  seenSent.clear();
  viewedSeen.clear();
  if (newTimer) {
    clearTimeout(newTimer);
    newTimer = null;
  }
  publish();
}

/** Owner of a story id in the current feed (own stories included), or null. */
export function ownerOfStory(storyId) {
  if (storyId == null) return null;
  const id = String(storyId);
  if ((feed.me?.stories || []).some((x) => String(x.id) === id)) return meId != null ? String(meId) : null;
  for (const p of feed.people || []) {
    if ((p.stories || []).some((x) => String(x.id) === id)) return String(p.user?.id ?? "") || null;
  }
  return null;
}

// The story host (components/stories/StoryHost.jsx) is a lazy chunk: an open requested before it
// mounted (deep link, push tap at start-up) would be lost, so the last request waits here for
// PENDING_OPEN_MS and the host takes it when it mounts.
const PENDING_OPEN_MS = 15000;
let pendingOpen = null;

function emitOpen(type, detail) {
  pendingOpen = { type, detail, at: Date.now() };
  window.dispatchEvent(new CustomEvent(type, { detail }));
}

/** Called by the story host on mount and after it handled an open: the open nobody took yet. */
export function takePendingStoryOpen() {
  const p = pendingOpen;
  pendingOpen = null;
  if (!p || Date.now() - p.at > PENDING_OPEN_MS) return null;
  return p;
}

function dispatchView(userId, storyId) {
  emitOpen("descall:story-view", { userId: userId != null && userId !== "" ? String(userId) : null, storyId: storyId != null ? String(storyId) : null });
}

export function openStoryViewer({ userId = null, storyId = null } = {}) {
  if (typeof window === "undefined") return;
  if ((userId == null || userId === "") && storyId != null) {
    // Deep link / push (`/?story=<id>`): the owner comes from the feed; wait for its first load.
    const owner = ownerOfStory(storyId);
    if (owner || loaded) {
      dispatchView(owner, storyId);
      return;
    }
    let done = false;
    let off = () => {};
    const finish = () => {
      if (done) return;
      done = true;
      off();
      clearTimeout(timer);
      dispatchView(ownerOfStory(storyId), storyId);
    };
    off = subscribeStories(() => {
      if (loaded) finish();
    });
    const timer = setTimeout(finish, 8000);
    return;
  }
  dispatchView(userId, storyId);
}

export function openStoryComposer({ kind = null } = {}) {
  if (typeof window === "undefined") return;
  emitOpen("descall:story-compose", { kind });
}

let focusWired = false;
function wireFocus() {
  if (focusWired || typeof window === "undefined") return;
  focusWired = true;
  const onFocus = () => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    if (!loaded) return;
    void refreshStories();
  };
  window.addEventListener("focus", onFocus);
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", onFocus);
}

/** Wire one socket (App.jsx). Loads the feed once and keeps it live. Returns the cleanup. */
export function attachStoriesSocket(socket, id) {
  if (id != null) setStoriesMe(id);
  wireFocus();
  if (!socket?.on) {
    void refreshStories({ force: !loaded });
    return () => {};
  }
  const onNew = () => {
    if (newTimer) clearTimeout(newTimer);
    newTimer = setTimeout(() => {
      newTimer = null;
      void refreshStories({ force: true });
    }, NEW_DEBOUNCE_MS);
  };
  const onDeleted = ({ userId, storyId } = {}) => {
    if (!storyId) return;
    removeStoryLocal(storyId, userId ?? null);
  };
  const onViewed = (p = {}) => {
    if (!p.storyId) return;
    const sid = String(p.storyId);
    const mine = feed.me?.stories || [];
    // The server sends story:viewed on the first view and again on every reaction / reply:
    // count each viewer once per story and session (a later reaction / reply adds nothing).
    const vid = p.viewer && typeof p.viewer === "object" ? String(p.viewer.id ?? "") : String(p.viewer ?? "");
    const key = `${sid}:${vid}`;
    const fresh = vid ? !viewedSeen.has(key) : !p.reaction && !p.replied;
    if (vid) viewedSeen.add(key);
    if (fresh && mine.some((s) => String(s.id) === sid)) {
      const stories = mine.map((s) => (String(s.id) === sid ? { ...s, viewCount: (Number(s.viewCount) || 0) + 1 } : s));
      setFeed({ ...feed, me: { ...feed.me, stories } });
    }
    for (const fn of [...viewedListeners]) {
      try {
        fn({ storyId: sid, viewer: p.viewer || null, reaction: p.reaction || null, replied: Boolean(p.replied) });
      } catch {
        /* ignore */
      }
    }
  };
  const onConnect = () => {
    void refreshStories({ force: true });
  };
  // Story editor (draft A): someone answered a sticker on one of my stories; the viewer and the
  // Görenler sheet reload that story's results.
  const onSticker = (p = {}) => {
    if (!p.storyId || typeof window === "undefined") return;
    try {
      window.dispatchEvent(new CustomEvent("descall:story-sticker", { detail: { storyId: String(p.storyId), stickerId: p.stickerId ? String(p.stickerId) : null } }));
    } catch {
      /* ignore */
    }
  };
  socket.on("story:sticker", onSticker);
  socket.on("story:new", onNew);
  socket.on("story:deleted", onDeleted);
  socket.on("story:viewed", onViewed);
  socket.on("connect", onConnect);
  // One load per session; a new socket after a reconnect also asks once.
  void refreshStories({ force: !loaded });
  return () => {
    socket.off?.("story:sticker", onSticker);
    socket.off?.("story:new", onNew);
    socket.off?.("story:deleted", onDeleted);
    socket.off?.("story:viewed", onViewed);
    socket.off?.("connect", onConnect);
  };
}

const getSnapshot = () => snapshot;

export function useStoryFeed() {
  return useSyncExternalStore(subscribeStories, getSnapshot, getSnapshot);
}

/** Cheap per-avatar selector: a string, so only avatars whose ring changed re-render. */
export function ringOf(userId) {
  if (userId == null || userId === "") return "none";
  return rings.get(String(userId)) || "none";
}

export function useStoryRing(userId) {
  const get = () => ringOf(userId);
  return useSyncExternalStore(subscribeStories, get, get);
}

export function personOf(userId) {
  if (userId == null || userId === "") return null;
  return personIndex.get(String(userId)) || null;
}

export function useStoryPerson(userId) {
  const get = () => personOf(userId);
  return useSyncExternalStore(subscribeStories, get, get);
}

const getUpload = () => upload;
export function useStoryUpload() {
  return useSyncExternalStore(subscribeStories, getUpload, getUpload);
}
