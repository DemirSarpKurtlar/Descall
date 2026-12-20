/**
 * Ortak beyaz tahta: "Sohbete gönder". The board becomes a PNG (render.js), goes through
 * the normal chat upload (POST /api/media/upload, so the media safety check applies) and
 * is sent as a plain image message of that conversation through the usual socket events
 * (dm:send / group:message / server:channel:message). Nothing here bypasses the chat's
 * own permission checks: the server applies them as for any message.
 *
 * The call screens read shareTargets / noteTextChannel from the App chunk; the PNG export
 * (render.js) is only needed once a board is sent, so it comes with the board chunk.
 */
import { uploadChatFile } from "../chatUpload.js";
import { apiBase } from "../nodeRouting.js";
import { getToken } from "../storage.js";

const LAST_KEY = "descall:wb:lastText";

/** Remember the last text channel opened per server (default "Nereye" of a voice board). */
export function noteTextChannel(serverId, channelId, store = typeof sessionStorage !== "undefined" ? sessionStorage : null) {
  if (!serverId || !channelId || !store) return;
  try {
    const map = JSON.parse(store.getItem(LAST_KEY) || "{}");
    map[String(serverId)] = String(channelId);
    store.setItem(LAST_KEY, JSON.stringify(map));
  } catch {
    /* private mode */
  }
}

function lastTextChannel(serverId, store) {
  try {
    return JSON.parse(store?.getItem(LAST_KEY) || "{}")[String(serverId)] || null;
  } catch {
    return null;
  }
}

/**
 * Where the board can go, first = default.
 *   dm: the DM with the peer; group: the group chat; server: text channels you can send in,
 *   the last one you opened in that server first.
 */
export function shareTargets({ scope, peer = null, groupName = "", server = null, canSend = () => true, store = typeof sessionStorage !== "undefined" ? sessionStorage : null } = {}) {
  if (!scope) return [];
  if (scope.kind === "dm") return [{ kind: "dm", id: String(scope.peerId), label: peer?.label || "", prefix: "@" }];
  if (scope.kind === "group") return [{ kind: "group", id: String(scope.groupId), label: groupName || "", prefix: "" }];
  if (scope.kind !== "server" || !server) return [];
  const text = (server.channels || []).filter((c) => (c?.type === "text" || c?.type === "announcement") && canSend(c));
  const last = lastTextChannel(scope.serverId, store);
  const list = text.map((c) => ({ kind: "channel", id: String(c.id), serverId: String(scope.serverId), label: c.label || c.name || "", prefix: "#" }));
  const i = last ? list.findIndex((t) => t.id === String(last)) : -1;
  if (i > 0) list.unshift(...list.splice(i, 1));
  return list;
}

export function boardFileName(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `descall-tahta-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}.png`;
}

/** Message payload for the socket event of a target (pure, tested). */
export function messageFor(target, media, tempId) {
  const base = { tempId, mediaUrl: media.url, mediaType: media.mediaType || "image" };
  if (target.kind === "dm") {
    return ["dm:send", { ...base, toUserId: target.id, text: "", mimeType: media.mimeType || "image/png", size: media.size, originalName: media.originalName }];
  }
  if (target.kind === "group") return ["group:message", { ...base, groupId: target.id, content: "" }];
  if (target.kind === "channel") return ["server:channel:message", { ...base, serverId: target.serverId, channelId: target.id, content: "" }];
  return null;
}

/**
 * Export + upload + send. Resolves { ok: true } or throws an Error with .code from
 * uploadChatFile ("BLOCKED" = the safety check refused it).
 */
export async function sendBoardToChat({ items, paper = false, target, socket, onProgress } = {}) {
  if (!target || !socket) {
    const err = new Error("FAILED");
    err.code = "FAILED";
    throw err;
  }
  const { exportBoardPng } = await import("./render.js");
  const blob = await exportBoardPng(items, { paper });
  const name = boardFileName();
  const file = typeof File === "function" ? new File([blob], name, { type: "image/png" }) : blob;
  const media = await uploadChatFile(file, { base: apiBase(), token: getToken(), filename: name, onProgress });
  const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  const msg = messageFor(target, { ...media, originalName: media.originalName || name }, tempId);
  if (!msg) throw Object.assign(new Error("FAILED"), { code: "FAILED" });
  socket.emit(msg[0], msg[1]);
  return { ok: true };
}
