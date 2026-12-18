/**
 * Story editor, draft A "Sağ ray" (docs/design/story-editor/BUILD_SPEC_A.md): pure rules of the
 * layers that sit on a story (text, stickers, one drawing) and of the photo / video edits
 * (filter, adjustments, crop). No React, no DOM; layers.selftest.mjs drives it.
 *
 * The server (backend/lib/stories/layers.js) normalises with the same limits; this copy keeps the
 * editor and every renderer inside them, so a story looks the same while it is made, in Önizle and
 * while friends watch it.
 */

export const MAX_LAYERS = 20;
export const TEXT_MAX = 120;
export const SIZE_MIN = 3;
export const SIZE_MAX = 16;
export const SIZE_DEFAULT = 7;
export const SCALE_MIN = 0.3;
export const SCALE_MAX = 4;
export const MAX_STROKES = 80;
export const MAX_POINTS = 4000;
export const BODY_MAX_BYTES = 48000;

/** Draft palette (ekit.js E.PAL): white, ink, blue, cyan, violet, pink, red, amber, green. */
export const PALETTE = Object.freeze(["#FFFFFF", "#141826", "#587AF5", "#2FC1FF", "#9B5CFF", "#FF4FA3", "#FF5A4E", "#FFB443", "#30D158"]);
/** Kalın, Sade, Daktilo, Klasik, Neon, Yumuşak. */
export const FONTS = Object.freeze(["bold", "clean", "type", "serif", "neon", "round"]);
/** Yok, Dolu, Yarı saydam. */
export const TEXT_BACKS = Object.freeze(["none", "solid", "soft"]);
export const ALIGNS = Object.freeze(["left", "center", "right"]);
export const STICKER_STYLES = Object.freeze(["color", "white", "dark"]);

export const STICKER_KINDS = Object.freeze(["mention", "question", "poll", "slider", "countdown", "voice", "now", "streak", "badge", "clock", "date", "word", "deco"]);
/** Picker categories (Hepsi = all of them, in this order). */
export const STICKER_CATS = Object.freeze({
  inter: Object.freeze(["mention", "question", "poll", "slider", "countdown", "voice"]),
  descall: Object.freeze(["now", "streak", "badge", "clock", "date", "word"]),
});
/** Stickers a viewer can answer (story_sticker_responses.kind). */
export const RESPONSE_KINDS = Object.freeze(["poll", "slider", "question", "voice"]);
/** Kinds the style row (Renkli / Beyaz / Koyu) applies to. */
export const STYLED_KINDS = Object.freeze(["mention", "question", "poll", "slider", "countdown", "clock", "date"]);

/** Süs: Phosphor icons (lower-case key, Phosphor name, colour). */
export const DECOS = Object.freeze([
  ["heart", "Heart", "#FF4D6A"],
  ["star", "Star", "#FFC94D"],
  ["sparkle", "Sparkle", "#A3B6FF"],
  ["fire", "Fire", "#FF8A2A"],
  ["lightning", "Lightning", "#FFD75A"],
  ["gamecontroller", "GameController", "#30D158"],
  ["musicnotes", "MusicNotes", "#FF9CCC"],
  ["moon", "Moon", "#B9A3FF"],
  ["handsclapping", "HandsClapping", "#FFC94D"],
  ["crown", "Crown", "#FFD36B"],
  ["thumbsup", "ThumbsUp", "#6FA0FF"],
  ["smiley", "Smiley", "#FFD15C"],
]);
export const DECO_KEYS = Object.freeze(DECOS.map((d) => d[0]));
export const SLIDER_ICONS = Object.freeze(["fire", "heart", "star", "sparkle", "smiley", "lightning"]);
export const WORD_COLORS = Object.freeze(["#FFD75A", "#7CE0FF", "#FF9AC8", "#A7F3A0", "#FFFFFF"]);

export const BRUSHES = Object.freeze(["pen", "marker", "neon", "eraser"]);
export const BRUSH_SIZE = Object.freeze({ min: 2, max: 40, def: 12 });

