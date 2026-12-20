/**
 * Geçici sesli odalar (draft A "Discord gibi", docs/design/temp-voice-rooms/): pure client rules.
 * The server decides everything (backend/lib/tempVoiceRooms/model.js); this file only arranges
 * the channel list, reads a room's state and mirrors the name template for the settings preview.
 *
 *   creator  channel with `tempCreator` { template, placement, categoryId, userLimit, emptyMode, perms }
 *   room     channel with `temp` { parentId, ownerId, locked, hidden, emptySince }
 */
import { trGenitive } from "./trSuffix.js";

export const TVR_EVENTS = Object.freeze({
  open: "descall:temp-room-open",
  settings: "descall:temp-room-settings",
  creatorSettings: "descall:temp-creator-settings",
});

export const EMPTY_MODES = Object.freeze(["now", "30s", "5m"]);
export const EMPTY_MS = Object.freeze({ now: 0, "30s": 30_000, "5m": 300_000 });
export const PERM_KEYS = Object.freeze(["rename", "limit", "lock", "kick", "transfer", "hide"]);
export const DEFAULT_PERMS = Object.freeze({ rename: true, limit: true, lock: true, kick: true, transfer: true, hide: false });
export const DEFAULT_TEMPLATE = "{ad}'in odas\u0131";
export const TOKENS = Object.freeze(["{ad}", "{oyun}", "{say\u0131}"]);
export const USER_LIMIT_MAX = 99;
export const ROOMS_PER_SERVER = 20;
/** The fade before an empty room leaves the list (server LIMITS.fadeMs). */
export const FADE_MS = 600;

export const sameId = (a, b) => a != null && b != null && String(a).toLowerCase() === String(b).toLowerCase();

export function isTempRoom(ch) {
  return Boolean(ch && ch.temp && typeof ch.temp === "object" && (ch.type === "voice" || ch.type === "stage"));
}

export function isTempCreator(ch) {
  return Boolean(ch && !isTempRoom(ch) && ch.tempCreator && typeof ch.tempCreator === "object");
}

export function isRoomOwner(room, userId) {
  return isTempRoom(room) && sameId(room.temp.ownerId, userId);
}

/** The owner may do `action` in a room of this creator (missing config = defaults). */
export function ownerMay(creator, action) {
  const perms = { ...DEFAULT_PERMS, ...(creator?.tempCreator?.perms || {}) };
  return Boolean(perms[action]);
}

/**
 * One parent's children (already sorted by position) with every room placed right under its
 * creator. Creators get `tvrRooms` (their rooms in this list), rooms `tvrLast` (last of the
 * branch, the line ends there) and `tvrNested` (drawn indented). A room whose creator is in
 * another category stays where it is, drawn flat.
 */
export function arrangeTempRooms(children = []) {
  const list = Array.isArray(children) ? children : [];
  const creators = new Map();
  for (const c of list) if (isTempCreator(c)) creators.set(String(c.id).toLowerCase(), c);
  const byCreator = new Map();
  const loose = [];
  for (const c of list) {
    if (!isTempRoom(c)) continue;
    const key = String(c.temp.parentId || "").toLowerCase();
    if (creators.has(key)) {
      if (!byCreator.has(key)) byCreator.set(key, []);
      byCreator.get(key).push(c);
    } else loose.push(c.id);
  }
  const out = [];
  for (const c of list) {
    if (isTempRoom(c) && !loose.includes(c.id)) continue;
    if (isTempCreator(c)) {
      const rooms = (byCreator.get(String(c.id).toLowerCase()) || []).slice().sort(roomOrder);
      out.push({ ...c, tvrRooms: rooms.length });
      const emptyMode = c.tempCreator.emptyMode || "now";
      rooms.forEach((r, i) => out.push({ ...r, tvrNested: true, tvrLast: i === rooms.length - 1, tvrEmptyMode: emptyMode }));
    } else if (isTempRoom(c)) {
      out.push({ ...c, tvrNested: false, tvrLast: true });
    } else out.push(c);
  }
  return out;
}

/** Rooms in the order they were opened (number, then name). */
function roomOrder(a, b) {
  const na = Number(a.temp?.number) || 0;
  const nb = Number(b.temp?.number) || 0;
  if (na !== nb) return na - nb;
  return String(a.createdAt || a.name || "").localeCompare(String(b.createdAt || b.name || ""));
}

/** { count, limit, full, locked } for a room row / header. */
export function roomState(room, members = []) {
  const count = Array.isArray(members) ? members.length : Number(members) || 0;
  const limit = Number(room?.userLimit) || 0;
  return {
    count,
    limit,
    full: limit > 0 && count >= limit,
    locked: Boolean(room?.temp?.locked),
    hidden: Boolean(room?.temp?.hidden),
  };
}

/**
 * none     people inside, or no empty mark
 * empty    nobody left and the room waits for its delay ("boş")
 * closing  the last FADE_MS before it closes: struck through, collapsing
 */
