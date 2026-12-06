/**
 * Server emoji and stickers in messages (docs/design/server-emoji/).
 *
 * Wire format (plain text, same rule as backend/lib/serverExpressions/model.js):
 *   - custom emoji `<:name:id>` / `<a:name:id>` (animated) anywhere in the text;
 *   - a sticker    `<sticker:name:id>` as the whole message, drawn large without a bubble.
 * The server keeps only tokens of the server the message is sent in. Here a token is drawn
 * only when it belongs to the server of the conversation (DMs and groups draw `:name:`),
 * and an unknown or deleted one is `:name:` text.
 *
 * Known expressions come from GET /servers/:id/emojis and /stickers (hooks/useServerExpressions)
 * and the `server:emojis:updated` socket event; ids are unique across servers.
 */

const UUID_SRC = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
export const EMOJI_TOKEN_SRC = `<(a?):([A-Za-z0-9_]{2,32}):(${UUID_SRC})>`;
export const STICKER_TOKEN_SRC = `<sticker:([A-Za-z0-9_]{2,32}):(${UUID_SRC})>`;
const NAME_RE = /^[A-Za-z0-9_]{2,32}$/;

export function isValidExpressionName(name) {
  return typeof name === "string" && NAME_RE.test(name);
}

export function emojiToken(e) {
  return `<${e?.animated ? "a" : ""}:${e?.name}:${e?.id}>`;
}

export function stickerToken(s) {
  return `<sticker:${s?.name}:${s?.id}>`;
}

/** Every emoji token: [{ token, animated, name, id, index }]. */
export function parseEmojiTokens(text) {
  const out = [];
  const s = String(text ?? "");
  if (!s.includes("<")) return out;
  for (const m of s.matchAll(new RegExp(EMOJI_TOKEN_SRC, "g"))) {
    out.push({ token: m[0], animated: m[1] === "a", name: m[2], id: m[3].toLowerCase(), index: m.index });
  }
  return out;
}

/** { name, id } when the whole (trimmed) text is one sticker token, else null. */
export function stickerOfText(text) {
  if (typeof text !== "string") return null;
  const m = new RegExp(`^${STICKER_TOKEN_SRC}$`).exec(text.trim());
  return m ? { name: m[1], id: m[2].toLowerCase() } : null;
}

/** Plain text for previews / notifications: tokens become `:name:`. */
export function plainExpressionText(text) {
  const s = String(text ?? "");
  if (!s.includes("<")) return s;
  return s
    .replace(new RegExp(STICKER_TOKEN_SRC, "g"), (_t, name) => `:${name}:`)
    .replace(new RegExp(EMOJI_TOKEN_SRC, "g"), (_t, _a, name) => `:${name}:`);
}

// ---- registry ---------------------------------------------------------------------------

const emojis = new Map(); // id -> { id, serverId, name, url, animated }
const stickers = new Map(); // id -> { id, serverId, name, url, animated, description }
const loaded = new Set(); // "emoji:<serverId>" / "sticker:<serverId>"
const listeners = new Set();
let version = 0;

function bump() {
  version += 1;
  for (const fn of listeners) {
    try { fn(); } catch { /* ignore */ }
  }
}

function clean(item, kind, serverId) {
  if (!item?.id || !item.url) return null;
  return {
    id: String(item.id).toLowerCase(),
    serverId: String(item.serverId || serverId || ""),
    kind,
    name: String(item.name || ""),
    url: String(item.url),
    animated: Boolean(item.animated),
    ...(kind === "sticker" ? { description: item.description || null } : {}),
  };
}

/** Replace one server's list of a kind ("emoji" | "sticker") with what the API returned. */
export function registerServerExpressions(serverId, kind, list) {
  const map = kind === "sticker" ? stickers : emojis;
  const sid = String(serverId || "");
  for (const [id, e] of map) if (e.serverId === sid) map.delete(id);
  for (const raw of Array.isArray(list) ? list : []) {
    const item = clean(raw, kind, sid);
    if (item) map.set(item.id, item);
  }
  loaded.add(`${kind}:${sid}`);
  bump();
}

export function isServerExpressionsLoaded(serverId, kind) {
  return loaded.has(`${kind}:${String(serverId || "")}`);
}

/** Socket `server:emojis:updated` { serverId, kind, action: create|update|delete, item | id }. */
export function applyServerExpressionUpdate(payload) {
  const kind = payload?.kind === "sticker" ? "sticker" : "emoji";
  const map = kind === "sticker" ? stickers : emojis;
  const sid = String(payload?.serverId || "");
  if (!sid) return false;
  if (payload.action === "delete") {
    const id = String(payload.id || "").toLowerCase();
    const prev = map.get(id);
    if (!prev || prev.serverId !== sid) return false;
    map.delete(id);
    bump();
    return true;
  }
  const item = clean(payload.item, kind, sid);
  if (!item || item.serverId !== sid) return false;
  map.set(item.id, item);
  bump();
  return true;
}

