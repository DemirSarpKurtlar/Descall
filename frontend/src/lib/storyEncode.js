/**
 * Turns a story scene (lib/storyShare.js) into files: a 5 s 1080 x 1920 video and a PNG of the
 * final frame.
 *  1. WebCodecs VideoEncoder, H.264 at 8 Mbps with a keyframe every second, muxed to MP4 by
 *     mediabunny (already used by the Descall+ instant clips). Frames are drawn one by one on an
 *     OffscreenCanvas (faster than real time), with a yield between frames.
 *  2. Where H.264 WebCodecs is missing: MediaRecorder on canvas.captureStream(), MP4 where the
 *     browser records MP4, else WebM; frames are drawn in real time (5 s).
 *  3. No video encoder at all: the PNG only (the window says so).
 * `onProgress(0..1)` drives the ring in the window; `signal` aborts.
 */
import { FINAL_T, RECORDER_MP4_TYPES, RECORDER_WEBM_TYPES, STORY, frameTime, qrMatrix } from "./storyShare.js";
import { createStoryRenderer, makeCanvas } from "./storyRender.js";
import { loadStoryFonts } from "./storyFonts.js";
import { CARD as YEAR_CARD, createYearCardRenderer } from "./yearRecap/cardCanvas.js";
import { loadYearFonts } from "./yearRecap/yearFonts.js";

/** Descall Yılın cards (scene.kind "year") have their own renderer and last 6 s. */
const rendererFor = (scene, canvas, assets) => (scene.kind === "year" ? createYearCardRenderer(scene, canvas, assets) : createStoryRenderer(scene, canvas, assets));
const framesOf = (scene) => (scene.kind === "year" ? Math.round(YEAR_CARD.SECONDS * STORY.FPS) : STORY.FRAMES);
const finalOf = (scene) => (scene.kind === "year" ? YEAR_CARD.SECONDS : FINAL_T);

const nextTick = () => new Promise((r) => setTimeout(r, 0));
const aborted = (signal) => {
  if (signal?.aborted) {
    const e = new Error("aborted");
    e.name = "AbortError";
    throw e;
  }
};

/** Loads a photo for the canvas; null when it fails or would taint the canvas (no CORS). */
export function loadStoryImage(url, timeoutMs = 6000) {
  if (!url || typeof Image === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    let done = false;
    const end = (v) => {
      if (done) return;
      done = true;
      resolve(v);
    };
    const timer = setTimeout(() => end(null), timeoutMs);
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => {
      clearTimeout(timer);
      // A CORS-less photo would taint the canvas and break the export: draw the initial instead.
      try {
        const c = makeCanvas(2, 2);
        const x = c.getContext("2d");
        x.drawImage(img, 0, 0, 2, 2);
        x.getImageData(0, 0, 1, 1);
        end(img);
      } catch {
        end(null);
      }
    };
    img.onerror = () => {
      clearTimeout(timer);
      end(null);
    };
    img.src = url;
  });
}

/** Everything the renderer needs besides the scene: fonts, the QR and the photos (or initials). */
export async function prepareStoryAssets(scene) {
  if (scene.kind === "year") {
    await loadYearFonts();
    const people = {};
    await Promise.all((scene.friends || []).map(async (f, i) => {
      people[`f${i}`] = { initial: f.initial || "?", image: f.avatarUrl ? await loadStoryImage(f.avatarUrl) : null };
    }));
    return { qr: qrMatrix(scene.invite?.url || "https://descall.com"), people };
  }
  await loadStoryFonts();
  const people = {};
  const list = scene.kind === "badge" ? [["who", scene.who]] : [["a", scene.a], ["b", scene.b]];
  await Promise.all(list.map(async ([key, p]) => {
    people[key] = { initial: p?.initial || "?", image: p?.photo ? await loadStoryImage(p.photo) : null };
  }));
  return { qr: qrMatrix(scene.invite?.url || "https://descall.com"), people };
}

let supportCache = null;

/** What this browser can do (cached). */
export async function detectVideoSupport() {
  if (supportCache) return supportCache;
  const caps = { webcodecsAvc: false, mediaRecorder: false, captureStream: false, recorderMp4: false, recorderWebm: false, mp4Type: null, webmType: null };
  try {
    if (typeof VideoEncoder !== "undefined" && typeof VideoFrame !== "undefined") {
      const mb = await import("mediabunny");
      caps.webcodecsAvc = await mb.canEncodeVideo("avc", { width: STORY.W, height: STORY.H, bitrate: STORY.BITRATE });
    }
  } catch {
    caps.webcodecsAvc = false;
  }
  try {
    caps.mediaRecorder = typeof MediaRecorder !== "undefined";
    caps.captureStream = typeof HTMLCanvasElement !== "undefined" && typeof HTMLCanvasElement.prototype.captureStream === "function";
    if (caps.mediaRecorder && typeof MediaRecorder.isTypeSupported === "function") {
      caps.mp4Type = RECORDER_MP4_TYPES.find((t) => MediaRecorder.isTypeSupported(t)) || null;
      caps.webmType = RECORDER_WEBM_TYPES.find((t) => MediaRecorder.isTypeSupported(t)) || null;
      caps.recorderMp4 = Boolean(caps.mp4Type);
      caps.recorderWebm = Boolean(caps.webmType);
    }
  } catch {
    /* keep false */
  }
  supportCache = caps;
  return caps;
}

