"use strict";

/**
 * In-app stories (draft B "Tam ekran", docs/design/in-app-stories/BUILD_SPEC.md): pure rules.
 * No I/O here; tested by model.selftest.cjs.
 *
 *  - kinds, limits, the 24 hour life of a story
 *  - body validation / normalisation per kind (unknown keys dropped)
 *  - who may see a story (owner, or an accepted friend who is not blocked either way and not on
 *    the owner's hide_from list)
 *  - feed ordering (unseen first, latest first; then seen; muted last)
 *  - the Story JSON the API answers, the short label of a reply card
 *  - settings normalisation
 */

const L = require("./layers");

const HOUR_MS = 3600000;
const DAY_MS = 24 * HOUR_MS;
const TTL_MS = DAY_MS;

const KINDS = Object.freeze(["photo", "video", "text", "streak", "badge", "now"]);
const MEDIA_KINDS = Object.freeze(["photo", "video"]);

// Quick reactions of the draft (kit.js K.REACTS plus ThumbsUp): Phosphor icon names, lower case.
const REACTIONS = Object.freeze(["heart", "fire", "handsclapping", "smileywink", "sparkle", "thumbsup"]);

// Text story backgrounds, in the draft's order (drafts.js COLORS). A client may send the key
// or its index (0..5).
const TEXT_BGS = Object.freeze(["aurora", "sunset", "mint", "night", "amber", "violet"]);
// Yazi tipi: Kalin / Sade / Daktilo.
const TEXT_FONTS = Object.freeze(["bold", "plain", "mono"]);
// Caption style: Etiket / Sade / Vurgulu.
const CAPTION_STYLES = Object.freeze(["label", "plain", "accent"]);
// Caption colours of the draft palette; a client may send the key or the hex value.
const CAPTION_COLORS = Object.freeze({
  white: "#ffffff",
  ink: "#141826",
  blue: "#587af5",
  pink: "#ff5c8a",
  amber: "#ffb443",
  green: "#30d158",
});

const LIMITS = Object.freeze({
  maxActive: 20, // active stories per person
  maxPerDay: 40, // creates per rolling 24 hours
  photoBytes: 15 * 1024 * 1024,
  videoBytes: 80 * 1024 * 1024,
  videoMs: 60000,
  photoLongSide: 1920,
  videoLongSide: 1280,
  thumbSide: 360,
  hideFromMax: 200,
  replyMax: 1000,
  captionMax: 120,
  textMax: 250,
  nowMax: 80,
  labelMax: 60,
});

const PHOTO_MIMES = Object.freeze(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);
const VIDEO_MIMES = Object.freeze(["video/mp4", "video/quicktime", "video/x-m4v", "video/webm"]);

const NEW_NOTICE_GAP_MS = 6 * HOUR_MS; // "new story" notice: once per friend per 6 hours
const SIGNED_URL_TTL_S = 3600; // media links in the Story JSON
const FEED_TTL_MS = 15000; // per-user feed cache

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BADGE_ID_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁦-⁩]/g;

function isUuid(v) {
  return typeof v === "string" && UUID_RE.test(v);
}

function num(v, fallback) {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : fallback;
}

function clamp(v, lo, hi, fallback) {
  const n = num(v, fallback);
  return Math.min(hi, Math.max(lo, n));
}

