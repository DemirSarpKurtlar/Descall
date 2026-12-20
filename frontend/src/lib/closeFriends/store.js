/**
 * Yakın arkadaşlar listesi, client store (close-friends draft A "Instagram gibi",
 * docs/design/close-friends/). One GET /api/close-friends per session (App attaches the socket),
 * then `close-friends:updated { ids }` from my other devices. Nobody else's list is ever known
 * here: a person on someone's list only sees the green ring (lib/stories/model "close").
 *
 *   attachCloseFriendsSocket(socket)   App.jsx, after sign-in; returns the detach function
 *   resetCloseFriends()                sign-out
 *   useCloseFriends()                  { ready, loaded, max, ids, count, friendIds }
 *   useCloseFriendFlag(userId)         { canList, onList } (menus, hover card)
 *   addToCloseFriends(user) / removeFromCloseFriends(user)   optimistic + toast with Geri al
 *   saveCloseFriendsList(ids)          the list window "Bitti" (whole list)
 *   loadCloseFriendsManage()           the list window rows (cached for the session, refreshed on open)
 *   openCloseFriends()                 window event `descall:close-friends-open` (StoryHost mounts the window)
 *   readAudience() / writeAudience(a)  composer "Son seçimin hatırlanır."
 */
import { useSyncExternalStore } from "react";
import { addCloseFriend, getCloseFriends, getCloseFriendsManage, removeCloseFriend, saveCloseFriends } from "../../api/closeFriends";
import { AUDIENCE_KEY, MAX_SIZE, canList, isOnList, normalizeAudience, rememberedAudience } from "./model";
import { showToast } from "../toastBus";
import { t as tRuntime } from "../../i18n/runtime";
import { resolveDisplayName } from "../userProfile";

export const CLOSE_FRIENDS_OPEN_EVENT = "descall:close-friends-open";

const EMPTY = Object.freeze({ ready: false, loaded: false, max: MAX_SIZE, ids: [], count: 0, friendIds: [] });
let state = EMPTY;
let manage = null; // last /manage answer
let loading = null;
const listeners = new Set();

const lower = (v) => String(v == null ? "" : v).toLowerCase();

function publish(next) {
  state = Object.freeze({ ...next, count: (next.ids || []).length });
  for (const fn of [...listeners]) {
    try {
      fn();
    } catch {
      /* ignore */
    }
  }
}

function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getCloseFriendsState() {
  return state;
}

function setIds(ids) {
  publish({ ...state, ids: (ids || []).map(lower) });
  if (manage) {
    const on = new Set(state.ids);
    manage = { ...manage, list: (manage.friends || []).filter((p) => on.has(lower(p.id))) };
  }
}

