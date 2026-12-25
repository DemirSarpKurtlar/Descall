"use strict";

/**
 * Medya güvenliği: turn an upload into at most 4 small JPEG frames for the classifier.
 *  - still image: one frame (EXIF rotation applied, fit inside 512 px, flattened on white)
 *  - animated GIF / WebP: first + middle page
 *  - video: 4 frames over the clip (model.videoFramePlan) grabbed with the bundled ffmpeg
 * The bytes never leave this process except to the classifier; nothing is written to the
 * log. A file sharp / ffmpeg cannot read yields [] (the caller then allows it: a broken
 * file shows nothing to anyone).
 */

const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { ffmpegPath } = require("../voiceTranscode");
const ffmpegLimits = require("../ffmpegLimits");
const model = require("./model");

const MAX_SIDE = 512;
const JPEG_QUALITY = 80;
const FFMPEG_TIMEOUT_MS = 8000;

let sharpMod;
function sharp() {
  if (sharpMod === undefined) {
    try {
      sharpMod = require("sharp");
    } catch {
      sharpMod = null;
    }
  }
  return sharpMod;
}

async function toJpeg(input, opts = {}) {
  const s = sharp();
  if (!s) return null;
  const img = s(input, { failOn: "none", limitInputPixels: 80_000_000, ...opts });
  return img
    .rotate()
    .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: JPEG_QUALITY })
    .toBuffer();
}

async function imageFrames(buffer) {
  const s = sharp();
  if (!s) return [];
  let pages = 1;
  try {
    const meta = await s(buffer, { failOn: "none" }).metadata();
    pages = Number(meta?.pages) || 1;
  } catch {
    return [];
  }
  const out = [];
  for (const page of model.animatedFramePlan(pages)) {
    try {
      const jpg = await toJpeg(buffer, pages > 1 ? { page, pages: 1 } : {});
      if (jpg) out.push(jpg);
    } catch {
      /* unreadable page */
    }
  }
  return out;
}

function run(bin, args, timeoutMs) {
  return new Promise((resolve) => {
    let stderr = "";
    let done = false;
    let child;
    try {
      child = spawn(bin, args, { stdio: ["ignore", "ignore", "pipe"] });
    } catch {
      resolve({ code: -1, stderr: "" });
      return;
    }
    const timer = setTimeout(() => {
      if (done) return;
      try { child.kill("SIGKILL"); } catch { /* gone */ }
    }, timeoutMs);
    child.stderr.on("data", (d) => {
      if (stderr.length < 64_000) stderr += d.toString("utf8");
    });
    const finish = (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ code, stderr });
    };
    child.on("error", () => finish(-1));
    child.on("close", (code) => finish(code));
  });
}

async function videoFrames(buffer, { bin = ffmpegPath(), timeoutMs = FFMPEG_TIMEOUT_MS, ext = "mp4" } = {}) {
  if (!bin) return [];
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "descall-msafe-"));
  const input = path.join(dir, `in.${ext === "webm" ? "webm" : "mp4"}`);
  try {
    await fs.promises.writeFile(input, buffer);
    const probe = await run(bin, ["-hide_banner", "-nostdin", "-i", input], timeoutMs);
    const duration = model.parseFfmpegDuration(probe.stderr);
    const out = [];
    let i = 0;
    for (const at of model.videoFramePlan(duration)) {
      const file = path.join(dir, `f${i++}.jpg`);
      const res = await run(
        bin,
        [
          "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
          ...ffmpegLimits.INPUT,
          "-ss", String(at),
          "-i", input,
          "-frames:v", "1",
          "-vf", `scale='min(${MAX_SIDE},iw)':'min(${MAX_SIDE},ih)':force_original_aspect_ratio=decrease`,
          "-q:v", "4",
          file,
        ],
        timeoutMs,
      );
      if (res.code !== 0) continue;
      try {
        const jpg = await fs.promises.readFile(file);
        if (jpg.length > 0) out.push(jpg);
      } catch {
        /* no frame at that time */
      }
    }
    return out;
  } finally {
    fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * @returns {Promise<Buffer[]>} JPEG frames (0..4)
 */
async function extractFrames(buffer, mime) {
  const kind = model.kindOf(mime);
  if (!kind || !Buffer.isBuffer(buffer) || buffer.length === 0) return [];
  if (kind === "video") return videoFrames(buffer, { ext: String(mime).includes("webm") ? "webm" : "mp4" });
  return imageFrames(buffer);
}

module.exports = { extractFrames, imageFrames, videoFrames, MAX_SIDE };
