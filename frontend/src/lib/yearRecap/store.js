/**
 * Descall Yılın, client state: one GET /api/year per session (again on `year:ready` and after
 * the account changes), the entry points read it through useYearRecap(), the player opens
 * through openYearRecap() (window event `descall:year-open`, kept for YearHost if it mounts
 * later, like lib/stories/store.js). No polling: nothing reads the server while nothing changes.
 */
import { useSyncExternalStore } from "react";
import { getYearRecap, markYearRecap } from "../../api/yearRecap.js";

export const YEAR_OPEN_EVENT = "descall:year-open";
const DISMISS_KEY = "descall:year-dismissed";
const PENDING_OPEN_MS = 15000;

let state = { loaded: false, view: null };
let me = null;
let loading = null;
let pendingOpen = null;
const listeners = new Set();

function publish(patch) {
  state = { ...state, ...patch };
  listeners.forEach((fn) => {
    try {
      fn(state);
    } catch {
      /* one listener must not stop the others */
    }
  });
}

export function subscribeYear(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const get = () => state;
export function useYearRecap() {
  return useSyncExternalStore(subscribeYear, get, get);
}

/** The banner was closed on this device (the server keeps dismissed_at too). */
export function dismissedLocally() {
  try {
    return localStorage.getItem(DISMISS_KEY) === `${me || ""}:2026`;
  } catch {
    return false;
  }
}

export function refreshYear({ force = false } = {}) {
  if (loading) return loading;
  if (!force && state.loaded) return Promise.resolve(state);
  loading = getYearRecap()
    .then((view) => {
      publish({ loaded: true, view: view && typeof view === "object" ? view : null });
      return state;
    })
    .catch(() => {
      if (!state.loaded) publish({ loaded: true, view: null });
      return state;
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

export function setYearMe(id) {
  const next = id == null || id === "" ? null : String(id);
  if (next === me) return;
  me = next;
  state = { loaded: false, view: null };
  publish({});
  if (next) void refreshYear({ force: true });
}

/** seen | dismissed | shared: optimistic on this device, then the POST. */
export function markYear(field) {
  const v = state.view;
  if (v && v.recap) {
    const key = field === "dismissed" ? "dismissed" : field;
    if (!v[key]) publish({ view: { ...v, [key]: true } });
  }
  if (field === "dismissed") {
    try {
      localStorage.setItem(DISMISS_KEY, `${me || ""}:2026`);
    } catch {
      /* private mode */
    }
  }
  return markYearRecap(field).catch(() => null);
}

export function openYearRecap(detail = {}) {
  if (typeof window === "undefined") return;
  pendingOpen = { detail, at: Date.now() };
  window.dispatchEvent(new CustomEvent(YEAR_OPEN_EVENT, { detail }));
}
export function takePendingYearOpen() {
  const p = pendingOpen;
  pendingOpen = null;
  if (!p || Date.now() - p.at > PENDING_OPEN_MS) return null;
  return p;
}

const onReady = () => {
  void refreshYear({ force: true });
};

/** Wire one socket (App.jsx): `year:ready` = the recap was just computed / announced. */
export function attachYearSocket(socket, id) {
  setYearMe(id);
  if (!socket?.on) return () => {};
  socket.on("year:ready", onReady);
  return () => socket.off?.("year:ready", onReady);
}

/** `/?year=1` (push / deep link) opens the player once the app is up. */
export function takeYearDeepLink() {
  if (typeof window === "undefined") return false;
  try {
    const u = new URL(window.location.href);
    if (u.searchParams.get("year") !== "1") return false;
    u.searchParams.delete("year");
    window.history.replaceState(window.history.state, "", `${u.pathname}${u.search}${u.hash}`);
    return true;
  } catch {
    return false;
  }
}

export const __test = { reset: () => { state = { loaded: false, view: null }; me = null; loading = null; pendingOpen = null; } };
