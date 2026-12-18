/**
 * Per-channel mute prefs for server text / announcement channels and categories.
 * localStorage is the optimistic cache; the API is the source of truth on login / toggle, and
 * the socket event server:channel:mute keeps every device of the member in step live.
 *
 * Discord: a muted channel (or a channel under a muted category) shows no white unread dot,
 * makes no sound and sends no plain push; its @mentions still count (red) and notify.
 * `registerChannelParents(servers)` lets `isChannelEffectivelyMuted(id)` see the category.
 */

import { apiBase } from "./nodeRouting.js";
import { getToken } from "./storage.js";

const KEY = "descall_muted_server_channels";
const EVT = "descall:channel-mutes";
const parentOf = new Map(); // channelId -> category id (from the server list)

function readMap() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeMap(map) {
  try {
    localStorage.setItem(KEY, JSON.stringify(map));
  } catch {
    /* ignore */
  }
  try {
    window.dispatchEvent(new CustomEvent(EVT));
  } catch {
    /* ssr */
  }
}

/** Remember each channel's category from a server list (`servers[].channels[].parentId`). */
export function registerChannelParents(servers = []) {
  parentOf.clear();
  for (const s of servers || []) {
    for (const c of s?.channels || []) {
      if (c?.id == null) continue;
      const p = c.parentId ?? c.parent_id ?? null;
      if (p != null && p !== "") parentOf.set(String(c.id), String(p));
    }
  }
}

/** The channel itself or its category is muted (`parentId` overrides the registry). */
export function isChannelEffectivelyMuted(channelId, parentId) {
  if (!channelId) return false;
  const map = readMap();
  if (map[String(channelId)]) return true;
  const p = parentId !== undefined ? parentId : parentOf.get(String(channelId));
  return p != null && p !== "" && Boolean(map[String(p)]);
}

/** Change from another device (socket server:channel:mute) or this one. */
export function subscribeChannelMutes(cb) {
  const onStorage = (e) => { if (!e || e.key === KEY) cb(); };
  window.addEventListener(EVT, cb);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVT, cb);
    window.removeEventListener("storage", onStorage);
  };
}

async function apiRequest(path, { method = "GET", body } = {}) {
  const token = getToken();
  const res = await fetch(`${apiBase()}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error || data?.message || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export function isChannelMuted(channelId) {
  if (!channelId) return false;
  return Boolean(readMap()[String(channelId)]);
}

export function setChannelMuted(channelId, muted) {
  if (!channelId) return false;
  const map = readMap();
  const id = String(channelId);
  if (muted) map[id] = true;
  else delete map[id];
  writeMap(map);
  return Boolean(muted);
}

export function toggleChannelMute(channelId) {
  const next = !isChannelMuted(channelId);
  setChannelMuted(channelId, next);
  return next;
}

export function getMutedChannelIds() {
  return Object.keys(readMap());
}

/** Pull muted channel ids from API and merge into localStorage cache. */
export async function syncChannelMutesFromServer() {
  const data = await apiRequest("/api/servers/me/channel-mutes");
  const ids = Array.isArray(data?.channelIds) ? data.channelIds : [];
  const map = {};
  for (const id of ids) {
    if (id) map[String(id)] = true;
  }
  writeMap(map);
  return ids.map(String);
}

/** Optimistic local update + API sync. */
export async function setChannelMutedAsync(channelId, serverId, muted) {
  if (!channelId || !serverId) {
    setChannelMuted(channelId, muted);
    return Boolean(muted);
  }
  const prev = isChannelMuted(channelId);
  setChannelMuted(channelId, muted);
  try {
    await apiRequest(`/api/servers/${serverId}/channels/${channelId}/mute`, {
      method: "PUT",
      body: { muted: Boolean(muted) },
    });
    return Boolean(muted);
  } catch (err) {
    setChannelMuted(channelId, prev);
    throw err;
  }
}