function round(v, digits = 4) {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

/** Plain text: control / bidi characters out, CRLF -> LF, at most 2 blank lines, trimmed, capped. */
function cleanText(v, max, { multiline = false } = {}) {
  if (typeof v !== "string") return "";
  let s = v.replace(/\r\n?/g, "\n").replace(CONTROL_RE, "");
  s = multiline ? s.replace(/\n{3,}/g, "\n\n") : s.replace(/\s*\n\s*/g, " ");
  s = s.trim();
  const chars = Array.from(s);
  if (chars.length > max) s = chars.slice(0, max).join("").trim();
  return s;
}

function textLength(s) {
  return Array.from(String(s || "")).length;
}

function colorKey(v) {
  if (typeof v !== "string") return null;
  const s = v.trim().toLowerCase();
  if (Object.prototype.hasOwnProperty.call(CAPTION_COLORS, s)) return s;
  const hex = s === "#fff" ? "#ffffff" : s;
  const hit = Object.entries(CAPTION_COLORS).find(([, h]) => h === hex);
  return hit ? hit[0] : null;
}

function bgKey(v) {
  if (typeof v === "string" && TEXT_BGS.includes(v.trim().toLowerCase())) return v.trim().toLowerCase();
  const i = num(v, NaN);
  if (Number.isInteger(i) && i >= 0 && i < TEXT_BGS.length) return TEXT_BGS[i];
  return null;
}

/** Photo / video caption, or null when there is no text. */
function normalizeCaption(raw) {
  if (!raw || typeof raw !== "object") return null;
  const text = cleanText(raw.text, LIMITS.captionMax);
  if (!text) return null;
  return {
    text,
    x: round(clamp(raw.x, 0, 1, 0.5)),
    y: round(clamp(raw.y, 0, 1, 0.5)),
    scale: round(clamp(raw.scale, 0.5, 3, 1)),
    rotation: round(clamp(raw.rotation, -180, 180, 0), 2),
    style: CAPTION_STYLES.includes(raw.style) ? raw.style : "label",
    color: colorKey(raw.color) || "white",
  };
}

/**
 * Where the text of a text story sits (the client lets it be dragged, pinched and turned):
 * centre x, y 0..1, scale 0.5..3, rotation -180..180, the caption's limits. null when the
 * client sent none or the centre (older clients and unmoved text): such stories stay as they
 * were, without `pos`, and every client draws them centred.
 */
function normalizeTextPos(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const pos = {
    x: round(clamp(raw.x, 0, 1, 0.5)),
    y: round(clamp(raw.y, 0, 1, 0.5)),
    scale: round(clamp(raw.scale, 0.5, 3, 1), 2),
    rotation: round(clamp(raw.rotation, -180, 180, 0), 1),
  };
  if (pos.x === 0.5 && pos.y === 0.5 && pos.scale === 1 && pos.rotation === 0) return null;
  return pos;
}

function bad(code) {
  return { ok: false, code };
}

/**
 * What the client sent for one kind -> { ok, body } | { ok: false, code }.
 * streak / badge / now are only the request here: the service checks them against the database
 * and replaces the body with its own snapshot.
 */
function normalizeBase(kind, b) {
  switch (kind) {
    case "photo":
    case "video": {
      const caption = normalizeCaption(b.caption);
      const body = caption ? { caption } : {};
      // Descall Yılın card posted as a story (the service checks the owner has a ready recap).
      if (b.year === true) body.year = true;
      return { ok: true, body };
    }
    case "text": {
      const text = cleanText(b.text, LIMITS.textMax, { multiline: true });
      const pos = normalizeTextPos(b.pos);
      return {
        ok: true,
        body: {
          text,
          bg: bgKey(b.bg) || TEXT_BGS[0],
          font: TEXT_FONTS.includes(b.font) ? b.font : TEXT_FONTS[0],
          align: "center",
          ...(pos ? { pos } : {}),
        },
      };
    }
    case "streak":
      return isUuid(b.peerId) ? { ok: true, body: { peerId: b.peerId.toLowerCase() } } : bad("bad_peer");
    case "badge":
      return typeof b.badgeId === "string" && BADGE_ID_RE.test(b.badgeId) ? { ok: true, body: { badgeId: b.badgeId } } : bad("bad_badge");
    case "now": {
      if (b.type !== "music" && b.type !== "game") return bad("bad_now");
      return {
        ok: true,
        body: {
          type: b.type,
          title: cleanText(b.title, LIMITS.nowMax),
          subtitle: cleanText(b.subtitle, LIMITS.nowMax),
        },
      };
    }
    default:
      return bad("bad_kind");
  }
}

/**
 * What the client sent for one kind -> { ok, body } | { ok: false, code }.
 * streak / badge / now are only the request here: the service checks them against the database
 * and replaces the body with its own snapshot (the snapshot stickers inside `layers` too).
 *
 * Story editor (draft A): every kind may carry `layers` (text, stickers, one drawing; at most 20,
 * lib/stories/layers.js); photo / video may carry `media` (filter, adjustments, crop). A text
 * story made of layers keeps `text` = its first text (older apps show that), a photo / video with
 * a text layer gets a `caption` from it for older apps. Over 48 KB = too_complex.
 */
function normalizeBody(kind, raw, { now = Date.now() } = {}) {
  const b = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const base = normalizeBase(kind, b);
  if (!base.ok) return base;
  const body = base.body;
  const layers = L.normalizeLayers(b.layers, { now });
  if (layers.length) body.layers = layers;
  if (kind === "photo" || kind === "video") {
    const media = L.normalizeMedia(b.media);
    if (media) body.media = media;
    if (layers.length && !body.caption) {
      const cap = L.legacyCaption(layers);
      if (cap) body.caption = cap;
    }
  }
  if (kind === "text") {
    if (!body.text && layers.length) body.text = cleanText(L.legacyText(layers), LIMITS.textMax, { multiline: true });
    if (!body.text) return bad("bad_text");
    if (layers.length && !b.font) {
      const tx = layers.find((l) => l.type === "text");
      if (tx) body.font = L.legacyFont(tx.font);
    }
  }
  if (L.bytesOf(body) > L.BODY_MAX_BYTES) return bad("too_complex");
  return { ok: true, body };
}

/** user_presence.app_type -> the "now" card type, or null (only music and games are shared). */
function nowTypeOf(appType) {
  const t = String(appType || "").toLowerCase();
  if (t === "game") return "game";
  if (t === "music") return "music";
  return null;
}

/**
 * The "now" body from the person's own current activity row (user_presence). The title is
 * always the server's (what the activity reports); the client's subtitle is kept when given,
 * else the app name when it differs. null = nothing of that type is live.
 */
function nowBodyFrom(presence, request) {
  if (!presence || presence.is_manual) return null;
  const type = nowTypeOf(presence.app_type);
  if (!type || type !== request?.type) return null;
  const title = cleanText(presence.display_name || presence.app_name, LIMITS.nowMax);
  if (!title) return null;
  const app = cleanText(presence.app_name, LIMITS.nowMax);
  const subtitle = cleanText(request?.subtitle, LIMITS.nowMax) || (app && app !== title ? app : "");
  const started = Date.parse(presence.started_at || "");
  return {
    type,
    title,
    subtitle,
    ...(Number.isFinite(started) ? { startedAt: new Date(started).toISOString() } : {}),
  };
}

function ms(v) {
  if (v == null) return NaN;
  if (typeof v === "number") return v;
  return Date.parse(v);
}

function expiresAtFor(createdMs) {
  return new Date(createdMs + TTL_MS).toISOString();
}

/** Not deleted and not expired. */
function isActive(row, now = Date.now()) {
  if (!row || row.deleted_at) return false;
  const exp = ms(row.expires_at);
  return Number.isFinite(exp) && exp > now;
}

/**
 * May `viewerId` see `ownerId`'s stories? The owner always; otherwise an accepted friend, not
 * blocked either way, not on the owner's hide_from list, owner not banned.
 */
function canSee({ viewerId, ownerId, isFriend = false, blocked = false, hidden = false, banned = false }) {
  if (!viewerId || !ownerId) return false;
  if (String(viewerId) === String(ownerId)) return true;
  return Boolean(isFriend) && !blocked && !hidden && !banned;
}

function hiddenFrom(settingsRow, viewerId) {
  const list = Array.isArray(settingsRow?.hide_from) ? settingsRow.hide_from : [];
  return list.some((id) => String(id).toLowerCase() === String(viewerId).toLowerCase());
}

/** People in the strip: unseen first (latest first), then seen (latest first), muted last. */
function orderPeople(people) {
  const rank = (p) => (p.muted ? 2 : p.allSeen ? 1 : 0);
  return [...(people || [])].sort((a, b) => {
    const r = rank(a) - rank(b);
    if (r) return r;
    const t = ms(b.latestAt) - ms(a.latestAt);
    if (t) return t;
    return String(a.user?.id || "").localeCompare(String(b.user?.id || ""));
  });
}

/** Oldest first inside one person (the viewer plays them in that order). */
function sortStories(rows) {
  return [...(rows || [])].sort((a, b) => ms(a.created_at) - ms(b.created_at) || String(a.id).localeCompare(String(b.id)));
}

/** Short text shown on a story reply card ("Moda'da gun batimi", "30", badge name). */
function labelFor(row) {
  const b = row?.body || {};
  let s = "";
  if (row?.kind === "photo" || row?.kind === "video") s = b.caption?.text || "";
  else if (row?.kind === "text") s = b.text || "";
  else if (row?.kind === "streak") s = b.count != null ? String(b.count) : "";
  else if (row?.kind === "badge") s = b.name || b.badgeId || "";
  else if (row?.kind === "now") s = b.title || "";
  return cleanText(s, LIMITS.labelMax) || null;
}

/** The reply_to value a story reply / reaction DM carries. */
function replyMeta(row, { reaction = null } = {}) {
  return {
    story: {
      id: row.id,
      ownerId: row.user_id,
      kind: row.kind,
      label: labelFor(row),
      ...(reaction ? { reaction } : {}),
    },
  };
}

/**
 * Story JSON. `urls(path)` -> signed URL (or null); `view` = this viewer's view row (seen,
 * reaction); own stories also get viewCount.
 */
function storyJson(row, { urls = () => null, view = null, own = false, viewCount = 0 } = {}) {
  const out = {
    id: row.id,
    userId: row.user_id,
    kind: row.kind,
    body: row.body || {},
    mediaUrl: row.media_path ? urls(row.media_path) : null,
    thumbUrl: row.thumb_path ? urls(row.thumb_path) : null,
    mediaType: row.media_type || null,
    width: row.width ?? null,
    height: row.height ?? null,
    durationMs: row.duration_ms ?? null,
    createdAt: new Date(ms(row.created_at)).toISOString(),
    expiresAt: new Date(ms(row.expires_at)).toISOString(),
    seen: own ? true : Boolean(view),
    reaction: view?.reaction || null,
    // Yakın arkadaşlar: "close" = only the friends on the owner's list see it (green ring).
    audience: row.audience === "close" ? "close" : "all",
  };
  if (own) out.viewCount = Number(viewCount) || 0;
  return out;
}

/** One person's strip entry. */
function personEntry(user, stories, { muted = false } = {}) {
  const latest = stories.reduce((m, s) => Math.max(m, ms(s.createdAt)), 0);
  return {
    user,
    stories,
    latestAt: new Date(latest || 0).toISOString(),
    allSeen: stories.every((s) => s.seen),
    muted: Boolean(muted),
  };
}

function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    username: u.username || null,
    displayName: u.display_name || u.displayName || null,
    avatarUrl: u.avatar_url || u.avatarUrl || null,
  };
}