export function closingState(room, members = [], creator = null, now = Date.now()) {
  if (!isTempRoom(room) || (Array.isArray(members) && members.length > 0)) return "none";
  const since = room.temp.emptySince ? Date.parse(room.temp.emptySince) : NaN;
  if (!Number.isFinite(since)) return "empty"; // nobody inside yet / the server's mark is on its way
  const delay = EMPTY_MS[creator?.tempCreator?.emptyMode || room.tvrEmptyMode] ?? 0;
  return now >= since + Math.max(0, delay - FADE_MS) - 50 ? "closing" : "empty";
}

/** A full and locked room folds into one line: faces + "dolu · kilitli" (draft A). */
export function foldsFull(room, members = []) {
  const s = roomState(room, members);
  return s.full && s.locked && s.count > 0;
}

/** Mirror of the server's renderName, for the settings preview only. */
export function previewName(template, { name = "Deniz", game = "", number = 1 } = {}) {
  const who = String(name || "").trim() || "Oda";
  const g = String(game || "").trim();
  let tpl = String(template || DEFAULT_TEMPLATE);
  if (!g) tpl = tpl.replace(/\s*[·\-|:,/]?\s*\{oyun\}\s*/g, " ");
  const num = String(Math.max(1, Number(number) || 1));
  // One pass over the template, like the server: tags inside a name or a game stay text.
  const out = tpl.replace(/\{ad\}'(?:n?[i\u0131u\u00fc]n)|\{ad\}|\{oyun\}|\{say\u0131\}/g, (tag) => {
    if (tag === "{oyun}") return g;
    if (tag === "{say\u0131}") return num;
    if (tag === "{ad}") return who;
    return trGenitive(who);
  });
  return out.replace(/\s+/g, " ").trim().slice(0, 100) || who;
}

/** Template checks the server also runs (normalizeConfig): returns an error code or "". */
export function templateError(template) {
  const s = String(template || "").trim();
  if (!s) return "template_required";
  if (s.length > 60) return "template_too_long";
  if (!TOKENS.some((t) => s.includes(t))) return "template_no_token";
  return "";
}

/** The form's config shape from a creator channel (or the defaults for a new one). */
export function configFrom(channel) {
  const c = channel?.tempCreator || {};
  return {
    template: c.template || DEFAULT_TEMPLATE,
    placement: c.placement === "category" ? "category" : "below",
    categoryId: c.categoryId || null,
    userLimit: Number.isInteger(c.userLimit) ? c.userLimit : 5,
    emptyMode: EMPTY_MODES.includes(c.emptyMode) ? c.emptyMode : "now",
    perms: { ...DEFAULT_PERMS, ...(c.perms || {}) },
  };
}

export function clampLimit(n) {
  const v = Math.round(Number(n) || 0);
  return Math.max(0, Math.min(USER_LIMIT_MAX, v));
}

/** "3 / 5", "3" (no limit). */
export function countText(count, limit) {
  return limit > 0 ? `${count}/${limit}` : String(count);
}

export function requestTempRoomOpen(serverId, creator) {
  if (typeof window === "undefined" || !serverId || !creator?.id) return;
  window.dispatchEvent(new CustomEvent(TVR_EVENTS.open, { detail: { serverId, creator } }));
}

export function requestTempRoomSettings(serverId, roomId, anchor = null) {
  if (typeof window === "undefined" || !serverId || !roomId) return;
  const rect = anchor?.getBoundingClientRect?.() || null;
  window.dispatchEvent(new CustomEvent(TVR_EVENTS.settings, { detail: { serverId, roomId, rect } }));
}

/** Server error code -> tvr.err.* key for the toasts. */
export function errorKeyFor(code) {
  const map = {
    ROOMS_FULL: "tvr.err.roomsFull",
    RATE_LIMITED: "tvr.err.rateLimited",
    NOT_ROOM_OWNER: "tvr.err.notOwner",
    OWNER_RIGHT_OFF: "tvr.err.rightOff",
    NOT_IN_ROOM: "tvr.err.notInRoom",
    HIERARCHY: "tvr.err.hierarchy",
    ROOM_LOCKED: "tvr.err.locked",
    TEMP_CREATOR: "tvr.err.creatorJoin",
    not_ready: "tvr.err.notReady",
    template_required: "tvr.err.templateRequired",
    template_too_long: "tvr.err.templateLong",
    template_no_token: "tvr.err.templateToken",
    category_required: "tvr.err.categoryRequired",
    BAD_CATEGORY: "tvr.err.categoryRequired",
    MAX_CHANNELS: "tvr.err.maxChannels",
    TIMED_OUT: "tvr.err.timedOut",
    INVITES_FULL: "tvr.err.invitesFull",
    INVALID_USER_LIMIT: "tvr.err.limitBad",
    bad_limit: "tvr.err.limitBad",
    NAME_REQUIRED: "tvr.err.nameRequired",
  };
  return map[code] || "tvr.err.generic";
}