export function refreshCloseFriends() {
  if (loading) return loading;
  loading = getCloseFriends()
    .then((r) => {
      publish({
        ready: Boolean(r?.ready),
        loaded: true,
        max: Number(r?.max) || MAX_SIZE,
        ids: (r?.ids || []).map(lower),
        friendIds: (r?.friendIds || []).map(lower),
      });
      return state;
    })
    .catch(() => {
      if (!state.loaded) publish({ ...EMPTY, loaded: true });
      return state;
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

export function attachCloseFriendsSocket(socket) {
  void refreshCloseFriends();
  if (!socket?.on) return () => {};
  const onUpdated = (p = {}) => {
    if (Array.isArray(p.ids)) setIds(p.ids);
  };
  // Friend added / removed elsewhere: the friend list behind the menus changes.
  let friendsTimer = null;
  const onFriends = () => {
    if (friendsTimer) clearTimeout(friendsTimer);
    friendsTimer = setTimeout(() => {
      friendsTimer = null;
      void refreshCloseFriends();
    }, 800);
  };
  const onConnect = () => {
    void refreshCloseFriends();
  };
  socket.on("close-friends:updated", onUpdated);
  socket.on("friend:list", onFriends);
  socket.on("friend:blocked", onFriends);
  socket.on("connect", onConnect);
  return () => {
    if (friendsTimer) clearTimeout(friendsTimer);
    socket.off?.("close-friends:updated", onUpdated);
    socket.off?.("friend:list", onFriends);
    socket.off?.("friend:blocked", onFriends);
    socket.off?.("connect", onConnect);
  };
}

export function resetCloseFriends() {
  manage = null;
  loading = null;
  publish(EMPTY);
}

export function useCloseFriends() {
  return useSyncExternalStore(subscribe, getCloseFriendsState, getCloseFriendsState);
}

/** `canList` (a friend, list usable) and `onList` for one person. Re-renders on list changes only. */
export function useCloseFriendFlag(userId) {
  const get = () => (canList(state, userId) ? (isOnList(state, userId) ? 2 : 1) : 0);
  const v = useSyncExternalStore(subscribe, get, get);
  return { canList: v > 0, onList: v === 2 };
}

/** Read once (menus built on open). */
export function closeFriendFlagOf(userId) {
  return { canList: canList(state, userId), onList: isOnList(state, userId) };
}

function nameOf(user) {
  return String(resolveDisplayName(user) || user?.username || tRuntime("sto.someone"));
}

function failToast(err) {
  if (err?.code === "too_many") showToast(tRuntime("clf.toast.full", { n: Number(err?.limit) || state.max }), "warning");
  else showToast(tRuntime("clf.toast.failed"), "error");
}

/** Hover card / right click: add one friend. Optimistic, toast with Geri al. */
export function addToCloseFriends(user, { silent = false } = {}) {
  const id = lower(user?.id);
  if (!id || !canList(state, id)) return Promise.resolve(false);
  if (isOnList(state, id)) return Promise.resolve(true);
  if (state.ids.length >= state.max) {
    failToast({ code: "too_many", limit: state.max });
    return Promise.resolve(false);
  }
  const before = state.ids;
  setIds([...before, id]);
  if (!silent) {
    showToast(tRuntime("clf.toast.added", { name: nameOf(user) }), "success", {
      subtitle: tRuntime("clf.toast.privateSub"),
      actionLabel: tRuntime("clf.toast.undo"),
      action: "undo",
      onOpen: () => {
        void removeFromCloseFriends(user, { silent: true });
      },
    });
  }
  return addCloseFriend(id)
    .then((r) => {
      if (Array.isArray(r?.ids)) setIds(r.ids);
      return true;
    })
    .catch((err) => {
      setIds(before);
      failToast(err);
      return false;
    });
}

export function removeFromCloseFriends(user, { silent = false } = {}) {
  const id = lower(user?.id);
  if (!id || !state.ready) return Promise.resolve(false);
  if (!isOnList(state, id)) return Promise.resolve(true);
  const before = state.ids;
  setIds(before.filter((x) => x !== id));
  if (!silent) {
    showToast(tRuntime("clf.toast.removed", { name: nameOf(user) }), "info", {
      subtitle: tRuntime("clf.toast.privateSub"),
      actionLabel: tRuntime("clf.toast.undo"),
      action: "undo",
      onOpen: () => {
        void addToCloseFriends(user, { silent: true });
      },
    });
  }
  return removeCloseFriend(id)
    .then((r) => {
      if (Array.isArray(r?.ids)) setIds(r.ids);
      return true;
    })
    .catch((err) => {
      setIds(before);
      failToast(err);
      return false;
    });
}

export function toggleCloseFriend(user) {
  return isOnList(state, user?.id) ? removeFromCloseFriends(user) : addToCloseFriends(user);
}

/** "Bitti": save the whole list. Rejects with the server code; the store is updated on success. */
export async function saveCloseFriendsList(ids) {
  const r = await saveCloseFriends(ids);
  setIds(Array.isArray(r?.ids) ? r.ids : ids);
  return state.ids;
}

export function cachedCloseFriendsManage() {
  return manage;
}

export async function loadCloseFriendsManage() {
  const r = await getCloseFriendsManage();
  manage = {
    ready: Boolean(r?.ready),
    max: Number(r?.max) || MAX_SIZE,
    list: r?.list || [],
    friends: r?.friends || [],
    suggestions: r?.suggestions || [],
  };
  if (manage.ready) publish({ ...state, ready: true, loaded: true, ids: manage.list.map((p) => lower(p.id)), friendIds: manage.friends.map((p) => lower(p.id)) });
  return manage;
}

// StoryHost (which draws the window) is a lazy chunk: an open asked for before it mounted waits
// here for PENDING_OPEN_MS and the host takes it on mount (same rule as the story viewer).
const PENDING_OPEN_MS = 15000;
let pendingOpen = null;

/** Called by StoryHost on mount and when it handled an open: the open nobody took yet. */
export function takePendingCloseFriendsOpen() {
  const p = pendingOpen;
  pendingOpen = null;
  if (!p || Date.now() - p.at > PENDING_OPEN_MS) return null;
  return p.detail;
}

export function openCloseFriends(detail = {}) {
  if (typeof window === "undefined") return;
  pendingOpen = { detail, at: Date.now() };
  try {
    window.dispatchEvent(new CustomEvent(CLOSE_FRIENDS_OPEN_EVENT, { detail }));
  } catch {
    /* ignore */
  }
}

/** The stored choice as written ("all" | "close"), before checking that the list is usable. */
export function readAudienceRaw() {
  try {
    return normalizeAudience(typeof localStorage !== "undefined" ? localStorage.getItem(AUDIENCE_KEY) : null);
  } catch {
    return "all";
  }
}

export function readAudience() {
  let raw = null;
  try {
    raw = typeof localStorage !== "undefined" ? localStorage.getItem(AUDIENCE_KEY) : null;
  } catch {
    raw = null;
  }
  return rememberedAudience(raw, state);
}

export function writeAudience(audience) {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(AUDIENCE_KEY, normalizeAudience(audience));
  } catch {
    /* private mode */
  }
}
