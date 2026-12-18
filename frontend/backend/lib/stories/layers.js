"use strict";

/**
 * Story editor, draft A "Sağ ray" (docs/design/story-editor/BUILD_SPEC_A.md): server rules for
 * the layers on a story (text, stickers, one drawing), the photo / video edits and the answers to
 * interactive stickers. Pure (no I/O); the client copy is frontend/src/lib/stories/layers.js with
 * the same limits (src/lib/stories/layers.selftest.mjs checks both give the same result).
 */

const MAX_LAYERS = 20;
const TEXT_MAX = 120;
const SIZE_MIN = 3;
const SIZE_MAX = 16;
const SIZE_DEFAULT = 7;
const SCALE_MIN = 0.3;
const SCALE_MAX = 4;
const MAX_STROKES = 80;
const MAX_POINTS = 4000;
const BODY_MAX_BYTES = 48000;
const ANSWER_MAX = 200;
const COUNTDOWN_MAX_MS = 30 * 24 * 3600000;
// Voice invite (draft A look + C behaviour): startsAt = the absolute start the composer worked out
// from "at" in the author's time zone. Kept when it is at most 2 h back (the invite is live) and
// at most 25 h ahead of the request.
const VOICE_BACK_MS = 2 * 3600000;
const VOICE_AHEAD_MS = 25 * 3600000;

const FONTS = Object.freeze(["bold", "clean", "type", "serif", "neon", "round"]);
const TEXT_BACKS = Object.freeze(["none", "solid", "soft"]);
const ALIGNS = Object.freeze(["left", "center", "right"]);
const STICKER_STYLES = Object.freeze(["color", "white", "dark"]);
const STICKER_KINDS = Object.freeze(["mention", "question", "poll", "slider", "countdown", "voice", "now", "streak", "badge", "clock", "date", "word", "deco"]);
const RESPONSE_KINDS = Object.freeze(["poll", "slider", "question", "voice"]);
const STYLED_KINDS = Object.freeze(["mention", "question", "poll", "slider", "countdown", "clock", "date"]);
const DECO_COLORS = Object.freeze({
  heart: "#FF4D6A",
  star: "#FFC94D",
  sparkle: "#A3B6FF",
  fire: "#FF8A2A",
  lightning: "#FFD75A",
  gamecontroller: "#30D158",
  musicnotes: "#FF9CCC",
  moon: "#B9A3FF",
  handsclapping: "#FFC94D",
  crown: "#FFD36B",
  thumbsup: "#6FA0FF",
  smiley: "#FFD15C",
});
const DECO_KEYS = Object.freeze(Object.keys(DECO_COLORS));
const SLIDER_ICONS = Object.freeze(["fire", "heart", "star", "sparkle", "smiley", "lightning"]);
const WORD_COLORS = Object.freeze(["#FFD75A", "#7CE0FF", "#FF9AC8", "#A7F3A0", "#FFFFFF"]);
const BRUSHES = Object.freeze(["pen", "marker", "neon", "eraser"]);
const BRUSH = Object.freeze({ min: 2, max: 40, def: 12 });
const FILTER_KEYS = Object.freeze(["normal", "sunset", "cool", "warm", "bw", "fade", "vivid"]);

const ID_RE = /^[a-z0-9]{1,16}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BADGE_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁦-⁩]/g;

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
function num(v, d) {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return isNum(n) ? n : d;
}
function clamp(v, lo, hi, d = lo) {
  return Math.min(hi, Math.max(lo, num(v, d)));
}
function round(v, digits = 4) {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}
function wrapAngle(deg) {
  let r = num(deg, 0);
  r = ((((r + 180) % 360) + 360) % 360) - 180;
  return Math.round(r * 10) / 10;
}
function cleanText(v, max, { multiline = false } = {}) {
  if (typeof v !== "string") return "";
  let s = v.replace(/\r\n?/g, "\n").replace(CONTROL_RE, "");
  s = multiline ? s.replace(/\n{3,}/g, "\n\n") : s.replace(/\s*\n\s*/g, " ");
  s = s.replace(/^\s+|\s+$/g, "");
  const chars = Array.from(s);
  return chars.length > max ? chars.slice(0, max).join("").trim() : s;
}
function normHex(v) {
  const s = String(v || "").trim();
  let m = /^#?([0-9a-f]{6})$/i.exec(s);
  if (m) return `#${m[1].toUpperCase()}`;
  m = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(s);
  if (m) return `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`.toUpperCase();
  return null;
}

