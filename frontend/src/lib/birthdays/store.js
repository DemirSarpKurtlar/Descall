/**
 * Doğum günü client store (draft B "Kutlama kartı"). One GET /api/birthdays per session, then
 * socket updates (birthday:settings, birthday:wish, birthday:sent), a refetch on window focus at
 * most every 5 minutes and one timer for the Istanbul day change (no polling).
 *
 *   attachBirthdaysSocket(socket, meId) -> cleanup     App.jsx, on every new socket
 *   resetBirthdays()                                    sign-out
 *   refreshBirthdays({ force })                         reload the feed
 *   useBirthdayFeed() -> Snapshot                       { ready, loaded, day, settings, me, friends, version }
 *   useFriendBirthday(userId) -> entry | null           { user, birthday, muted, celebrated, sent }
 *   loadBirthdayToday(ownerId, { force }) -> Promise    the in-DM card data (cached per day)
 *   sendCard(ownerId) / toggleBirthdayMute(user) / saveBirthdayPrivacy(patch)
 *   openBirthdayOwnerPage() / closeBirthdayOwnerPage() / useBirthdayUi() -> { owner, ask }
 *   openBirthdayAsk() / closeBirthdayAsk()
 *
 * When the server says ready:false (migration not applied) everything reads as empty: no rows,
 * no badges, no card, no sheet.
 */
import { useSyncExternalStore } from "react";
import { getBirthdayFeed, getFriendBirthdayToday, muteBirthday, saveBirthdaySettings, sendBirthdayCard } from "../../api/birthdays";
import { dayKey, msUntilNextDay } from "./model";

const FOCUS_FLOOR_MS = 5 * 60000;
const EMPTY = Object.freeze({ ready: false, loaded: false, day: null, settings: null, me: null, friends: [], version: 0 });

let snap = EMPTY;
let byId = new Map();
const listeners = new Set();
let loading = null;
let lastLoad = 0;
let dayTimer = null;
let ui = { owner: false, ask: false };
const uiListeners = new Set();
const todayCache = new Map(); // `${day}:${ownerId}` -> Promise | data
const todayListeners = new Set();

function emit() {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      /* listener */
    }
  }
}

function setFeed(data) {
  if (!data || data.ready !== true) {
    snap = { ...EMPTY, loaded: true, version: snap.version + 1 };
    byId = new Map();
  } else {
    const friends = Array.isArray(data.friends) ? data.friends : [];
    byId = new Map(friends.map((f) => [String(f.user?.id), f]));
    snap = { ready: true, loaded: true, day: data.day || dayKey(), settings: data.settings || null, me: data.me || null, friends, version: snap.version + 1 };
  }
  emit();
  scheduleDayChange();
}

function scheduleDayChange() {
  if (typeof window === "undefined") return;
  if (dayTimer) clearTimeout(dayTimer);
  dayTimer = setTimeout(() => {
    dayTimer = null;
    todayCache.clear();
    refreshBirthdays({ force: true });
  }, msUntilNextDay(Date.now()));
}

export async function refreshBirthdays({ force = false } = {}) {
  const now = Date.now();
  if (!force && loading) return loading;
  if (!force && snap.loaded && now - lastLoad < FOCUS_FLOOR_MS) return snap;
  lastLoad = now;
  loading = getBirthdayFeed()
    .then((data) => setFeed(data))
    .catch(() => {
      if (!snap.loaded) setFeed(null);
    })
    .finally(() => {
      loading = null;
    });
  await loading;
  return snap;
}

