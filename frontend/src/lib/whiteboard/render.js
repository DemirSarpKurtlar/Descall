/**
 * Ortak beyaz tahta: Canvas 2D drawing of board items, the view transform that fits the
 * 1600 x 1000 frame into a board, and the PNG export. Draws only when asked (one call
 * per change from a scheduled frame); there is no animation loop.
 */
import { FRAME, PAPER_INK, exportRect, isStrokeTool, orderedItems } from "./model.js";

/** Fit the frame into a W x H box ("meet"), with a margin in CSS px. */
export function fitView(width, height, { margin = 24, top = 0, left = 0 } = {}) {
  const w = Math.max(1, width - margin * 2 - left);
  const h = Math.max(1, height - margin * 2 - top);
  const scale = Math.max(0.05, Math.min(w / FRAME.w, h / FRAME.h));
  return {
    scale,
    ox: left + margin + (w - FRAME.w * scale) / 2,
    oy: top + margin + (h - FRAME.h * scale) / 2,
  };
}

export function toWorld(view, x, y) {
  return { x: (x - view.ox) / view.scale, y: (y - view.oy) / view.scale };
}

export function toScreen(view, x, y) {
  return { x: x * view.scale + view.ox, y: y * view.scale + view.oy };
}

/** Zoom around a screen point (pinch / ctrl + wheel), clamped to 0.4x .. 4x of the fit. */
export function zoomView(view, fit, factor, cx, cy) {
  const next = Math.min(fit.scale * 4, Math.max(fit.scale * 0.4, view.scale * factor));
  const k = next / view.scale;
  return { scale: next, ox: cx - (cx - view.ox) * k, oy: cy - (cy - view.oy) * k };
}

export function inkColor(color, paper) {
  return paper && color === "#FFFFFF" ? PAPER_INK : color;
}

function strokePath(ctx, pts, step) {
  const n = pts.length / step;
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  if (n === 1) {
    ctx.lineTo(pts[0] + 0.01, pts[1]);
    return;
  }
  // Quadratic curves through the midpoints: a smooth line from raw pointer samples.
  for (let i = 1; i < n - 1; i += 1) {
    const x = pts[i * step];
    const y = pts[i * step + 1];
    const nx = pts[(i + 1) * step];
    const ny = pts[(i + 1) * step + 1];
    ctx.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
  }
  ctx.lineTo(pts[(n - 1) * step], pts[(n - 1) * step + 1]);
}

function pressureVaries(pts) {
  let lo = 1;
  let hi = 0;
  for (let i = 2; i < pts.length; i += 3) {
    if (pts[i] < lo) lo = pts[i];
    if (pts[i] > hi) hi = pts[i];
  }
  return hi - lo > 0.08;
}

function drawPen(ctx, item, color) {
  const pts = item.pts;
  ctx.strokeStyle = color;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (!pressureVaries(pts) || pts.length < 9) {
    ctx.lineWidth = item.w * (0.6 + 0.8 * (pts[2] ?? 0.5));
    strokePath(ctx, pts, 3);
    ctx.stroke();
    return;
  }
  // Pen pressure: each segment gets its own width (round caps hide the joins).
  for (let i = 3; i < pts.length; i += 3) {
    const p = (pts[i - 1] + pts[i + 2]) / 2;
    ctx.lineWidth = item.w * (0.35 + 1.3 * p);
    ctx.beginPath();
    ctx.moveTo(pts[i - 3], pts[i - 2]);
    ctx.lineTo(pts[i], pts[i + 1]);
    ctx.stroke();
  }
}

function drawArrow(ctx, x1, y1, x2, y2, w) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const head = Math.max(16, w * 4.6);
  ctx.beginPath();
  ctx.moveTo(x2 - head * Math.cos(ang - 0.5), y2 - head * Math.sin(ang - 0.5));
  ctx.lineTo(x2, y2);
  ctx.lineTo(x2 - head * Math.cos(ang + 0.5), y2 - head * Math.sin(ang + 0.5));
  ctx.stroke();
}

const TEXT_FONT = 'Inter, -apple-system, "SF Pro Text", "Segoe UI", system-ui, sans-serif';

