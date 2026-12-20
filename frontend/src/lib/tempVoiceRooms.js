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
/**
 * Every accepted spelling of each name tag (all app languages; mirror of the server's
 * TAG_ALIASES, checked by the selftest). The tags shown in the form and the default room name
 * come from tvr.tpl.* of the reader's language.
 */
export const TAG_ALIASES = Object.freeze({
  name: Object.freeze(["{ad}", "{name}", "{nombre}", "{nom}", "{nome}", "{\u0438\u043c\u044f}"]),
  game: Object.freeze(["{oyun}", "{game}", "{spiel}", "{juego}", "{jeu}", "{jogo}", "{\u0438\u0433\u0440\u0430}"]),
  number: Object.freeze(["{say\u0131}", "{number}", "{nummer}", "{n\u00famero}", "{num\u00e9ro}", "{\u043d\u043e\u043c\u0435\u0440}"]),
});
export const TOKENS = Object.freeze([...TAG_ALIASES.name, ...TAG_ALIASES.game, ...TAG_ALIASES.number]);
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const alt = (list) => list.map(escapeRe).join("|");
const TAG_RE = new RegExp(`\\{ad\\}'(?:n?[i\u0131u\u00fc]n)|${alt(TOKENS)}`, "g");
const GAME_GAP_RE = new RegExp(`\\s*[\u00b7\\-|:,/]?\\s*(?:${alt(TAG_ALIASES.game)})\\s*`, "g");
const SPLIT_RE = new RegExp(`(${alt(TOKENS)})`);

/** The template cut into text and tag parts (tags of any language), for the form's chips. */
export function splitTemplate(template) {
  return String(template || "").split(SPLIT_RE).filter(Boolean).map((p) => ({ text: p, tag: TOKENS.includes(p) }));
}

/** "[ad]'in odası" (catalog form, safe from the message formatter) -> "{ad}'in odası". */
export function tagsFromCatalog(text) {
  return String(text || "").replace(/\[([^\]\s]+)\]/g, "{$1}");
}

/** The name tags of the reader's language, from tvr.tpl.* (falls back to the Turkish ones). */
export function localTags(t) {
  const pick = (key, fallback) => {
    const raw = typeof t === "function" ? t(key) : "";
    const v = raw && raw !== key ? `{${raw}}` : "";
    return v && TOKENS.includes(v) ? v : fallback;
  };
  return [pick("tvr.tpl.name", "{ad}"), pick("tvr.tpl.game", "{oyun}"), pick("tvr.tpl.number", "{say\u0131}")];
}

/** Default room name in the reader's language (tvr.tpl.default). */
export function localDefaultTemplate(t) {
  const raw = typeof t === "function" ? t("tvr.tpl.default") : "";
  const v = raw && raw !== "tvr.tpl.default" ? tagsFromCatalog(raw) : "";
  return v && !templateError(v) ? v : DEFAULT_TEMPLATE;
}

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
  if (!g) tpl = tpl.replace(GAME_GAP_RE, " ");
  const num = String(Math.max(1, Number(number) || 1));
  // One pass over the template, like the server: tags inside a name or a game stay text.
  const out = tpl.replace(TAG_RE, (tag) => {
    if (TAG_ALIASES.game.includes(tag)) return g;
    if (TAG_ALIASES.number.includes(tag)) return num;
    if (TAG_ALIASES.name.includes(tag)) return who;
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
export function configFrom(channel, { defaultTemplate = DEFAULT_TEMPLATE } = {}) {
  const c = channel?.tempCreator || {};
  return {
    template: c.template || defaultTemplate,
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

/** A room opened from the list waits this long for its owner's seat (server LIMITS.pendingJoinMs). */
export const PENDING_JOIN_MS = 30_000;
/** How long a join waits for the socket to come back: inside the room's wait, with a margin. */
export const JOIN_RECONNECT_WAIT_MS = PENDING_JOIN_MS - 5_000;

/**
 * Run `attempt()` (the voice join; it answers false when it could not start because the socket
 * is down) now, or once the socket connects again within `waitMs`. One retry only; when the
 * socket does not come back in time (or the retry cannot start either) `onGiveUp()` runs, so the
 * person gets a "Tekrar dene" card instead of a room that closes in silence. Returns cancel().
 */
export function joinWhenConnected(socket, attempt, {
  waitMs = JOIN_RECONNECT_WAIT_MS, onGiveUp = null, setTimer = setTimeout, clearTimer = clearTimeout,
} = {}) {
  let state = "run"; // run | wait | done
  let timer = null;
  const stop = () => {
    state = "done";
    socket?.off?.("connect", onConnect);
    if (timer != null) clearTimer(timer);
    timer = null;
  };
  const giveUp = () => {
    if (state === "done") return;
    stop();
    onGiveUp?.();
  };
  const retry = () => {
    stop();
    Promise.resolve()
      .then(() => attempt())
      .then((r) => { if (r === false) onGiveUp?.(); }, () => {});
  };
  function onConnect() {
    if (state === "wait") retry();
  }
  const wait = () => {
    if (state !== "run") return;
    state = "wait";
    if (!socket?.on) return giveUp();
    socket.on("connect", onConnect);
    timer = setTimer(giveUp, waitMs);
    if (socket.connected) retry(); // came back between the first try and the listener
  };
  Promise.resolve()
    .then(() => (socket?.connected ? attempt() : false))
    .then((r) => {
      if (state !== "run") return;
      if (r === false) wait();
      else stop();
    }, () => { if (state === "run") stop(); });
  return () => { if (state !== "done") stop(); };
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
