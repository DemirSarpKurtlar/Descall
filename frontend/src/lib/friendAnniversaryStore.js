/**
 * Arkadaşlık yıl dönümü store (draft A). One GET /api/friend-anniversary/today per Istanbul day
 * (a timer to the next midnight, no polling), the per-friend card / "beri arkadaşsınız" line on
 * demand (GET /:peerId, cached 2 min, one request per friend in flight), the settings, and the
 * socket `friend:anniversary` (the morning notice card). App.jsx attaches the socket once.
 */

import { useEffect, useSyncExternalStore } from "react";
import { getAnniversarySettings, getAnniversaryToday, getFriendAnniversary, saveAnniversarySettings } from "../api/friendAnniversary";
import { DEFAULT_SETTINGS, hiddenKey, istDay } from "./friendAnniversary";

const DETAIL_TTL_MS = 2 * 60000;

const state = {
  ready: false,
  day: null,
  today: Object.create(null), // peerId -> { peerId, key, kind, n }
  details: Object.create(null), // peerId -> { data, at, status: "ok" | "none" | "error" }
  settings: null, // { ready, ...settings }
  notices: [], // { id, peerId, key, kind, n, at }
  hidden: Object.create(null), // `${peerId}:${day}` -> true
};
let snapshot = { ...state };
const listeners = new Set();
let todayLoading = null;
let todayTimer = null;
let settingsLoading = null;
const detailLoading = new Map();
let attached = null;

function publish() {
  snapshot = { ...state, today: { ...state.today }, details: { ...state.details }, notices: state.notices.slice(), hidden: { ...state.hidden } };
  for (const fn of listeners) fn();
}
function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const getSnapshot = () => snapshot;

function scheduleNextDay() {
  if (typeof window === "undefined") return;
  if (todayTimer) clearTimeout(todayTimer);
  const now = Date.now();
  const day = istDay(now);
  // Next Istanbul midnight + 30 s.
  const next = Date.parse(`${day}T00:00:00Z`) - 3 * 3600000 + 86400000 + 30000;
  todayTimer = setTimeout(() => {
    todayTimer = null;
    state.details = Object.create(null);
    void refreshAnniversaryToday({ force: true });
  }, Math.max(60000, next - now));
}

export async function refreshAnniversaryToday({ force = false } = {}) {
  if (todayLoading) return todayLoading;
  if (!force && state.day === istDay(Date.now())) return snapshot;
  todayLoading = getAnniversaryToday()
    .then((out) => {
      state.ready = Boolean(out?.ready);
      state.day = out?.day || istDay(Date.now());
      state.today = Object.create(null);
      for (const it of out?.items || []) if (it?.peerId) state.today[String(it.peerId)] = it;
      publish();
      scheduleNextDay();
      return snapshot;
    })
    .catch(() => snapshot)
    .finally(() => {
      todayLoading = null;
    });
  return todayLoading;
}

export async function refreshFriendAnniversary(peerId, { fresh = false } = {}) {
  const id = String(peerId || "");
  if (!id) return null;
  if (detailLoading.has(id) && !fresh) return detailLoading.get(id);
  const p = getFriendAnniversary(id, { fresh })
    .then((data) => {
      state.details[id] = { data, at: Date.now(), status: "ok" };
      publish();
      return data;
    })
    .catch((e) => {
      const status = Number(e?.status) === 404 ? "none" : "error";
      state.details[id] = { data: null, at: Date.now(), status };
      publish();
      return null;
    })
    .finally(() => detailLoading.delete(id));
  detailLoading.set(id, p);
  return p;
}

export async function loadAnniversarySettings({ force = false } = {}) {
  if (settingsLoading) return settingsLoading;
  if (state.settings && !force) return state.settings;
  settingsLoading = getAnniversarySettings()
    .then((s) => {
      state.settings = { ready: Boolean(s?.ready), ...DEFAULT_SETTINGS, ...(s || {}) };
      publish();
      return state.settings;
    })
    .catch(() => {
      state.settings = state.settings || { ready: false, ...DEFAULT_SETTINGS, failed: true };
      publish();
      return state.settings;
    })
    .finally(() => {
      settingsLoading = null;
    });
  return settingsLoading;
}

