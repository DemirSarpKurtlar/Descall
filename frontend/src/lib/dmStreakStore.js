/**
 * DM serisi store: one view per friend (backend lib/dmStreaks/model.js viewFor), fed by
 * GET /api/dm-streaks and the socket events dm:streak / :milestone / :restored / :risk / :broken.
 * React reads it with useDmStreak(peerId) / useDmStreaks(); App.jsx wires the socket once.
 * A minute ticker re-renders subscribers so the hourglass (20:00) and countdowns stay true.
 */

import { useSyncExternalStore } from "react";
import { listDmStreaks } from "../api/dmStreaks";
import { hapticSuccess } from "./fluid/haptics.js";

const state = {
  ready: false,
  byPeer: Object.create(null),
  best: 0,
  freeRestoresLeft: null,
  plus: false,
  settings: { showBest: true, notifyRisk: true, notifyBreak: true },
  tick: 0,
  celebrations: [], // { id, peerId, milestone, count, reward, badge }
};
let snapshot = { ...state };
const listeners = new Set();
let ticker = null;
let loading = null;
let lastLoad = 0;

function publish() {
  snapshot = { ...state, byPeer: { ...state.byPeer }, celebrations: state.celebrations.slice() };
  for (const fn of listeners) fn();
}

function subscribe(fn) {
  listeners.add(fn);
  if (!ticker && typeof window !== "undefined") {
    ticker = setInterval(() => {
      state.tick += 1;
      publish();
    }, 60000);
  }
  return () => {
    listeners.delete(fn);
    if (!listeners.size && ticker) {
      clearInterval(ticker);
      ticker = null;
    }
  };
}

const getSnapshot = () => snapshot;

export function setStreakView(peerId, view) {
  if (!peerId) return;
  if (view) state.byPeer[String(peerId)] = view;
  else delete state.byPeer[String(peerId)];
  publish();
}

/** Load (or refresh) every streak; at most once per 20 s unless forced. */
export async function refreshDmStreaks({ force = false } = {}) {
  if (loading) return loading;
  if (!force && Date.now() - lastLoad < 20000 && state.ready) return snapshot;
  loading = listDmStreaks()
    .then((out) => {
      lastLoad = Date.now();
      state.ready = Boolean(out?.ready);
      state.byPeer = Object.create(null);
      for (const v of out?.streaks || []) if (v?.peerId) state.byPeer[String(v.peerId)] = v;
      state.best = Number(out?.best) || 0;
      state.freeRestoresLeft = out?.freeRestoresLeft ?? null;
      state.plus = Boolean(out?.plus);
      if (out?.settings) state.settings = { ...state.settings, ...out.settings };
      publish();
      return snapshot;
    })
    .catch(() => snapshot)
    .finally(() => {
      loading = null;
    });
  return loading;
}

export function setDmStreakSettings(next) {
  state.settings = { ...state.settings, ...next };
  publish();
}

export function dismissCelebration(id) {
  state.celebrations = state.celebrations.filter((c) => c.id !== id);
  publish();
}

export function resetDmStreaks() {
  state.ready = false;
  state.byPeer = Object.create(null);
  state.best = 0;
  state.celebrations = [];
  lastLoad = 0;
  publish();
}

/** Wire one socket (App.jsx, on every new socket). Returns the cleanup. */
export function attachDmStreakSocket(socket) {
  if (!socket?.on) return () => {};
  const onView = ({ peerId, view } = {}) => {
    if (!peerId) return;
    setStreakView(peerId, view || null);
    if (view && view.best > state.best) {
      state.best = view.best;
      publish();
    }
  };
  const onMilestone = (p = {}) => {
    if (!p.peerId || !p.milestone) return;
    const id = `${p.peerId}:${p.milestone}`;
    if (state.celebrations.some((c) => c.id === id)) return;
    state.celebrations = [...state.celebrations, { id, peerId: String(p.peerId), milestone: p.milestone, count: p.count || p.milestone, reward: p.reward || p.plannedReward || 0, badge: p.badge || null }].slice(-4);
    publish();
    // New streak milestone: success tick on the iPhone / Android app.
    hapticSuccess();
  };
  const onRefresh = () => {
    void refreshDmStreaks({ force: true });
  };
  socket.on("dm:streak", onView);
  socket.on("dm:streak:restored", onView);
  socket.on("dm:streak:milestone", onMilestone);
  socket.on("dm:streak:broken", onRefresh);
  socket.on("dm:streak:risk", onRefresh);
  socket.on("connect", onRefresh);
  return () => {
    socket.off?.("dm:streak", onView);
    socket.off?.("dm:streak:restored", onView);
    socket.off?.("dm:streak:milestone", onMilestone);
    socket.off?.("dm:streak:broken", onRefresh);
    socket.off?.("dm:streak:risk", onRefresh);
    socket.off?.("connect", onRefresh);
  };
}

export function useDmStreaks() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** The server view for one friend (or null) + the store tick for live re-reads. */
export function useDmStreak(peerId) {
  const s = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return peerId ? s.byPeer[String(peerId)] || null : null;
}

export function dmStreakSnapshot() {
  return snapshot;
}
