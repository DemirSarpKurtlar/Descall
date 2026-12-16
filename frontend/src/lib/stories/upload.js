/**
 * Story upload (POST /api/stories, multipart `file` + `meta`). One upload at a time, kept in
 * memory: closing the composer never loses it, a failed one can be retried or dropped, and
 * leaving the page while it runs asks first. Progress goes to the stories store
 * (setUploadState) so the rings, the strip and the upload card all show the same state.
 *   upload = { id, status: "uploading" | "processing" | "done" | "failed", progress 0..1,
 *              kind, mediaKind, error (stov.err.* key), canRetry }
 */
import { apiBase } from "../nodeRouting";
import { getToken } from "../storage";
import { setUploadState } from "./store.js";
import { rememberStory } from "./client.js";

let pending = null; // { id, file, filename, meta, kind, mediaKind }
let xhr = null;
let seq = 0;
let doneTimer = null;
const listeners = new Set();
let state = null;

/** What the feed store keeps for the own ring + strip bar: { active, progress, phase, kind } | null. */
export function storeUploadOf(up) {
  if (!up || (up.status !== "uploading" && up.status !== "processing")) return null;
  return {
    active: true,
    progress: up.status === "processing" ? 1 : Math.max(0, Math.min(1, Number(up.progress) || 0)),
    phase: up.status === "processing" ? "processing" : "upload",
    kind: up.kind || null,
  };
}

function publish(next) {
  state = next;
  try {
    setUploadState(storeUploadOf(next));
  } catch {
    /* store not ready */
  }
  for (const fn of listeners) fn(next);
}

export const getUpload = () => state;
export function onUpload(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Server answer ({ ok: false, error, code }) -> stov.err.* key. */
export function uploadErrorOf(status, body) {
  const code = String(body?.code || body?.error || "").toLowerCase();
  if (status === 0) return "network";
  if (code === "too_many") return "tooMany";
  if (code === "daily_limit") return "daily";
  if (code === "rate_limited") return "rateLimited";
  if (code === "media_blocked" || body?.errorKey === "media.blocked") return "blocked";
  if (code === "nothing_playing") return "nothingLive";
  if (code === "streak_unavailable") return "streakGone";
  if (code === "badge_unavailable") return "badgeGone";
  if (code === "too_long") return "videoLong";
  if (code === "too_complex") return "tooComplex";
  if (code === "too_large" || status === 413) return "tooLarge";
  if (code === "unsupported_media" || status === 415) return "type";
  if (code === "not_ready" || code === "db_busy" || status === 503) return "notReady";
  if (status === 429) return "rateLimited";
  return "failed";
}

function onBeforeUnload(e) {
  if (!state || (state.status !== "uploading" && state.status !== "processing")) return;
  e.preventDefault();
  e.returnValue = "";
}
let guarded = false;
function guard(on) {
  if (typeof window === "undefined" || on === guarded) return;
  guarded = on;
  if (on) window.addEventListener("beforeunload", onBeforeUnload);
  else window.removeEventListener("beforeunload", onBeforeUnload);
}

function run() {
  const job = pending;
  if (!job) return;
  clearTimeout(doneTimer);
  publish({ id: job.id, status: "uploading", progress: 0, kind: job.kind, mediaKind: job.mediaKind, error: null, canRetry: false });
  guard(true);
  const form = new FormData();
  form.append("meta", JSON.stringify(job.meta));
  if (job.file) form.append("file", job.file, job.filename || job.file.name || "story");
  const req = new XMLHttpRequest();
  xhr = req;
  req.open("POST", `${apiBase()}/api/stories`);
  const token = getToken();
  if (token) req.setRequestHeader("Authorization", `Bearer ${token}`);
  if (req.upload) {
    req.upload.onprogress = (e) => {
      if (xhr !== req || !e.lengthComputable || e.total <= 0) return;
      const p = Math.min(1, e.loaded / e.total);
      publish({ ...state, progress: p, status: p >= 1 ? "processing" : "uploading" });
    };
    req.upload.onload = () => {
      if (xhr === req) publish({ ...state, progress: 1, status: "processing" });
    };
  }
  req.onload = () => {
    if (xhr !== req) return;
    xhr = null;
    let body = null;
    try {
      body = JSON.parse(req.responseText || "null");
    } catch {
      body = null;
    }
    if (req.status >= 200 && req.status < 300) {
      pending = null;
      guard(false);
      const story = body?.story || (body?.id ? body : null);
      publish({ ...state, status: "done", progress: 1, story });
      try {
        rememberStory(story);
      } catch {
        /* the next feed load shows it */
      }
      doneTimer = setTimeout(() => {
        if (state?.id === job.id && state.status === "done") publish(null);
      }, 2600);
      return;
    }
    const error = uploadErrorOf(req.status, body);
    guard(false);
    const canRetry = !["tooMany", "daily", "blocked", "type", "tooLarge", "tooComplex", "videoLong", "nothingLive", "streakGone", "badgeGone"].includes(error);
    if (!canRetry) pending = null;
    publish({ ...state, status: "failed", error, canRetry });
  };
  req.onerror = () => {
    if (xhr !== req) return;
    xhr = null;
    guard(false);
    publish({ ...state, status: "failed", error: "network", canRetry: true });
  };
  req.send(form);
}

/** Start an upload. Returns false while another one is still running. */
export function startStoryUpload({ file = null, filename = "", meta, mediaKind = null }) {
  if (state && (state.status === "uploading" || state.status === "processing")) return false;
  seq += 1;
  pending = { id: `up${Date.now().toString(36)}${seq}`, file, filename, meta, kind: meta?.kind || "photo", mediaKind };
  run();
  return true;
}

export function retryStoryUpload() {
  if (!pending || (state && state.status !== "failed")) return false;
  run();
  return true;
}

/** Cancel a running upload or drop a failed one. */
export function cancelStoryUpload() {
  const req = xhr;
  xhr = null;
  pending = null;
  guard(false);
  clearTimeout(doneTimer);
  if (req) {
    try {
      req.abort();
    } catch {
      /* ignore */
    }
  }
  publish(null);
}

export const dismissStoryUpload = cancelStoryUpload;
export const hasPendingUpload = () => Boolean(pending);
