/**
 * Server emoji and stickers, draft C (docs/design/server-emoji/draft-c.*): pure parts of the
 * side panel (components/servers/expressions/ServerExpressionsPanel.jsx) and the composer
 * picker (components/chat/expressions/ExpressionPicker.jsx). No React, no network.
 * Selftest: node frontend/src/lib/serverExpressionsPanel.selftest.mjs
 */
import { emojiToken, isValidExpressionName, stickerToken } from "./serverEmojis.js";

/** Drag payload of a chat image (MessageList) dropped on the panel (drop to create). */
export const CHAT_IMAGE_MIME = "application/x-descall-chat-image";
/** Window event that opens the panel (Server Settings row, header button). */
export const OPEN_PANEL_EVENT = "descall:open-server-expressions";

/*
 * An open request is remembered for a few seconds: on phones the Server Settings row is
 * tapped from the channel list, where no chat (and so no panel host) is mounted yet. The
 * hub then opens the first text channel and the chat takes the request when it mounts
 * (Dec 2026 audit: the row closed the hub and nothing opened).
 */
const PENDING_MS = 8000;
let pendingOpen = null;

/** Ask for the panel of `serverId`: fires the event and keeps the request until taken. */
export function requestOpenPanel(serverId, now = Date.now()) {
  if (!serverId) return;
  pendingOpen = { serverId: String(serverId), at: now };
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(OPEN_PANEL_EVENT, { detail: { serverId: String(serverId) } }));
}

/** True (once) when a recent request for this server is waiting; clears it. */
export function takePendingOpen(serverId, now = Date.now()) {
  if (!pendingOpen || !serverId) return false;
  if (now - pendingOpen.at > PENDING_MS) {
    pendingOpen = null;
    return false;
  }
  if (pendingOpen.serverId !== String(serverId)) return false;
  pendingOpen = null;
  return true;
}

/** Whether a request is still waiting (nobody could show the panel yet). */
export function hasPendingOpen(serverId, now = Date.now()) {
  return Boolean(pendingOpen && pendingOpen.serverId === String(serverId) && now - pendingOpen.at <= PENDING_MS);
}
export const RECENT_ROWS = 3;
export const BASE_EMOJI_SLOTS = 50;

