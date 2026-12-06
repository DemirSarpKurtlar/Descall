/**
 * Voice note recording, draft A "Dokun, kaydet, dinle, gönder" (Dec 2026).
 *
 * Pure state machine for the composer's voice bar and for the notes that are
 * being sent (the outbox). No timers, no DOM, no MediaRecorder: the engine
 * (hooks/useVoiceRecorder.js) feeds it events with timestamps and acts on the
 * state it gets back. Tested by voiceRecorderModel.selftest.mjs.
 *
 * Phases of the bar:
 *   idle      nothing; the mic button shows.
 *   starting  the mic was tapped and getUserMedia is pending. A second tap is
 *             ignored (the old composer started two recorders).
 *   recording a segment is being captured.
 *   stopping  the recorder was asked to stop; waiting for its last data.
 *   preview   stopped: listen, scrub, continue (appends a segment), delete, send.
 *
 * Stopping never sends. Sending is always an explicit action ("send"). At the
 * 5:00 limit the recording stops into the preview, it never sends by itself.
 * A take shorter than VOICE_MIN_MS is dropped with the "tooShort" notice.
 */

export const VOICE_MAX_MS = 5 * 60 * 1000;
export const VOICE_WARN_MS = 4 * 60 * 1000 + 30 * 1000;
export const VOICE_MIN_MS = 1000;
/** Bars stored for a sent note's waveform. */
export const VOICE_PEAK_BARS = 40;

const ACTIVE = new Set(["starting", "recording", "stopping"]);

export function initialVoiceState(convKey = null) {
  return {
    phase: "idle",
    convKey,
    segments: [],
    recStartedAt: 0,
    stopReason: null,
    pendingSend: false,
    warned: false,
    notice: null,
    seq: 0,
  };
}

/** Milliseconds kept in finished segments. */
export function segmentsMs(state) {
  return (state?.segments || []).reduce((sum, s) => sum + Math.max(0, Number(s.ms) || 0), 0);
}

/** Recorded length right now (finished segments + the running one). */
export function elapsedMs(state, now) {
  const base = segmentsMs(state);
  if (state?.phase !== "recording") return base;
  return base + Math.max(0, (Number(now) || 0) - (Number(state.recStartedAt) || 0));
}

export function isVoiceActive(state) {
  return ACTIVE.has(state?.phase);
}