export function subscribeBirthdays(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getBirthdaysState() {
  return snap;
}

export function useBirthdayFeed() {
  return useSyncExternalStore(subscribeBirthdays, getBirthdaysState, getBirthdaysState);
}

export function friendBirthdayOf(userId) {
  return userId != null ? byId.get(String(userId)) || null : null;
}

export function useFriendBirthday(userId) {
  const get = () => friendBirthdayOf(userId);
  return useSyncExternalStore(subscribeBirthdays, get, get);
}

/** Is it this friend's birthday today (and visible to me)? */
export function useBirthdayToday(userId) {
  const get = () => Boolean(friendBirthdayOf(userId)?.birthday?.today);
  return useSyncExternalStore(subscribeBirthdays, get, get);
}

/* ---- the in-DM card ------------------------------------------------------ */

export function peekBirthdayToday(ownerId) {
  const v = todayCache.get(`${snap.day || dayKey()}:${ownerId}`);
  return v && typeof v.then !== "function" ? v : null;
}

export function loadBirthdayToday(ownerId, { force = false } = {}) {
  const key = `${snap.day || dayKey()}:${ownerId}`;
  const hit = todayCache.get(key);
  if (hit && !force) return typeof hit.then === "function" ? hit : Promise.resolve(hit);
  const p = getFriendBirthdayToday(ownerId)
    .then((data) => {
      todayCache.set(key, data);
      for (const fn of todayListeners) fn(ownerId);
      return data;
    })
    .catch((err) => {
      todayCache.delete(key);
      throw err;
    });
  todayCache.set(key, p);
  return p;
}

export function onBirthdayTodayChange(fn) {
  todayListeners.add(fn);
  return () => todayListeners.delete(fn);
}

export async function sendCard(ownerId) {
  const out = await sendBirthdayCard(ownerId);
  await Promise.allSettled([loadBirthdayToday(ownerId, { force: true }), refreshBirthdays({ force: true })]);
  return out;
}

export async function toggleBirthdayMute(userId) {
  const entry = friendBirthdayOf(userId);
  const muted = !entry?.muted;
  // Optimistic.
  if (entry) {
    const next = { ...entry, muted };
    byId.set(String(userId), next);
    snap = { ...snap, friends: snap.friends.map((f) => (String(f.user?.id) === String(userId) ? next : f)), version: snap.version + 1 };
    emit();
  }
  try {
    await muteBirthday(userId, muted);
  } catch (err) {
    if (entry) {
      byId.set(String(userId), entry);
      snap = { ...snap, friends: snap.friends.map((f) => (String(f.user?.id) === String(userId) ? entry : f)), version: snap.version + 1 };
      emit();
    }
    throw err;
  }
  return muted;
}

export async function saveBirthdayPrivacy(patch) {
  const out = await saveBirthdaySettings(patch);
  if (out?.settings && snap.ready) {
    snap = { ...snap, settings: out.settings, version: snap.version + 1 };
    emit();
  }
  refreshBirthdays({ force: true });
  return out?.settings || null;
}

/* ---- screens (owner page, first-open sheet) ------------------------------ */

function setUi(patch) {
  ui = { ...ui, ...patch };
  for (const fn of uiListeners) fn();
}

const subscribeUi = (fn) => {
  uiListeners.add(fn);
  return () => uiListeners.delete(fn);
};
const getUi = () => ui;

export function useBirthdayUi() {
  return useSyncExternalStore(subscribeUi, getUi, getUi);
}

export const openBirthdayOwnerPage = () => setUi({ owner: true });
export const closeBirthdayOwnerPage = () => ui.owner && setUi({ owner: false });
export const openBirthdayAsk = () => setUi({ ask: true });
export const closeBirthdayAsk = () => ui.ask && setUi({ ask: false });

/* ---- socket -------------------------------------------------------------- */

export function attachBirthdaysSocket(socket, meId) {
  if (!socket || !meId) return () => {};
  const onSettings = () => refreshBirthdays({ force: true });
  const onWish = () => refreshBirthdays({ force: true });
  const onSent = (p) => {
    if (p?.ownerId) loadBirthdayToday(String(p.ownerId), { force: true }).catch(() => {});
    refreshBirthdays({ force: true });
  };
  socket.on?.("birthday:settings", onSettings);
  socket.on?.("birthday:wish", onWish);
  socket.on?.("birthday:sent", onSent);
  const onFocus = () => refreshBirthdays();
  if (typeof window !== "undefined") window.addEventListener("focus", onFocus);
  refreshBirthdays({ force: !snap.loaded });
  return () => {
    socket.off?.("birthday:settings", onSettings);
    socket.off?.("birthday:wish", onWish);
    socket.off?.("birthday:sent", onSent);
    if (typeof window !== "undefined") window.removeEventListener("focus", onFocus);
  };
}

export function resetBirthdays() {
  snap = EMPTY;
  byId = new Map();
  todayCache.clear();
  lastLoad = 0;
  if (dayTimer) clearTimeout(dayTimer);
  dayTimer = null;
  setUi({ owner: false, ask: false });
  emit();
}
