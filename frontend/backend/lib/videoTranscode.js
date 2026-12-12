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
    "-i", input,
    "-map", "0:v:0", "-map", "0:a:0?",
    "-vf", "scale='if(gt(iw,ih),min(1280,iw),-2)':'if(gt(iw,ih),-2,min(1280,ih))'",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "128k",
    "-map_metadata", "-1",
    "-movflags", "+faststart",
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
      await run(bin, encodeArgs(input, output), encodeTimeoutMs);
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

module.exports = { QUICKTIME, videoMimeOf, needsNormalize, videoCodecOf, remuxArgs, encodeArgs, toMp4, normalizeVideoUpload };
