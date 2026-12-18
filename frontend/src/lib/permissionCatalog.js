/**
 * Roles v2 (Dec 2026, owner pick draft A + B's search and "3 / 6 açık" counters,
 * /mnt/project-files/descall-report/toplu-surum/12-rol-izinleri): the ONE permission catalog.
 * The desktop role editor, the channel overrides modal and the iPhone hub read groups, order,
 * names (`rperm.p.<KEY>.t`), one-line descriptions (`rperm.p.<KEY>.d`) and flags from here.
 * A new grantable permission = an entry here + 7 locales + the backend v2 list (one PR).
 * The server's list stays the filter of what is editable; a key the catalog lacks lands in
 * the "Diğer" group with a readable fallback name, never as a raw key.
 */
import { foldTr } from "./friendFilter.js";
import { PERM_BITS, bitsFromPermissions } from "./serverPermissions.js";

/** Groups in display order; `icon` is an export name of components/ui/Icon.jsx. */
export const PERM_GROUPS = [
  { id: "general", icon: "Settings", keys: ["VIEW_CHANNEL", "MANAGE_CHANNELS", "MANAGE_ROLES", "MANAGE_EMOJIS_AND_STICKERS", "VIEW_AUDIT_LOG", "MANAGE_GUILD"] },
  { id: "members", icon: "Users", keys: ["CREATE_INSTANT_INVITE", "CHANGE_NICKNAME", "MANAGE_NICKNAMES", "KICK_MEMBERS", "BAN_MEMBERS", "MODERATE_MEMBERS"] },
  { id: "text", icon: "MessageSquare", keys: ["SEND_MESSAGES", "SEND_VOICE_MESSAGES", "EMBED_LINKS", "ATTACH_FILES", "ADD_REACTIONS", "MENTION_EVERYONE", "MANAGE_MESSAGES", "READ_MESSAGE_HISTORY", "USE_APPLICATION_COMMANDS"] },
  { id: "voice", icon: "Volume2", keys: ["CONNECT", "SPEAK", "STREAM", "PRIORITY_SPEAKER", "REQUEST_TO_SPEAK", "MUTE_MEMBERS", "DEAFEN_MEMBERS", "MOVE_MEMBERS"] },
  { id: "events", icon: "Calendar", keys: ["CREATE_EVENTS", "MANAGE_EVENTS"] },
  { id: "advanced", icon: "ShieldWarning", keys: ["ADMINISTRATOR"] },
];

/** Moderation powers: a yellow shield next to the name. */
export const RISK_KEYS = new Set([
  "MANAGE_CHANNELS", "MANAGE_ROLES", "MANAGE_GUILD", "KICK_MEMBERS", "BAN_MEMBERS", "MODERATE_MEMBERS",
  "MENTION_EVERYONE", "MANAGE_MESSAGES", "MUTE_MEMBERS", "DEAFEN_MEMBERS", "MOVE_MEMBERS",
]);

/** Granted for the first time in roles v2 ("Yeni" tag). */
export const NEW_KEYS = new Set(["MANAGE_EMOJIS_AND_STICKERS", "SEND_VOICE_MESSAGES"]);

/** Never on @everyone (backend EVERYONE_PRIVILEGE_BITS). */
export const EVERYONE_LOCKED_KEYS = new Set([
  "ADMINISTRATOR", "MANAGE_ROLES", "MANAGE_GUILD", "MANAGE_CHANNELS", "KICK_MEMBERS", "BAN_MEMBERS", "MODERATE_MEMBERS",
]);

/** Keys a v2 role editor may show when the server sends no list (old backend: legacy 30). */
export const LEGACY_ROLE_KEYS = [
  "VIEW_CHANNEL", "SEND_MESSAGES", "MANAGE_MESSAGES", "MANAGE_CHANNELS", "MANAGE_GUILD", "MANAGE_ROLES",
  "USE_APPLICATION_COMMANDS", "CREATE_INSTANT_INVITE", "KICK_MEMBERS", "BAN_MEMBERS", "MODERATE_MEMBERS",
  "CHANGE_NICKNAME", "MANAGE_NICKNAMES", "VIEW_AUDIT_LOG", "MENTION_EVERYONE", "ATTACH_FILES", "EMBED_LINKS",
  "ADD_REACTIONS", "READ_MESSAGE_HISTORY", "CONNECT", "SPEAK", "REQUEST_TO_SPEAK", "PRIORITY_SPEAKER", "STREAM",
  "MUTE_MEMBERS", "DEAFEN_MEMBERS", "MOVE_MEMBERS", "CREATE_EVENTS", "MANAGE_EVENTS", "ADMINISTRATOR",
];

const GROUP_OF = new Map();
for (const g of PERM_GROUPS) for (const k of g.keys) GROUP_OF.set(k, g.id);
const ORDER = PERM_GROUPS.flatMap((g) => g.keys);

export function permGroupOf(key) {
  return GROUP_OF.get(key) || "other";
}

/** Every catalog key, in display order. */
export function catalogKeys() {
  return ORDER.slice();
}

