/**
 * Voice note recorder engine for the composer (draft A "Dokun, kaydet, dinle,
 * gönder", Dec 2026). The rules live in lib/voiceRecorderModel.js; this hook
 * owns the side effects: microphone, MediaRecorder, the level meter, the limit
 * timer, decoding and the preview file.
 *
 *  - The microphone is captured only from start() / continueRecording(), both
 *    called from a tap (micStartup.selftest.mjs). The AudioContext for the level
 *    meter is created and resumed inside that tap (iOS Safari keeps a context
 *    made after an await suspended).
 *  - The phase is kept in a ref and changed synchronously, so a double tap
 *    starts one recorder.
 *  - Levels go to a ref + subscribers (VoiceLiveWave draws them on a canvas):
 *    the composer does not re-render while someone talks.
 *  - Lengths come from performance.now() and, once a take is decoded, from the
 *    decoded audio.
 *  - A chat switch or an unmount stops a running take and keeps it (with a
 *    preview) for the chat it belongs to; coming back shows the preview again.
 *    Every stream, timer, frame and AudioContext is released.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  initialVoiceState, voiceReducer, switchChat, segmentsMs, elapsedMs, VOICE_PEAK_BARS,
} from "../lib/voiceRecorderModel.js";
import {
  decodeVoiceBlob, concatSamples, encodeWav, peaksFromSamples, peaksFromLevels,
} from "../lib/voiceAudio.js";
import { pickRecorderMime } from "../lib/voiceMessage.js";
import { enqueueVoiceNote } from "../lib/voiceOutbox.js";

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
const LEVEL_EVERY_MS = 70;

/** Takes kept for chats that are not open (and across a composer remount). Memory only. */
const stashed = new Map(); // stashKey -> { state, take }

function newTake() {
  return { segments: new Map(), order: [], levels: [], preview: null };
}

function releaseStream(stream) {
  try { stream?.getTracks?.().forEach((tr) => tr.stop()); } catch { /* ignore */ }
}

/** Preview file + peaks + what to upload, from the takes recorded so far. */
function buildPreview(take) {
  const segs = take.order.map((id) => take.segments.get(id)).filter(Boolean);
  if (!segs.length) return null;
  const allDecoded = segs.every((s) => s.decoded);
  let previewBlob;
  let peaks;
  let uploadBlob;
  let uploadMime;
  if (allDecoded) {
    const samples = concatSamples(segs.map((s) => s.decoded.samples));
    const rate = segs[0].decoded.sampleRate;
    const wav = new Blob([encodeWav(samples, rate)], { type: "audio/wav" });
    previewBlob = wav;
    peaks = peaksFromSamples(samples, VOICE_PEAK_BARS);
    if (segs.length === 1) {
      uploadBlob = segs[0].blob;
      uploadMime = segs[0].mime;
    } else {
      // Takes joined after "Devam et": one WAV; the server transcodes it to AAC/M4A.
      uploadBlob = wav;
      uploadMime = "audio/wav";
    }
  } else {
    previewBlob = segs[0].blob;
    peaks = peaksFromLevels(take.levels, VOICE_PEAK_BARS);
    uploadBlob = segs[0].blob;
    uploadMime = segs[0].mime;
  }
  let url = null;
  try { url = URL.createObjectURL(previewBlob); } catch { url = null; }
  return { url, peaks, uploadBlob, uploadMime };
}

function dropPreview(take) {
  if (take?.preview?.url) {
    try { URL.revokeObjectURL(take.preview.url); } catch { /* ignore */ }
  }
  if (take) take.preview = null;
}

