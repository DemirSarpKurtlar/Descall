/**
 * Camera for the story composer. Nothing is captured until the person taps (Kamerayı aç,
 * the phone's camera mode button, the shutter or the flip button): start() is the only
 * getUserMedia of the composer (pinned in lib/micStartup.selftest.mjs). The microphone is
 * asked for only when a video recording starts. Tracks stop on close, when the window is
 * hidden and on unmount.
 *
 *   const cam = useStoryCamera();
 *   cam.status: "idle" | "starting" | "live" | "denied" | "none" | "error"
 *   cam.start(), cam.stop(), cam.flip(), cam.facing ("user" | "environment"),
 *   cam.torch / cam.setTorch(on) (only where the track supports it),
 *   cam.takePhoto(video) -> File, cam.startRec() / cam.stopRec(), cam.recMs;
 *   the finished video (also when the 60 s limit stops it) goes to onRecorded(file).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { cameraZoomReset, recorderMime, storyCameraConstraints, VIDEO_MAX_SEC } from "../../lib/stories/composerModel.js";

const media = () => (typeof navigator !== "undefined" ? navigator.mediaDevices : null);

function stopStream(stream) {
  if (!stream) return;
  for (const tr of stream.getTracks()) {
    try {
      tr.stop();
    } catch {
      /* already stopped */
    }
  }
}

function statusOf(err) {
  const n = String(err?.name || "");
  if (n === "NotAllowedError" || n === "SecurityError" || n === "PermissionDeniedError") return "denied";
  if (n === "NotFoundError" || n === "OverconstrainedError" || n === "DevicesNotFoundError") return "none";
  return "error";
}

export function useStoryCamera({ onRecorded } = {}) {
  const [status, setStatus] = useState("idle");
  const [stream, setStream] = useState(null);
  const [facing, setFacing] = useState("user");
  const [torch, setTorchState] = useState(null); // null = not supported
  const [recMs, setRecMs] = useState(0);
  const [recording, setRecording] = useState(false);
  const streamRef = useRef(null);
  const recRef = useRef(null);
  const chunks = useRef([]);
  const timer = useRef(null);
  const recStart = useRef(0);
  const audioRef = useRef(null);
  const recordedRef = useRef(onRecorded);
  recordedRef.current = onRecorded;
  const seq = useRef(0);

  const stop = useCallback(() => {
    seq.current += 1;
    clearInterval(timer.current);
    try {
      if (recRef.current && recRef.current.state !== "inactive") {
        recRef.current.onstop = null;
        recRef.current.stop();
      }
    } catch {
      /* ignore */
    }
    recRef.current = null;
    stopStream(audioRef.current);
    audioRef.current = null;
    stopStream(streamRef.current);
    streamRef.current = null;
    setStream(null);
    setRecording(false);
    setRecMs(0);
    setTorchState(null);
    setStatus("idle");
  }, []);

  const start = useCallback(async (want = facing) => {
    const md = media();
    if (!md || typeof md.getUserMedia !== "function") {
      setStatus("none");
      return null;
    }
    const my = (seq.current += 1);
    stopStream(streamRef.current);
    streamRef.current = null;
    setStatus("starting");
    try {
      const s = await md.getUserMedia({
        audio: false,
        video: storyCameraConstraints(want),
      });
      if (my !== seq.current) {
        stopStream(s);
        return null;
      }
      streamRef.current = s;
      const track = s.getVideoTracks()[0];
      const caps = typeof track?.getCapabilities === "function" ? track.getCapabilities() : null;
      // A lens left zoomed in by an earlier capture starts at 1x again.
      const zoom = cameraZoomReset(caps, typeof track?.getSettings === "function" ? track.getSettings() : null);
      if (zoom != null) track.applyConstraints({ advanced: [{ zoom }] }).catch(() => {});
      setStream(s);
      setFacing(want);
      setStatus("live");
      setTorchState(caps && caps.torch ? false : null);
      return s;
    } catch (err) {
      if (my === seq.current) setStatus(statusOf(err));
      return null;
    }
  }, [facing]);

  const flip = useCallback(() => start(facing === "user" ? "environment" : "user"), [facing, start]);

  const setTorch = useCallback(async (on) => {
    const track = streamRef.current?.getVideoTracks?.()[0];
    if (!track || torch === null) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: Boolean(on) }] });
      setTorchState(Boolean(on));
    } catch {
      setTorchState(null);
    }
  }, [torch]);

  /** Still from the live preview, as JPEG. Front camera is un-mirrored (what others see). */
  const takePhoto = useCallback(async (video) => {
    if (!video || !video.videoWidth) return null;
    const w = video.videoWidth;
    const h = video.videoHeight;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0, w, h);
    const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.92));
    if (!blob) return null;
    return new File([blob], `story-${Date.now()}.jpg`, { type: "image/jpeg" });
  }, []);

  const startRec = useCallback(async () => {
    const s = streamRef.current;
    if (!s || recRef.current || typeof MediaRecorder === "undefined") return false;
    const mime = recorderMime((m) => MediaRecorder.isTypeSupported(m));
    // Sound is optional: a refused microphone still records the picture.
    let audio = null;
    try {
      audio = await media().getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      audio = null;
    }
    if (streamRef.current !== s) {
      stopStream(audio);
      return false;
    }
    audioRef.current = audio;
    const mixed = new MediaStream([...s.getVideoTracks(), ...(audio ? audio.getAudioTracks() : [])]);
    let rec;
    try {
      rec = mime ? new MediaRecorder(mixed, { mimeType: mime, videoBitsPerSecond: 4_000_000 }) : new MediaRecorder(mixed);
    } catch {
      stopStream(audio);
      audioRef.current = null;
      return false;
    }
    chunks.current = [];
    rec.ondataavailable = (e) => {
      if (e.data && e.data.size) chunks.current.push(e.data);
    };
    rec.onstop = () => {
      clearInterval(timer.current);
      stopStream(audioRef.current);
      audioRef.current = null;
      setRecording(false);
      const type = (rec.mimeType || mime || "video/webm").split(";")[0];
      const blob = new Blob(chunks.current, { type });
      chunks.current = [];
      const ext = type.includes("mp4") ? "mp4" : "webm";
      const file = blob.size ? new File([blob], `story-${Date.now()}.${ext}`, { type }) : null;
      if (typeof recordedRef.current === "function") recordedRef.current(file);
    };
    recRef.current = rec;
    rec.start(500);
    recStart.current = performance.now();
    setRecMs(0);
    setRecording(true);
    timer.current = setInterval(() => {
      const ms = performance.now() - recStart.current;
      setRecMs(ms);
      if (ms >= VIDEO_MAX_SEC * 1000 - 150 && recRef.current?.state === "recording") {
        const r = recRef.current;
        recRef.current = null;
        r.stop();
      }
    }, 200);
    return true;
  }, []);

  /** Stops the recording; the file arrives through onRecorded. */
  const stopRec = useCallback(() => {
    const rec = recRef.current;
    recRef.current = null;
    if (!rec || rec.state === "inactive") return;
    try {
      rec.stop();
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden" && streamRef.current && !recRef.current) stop();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [stop]);

  useEffect(() => () => {
    clearInterval(timer.current);
    try {
      if (recRef.current && recRef.current.state !== "inactive") recRef.current.stop();
    } catch {
      /* ignore */
    }
    stopStream(audioRef.current);
    stopStream(streamRef.current);
  }, []);

  return { status, stream, facing, torch, recording, recMs, start, stop, flip, setTorch, takePhoto, startRec, stopRec };
}