/** Filters (ekit.js E.FILTERS): [function, full value, identity value] per step. */
export const FILTERS = Object.freeze({
  normal: [],
  sunset: [["sepia", 0.35, 0], ["saturate", 1.45, 1], ["hue-rotate", -12, 0]],
  cool: [["saturate", 0.9, 1], ["hue-rotate", 24, 0], ["brightness", 1.05, 1]],
  warm: [["sepia", 0.45, 0], ["saturate", 1.3, 1], ["brightness", 1.04, 1]],
  bw: [["grayscale", 1, 0], ["contrast", 1.12, 1]],
  fade: [["saturate", 0.55, 1], ["brightness", 1.12, 1], ["contrast", 0.86, 1]],
  vivid: [["saturate", 1.7, 1], ["contrast", 1.08, 1]],
});
export const FILTER_KEYS = Object.freeze(Object.keys(FILTERS));
export const ADJUST_KEYS = Object.freeze(["brightness", "contrast", "saturation", "warmth", "vignette"]);
export const MEDIA_DEFAULT = Object.freeze({
  filter: "normal",
  intensity: 100,
  adjust: Object.freeze({ brightness: 0, contrast: 0, saturation: 0, warmth: 0, vignette: 0 }),
  crop: Object.freeze({ zoom: 1, x: 0, y: 0, rot: 0, angle: 0, mirror: false }),
  fit: "fill",
  bg: "blur",
});

