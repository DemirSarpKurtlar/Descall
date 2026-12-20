/**
 * Doğrudan ses linki API (backend/routes/voiceLinks.js, mounted under /api/servers).
 */
import { apiBase } from "../lib/nodeRouting";
import { getToken } from "../lib/storage";
import { httpError } from "./httpError";
import { uiLanguageHeaders } from "./uiLanguageHeader.js";

async function request(path, { method = "GET", body } = {}) {
  const token = getToken();
  const res = await fetch(`${apiBase()}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...uiLanguageHeaders(),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = httpError(data, res.status);
    err.code = data?.code || null;
    err.status = res.status;
    err.body = data;
    throw err;
  }
  return data;
}

/** Create a voice link for a voice / stage channel: { link: { code, url, expiresAt, silent, ... } }. */
export function createVoiceLink(serverId, channelId, { maxAgeSeconds, maxUses, silent } = {}) {
  return request(`/api/servers/${encodeURIComponent(serverId)}/channels/${encodeURIComponent(channelId)}/voice-link`, {
    method: "POST",
    body: { maxAgeSeconds, maxUses, silent },
  });
}

/** Public preview (works signed out): { link, server, channel, voice, access }. */
export function previewVoiceLink(code) {
  return request(`/api/servers/voice-links/${encodeURIComponent(code)}`);
}

/** Join the server (when needed) and get the voice channel: { server, voice: { access, silent, channel } }. */
export function joinVoiceLink(code) {
  return request(`/api/servers/voice-links/${encodeURIComponent(code)}/join`, { method: "POST" });
}
