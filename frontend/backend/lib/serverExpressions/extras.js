"use strict";

/**
 * Server emoji and stickers, draft C extras: pure rules (no DB, no I/O). Mirrored where the
 * client needs them in src/lib/serverExpressionsPanel.js (selftests on both sides).
 *
 *   ladderSteps        the boost ladder (base 50, then every Descall+ level's slots)
 *   archive            a deleted emoji / sticker stays ARCHIVE_DAYS days and can be restored
 *   favourites         at most FAVORITES_MAX per account (pinned emoji, starred stickers)
 *   requests           messages of a `#emoji-istekleri` channel with an image and a name
 *   elsewhere rule     Descall+ members keep emoji of servers they are in, in other servers,
 *                      DMs and groups; everyone else gets `:name:` there (keptForSender)
 */

const model = require("./model");

const ARCHIVE_DAYS = 7;
const ARCHIVE_MS = ARCHIVE_DAYS * 24 * 60 * 60 * 1000;
const FAVORITES_MAX = 60;
const REQUESTS_MAX = 50;
/** Channel names a request channel may have (folded: lower case, Turkish letters to ASCII). */
const REQUEST_CHANNEL_NAMES = Object.freeze(["emoji-istekleri", "emoji-istek", "emoji-requests", "emoji-request", "emoji-suggestions"]);
const IMAGE_MEDIA_TYPES = new Set(["image", "gif"]);

