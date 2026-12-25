"use strict";

// iPhone videos arrive as QuickTime (.mov, video/quicktime), often HEVC. Chromium on Windows /
// Android, Electron and Firefox cannot rely on either, so a chat video is normalized to MP4 with
// the moov atom up front before it is stored:
//   H.264 in the .mov  -> remux only (-c copy), fast and lossless
//   anything else      -> H.264 / AAC re-encode (long side <= 1280, veryfast), bounded in time
//   re-encode failed   -> HEVC remux into MP4 (hvc1 tag: Apple + hardware Chromium play it)
//   everything failed  -> the original .mov is kept (video/quicktime); the upload never fails here.
// Uses the bundled ffmpeg-static binary (lib/voiceTranscode.js ffmpegPath).

const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { ffmpegPath, baseMime } = require("./voiceTranscode");
const ffmpegLimits = require("./ffmpegLimits");

const QUICKTIME = ["video/quicktime", "video/x-m4v"];
const OUTPUT_MIME = "video/mp4";
const REMUX_TIMEOUT_MS = 30000;
const ENCODE_TIMEOUT_MS = Number(process.env.VIDEO_TRANSCODE_TIMEOUT_MS) || 90000;

/** "clip.MOV" / generic octet-stream from a picker -> the real video type, else the given one. */
function videoMimeOf(mime, name) {
  const m = baseMime(mime);
  if (m && m !== "application/octet-stream") return m;
  const ext = String(name || "").toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  if (ext === "mov" || ext === "qt") return "video/quicktime";
  if (ext === "m4v") return "video/x-m4v";
  if (ext === "mp4") return "video/mp4";
  return m;
}

function needsNormalize(mime) {
  return QUICKTIME.includes(baseMime(mime));
}

/** Video codec name from `ffmpeg -i` output ("h264", "hevc", ...), or null. */
function videoCodecOf(stderr) {
  const m = String(stderr || "").match(/Stream #\d+:\d+[^:]*: Video: ([a-z0-9_]+)/i);
  return m ? m[1].toLowerCase() : null;
}

function remuxArgs(input, output, codec) {
  return [
    "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
    "-i", input,
    "-map", "0:v:0", "-map", "0:a:0?",
    "-c", "copy",
    ...(codec === "hevc" ? ["-tag:v", "hvc1"] : []),
    "-map_metadata", "-1",
    "-movflags", "+faststart",
    "-f", "mp4", output,
  ];
}

function encodeArgs(input, output) {
  return [
    "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
    ...ffmpegLimits.INPUT,
    "-i", input,
    "-map", "0:v:0", "-map", "0:a:0?",
    "-vf", "scale='if(gt(iw,ih),min(1280,iw),-2)':'if(gt(iw,ih),-2,min(1280,ih))'",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "128k",
    "-map_metadata", "-1",
    "-movflags", "+faststart",
    ...ffmpegLimits.OUTPUT,
    "-f", "mp4", output,
  ];
}

function run(bin, args, timeoutMs, { allowFail = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("ffmpeg timeout"));
    }, timeoutMs);
    child.stderr.on("data", (d) => { if (err.length < 8000) err += d; });
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0 || allowFail) resolve(err);
      else reject(new Error(`ffmpeg exit ${code}: ${err.trim().slice(0, 300)}`));
    });
  });
}

async function readOut(output) {
  const out = await fs.promises.readFile(output);
  if (!out.length) throw new Error("ffmpeg produced no output");
  return out;
}