export default function useVoiceRecorder({ stashKey, onMicError }) {
  const stateRef = useRef(null);
  if (!stateRef.current) stateRef.current = initialVoiceState(stashKey);
  const [state, setState] = useState(stateRef.current);
  const takeRef = useRef(newTake());
  const keyRef = useRef(stashKey);
  const liveRef = useRef(null);
  const ctxRef = useRef(null);
  const tickRef = useRef(0);
  const rafRef = useRef(0);
  const levelSubs = useRef(new Set());
  const [preview, setPreview] = useState(null);
  const mountedRef = useRef(true);
  const sendArgsRef = useRef(null);
  const onMicErrorRef = useRef(onMicError);
  onMicErrorRef.current = onMicError;

  const commit = useCallback((next) => {
    if (next === stateRef.current) return next;
    stateRef.current = next;
    if (mountedRef.current) setState(next);
    return next;
  }, []);
  const dispatch = useCallback((action) => commit(voiceReducer(stateRef.current, action)), [commit]);

  const emitLevels = useCallback(() => {
    const levels = takeRef.current.levels;
    for (const fn of levelSubs.current) { try { fn(levels); } catch { /* ignore */ } }
  }, []);

  const stopMeters = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
    if (tickRef.current) clearInterval(tickRef.current);
    tickRef.current = 0;
  }, []);

  const closeContext = useCallback(() => {
    const ctx = ctxRef.current;
    ctxRef.current = null;
    if (ctx) { try { ctx.close(); } catch { /* ignore */ } }
  }, []);

  /** Created and resumed inside the tap (iOS Safari). */
  const ensureContext = useCallback(() => {
    if (typeof window === "undefined") return null;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      if (!ctxRef.current || ctxRef.current.state === "closed") ctxRef.current = new AC();
      if (ctxRef.current.state === "suspended") ctxRef.current.resume().catch(() => {});
    } catch {
      ctxRef.current = null;
    }
    return ctxRef.current;
  }, []);

  const applyPreview = useCallback((take) => {
    dropPreview(take);
    take.preview = buildPreview(take);
    if (take === takeRef.current && mountedRef.current) setPreview(take.preview);
  }, []);

  /** Hand the take to the outbox. Returns true when it was queued. */
  const sendTake = useCallback((take, st, args) => {
    const p = take.preview || buildPreview(take);
    if (!p?.uploadBlob) return false;
    enqueueVoiceNote({
      convKey: args?.convKey,
      target: args?.target,
      ownerId: args?.ownerId,
      blob: p.uploadBlob,
      mime: p.uploadMime,
      ms: segmentsMs(st),
      peaks: p.peaks,
      // The reply target is read now, at send time, not when recording started.
      replyMeta: typeof args?.getReply === "function" ? args.getReply() : null,
    });
    args?.onQueued?.();
    return true;
  }, []);

  const resetTake = useCallback(() => {
    dropPreview(takeRef.current);
    takeRef.current = newTake();
    if (mountedRef.current) setPreview(null);
  }, []);

  /** Recorder finished (stop, error, chat switch, unmount): keep the take where it belongs. */
  const finishSegment = useCallback(async (live) => {
    if (!live || live.finished) return;
    live.finished = true;
    releaseStream(live.stream);
    try { live.source?.disconnect(); } catch { /* ignore */ }
    if (liveRef.current === live) {
      liveRef.current = null;
      stopMeters();
      closeContext();
    }
    if (live.discard) return;
    const endAt = live.stopAt || now();
    const stampMs = Math.max(0, endAt - live.startAt);
    const blob = live.chunks.length ? new Blob(live.chunks, { type: live.mime }) : null;
    const decoded = blob && blob.size ? await decodeVoiceBlob(blob) : null;
    if (live.discard) return;
    const take = live.take;
    let seg = null;
    if (blob && blob.size) {
      const id = `s${take.order.length + 1}`;
      take.segments.set(id, { blob, mime: live.mime, decoded });
      take.order.push(id);
      seg = { id, ms: decoded && decoded.ms > 0 ? decoded.ms : stampMs, decoded: Boolean(decoded) };
    }
    if (take === takeRef.current) {
      const next = dispatch({ type: "segment", seg });
      if (next.phase === "preview") {
        applyPreview(take);
        if (next.autoSend && sendArgsRef.current) {
          const args = sendArgsRef.current;
          sendArgsRef.current = null;
          const after = dispatch({ type: "send", ctx: args.ctx });
          if (after.phase === "idle") {
            sendTake(take, next, args);
            resetTake();
          }
        }
      } else {
        resetTake();
      }
      return;
    }
    // The chat was switched (or the composer unmounted) while this take was running.
    for (const [key, entry] of stashed) {
      if (entry.take !== take) continue;
      entry.state = voiceReducer(entry.state, { type: "segment", seg });
      if (entry.state.phase === "preview") {
        dropPreview(take);
        take.preview = buildPreview(take);
      } else {
        dropPreview(take);
        stashed.delete(key);
      }
    }
  }, [applyPreview, closeContext, dispatch, resetTake, sendTake, stopMeters]);

  const stopRecorder = useCallback((live, at) => {
    if (!live) return;
    live.stopAt = at || now();
    const rec = live.recorder;
    if (rec && rec.state !== "inactive") {
      try { rec.stop(); } catch { finishSegment(live); }
    } else {
      finishSegment(live);
    }
  }, [finishSegment]);

  const startMeters = useCallback((live) => {
    const tick = () => {
      if (liveRef.current !== live) return;
      const before = stateRef.current;
      const next = dispatch({ type: "tick", at: now() });
      if (before.phase === "recording" && next.phase === "stopping") stopRecorder(live, now());
    };
    tickRef.current = setInterval(tick, 250);
    const analyser = live.analyser;
    if (!analyser) return;
    const data = new Float32Array(analyser.fftSize);
    let last = 0;
    const frame = (ts) => {
      if (liveRef.current !== live) return;
      rafRef.current = requestAnimationFrame(frame);
      if (ts - last < LEVEL_EVERY_MS) return;
      last = ts;
      try {
        if (analyser.getFloatTimeDomainData) analyser.getFloatTimeDomainData(data);
      } catch { return; }
      let sum = 0;
      for (let i = 0; i < data.length; i += 1) sum += data[i] * data[i];
      const rms = Math.sqrt(sum / data.length);
      const level = Math.max(0, Math.min(1, rms * 4));
      const levels = live.take.levels;
      levels.push(Math.round(level * 1000) / 1000);
      if (levels.length > 6000) levels.splice(0, levels.length - 6000);
      emitLevels();
    };
    rafRef.current = requestAnimationFrame(frame);
  }, [dispatch, emitLevels, stopRecorder]);

  /** getUserMedia + recorder for one take. Called synchronously from a tap. */
  const beginSegment = useCallback(async (seq) => {
    const ctx = ensureContext();
    const take = takeRef.current;
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
      });
    } catch (err) {
      if (stateRef.current.seq === seq) dispatch({ type: "micFailed", seq });
      if (!liveRef.current) closeContext();
      onMicErrorRef.current?.(err);
      return;
    }
    // Deleted, switched or unmounted while the browser asked: let the mic go.
    if (!mountedRef.current || stateRef.current.seq !== seq || stateRef.current.phase !== "starting" || takeRef.current !== take) {
      releaseStream(stream);
      return;
    }
    let recorder;
    const mimeType = pickRecorderMime();
    try {
      recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    } catch (err) {
      releaseStream(stream);
      dispatch({ type: "recorderError", at: now() });
      onMicErrorRef.current?.(err, { recorder: true });
      return;
    }
    const live = {
      seq, stream, recorder, take, chunks: [], startAt: 0, stopAt: 0, discard: false,
      mime: recorder.mimeType || mimeType || "audio/webm", analyser: null, source: null,
    };
    recorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) live.chunks.push(e.data); };
    recorder.onstop = () => finishSegment(live);
    // A recorder error keeps what was recorded: it becomes the preview.
    recorder.onerror = () => {
      if (liveRef.current === live) dispatch({ type: "recorderError", at: now() });
      stopRecorder(live, now());
    };
    try {
      if (ctx) {
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        source.connect(analyser);
        live.source = source;
        live.analyser = analyser;
      }
    } catch { /* the meter is optional */ }
    try {
      recorder.start(250);
    } catch (err) {
      releaseStream(stream);
      dispatch({ type: "recorderError", at: now() });
      onMicErrorRef.current?.(err, { recorder: true });
      return;
    }
    live.startAt = now();
    liveRef.current = live;
    dispatch({ type: "granted", seq, at: live.startAt });
    startMeters(live);
  }, [closeContext, dispatch, ensureContext, finishSegment, startMeters, stopRecorder]);

  const start = useCallback((ctx) => {
    const before = stateRef.current;
    const next = dispatch({ type: "tap", ctx });
    // A second tap while the first is still asking for the mic returns the same
    // "starting" state: only a new seq means this tap started a take.
    if (next.phase !== "starting" || next.seq === before.seq) return false;
    resetTake();
    beginSegment(next.seq);
    return true;
  }, [beginSegment, dispatch, resetTake]);

  const continueRecording = useCallback((ctx) => {
    const before = stateRef.current;
    const next = dispatch({ type: "continue", ctx });
    if (next.phase !== "starting" || next.seq === before.seq) return false;
    beginSegment(next.seq);
    return true;
  }, [beginSegment, dispatch]);

  const stop = useCallback(() => {
    const at = now();
    const before = stateRef.current;
    const next = dispatch({ type: "stop", at, reason: "user" });
    if (before.phase === "recording" && next.phase === "stopping") stopRecorder(liveRef.current, at);
  }, [dispatch, stopRecorder]);

  /** Sil: drop the take (recording or preview). */
  const remove = useCallback(() => {
    const live = liveRef.current;
    if (live) {
      live.discard = true;
      stopRecorder(live, now());
      liveRef.current = null;
      stopMeters();
      releaseStream(live.stream);
    }
    closeContext();
    sendArgsRef.current = null;
    dispatch({ type: "delete" });
    resetTake();
  }, [closeContext, dispatch, resetTake, stopMeters, stopRecorder]);

  /**
   * Gönder. args: { ctx: { slowmode }, convKey, target, ownerId, getReply, onQueued }.
   * While recording it stops first and sends when the last data is in.
   */
  const send = useCallback((args) => {
    const before = stateRef.current;
    if (before.phase === "recording") {
      sendArgsRef.current = args;
      const at = now();
      const next = dispatch({ type: "send", at, ctx: args?.ctx });
      if (next.phase === "stopping") stopRecorder(liveRef.current, at);
      return true;
    }
    if (before.phase !== "preview") return false;
    const next = dispatch({ type: "send", ctx: args?.ctx });
    if (next.phase !== "idle" || next.notice !== "sent") return false;
    const take = takeRef.current;
    const ok = sendTake(take, before, args);
    takeRef.current = newTake();
    if (mountedRef.current) setPreview(null);
    // The outbox owns the blob now; only the preview URL goes.
    if (take.preview?.url) { try { URL.revokeObjectURL(take.preview.url); } catch { /* ignore */ } }
    return ok;
  }, [dispatch, sendTake, stopRecorder]);

  const clearNotice = useCallback(() => dispatch({ type: "clearNotice" }), [dispatch]);

  const subscribeLevels = useCallback((fn) => {
    levelSubs.current.add(fn);
    fn(takeRef.current.levels);
    return () => levelSubs.current.delete(fn);
  }, []);

  const getElapsed = useCallback(() => elapsedMs(stateRef.current, now()), []);

  /** Leave the current chat: keep its take, release the hardware. */
  const park = useCallback(() => {
    const key = keyRef.current;
    const cur = stateRef.current;
    const { stash } = switchChat(cur, null);
    const live = liveRef.current;
    if (stash && key) {
      stashed.set(key, { state: stash, take: takeRef.current });
    } else {
      dropPreview(takeRef.current);
    }
    // From here the parked take is reached only through the stash, so its last
    // data (finishSegment) lands there, also when the composer unmounted.
    takeRef.current = newTake();
    if (live) {
      // Stop the take (finishSegment routes it to the stash) and free the mic now.
      if (!stash) live.discard = true;
      stopRecorder(live, now());
      liveRef.current = null;
      releaseStream(live.stream);
    }
    stopMeters();
    closeContext();
    sendArgsRef.current = null;
  }, [closeContext, stopMeters, stopRecorder]);

  // Chat switch.
  useLayoutEffect(() => {
    if (keyRef.current === stashKey) return;
    park();
    keyRef.current = stashKey;
    const entry = stashKey ? stashed.get(stashKey) : null;
    const { next } = switchChat(initialVoiceState(stashKey), stashKey, entry?.state || null);
    if (entry && next.phase !== "idle") {
      stashed.delete(stashKey);
      takeRef.current = entry.take;
      setPreview(entry.take.preview);
      commit({ ...next, seq: stateRef.current.seq + 1 });
    } else {
      takeRef.current = newTake();
      setPreview(null);
      commit({ ...initialVoiceState(stashKey), seq: stateRef.current.seq + 1 });
    }
  }, [stashKey, park, commit]);

  // First mount: a take stashed for this chat (composer remounted) comes back.
  useEffect(() => {
    mountedRef.current = true;
    const key = keyRef.current;
    const entry = key ? stashed.get(key) : null;
    if (entry && (entry.state.phase === "preview" || entry.state.phase === "stopping")) {
      stashed.delete(key);
      takeRef.current = entry.take;
      setPreview(entry.take.preview);
      commit({ ...entry.state, convKey: key, notice: null, autoSend: false });
    }
    return () => {
      park();
      mountedRef.current = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A hidden tab throttles timers: check the limit as soon as it is visible again.
  useEffect(() => {
    if (state.phase !== "recording") return undefined;
    const onVis = () => {
      const live = liveRef.current;
      const before = stateRef.current;
      const next = dispatch({ type: "tick", at: now() });
      if (live && before.phase === "recording" && next.phase === "stopping") stopRecorder(live, now());
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [state.phase, dispatch, stopRecorder]);

  return {
    state,
    preview,
    start,
    continueRecording,
    stop,
    remove,
    send,
    clearNotice,
    subscribeLevels,
    getElapsed,
  };
}
