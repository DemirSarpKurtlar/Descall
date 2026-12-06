"use strict";

/**
 * Server emoji and stickers: pure rules (no DB, no I/O). Mirrored in
 * src/lib/serverEmojis.js (parity checked by src/lib/serverEmojis.selftest.mjs).
 *
 * Wire format is plain message text, like role mentions (`<@&id>`):
 *   - custom emoji   `<:name:id>` (still) or `<a:name:id>` (animated), anywhere in the text;
 *   - a sticker      `<sticker:name:id>` as the whole message, drawn large without a bubble.
 * Older clients show the token as text. A token the reader cannot resolve is drawn as `:name:`.
 *
 * Slots come from the server's Descall+ level (lib/plus/config.js `levels[].emojiSlots`,
 * `stickers`): a server without boosts has BASE_EMOJI_SLOTS emoji and no stickers.
 */

const NAME_RE = /^[A-Za-z0-9_]{2,32}$/;
const UUID_SRC = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
const EMOJI_TOKEN_SRC = `<(a?):([A-Za-z0-9_]{2,32}):(${UUID_SRC})>`;
const STICKER_TOKEN_SRC = `<sticker:([A-Za-z0-9_]{2,32}):(${UUID_SRC})>`;

const KINDS = Object.freeze(["emoji", "sticker"]);
const MAX_BYTES = Object.freeze({ emoji: 256 * 1024, sticker: 512 * 1024 });
/** Stored size (longest side, px) after the server-side resize. */
const MAX_SIDE = Object.freeze({ emoji: 128, sticker: 320 });
const BASE_EMOJI_SLOTS = 50;
/** Sticker slots of a level that has `stickers: true` but no `stickerSlots` number. */
const DEFAULT_STICKER_SLOTS = 60;
const DESCRIPTION_MAX = 100;

function isUuid(v) {
  return new RegExp(`^${UUID_SRC}$`).test(String(v || ""));
}

function isValidName(name) {
  return typeof name === "string" && NAME_RE.test(name);
}

const TR_FOLD = { ç: "c", Ç: "C", ğ: "g", Ğ: "G", ı: "i", İ: "I", ö: "o", Ö: "O", ş: "s", Ş: "S", ü: "u", Ü: "U", â: "a", Â: "A", î: "i", Î: "I", û: "u", Û: "U" };

/**
 * A valid name from free text or a file name ("Kedi Gülüyor.png" -> "Kedi_Guluyor"),
 * or null when nothing usable is left. Turkish letters fold to ASCII.
 */
function suggestName(input) {
  let s = String(input || "").slice(0, 200).replace(/\.[A-Za-z0-9]{1,5}$/, "");
  s = s.replace(/[çÇğĞıİöÖşŞüÜâÂîÎûÛ]/g, (c) => TR_FOLD[c] || c);
  s = s.normalize("NFKD").replace(/[̀-ͯ]/g, "");
  s = s.replace(/[\s\-.]+/g, "_").replace(/[^A-Za-z0-9_]/g, "").replace(/_+/g, "_").replace(/^_|_$/g, "");
  if (s.length > 32) s = s.slice(0, 32).replace(/_$/, "");
  if (s.length === 1) s = `${s}_`;
  return isValidName(s) ? s : null;
}

/** Names compare case-insensitively inside one server ("Kedi" and "kedi" clash). */
function nameKey(name) {
  return String(name || "").toLowerCase();
}

function emojiToken(e) {
  return `<${e?.animated ? "a" : ""}:${e?.name}:${e?.id}>`;
}

function stickerToken(s) {
  return `<sticker:${s?.name}:${s?.id}>`;
}

/** Every emoji token in the text: [{ token, animated, name, id, index }]. */
function parseEmojiTokens(text) {
  const out = [];
  const s = String(text ?? "");
  if (!s.includes("<")) return out;
  for (const m of s.matchAll(new RegExp(EMOJI_TOKEN_SRC, "g"))) {
    out.push({ token: m[0], animated: m[1] === "a", name: m[2], id: m[3].toLowerCase(), index: m.index });
  }
  return out;
}

/** Sticker tokens anywhere in the text (the whole-message form is stickerOfText). */
function parseStickerTokens(text) {
  const out = [];
  const s = String(text ?? "");
  if (!s.includes("<sticker:")) return out;
  for (const m of s.matchAll(new RegExp(STICKER_TOKEN_SRC, "g"))) {
    out.push({ token: m[0], name: m[1], id: m[2].toLowerCase(), index: m.index });
  }
  return out;
}

/** { name, id } when the whole (trimmed) text is one sticker token, else null. */
function stickerOfText(text) {
  if (typeof text !== "string") return null;
  const m = new RegExp(`^${STICKER_TOKEN_SRC}$`).exec(text.trim());
  return m ? { name: m[1], id: m[2].toLowerCase() } : null;
}

/** Ids referenced by a message: { emojiIds: [], stickerIds: [] } (deduped, lower case). */
function referencedIds(text) {
  const emojiIds = [...new Set(parseEmojiTokens(text).map((t) => t.id))];
  const stickerIds = [...new Set(parseStickerTokens(text).map((t) => t.id))];
  return { emojiIds, stickerIds };
}

/**
 * Rewrite a message so it only carries expressions this server owns.
 *   emojis / stickers: Map(id lower -> { id, name, animated }) of THIS server.
 * A known emoji token is normalised to the stored name and animated flag; an unknown one
 * becomes `:name:`. A sticker token stays only when it is the whole message and known;
 * anything else becomes `:name:`. Returns { text, changed, dropped }.
 */
