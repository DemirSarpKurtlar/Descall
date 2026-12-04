/**
 * "Dürt" client state: when I last poked each friend (the server allows one per pair per 5
 * minutes, socket dm:send { poke: true }), so every Dürt button shows the same cooldown.
 * Fed by sendPoke() and by the server's POKE_RATE_LIMITED refusal (retryAfterMs).
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { POKE_GAP_MS } from "../../lib/dmStreakModel.js";
import { pokeCooldownLeft } from "./streakUi.js";

const lastAt = new Map();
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
  if ((lastAt.get(k) || 0) >= at) return;
  lastAt.set(k, at);
  publish();
}

/** The server refused: the gap still runs for retryAfterMs. */
export function notePokeRefused(peerId, retryAfterMs, now = Date.now()) {
  if (!peerId) return;
  const left = Math.max(0, Math.min(POKE_GAP_MS, Number(retryAfterMs) || 0));
  lastAt.set(String(peerId), now - (POKE_GAP_MS - left));
  publish();
}

/** A failed send (not friends): forget the optimistic stamp. */
export function clearPoke(peerId) {
  if (!peerId) return;
  lastAt.delete(String(peerId));
  publish();
}

export function lastPokeAt(peerId) {
  return lastAt.get(String(peerId || "")) || 0;
}

/**
 * Emit one poke. Returns { ok: true } or { ok: false, reason: "cooldown", leftMs } /
 * { ok: false, reason: "offline" }. The server echoes the stored row as a normal DM.
 */
export function sendPoke(socket, peerId, { now = Date.now(), seenAt = 0 } = {}) {
  if (!peerId) return { ok: false, reason: "offline" };
  const left = pokeCooldownLeft(Math.max(lastPokeAt(peerId), Number(seenAt) || 0), now);
  if (left > 0) return { ok: false, reason: "cooldown", leftMs: left };
  if (!socket?.emit) return { ok: false, reason: "offline" };
  const tempId = `poke-${now}-${Math.random().toString(36).slice(2, 8)}`;
  socket.emit("dm:send", { toUserId: peerId, tempId, poke: true });
  notePokeSent(peerId, now);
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
  publish();
}
