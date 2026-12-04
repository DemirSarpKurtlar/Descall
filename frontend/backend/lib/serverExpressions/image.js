"use strict";

/**
 * Server emoji / sticker image: checked by its bytes (PNG, GIF, WebP only), size-capped,
 * then resized on the server to fit MAX_SIDE (128 px emoji, 320 px sticker) and stored as
 * WebP, animation kept (sharp `animated: true`). Without sharp the original bytes are
 * stored unchanged (already under the byte cap).
 */

const model = require("./model");

let sharpLib;
function loadSharp() {
  if (sharpLib !== undefined) return sharpLib;
  try {
    // eslint-disable-next-line global-require
    sharpLib = require("sharp");
  } catch {
    sharpLib = null;
  }
  return sharpLib;
}

class ImageError extends Error {
  constructor(code, status) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

/**
 * buffer -> { buffer, mime, ext, animated, width, height }.
 * Throws ImageError: bad_type (415), too_large (413), bad_image (400), too_many_frames (400).
 */
async function processUpload(buffer, kind) {
  const k = kind === "sticker" ? "sticker" : "emoji";
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new ImageError("no_file", 400);
  if (buffer.length > model.MAX_BYTES[k]) throw new ImageError("too_large", 413);
  const type = model.sniffImage(buffer);
  if (!type) throw new ImageError("bad_type", 415);

  const sharp = loadSharp();
  if (!sharp) {
    return { buffer, mime: type.mime, ext: type.ext, animated: model.looksAnimated(buffer, type.mime), width: null, height: null };
  }

  let meta;
  try {
    meta = await sharp(buffer, { animated: true, limitInputPixels: 40_000_000 }).metadata();
  } catch {
    throw new ImageError("bad_image", 400);
  }
  const pages = Number(meta.pages) || 1;
  if (pages > 600) throw new ImageError("too_many_frames", 400);
  const animated = pages > 1;
  const side = model.MAX_SIDE[k];
  let out;
  try {
    out = await sharp(buffer, { animated, limitInputPixels: 40_000_000 })
      .resize({ width: side, height: side, fit: "inside", withoutEnlargement: true })
      .webp(animated ? { quality: 82, effort: 4, loop: Number(meta.loop) || 0 } : { quality: 90, effort: 4, alphaQuality: 100 })
      .toBuffer({ resolveWithObject: true });
  } catch {
    throw new ImageError("bad_image", 400);
  }
  // A resize can only shrink; if the WebP is still over the cap the source was unusual.
  if (out.data.length > model.MAX_BYTES[k]) throw new ImageError("too_large", 413);
  const frameHeight = animated && meta.pageHeight ? Math.round((out.info.height / pages) || out.info.height) : out.info.height;
  return { buffer: out.data, mime: "image/webp", ext: "webp", animated, width: out.info.width, height: frameHeight };
}

module.exports = { processUpload, ImageError, loadSharp };