const DEFAULT_SETTINGS = Object.freeze({ hideFrom: [], replies: "friends", notifyReplies: true, notifyNew: false });

function settingsView(row) {
  if (!row) return { ...DEFAULT_SETTINGS, hideFrom: [] };
  return {
    hideFrom: Array.isArray(row.hide_from) ? row.hide_from.map(String) : [],
    replies: row.replies === "off" ? "off" : "friends",
    notifyReplies: row.notify_replies !== false,
    notifyNew: row.notify_new === true,
  };
}

/**
 * PUT /settings body -> { ok, patch } (db columns) | { ok: false, code }. Only the given keys
 * change. hideFrom: unique uuids, never the person themself, at most 200.
 */
function cleanSettings(input, { selfId } = {}) {
  const b = input && typeof input === "object" ? input : {};
  const patch = {};
  if (b.hideFrom !== undefined) {
    if (!Array.isArray(b.hideFrom)) return bad("bad_settings");
    const ids = [];
    for (const v of b.hideFrom) {
      if (!isUuid(v)) return bad("bad_settings");
      const id = v.toLowerCase();
      if (id === String(selfId || "").toLowerCase() || ids.includes(id)) continue;
      ids.push(id);
    }
    if (ids.length > LIMITS.hideFromMax) return bad("too_many_hidden");
    patch.hide_from = ids;
  }
  if (b.replies !== undefined) {
    if (b.replies !== "friends" && b.replies !== "off") return bad("bad_settings");
    patch.replies = b.replies;
  }
  if (b.notifyReplies !== undefined) {
    if (typeof b.notifyReplies !== "boolean") return bad("bad_settings");
    patch.notify_replies = b.notifyReplies;
  }
  if (b.notifyNew !== undefined) {
    if (typeof b.notifyNew !== "boolean") return bad("bad_settings");
    patch.notify_new = b.notifyNew;
  }
  if (!Object.keys(patch).length) return bad("bad_settings");
  return { ok: true, patch };
}