/** The role editor's keys from a GET /roles answer: v2 list, else the legacy list. */
export function roleKeysFromResponse(res) {
  const v2 = Array.isArray(res?.editablePermissionsV2) ? res.editablePermissionsV2 : null;
  if (v2 && v2.length) return { keys: v2, v2: true };
  const legacy = Array.isArray(res?.editablePermissions) && res.editablePermissions.length ? res.editablePermissions : LEGACY_ROLE_KEYS;
  return { keys: legacy, v2: false };
}

/** The override editor's keys from a GET overrides answer. */
export function overrideKeysFromResponse(res) {
  const v2 = Array.isArray(res?.editableKeysV2) ? res.editableKeysV2 : null;
  if (v2 && v2.length) return { keys: v2, v2: true };
  return { keys: Array.isArray(res?.editableKeys) ? res.editableKeys : [], v2: false };
}

/**
 * Group the editable keys in catalog order. Keys outside the catalog go to "other" (last but
 * before "advanced"); ADMINISTRATOR is always the advanced group, alone.
 */
export function groupKeys(keys) {
  const set = new Set(keys || []);
  const out = [];
  for (const g of PERM_GROUPS) {
    if (g.id === "advanced") continue;
    const ks = g.keys.filter((k) => set.has(k));
    if (ks.length) out.push({ id: g.id, icon: g.icon, keys: ks });
  }
  const other = (keys || []).filter((k) => !GROUP_OF.has(k));
  if (other.length) out.push({ id: "other", icon: "Info", keys: other });
  if (set.has("ADMINISTRATOR")) out.push({ id: "advanced", icon: "ShieldWarning", keys: ["ADMINISTRATOR"] });
  return out;
}

/** Readable fallback for a key with no translation: "MANAGE_THREADS" -> "Manage threads". */
export function humanizeKey(key) {
  const s = String(key || "").toLowerCase().replace(/_/g, " ").trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : "";
}

/** Name / description of a key through t(); never a raw key. */
export function permName(t, key) {
  const id = `rperm.p.${key}.t`;
  const v = t(id);
  if (v && v !== id) return v;
  const hub = t(`svh.p_${key}`);
  if (hub && hub !== `svh.p_${key}`) return hub;
  return humanizeKey(key);
}
export function permDesc(t, key) {
  const id = `rperm.p.${key}.d`;
  const v = t(id);
  return v && v !== id ? v : "";
}

/**
 * Search by name and description (Turkish fold, every word must match somewhere).
 * Returns the keys that match, in the order given.
 */
export function searchPermissionKeys(keys, query, textOf) {
  const words = foldTr(String(query || "").trim()).split(/\s+/).filter(Boolean);
  if (!words.length) return (keys || []).slice();
  return (keys || []).filter((k) => {
    const { name = "", desc = "" } = textOf(k) || {};
    const hay = `${foldTr(name)} ${foldTr(desc)} ${foldTr(humanizeKey(k))}`;
    return words.every((w) => hay.includes(w));
  });
}

/**
 * Split `text` into [{ s, hit }] pieces for the words of `query` (fold-aware, so "sus"
 * highlights "Sustur" and "susturur"). Lengths are kept: foldTr maps one character to one.
 */
export function highlightParts(text, query) {
  const src = String(text || "");
  const words = foldTr(String(query || "").trim()).split(/\s+/).filter(Boolean);
  if (!words.length || !src) return [{ s: src, hit: false }];
  const folded = foldTr(src);
  if (folded.length !== src.length) return [{ s: src, hit: false }];
  const mark = new Array(src.length).fill(false);
  for (const w of words) {
    let i = folded.indexOf(w);
    while (i >= 0) {
      for (let j = i; j < i + w.length; j += 1) mark[j] = true;
      i = folded.indexOf(w, i + w.length);
    }
  }
  const out = [];
  for (let i = 0; i < src.length; i += 1) {
    const last = out[out.length - 1];
    if (last && last.hit === mark[i]) last.s += src[i];
    else out.push({ s: src[i], hit: mark[i] });
  }
  return out;
}

/** The role's real bits as a flag map (ADMINISTRATOR does NOT switch the others on). */
export function rawFlagMap(permissions, keys) {
  const bits = bitsFromPermissions(permissions);
  const out = {};
  for (const k of keys || []) {
    const bit = PERM_BITS[k];
    out[k] = bit != null && (bits & bit) === bit;
  }
  return out;
}

/** How many of `keys` are on. */
export function countOn(keys, flags) {
  return (keys || []).reduce((n, k) => n + (flags?.[k] ? 1 : 0), 0);
}

/** Keys whose value differs between two flag maps. */
export function changedKeys(a, b, keys) {
  const list = keys || [...new Set([...Object.keys(a || {}), ...Object.keys(b || {})])];
  return list.filter((k) => Boolean(a?.[k]) !== Boolean(b?.[k]));
}

/**
 * Yönetici is turned off: "Hepsini kapat" (default, RAPOR risk note) clears every other key;
 * "keep" leaves the switches as stored (a legacy Yönetici role has all of them on).
 */