// ---- small helpers ----------------------------------------------------------------------------

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
function num(v, d) {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return isNum(n) ? n : d;
}
export function clamp(v, lo, hi, d = lo) {
  return Math.min(hi, Math.max(lo, num(v, d)));
}
const round = (v, digits = 4) => {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};
/** -180..180, one decimal. */
export function wrapAngle(deg) {
  let r = num(deg, 0);
  r = ((((r + 180) % 360) + 360) % 360) - 180;
  return Math.round(r * 10) / 10;
}
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁦-⁩]/g;
/** One line (or up to 2 blank lines with multiline), control / bidi characters out, capped by characters. */
export function cleanText(v, max, { multiline = false } = {}) {
  if (typeof v !== "string") return "";
  let s = v.replace(/\r\n?/g, "\n").replace(CONTROL_RE, "");
  s = multiline ? s.replace(/\n{3,}/g, "\n\n") : s.replace(/\s*\n\s*/g, " ");
  s = s.replace(/^\s+|\s+$/g, "");
  const chars = Array.from(s);
  return chars.length > max ? chars.slice(0, max).join("").trim() : s;
}
/** "#rgb" / "#rrggbb" (any case) -> "#RRGGBB", else null. */
export function normHex(v) {
  const s = String(v || "").trim();
  let m = /^#?([0-9a-f]{6})$/i.exec(s);
  if (m) return `#${m[1].toUpperCase()}`;
  m = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(s);
  if (m) return `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`.toUpperCase();
  return null;
}
/** Dark ink on light colours, white on dark ones (WCAG luminance). */
export function inkFor(hex) {
  const h = normHex(hex) || "#FFFFFF";
  const n = parseInt(h.slice(1), 16);
  const lin = (c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return (L + 0.05) / 0.0623 >= 1.05 / (L + 0.05) ? "#141826" : "#FFFFFF";
}
/** The box of a "Dolu" text: dark under light text, white under dark text. */
export const solidBox = (color) => (inkFor(color) === "#141826" ? "#141826" : "#FFFFFF");
let seq = 0;
/** Short id for a layer (a-z0-9, unique enough inside one story). */
export function uid() {
  seq = (seq + 1) % 1296;
  return `${Date.now().toString(36).slice(-5)}${Math.floor(Math.random() * 1296).toString(36).padStart(2, "0")}${seq.toString(36)}`.slice(0, 12);
}
const ID_RE = /^[a-z0-9]{1,16}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BADGE_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const BADGE_TIERS = Object.freeze(["tekil", "efsanevi", "epik", "nadir"]);

// ---- normalise ----------------------------------------------------------------------------------

function place(raw) {
  return {
    x: round(clamp(raw.x, 0, 1, 0.5)),
    y: round(clamp(raw.y, 0, 1, 0.5)),
    scale: round(clamp(raw.scale, SCALE_MIN, SCALE_MAX, 1), 3),
    rotation: wrapAngle(raw.rotation),
  };
}

function normSticker(raw) {
  const kind = String(raw.kind || "");
  if (!STICKER_KINDS.includes(kind)) return null;
  const out = { kind };
  if (STYLED_KINDS.includes(kind)) out.style = STICKER_STYLES.includes(raw.style) ? raw.style : "color";
  switch (kind) {
    case "mention": {
      if (!UUID_RE.test(String(raw.userId || ""))) return null;
      out.userId = String(raw.userId).toLowerCase();
      out.name = cleanText(raw.name, 40) || "";
      break;
    }
    case "question":
      out.prompt = cleanText(raw.prompt, 80);
      break;
    case "poll": {
      out.question = cleanText(raw.question, 80);
      const o = Array.isArray(raw.options) ? raw.options : [];
      out.options = [cleanText(o[0], 30), cleanText(o[1], 30)];
      break;
    }
    case "slider":
      out.question = cleanText(raw.question, 80);
      out.icon = SLIDER_ICONS.includes(raw.icon) ? raw.icon : "fire";
      break;
    case "countdown": {
      out.title = cleanText(raw.title, 40);
      const t = Date.parse(raw.endsAt || "");
      if (!Number.isFinite(t)) return null;
      out.endsAt = new Date(t).toISOString();
      break;
    }
    case "voice": {
      out.title = cleanText(raw.title, 40);
      out.at = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(raw.at || "")) ? String(raw.at) : "";
      // The absolute start of "at" (composer, author's time zone; lib/stories/voiceInvite.js).
      const s = Date.parse(raw.startsAt || "");
      if (out.at && Number.isFinite(s)) out.startsAt = new Date(s).toISOString();
      break;
    }
    case "now":
      out.act = raw.act === "game" ? "game" : "music"; // not `type`: that is the layer's own type
      out.title = cleanText(raw.title, 80);
      out.subtitle = cleanText(raw.subtitle, 80);
      if (!out.title) return null;
      break;
    case "streak": {
      if (!UUID_RE.test(String(raw.peerId || ""))) return null;
      out.peerId = String(raw.peerId).toLowerCase();
      if (raw.count != null) out.count = Math.max(0, Math.floor(clamp(raw.count, 0, 100000, 0)));
      if (raw.tier != null) out.tier = Math.max(0, Math.floor(clamp(raw.tier, 0, 20, 0)));
      if (raw.peerName != null) out.peerName = cleanText(raw.peerName, 40);
      break;
    }
    case "badge":
      if (!BADGE_RE.test(String(raw.badgeId || ""))) return null;
      out.badgeId = String(raw.badgeId);
      if (raw.name != null) out.name = cleanText(raw.name, 40);
      // Server snapshot: tier (frame colour, ribbon) and the holder's serial (#0042).
      if (BADGE_TIERS.includes(raw.tier)) out.tier = raw.tier;
      if (Number(raw.serial) > 0) out.serial = Math.floor(clamp(raw.serial, 1, 1e9, 1));
      break;
    case "clock":
    case "date":
      break;
    case "word":
      out.text = cleanText(raw.text, 24);
      if (!out.text) return null;
      out.color = normHex(raw.color) || WORD_COLORS[0];
      break;
    case "deco":
      out.icon = DECO_KEYS.includes(raw.icon) ? raw.icon : "heart";
      out.color = normHex(raw.color) || DECOS.find((d) => d[0] === out.icon)[2];
      break;
    default:
      return null;
  }
  return out;
}

/** Flat [x, y, ...] of integers 0..1000, an even count, capped. */
export function normPoints(pts, cap = MAX_POINTS) {
  const list = Array.isArray(pts) ? pts : [];
  const out = [];
  for (let i = 0; i + 1 < list.length && out.length / 2 < cap; i += 2) {
    const x = num(list[i], NaN);
    const y = num(list[i + 1], NaN);
    if (!isNum(x) || !isNum(y)) continue;
    out.push(Math.round(clamp(x, 0, 1000)), Math.round(clamp(y, 0, 1000)));
  }
  return out;
}

