/**
 * Story viewer (draft B "Tam ekran", docs/design/in-app-stories/): pure rules. No DOM, no React.
 * The sequence of people, where a person starts, next / previous, tap zones, timing, reaction
 * keys, the text story backgrounds and the caption palette. The viewer and the composer read the
 * same palettes so a story looks the same while it is made and while it is watched.
 */
import * as storyModel from "./model.js";

/** Quick reactions (draft kit.js K.REACTS + ThumbsUp). key = lower-case Phosphor name. */
export const REACTIONS = Object.freeze([
  { key: "heart", icon: "Heart", color: "#FF4D6A" },
  { key: "fire", icon: "Fire", color: "#FF8A2A" },
  { key: "handsclapping", icon: "HandsClapping", color: "#FFC94D" },
  { key: "smileywink", icon: "SmileyWink", color: "#FFD15C" },
  { key: "sparkle", icon: "Sparkle", color: "#A3B6FF" },
  { key: "thumbsup", icon: "ThumbsUp", color: "#6FA0FF" },
]);
export const REACTION_KEYS = Object.freeze(REACTIONS.map((r) => r.key));
export const reactionOf = (key) => REACTIONS.find((r) => r.key === String(key || "").toLowerCase()) || null;

/** Text story backgrounds (drafts.js COLORS, in order; server keys). The first one is the default. */
export const TEXT_BGS = Object.freeze([
  { key: "aurora", css: "linear-gradient(160deg, #5B3FD9 0%, #587AF5 55%, #2FB8D9 100%)" },
  { key: "sunset", css: "linear-gradient(160deg, #ff5c8a, #ff9a6b)" },
  { key: "mint", css: "linear-gradient(160deg, #0f9b8e, #3fd1a0)" },
  { key: "night", css: "linear-gradient(160deg, #1b1d29, #3a3f5c)" },
  { key: "amber", css: "linear-gradient(160deg, #ffb443, #ff6a3d)" },
  { key: "violet", css: "linear-gradient(160deg, #7c5cff, #c05cff)" },
]);
/** bg key, or the index 0-5 the server also accepts. */
export const textBg = (key) => (Number.isInteger(key) && TEXT_BGS[key]) || TEXT_BGS.find((b) => b.key === key) || TEXT_BGS[0];

/** Text story fonts (Kalın / Sade / Daktilo). */
export const TEXT_FONTS = Object.freeze(["bold", "plain", "mono"]);
export const textFont = (key) => (TEXT_FONTS.includes(key) ? key : "bold");

/** Caption colours (draft composer "Renk"), server keys. */
export const CAPTION_COLORS = Object.freeze([
  { key: "white", hex: "#ffffff" },
  { key: "ink", hex: "#141826" },
  { key: "blue", hex: "#587af5" },
  { key: "pink", hex: "#ff5c8a" },
  { key: "amber", hex: "#ffb443" },
  { key: "green", hex: "#30d158" },
]);
/** Colour key or hex -> { key, hex }; anything else = white (as the server does). */
export function captionColor(v) {
  const s = String(v || "").toLowerCase();
  return CAPTION_COLORS.find((c) => c.key === s || c.hex === s || (s.length === 4 && c.hex === `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`)) || CAPTION_COLORS[0];
}
/** Etiket (solid label), Sade (dark glass), Vurgulu (coloured text, no box). */
export const CAPTION_STYLES = Object.freeze(["label", "plain", "accent"]);

/** Ink that reads on a caption label of this colour (WCAG luminance, dark ink on light colours). */
export function inkOn(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(captionColor(hex).hex || hex || ""));
  if (!m) return "#141826";
  const n = parseInt(m[1], 16);
  const lin = (c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  const contrastWhite = 1.05 / (L + 0.05);
  const contrastInk = (L + 0.05) / 0.0623;
  return contrastInk >= contrastWhite ? "#141826" : "#ffffff";
}

export const clamp = (v, a, b) => Math.min(b, Math.max(a, Number.isFinite(Number(v)) ? Number(v) : a));