/** "m:ss" for a millisecond length (whole seconds, never negative). */
export function formatClock(ms) {
  const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** Seconds written into `__voice__:N`: nearest second, at least 1, at most the limit. */
export function durationSeconds(ms) {
  const s = Math.round((Number(ms) || 0) / 1000);
  return Math.min(Math.round(VOICE_MAX_MS / 1000), Math.max(1, s));
}

/**
 * Why the mic cannot start now, or null. ctx: { allowed, disabled, uploading, slowmode, editing }.
 * The mic respects the same gates as Send (an attachment upload, slowmode) plus the channel's
 * SEND_VOICE_MESSAGES permission.
 */
export function micBlockReason(ctx = {}) {
  if (ctx.disabled) return "disabled";
  if (ctx.allowed === false) return "noPermission";
  if (ctx.editing) return "editing";
  if (ctx.uploading) return "uploading";
  if (ctx.slowmode) return "slowmode";
  return null;
}

export function canContinue(state) {
  if (state?.phase !== "preview") return false;
  if (segmentsMs(state) >= VOICE_MAX_MS - VOICE_MIN_MS) return false;
  // Appending needs every take decoded (the merge is done on PCM).
  return state.segments.length > 0 && state.segments.every((s) => s.decoded);
}

function stopFrom(state, at, reason) {
  const live = Math.max(0, (Number(at) || 0) - (state.recStartedAt || 0));
  return {
    ...state,
    phase: "stopping",
    stopReason: reason,
    liveMs: live,
    pendingSend: state.pendingSend || reason === "send",
  };
}

function backToRest(state, notice = null) {
  return state.segments.length
    ? { ...state, phase: "preview", recStartedAt: 0, notice }
    : { ...initialVoiceState(state.convKey), seq: state.seq, notice };
}

/**
 * The bar's reducer. Unknown or out-of-phase events return the same state
 * object, so a double tap / late callback is a no-op the engine can detect.
 */
export function voiceReducer(state, action) {
  const s = state || initialVoiceState();
  const a = action || {};
  switch (a.type) {
    case "tap": {
      if (s.phase !== "idle") return s; // double tap / tap while busy
      const block = micBlockReason(a.ctx);
      if (block) return { ...s, notice: block };
      return { ...s, phase: "starting", seq: s.seq + 1, notice: null, warned: false, pendingSend: false };
    }
    case "continue": {
      if (s.phase !== "preview") return s;
      if (!canContinue(s)) return { ...s, notice: segmentsMs(s) >= VOICE_MAX_MS - VOICE_MIN_MS ? "limitReached" : "cannotContinue" };
      const block = micBlockReason({ ...a.ctx, slowmode: false, uploading: false });
      if (block) return { ...s, notice: block };
      return { ...s, phase: "starting", seq: s.seq + 1, notice: null, pendingSend: false };
    }
    case "granted": {
      if (s.phase !== "starting" || (a.seq != null && a.seq !== s.seq)) return s;
      return { ...s, phase: "recording", recStartedAt: Number(a.at) || 0, stopReason: null, notice: null };
    }
    case "micFailed": {
      if (s.phase !== "starting" || (a.seq != null && a.seq !== s.seq)) return s;
      return backToRest(s, a.notice || "micFailed");
    }
    case "tick": {
      if (s.phase !== "recording") return s;
      const total = elapsedMs(s, a.at);
      if (total >= VOICE_MAX_MS) return stopFrom(s, a.at, "limit");
      if (total >= VOICE_WARN_MS && !s.warned) return { ...s, warned: true, notice: "limitSoon" };
      return s;
    }
    case "stop": {
      if (s.phase === "starting") return backToRest(s); // tapped Stop before the mic answered
      if (s.phase !== "recording") return s;
      return stopFrom(s, a.at, a.reason || "user");
    }
    case "recorderError": {
      if (s.phase === "starting") return backToRest(s, "recorderFailed");
      // While stopping (e.g. Gönder was tapped): keep the take, do not send it.
      if (s.phase === "stopping") return s.stopReason === "error" ? s : { ...s, stopReason: "error" };
      if (s.phase !== "recording") return s;
      return stopFrom(s, a.at, "error");
    }
    case "segment": {
      if (s.phase !== "stopping") return s;
      const seg = a.seg;
      const reason = s.stopReason;
      const pendingSend = s.pendingSend;
      const base = { ...s, liveMs: undefined, recStartedAt: 0, stopReason: null, pendingSend: false };
      let next = base;
      if (seg && Number(seg.ms) > 0) {
        // Never longer than the limit (a throttled timer can stop a little late).
        const room = Math.max(0, VOICE_MAX_MS - segmentsMs(base));
        next = { ...base, segments: [...base.segments, { ...seg, ms: Math.min(Number(seg.ms), room) }] };
      }
      if (!next.segments.length || segmentsMs(next) < VOICE_MIN_MS) {
        const notice = reason === "error" ? "recorderFailed" : "tooShort";
        return { ...initialVoiceState(s.convKey), seq: s.seq, notice };
      }
      const notice = reason === "limit" ? "limitReached" : reason === "error" ? "recorderFailed" : null;
      return { ...next, phase: "preview", notice, autoSend: pendingSend && reason !== "error" };
    }
    case "send": {
      if (s.phase === "recording") return stopFrom(s, a.at, "send");
      if (s.phase !== "preview") return s;
      if (a.ctx?.slowmode) return { ...s, notice: "slowmode", autoSend: false };
      if (segmentsMs(s) < VOICE_MIN_MS) return { ...initialVoiceState(s.convKey), seq: s.seq, notice: "tooShort" };
      return { ...initialVoiceState(s.convKey), seq: s.seq, notice: "sent" };
    }
    case "delete": {
      if (s.phase === "idle") return s.notice ? { ...s, notice: null } : s;
      return { ...initialVoiceState(s.convKey), seq: s.seq + 1, notice: "deleted" };
    }
    case "clearNotice":
      return s.notice || s.autoSend ? { ...s, notice: null, autoSend: false } : s;
    default:
      return s;
  }
}

/**
 * Chat switch (or unmount). A take in progress is stopped and kept for the chat
 * it was recorded in, a preview waits there too: `stash` is what to keep for
 * `state.convKey` (null when nothing), `next` the bar for the chat being opened
 * (its own stashed take, else idle).
 */
export function switchChat(state, nextConvKey, stashedForNext = null) {
  const s = state || initialVoiceState();
  let stash = null;
  if (s.phase === "recording" || s.phase === "stopping") stash = s.phase === "recording" ? stopFrom(s, Date.now(), "switch") : s;
  else if (s.phase === "preview") stash = { ...s, notice: null, autoSend: false };
  // "starting" after Devam et: the takes so far stay as a preview.
  else if (s.phase === "starting" && s.segments.length) stash = { ...s, phase: "preview", notice: null, autoSend: false, pendingSend: false };
  // "starting" from idle: nothing recorded yet; the engine releases the stream when it arrives.
  const next = stashedForNext && (stashedForNext.phase === "preview" || stashedForNext.phase === "stopping")
    ? { ...stashedForNext, convKey: nextConvKey, notice: null, autoSend: false }
    : { ...initialVoiceState(nextConvKey), seq: s.seq + 1 };
  return { stash, next };
}

// ---------------------------------------------------------------------------
// Outbox: a note that was sent from the bar. It lives (memory + IndexedDB)
// until the server has it or the person deletes it.

export const OUTBOX_MAX_AUTO_RETRIES = 4;

export function newOutboxItem({ id, convKey, target, ownerId, ms, mime, peaks, replyMeta, createdAt } = {}) {
  return {
    id: String(id || ""),
    convKey: convKey || null,
    target: target || null,
    ownerId: ownerId || null,
    ms: Math.max(0, Number(ms) || 0),
    mime: mime || "audio/webm",
    peaks: Array.isArray(peaks) ? peaks : [],
    replyMeta: replyMeta || null,
    createdAt: Number(createdAt) || Date.now(),
    status: "queued",
    progress: 0,
    attempts: 0,
    autoRetries: 0,
    error: null,
    upload: null,
  };
}

/** Outbox reducer. "start" while an upload runs is a no-op: one upload per note. */
export function outboxReducer(item, action) {
  if (!item) return item;
  const a = action || {};
  switch (a.type) {
    case "start":
      if (item.status === "uploading" || item.status === "sent") return item;
      return {
        ...item,
        status: "uploading",
        progress: 0,
        attempts: item.attempts + 1,
        autoRetries: a.auto ? item.autoRetries + 1 : item.autoRetries,
        error: null,
      };
    case "progress":
      if (item.status !== "uploading") return item;
      return { ...item, progress: Math.max(item.progress, Math.min(1, Number(a.progress) || 0)) };
    case "uploaded":
      // The file is on the server; only the message is left (kept across a retry).
      if (item.status !== "uploading") return item;
      return { ...item, upload: a.upload || null, progress: 1 };
    case "done":
      if (item.status !== "uploading") return item;
      return { ...item, status: "sent", progress: 1 };
    case "fail":
      if (item.status !== "uploading") return item;
      return { ...item, status: "failed", error: a.code || "FAILED", offline: Boolean(a.offline) };
    case "cancel":
      if (item.status !== "uploading" && item.status !== "queued") return item;
      return { ...item, status: "cancelled", error: null };
    case "interrupted":
      // Found in IndexedDB after a reload: the upload of that page is gone.
      if (item.status === "sent") return item;
      return { ...item, status: "failed", error: "INTERRUPTED", progress: 0 };
    default:
      return item;
  }
}

/** Retry by itself when the connection comes back, a few times only; never after a cancel. */
export function shouldAutoRetry(item, online) {
  return Boolean(online) && item?.status === "failed" && item.error !== "TOO_LARGE" && item.error !== "TYPE"
    && item.autoRetries < OUTBOX_MAX_AUTO_RETRIES;
}

/** The onSend payload for an uploaded note (App.jsx sends it to item.target). */
export function voiceMessagePayload(item, upload) {
  const sec = durationSeconds(item?.ms);
  const ext = /mp4|aac|m4a/.test(String(item?.mime)) ? "m4a" : /wav/.test(String(item?.mime)) ? "wav" : /ogg/.test(String(item?.mime)) ? "ogg" : "webm";
  return {
    type: "media",
    mediaType: "voice",
    mediaUrl: upload?.url,
    mimeType: upload?.mimeType || item?.mime,
    originalName: upload?.originalName || `voice.${ext}`,
    size: upload?.size,
    duration: sec,
    text: `__voice__:${sec}`,
    ...(item?.replyMeta ? { replyTo: item.replyMeta } : {}),
    ...(item?.target ? { target: item.target } : {}),
  };
}

/** Conversation target for App.jsx's sender, from the composer's props. */
export function voiceTarget({ dmUserId = null, groupId = null, channelId = null, serverId = null } = {}) {
  if (dmUserId) return { kind: "dm", id: String(dmUserId) };
  if (groupId) return { kind: "group", id: String(groupId) };
  if (channelId && serverId) return { kind: "channel", id: String(channelId), serverId: String(serverId) };
  return null;
}
