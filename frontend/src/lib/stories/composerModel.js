/**
 * Story composer (draft B "Tam ekran"): pure rules. File checks, the meta JSON sent with
 * POST /api/stories, caption geometry (drag / pinch / rotate) and when a draft counts as dirty.
 * Every check answers a stov.err.* key so the window can explain what to do.
 */
import { CAPTION_COLORS, CAPTION_STYLES, TEXT_BGS, TEXT_FONTS, normalizeCaption, normalizeTextPos, isDefaultTextPos, clamp } from "./viewerModel.js";
import { BODY_MAX_BYTES, legacyFont, legacyText, normalizeLayers, normalizeMedia, payloadBytes } from "./layers.js";
import { nextStartIso } from "./voiceInvite.js";

export const MODES = Object.freeze(["media", "text", "streak", "badge", "now"]);
export const PHOTO_MAX_BYTES = 15 * 1024 * 1024;
export const VIDEO_MAX_BYTES = 80 * 1024 * 1024;
export const VIDEO_MAX_SEC = 60;
export const TEXT_MAX = 250;
export const CAPTION_MAX = 120;
export const NOW_FIELD_MAX = 80;

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/heic", "image/heif", "image/avif"];
const VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm", "video/x-m4v"];
const PHOTO_EXT = /\.(jpe?g|png|webp|gif|heic|heif|avif)$/i;
const VIDEO_EXT = /\.(mp4|mov|m4v|webm)$/i;

/**
 * What a picked / dropped / captured file is. HEIC and .mov often come with an empty or
 * octet-stream type (Windows, some Android pickers), so the extension decides then.
 * -> { ok: true, kind: "photo" | "video", mime } | { ok: false, error }
 */
export function classifyFile(file) {
  if (!file) return { ok: false, error: "type" };
  const type = String(file.type || "").toLowerCase().split(";")[0].trim();
  const name = String(file.name || "");
  let kind = null;
  if (PHOTO_TYPES.includes(type)) kind = "photo";
  else if (VIDEO_TYPES.includes(type)) kind = "video";
  else if (!type || type === "application/octet-stream") {
    if (PHOTO_EXT.test(name)) kind = "photo";
    else if (VIDEO_EXT.test(name)) kind = "video";
  }
  if (!kind) return { ok: false, error: "type" };
  const size = Number(file.size) || 0;
  if (size <= 0) return { ok: false, error: "empty" };
  if (kind === "photo" && size > PHOTO_MAX_BYTES) return { ok: false, error: "photoSize" };
  if (kind === "video" && size > VIDEO_MAX_BYTES) return { ok: false, error: "videoSize" };
  return { ok: true, kind, mime: type || (kind === "photo" ? "image/jpeg" : "video/mp4") };
}

/** Video length check once the metadata is known (seconds). Unknown (NaN / Infinity) = let the server decide. */
export function checkVideoDuration(sec) {
  const s = Number(sec);
  if (!Number.isFinite(s) || s <= 0) return { ok: true, unknown: true };
  if (s > VIDEO_MAX_SEC + 0.5) return { ok: false, error: "videoLong" };
  return { ok: true, ms: Math.round(s * 1000) };
}

export const defaultCaption = () => ({
  text: "",
  x: 0.5,
  y: 0.72,
  scale: 1,
  rotation: -2.5,
  style: "label",
  color: CAPTION_COLORS[0].key,
});

/**
 * The meta JSON for the upload. draft = { mode, media, layers, mediaEdit, caption, text, bg, font,
 * textPos, streakPeer, badgeId, now }.
 *
 * Story editor (draft A): `layers` (text, stickers, one drawing; lib/stories/layers.js) go on
 * every kind, `mediaEdit` (filter, adjustments, crop) on a photo / video. A text story is its
 * background + layers; `text` / `font` still carry its first text for older apps. Without layers
 * the body is exactly what it was before the editor (caption, text + pos).
 * -> { ok: true, meta: { kind, body } } | { ok: false, error }
 */