/** Caption with every field inside the server's limits (spec: x, y 0..1, scale 0.5..3, rotation -180..180). */
export function normalizeCaption(c) {
  if (!c || typeof c !== "object") return null;
  const text = String(c.text || "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (!text) return null;
  let rot = Number(c.rotation) || 0;
  rot = ((((rot + 180) % 360) + 360) % 360) - 180;
  return {
    text,
    x: clamp(c.x ?? 0.5, 0, 1),
    y: clamp(c.y ?? 0.5, 0, 1),
    scale: clamp(c.scale ?? 1, 0.5, 3),
    rotation: Math.round(rot * 10) / 10,
    style: CAPTION_STYLES.includes(c.style) ? c.style : "label",
    color: captionColor(c.color).key,
  };
}

/**
 * Where the text of a text story sits: centre x, y (0..1 of the story), scale 0.5..3,
 * rotation -180..180 (same limits as the caption). Stories made before the text could move
 * have no position: they read as the centre, exactly as they were drawn then.
 */
export const TEXT_POS_DEFAULT = Object.freeze({ x: 0.5, y: 0.5, scale: 1, rotation: 0 });
const numOr = (v, d) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? d : Number(v));
export function normalizeTextPos(p) {
  if (!p || typeof p !== "object") return { ...TEXT_POS_DEFAULT };
  let rot = numOr(p.rotation, 0);
  rot = ((((rot + 180) % 360) + 360) % 360) - 180;
  return {
    x: Math.round(clamp(numOr(p.x, 0.5), 0, 1) * 10000) / 10000,
    y: Math.round(clamp(numOr(p.y, 0.5), 0, 1) * 10000) / 10000,
    scale: Math.round(clamp(numOr(p.scale, 1), 0.5, 3) * 100) / 100,
    rotation: Math.round(rot * 10) / 10,
  };
}
/** True when the text sits where an old story would (nothing to send). */
export function isDefaultTextPos(p) {
  const n = normalizeTextPos(p);
  return n.x === 0.5 && n.y === 0.5 && n.scale === 1 && n.rotation === 0;
}

// ---- timing ------------------------------------------------------------------------------

const FALLBACK_MS = { photo: 5000, text: 5000, streak: 6000, badge: 6000, now: 6000 };
export const VIDEO_MAX_MS = 60000;

/** How long a story shows. model.js decides when it says; video = its real length, capped. */
export function durationOf(story, { videoMs = null } = {}) {
  if (story?.kind === "video") {
    const real = Number(videoMs) > 0 ? Number(videoMs) : Number(story?.durationMs) || 0;
    if (real > 0) return Math.min(VIDEO_MAX_MS, real);
  }
  const fromModel = typeof storyModel.storyDurationMs === "function" ? Number(storyModel.storyDurationMs(story)) : NaN;
  if (Number.isFinite(fromModel) && fromModel > 0) return fromModel;
  return FALLBACK_MS[story?.kind] || 5000;
}

