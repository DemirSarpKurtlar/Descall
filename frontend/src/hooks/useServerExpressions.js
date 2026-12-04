/**
 * Loads a server's emoji and stickers into the registry (lib/serverEmojis.js) once per
 * session and keeps them live from the `server:emojis:updated` socket event. Returns the
 * registry version so callers re-render when something changes.
 */
import { useEffect, useSyncExternalStore } from "react";
import { getServerEmojis, getServerStickers } from "../api/servers";
import {
  applyServerExpressionUpdate,
  isServerExpressionsLoaded,
  registerServerExpressions,
  serverExpressionsVersion,
  subscribeServerExpressions,
} from "../lib/serverEmojis";

const inflight = new Map(); // serverId -> Promise
const failedAt = new Map(); // serverId -> ms (a failed load is retried after a minute)
const RETRY_MS = 60_000;

export function loadServerExpressions(serverId, { force = false } = {}) {
  const sid = String(serverId || "");
  if (!sid) return Promise.resolve();
  if (!force && isServerExpressionsLoaded(sid, "emoji") && isServerExpressionsLoaded(sid, "sticker")) return Promise.resolve();
  if (!force && Date.now() - (failedAt.get(sid) || 0) < RETRY_MS) return Promise.resolve();
  if (inflight.has(sid)) return inflight.get(sid);
  const p = Promise.all([
    getServerEmojis(sid).then((r) => registerServerExpressions(sid, "emoji", r?.emojis || [])),
    getServerStickers(sid).then((r) => registerServerExpressions(sid, "sticker", r?.stickers || [])),
  ])
    .catch(() => {
      failedAt.set(sid, Date.now());
    })
    .finally(() => {
      inflight.delete(sid);
    });
  inflight.set(sid, p);
  return p;
}

export function useServerExpressions(serverId, socket) {
  const version = useSyncExternalStore(subscribeServerExpressions, serverExpressionsVersion, serverExpressionsVersion);
  useEffect(() => {
    if (serverId) void loadServerExpressions(serverId);
  }, [serverId]);
  useEffect(() => {
    if (!socket || typeof socket.on !== "function") return undefined;
    const onUpdated = (payload) => {
      applyServerExpressionUpdate(payload);
    };
    socket.on("server:emojis:updated", onUpdated);
    return () => {
      socket.off?.("server:emojis:updated", onUpdated);
    };
  }, [socket]);
  return version;
}