export function drawItem(ctx, item, { paper = false } = {}) {
  const color = inkColor(item.color, paper);
  const pts = item.pts;
  if (!pts?.length) return;
  ctx.save();
  if (item.tool === "pen") drawPen(ctx, item, color);
  else if (item.tool === "marker") {
    ctx.globalAlpha = 0.45;
    ctx.strokeStyle = color;
    ctx.lineWidth = item.w;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    strokePath(ctx, pts, 3);
    ctx.stroke();
  } else if (item.tool === "text") {
    ctx.fillStyle = color;
    ctx.font = `700 ${item.w}px ${TEXT_FONT}`;
    ctx.textBaseline = "alphabetic";
    String(item.text || "").split("\n").forEach((line, i) => ctx.fillText(line, pts[0], pts[1] + i * item.w * 1.25));
  } else {
    const [x1, y1, x2, y2] = pts;
    ctx.strokeStyle = color;
    ctx.lineWidth = item.w;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (item.tool === "rect") {
      const x = Math.min(x1, x2);
      const y = Math.min(y1, y2);
      const w = Math.abs(x2 - x1);
      const h = Math.abs(y2 - y1);
      const r = Math.min(18, w / 2, h / 2);
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
      else ctx.rect(x, y, w, h);
      ctx.stroke();
    } else if (item.tool === "ellipse") {
      ctx.beginPath();
      ctx.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.max(0.5, Math.abs(x2 - x1) / 2), Math.max(0.5, Math.abs(y2 - y1) / 2), 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (item.tool === "arrow") drawArrow(ctx, x1, y1, x2, y2, item.w);
  }
  ctx.restore();
}

/**
 * Paint the whole board into a canvas sized cssW x cssH at `dpr`. The board's dotted
 * background is CSS (the canvas is transparent) unless `background` is set (export).
 */
export function drawBoard(canvas, items, view, { dpr = 1, paper = false, cssW, cssH } = {}) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(dpr * view.scale, 0, 0, dpr * view.scale, dpr * view.ox, dpr * view.oy);
  for (const item of orderedItems(items)) drawItem(ctx, item, { paper });
  void cssW;
  void cssH;
}

function paintBackground(ctx, w, h, paper, scale) {
  if (paper) {
    ctx.fillStyle = "#F6F7FB";
    ctx.fillRect(0, 0, w, h);
  } else {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#1A1C2A");
    g.addColorStop(1, "#151724");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
  // Dot grid every 22 px like the board (draft .board).
  const step = 22 * scale;
  ctx.fillStyle = paper ? "rgba(20,24,40,.12)" : "rgba(255,255,255,.09)";
  for (let y = step / 2; y < h; y += step) {
    for (let x = step / 2; x < w; x += step) {
      ctx.beginPath();
      ctx.arc(x, y, Math.max(0.8, scale), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** PNG of the board's content (16:10 card around it). Resolves to a Blob. */
export function exportBoardPng(items, { paper = false, width = 1600, doc = typeof document !== "undefined" ? document : null } = {}) {
  const list = items instanceof Map ? [...items.values()] : items || [];
  const rect = exportRect(list);
  const scale = width / rect.w;
  const height = Math.round(rect.h * scale);
  const canvas = doc.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  paintBackground(ctx, width, height, paper, scale * 1.4);
  ctx.setTransform(scale, 0, 0, scale, -rect.x * scale, -rect.y * scale);
  for (const item of orderedItems(list)) drawItem(ctx, item, { paper });
  return new Promise((resolve, reject) => {
    if (canvas.toBlob) canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("export failed"))), "image/png");
    else reject(new Error("no toBlob"));
  });
}

/** Thumbnail data URL for the send dialog / share sheet preview. */
export function boardPreviewUrl(items, { paper = false, width = 720, doc = typeof document !== "undefined" ? document : null } = {}) {
  const list = items instanceof Map ? [...items.values()] : items || [];
  const rect = exportRect(list);
  const scale = width / rect.w;
  const canvas = doc.createElement("canvas");
  canvas.width = width;
  canvas.height = Math.round(rect.h * scale);
  const ctx = canvas.getContext("2d");
  paintBackground(ctx, canvas.width, canvas.height, paper, scale * 1.4);
  ctx.setTransform(scale, 0, 0, scale, -rect.x * scale, -rect.y * scale);
  for (const item of orderedItems(list)) drawItem(ctx, item, { paper });
  return canvas.toDataURL("image/png");
}

export { isStrokeTool };
