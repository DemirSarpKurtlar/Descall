/**
 * "Dürt" client state: when I last poked each friend (the server allows one per pair per 5
 * minutes, socket dm:send { poke: true }), so every Dürt button shows the same cooldown.
 * The cooldown starts only when the server accepted the poke (my poke row comes back,
 * confirmPoke) or refused it with POKE_RATE_LIMITED (retryAfterMs, notePokeRefused). Any other
 * refusal (not friends, banned, timed out, filtered...) only ends the short "pending" state,
 * so a refused poke never locks the button for 5 minutes.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { POKE_GAP_MS } from "../../lib/dmStreakModel.js";
import { pokeCooldownLeft } from "./streakUi.js";

/** How long a sent poke waits for the server's answer before the button frees itself. */
export const POKE_PENDING_MS = 15000;

const lastAt = new Map();
const pending = new Map(); // peerId -> { tempId, at }
const listeners = new Set();
let version = 0;

function publish() {
  version += 1;
  for (const fn of listeners) fn();
}
function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const getVersion = () => version;

export function notePokeSent(peerId, at = Date.now()) {
  if (!peerId) return;
  const k = String(peerId);
  const hadPending = pending.delete(k);
  if ((lastAt.get(k) || 0) >= at) {
    if (hadPending) publish();
    return;
  }
  lastAt.set(k, at);
  publish();
}

/** The server stored my poke (its row came back): the 5 minute gap starts at `at`. */
export function confirmPoke(peerId, at = Date.now()) {
  notePokeSent(peerId, Number.isFinite(at) ? at : Date.now());
}

/** The server refused with POKE_RATE_LIMITED: the gap still runs for retryAfterMs. */
export function notePokeRefused(peerId, retryAfterMs, now = Date.now()) {
  if (!peerId) return;
  const k = String(peerId);
  pending.delete(k);
  const left = Math.max(0, Math.min(POKE_GAP_MS, Number(retryAfterMs) || 0));
  lastAt.set(k, now - (POKE_GAP_MS - left));
  publish();
}

/** Any other refusal (not friends, banned, timed out...): drop the pending send, no cooldown. */
export function clearPoke(peerId) {
  if (!peerId) return;
  if (pending.delete(String(peerId))) publish();
}

/** The peer whose poke used this tempId while it waits for the server, else null. */
export function pendingPokePeer(tempId) {
  if (!tempId) return null;
  for (const [peerId, p] of pending) if (p.tempId === tempId) return peerId;
  return null;
}

export function isPokePending(peerId, now = Date.now()) {
  const p = pending.get(String(peerId || ""));
  return Boolean(p && now - p.at < POKE_PENDING_MS);
}

export function lastPokeAt(peerId) {
  return lastAt.get(String(peerId || "")) || 0;
}

/**
 * Emit one poke. Returns { ok: true } or { ok: false, reason: "cooldown", leftMs } /
 * { ok: false, reason: "pending" } / { ok: false, reason: "offline" }. The server echoes the
 * stored row as a normal DM (App.jsx calls confirmPoke for it).
 */
export function sendPoke(socket, peerId, { now = Date.now(), seenAt = 0 } = {}) {
  if (!peerId) return { ok: false, reason: "offline" };
  const left = pokeCooldownLeft(Math.max(lastPokeAt(peerId), Number(seenAt) || 0), now);
  if (left > 0) return { ok: false, reason: "cooldown", leftMs: left };
  if (isPokePending(peerId, now)) return { ok: false, reason: "pending" };
  if (!socket?.emit) return { ok: false, reason: "offline" };
  const tempId = `poke-${now}-${Math.random().toString(36).slice(2, 8)}`;
  const k = String(peerId);
  pending.set(k, { tempId, at: now });
  socket.emit("dm:send", { toUserId: peerId, tempId, poke: true });
  publish();
  if (typeof setTimeout === "function") {
    const t = setTimeout(() => {
      if (pending.get(k)?.tempId === tempId) {
        pending.delete(k);
        publish();
      }
    }, POKE_PENDING_MS);
    t?.unref?.();
  }
  return { ok: true, tempId };
}

/**
 * Cooldown left for a friend (ms), re-rendering once a second only while it runs (no timer at
 * rest). `seenAt` = my newest poke in the loaded messages.
 */
export function usePokeCooldown(peerId, seenAt = 0) {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  const at = Math.max(lastPokeAt(peerId), Number(seenAt) || 0);
  const [now, setNow] = useState(() => Date.now());
  const left = pokeCooldownLeft(at, now);
  useEffect(() => {
    setNow(Date.now());
  }, [at]);
  useEffect(() => {
    if (!left) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [left > 0, at]); // eslint-disable-line react-hooks/exhaustive-deps
  return left;
}

export function _resetPokeState() {
  lastAt.clear();
  pending.clear();
  publish();
}