const FOLD = { ç: "c", ğ: "g", ı: "i", i̇: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" };

function foldName(name) {
  return String(name || "")
    .toLocaleLowerCase("tr")
    .replace(/[çğıöşüâîû]/g, (c) => FOLD[c] || c)
    .replace(/i̇/g, "i")
    .replace(/[\s_]+/g, "-")
    .trim();
}

function isRequestChannelName(name) {
  return REQUEST_CHANNEL_NAMES.includes(foldName(name));
}

/**
 * Steps of the boost ladder: [{ level, boosts, emojiSlots, stickerSlots, stickers, reached, current }].
 * Step 0 is the free base; each Descall+ level adds a step with the best slots up to it.
 */
function ladderSteps({ levels = [], boostCount = 0, baseEmojiSlots = model.BASE_EMOJI_SLOTS } = {}) {
  const now = model.slotLimits({ levels, boostCount, baseEmojiSlots });
  const steps = [{ level: 0, boosts: 0, emojiSlots: Math.max(0, Number(baseEmojiSlots) || 0), stickerSlots: 0, stickers: false }];
  for (let i = 0; i < levels.length; i += 1) {
    const at = model.slotLimits({ levels, boostCount: Number(levels[i]?.boosts) || 0, baseEmojiSlots });
    steps.push({ level: i + 1, boosts: Number(levels[i]?.boosts) || 0, emojiSlots: at.emojiSlots, stickerSlots: at.stickerSlots, stickers: at.stickers });
  }
  return steps.map((s) => ({ ...s, reached: s.level <= now.level, current: s.level === now.level }));
}

/** Boosts still needed for the next step, or null at the top. */
function nextStep(steps) {
  const list = Array.isArray(steps) ? steps : [];
  const i = list.findIndex((s) => s.current);
  return i >= 0 && i + 1 < list.length ? list[i + 1] : null;
}

/** When an archived row may no longer be restored (Date ms). */
function purgeAt(deletedAt) {
  const t = Date.parse(deletedAt || "");
  return Number.isFinite(t) ? t + ARCHIVE_MS : 0;
}

/** Days left to restore, rounded up (7 right after the delete, 1 on the last day, -1 = gone). */
function daysLeft(purgeAfter, now = Date.now()) {
  const t = typeof purgeAfter === "number" ? purgeAfter : Date.parse(purgeAfter || "");
  if (!Number.isFinite(t) || t <= now) return -1;
  return Math.ceil((t - now) / (24 * 60 * 60 * 1000));
}

function isRestorable(row, now = Date.now()) {
  return Boolean(row) && daysLeft(row.purge_after, now) > 0;
}

/**
 * A request out of a request-channel message: { name, imageUrl } or null.
 * Needs an image (media_type image / gif with a media_url) and a name: the first `:name:`
 * in the text, else the first word that is a valid name, else one made from the text.
 */
function parseRequest(msg) {
  if (!msg || !msg.media_url || !IMAGE_MEDIA_TYPES.has(String(msg.media_type || "").toLowerCase())) return null;
  const text = typeof msg.content === "string" ? model.plainText(msg.content) : "";
  let name = null;
  const colon = /:([A-Za-z0-9_]{2,32}):/.exec(text);
  if (colon) name = colon[1];
  if (!name) {
    const word = text.split(/\s+/).find((w) => model.isValidName(w));
    if (word) name = word;
  }
  if (!name) name = model.suggestName(text.split(/\s+/).slice(0, 3).join("_"));
  if (!name || !model.isValidName(name)) return null;
  return { name, imageUrl: msg.media_url };
}

/** Votes of a request: distinct people who reacted, the author not counted. */
function voteCount(reactions, authorId) {
  const people = new Set();
  for (const r of reactions || []) {
    if (!r?.user_id || String(r.user_id) === String(authorId || "")) continue;
    people.add(String(r.user_id));
  }
  return people.size;
}

/**
 * Pending requests, most votes first (then oldest): drops decided ones and names the server
 * already has. rows: [{ message, votes, state }], existingNames: Set of nameKey.
 */
function rankRequests(rows, existingNames = new Set()) {
  return (rows || [])
    .filter((r) => r && !r.state && r.request && !existingNames.has(model.nameKey(r.request.name)))
    .sort((a, b) => (b.votes - a.votes) || String(a.message.created_at || "").localeCompare(String(b.message.created_at || "")))
    .slice(0, REQUESTS_MAX);
}

/**
 * Text a sender may send outside the emoji's own server (another server, a DM, a group):
 *   local:   Map(id -> { id, name, animated }) of the server the message goes to (or empty)
 *   foreign: Map(id -> { id, name, animated }) of servers the sender is a member of
 *   plus:    the sender has Descall+
 * Without Descall+ only `local` counts; with it both do. Anything else becomes `:name:`.
 */
function keptForSender(text, { localEmojis = new Map(), localStickers = new Map(), foreignEmojis = new Map(), foreignStickers = new Map(), plus = false } = {}) {
  const emojis = new Map(localEmojis);
  const stickers = new Map(localStickers);
  if (plus) {
    for (const [k, v] of foreignEmojis) if (!emojis.has(k)) emojis.set(k, v);
    for (const [k, v] of foreignStickers) if (!stickers.has(k)) stickers.set(k, v);
  }
  return model.rewriteForServer(text, { emojis, stickers });
}

/** Ids a stored message uses, for the use counters: { emoji: [], sticker: [] }. */
function usedIds(text) {
  const { emojiIds, stickerIds } = model.referencedIds(text);
  const whole = model.stickerOfText(text);
  return { emoji: emojiIds.slice(0, 20), sticker: whole ? [whole.id] : [] };
}

/** Favourite row from the client: { kind, id } or null. */
function cleanFavorite(body) {
  const kind = body?.kind === "sticker" ? "sticker" : body?.kind === "emoji" ? "emoji" : null;
  const id = typeof body?.id === "string" ? body.id.toLowerCase() : "";
  if (!kind || !model.isUuid(id)) return null;
  return { kind, id };
}

module.exports = {
  ARCHIVE_DAYS,
  ARCHIVE_MS,
  FAVORITES_MAX,
  REQUESTS_MAX,
  REQUEST_CHANNEL_NAMES,
  foldName,
  isRequestChannelName,
  ladderSteps,
  nextStep,
  purgeAt,
  daysLeft,
  isRestorable,
  parseRequest,
  voteCount,
  rankRequests,
  keptForSender,
  usedIds,
  cleanFavorite,
};