/** Turkish-insensitive fold for search ("Kuş" finds "kus", "İ" finds "i"). */
export function foldSearch(s) {
  return String(s || "")
    .replace(/[İIı]/g, "i")
    .toLowerCase()
    .replace(/[çğöşüâîû]/g, (c) => ({ ç: "c", ğ: "g", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" }[c] || c))
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[\s_:-]+/g, "");
}

export function matchesQuery(name, query) {
  const q = foldSearch(query);
  if (!q) return true;
  return foldSearch(name).includes(q);
}

/**
 * Ladder from the API limits (limits.ladder, routes/serverExpressions.js limitsPayload):
 * [{ level, boosts, slotsLabel, free, reached, current }]. Falls back to the free step.
 */
export function ladderView(limits) {
  const raw = Array.isArray(limits?.ladder) && limits.ladder.length
    ? limits.ladder
    : [{ level: 0, boosts: 0, emojiSlots: Number(limits?.emojiSlots) || BASE_EMOJI_SLOTS, stickerSlots: 0, reached: true, current: true }];
  return raw.map((s) => ({
    level: Number(s.level) || 0,
    boosts: Number(s.boosts) || 0,
    slotsLabel: Number(s.stickerSlots) > 0 ? `${s.emojiSlots} + ${s.stickerSlots}` : String(s.emojiSlots),
    free: (Number(s.level) || 0) === 0,
    reached: Boolean(s.reached),
    current: Boolean(s.current),
  }));
}

/** { emojiUsed, emojiSlots, emojiLeft, stickerUsed, stickerSlots, stickersUnlocked, level, boostCount, nextBoosts }. */
export function slotSummary(emojiLimits, stickerLimits = null) {
  const e = emojiLimits || {};
  const s = stickerLimits || {};
  const emojiSlots = Number(e.slots ?? e.emojiSlots) || 0;
  const emojiUsed = Number(e.used) || 0;
  const ladder = Array.isArray(e.ladder) ? e.ladder : [];
  const cur = ladder.findIndex((x) => x.current);
  const next = cur >= 0 && cur + 1 < ladder.length ? ladder[cur + 1] : null;
  return {
    level: Number(e.level) || 0,
    boostCount: Number(e.boostCount) || 0,
    emojiUsed,
    emojiSlots,
    emojiLeft: Math.max(0, emojiSlots - emojiUsed),
    stickerUsed: Number(s.used) || 0,
    stickerSlots: Number(s.slots ?? e.stickerSlots) || 0,
    stickersUnlocked: Boolean(e.stickersUnlocked ?? s.stickersUnlocked),
    nextBoosts: next ? Number(next.boosts) || 0 : null,
    stickerBoosts: (ladder.find((x) => Number(x.stickerSlots) > 0) || {}).boosts ?? null,
  };
}

/** Newest first (createdAt), at most `n` (all when n is falsy). */
export function recentFirst(items, n = RECENT_ROWS) {
  const list = [...(items || [])].sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
  return n ? list.slice(0, n) : list;
}

/** Both kinds in one "Son eklenenler" list, newest first. */
export function mergeRecent(emojis, stickers, n = RECENT_ROWS) {
  return recentFirst([...(emojis || []).map((e) => ({ ...e, kind: "emoji" })), ...(stickers || []).map((s) => ({ ...s, kind: "sticker" }))], n);
}

/** Name for a dropped file or chat image ("Kahve Vakti.png" -> "Kahve_Vakti"); "" when nothing usable. */
export function suggestExpressionName(input) {
  const map = { ç: "c", Ç: "C", ğ: "g", Ğ: "G", ı: "i", İ: "I", ö: "o", Ö: "O", ş: "s", Ş: "S", ü: "u", Ü: "U" };
  let s = String(input || "").replace(/\.[A-Za-z0-9]{1,5}$/, "");
  s = s.replace(/[çÇğĞıİöÖşŞüÜ]/g, (c) => map[c] || c).normalize("NFKD").replace(/[̀-ͯ]/g, "");
  s = s.replace(/[\s\-.]+/g, "_").replace(/[^A-Za-z0-9_]/g, "").replace(/_+/g, "_").replace(/^_+|_+$/g, "").slice(0, 32);
  return isValidExpressionName(s) ? s : "";
}

/** Chat image drag payload: { serverId, channelId, messageId, url, name } or null. */
export function readChatImageDrag(dataTransfer) {
  try {
    const raw = dataTransfer?.getData?.(CHAT_IMAGE_MIME);
    if (!raw) return null;
    const v = JSON.parse(raw);
    if (!v || typeof v.messageId !== "string" || typeof v.channelId !== "string" || typeof v.serverId !== "string") return null;
    return { serverId: v.serverId, channelId: v.channelId, messageId: v.messageId, url: typeof v.url === "string" ? v.url : "", name: typeof v.name === "string" ? v.name : "" };
  } catch {
    return null;
  }
}

export function chatImageDragData({ serverId, channelId, messageId, url, name = "" }) {
  return JSON.stringify({ serverId, channelId, messageId, url, name });
}

/** i18n key for an API error code (sxp.err.*). */
export function errorKey(code) {
  if (code === "MEDIA_BLOCKED") return "media.blocked"; // lib/mediaSafety refused the image (422)
  const known = ["slots_full", "name_taken", "invalid_name", "too_large", "bad_type", "bad_image", "too_many_frames", "stickers_locked", "not_ready", "no_image", "not_found", "MISSING_PERMISSION", "TIMED_OUT", "favorites_full", "rate_limited"];
  return `sxp.err.${known.includes(code) ? code : "generic"}`;
}

/**
 * Picker sections (draft C order): Favoriler, this server, then every other server (locked
 * without Descall+), each filtered by the query.
 *   kind: "emoji" | "sticker"
 *   local: this server's items; mine: [{ id, name, iconUrl, emojis, stickers }] (other servers)
 *   favorites: [{ kind, id }]; plus: Descall+; serverId / serverName: the conversation's server
 * Returns [{ key, type: "fav" | "server" | "other", title, serverId, count, locked, items }].
 * Items carry `token` (what is inserted / sent) and `locked`.
 */
export function pickerSections({ kind = "emoji", serverId = null, serverName = "", local = [], mine = [], favorites = [], plus = false, query = "" }) {
  const tokenOf = kind === "sticker" ? stickerToken : emojiToken;
  const byId = new Map();
  const deco = (item, sid, locked) => ({ ...item, serverId: item.serverId || sid, token: tokenOf(item), locked });
  const sections = [];
  const localItems = (local || []).map((e) => deco(e, serverId, false));
  for (const it of localItems) byId.set(String(it.id).toLowerCase(), it);
  const others = (mine || []).filter((s) => s && String(s.id) !== String(serverId || ""));
  const otherSecs = others.map((s) => {
    const items = ((kind === "sticker" ? s.stickers : s.emojis) || []).map((e) => deco(e, s.id, !plus));
    for (const it of items) if (!byId.has(String(it.id).toLowerCase())) byId.set(String(it.id).toLowerCase(), it);
    return { key: `srv-${s.id}`, type: "other", title: s.name || "", serverId: String(s.id), iconUrl: s.iconUrl || null, count: items.length, locked: !plus, items };
  });
  const favItems = (favorites || [])
    .filter((f) => f && f.kind === kind)
    .map((f) => byId.get(String(f.id).toLowerCase()))
    .filter(Boolean);
  const q = String(query || "").trim();
  const filt = (items) => (q ? items.filter((i) => matchesQuery(i.name, q)) : items);
  const fav = filt(favItems);
  if (fav.length) sections.push({ key: "fav", type: "fav", title: "", serverId: null, count: fav.length, locked: false, items: fav });
  if (serverId) {
    const own = filt(localItems);
    if (own.length || !q) sections.push({ key: `srv-${serverId}`, type: "server", title: serverName || "", serverId: String(serverId), count: localItems.length, locked: false, items: own });
  }
  for (const sec of otherSecs) {
    const items = filt(sec.items);
    if (items.length) sections.push({ ...sec, items });
  }
  return sections;
}

/** Phone sticker tab: pack chips (Favoriler first, then servers, then Descall). */
export function stickerPacks(sections, { builtinCount = 0 } = {}) {
  const packs = [];
  const fav = sections.find((s) => s.type === "fav");
  packs.push({ key: "fav", type: "fav", title: "", count: fav ? fav.items.length : 0, locked: false });
  for (const s of sections) if (s.type !== "fav") packs.push({ key: s.key, type: s.type, title: s.title, count: s.count, locked: s.locked });
  if (builtinCount) packs.push({ key: "descall", type: "descall", title: "Descall", count: builtinCount, locked: false });
  return packs;
}

/** Two-letter server initials for the section icon ("Gece Kuşları" -> "GK"). */
export function serverInitials(name) {
  const words = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  const letters = words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[1][0];
  return letters.toUpperCase();
}

export function isFavorite(favorites, kind, id) {
  const key = String(id || "").toLowerCase();
  return (favorites || []).some((f) => f.kind === kind && String(f.id).toLowerCase() === key);
}