function place(raw) {
  return {
    x: round(clamp(raw.x, 0, 1, 0.5)),
    y: round(clamp(raw.y, 0, 1, 0.5)),
    scale: round(clamp(raw.scale, SCALE_MIN, SCALE_MAX, 1), 3),
    rotation: wrapAngle(raw.rotation),
  };
}

/**
 * Sticker fields. `now` = the request time (countdown end must be ahead and within 30 days).
 * Snapshot kinds (now, streak, badge, mention) keep only the request here; the service checks
 * and fills them in.
 */
function normSticker(raw, now) {
  const kind = String(raw.kind || "");
  if (!STICKER_KINDS.includes(kind)) return null;
  const out = { kind };
  if (STYLED_KINDS.includes(kind)) out.style = STICKER_STYLES.includes(raw.style) ? raw.style : "color";
  switch (kind) {
    case "mention":
      if (!UUID_RE.test(String(raw.userId || ""))) return null;
      out.userId = String(raw.userId).toLowerCase();
      out.name = cleanText(raw.name, 40) || "";
      break;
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
      if (now != null && (t <= now || t > now + COUNTDOWN_MAX_MS)) return null;
      out.endsAt = new Date(t).toISOString();
      break;
    }
    case "voice": {
      out.title = cleanText(raw.title, 40);
      out.at = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(raw.at || "")) ? String(raw.at) : "";
      const s = Date.parse(raw.startsAt || "");
      if (out.at && Number.isFinite(s) && (now == null || (s >= now - VOICE_BACK_MS && s <= now + VOICE_AHEAD_MS))) out.startsAt = new Date(s).toISOString();
      break;
    }
    case "now":
      out.act = raw.act === "game" ? "game" : "music"; // not `type`: that is the layer's own type
      out.title = cleanText(raw.title, 80);
      out.subtitle = cleanText(raw.subtitle, 80);
      break;
    case "streak":
      if (!UUID_RE.test(String(raw.peerId || ""))) return null;
      out.peerId = String(raw.peerId).toLowerCase();
      break;
    case "badge":
      if (!BADGE_RE.test(String(raw.badgeId || ""))) return null;
      out.badgeId = String(raw.badgeId);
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
      out.color = normHex(raw.color) || DECO_COLORS[out.icon];
      break;
    default:
      return null;
  }
  return out;
}

function normPoints(pts, cap) {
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
    const pts = normPoints(s.pts, budget);
    if (pts.length < 2) continue;
    budget -= pts.length / 2;
    out.push({
      brush: BRUSHES.includes(s.brush) ? s.brush : "pen",
      color: normHex(s.color) || "#FFFFFF",
      size: Math.round(clamp(s.size, BRUSH.min, BRUSH.max, BRUSH.def)),
      pts,
    });
  }
  return out;
}

function normalizeLayer(raw, { now = null, idx = 0 } = {}) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const id = ID_RE.test(String(raw.id || "")) ? String(raw.id) : `l${idx}`;
  if (raw.type === "text") {
    const text = cleanText(raw.text, TEXT_MAX, { multiline: true });
    if (!text) return null;
    return {
      id,
      type: "text",
      ...place(raw),
      text,
      font: FONTS.includes(raw.font) ? raw.font : "bold",
      color: normHex(raw.color) || "#FFFFFF",
      bg: TEXT_BACKS.includes(raw.bg) ? raw.bg : "none",
      align: ALIGNS.includes(raw.align) ? raw.align : "center",
      size: round(clamp(raw.size, SIZE_MIN, SIZE_MAX, SIZE_DEFAULT), 2),
    };
  }
  if (raw.type === "sticker") {
    const s = normSticker(raw, now);
    if (!s) return null;
    return { id, type: "sticker", ...place(raw), ...s };
  }
  if (raw.type === "draw") {
    const strokes = normStrokes(raw.strokes);
    if (!strokes.length) return null;
    return { id, type: "draw", x: 0.5, y: 0.5, scale: 1, rotation: 0, strokes };
  }
  return null;
}