function isReaction(v) {
  return typeof v === "string" && REACTIONS.includes(v);
}

/** Reply text: 1..1000 characters after cleaning, or null. */
function cleanReply(v) {
  const s = cleanText(v, LIMITS.replyMax, { multiline: true });
  return s ? s : null;
}

/** Signed URL expiry for media: now + ttl, rounded up to 10 minutes (cacheable). */
function urlExpiry(nowMs, ttlS = SIGNED_URL_TTL_S) {
  const step = 600;
  return Math.ceil((Math.floor(nowMs / 1000) + ttlS) / step) * step;
}

/** Sliding-window limiter (memory, per process). hit(key) -> true when over the limit. */
function createLimiter({ windowMs, max, maxKeys = 50000 }) {
  const hits = new Map();
  return {
    hit(key, now = Date.now()) {
      const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
      list.push(now);
      hits.delete(key);
      hits.set(key, list);
      if (hits.size > maxKeys) hits.delete(hits.keys().next().value);
      return list.length > max;
    },
    clear() {
      hits.clear();
    },
  };
}

module.exports = {
  HOUR_MS,
  DAY_MS,
  TTL_MS,
  KINDS,
  MEDIA_KINDS,
  REACTIONS,
  TEXT_BGS,
  TEXT_FONTS,
  CAPTION_STYLES,
  CAPTION_COLORS,
  LIMITS,
  PHOTO_MIMES,
  VIDEO_MIMES,
  NEW_NOTICE_GAP_MS,
  SIGNED_URL_TTL_S,
  FEED_TTL_MS,
  DEFAULT_SETTINGS,
  isUuid,
  cleanText,
  textLength,
  colorKey,
  bgKey,
  normalizeCaption,
  normalizeTextPos,
  normalizeBody,
  nowTypeOf,
  nowBodyFrom,
  expiresAtFor,
  isActive,
  canSee,
  hiddenFrom,
  orderPeople,
  sortStories,
  labelFor,
  replyMeta,
  storyJson,
  personEntry,
  publicUser,
  settingsView,
  cleanSettings,
  isReaction,
  cleanReply,
  urlExpiry,
  createLimiter,
};
