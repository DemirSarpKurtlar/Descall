/**
 * Canvas helpers for react-easy-crop → File/Blob.
 */

export async function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.addEventListener("load", () => resolve(img));
    // An Error, not the DOM error event: a rejection nobody caught reached Error logs as
    // "[object Event]" (iPhone server hub cropper, Dec 2026).
    img.addEventListener("error", () => reject(new Error("image load failed")));
    // Same-origin / blob / data URLs, avoid CORS taint when possible
    if (typeof src === "string" && /^https?:/i.test(src)) {
      img.crossOrigin = "anonymous";
    }
    img.src = src;
  });
}

/**
 * @param {string} imageSrc
 * @param {{ x: number, y: number, width: number, height: number }} pixelCrop
 * @param {{ mimeType?: string, quality?: number, fileName?: string, maxSize?: number }} [opts]
 * @returns {Promise<File>}
 */
export async function getCroppedImageFile(imageSrc, pixelCrop, opts = {}) {
  const {
    mimeType = "image/jpeg",
    quality = 0.92,
    fileName = "crop.jpg",
    maxSize = 1024,
  } = opts;

  const image = await loadImage(imageSrc);
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");

  const cropW = Math.max(1, Math.round(pixelCrop.width));
  const cropH = Math.max(1, Math.round(pixelCrop.height));
  const scale = Math.min(1, maxSize / Math.max(cropW, cropH));
  const outW = Math.max(1, Math.round(cropW * scale));
  const outH = Math.max(1, Math.round(cropH * scale));

  canvas.width = outW;
  canvas.height = outH;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(
    image,
    pixelCrop.x,
    pixelCrop.y,
    cropW,
    cropH,
    0,
    0,
    outW,
    outH
  );

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Failed to crop image"))),
      mimeType,
      quality
    );
  });

  return new File([blob], fileName, { type: mimeType, lastModified: Date.now() });
}

export function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(String(reader.result || "")));
    reader.addEventListener("error", () => reject(reader.error || new Error("Read failed")));
    reader.readAsDataURL(file);
  });
}

/**
 * Crop with a quarter-turn rotation (profile media picker). `pixelCrop` is relative to
 * the ROTATED image, as react-easy-crop reports it. Still images only; GIFs are cropped on the
 * server so their animation survives.
 */
export async function getRotatedCroppedImageFile(imageSrc, pixelCrop, rotation = 0, opts = {}) {
  const r = ((Math.round(Number(rotation || 0) / 90) * 90 % 360) + 360) % 360;
  if (!r) return getCroppedImageFile(imageSrc, pixelCrop, opts);
  const { mimeType = "image/jpeg", quality = 0.92, fileName = "crop.jpg", maxSize = 1024 } = opts;
  const image = await loadImage(imageSrc);
  const quarter = r === 90 || r === 270;
  const bw = quarter ? image.naturalHeight : image.naturalWidth;
  const bh = quarter ? image.naturalWidth : image.naturalHeight;
  const rotated = document.createElement("canvas");
  rotated.width = bw;
  rotated.height = bh;
  const rctx = rotated.getContext("2d");
  if (!rctx) throw new Error("Canvas unavailable");
  rctx.translate(bw / 2, bh / 2);
  rctx.rotate((r * Math.PI) / 180);
  rctx.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2);
  const cropW = Math.max(1, Math.round(pixelCrop.width));
  const cropH = Math.max(1, Math.round(pixelCrop.height));
  const scale = Math.min(1, maxSize / Math.max(cropW, cropH));
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(cropW * scale));
  out.height = Math.max(1, Math.round(cropH * scale));
  const ctx = out.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(rotated, pixelCrop.x, pixelCrop.y, cropW, cropH, 0, 0, out.width, out.height);
  const blob = await new Promise((resolve, reject) => {
    out.toBlob((b) => (b ? resolve(b) : reject(new Error("Failed to crop image"))), mimeType, quality);
  });
  return new File([blob], fileName, { type: mimeType, lastModified: Date.now() });
}

/**
 * Crop rectangle that reaches past the picture (picker zoomed out to "contain"). Draws the
 * whole picture at its offset inside the frame instead of using an out-of-bounds source
 * rectangle (Safari/WKWebView drew nothing for those). The margin stays transparent, so use
 * PNG/WebP output.
 */
export async function getPaddedCroppedImageFile(imageSrc, pixelCrop, opts = {}) {
  const { mimeType = "image/png", quality = 0.92, fileName = "crop.png", maxSize = 1024 } = opts;
  const image = await loadImage(imageSrc);
  const cropW = Math.max(1, Math.round(pixelCrop.width));
  const cropH = Math.max(1, Math.round(pixelCrop.height));
  const scale = Math.min(1, maxSize / Math.max(cropW, cropH));
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(cropW * scale));
  out.height = Math.max(1, Math.round(cropH * scale));
  const ctx = out.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, -pixelCrop.x * scale, -pixelCrop.y * scale, image.naturalWidth * scale, image.naturalHeight * scale);
  const blob = await new Promise((resolve, reject) => {
    out.toBlob((b) => (b ? resolve(b) : reject(new Error("Failed to crop image"))), mimeType, quality);
  });
  return new File([blob], fileName, { type: mimeType, lastModified: Date.now() });
}