/** "0:07" */
export function fmtClock(ms) {
  const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Age of a story for "3 sa" / "12 dk": { unit: "now" | "m" | "h", n }. */
export function ageOf(iso, now = Date.now()) {
  const t = Date.parse(iso || "");
  if (!Number.isFinite(t)) return { unit: "now", n: 0 };
  const min = Math.floor(Math.max(0, now - t) / 60000);
  if (min < 1) return { unit: "now", n: 0 };
  if (min < 60) return { unit: "m", n: min };
  return { unit: "h", n: Math.min(24, Math.floor(min / 60)) };
}

// ---- sequence ----------------------------------------------------------------------------

const idOf = (v) => (v == null ? "" : String(v));
const liveStories = (list, now) =>
  (Array.isArray(list) ? list : []).filter((s) => s && s.id && (!s.expiresAt || Date.parse(s.expiresAt) > now));

/**
 * The people the viewer walks through. Own stories open alone (Instagram); a friend opens
 * the feed order (unseen first, seen, muted last, as the server sent it) from that person on,
 * with the people before them reachable backwards.
 * Returns { groups: [{ user, own, stories }], g } or null when the person has nothing to show.
 */
export function buildSequence(feed, meId, userId, { now = Date.now(), extra = null } = {}) {
  const me = idOf(meId);
  const want = idOf(userId);
  if (want && want === me) {
    const stories = liveStories(feed?.me?.stories, now);
    if (!stories.length) return null;
    return { groups: [{ user: feed?.me?.user || { id: me }, own: true, stories }], g: 0 };
  }
  const groups = (Array.isArray(feed?.people) ? feed.people : [])
    .map((p) => ({ user: p?.user || {}, own: false, muted: Boolean(p?.muted), stories: liveStories(p?.stories, now) }))
    .filter((p) => p.stories.length && idOf(p.user.id) && idOf(p.user.id) !== me);
  let g = groups.findIndex((p) => idOf(p.user.id) === want);
  if (g < 0 && extra && Array.isArray(extra.stories)) {
    const stories = liveStories(extra.stories, now);
    if (!stories.length) return null;
    return { groups: [{ user: extra.user || { id: want }, own: false, stories }], g: 0 };
  }
  if (g < 0) {
    if (want || !groups.length) return null;
    g = 0;
  }
  return { groups, g };
}

/** Where a person starts: the asked story, else the first one not seen, else the first. */
export function startIndex(stories, storyId = null) {
  const list = Array.isArray(stories) ? stories : [];
  if (storyId) {
    const i = list.findIndex((s) => idOf(s.id) === idOf(storyId));
    if (i >= 0) return i;
  }
  const unseen = list.findIndex((s) => !s.seen);
  return unseen >= 0 ? unseen : 0;
}

/**
 * One step. pos = { g, s }. dir = +1 / -1. Returns the next { g, s }, or
 * { end: true } after the last story, or { restart: true } before the first.
 */
export function step(groups, pos, dir) {
  const grp = groups?.[pos?.g];
  if (!grp) return { end: true };
  if (dir > 0) {
    if (pos.s + 1 < grp.stories.length) return { g: pos.g, s: pos.s + 1 };
    for (let g = pos.g + 1; g < groups.length; g += 1) {
      if (groups[g]?.stories?.length) return { g, s: startIndex(groups[g].stories) };
    }
    return { end: true };
  }
  if (pos.s > 0) return { g: pos.g, s: pos.s - 1 };
  for (let g = pos.g - 1; g >= 0; g -= 1) {
    if (groups[g]?.stories?.length) return { g, s: 0 };
  }
  return { restart: true };
}

/** Jump to another person (neighbour card, horizontal swipe). */
export function jumpPerson(groups, pos, dir) {
  const g = (pos?.g ?? 0) + (dir > 0 ? 1 : -1);
  if (g < 0) return { restart: true };
  if (g >= (groups?.length || 0)) return { end: true };
  return { g, s: startIndex(groups[g].stories) };
}

/** The next story to warm up (next in line), or null. */
export function upcoming(groups, pos) {
  const n = step(groups, pos, 1);
  return n.end ? null : groups[n.g]?.stories?.[n.s] || null;
}

/**
 * The progress bars of a person's stories while story s plays: the ones before are full, the
 * ones after are empty, the one on screen starts empty (its clock fills it). Instagram. The
 * viewer paints these on every move, so a bar left half full by a skip or a step back never
 * stays that way (inline transforms beat the .done class).
 */
export function barFills(n, s) {
  const out = [];
  for (let i = 0; i < Math.max(0, Number(n) || 0); i += 1) out.push(i < s ? 1 : 0);
  return out;
}

/**
 * The stories worth loading ahead (sticker answers, pictures): the one on screen, the next and
 * the previous in line, and where a swipe to the next / previous person lands. No duplicates.
 */
export function nearby(groups, pos) {
  const out = [];
  const seen = new Set();
  const add = (p) => {
    if (!p || p.end || p.restart) return;
    const st = groups?.[p.g]?.stories?.[p.s];
    if (!st || seen.has(String(st.id))) return;
    seen.add(String(st.id));
    out.push(st);
  };
  add(pos);
  add(step(groups, pos, 1));
  add(step(groups, pos, -1));
  add(jumpPerson(groups, pos, 1));
  add(jumpPerson(groups, pos, -1));
  return out;
}

/** Tap zones: the left third goes back, the rest goes forward (Instagram). */
export function tapZone(x, width) {
  const w = Number(width) || 0;
  if (w <= 0) return "next";
  return Number(x) < w * 0.3 ? "prev" : "next";
}

/**
 * Gesture on the story after the pointer is lifted. dx / dy = travel, ms = held for.
 * "hold" (paused only), "close" (swipe down), "sheet" (swipe up), "person-next" / "person-prev"
 * (horizontal swipe), "tap".
 */
export const HOLD_MS = 220;
export function gestureOf({ dx = 0, dy = 0, ms = 0, touch = false } = {}) {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (touch && ay > 80 && ay > ax * 1.2) return dy > 0 ? "close" : "sheet";
  if (touch && ax > 60 && ax > ay * 1.2) return dx < 0 ? "person-next" : "person-prev";
  if (ax > 12 || ay > 12) return "none";
  if (ms >= HOLD_MS) return "hold";
  return "tap";
}

/** Rows of the viewers sheet for a tab: "all" | "reactions" | "replies". Newest first. */
export function viewerRows(list, tab = "all") {
  const rows = (Array.isArray(list) ? list : []).filter((r) => r && r.user && r.user.id);
  const sorted = rows.slice().sort((a, b) => (Date.parse(b.viewedAt || "") || 0) - (Date.parse(a.viewedAt || "") || 0));
  if (tab === "reactions") return sorted.filter((r) => reactionOf(r.reaction));
  if (tab === "replies") return sorted.filter((r) => r.replied);
  return sorted;
}

/** Up to three faces for the "Görenler" bar: the newest viewers. */
export function faceRow(list, n = 3) {
  return viewerRows(list).slice(0, n).map((r) => r.user);
}

/** Story kind -> label key (stov.kind.*). Now = music / game. */
export function kindKey(story) {
  if (story?.kind === "now") return story?.body?.type === "game" ? "game" : "music";
  return ["photo", "video", "text", "streak", "badge"].includes(story?.kind) ? story.kind : "photo";
}
