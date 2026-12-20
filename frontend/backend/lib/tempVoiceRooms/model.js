"use strict";

/**
 * Geçici sesli odalar (owner pick draft A "Kanalın altında açılan odalar",
 * docs/design/temp-voice-rooms/). Pure rules, no I/O (model.selftest.cjs):
 *
 *   creator config    normalizeConfig / configOf (server_channels.temp_creator jsonb)
 *   room names        renderName ({ad}, {oyun}, {sayı}; Turkish genitive after {ad}'in)
 *   room numbers      nextNumber
 *   owner hand-off    pickNextOwner (longest in the room first)
 *   closing           closeDelayMs (empty mode, never shorter than the 0.6 s fade)
 *   owner rights      ownerMay
 *   access rows       accessRows (room overwrites: the creator's rules + lock / hide + allow list)
 *   payload           publicTempFields (what publicChannel adds for creators and rooms)
 *   sweeper           sweepVerdict
 *
 * A creator is a voice channel with temp_creator set. A room is a voice channel with
 * temp_room = true; its own overwrites are a copy of the creator's effective rules (the
 * creator's own, or its category's when it has none), so whoever cannot see the creator
 * cannot see its rooms. Locking strips CONNECT, hiding strips VIEW_CHANNEL from every copied
 * allow and denies it to @everyone; the owner, invited people and the people already in the
 * room keep both through their own member rows.
 */

const { Permissions, fromPgBigint, toPgBigint } = require("../serverPermissions");

const EMPTY_MODES = Object.freeze({ now: 0, "30s": 30_000, "5m": 300_000 });
const PLACEMENTS = Object.freeze(["below", "category"]);
const PERM_KEYS = Object.freeze(["rename", "limit", "lock", "kick", "transfer", "hide"]);
const DEFAULT_PERMS = Object.freeze({ rename: true, limit: true, lock: true, kick: true, transfer: true, hide: false });

const LIMITS = Object.freeze({
  roomsPerServer: 20,
  roomsPerCreator: 20,
  userLimitMax: 99,
  templateMax: 60,
  nameMin: 1,
  nameMax: 100,
  invitedMax: 25,
  fadeMs: 600,
  /** A room opened from the list waits this long for its owner's seat before it closes. */
  pendingJoinMs: 30_000,
  creates: { windowMs: 10 * 60_000, max: 6 },
  actions: { windowMs: 60_000, max: 30 },
  configWrites: { windowMs: 10 * 60_000, max: 30 },
});

/**
 * Name tags and the default room name per app language (the settings form shows the tags of
 * the reader's language; the client mirror is src/lib/tempVoiceRooms.js TAG_ALIASES and the
 * tvr.tpl.* strings, kept equal by its selftest). Every language's tag is accepted in every
 * template, so a server set up in Turkish keeps working for a German admin and the other way.
 */
