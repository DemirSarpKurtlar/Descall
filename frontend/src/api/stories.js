/**
 * In-app stories (draft B "Tam ekran", docs/design/in-app-stories/BUILD_SPEC.md), REST side.
 * Backend: routes/stories.js under /api/stories (requireAuth). Before the migration every GET
 * answers `{ ready: false }` and writes answer 503 `{ code: "not_ready" }`.
 *
 *   getStoryFeed()                         GET  /feed            -> { ready, me: { stories }, people: [...] }
 *   getUserStories(userId)                 GET  /user/:userId    -> { ready, stories } (404 when not visible)
 *   createStory({ kind, body, file, audience }, { onProgress, signal })   audience "all" | "close" (yakın arkadaşlar)
 *                                          POST /  multipart (file + meta JSON) -> Story
 *   deleteStory(id)                        DELETE /:id
 *   viewStory(id)                          POST /:id/view
 *   reactStory(id, reaction)               POST /:id/react { reaction }
 *   replyStory(id, text)                   POST /:id/reply { text }
 *   getStoryViewers(id)                    GET  /:id/viewers     -> { count, reactions, replies, viewers }
 *   getStoryThumb(id)                      GET  /:id/thumb       -> { url } (404 = the story is gone)
 *   getStorySettings() / saveStorySettings(patch)   GET | PUT /settings
 *   getStickerResults(id)                  GET  /:id/stickers    -> { ready, owner, results } (story editor draft A)
 *   answerSticker(id, stickerId, answer)   POST /:id/stickers/:stickerId { choice | value | text | join (+ startsAt) | remind }
 *   leaveSticker(id, stickerId)            DELETE /:id/stickers/:stickerId (Vazgeç / reminder off; stickers polish 18 Dec 2026)
 *   muteStoryUser(userId) / unmuteStoryUser(userId) PUT | DELETE /mutes/:userId
 */
import { authedRequest } from "./authedHttp";
import { apiBase } from "../lib/nodeRouting";
import { getToken } from "../lib/storage";

const BASE = "/api/stories";
const enc = (v) => encodeURIComponent(String(v ?? ""));

export const getStoryFeed = ({ signal } = {}) => authedRequest(`${BASE}/feed`, { signal });
export const getUserStories = (userId) => authedRequest(`${BASE}/user/${enc(userId)}`);
export const deleteStory = (id) => authedRequest(`${BASE}/${enc(id)}`, { method: "DELETE" });
export const viewStory = (id) => authedRequest(`${BASE}/${enc(id)}/view`, { method: "POST", body: {} });
export const reactStory = (id, reaction) => authedRequest(`${BASE}/${enc(id)}/react`, { method: "POST", body: { reaction } });
export const replyStory = (id, text) => authedRequest(`${BASE}/${enc(id)}/reply`, { method: "POST", body: { text } });
export const getStoryViewers = (id) => authedRequest(`${BASE}/${enc(id)}/viewers`);
export const getStoryThumb = (id) => authedRequest(`${BASE}/${enc(id)}/thumb`);
export const getStickerResults = (id) => authedRequest(`${BASE}/${enc(id)}/stickers`);
export const answerSticker = (id, stickerId, answer) => authedRequest(`${BASE}/${enc(id)}/stickers/${enc(stickerId)}`, { method: "POST", body: answer || {} });
export const leaveSticker = (id, stickerId) => authedRequest(`${BASE}/${enc(id)}/stickers/${enc(stickerId)}`, { method: "DELETE" });
export const getStorySettings = () => authedRequest(`${BASE}/settings`);
export const saveStorySettings = (patch) => authedRequest(`${BASE}/settings`, { method: "PUT", body: patch });
export const muteStoryUser = (userId) => authedRequest(`${BASE}/mutes/${enc(userId)}`, { method: "PUT", body: {} });
export const unmuteStoryUser = (userId) => authedRequest(`${BASE}/mutes/${enc(userId)}`, { method: "DELETE" });

function storyError(status, body) {
  const code = String(body?.code || (status === 503 ? "not_ready" : status === 413 ? "too_large" : "failed"));
  const err = new Error(body?.error || code);
  err.status = status;
  err.code = code === "MEDIA_BLOCKED" || body?.errorKey === "media.blocked" ? "media_blocked" : code;
  if (typeof body?.errorKey === "string") err.errorKey = body.errorKey;
  return err;
}

/**
 * New story. Photo / video send the file; text / streak / badge / now send only `meta`.
 * onProgress(0..1) follows the upload bytes. Rejects with an Error whose `.code` is the
 * server code (too_many, nothing_playing, not_ready, media_blocked, ...) or "aborted".
 */
export function createStory({ kind, body = {}, file = null, filename, audience } = {}, { onProgress, signal } = {}) {
  if (signal?.aborted) {
    const e = new Error("aborted");
    e.code = "aborted";
    return Promise.reject(e);
  }
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append("meta", JSON.stringify(audience === "close" ? { kind, body, audience } : { kind, body }));
    if (file) {
      if (filename) form.append("file", file, filename);
      else form.append("file", file);
    }
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${apiBase()}${BASE}`);
    const token = getToken();
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    const onAbort = () => {
      try {
        xhr.abort();
      } catch {
        /* already done */
      }
    };
    signal?.addEventListener?.("abort", onAbort, { once: true });
    if (xhr.upload && typeof onProgress === "function") {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && e.total > 0) onProgress(Math.min(1, e.loaded / e.total));
      };
    }
    xhr.onload = () => {
      signal?.removeEventListener?.("abort", onAbort);
      let out = null;
      try {
        out = JSON.parse(xhr.responseText || "null");
      } catch {
        out = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && out) return resolve(out.story || out);
      return reject(storyError(xhr.status, out));
    };
    xhr.onerror = () => {
      signal?.removeEventListener?.("abort", onAbort);
      reject(storyError(0, null));
    };
    xhr.onabort = () => {
      const e = new Error("aborted");
      e.code = "aborted";
      reject(e);
    };
    xhr.send(form);
  });
}