/** Ordered, unique ids, at most 20, at most one drawing. */
function normalizeLayers(list, opts = {}) {
  const out = [];
  const ids = new Set();
  let draw = false;
  let i = 0;
  for (const raw of Array.isArray(list) ? list : []) {
    if (out.length >= MAX_LAYERS) break;
    const l = normalizeLayer(raw, { ...opts, idx: i });
    i += 1;
    if (!l) continue;
    if (l.type === "draw") {
      if (draw) continue;
      draw = true;
    }
    let id = l.id;
    let n = 0;
    while (ids.has(id)) id = `${l.id.slice(0, 13)}d${(n += 1)}`;
    l.id = id;
    ids.add(id);
    out.push(l);
  }
  return out;
}

function normalizeMedia(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const a = raw.adjust && typeof raw.adjust === "object" ? raw.adjust : {};
  const c = raw.crop && typeof raw.crop === "object" ? raw.crop : {};
  const rot = Math.round(num(c.rot, 0) / 90) * 90;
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
    bg: raw.bg === "blur" ? "blur" : normHex(raw.bg) || "blur",
  };
  const plain =
    m.filter === "normal" &&
    m.fit === "fill" &&
    m.bg === "blur" &&
    Object.values(m.adjust).every((v) => v === 0) &&
    m.crop.zoom === 1 &&
    !m.crop.x &&
    !m.crop.y &&
    !m.crop.rot &&
    !m.crop.angle &&
    !m.crop.mirror;
  return plain ? null : m;
}

/** Old font keys of a text story for the first text layer (Kalın / Sade / Daktilo). */
function legacyFont(font) {
  if (font === "clean") return "plain";
  if (font === "type") return "mono";
  return "bold";
}

/** What an older app shows: the first text layer, else a sticker's words. */
function legacyText(layers) {
  const list = Array.isArray(layers) ? layers : [];
  const tx = list.find((l) => l.type === "text" && l.text);
  if (tx) return cleanText(tx.text, 250, { multiline: true });
  for (const l of list) {
    if (l.type !== "sticker") continue;
    const s = l.question || l.prompt || l.title || l.text || (l.kind === "mention" && l.name ? `@${l.name}` : "");
    if (s) return cleanText(s, 250);
  }
  return "";
}

const CAPTION_KEYS = Object.freeze({ "#FFFFFF": "white", "#141826": "ink", "#587AF5": "blue", "#FF5C8A": "pink", "#FF4FA3": "pink", "#FFB443": "amber", "#30D158": "green" });

/** A caption for older apps from the first text layer of a photo / video story (null when none). */
function legacyCaption(layers) {
  const tx = (Array.isArray(layers) ? layers : []).find((l) => l.type === "text" && l.text);
  if (!tx) return null;
  const text = cleanText(tx.text, 120);
  if (!text) return null;
  const solid = tx.bg === "solid";
  const color = solid ? CAPTION_KEYS[solidBox(tx.color)] : CAPTION_KEYS[tx.color];
  return {
    text,
    x: tx.x,
    y: tx.y,
    scale: round(clamp(tx.scale * (tx.size / SIZE_DEFAULT), 0.5, 3, 1), 4),
    rotation: round(clamp(tx.rotation, -180, 180, 0), 2),
    style: solid ? "label" : tx.bg === "soft" ? "plain" : "accent",
    color: color || "white",
  };
}

