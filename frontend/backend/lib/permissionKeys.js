"use strict";

/**
 * Which permission keys the role editor and the channel overrides editor may write, and how
 * a role's flag map is turned into bits (roles v2, Dec 2026).
 *
 * Two generations of clients talk to the same API:
 * - legacy (every app before roles v2): reads `editablePermissions` / `editableKeys` and
 *   always sends the whole legacy list in its flag map (inherit keys omitted for overrides);
 * - v2: reads `editablePermissionsV2` / `editableKeysV2` and sends `keysVersion: 2` on an
 *   override PUT. v2 adds MANAGE_EMOJIS_AND_STICKERS and SEND_VOICE_MESSAGES (checked by the
 *   server, never grantable before) and widens category overrides to every text + voice key.
 *
 * A legacy client never names a v2-only key, so those bits keep their stored value whenever
 * a legacy client saves (otherwise saving @everyone from an old app would silently strip
 * SEND_VOICE_MESSAGES, which every server has on @everyone).
 */

const { Permissions } = require("./serverPermissions");

/** Permission keys editable in the role UI (legacy clients). Order kept for old apps. */
const EDITABLE_PERMISSION_KEYS = [
  "VIEW_CHANNEL",
  "SEND_MESSAGES",
  "MANAGE_MESSAGES",
  "MANAGE_CHANNELS",
  "MANAGE_GUILD",
  "MANAGE_ROLES",
  "USE_APPLICATION_COMMANDS",
  "CREATE_INSTANT_INVITE",
  "KICK_MEMBERS",
  "BAN_MEMBERS",
  "MODERATE_MEMBERS",
  "CHANGE_NICKNAME",
  "MANAGE_NICKNAMES",
  "VIEW_AUDIT_LOG",
  "MENTION_EVERYONE",
  "ATTACH_FILES",
  "EMBED_LINKS",
  "ADD_REACTIONS",
  "READ_MESSAGE_HISTORY",
  "CONNECT",
  "SPEAK",
  "REQUEST_TO_SPEAK",
  "PRIORITY_SPEAKER",
  "STREAM",
  "MUTE_MEMBERS",
  "DEAFEN_MEMBERS",
  "MOVE_MEMBERS",
  "CREATE_EVENTS",
  "MANAGE_EVENTS",
  "ADMINISTRATOR",
];

/** Keys only v2 clients show and write (H5, H6 of the roles analysis). */
const V2_ONLY_ROLE_KEYS = ["MANAGE_EMOJIS_AND_STICKERS", "SEND_VOICE_MESSAGES"];

const EDITABLE_PERMISSION_KEYS_V2 = [...EDITABLE_PERMISSION_KEYS.slice(0, -1), ...V2_ONLY_ROLE_KEYS, "ADMINISTRATOR"];

const TEXT_KEYS = [
  "VIEW_CHANNEL",
  "SEND_MESSAGES",
  "MANAGE_MESSAGES",
  "CREATE_INSTANT_INVITE",
  "MENTION_EVERYONE",
  "ATTACH_FILES",
  "EMBED_LINKS",
  "ADD_REACTIONS",
  "READ_MESSAGE_HISTORY",
];
const VOICE_KEYS = [
  "VIEW_CHANNEL",
  "CONNECT",
  "SPEAK",
  "PRIORITY_SPEAKER",
  "STREAM",
  "MUTE_MEMBERS",
  "DEAFEN_MEMBERS",
  "MOVE_MEMBERS",
  "CREATE_INSTANT_INVITE",
];
const STAGE_KEYS = [
  "VIEW_CHANNEL",
  "CONNECT",
  "REQUEST_TO_SPEAK",
  "PRIORITY_SPEAKER",
  "SPEAK",
  "STREAM",
  "MUTE_MEMBERS",
  "DEAFEN_MEMBERS",
  "MOVE_MEMBERS",
  "CREATE_INSTANT_INVITE",
];

/** Channel overwrite keys by channel type, legacy clients (Discord-like subset). */
const CHANNEL_OVERRIDE_KEYS = {
  text: TEXT_KEYS,
  voice: VOICE_KEYS,
  stage: STAGE_KEYS,
  category: ["VIEW_CHANNEL", "CONNECT", "SPEAK", "SEND_MESSAGES", "CREATE_INSTANT_INVITE"],
  announcement: TEXT_KEYS,
};

