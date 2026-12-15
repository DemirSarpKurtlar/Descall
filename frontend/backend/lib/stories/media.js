"use strict";

/**
 * Story media: photos -> WebP (long side <= 1920, EXIF orientation applied, metadata dropped)
 * plus a 360 px WebP thumbnail; videos -> H.264 MP4 through lib/videoTranscode toStoryMp4
 * (long side <= 1280, <= 60 s) plus a poster thumbnail. Errors carry err.code:
 * unsupported_media | too_large | too_long | bad_video.
 */

const M = require("./model");

const LIMIT_INPUT_PIXELS = 50_000_000;

function fail(code) {
  const e = new Error(code);
  e.code = code;
  return e;
}

function baseMime(mime) {
  return String(mime || "").split(";")[0].trim().toLowerCase();
}

/** "IMG_1.HEIC" with an empty / octet-stream type from a picker. */
function mimeOf(mime, name) {
  const m = baseMime(mime);
  if (m && m !== "application/octet-stream") return m === "image/jpg" ? "image/jpeg" : m;
  const ext = String(name || "").toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  return (
    {
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      png: "image/png",
      webp: "image/webp",
      heic: "image/heic",
      heif: "image/heif",
      mp4: "video/mp4",
      mov: "video/quicktime",
      qt: "video/quicktime",
      m4v: "video/x-m4v",
      webm: "video/webm",
    }[ext] || m
  );
}

/** The kind a file belongs to: "photo" | "video" | null. */
function kindOfMime(mime) {
  if (M.PHOTO_MIMES.includes(mime)) return "photo";
  if (M.VIDEO_MIMES.includes(mime)) return "video";
  return null;
}

function sharp() {
  return require("sharp");
}

async function webp(buffer, side, quality) {
  const { data, info } = await sharp()(buffer, { limitInputPixels: LIMIT_INPUT_PIXELS, failOn: "error" })
    .rotate()
    .resize({ width: side, height: side, fit: "inside", withoutEnlargement: true })
    .webp({ quality, effort: 4 })
    .toBuffer({ resolveWithObject: true });
  return { buffer: data, width: info.width, height: info.height };
}

/** Photo buffer -> { buffer, mimeType, width, height, thumb } (thumb may be null). */
async function processPhoto(buffer, mime) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw fail("unsupported_media");
  if (buffer.length > M.LIMITS.photoBytes) throw fail("too_large");
  if (!M.PHOTO_MIMES.includes(mime)) throw fail("unsupported_media");
  let main;
  try {
    main = await webp(buffer, M.LIMITS.photoLongSide, 82);
  } catch {
    // Not decodable here (a broken file, or HEIC on a sharp build without HEVC support).
    throw fail("unsupported_media");
  }
  let thumb = null;
  try {
    thumb = (await webp(main.buffer, M.LIMITS.thumbSide, 70)).buffer;
  } catch {
    thumb = null;
  }
  return { buffer: main.buffer, mimeType: "image/webp", width: main.width, height: main.height, thumb };
}

/** Video buffer -> { buffer, mimeType, width, height, durationMs, thumb }. */
async function processVideo(buffer, mime, { transcode } = {}) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw fail("bad_video");
  if (buffer.length > M.LIMITS.videoBytes) throw fail("too_large");
  if (!M.VIDEO_MIMES.includes(mime)) throw fail("unsupported_media");
  const run = transcode || require("../videoTranscode").toStoryMp4;
  const out = await run(buffer, { longSide: M.LIMITS.videoLongSide, maxSeconds: M.LIMITS.videoMs / 1000 });
  let thumb = null;
  if (out.poster) {
    try {
      thumb = (await webp(out.poster, M.LIMITS.thumbSide, 70)).buffer;
    } catch {
      thumb = null;
    }
  }
  return { buffer: out.buffer, mimeType: out.mimeType, width: out.width, height: out.height, durationMs: out.durationMs, thumb };
}

module.exports = { mimeOf, kindOfMime, processPhoto, processVideo, baseMime };