/** The emoji `id` when it belongs to `serverId` (no server = DM / group = never). */
export function resolveServerEmoji(id, serverId) {
  if (!serverId) return null;
  const e = emojis.get(String(id || "").toLowerCase());
  return e && e.serverId === String(serverId) ? e : null;
}

export function resolveServerSticker(id, serverId) {
  if (!serverId) return null;
  const s = stickers.get(String(id || "").toLowerCase());
  return s && s.serverId === String(serverId) ? s : null;
}

/*
 * Expressions used outside their own server (Descall+, draft C extra 5). The server keeps such
 * a token only when the sender has Descall+ and is a member of the emoji's server
 * (backend lib/serverExpressions/extrasStore.js sanitizeForSender), so a stored token that does
 * not resolve locally is drawn from the public image route; a deleted one fails to load and the
 * renderer falls back to `:name:`.
 */
let remoteBase = null;

/** Base URL of the API for remote expression images (lib/nodeRouting.js primaryApiBase()). */
export function setServerExpressionImageBase(base) {
  remoteBase = typeof base === "string" ? base.replace(/\/+$/, "") : null;
}

export function remoteExpressionUrl(kind, id) {
  if (remoteBase === null) return null;
  const k = kind === "sticker" ? "sticker" : "emoji";
  return `${remoteBase}/api/servers/expressions/${k}/${String(id || "").toLowerCase()}/image`;
}

/** Message renderer: this server's emoji, else any loaded one, else the remote image. */
export function resolveEmojiAnywhere(id, serverId, token = null) {
  const local = resolveServerEmoji(id, serverId);
  if (local) return local;
  const key = String(id || "").toLowerCase();
  const known = emojis.get(key);
  if (known) return known;
  const url = remoteExpressionUrl("emoji", key);
  if (!url) return null;
  return { id: key, serverId: null, kind: "emoji", name: String(token?.name || ""), url, animated: Boolean(token?.animated), remote: true };
}

export function resolveStickerAnywhere(id, serverId, token = null) {
  const local = resolveServerSticker(id, serverId);
  if (local) return local;
  const key = String(id || "").toLowerCase();
  const known = stickers.get(key);
  if (known) return known;
  const url = remoteExpressionUrl("sticker", key);
  if (!url) return null;
  return { id: key, serverId: null, kind: "sticker", name: String(token?.name || ""), url, animated: false, description: null, remote: true };
}

/** Every loaded expression of a kind (picker search over this and other servers). */
export function allLoadedExpressions(kind = "emoji") {
  return [...(kind === "sticker" ? stickers : emojis).values()];
}

/** A server's expressions of a kind, in upload order. */
export function expressionsOfServer(serverId, kind = "emoji") {
  const map = kind === "sticker" ? stickers : emojis;
  const sid = String(serverId || "");
  return [...map.values()].filter((e) => e.serverId === sid);
}

export function subscribeServerExpressions(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function serverExpressionsVersion() {
  return version;
}

/**
 * Split text into strings and server emoji: [{ text } | { emoji, token }]. A token that does
 * not resolve in `serverId` stays text as `:name:`.
 */
export function splitServerEmoji(text, serverId, resolve = resolveServerEmoji) {
  let s = String(text ?? "");
  if (!s.includes("<")) return [{ text: s }];
  // A sticker token inside text (or one that did not resolve) is never drawn here.
  s = s.replace(new RegExp(STICKER_TOKEN_SRC, "g"), (_t, name) => `:${name}:`);
  const out = [];
  let last = 0;
  let pending = "";
  for (const t of parseEmojiTokens(s)) {
    pending += s.slice(last, t.index);
    const emoji = resolve(t.id, serverId, t);
    if (emoji) {
      if (pending) out.push({ text: pending });
      pending = "";
      out.push({ emoji, token: t.token });
    } else {
      pending += `:${t.name}:`;
    }
    last = t.index + t.token.length;
  }
  pending += s.slice(last);
  if (pending) out.push({ text: pending });
  return out.length ? out : [{ text: s }];
}

/** The sticker a message is in `serverId`: { sticker } known, { name } unknown, or null. */
export function serverStickerOf(text, serverId, resolve = resolveServerSticker) {
  const tok = stickerOfText(text);
  if (!tok) return null;
  const sticker = resolve(tok.id, serverId, tok);
  return sticker ? { sticker, name: sticker.name } : { sticker: null, name: tok.name };
}

/** Tests only. */
export function __resetServerExpressions() {
  emojis.clear();
  stickers.clear();
  loaded.clear();
  version = 0;
  remoteBase = null;
}
