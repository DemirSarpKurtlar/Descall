/**
 * Server events per server (the "Etkinlikler" row, live card, channel chips). One upcoming list
 * per server, loaded when that server is open (single flight, kept 60 s), refreshed by the
 * socket events `server:event:created|updated|cancelled|live|ended` (the server sends them
 * only to people who can see the event). A single timer moves "CANLI" / "21:00" chips when a
 * start time passes; it only runs while something is subscribed and sleeps up to a minute.
 */
import { listServerEvents } from "../api/serverEvents";
import { nextTickIn, upcomingOf } from "./serverEvents.js";

const FRESH_MS = 60_000;
const REFETCH_DEBOUNCE_MS = 400;
const CHANGE_EVENTS = ["created", "updated", "cancelled", "live", "ended"];

const servers = new Map(); // serverId -> { ready, events, can, channels, counts, at }
const inflight = new Map();
const listeners = new Set();
const pending = new Map(); // serverId -> timeout
let version = 0;
let clock = null;
let attached = null;
const handlers = [];

function key(id) {
  return String(id || "").toLowerCase();
}

function emit() {
  version += 1;
  for (const fn of [...listeners]) {
    try {
      fn();
    } catch {
      /* a listener failing never stops the others */
    }
  }
  planClock();
}

function allEvents() {
  const out = [];
  for (const s of servers.values()) out.push(...(s.events || []));
  return out;
}

function planClock() {
  if (clock) clearTimeout(clock);
  clock = null;
  if (!listeners.size) return;
  const events = allEvents();
  if (!events.length) return;
  clock = setTimeout(() => {
    clock = null;
    emit();
  }, nextTickIn(events, Date.now()));
}

export function subscribeServerEvents(fn) {
  listeners.add(fn);
  planClock();
  return () => {
    listeners.delete(fn);
    if (!listeners.size && clock) {
      clearTimeout(clock);
      clock = null;
    }
  };
}

export function serverEventsVersion() {
  return version;
}

/** { ready, events, can, channels, counts } or null before the first load. */
export function serverEventsOf(serverId) {
  return servers.get(key(serverId)) || null;
}

/** Upcoming / live events of every loaded server (channel chips find theirs by channel id). */
export function loadedServerEvents() {
  return allEvents();
}

export function loadServerEvents(serverId, { force = false } = {}) {
  const id = key(serverId);
  if (!id) return Promise.resolve(null);
  const have = servers.get(id);
  if (!force && have && Date.now() - have.at < FRESH_MS) return Promise.resolve(have);
  if (inflight.has(id)) return inflight.get(id);
  const p = listServerEvents(serverId, "upcoming")
    .then((r) => {
      const entry = {
        ready: r?.ready !== false,
        events: upcomingOf(r?.events || []),
        can: r?.can || { create: false, manage: false },
        channels: Array.isArray(r?.channels) ? r.channels : [],
        counts: r?.counts || { upcoming: 0, interested: 0, past: 0 },
        at: Date.now(),
      };
      servers.set(id, entry);
      emit();
      return entry;
    })
    .catch(() => {
      // Keep what we had; try again on the next open.
      if (have) servers.set(id, { ...have, at: Date.now() - FRESH_MS / 2 });
      return have || null;
    })
    .finally(() => inflight.delete(id));
  inflight.set(id, p);
  return p;
}

/** A changed event from one of our own requests: put it in place right away. */
export function applyServerEvent(ev) {
  if (!ev?.serverId) return;
  const id = key(ev.serverId);
  const have = servers.get(id);
  if (!have) return;
  const others = have.events.filter((e) => e.id !== ev.id);
  const keep = ev.status === "scheduled" || ev.status === "live";
  servers.set(id, { ...have, events: upcomingOf(keep ? [...others, ev] : others) });
  emit();
}

function scheduleRefetch(serverId) {
  const id = key(serverId);
  if (!servers.has(id)) return; // not open here: the next open loads it
  if (pending.has(id)) clearTimeout(pending.get(id));
  pending.set(
    id,
    setTimeout(() => {
      pending.delete(id);
      void loadServerEvents(id, { force: true });
    }, REFETCH_DEBOUNCE_MS)
  );
}

export function attachServerEventsSocket(socket) {
  if (!socket || typeof socket.on !== "function" || attached === socket) return;
  detachServerEventsSocket();
  attached = socket;
  for (const action of CHANGE_EVENTS) {
    const fn = (p = {}) => {
      scheduleRefetch(p.serverId);
      if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("descall:server-events-changed", { detail: { ...p, action } }));
    };
    socket.on(`server:event:${action}`, fn);
    handlers.push([`server:event:${action}`, fn]);
  }
}

export function detachServerEventsSocket() {
  if (attached) for (const [ev, fn] of handlers) attached.off?.(ev, fn);
  handlers.length = 0;
  attached = null;
}

export function resetServerEvents() {
  servers.clear();
  for (const t of pending.values()) clearTimeout(t);
  pending.clear();
  emit();
}