const LOCALE_TAGS = Object.freeze({
  tr: Object.freeze({ name: "{ad}", game: "{oyun}", number: "{say\u0131}", template: "{ad}'in odas\u0131" }),
  en: Object.freeze({ name: "{name}", game: "{game}", number: "{number}", template: "{name}'s room" }),
  de: Object.freeze({ name: "{name}", game: "{spiel}", number: "{nummer}", template: "Raum von {name}" }),
  es: Object.freeze({ name: "{nombre}", game: "{juego}", number: "{n\u00famero}", template: "Sala de {nombre}" }),
  fr: Object.freeze({ name: "{nom}", game: "{jeu}", number: "{num\u00e9ro}", template: "Salon de {nom}" }),
  "pt-BR": Object.freeze({ name: "{nome}", game: "{jogo}", number: "{n\u00famero}", template: "Sala de {nome}" }),
  ru: Object.freeze({ name: "{\u0438\u043c\u044f}", game: "{\u0438\u0433\u0440\u0430}", number: "{\u043d\u043e\u043c\u0435\u0440}", template: "\u041a\u043e\u043c\u043d\u0430\u0442\u0430: {\u0438\u043c\u044f}" }),
});
const uniq = (list) => [...new Set(list)];
/** Every accepted spelling of each tag (all languages), Turkish first. */
const TAG_ALIASES = Object.freeze({
  name: Object.freeze(uniq(Object.values(LOCALE_TAGS).map((l) => l.name))),
  game: Object.freeze(uniq(Object.values(LOCALE_TAGS).map((l) => l.game))),
  number: Object.freeze(uniq(Object.values(LOCALE_TAGS).map((l) => l.number))),
});
const TOKENS = Object.freeze([...TAG_ALIASES.name, ...TAG_ALIASES.game, ...TAG_ALIASES.number]);
const DEFAULT_TEMPLATE = LOCALE_TAGS.tr.template;
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const alt = (list) => list.map(escapeRe).join("|");
// One regex for every tag; "{ad}'in" (Turkish genitive) is only ever the Turkish name tag.
const TAG_RE = new RegExp(`\\{ad\\}'(?:n?[i\u0131u\u00fc]n)|${alt(TOKENS)}`, "g");
const GAME_GAP_RE = new RegExp(`\\s*[\u00b7\\-|:,/]?\\s*(?:${alt(TAG_ALIASES.game)})\\s*`, "g");
const GAME_TAGS = new Set(TAG_ALIASES.game);
const NUMBER_TAGS = new Set(TAG_ALIASES.number);
const NAME_TAGS = new Set(TAG_ALIASES.name);

/** Default room name for an app language (Turkish when unknown). */
function defaultTemplateFor(lang) {
  return (LOCALE_TAGS[lang] || LOCALE_TAGS[String(lang || "").split("-")[0]] || LOCALE_TAGS.tr).template;
}

function cleanText(value, max) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function sameId(a, b) {
  return a != null && b != null && String(a).toLowerCase() === String(b).toLowerCase();
}

/**
 * Validate a creator config from the settings form. Returns { ok, config } or
 * { ok: false, error } with error = template_required | template_too_long | template_no_token |
 * bad_placement | category_required | bad_limit | bad_empty_mode.
 */
function normalizeConfig(input = {}, { defaultTemplate = DEFAULT_TEMPLATE, lang = null } = {}) {
  if (lang) defaultTemplate = defaultTemplateFor(lang);
  const src = input && typeof input === "object" ? input : {};
  const rawTemplate = src.template == null ? defaultTemplate : src.template;
  const template = cleanText(rawTemplate, 200);
  if (!template) return { ok: false, error: "template_required" };
  if (template.length > LIMITS.templateMax) return { ok: false, error: "template_too_long" };
  if (!TOKENS.some((tok) => template.includes(tok))) return { ok: false, error: "template_no_token" };
  const placement = src.placement == null ? "below" : String(src.placement);
  if (!PLACEMENTS.includes(placement)) return { ok: false, error: "bad_placement" };
  const categoryId = placement === "category" ? (src.categoryId ? String(src.categoryId) : null) : null;
  if (placement === "category" && !categoryId) return { ok: false, error: "category_required" };
  const limitRaw = src.userLimit == null || src.userLimit === "" ? 0 : Number(src.userLimit);
  if (!Number.isInteger(limitRaw) || limitRaw < 0 || limitRaw > LIMITS.userLimitMax) return { ok: false, error: "bad_limit" };
  const emptyMode = src.emptyMode == null ? "now" : String(src.emptyMode);
  if (!Object.prototype.hasOwnProperty.call(EMPTY_MODES, emptyMode)) return { ok: false, error: "bad_empty_mode" };
  const perms = {};
  const given = src.perms && typeof src.perms === "object" ? src.perms : {};
  for (const key of PERM_KEYS) perms[key] = given[key] == null ? DEFAULT_PERMS[key] : given[key] === true;
  return { ok: true, config: { template, placement, categoryId, userLimit: limitRaw, emptyMode, perms } };
}

