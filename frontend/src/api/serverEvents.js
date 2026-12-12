/**
 * Server events API (backend routes/serverEvents.js). Errors carry `code` (sev.err.*).
 */
import { apiBase } from "../lib/nodeRouting";
import { getToken } from "../lib/storage";
import { httpError } from "./httpError";
import { uiLanguageHeaders } from "./uiLanguageHeader.js";

async function request(path, { method = "GET", body, form } = {}) {
  const token = getToken();
  const res = await fetch(`${apiBase()}/api/servers${path}`, {
    method,
    headers: {
      ...(form ? {} : { "Content-Type": "application/json" }),
      ...uiLanguageHeaders(),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: form || (body !== undefined ? JSON.stringify(body) : undefined),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = httpError(data, res.status);
    err.code = data?.code || (res.status === 429 ? "RATE_LIMITED" : null);
    err.status = res.status;
    err.body = data;
    throw err;
  }
  return data;
}

const base = (serverId) => `/${encodeURIComponent(serverId)}/events`;
const one = (serverId, eventId) => `${base(serverId)}/${encodeURIComponent(eventId)}`;

/** { ready, scope, events, counts, badge, can, channels } */
export function listServerEvents(serverId, scope = "upcoming") {
  return request(`${base(serverId)}?scope=${encodeURIComponent(scope)}`);
}
export function getServerEvent(serverId, eventId) {
  return request(one(serverId, eventId));
}
export function createServerEvent(serverId, body) {
  return request(base(serverId), { method: "POST", body });
}
export function updateServerEvent(serverId, eventId, body) {
  return request(one(serverId, eventId), { method: "PATCH", body });
}
export function cancelServerEvent(serverId, eventId) {
  return request(one(serverId, eventId), { method: "DELETE" });
}
export function startServerEvent(serverId, eventId) {
  return request(`${one(serverId, eventId)}/start`, { method: "POST" });
}
export function endServerEvent(serverId, eventId) {
  return request(`${one(serverId, eventId)}/end`, { method: "POST" });
}
/** patch = { notifyBefore?, notifyStart?, skipThisTime? } */
export function setServerEventInterest(serverId, eventId, patch = {}) {
  return request(`${one(serverId, eventId)}/interest`, { method: "PUT", body: patch });
}
export function removeServerEventInterest(serverId, eventId) {
  return request(`${one(serverId, eventId)}/interest`, { method: "DELETE" });
}
export function uploadServerEventCover(serverId, eventId, file) {
  const form = new FormData();
  form.append("file", file);
  return request(`${one(serverId, eventId)}/cover`, { method: "POST", form });
}