export function buildMeta(draft, { clock = Date.now() } = {}) {
  const d = draft || {};
  // Stickers polish (18 Dec 2026): a voice invite with a time carries its absolute start in this
  // device's time zone, worked out when the story is shared (lib/stories/voiceInvite.js).
  const layers = normalizeLayers(d.layers).map((l) => (l.type === "sticker" && l.kind === "voice" && l.at ? { ...l, startsAt: nextStartIso(l.at, clock) } : l));
  const withLayers = (body) => (layers.length ? { ...body, layers } : body);
  const sized = (meta) => (payloadBytes(meta.body) > BODY_MAX_BYTES ? { ok: false, error: "tooComplex" } : { ok: true, meta });
  switch (d.mode) {
    case "media": {
      if (!d.media || !d.media.kind) return { ok: false, error: "noMedia" };
      const caption = layers.length ? null : normalizeCaption(d.caption);
      const edit = normalizeMedia(d.mediaEdit);
      const body = withLayers(caption ? { caption } : {});
      if (edit) body.media = edit;
      return sized({ kind: d.media.kind, body });
    }
    case "text": {
      const bg = TEXT_BGS.some((b) => b.key === d.bg) ? d.bg : TEXT_BGS[0].key;
      if (layers.length) {
        const text = legacyText(layers);
        if (!text) return { ok: false, error: "noText" };
        const tx = layers.find((l) => l.type === "text");
        return sized({ kind: "text", body: { text, bg, font: legacyFont(tx?.font), align: "center", layers } });
      }
      const text = String(d.text || "").replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
      if (!text) return { ok: false, error: "noText" };
      if (text.length > TEXT_MAX) return { ok: false, error: "textLong" };
      const font = TEXT_FONTS.includes(d.font) ? d.font : "bold";
      // pos only when the text was moved, so an unmoved story sends what it always did.
      const body = { text, bg, font, align: "center" };
      if (d.textPos && !isDefaultTextPos(d.textPos)) body.pos = normalizeTextPos(d.textPos);
      return { ok: true, meta: { kind: "text", body } };
    }
    case "streak": {
      if (!d.streakPeer) return { ok: false, error: "noStreak" };
      return sized({ kind: "streak", body: withLayers({ peerId: String(d.streakPeer) }) });
    }
    case "badge": {
      if (!d.badgeId) return { ok: false, error: "noBadge" };
      return sized({ kind: "badge", body: withLayers({ badgeId: String(d.badgeId) }) });
    }
    case "now": {
      const n = d.now;
      if (!n || !n.title) return { ok: false, error: "nothingLive" };
      const body = {
        type: n.type === "game" ? "game" : "music",
        title: String(n.title).slice(0, NOW_FIELD_MAX),
        subtitle: String(n.subtitle || "").slice(0, NOW_FIELD_MAX),
      };
      if (n.startedAt && Number.isFinite(Date.parse(n.startedAt))) body.startedAt = new Date(Date.parse(n.startedAt)).toISOString();
      return sized({ kind: "now", body: withLayers(body) });
    }
    default:
      return { ok: false, error: "noMedia" };
  }
}

/** Something the person would lose by closing. */
export function isDirty(draft) {
  const d = draft || {};
  if (d.media) return true;
  if (Array.isArray(d.layers) && d.layers.some((l) => l && (l.type !== "text" || String(l.text || "").trim()))) return true;
  if (String(d.text || "").trim()) return true;
  if (String(d.caption?.text || "").trim()) return true;
  return false;
}

/** Live activity -> now card fields, or null when nothing plays (only music / game qualify). */
export function nowFromActivity(act) {
  if (!act || typeof act !== "object") return null;
  const t = String(act.appType || act.type || "").toLowerCase();
  if (t !== "music" && t !== "game") return null;
  const title = String(act.displayName || act.title || act.appName || "").trim();
  if (!title) return null;
  const subtitle = t === "music" ? String(act.details || act.artist || act.state || act.appName || "").trim() : String(act.details || act.state || "").trim();
  return {
    type: t,
    title: title.slice(0, NOW_FIELD_MAX),
    subtitle: subtitle === title ? "" : subtitle.slice(0, NOW_FIELD_MAX),
    startedAt: act.startedAt || null,
  };
}

// ---- caption geometry ----------------------------------------------------------------------

/** Move by a pixel delta on a canvas of w x h. */
export function moveCaption(c, dx, dy, w, h) {
  if (!w || !h) return c;
  return { ...c, x: clamp(c.x + dx / w, 0.05, 0.95), y: clamp(c.y + dy / h, 0.05, 0.95) };
}