function storyCanvas() {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(STORY.W, STORY.H);
  const c = document.createElement("canvas");
  c.width = STORY.W;
  c.height = STORY.H;
  return c;
}

async function canvasPng(canvas) {
  if (typeof canvas.convertToBlob === "function") return canvas.convertToBlob({ type: "image/png" });
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

/** The PNG of the final frame (the "Görsel" file). */
export async function renderStoryPng(scene, assets) {
  const canvas = storyCanvas();
  rendererFor(scene, canvas, assets).draw(finalOf(scene));
  return canvasPng(canvas);
}

async function encodeWebCodecs(scene, assets, { onProgress, signal }) {
  const mb = await import("mediabunny");
  const canvas = storyCanvas();
  const renderer = rendererFor(scene, canvas, assets);
  const FRAMES = framesOf(scene);
  const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }), target: new mb.BufferTarget() });
  const source = new mb.CanvasSource(canvas, { codec: "avc", bitrate: STORY.BITRATE, keyFrameInterval: STORY.KEYFRAME_S, latencyMode: "quality" });
  output.addVideoTrack(source, { frameRate: STORY.FPS });
  await output.start();
  try {
    for (let i = 0; i < FRAMES; i += 1) {
      aborted(signal);
      renderer.draw(frameTime(i));
      await source.add(frameTime(i), 1 / STORY.FPS);
      onProgress?.((i + 1) / FRAMES);
      await nextTick();
    }
    await output.finalize();
  } catch (err) {
    try {
      await output.cancel();
    } catch {
      /* already closed */
    }
    throw err;
  }
  return new Blob([output.target.buffer], { type: "video/mp4" });
}

async function encodeRecorder(scene, assets, { type, onProgress, signal }) {
  const canvas = document.createElement("canvas");
  canvas.width = STORY.W;
  canvas.height = STORY.H;
  canvas.setAttribute("aria-hidden", "true");
  Object.assign(canvas.style, { position: "fixed", left: "-20000px", top: "0", width: "2px", height: "2px", opacity: "0", pointerEvents: "none" });
  document.body.appendChild(canvas);
  const renderer = rendererFor(scene, canvas, assets);
  const FRAMES = framesOf(scene);
  renderer.draw(0);
  const stream = canvas.captureStream(0);
  const track = stream.getVideoTracks()[0];
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: STORY.BITRATE });
  const chunks = [];
  rec.ondataavailable = (e) => {
    if (e.data?.size) chunks.push(e.data);
  };
  const stopped = new Promise((resolve) => {
    rec.onstop = resolve;
  });
  try {
    rec.start(500);
    const t0 = performance.now();
    for (let i = 0; i < FRAMES; i += 1) {
      aborted(signal);
      const due = t0 + (i * 1000) / STORY.FPS;
      const wait = due - performance.now();
      if (wait > 1) await new Promise((r) => setTimeout(r, wait));
      renderer.draw(frameTime(i));
      track.requestFrame?.();
      onProgress?.((i + 1) / FRAMES);
    }
    await new Promise((r) => setTimeout(r, 1000 / STORY.FPS + 60));
  } finally {
    if (rec.state !== "inactive") rec.stop();
    await stopped;
    track.stop();
    canvas.remove();
  }
  aborted(signal);
  const base = type.split(";")[0];
  return new Blob(chunks, { type: base });
}

/**
 * Makes both files. Returns { video, videoType, videoExt, image, path } where `path` is the one
 * that made the video ("webcodecs", "recorder-mp4", "recorder-webm") or "image" when only the PNG
 * could be made. A failing encoder falls through to the next path.
 */
export async function encodeStory(scene, { assets = null, onProgress, signal, force = null } = {}) {
  const a = assets || (await prepareStoryAssets(scene));
  aborted(signal);
  const image = await renderStoryPng(scene, a);
  const caps = await detectVideoSupport();
  const rec = caps.mediaRecorder && caps.captureStream;
  const all = [
    caps.webcodecsAvc && "webcodecs",
    rec && caps.recorderMp4 && "recorder-mp4",
    rec && caps.recorderWebm && "recorder-webm",
  ].filter(Boolean);
  // `force` (e2e / tests): only that path ("image" = no video at all).
  const order = force ? all.filter((p) => p === force) : all;
  for (const path of order) {
    try {
      onProgress?.(0);
      if (path === "webcodecs") {
        const video = await encodeWebCodecs(scene, a, { onProgress, signal });
        return { video, videoType: "video/mp4", videoExt: "mp4", image, path };
      }
      const type = path === "recorder-mp4" ? caps.mp4Type : caps.webmType;
      const video = await encodeRecorder(scene, a, { type, onProgress, signal });
      if (!video.size) throw new Error("empty recording");
      const mp4 = path === "recorder-mp4";
      return { video, videoType: mp4 ? "video/mp4" : "video/webm", videoExt: mp4 ? "mp4" : "webm", image, path };
    } catch (err) {
      if (err?.name === "AbortError") throw err;
    }
  }
  onProgress?.(1);
  return { video: null, videoType: null, videoExt: null, image, path: "image" };
}

/** Test hook: forget the cached capabilities. */
export function resetVideoSupport() {
  supportCache = null;
}
