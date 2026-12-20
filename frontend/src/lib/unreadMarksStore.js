/**
 * "Okunmadı olarak işaretle" (draft A): the signed-in user's unread marks, one store for
 * every surface (chat line + pill, list rows, rail, tab bar, tray, widgets via the server).
 * Loaded from GET /api/unread-marks, kept live by the socket event unread:mark (the
 * user's other tabs and devices), changed optimistically with rollback. Pure rules in
 * lib/unreadMarks.js.
 */
import { useSyncExternalStore } from "react";
import { listUnreadMarks, putUnreadMark, deleteUnreadMark } from "../api/unreadMarks";
import {
  applyMarkEvent,
  bumpMark,
  localMark,
  markKey,
  marksFromList,
  newestMessage,
  syncLoaded,
  targetBody,
} from "./unreadMarks";

let state = { ready: null, marks: {} };
const listeners = new Set();

function set(next) {
  if (next === state) return;
  state = next;
  for (const fn of listeners) fn();
}
function setMarks(marks) {
  if (marks === state.marks) return;
  set({ ...state, marks });
}

export function subscribeUnreadMarks(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export const getUnreadMarks = () => state.marks;
export const unreadMarksReady = () => state.ready === true;
export function getUnreadMark(key) {
  return state.marks[key] || null;
}

export function useUnreadMarks() {
  return useSyncExternalStore(subscribeUnreadMarks, getUnreadMarks, getUnreadMarks);
}
export function useUnreadMarksReady() {
  return useSyncExternalStore(subscribeUnreadMarks, unreadMarksReady, unreadMarksReady);
}
export function useUnreadMark(key) {
  const get = () => (key ? state.marks[key] || null : null);
  return useSyncExternalStore(subscribeUnreadMarks, get, get);
}

let loading = null;
export function loadUnreadMarks() {
  if (loading) return loading;
  loading = listUnreadMarks()
    .then((res) => {
      set({ ready: res?.ready !== false, marks: res?.ready === false ? {} : marksFromList(res?.marks) });
    })
    .catch(() => {
      /* keep what we have; the next connect tries again */
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

export function resetUnreadMarks() {
  set({ ready: null, marks: {} });
}

/** Socket: marks from the user's other devices; a reconnect reloads the list. */
export function attachUnreadMarksSocket(socket) {
  if (!socket?.on) return () => {};
  const onMark = (payload) => setMarks(applyMarkEvent(state.marks, payload));
  const onConnect = () => { void loadUnreadMarks(); };
  socket.on("unread:mark", onMark);
  socket.on("connect", onConnect);
  return () => {
    socket.off?.("unread:mark", onMark);
    socket.off?.("connect", onConnect);
  };
}

/**
 * Mark a chat unread from `message` on (no message = the whole chat, line above its newest).
 * target = { kind: dm|group|channel, id, serverId? }. Returns { ok, prev, mark, code }.
 */
export async function markUnread(target, { message = null, messages = null, myId = null } = {}) {
  const body = targetBody(target);
  if (!body) return { ok: false, code: "BAD_REQUEST" };
  const key = markKey(target.kind, target.id);
  const prev = state.marks[key] || null;
  const anchor = message || newestMessage(messages);
  const optimistic = anchor ? localMark(target, anchor, messages, myId) : null;
  if (optimistic) setMarks({ ...state.marks, [key]: optimistic });
  try {
    const res = await putUnreadMark({ ...body, ...(message?.id ? { messageId: String(message.id) } : {}) });
    if (res?.mark) setMarks(applyMarkEvent(state.marks, res.mark));
    if (state.ready !== true) set({ ...state, ready: true });
    return { ok: true, prev, mark: res?.mark || optimistic };
  } catch (err) {
    // Roll back to what was there before.
    const next = { ...state.marks };
    if (prev) next[key] = prev;
    else delete next[key];
    setMarks(next);
    if (err?.code === "not_ready") set({ ...state, ready: false });
    return { ok: false, prev, code: err?.code || "", status: err?.status || 0 };
  }
}

/** Remove the mark (chat opened again / "Okundu işaretle"). Quiet: a failure only logs. */
export function clearUnreadMark(target) {
  const body = targetBody(target);
  if (!body) return Promise.resolve(false);
  const key = markKey(target.kind, target.id);
  if (!state.marks[key]) return Promise.resolve(false);
  const next = { ...state.marks };
  delete next[key];
  setMarks(next);
  return deleteUnreadMark(body).then(() => true, (err) => {
    console.warn("[unreadMarks] clear failed:", err?.code || err?.message || err);
    return false;
  });
}

/** "Geri al": put back what was there before a mark (nothing = clear it). */
export function restoreUnreadMark(target, prev) {
  if (!prev) return clearUnreadMark(target);
  return markUnread(target, { message: { id: prev.fromId, timestamp: prev.fromAt } });
}

/** A message from someone else arrived in a chat that is not on screen. */
export function noteUnreadMarkMessage(key) {
  if (!state.marks[key]) return;
  setMarks(bumpMark(state.marks, key));
}

/** The open chat's count follows its loaded messages. */
export function syncUnreadMarkLoaded(key, messages, myId) {
  if (!state.marks[key]) return;
  setMarks(syncLoaded(state.marks, key, messages, myId));
}

export function __setUnreadMarksForTests(next) {
  set({ ready: true, marks: next || {} });
}
