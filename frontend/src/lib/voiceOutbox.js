/**
 * Voice notes on their way to the server (draft A, Dec 2026).
 *
 * "Gönder" hands the take to this store and frees the composer at once. The
 * note shows as a bubble at the bottom of its own chat (VoiceOutbox.jsx) with
 * the upload progress and an X; a failed note keeps "Tekrar dene" + "Sil" and
 * "Kayıt bu cihazda saklandı". The blob stays in memory and in IndexedDB until
 * the server has the message or the person deletes it, so it survives a chat
 * switch and a reload. Uploads finish into the chat they were recorded in, even
 * when another chat is open by then (the sender gets an explicit target).
 *
 * State rules (one upload per note, retry, cancel) are in voiceRecorderModel.js.
 */
import { useSyncExternalStore } from "react";
import { newOutboxItem, outboxReducer, shouldAutoRetry, voiceMessagePayload } from "./voiceRecorderModel.js";
import { uploadChatFile } from "./chatUpload.js";
import { rememberPeaks } from "./voiceAudio.js";
import { apiBase } from "./nodeRouting.js";
import { getToken } from "./storage.js";
import { setActivityFlag } from "./updateTiming.js";

const DB_NAME = "descall-voice-outbox";
const STORE = "notes";

const items = new Map(); // id -> item (no blob)
const blobs = new Map(); // id -> Blob
const controllers = new Map(); // id -> AbortController
const listeners = new Set();
let snapshot = [];
let owner = null;
let loadedFor = null;
let sender = null;

function emit() {
  snapshot = [...items.values()].filter((it) => !owner || !it.ownerId || it.ownerId === owner)
    .sort((a, b) => a.createdAt - b.createdAt);
  setActivityFlag("voice-outbox", snapshot.some((it) => it.status === "uploading" || it.status === "queued"));
  for (const fn of listeners) { try { fn(); } catch { /* ignore */ } }
}

function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// ---------------------------------------------------------------------------
// IndexedDB (best effort: private windows / old engines just keep memory).

let dbPromise = null;
function openDb() {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return dbPromise;
}

async function idb(mode, fn) {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req?.result ?? null);
      tx.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function persist(item, blob) {
  const { status, progress, attempts, autoRetries, error, offline, ...keep } = item;
  return idb("readwrite", (s) => s.put({ ...keep, blob }));
}

function unpersist(id) {
  return idb("readwrite", (s) => s.delete(id));
}

/** Load the notes this account left unsent (after a reload / restart). */
export async function loadVoiceOutbox(ownerId) {
  owner = ownerId ? String(ownerId) : null;
  emit();
  if (!owner || loadedFor === owner) return;
  loadedFor = owner;
  const rows = await idb("readonly", (s) => s.getAll());
  if (!Array.isArray(rows)) return;
  for (const row of rows) {
    if (!row?.id || items.has(row.id) || String(row.ownerId || "") !== owner || !(row.blob instanceof Blob)) continue;
    const item = outboxReducer({ ...newOutboxItem(row), upload: row.upload || null }, { type: "interrupted" });
    items.set(row.id, item);
    blobs.set(row.id, row.blob);
  }
  emit();
}

// ---------------------------------------------------------------------------

/** App.jsx's onSendMessage (it honours payload.target). Updated on every composer render. */
export function setVoiceSender(fn) {
  sender = typeof fn === "function" ? fn : sender;
}

function update(id, action) {
  const cur = items.get(id);
  if (!cur) return null;
  const next = outboxReducer(cur, action);
  if (next !== cur) {
    items.set(id, next);
    emit();
  }
  return next;
}

async function run(id, { auto = false } = {}) {
  const before = items.get(id);
  const started = update(id, { type: "start", auto });
  if (!started || started === before) return; // already uploading / sent: one upload per note
  const blob = blobs.get(id);
  try {
    let upload = started.upload;
    if (!upload) {
      if (!blob) throw Object.assign(new Error("MISSING"), { code: "MISSING" });
      const ctrl = new AbortController();
      controllers.set(id, ctrl);
      const ext = /mp4|aac|m4a/.test(started.mime) ? "m4a" : /wav/.test(started.mime) ? "wav" : /ogg/.test(started.mime) ? "ogg" : "webm";
      let lastEmit = 0;
      upload = await uploadChatFile(blob, {
        base: apiBase(),
        token: getToken(),
        signal: ctrl.signal,
        filename: `voice-${started.createdAt}.${ext}`,
        onProgress: (p) => {
          const now = Date.now();
          if (p < 1 && now - lastEmit < 80) return;
          lastEmit = now;
          update(id, { type: "progress", progress: p });
        },
      });
      controllers.delete(id);
      if (items.get(id)?.status !== "uploading") return; // cancelled / deleted meanwhile
      update(id, { type: "uploaded", upload });
      persist(items.get(id), blob);
    }
    if (typeof sender !== "function") throw Object.assign(new Error("NO_SENDER"), { code: "NO_SENDER" });
    const item = items.get(id);
    rememberPeaks(upload.url, item.peaks);
    sender(voiceMessagePayload(item, upload));
    update(id, { type: "done" });
    forget(id);
  } catch (err) {
    controllers.delete(id);
    if (err?.code === "ABORTED" || items.get(id)?.status !== "uploading") return;
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    update(id, { type: "fail", code: err?.code || "FAILED", offline });
  }
}

function forget(id) {
  items.delete(id);
  blobs.delete(id);
  controllers.delete(id);
  unpersist(id);
  emit();
}

/**
 * Queue a note and start its upload. Returns the item id.
 * note: { convKey, target, ownerId, blob, mime, ms, peaks, replyMeta }
 */
export function enqueueVoiceNote(note) {
  const id = `vn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const item = newOutboxItem({ ...note, id, ownerId: note?.ownerId || owner });
  items.set(id, item);
  blobs.set(id, note.blob);
  emit();
  persist(item, note.blob);
  run(id);
  return id;
}

export function retryVoiceNote(id) {
  return run(id);
}

/** X on the uploading bubble: stops the upload, the note stays (Tekrar dene / Sil). */
export function cancelVoiceNote(id) {
  try { controllers.get(id)?.abort(); } catch { /* ignore */ }
  controllers.delete(id);
  update(id, { type: "cancel" });
}

export function deleteVoiceNote(id) {
  try { controllers.get(id)?.abort(); } catch { /* ignore */ }
  forget(id);
}

export function voiceNoteBlob(id) {
  return blobs.get(id) || null;
}

export function getVoiceOutbox() {
  return snapshot;
}

const EMPTY = Object.freeze([]);
const byConv = new Map();
function selectConv(convKey) {
  const list = snapshot.filter((it) => it.convKey === convKey);
  const prev = byConv.get(convKey);
  if (prev && prev.length === list.length && prev.every((it, i) => it === list[i])) return prev;
  const next = list.length ? list : EMPTY;
  byConv.set(convKey, next);
  return next;
}

/** Notes of one chat (stable array while nothing changes). */
export function useVoiceOutbox(convKey) {
  return useSyncExternalStore(subscribe, () => (convKey ? selectConv(convKey) : EMPTY), () => EMPTY);
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => {
    for (const it of snapshot) if (shouldAutoRetry(it, true)) run(it.id, { auto: true });
  });
}