function normStrokes(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const out = [];
  let budget = MAX_POINTS;
  for (const s of list) {
    if (out.length >= MAX_STROKES || budget <= 0) break;
    if (!s || typeof s !== "object") continue;
    const brush = BRUSHES.includes(s.brush) ? s.brush : "pen";
    const pts = normPoints(s.pts, budget);
    if (pts.length < 2) continue;
    budget -= pts.length / 2;
    out.push({ brush, color: normHex(s.color) || "#FFFFFF", size: Math.round(clamp(s.size, BRUSH_SIZE.min, BRUSH_SIZE.max, BRUSH_SIZE.def)), pts });
  }
  return out;
}

/** One layer inside the limits, or null when it can not be drawn. */
export function normalizeLayer(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const id = ID_RE.test(String(raw.id || "")) ? String(raw.id) : uid();
  const type = raw.type;
  if (type === "text") {
    const text = cleanText(raw.text, TEXT_MAX, { multiline: true });
    if (!text) return null;
    return {
      id,
      type,
      ...place(raw),
      text,
      font: FONTS.includes(raw.font) ? raw.font : "bold",
      color: normHex(raw.color) || "#FFFFFF",
      bg: TEXT_BACKS.includes(raw.bg) ? raw.bg : "none",
      align: ALIGNS.includes(raw.align) ? raw.align : "center",
      size: round(clamp(raw.size, SIZE_MIN, SIZE_MAX, SIZE_DEFAULT), 2),
    };
  }
  if (type === "sticker") {
    const s = normSticker(raw);
    if (!s) return null;
    return { id, type, ...place(raw), ...s };
  }
  if (type === "draw") {
    const strokes = normStrokes(raw.strokes);
    if (!strokes.length) return null;
    return { id, type, x: 0.5, y: 0.5, scale: 1, rotation: 0, strokes };
  }
  return null;
}

/** Ordered, unique ids, at most MAX_LAYERS, at most one drawing (the first one kept). */
export function normalizeLayers(list) {
  const out = [];
  const ids = new Set();
  let draw = false;
  for (const raw of Array.isArray(list) ? list : []) {
    if (out.length >= MAX_LAYERS) break;
    const l = normalizeLayer(raw);
    if (!l) continue;
    if (l.type === "draw") {
      if (draw) continue;
      draw = true;
    }
    while (ids.has(l.id)) l.id = uid();
    ids.add(l.id);
    out.push(l);
  }
  return out;
}

/** Photo / video edits inside the limits; null when nothing differs from MEDIA_DEFAULT. */
export function normalizeMedia(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const a = raw.adjust && typeof raw.adjust === "object" ? raw.adjust : {};
  const c = raw.crop && typeof raw.crop === "object" ? raw.crop : {};
  const rot = Math.round(num(c.rot, 0) / 90) * 90;
  const bg = raw.bg === "blur" ? "blur" : normHex(raw.bg) || "blur";
  const m = {
    filter: FILTER_KEYS.includes(raw.filter) ? raw.filter : "normal",
    intensity: Math.round(clamp(raw.intensity, 0, 100, 100)),
    adjust: {
      brightness: Math.round(clamp(a.brightness, -100, 100, 0)),
      contrast: Math.round(clamp(a.contrast, -100, 100, 0)),
      saturation: Math.round(clamp(a.saturation, -100, 100, 0)),
      warmth: Math.round(clamp(a.warmth, -100, 100, 0)),
      vignette: Math.round(clamp(a.vignette, 0, 100, 0)),
    },
    crop: {
      zoom: round(clamp(c.zoom, 1, 4, 1), 3),
      x: round(clamp(c.x, -1, 1, 0), 3),
      y: round(clamp(c.y, -1, 1, 0), 3),
      rot: ((rot % 360) + 360) % 360,
      angle: Math.round(clamp(c.angle, -45, 45, 0) * 10) / 10,
      mirror: c.mirror === true,
    },
    fit: raw.fit === "fit" ? "fit" : "fill",
    bg,
  };
  return isDefaultMedia(m) ? null : m;
}

