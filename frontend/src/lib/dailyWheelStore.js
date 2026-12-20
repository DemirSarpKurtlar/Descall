/**
 * Günlük çark state for every surface (store card, column row, wallet rows, the dialog):
 * one status per session from GET /api/daily-wheel, refreshed by the socket (wheel:updated),
 * after a Market 2.0 purchase (a coupon may have been used), at the Istanbul midnight reset and
 * on reconnect. The dialog is opened with openDailyWheel() (window event, buffered until the
 * lazy host mounts) or the deep link /?wheel=1.
 */
import { useSyncExternalStore } from "react";
import { getDailyWheel, saveDailyWheelSettings, spinDailyWheel, useDailyWheelTry } from "../api/dailyWheel.js";

export const OPEN_EVENT = "descall:daily-wheel-open";
const SHOP2_INVENTORY_EVENT = "descall:shop-inventory-changed"; // hooks/useShop2.js SHOP2_EVENTS.inventory

let state = { status: null, loading: false, error: null, tick: 0 };
const subs = new Set();
let inflight = null;
let lastLoad = 0;
let resetTimer = null;
let pendingOpen = null;

function publish() {
  state = { ...state };
  for (const fn of subs) {
    try {
      fn();
    } catch {
      /* subscriber error */
    }
  }
}
function subscribe(fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}
const getSnapshot = () => state;

function armReset() {
  if (resetTimer) clearTimeout(resetTimer);
  resetTimer = null;
  const at = state.status?.today?.resetsAt ? Date.parse(state.status.today.resetsAt) : NaN;
  if (!Number.isFinite(at)) return;
  const wait = Math.min(Math.max(1000, at - Date.now() + 1500), 2 ** 31 - 1);
  resetTimer = setTimeout(() => void refreshDailyWheel({ force: true, fresh: true }), wait);
}

export function setDailyWheelStatus(status) {
  if (!status || typeof status !== "object") return;
  state.status = status;
  state.error = null;
  publish();
  armReset();
}

export async function refreshDailyWheel({ force = false, fresh = false } = {}) {
  if (inflight) return inflight;
  if (!force && state.status && Date.now() - lastLoad < 30000) return state.status;
  state.loading = true;
  inflight = getDailyWheel({ fresh })
    .then((s) => {
      lastLoad = Date.now();
      setDailyWheelStatus(s);
      return s;
    })
    .catch((e) => {
      state.error = e;
      return state.status;
    })
    .finally(() => {
      inflight = null;
      state.loading = false;
      publish();
    });
  return inflight;
}

/** Spin on the server. Resolves { spin, item, status } (the result is fixed before it is shown). */
export async function spinWheel(seq) {
  const out = await spinDailyWheel(seq);
  if (out?.status) setDailyWheelStatus(out.status);
  return out;
}

export async function wearTry(spinId, itemId) {
  const out = await useDailyWheelTry(spinId, itemId);
  if (out?.status) setDailyWheelStatus(out.status);
  return out;
}

export async function setNotifyReady(on) {
  const prev = state.status?.settings?.notifyReady === true;
  if (state.status) {
    state.status = { ...state.status, settings: { ...(state.status.settings || {}), notifyReady: on } };
    publish();
  }
  try {
    const out = await saveDailyWheelSettings({ notifyReady: on });
    return out;
  } catch (e) {
    if (state.status) {
      state.status = { ...state.status, settings: { ...(state.status.settings || {}), notifyReady: prev } };
      publish();
    }
    throw e;
  }
}

export function resetDailyWheel() {
  state = { status: null, loading: false, error: null, tick: 0 };
  lastLoad = 0;
  if (resetTimer) clearTimeout(resetTimer);
  resetTimer = null;
  publish();
}

/** Wire one socket (App.jsx). Returns the cleanup. */
export function attachDailyWheelSocket(socket) {
  if (!socket?.on) return () => {};
  const onUpdate = () => void refreshDailyWheel({ force: true, fresh: true });
  // Reconnect: only when something already shows the wheel, and through the 30 s guard.
  const onConnect = () => {
    if (state.status) void refreshDailyWheel();
  };
  socket.on("wheel:updated", onUpdate);
  socket.on("connect", onConnect);
  return () => {
    socket.off?.("wheel:updated", onUpdate);
    socket.off?.("connect", onConnect);
  };
}

if (typeof window !== "undefined") {
  window.addEventListener(SHOP2_INVENTORY_EVENT, () => {
    if (state.status?.coupon || state.status?.tries?.length) void refreshDailyWheel({ force: true, fresh: true });
  });
}

/** Open the dialog from anywhere (store card, column row, wallet, push). */
export function openDailyWheel(opts = {}) {
  pendingOpen = { tab: opts.tab || "odds", at: Date.now() };
  try {
    window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: pendingOpen }));
  } catch {
    /* no window */
  }
}
/** The host takes an open that came before it mounted (lazy chunk). */
export function takePendingWheelOpen() {
  const p = pendingOpen;
  pendingOpen = null;
  return p && Date.now() - p.at < 10000 ? p : null;
}

export function useDailyWheel() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