/** Optimistic save with rollback; true when the server kept it. */
export async function saveAnniversarySetting(patch) {
  const prev = state.settings || { ready: false, ...DEFAULT_SETTINGS };
  state.settings = { ...prev, ...patch };
  publish();
  try {
    const out = await saveAnniversarySettings(patch);
    state.settings = { ...state.settings, ...(out || {}), ready: true };
    state.details = Object.create(null);
    publish();
    void refreshAnniversaryToday({ force: true });
    return true;
  } catch (e) {
    state.settings = prev;
    publish();
    const err = new Error(e?.code || e?.message || "failed");
    err.code = e?.code || (Number(e?.status) === 503 ? "not_ready" : "failed");
    throw err;
  }
}

export function attachAnniversarySocket(socket) {
  if (!socket || attached === socket) return;
  attached = socket;
  socket.on("friend:anniversary", (p = {}) => {
    if (!p.peerId || !p.key) return;
    const id = String(p.peerId);
    state.today[id] = { peerId: id, key: p.key, kind: p.kind, n: Number(p.n) || 1 };
    if (!state.notices.some((x) => x.peerId === id && x.key === p.key)) {
      state.notices.push({ id: `${id}:${p.key}`, peerId: id, key: p.key, kind: p.kind, n: Number(p.n) || 1, at: p.at || new Date().toISOString() });
    }
    publish();
  });
}

export function dismissAnniversaryNotice(id) {
  state.notices = state.notices.filter((x) => x.id !== id);
  publish();
}

function readHidden(key) {
  try {
    return window.localStorage?.getItem(key) === "1";
  } catch {
    return false;
  }
}

export function hideAnniversaryCard(peerId, day) {
  const k = hiddenKey(peerId, day);
  try {
    window.localStorage?.setItem(k, "1");
  } catch {
    /* ignore */
  }
  state.hidden[k] = true;
  publish();
}

export function isAnniversaryCardHidden(peerId, day) {
  const k = hiddenKey(peerId, day);
  return Boolean(state.hidden[k]) || readHidden(k);
}

export function resetAnniversaries() {
  state.ready = false;
  state.day = null;
  state.today = Object.create(null);
  state.details = Object.create(null);
  state.settings = null;
  state.notices = [];
  if (todayTimer) clearTimeout(todayTimer);
  todayTimer = null;
  attached = null;
  publish();
}

/** Test / mock entry: set the snapshot directly. */
export function __setAnniversaryState(patch) {
  Object.assign(state, patch);
  publish();
}

export function useAnniversaries() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** Today's milestone with `peerId` ({ key, kind, n }) or null. */
export function useAnniversaryToday(peerId) {
  const snap = useAnniversaries();
  useEffect(() => {
    if (peerId) void refreshAnniversaryToday();
  }, [peerId]);
  return peerId ? snap.today[String(peerId)] || null : null;
}

/** The card / line data for a friend (null while loading or for someone who is not a friend). */
export function useFriendAnniversary(peerId, { enabled = true } = {}) {
  const snap = useAnniversaries();
  const id = peerId ? String(peerId) : "";
  const entry = id ? snap.details[id] : null;
  useEffect(() => {
    if (!id || !enabled) return;
    const e = state.details[id];
    if (!e || Date.now() - e.at > DETAIL_TTL_MS) void refreshFriendAnniversary(id);
  }, [id, enabled]);
  return entry?.status === "ok" ? entry.data : null;
}

export function useAnniversarySettings() {
  const snap = useAnniversaries();
  useEffect(() => {
    void loadAnniversarySettings();
  }, []);
  return snap.settings;
}

let settingsFocus = false;
/** The card's "Yıl dönümü ayarları": the settings section scrolls itself into view once. */
export function requestAnniversarySettingsFocus() {
  settingsFocus = true;
}
export function takeAnniversarySettingsFocus() {
  const v = settingsFocus;
  settingsFocus = false;
  return v;
}
