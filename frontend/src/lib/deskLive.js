/**
 * Live facts of the desktop conversation list (draft A) that the app keeps only for the OPEN
 * chat: who is typing in every DM / group, and which groups have a call going on (with how
 * many people). Fed straight from the socket the app already has:
 *   typing:update            { context: "dm" | "group", fromUser, typing, groupId }
 *   group:call:active-banner { groupId, participantCount }        (on connect / groups:rejoin)
 *   group:call:banner-update { groupId, banner: { participantCount } | null }
 *   group:call:ended         { groupId }
 * Typing clears itself 3.5 s after the last event (same rule as App.jsx). Blocked people never
 * show as typing. Rows read one key each through useSyncExternalStore, so a typing event
 * re-renders only that row, never the column or App.
 *
 * The store survives the column unmounting (a server opened): the socket stays attached, so
 * the list is right again the moment it comes back.
 */
import { useSyncExternalStore } from "react";
import { isBlockedByMe } from "./blockedUsers.js";

import { TYPING_CLEAR_MS, emptyDeskLive, reduceTyping, reduceCall } from "./deskLiveModel.js";

export { TYPING_CLEAR_MS, emptyDeskLive, reduceTyping, reduceCall };

let state = emptyDeskLive();
const listeners = new Set();
const attached = new WeakSet();
const timers = new Map();
let myId = null;

function publish(next) {
  if (next === state) return;
  state = next;
  for (const fn of Array.from(listeners)) {
    try {
      fn();
    } catch {
      /* one broken row must not stop the others */
    }
  }
}

function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Feed one typing:update (exported for tests and for the socket handler). */
export function noteTyping(payload = {}) {
  const { context, fromUser, typing, groupId } = payload;
  const uid = fromUser?.id != null ? String(fromUser.id) : "";
  if (!uid) return;
  if (typing && isBlockedByMe(uid)) return;
  publish(reduceTyping(state, payload, myId));
  const tk = `${context}:${groupId ?? ""}:${uid}`;
  if (timers.has(tk)) {
    clearTimeout(timers.get(tk));
    timers.delete(tk);
  }
  if (typing) {
    timers.set(
      tk,
      setTimeout(() => {
        timers.delete(tk);
        publish(reduceTyping(state, { context, fromUser, typing: false, groupId }, myId));
      }, TYPING_CLEAR_MS)
    );
  }
}

export function noteGroupCall(groupId, count) {
  publish(reduceCall(state, groupId, count));
}

/** Attach once per socket object (the app can replace it; the old one is dropped with it). */
export function attachDeskLive(socket, meId = null) {
  if (meId != null) myId = String(meId);
  if (!socket || typeof socket.on !== "function" || attached.has(socket)) return;
  attached.add(socket);
  socket.on("typing:update", (p) => noteTyping(p || {}));
  socket.on("group:call:active-banner", (p = {}) => noteGroupCall(p.groupId, p.participantCount ?? p.participants?.length));
  socket.on("group:call:banner-update", (p = {}) => noteGroupCall(p.groupId, p.banner ? p.banner.participantCount ?? p.banner.participants?.length : 0));
  socket.on("group:call:ended", (p = {}) => noteGroupCall(p.groupId, 0));
}

export function deskLiveSnapshot() {
  return state;
}

export function resetDeskLiveForTests() {
  for (const t of timers.values()) clearTimeout(t);
  timers.clear();
  state = emptyDeskLive();
  myId = null;
}

const EMPTY_SET = new Set();

/** Ids of the people typing in one conversation ("dm:<peerId>" | "group:<groupId>"). */
export function useDeskTyping(key) {
  return useSyncExternalStore(
    subscribe,
    () => state.typing[key] || EMPTY_SET,
    () => EMPTY_SET
  );
}

/** People in the call of one group (0 = no call). */
export function useDeskGroupCall(groupId) {
  return useSyncExternalStore(
    subscribe,
    () => (groupId != null ? state.calls[String(groupId)] || 0 : 0),
    () => 0
  );
}