/** The stored config of a creator row (tolerant of hand edits), or null for any other channel. */
function configOf(row) {
  const raw = row?.temp_creator;
  if (!raw || typeof raw !== "object" || row?.temp_room) return null;
  const parsed = normalizeConfig(raw);
  if (parsed.ok) return parsed.config;
  // A broken row still behaves as a creator with the defaults (never a plain voice channel).
  return normalizeConfig({}).config;
}

function isTempRoom(row) {
  return Boolean(row && row.temp_room === true);
}

/**
 * Room name from the template. {ad} = display name, {oyun} = current game (left out with the
 * separator before it when unknown or hidden), {sayı} = room number. "{ad}'in" takes the
 * Turkish genitive of the name ("Deniz'in", "Kaan'ın", "Ayşe'nin").
 */
function renderName(template, { name = "", game = "", number = 1 } = {}) {
  const { trGenitive } = require("../trSuffix");
  const who = cleanText(name, 60) || "Oda";
  const g = cleanText(game, 40);
  let tpl = String(template || DEFAULT_TEMPLATE);
  // No game: the tag goes with the separator before it ("Zeynep · {oyun}" -> "Zeynep").
  if (!g) tpl = tpl.replace(GAME_GAP_RE, " ");
  const num = String(Math.max(1, Number(number) || 1));
  // One pass over the template: a "{oyun}" typed into a name or a game stays text.
  let out = tpl.replace(TAG_RE, (tag) => {
    if (GAME_TAGS.has(tag)) return g;
    if (NUMBER_TAGS.has(tag)) return num;
    if (NAME_TAGS.has(tag)) return who;
    return trGenitive(who); // {ad}'in / {ad}'nin / {ad}'ın ...
  });
  out = cleanText(out, LIMITS.nameMax);
  return out || who;
}

/** Smallest free room number for a creator (1, 2, 3 ...). */
function nextNumber(taken = []) {
  const set = new Set((taken || []).map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0));
  let n = 1;
  while (set.has(n)) n += 1;
  return n;
}

/**
 * Who gets the room when its owner leaves: the person who has been in it the longest
 * (earliest joinedAt, then id for a stable tie-break). null when nobody is left.
 */
function pickNextOwner(participants = [], leaverId = null) {
  const list = (participants || []).filter((p) => p && p.id != null && !sameId(p.id, leaverId));
  if (!list.length) return null;
  list.sort((a, b) => (Number(a.joinedAt) || Infinity) - (Number(b.joinedAt) || Infinity) || String(a.id).localeCompare(String(b.id)));
  return String(list[0].id);
}

/** How long an empty room stays before it is removed (the fade is the floor). */
function closeDelayMs(config) {
  const mode = config?.emptyMode && EMPTY_MODES[config.emptyMode] != null ? config.emptyMode : "now";
  return Math.max(LIMITS.fadeMs, EMPTY_MODES[mode]);
}

/** May the room owner do `action` (rename | limit | lock | kick | transfer | hide)? */
function ownerMay(config, action) {
  const perms = config?.perms || DEFAULT_PERMS;
  if (!PERM_KEYS.includes(action)) return false;
  return perms[action] === true;
}

const ACCESS_BITS = Permissions.VIEW_CHANNEL | Permissions.CONNECT;

/**
 * Overwrite rows of a room (bigint allow / deny, written with toPgBigint by the store).
 *   sourceRows   the creator's effective rows (its own, else its category's)
 *   everyoneRoleId
 *   ownerId      always keeps VIEW + CONNECT
 *   allowIds     invited people + people in the room (keep access through lock / hide)
 *   locked       nobody else may CONNECT
 *   hidden       nobody else may VIEW
 */