export function isDefaultMedia(m) {
  if (!m) return true;
  const d = MEDIA_DEFAULT;
  if (m.filter !== d.filter || m.fit !== d.fit || m.bg !== d.bg) return false;
  if (m.filter !== "normal" && m.intensity !== 100) return false;
  for (const k of ADJUST_KEYS) if ((m.adjust?.[k] || 0) !== 0) return false;
  const c = m.crop || {};
  return (c.zoom ?? 1) === 1 && !c.x && !c.y && !c.rot && !c.angle && !c.mirror;
}

// ---- new layers ---------------------------------------------------------------------------------

export function newText(over = {}) {
  return { id: uid(), type: "text", x: 0.5, y: 0.42, scale: 1, rotation: 0, text: "", font: "bold", color: "#FFFFFF", bg: "none", align: "center", size: SIZE_DEFAULT, ...over };
}

/** A new sticker with the draft's sample content where the person has not typed any yet. */
export function newSticker(kind, over = {}, { now = Date.now() } = {}) {
  const base = { id: uid(), type: "sticker", kind, x: 0.5, y: 0.5, scale: 1, rotation: 0 };
  if (STYLED_KINDS.includes(kind)) base.style = "color";
  switch (kind) {
    case "question":
      return { ...base, prompt: "", ...over };
    case "poll":
      return { ...base, question: "", options: ["", ""], ...over };
    case "slider":
      return { ...base, question: "", icon: "fire", ...over };
    case "countdown":
      return { ...base, title: "", endsAt: new Date(now + 3 * 3600000).toISOString(), ...over };
    case "voice":
      return { ...base, title: "", at: "", ...over };
    case "word":
      return { ...base, text: "", color: WORD_COLORS[0], ...over };
    case "deco": {
      const icon = over.icon && DECO_KEYS.includes(over.icon) ? over.icon : "heart";
      return { ...base, icon, color: DECOS.find((d) => d[0] === icon)[2], scale: 1.2, ...over };
    }
    default:
      return { ...base, ...over };
  }
}

export function newDraw() {
  return { id: uid(), type: "draw", x: 0.5, y: 0.5, scale: 1, rotation: 0, strokes: [] };
}

// ---- ordering / editing -------------------------------------------------------------------------

export const canAdd = (layers, n = 1) => (Array.isArray(layers) ? layers.length : 0) + n <= MAX_LAYERS;

/** One step up (towards the top); the drawing never moves (it stays where it was made). */
export function bringForward(layers, id) {
  const i = layers.findIndex((l) => l.id === id);
  if (i < 0 || i === layers.length - 1) return layers;
  const out = layers.slice();
  [out[i], out[i + 1]] = [out[i + 1], out[i]];
  return out;
}
export function toTop(layers, id) {
  const i = layers.findIndex((l) => l.id === id);
  if (i < 0 || i === layers.length - 1) return layers;
  const out = layers.slice();
  const [l] = out.splice(i, 1);
  out.push(l);
  return out;
}
/** Copy next to the original (slightly lower right), on top. null when full or a drawing. */
export function duplicate(layers, id) {
  const l = layers.find((x) => x.id === id);
  if (!l || l.type === "draw" || !canAdd(layers)) return null;
  const copy = { ...JSON.parse(JSON.stringify(l)), id: uid(), x: clamp(l.x + 0.04, 0.05, 0.95), y: clamp(l.y + 0.03, 0.05, 0.95) };
  return { layers: [...layers, copy], id: copy.id };
}
export function removeLayer(layers, id) {
  return layers.filter((l) => l.id !== id);
}
export function updateLayer(layers, id, patch) {
  return layers.map((l) => (l.id === id ? { ...l, ...(typeof patch === "function" ? patch(l) : patch) } : l));
}