/** Two pointers: scale and rotation from the start pair to the current pair. */
export function pinchCaption(start, a0, b0, a1, b1) {
  const d0 = Math.hypot(b0.x - a0.x, b0.y - a0.y) || 1;
  const d1 = Math.hypot(b1.x - a1.x, b1.y - a1.y) || 1;
  const r0 = Math.atan2(b0.y - a0.y, b0.x - a0.x);
  const r1 = Math.atan2(b1.y - a1.y, b1.x - a1.x);
  let rot = start.rotation + ((r1 - r0) * 180) / Math.PI;
  rot = ((((rot + 180) % 360) + 360) % 360) - 180;
  return { ...start, scale: clamp(start.scale * (d1 / d0), 0.5, 3), rotation: Math.round(rot * 10) / 10 };
}

/**
 * The corner handle (desktop): drag from the caption centre cx, cy.
 * The distance changes the scale, the angle changes the rotation.
 */
export function handleCaption(start, cx, cy, p0, p1) {
  return pinchCaption(start, { x: cx, y: cy }, p0, { x: cx, y: cy }, p1);
}

/** Wheel / keyboard nudges on the selected caption. */
export function nudgeCaption(c, { scale = 0, rotate = 0, dx = 0, dy = 0 } = {}) {
  let rot = c.rotation + rotate;
  rot = ((((rot + 180) % 360) + 360) % 360) - 180;
  return {
    ...c,
    scale: clamp(Math.round((c.scale + scale) * 100) / 100, 0.5, 3),
    rotation: Math.round(rot * 10) / 10,
    x: clamp(c.x + dx, 0.05, 0.95),
    y: clamp(c.y + dy, 0.05, 0.95),
  };
}

export { CAPTION_COLORS, CAPTION_STYLES, TEXT_BGS, TEXT_FONTS };

/** Recorder mime: mp4 where it records (Safari, Chrome 126+), else webm. */
export function recorderMime(isTypeSupported) {
  const test = typeof isTypeSupported === "function" ? isTypeSupported : () => false;
  const list = [
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/mp4",
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ];
  for (const m of list) {
    try {
      if (test(m)) return m;
    } catch {
      /* next */
    }
  }
  return "";
}

/** iPhone, iPad (also with the desktop "Macintosh" UA) and Android: the camera sensor is rotated by the engine. */
export function isMobileCamera(nav = typeof navigator !== "undefined" ? navigator : null) {
  const ua = String(nav?.userAgent || "");
  if (/iPhone|iPad|iPod|Android/i.test(ua)) return true;
  return /Macintosh/i.test(ua) && Number(nav?.maxTouchPoints || 0) > 1;
}

/**
 * Video constraints of the story camera. Phones ask in SENSOR orientation (landscape numbers):
 * the engine picks the full 1920 x 1080 camera format and turns the frame upright by itself.
 * Portrait numbers (1080 x 1920, aspectRatio 9 / 16) made iOS WebKit cut a portrait piece out of
 * the landscape sensor, or hand it over unrotated, and the 9:16 canvas then covered it: both
 * cameras looked about three times zoomed in (owner report, Dec 2026). A webcam is landscape and
 * is never turned, so desktops keep the 9:16 cut.
 */
export function storyCameraConstraints(facing, { mobile = isMobileCamera() } = {}) {
  const facingMode = { ideal: facing === "environment" ? "environment" : "user" };
  if (mobile) return { facingMode, width: { ideal: 1920 }, height: { ideal: 1080 } };
  return { facingMode, width: { ideal: 1080 }, height: { ideal: 1920 }, aspectRatio: { ideal: 9 / 16 } };
}

/** The zoom to apply so the picture starts at 1x, or null (no zoom control, already 1x or wider). */
export function cameraZoomReset(caps, settings) {
  const z = caps && caps.zoom;
  const now = Number(settings && settings.zoom);
  if (!z || !Number.isFinite(now) || now <= 1) return null;
  const min = Number.isFinite(Number(z.min)) ? Number(z.min) : 1;
  const target = Math.max(1, min);
  return now > target ? target : null;
}