function rewriteForServer(text, { emojis = new Map(), stickers = new Map() } = {}) {
  const s = String(text ?? "");
  if (!s.includes("<")) return { text: s, changed: false, dropped: 0 };
  let dropped = 0;
  const whole = stickerOfText(s);
  const keepSticker = whole && stickers.get(whole.id);
  let out = s.replace(new RegExp(STICKER_TOKEN_SRC, "g"), (tok, name, id) => {
    const known = stickers.get(id.toLowerCase());
    if (keepSticker && known) return stickerToken(known);
    dropped += 1;
    return `:${name}:`;
  });
  out = out.replace(new RegExp(EMOJI_TOKEN_SRC, "g"), (tok, _a, name, id) => {
    const known = emojis.get(id.toLowerCase());
    if (known) return emojiToken(known);
    dropped += 1;
    return `:${name}:`;
  });
  return { text: out, changed: out !== s, dropped };
}

/** Plain text for push / preview lines: tokens become `:name:`, a sticker "[name]". */
function plainText(text) {
  const s = String(text ?? "");
  if (!s.includes("<")) return s;
  return s
    .replace(new RegExp(STICKER_TOKEN_SRC, "g"), (_t, name) => `:${name}:`)
    .replace(new RegExp(EMOJI_TOKEN_SRC, "g"), (_t, _a, name) => `:${name}:`);
}

/** Level 0..n for a boost count (same rule as lib/plus/limits.js levelFor). */
function levelFor(count, levels) {
  const n = Math.max(0, Number(count) || 0);
  let lv = 0;
  (levels || []).forEach((row, i) => {
    if (n >= Number(row?.boosts || Infinity)) lv = i + 1;
  });
  return lv;
}

/**
 * Slots of a server: { level, boostCount, emojiSlots, stickerSlots, stickers }.
 * Emoji: max(base, the best level's emojiSlots). Stickers: only from a level with
 * `stickers: true` (its `stickerSlots`, else DEFAULT_STICKER_SLOTS).
 */
function slotLimits({ levels = [], boostCount = 0, baseEmojiSlots = BASE_EMOJI_SLOTS } = {}) {
  const level = levelFor(boostCount, levels);
  let emoji = Math.max(0, Number(baseEmojiSlots) || 0);
  let stickers = false;
  let stickerSlots = 0;
  for (let i = 0; i < Math.min(level, levels.length); i += 1) {
    const row = levels[i] || {};
    if (Number(row.emojiSlots) > emoji) emoji = Number(row.emojiSlots);
    if (row.stickers) {
      stickers = true;
      stickerSlots = Math.max(stickerSlots, Number(row.stickerSlots) > 0 ? Number(row.stickerSlots) : DEFAULT_STICKER_SLOTS);
    }
  }
  return { level, boostCount: Math.max(0, Number(boostCount) || 0), emojiSlots: emoji, stickerSlots, stickers };
}

/** Slots for one kind out of slotLimits(). */
function slotsFor(kind, limits) {
  return kind === "sticker" ? Number(limits?.stickerSlots) || 0 : Number(limits?.emojiSlots) || 0;
}

/**
 * Image type from the first bytes (the multipart MIME type is not trusted):
 * { mime, ext } for PNG / GIF / WebP, else null.
 */
function sniffImage(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) {
    return { mime: "image/png", ext: "png" };
  }
  const head6 = buf.slice(0, 6).toString("latin1");
  if (head6 === "GIF87a" || head6 === "GIF89a") return { mime: "image/gif", ext: "gif" };
  if (buf.slice(0, 4).toString("latin1") === "RIFF" && buf.slice(8, 12).toString("latin1") === "WEBP") {
    return { mime: "image/webp", ext: "webp" };
  }
  return null;
}

/**
 * Animation hint without a decoder: an APNG `acTL` chunk, a GIF with more than one image
 * descriptor after its graphic control extensions, or a WebP `ANIM` chunk. sharp's page
 * count wins when sharp is available (lib/serverExpressions/image.js).
 */
function looksAnimated(buf, mime) {
  if (!buf) return false;
  if (mime === "image/webp") return buf.includes(Buffer.from("ANIM", "latin1"));
  if (mime === "image/png") {
    const idat = buf.indexOf(Buffer.from("IDAT", "latin1"));
    const actl = buf.indexOf(Buffer.from("acTL", "latin1"));
    return actl > 0 && (idat < 0 || actl < idat);
  }
  if (mime === "image/gif") {
    // Count graphic control extensions (0x21 0xF9 0x04): one per frame in practice.
    let n = 0;
    for (let i = 13; i < buf.length - 2; i += 1) {
      if (buf[i] === 0x21 && buf[i + 1] === 0xf9 && buf[i + 2] === 0x04) {
        n += 1;
        if (n > 1) return true;
      }
    }
    return false;
  }
  return false;
}

/** Description of a sticker: trimmed single line, at most DESCRIPTION_MAX chars, or null. */
function cleanDescription(v) {
  if (v == null) return null;
  const s = String(v).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (!s) return null;
  return s.slice(0, DESCRIPTION_MAX);
}

module.exports = {
  KINDS,
  MAX_BYTES,
  MAX_SIDE,
  BASE_EMOJI_SLOTS,
  DEFAULT_STICKER_SLOTS,
  DESCRIPTION_MAX,
  NAME_RE,
  UUID_SRC,
  EMOJI_TOKEN_SRC,
  STICKER_TOKEN_SRC,
  isUuid,
  isValidName,
  suggestName,
  nameKey,
  emojiToken,
  stickerToken,
  parseEmojiTokens,
  parseStickerTokens,
  stickerOfText,
  referencedIds,
  rewriteForServer,
  plainText,
  levelFor,
  slotLimits,
  slotsFor,
  sniffImage,
  looksAnimated,
  cleanDescription,
};