/** Luminance test: dark ink reads on this colour (WCAG). */
function isLight(hex) {
  const h = normHex(hex) || "#FFFFFF";
  const n = parseInt(h.slice(1), 16);
  const lin = (c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return (L + 0.05) / 0.0623 >= 1.05 / (L + 0.05);
}

/** The box of a "Dolu" text: dark under light text, white under dark text. */
function solidBox(color) {
  return isLight(color) ? "#141826" : "#FFFFFF";
}

function bytesOf(v) {
  return Buffer.byteLength(JSON.stringify(v || {}), "utf8");
}

/**
 * A viewer's answer to an interactive sticker -> { ok, row } (columns of story_sticker_responses
 * besides the keys) | { ok: false, code }.
 */
function normalizeAnswer(sticker, input) {
  const b = input && typeof input === "object" ? input : {};
  if (!sticker || sticker.type !== "sticker" || !RESPONSE_KINDS.includes(sticker.kind)) return { ok: false, code: "bad_sticker" };
  switch (sticker.kind) {
    case "poll": {
      const c = num(b.choice, NaN);
      if (c !== 0 && c !== 1) return { ok: false, code: "bad_answer" };
      return { ok: true, row: { kind: "poll", choice: c, value: null, text: null } };
    }
    case "slider": {
      const v = num(b.value, NaN);
      if (!isNum(v)) return { ok: false, code: "bad_answer" };
      return { ok: true, row: { kind: "slider", choice: null, value: Math.round(clamp(v, 0, 100)), text: null } };
    }
    case "question": {
      const t = cleanText(b.text, ANSWER_MAX, { multiline: true });
      if (!t) return { ok: false, code: "bad_answer" };
      return { ok: true, row: { kind: "question", choice: null, value: null, text: t } };
    }
    case "voice":
      if (b.join !== true) return { ok: false, code: "bad_answer" };
      return { ok: true, row: { kind: "voice", choice: null, value: null, text: null } };
    default:
      return { ok: false, code: "bad_sticker" };
  }
}

/**
 * Totals per sticker from response rows. Viewer = totals of polls (only after their own vote),
 * sliders (average) and joins, plus their own answers; owner = totals and every answer with the
 * person. users = Map(id -> public user).
 */
function summarize(layers, rows, { viewerId = null, owner = false, users = new Map(), publicUser = (u) => u } = {}) {
  const out = {};
  const stickers = (Array.isArray(layers) ? layers : []).filter((l) => l.type === "sticker" && RESPONSE_KINDS.includes(l.kind));
  for (const s of stickers) {
    const mine = (rows || []).filter((r) => r.sticker_id === s.id);
    const me = viewerId ? mine.find((r) => String(r.user_id) === String(viewerId)) || null : null;
    const entry = { kind: s.kind, total: mine.length };
    if (s.kind === "poll") {
      const counts = [0, 0];
      for (const r of mine) if (r.choice === 0 || r.choice === 1) counts[r.choice] += 1;
      if (owner || me) entry.counts = counts;
      if (me) entry.mine = me.choice;
    } else if (s.kind === "slider") {
      const vals = mine.map((r) => Number(r.value)).filter(isNum);
      if (owner || me) entry.average = vals.length ? Math.round(vals.reduce((a, v) => a + v, 0) / vals.length) : null;
      if (me) entry.mine = me.value;
    } else if (s.kind === "question") {
      if (me) entry.mine = me.text;
      if (!owner) delete entry.total; // how many asked stays with the owner
    } else if (s.kind === "voice") {
      if (me) entry.mine = true;
    }
    if (owner) {
      entry.people = mine
        .map((r) => ({
          user: publicUser(users.get(String(r.user_id))),
          at: r.updated_at || r.created_at || null,
          ...(s.kind === "poll" ? { choice: r.choice } : {}),
          ...(s.kind === "slider" ? { value: r.value } : {}),
          ...(s.kind === "question" ? { text: r.text } : {}),
        }))
        .filter((p) => p.user)
        .sort((a, b) => (Date.parse(b.at || "") || 0) - (Date.parse(a.at || "") || 0));
    }
    out[s.id] = entry;
  }
  return out;
}

module.exports = {
  MAX_LAYERS,
  TEXT_MAX,
  MAX_STROKES,
  MAX_POINTS,
  BODY_MAX_BYTES,
  ANSWER_MAX,
  COUNTDOWN_MAX_MS,
  VOICE_BACK_MS,
  VOICE_AHEAD_MS,
  FONTS,
  TEXT_BACKS,
  ALIGNS,
  STICKER_KINDS,
  RESPONSE_KINDS,
  STYLED_KINDS,
  DECO_KEYS,
  SLIDER_ICONS,
  BRUSHES,
  FILTER_KEYS,
  cleanText,
  normHex,
  wrapAngle,
  normalizeLayer,
  normalizeLayers,
  normalizeMedia,
  legacyFont,
  legacyText,
  legacyCaption,
  solidBox,
  bytesOf,
  normalizeAnswer,
  summarize,
};