// ---- geometry -----------------------------------------------------------------------------------

export const SNAP_POS = 0.018; // of the story size
export const SNAP_DEG = 4;

/**
 * Move to x, y (0..1) with the centre guides: snaps to the middle when close and says which guide
 * lines are on. -> { x, y, v, h }
 */
export function snapMove(x, y, { threshold = SNAP_POS, off = false } = {}) {
  let nx = clamp(x, 0.02, 0.98, 0.5);
  let ny = clamp(y, 0.02, 0.98, 0.5);
  let v = false;
  let h = false;
  if (!off && Math.abs(nx - 0.5) < threshold) {
    nx = 0.5;
    v = true;
  }
  if (!off && Math.abs(ny - 0.5) < threshold) {
    ny = 0.5;
    h = true;
  }
  return { x: round(nx), y: round(ny), v, h };
}

/** Rotation with the 0° guide (and 90 / -90 / 180), Shift = 15° steps. -> { rotation, snapped } */
export function snapRotation(deg, { shift = false, threshold = SNAP_DEG } = {}) {
  const r = wrapAngle(deg);
  if (shift) return { rotation: wrapAngle(Math.round(r / 15) * 15), snapped: false };
  for (const a of [0, 90, -90, 180, -180]) {
    if (Math.abs(r - a) < threshold) return { rotation: a === -180 ? 180 : a, snapped: a === 0 };
  }
  return { rotation: r, snapped: false };
}

/** Pinch (two pointers): scale and rotation from the start pair to the current pair. */
export function pinch(start, a0, b0, a1, b1) {
  const d0 = Math.hypot(b0.x - a0.x, b0.y - a0.y) || 1;
  const d1 = Math.hypot(b1.x - a1.x, b1.y - a1.y) || 1;
  const r0 = Math.atan2(b0.y - a0.y, b0.x - a0.x);
  const r1 = Math.atan2(b1.y - a1.y, b1.x - a1.x);
  return {
    scale: round(clamp((start.scale || 1) * (d1 / d0), SCALE_MIN, SCALE_MAX, 1), 3),
    rotation: wrapAngle((start.rotation || 0) + ((r1 - r0) * 180) / Math.PI),
  };
}

/** Corner handle: distance from the centre = scale. */
export function cornerScale(start, c, p0, p1) {
  const d0 = Math.hypot(p0.x - c.x, p0.y - c.y) || 1;
  const d1 = Math.hypot(p1.x - c.x, p1.y - c.y);
  return round(clamp((start.scale || 1) * (d1 / d0), SCALE_MIN, SCALE_MAX, 1), 3);
}

/** Rotate handle (above the box): the angle of the pointer around the centre, 0 = straight up. */
export function handleAngle(c, p) {
  return wrapAngle((Math.atan2(p.y - c.y, p.x - c.x) * 180) / Math.PI + 90);
}

/** Is the point (px, py) inside a box centred on cx, cy of w x h turned by rotation degrees? */
export function pointInBox(px, py, { cx, cy, w, h, rotation = 0, pad = 0 }) {
  const a = (-rotation * Math.PI) / 180;
  const dx = px - cx;
  const dy = py - cy;
  const lx = dx * Math.cos(a) - dy * Math.sin(a);
  const ly = dx * Math.sin(a) + dy * Math.cos(a);
  return Math.abs(lx) <= w / 2 + pad && Math.abs(ly) <= h / 2 + pad;
}

/** Trash target at the bottom centre of the canvas (canvas rect in client px). */
export function overTrash(clientX, clientY, rect) {
  if (!rect || !rect.width) return false;
  const cx = rect.left + rect.width / 2;
  const by = rect.top + rect.height * 0.9;
  return Math.hypot(clientX - cx, clientY - by) < Math.max(36, rect.width * 0.12);
}