function accessRows({ sourceRows = [], everyoneRoleId = null, ownerId = null, allowIds = [], locked = false, hidden = false } = {}) {
  const rows = new Map();
  for (const r of sourceRows || []) {
    if (!r || (r.target_type !== "role" && r.target_type !== "member") || r.target_id == null) continue;
    const key = `${r.target_type}:${String(r.target_id).toLowerCase()}`;
    rows.set(key, {
      target_type: r.target_type,
      target_id: String(r.target_id),
      allow: typeof r.allow === "bigint" ? r.allow : fromPgBigint(r.allow_permissions),
      deny: typeof r.deny === "bigint" ? r.deny : fromPgBigint(r.deny_permissions),
    });
  }
  const strip = (locked ? Permissions.CONNECT : 0n) | (hidden ? Permissions.VIEW_CHANNEL : 0n);
  const keep = new Set([ownerId, ...(allowIds || [])].filter((v) => v != null).map((v) => String(v).toLowerCase()));
  if (strip) {
    for (const row of rows.values()) {
      if (row.target_type === "member" && keep.has(row.target_id.toLowerCase())) continue;
      row.allow &= ~strip;
    }
    if (everyoneRoleId) {
      const key = `role:${String(everyoneRoleId).toLowerCase()}`;
      const cur = rows.get(key) || { target_type: "role", target_id: String(everyoneRoleId), allow: 0n, deny: 0n };
      cur.deny |= strip;
      cur.allow &= ~strip;
      rows.set(key, cur);
    }
  }
  for (const id of keep) {
    const key = `member:${id}`;
    const cur = rows.get(key) || { target_type: "member", target_id: id, allow: 0n, deny: 0n };
    cur.allow |= ACCESS_BITS;
    cur.deny &= ~ACCESS_BITS;
    rows.set(key, cur);
  }
  return [...rows.values()].filter((r) => r.allow !== 0n || r.deny !== 0n);
}

/** Rows ready for server_channel_overrides. */
function toOverrideRows(channelId, rows) {
  return (rows || []).map((r) => ({
    channel_id: channelId,
    target_type: r.target_type,
    target_id: r.target_id,
    allow_permissions: toPgBigint(r.allow),
    deny_permissions: toPgBigint(r.deny),
  }));
}

/** Fields publicChannel adds: tempCreator for a creator, temp for a room, nothing otherwise. */
function publicTempFields(row) {
  if (!row || (row.type !== "voice" && row.type !== "stage")) return {};
  if (isTempRoom(row)) {
    return {
      temp: {
        parentId: row.temp_parent_id || null,
        ownerId: row.temp_owner_id || null,
        locked: Boolean(row.temp_locked),
        hidden: Boolean(row.temp_hidden),
        emptySince: row.temp_empty_since || null,
        number: Number(row.temp_number) || null,
      },
    };
  }
  const cfg = configOf(row);
  if (!cfg) return {};
  return {
    tempCreator: {
      template: cfg.template,
      placement: cfg.placement,
      categoryId: cfg.categoryId,
      userLimit: cfg.userLimit,
      emptyMode: cfg.emptyMode,
      perms: { ...cfg.perms },
    },
  };
}

/**
 * Sweeper verdict for one room seen with no seat (node crash, lost timer):
 *   close  empty for longer than its delay, or empty on two sweeps in a row
 *   wait   otherwise
 */
function sweepVerdict({ room, seated = false, now = Date.now(), seenEmptyBefore = false, delayMs = LIMITS.fadeMs } = {}) {
  if (!room || seated) return "keep";
  const created = Date.parse(room.created_at || "") || 0;
  if (now - created < LIMITS.pendingJoinMs * 2) return "wait";
  const since = Date.parse(room.temp_empty_since || "") || 0;
  if (since && now - since >= delayMs) return "close";
  return seenEmptyBefore ? "close" : "wait";
}

module.exports = {
  EMPTY_MODES,
  PLACEMENTS,
  PERM_KEYS,
  DEFAULT_PERMS,
  DEFAULT_TEMPLATE,
  LIMITS,
  TOKENS,
  LOCALE_TAGS,
  TAG_ALIASES,
  defaultTemplateFor,
  normalizeConfig,
  configOf,
  isTempRoom,
  renderName,
  nextNumber,
  pickNextOwner,
  closeDelayMs,
  ownerMay,
  accessRows,
  toOverrideRows,
  publicTempFields,
  sweepVerdict,
  cleanText,
  sameId,
};