export function flagsAfterAdminOff(flags, keys, mode = "clear", isLocked = () => false) {
  const next = { ...(flags || {}), ADMINISTRATOR: false };
  if (mode === "clear") for (const k of keys || []) if (k !== "ADMINISTRATOR" && !isLocked(k)) next[k] = false;
  return next;
}

/** Number of other switches that would stay on after "keep". */
export function keptAfterAdmin(flags, keys) {
  return (keys || []).filter((k) => k !== "ADMINISTRATOR" && flags?.[k]).length;
}

/**
 * Warn when @everyone gets "@everyone ve @here kullan": every member could ping everyone
 * (29 servers had it on in Dec 2026).
 */
export function everyoneMentionWarning(role, flags) {
  return Boolean(role?.isEveryone && flags?.MENTION_EVERYONE);
}

/** Keys that are off on this role but every member already gets from @everyone (H9). */
export function fromEveryoneKeys(role, flags, everyoneRole, keys) {
  if (!everyoneRole || role?.isEveryone || !role) return new Set();
  const ev = rawFlagMap(everyoneRole.permissions, keys);
  return new Set((keys || []).filter((k) => k !== "ADMINISTRATOR" && !flags?.[k] && ev[k]));
}

/** Number of on keys of a role for the iPhone list subtitle ("6 izin"). */
export function rolePermCount(role, keys) {
  const flags = rawFlagMap(role?.permissions, keys);
  return countOn((keys || []).filter((k) => k !== "ADMINISTRATOR"), flags);
}

/** Members per role: server counts when present, else counted from the member list. */
export function roleMemberCount(role, { memberCounts, members, memberCount } = {}) {
  if (!role) return 0;
  if (role.isEveryone || role.is_everyone) return Number(memberCount) || (members || []).length || 0;
  if (memberCounts && Object.prototype.hasOwnProperty.call(memberCounts, String(role.id))) return Number(memberCounts[String(role.id)]) || 0;
  return (members || []).filter((m) => (m.roleIds || []).map(String).includes(String(role.id))).length;
}

/* ───────────── channel overrides: "Sonuç" line ───────────── */

function ovState(ov, key) {
  if (!ov) return "inherit";
  if (ov.allow?.[key]) return "allow";
  if (ov.deny?.[key]) return "deny";
  return "inherit";
}

/**
 * Effective result of one key for the selected target in this channel, Discord order:
 * base (@everyone + roles; Yönetici / owner = everything) -> @everyone override -> role
 * overrides together (any allow beats any deny) -> member override. `draft` (key ->
 * allow / inherit / deny) replaces the target's own stored override.
 * Returns { allowed, source: "admin" | "channel" | "role" }.
 */
export function effectiveOverride({ key, target, roles, members, overrides, draft }) {
  const everyone = (roles || []).find((r) => r.isEveryone || r.is_everyone) || null;
  const bit = PERM_BITS[key];
  if (bit == null) return { allowed: false, source: "role" };
  let roleIds = [];
  if (target?.kind === "role" && !(target.role?.isEveryone || target.role?.is_everyone)) roleIds = [String(target.id)];
  let member = null;
  if (target?.kind === "member") {
    member = (members || []).find((m) => String(m.userId) === String(target.id)) || target.member || null;
    roleIds = (member?.roleIds || []).map(String);
  }
  if (member?.isOwner) return { allowed: true, source: "admin" };
  let base = bitsFromPermissions(everyone?.permissions);
  for (const id of roleIds) base |= bitsFromPermissions((roles || []).find((r) => String(r.id) === id)?.permissions);
  if ((base & PERM_BITS.ADMINISTRATOR) === PERM_BITS.ADMINISTRATOR) return { allowed: true, source: "admin" };
  let allowed = (base & bit) === bit;
  let source = "role";
  const isTarget = (type, id) => target && type === target.kind && String(id) === String(target.id);
  const stateOf = (type, id) => {
    if (isTarget(type, id) && draft) return draft[key] || "inherit";
    const ov = (overrides || []).find((o) => o.targetType === type && String(o.targetId) === String(id));
    return ovState(ov, key);
  };
  if (everyone) {
    const s = stateOf("role", everyone.id);
    if (s !== "inherit") { allowed = s === "allow"; source = "channel"; }
  }
  let anyAllow = false;
  let anyDeny = false;
  for (const id of roleIds) {
    const s = stateOf("role", id);
    if (s === "allow") anyAllow = true;
    else if (s === "deny") anyDeny = true;
  }
  if (anyDeny) { allowed = false; source = "channel"; }
  if (anyAllow) { allowed = true; source = "channel"; }
  if (member) {
    const s = stateOf("member", member.userId);
    if (s !== "inherit") { allowed = s === "allow"; source = "channel"; }
  }
  return { allowed, source };
}

/** Override keys (allow / deny only) for a PUT. */
export function draftToPermissions(draft) {
  const out = {};
  for (const [k, v] of Object.entries(draft || {})) if (v === "allow" || v === "deny") out[k] = v;
  return out;
}

/** Tri-state map of a stored override over `keys`. */
export function overrideDraft(ov, keys) {
  return Object.fromEntries((keys || []).map((k) => [k, ovState(ov, k)]));
}