/** Nudge with keys: arrows move 1 % (Shift 5 %), rotate in 15° steps, scale in 0.1 steps. */
export function nudge(l, { dx = 0, dy = 0, rotate = 0, scale = 0 } = {}) {
  return {
    ...l,
    x: round(clamp(l.x + dx, 0.02, 0.98)),
    y: round(clamp(l.y + dy, 0.02, 0.98)),
    rotation: rotate ? wrapAngle(Math.round((l.rotation + rotate) / 15) * 15) : l.rotation,
    scale: round(clamp(l.scale + scale, SCALE_MIN, SCALE_MAX, 1), 3),
  };
}

// ---- drawing ------------------------------------------------------------------------------------

/** Story px (canvas of w x h) -> 0..1000 ints. */
export function toUnits(px, py, w, h) {
  return [Math.round(clamp((px / (w || 1)) * 1000, 0, 1000)), Math.round(clamp((py / (h || 1)) * 1000, 0, 1000))];
}
/** Adds a point unless it is closer than minDist units to the last one (decimation while drawing). */
export function addPoint(pts, x, y, minDist = 4) {
  const n = pts.length;
  if (n >= 2 && Math.hypot(x - pts[n - 2], y - pts[n - 1]) < minDist) return pts;
  return [...pts, x, y];
}
export function pointCount(layers) {
  let n = 0;
  for (const l of layers || []) if (l.type === "draw") for (const s of l.strokes || []) n += (s.pts?.length || 0) / 2;
  return n;
}
export function strokeCount(layers) {
  const d = (layers || []).find((l) => l.type === "draw");
  return d ? d.strokes.length : 0;
}
/** SVG path of a stroke in a 1000 x 1778 box (y scaled by 16/9), smoothed with midpoints. */
export const DRAW_H = 1778;
export function strokePath(pts) {
  const p = [];
  for (let i = 0; i + 1 < pts.length; i += 2) p.push([pts[i], (pts[i + 1] * DRAW_H) / 1000]);
  if (!p.length) return "";
  if (p.length === 1) return `M${p[0][0]} ${p[0][1].toFixed(1)}l0.1 0`;
  let d = `M${p[0][0]} ${p[0][1].toFixed(1)}`;
  for (let i = 1; i < p.length - 1; i += 1) {
    const mx = (p[i][0] + p[i + 1][0]) / 2;
    const my = (p[i][1] + p[i + 1][1]) / 2;
    d += `Q${p[i][0]} ${p[i][1].toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
  }
  const last = p[p.length - 1];
  d += `L${last[0]} ${last[1].toFixed(1)}`;
  return d;
}
/** Stroke width in the 1000-wide box for a brush size given in px of a 360 px wide story. */
export const strokeWidth = (size, brush) => ((clamp(size, BRUSH_SIZE.min, BRUSH_SIZE.max, BRUSH_SIZE.def) * 1000) / 360) * (brush === "marker" ? 1.8 : brush === "eraser" ? 1.6 : 1);

// ---- media edits --------------------------------------------------------------------------------

/** CSS filter for a photo / video: preset scaled by intensity + the five adjustments. */
export function filterCss(media) {
  const m = media || MEDIA_DEFAULT;
  const k = clamp(m.intensity, 0, 100, 100) / 100;
  const parts = [];
  for (const [fn, full, id] of FILTERS[m.filter] || []) {
    const v = id + (full - id) * k;
    parts.push(fn === "hue-rotate" ? `hue-rotate(${round(v, 2)}deg)` : `${fn}(${round(v, 3)})`);
  }
  const a = m.adjust || {};
  if (a.brightness) parts.push(`brightness(${round(1 + a.brightness / 200, 3)})`);
  if (a.contrast) parts.push(`contrast(${round(1 + a.contrast / 200, 3)})`);
  if (a.saturation) parts.push(`saturate(${round(1 + a.saturation / 100, 3)})`);
  if (a.warmth > 0) parts.push(`sepia(${round(a.warmth / 250, 3)})`);
  if (a.warmth < 0) parts.push(`hue-rotate(${round(a.warmth * -0.15, 2)}deg)`);
  return parts.length ? parts.join(" ") : "none";
}

/** Transform of the picture inside the story frame (crop zoom / pan, 90° turns, fine angle, mirror). */
export function mediaTransform(media) {
  const c = media?.crop || MEDIA_DEFAULT.crop;
  const zoom = clamp(c.zoom, 1, 4, 1);
  const parts = [];
  if (c.x || c.y) parts.push(`translate(${round(c.x * 50 * (zoom - 1 || 0), 3)}%, ${round(c.y * 50 * (zoom - 1 || 0), 3)}%)`);
  const deg = (c.rot || 0) + (c.angle || 0);
  if (deg) parts.push(`rotate(${round(deg, 2)}deg)`);
  // A turned picture is drawn a bit bigger so no corner shows (fine angle only; 90° keeps its size).
  const angle = Math.abs(c.angle || 0);
  const cover = angle ? 1 + Math.sin((angle * Math.PI) / 180) * 0.9 : 1;
  const s = round(zoom * cover, 4);
  if (s !== 1 || c.mirror) parts.push(`scale(${c.mirror ? -s : s}, ${s})`);
  return parts.length ? parts.join(" ") : "none";
}

/** Vignette opacity 0..1 (a dark radial overlay). */
export const vignetteOf = (media) => clamp(media?.adjust?.vignette, 0, 100, 0) / 100;

// ---- payload / fallbacks ------------------------------------------------------------------------

export function payloadBytes(body) {
  try {
    return new TextEncoder().encode(JSON.stringify(body || {})).length;
  } catch {
    return JSON.stringify(body || {}).length;
  }
}

/** Old text-story font keys for the first text layer (Kalın / Sade / Daktilo). */
export function legacyFont(font) {
  if (font === "clean") return "plain";
  if (font === "type") return "mono";
  return "bold";
}

/** The text an older app shows for a story made of layers: the first text layer, else a sticker's words. */
export function legacyText(layers) {
  const list = Array.isArray(layers) ? layers : [];
  const tx = list.find((l) => l.type === "text" && String(l.text || "").trim());
  if (tx) return cleanText(tx.text, 250, { multiline: true });
  for (const l of list) {
    if (l.type !== "sticker") continue;
    const s = l.question || l.prompt || l.title || l.text || (l.kind === "mention" && l.name ? `@${l.name}` : "");
    if (s) return cleanText(s, 250);
  }
  return "";
}

/** Poll counts [a, b] -> whole percentages that add up to 100 (0, 0 when nobody voted). */
export function pollPercents(counts) {
  const a = Math.max(0, num(counts?.[0], 0));
  const b = Math.max(0, num(counts?.[1], 0));
  const t = a + b;
  if (!t) return [0, 0];
  const pa = Math.round((a / t) * 100);
  return [pa, 100 - pa];
}

/** Time left until endsAt: { d, h, m, s, done }. */
export function countdownParts(endsAt, now = Date.now()) {
  const end = Date.parse(endsAt || "");
  const left = Number.isFinite(end) ? Math.max(0, end - now) : 0;
  const s = Math.floor(left / 1000);
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60, done: left <= 0 };
}

/** The interactive stickers of a story (those a viewer can answer). */
export function answerable(layers) {
  return (Array.isArray(layers) ? layers : []).filter((l) => l.type === "sticker" && RESPONSE_KINDS.includes(l.kind));
}

// ---- undo / redo --------------------------------------------------------------------------------

export const HISTORY_MAX = 60;
export function createHistory(state) {
  return { past: [], present: state, future: [] };
}
/** New present; equal states (by JSON) are not recorded twice. */
export function record(h, state) {
  if (JSON.stringify(state) === JSON.stringify(h.present)) return h;
  const past = [...h.past, h.present];
  if (past.length > HISTORY_MAX) past.shift();
  return { past, present: state, future: [] };
}
export function undo(h) {
  if (!h.past.length) return h;
  const past = h.past.slice(0, -1);
  return { past, present: h.past[h.past.length - 1], future: [h.present, ...h.future] };
}
export function redo(h) {
  if (!h.future.length) return h;
  const [next, ...future] = h.future;
  return { past: [...h.past, h.present], present: next, future };
}