function union(...lists) {
  const out = [];
  for (const list of lists) for (const k of list) if (!out.includes(k)) out.push(k);
  return out;
}

const TEXT_KEYS_V2 = union(TEXT_KEYS.slice(0, 2), ["SEND_VOICE_MESSAGES"], TEXT_KEYS.slice(2));

/**
 * v2: voice messages can be turned off per channel, and a category can carry every rule its
 * synced channels use (H12: "no attachments in this category" was impossible).
 */
const CHANNEL_OVERRIDE_KEYS_V2 = {
  text: TEXT_KEYS_V2,
  voice: VOICE_KEYS,
  stage: STAGE_KEYS,
  category: union(TEXT_KEYS_V2, VOICE_KEYS, STAGE_KEYS),
  announcement: TEXT_KEYS_V2,
};

function maskOf(keys) {
  return keys.reduce((acc, key) => (Permissions[key] != null ? acc | Permissions[key] : acc), 0n);
}

const EDITABLE_PERMISSION_MASK = maskOf(EDITABLE_PERMISSION_KEYS);
const EDITABLE_PERMISSION_MASK_V2 = maskOf(EDITABLE_PERMISSION_KEYS_V2);

function toBig(value) {
  if (value == null) return 0n;
  return typeof value === "bigint" ? value : BigInt(value);
}

/**
 * Parse role permission input.
 * - object flags: the bits of the keys it names (v2 list). ADMINISTRATOR no longer switches
 *   every other bit on (roles v2): the role keeps exactly the bits the editor shows, and
 *   ADMINISTRATOR grants everything at check time anyway. A legacy client turning Yönetici
 *   on sends every flag true itself, so it stores the same bits as before.
 * - number / string: a bigint bitfield (states every editable bit).
 * With `existingBits`, every bit the input does not state keeps its stored value: the
 * non-editable ones (USE_VAD, ...) and, for a flag map, the editable keys it leaves out
 * (a legacy client never sends the v2-only keys).
 */
function parsePermissionsInput(raw, existingBits = null) {
  if (raw == null) return null;
  let parsed = 0n;
  let stated = 0n;
  if (typeof raw === "object" && !Array.isArray(raw)) {
    for (const key of EDITABLE_PERMISSION_KEYS_V2) {
      if (Permissions[key] == null) continue;
      if (!Object.prototype.hasOwnProperty.call(raw, key)) continue;
      stated |= Permissions[key];
      if (raw[key]) parsed |= Permissions[key];
    }
  } else {
    try {
      parsed = toBig(raw);
    } catch {
      return null;
    }
    stated = EDITABLE_PERMISSION_MASK_V2;
  }
  if (existingBits == null) return parsed;
  let existing;
  try {
    existing = toBig(existingBits);
  } catch {
    existing = 0n;
  }
  return (existing & ~stated) | (parsed & stated);
}

/** `editableKeys` for a channel type: legacy list or the v2 one. */
function overrideKeysFor(type, v2 = false) {
  const table = v2 ? CHANNEL_OVERRIDE_KEYS_V2 : CHANNEL_OVERRIDE_KEYS;
  return table[type] || table.text;
}

/**
 * Bits a legacy override PUT cannot see for this channel type: they keep the stored row's
 * allow / deny (a v2 client may have set "Sesli mesaj gönder: Reddet" there).
 */
function legacyHiddenOverrideMask(type) {
  return maskOf(overrideKeysFor(type, true)) & ~maskOf(overrideKeysFor(type, false));
}

/** Is this override request from a v2 editor? */
function isV2OverrideRequest(body) {
  return Number(body?.keysVersion) >= 2;
}

module.exports = {
  EDITABLE_PERMISSION_KEYS,
  EDITABLE_PERMISSION_KEYS_V2,
  V2_ONLY_ROLE_KEYS,
  EDITABLE_PERMISSION_MASK,
  EDITABLE_PERMISSION_MASK_V2,
  CHANNEL_OVERRIDE_KEYS,
  CHANNEL_OVERRIDE_KEYS_V2,
  parsePermissionsInput,
  overrideKeysFor,
  legacyHiddenOverrideMask,
  isV2OverrideRequest,
  maskOf,
};