/** QuickTime buffer -> { buffer, mimeType, how: "remux" | "encode" | "remux-hevc" }; rejects when nothing worked. */
async function toMp4(buffer, { bin = ffmpegPath(), encodeTimeoutMs = ENCODE_TIMEOUT_MS } = {}) {
  if (!buffer || !buffer.length) throw new Error("empty video");
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "descall-video-"));
  const input = path.join(dir, "in.mov");
  const output = path.join(dir, "out.mp4");
  try {
    await fs.promises.writeFile(input, buffer);
    // `ffmpeg -i in` with no output exits 1 after printing the streams.
    const info = await run(bin, ["-hide_banner", "-nostdin", "-i", input], 15000, { allowFail: true });
    const codec = videoCodecOf(info);
    if (codec === "h264") {
      await run(bin, remuxArgs(input, output, codec), REMUX_TIMEOUT_MS);
      return { buffer: await readOut(output), mimeType: OUTPUT_MIME, how: "remux" };
    }
    try {
      await ffmpegLimits.oneEncode(() => run(bin, encodeArgs(input, output), encodeTimeoutMs));
      return { buffer: await readOut(output), mimeType: OUTPUT_MIME, how: "encode" };
    } catch (err) {
      if (codec !== "hevc") throw err;
      await run(bin, remuxArgs(input, output, codec), REMUX_TIMEOUT_MS);
      return { buffer: await readOut(output), mimeType: OUTPUT_MIME, how: "remux-hevc" };
    }
  } finally {
    fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Display size of the first video stream from `ffmpeg -i` output: { width, height } with a
 * 90 / 270 degree rotation (iPhone portrait clips) already applied, or null.
 */
function videoSizeOf(stderr) {
  const text = String(stderr || "");
  const line = text.match(/Stream #\d+:\d+[^\n]*: Video: [^\n]*/i)?.[0] || "";
  const m = line.match(/,\s*(\d{2,5})x(\d{2,5})(?=[\s,\[])/);
  if (!m) return null;
  let width = Number(m[1]);
  let height = Number(m[2]);
  const rot = Number(text.match(/rotation of (-?\d+(?:\.\d+)?) degrees/i)?.[1] || text.match(/\brotate\s*:\s*(-?\d+)/i)?.[1] || 0);
  if (Math.abs(Math.round(rot)) % 180 === 90) [width, height] = [height, width];
  return { width, height };
}

/** Seconds from `Duration: 00:00:12.34`, or null. */
function durationOf(stderr) {
  const m = /Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(String(stderr || ""));
  if (!m) return null;
  const s = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  return Number.isFinite(s) && s > 0 ? s : null;
}

function storyEncodeArgs(input, output, { longSide, maxSeconds }) {
  return [
    "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
    ...ffmpegLimits.INPUT,
    "-i", input,
    "-t", String(maxSeconds),
    "-map", "0:v:0", "-map", "0:a:0?",
    "-vf", `scale='if(gt(iw,ih),min(${longSide},iw),-2)':'if(gt(iw,ih),-2,min(${longSide},ih))'`,
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "24", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "128k",
    "-map_metadata", "-1",
    "-movflags", "+faststart",
    ...ffmpegLimits.OUTPUT,
    "-f", "mp4", output,
  ];
}

/**
 * Story video (lib/stories): any mp4 / mov / webm -> H.264 MP4, long side <= `longSide`, moov
 * first, plus a JPEG poster frame. An H.264 clip already small enough is only remuxed.
 * Rejects with err.code "too_long" over `maxSeconds` (+0.5 s slack), "bad_video" when ffmpeg
 * cannot read it. Resolves { buffer, mimeType, width, height, durationMs, poster }.
 */
async function toStoryMp4(buffer, { bin = ffmpegPath(), longSide = 1280, maxSeconds = 60, encodeTimeoutMs = ENCODE_TIMEOUT_MS } = {}) {
  const fail = (code, msg) => Object.assign(new Error(msg || code), { code });
  if (!buffer || !buffer.length) throw fail("bad_video", "empty video");
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "descall-story-"));
  const input = path.join(dir, "in.bin");
  const output = path.join(dir, "out.mp4");
  const poster = path.join(dir, "poster.jpg");
  try {
    await fs.promises.writeFile(input, buffer);
    const info = await run(bin, ["-hide_banner", "-nostdin", "-i", input], 15000, { allowFail: true });
    const codec = videoCodecOf(info);
    const size = videoSizeOf(info);
    const seconds = durationOf(info);
    if (!codec || !size) throw fail("bad_video", "no video stream");
    if (seconds != null && seconds > maxSeconds + 0.5) throw fail("too_long", "video too long");
    const small = Math.max(size.width, size.height) <= longSide;
    if (codec === "h264" && small) {
      await run(bin, remuxArgs(input, output, codec), REMUX_TIMEOUT_MS);
    } else {
      await ffmpegLimits.oneEncode(() => run(bin, storyEncodeArgs(input, output, { longSide, maxSeconds }), encodeTimeoutMs));
    }
    const out = await readOut(output);
    const outInfo = await run(bin, ["-hide_banner", "-nostdin", "-i", output], 15000, { allowFail: true });
    const outSize = videoSizeOf(outInfo) || size;
    const outSeconds = durationOf(outInfo) ?? seconds ?? 0;
    let posterBuf = null;
    try {
      const at = Math.min(0.5, Math.max(0, outSeconds / 2));
      await run(bin, ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", ...ffmpegLimits.INPUT, "-ss", at.toFixed(2), "-i", output, "-frames:v", "1", "-q:v", "4", "-f", "image2", poster], 20000);
      posterBuf = await readOut(poster);
    } catch {
      posterBuf = null; // the story still works without a poster
    }
    return {
      buffer: out,
      mimeType: OUTPUT_MIME,
      width: outSize.width,
      height: outSize.height,
      durationMs: Math.round(Math.min(outSeconds, maxSeconds) * 1000),
      poster: posterBuf,
      how: codec === "h264" && small ? "remux" : "encode",
    };
  } catch (err) {
    if (err?.code) throw err;
    throw fail("bad_video", err?.message);
  } finally {
    fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Normalize a multer file in place. Never throws: on failure the original .mov is kept. */
async function normalizeVideoUpload(file, opts) {
  if (!file || !needsNormalize(file.mimetype)) return { transcoded: false };
  try {
    const out = await toMp4(file.buffer, opts);
    const stem = String(file.originalname || "video").replace(/\.[^.]*$/, "") || "video";
    file.buffer = out.buffer;
    file.size = out.buffer.length;
    file.mimetype = out.mimeType;
    file.originalname = `${stem}.mp4`;
    return { transcoded: true, how: out.how };
  } catch (err) {
    console.warn("[MEDIA] video normalize failed, keeping the original:", err?.message);
    return { transcoded: false, error: err?.message };
  }
}

module.exports = {
  QUICKTIME,
  videoMimeOf,
  needsNormalize,
  videoCodecOf,
  videoSizeOf,
  durationOf,
  remuxArgs,
  encodeArgs,
  storyEncodeArgs,
  toMp4,
  toStoryMp4,
  normalizeVideoUpload,
};
