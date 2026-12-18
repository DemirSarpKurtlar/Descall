"use strict";

/**
 * Discord-parity permission bitfield + member permission resolution (Step 6).
 * Values mirror Discord's documented flags where practical.
 */
const Permissions = {
  CREATE_INSTANT_INVITE: 1n << 0n,
  KICK_MEMBERS: 1n << 1n,
  BAN_MEMBERS: 1n << 2n,
  ADMINISTRATOR: 1n << 3n,
  MANAGE_CHANNELS: 1n << 4n,
  MANAGE_GUILD: 1n << 5n,
  ADD_REACTIONS: 1n << 6n,
  VIEW_AUDIT_LOG: 1n << 7n,
  PRIORITY_SPEAKER: 1n << 8n,
  STREAM: 1n << 9n,
  VIEW_CHANNEL: 1n << 10n,
  SEND_MESSAGES: 1n << 11n,
  SEND_TTS_MESSAGES: 1n << 12n,
  MANAGE_MESSAGES: 1n << 13n,
  EMBED_LINKS: 1n << 14n,
  ATTACH_FILES: 1n << 15n,
  READ_MESSAGE_HISTORY: 1n << 16n,
  MENTION_EVERYONE: 1n << 17n,
  USE_EXTERNAL_EMOJIS: 1n << 18n,
  VIEW_GUILD_INSIGHTS: 1n << 19n,
  CONNECT: 1n << 20n,
  SPEAK: 1n << 21n,
  MUTE_MEMBERS: 1n << 22n,
  DEAFEN_MEMBERS: 1n << 23n,
  MOVE_MEMBERS: 1n << 24n,
  USE_VAD: 1n << 25n,
  CHANGE_NICKNAME: 1n << 26n,
  MANAGE_NICKNAMES: 1n << 27n,
  MANAGE_ROLES: 1n << 28n,
  MANAGE_WEBHOOKS: 1n << 29n,
  MANAGE_EMOJIS_AND_STICKERS: 1n << 30n,
  USE_APPLICATION_COMMANDS: 1n << 31n,
  REQUEST_TO_SPEAK: 1n << 32n,
  MANAGE_EVENTS: 1n << 33n,
  MANAGE_THREADS: 1n << 34n,
  CREATE_PUBLIC_THREADS: 1n << 35n,
  CREATE_PRIVATE_THREADS: 1n << 36n,
  USE_EXTERNAL_STICKERS: 1n << 37n,
  SEND_MESSAGES_IN_THREADS: 1n << 38n,
  USE_EMBEDDED_ACTIVITIES: 1n << 39n,
  MODERATE_MEMBERS: 1n << 40n,
  VIEW_CREATOR_MONETIZATION_ANALYTICS: 1n << 41n,
  USE_SOUNDBOARD: 1n << 42n,
  CREATE_GUILD_EXPRESSIONS: 1n << 43n,
  CREATE_EVENTS: 1n << 44n,
  USE_EXTERNAL_SOUNDS: 1n << 45n,
  SEND_VOICE_MESSAGES: 1n << 46n,
};

/** All known permission bits OR'd together (server owner / ADMINISTRATOR). */
const ALL_PERMISSIONS = Object.values(Permissions).reduce((acc, bit) => acc | bit, 0n);

/** Default @everyone permissions for a fresh server (Discord-like baseline). */
const EVERYONE_DEFAULT =
  Permissions.VIEW_CHANNEL |
  Permissions.SEND_MESSAGES |
  Permissions.EMBED_LINKS |
  Permissions.ATTACH_FILES |
  Permissions.READ_MESSAGE_HISTORY |
  Permissions.ADD_REACTIONS |
  Permissions.USE_EXTERNAL_EMOJIS |
  Permissions.CONNECT |
  Permissions.SPEAK |
  Permissions.REQUEST_TO_SPEAK |
  Permissions.USE_VAD |
  Permissions.STREAM |
  Permissions.CHANGE_NICKNAME |
  Permissions.USE_APPLICATION_COMMANDS |
  Permissions.CREATE_INSTANT_INVITE |
  Permissions.SEND_VOICE_MESSAGES;

/**
 * Privilege bits that must never live on @everyone — they would let every
 * member edit roles, see private channels, or become administrator.
 */
const EVERYONE_PRIVILEGE_BITS =
  Permissions.ADMINISTRATOR |
  Permissions.MANAGE_ROLES |
  Permissions.MANAGE_GUILD |
  Permissions.MANAGE_CHANNELS |
  Permissions.KICK_MEMBERS |
  Permissions.BAN_MEMBERS |
  Permissions.MODERATE_MEMBERS;

/**
 * Bits a channel overwrite may never grant or take: server-wide powers. The API only
 * writes CHANNEL_OVERRIDE_KEYS, but a row carrying ADMINISTRATOR (DB write, import,
 * a future copy path) used to grant every permission in that channel (audit P7).
 */
const NON_OVERWRITABLE_BITS =
  Permissions.ADMINISTRATOR |
  Permissions.MANAGE_GUILD |
  Permissions.MANAGE_ROLES |
  Permissions.KICK_MEMBERS |
  Permissions.BAN_MEMBERS |
  Permissions.MODERATE_MEMBERS |
  Permissions.VIEW_AUDIT_LOG |
  Permissions.MANAGE_NICKNAMES;

/** What a timed-out non-admin member keeps (Discord: read only). */
const TIMEOUT_KEEP_BITS = Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY;

const UUID_LOOSE_RE = /^\{?[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}\}?$/i;
/** Ids compared the way Postgres compares uuid columns (case, braces and hyphens ignored). */
function idKey(value) {
  if (value == null) return "";
  const s = String(value).trim();
  return UUID_LOOSE_RE.test(s) ? s.replace(/[{}-]/g, "").toLowerCase() : s;
}
function sameId(a, b) {
  if (a == null || b == null) return false;
  return idKey(a) === idKey(b);
}

function activeTimeoutUntil(value) {
  if (!value) return null;
  const d = new Date(value);
  if (!Number.isFinite(d.getTime()) || d <= new Date()) return null;
  return d.toISOString();
}

function stripEveryonePrivilegeBits(bits) {
  const b = typeof bits === "bigint" ? bits : fromPgBigint(bits);
  return b & ~EVERYONE_PRIVILEGE_BITS;
}

/**
 * Non-owners can only grant bits they themselves have. Bits they cannot
 * grant are preserved on the existing role (cannot strip someone else's
 * higher privileges by saving the editor). @everyone never receives
 * privilege bits, including when the owner saves by accident.
 */
function clipRolePermissions({
  desiredBits,
  existingBits = 0n,
  actorBits = 0n,
  isOwner = false,
  isEveryone = false,
} = {}) {
  const desired = typeof desiredBits === "bigint" ? desiredBits : fromPgBigint(desiredBits);
  const existing = typeof existingBits === "bigint" ? existingBits : fromPgBigint(existingBits);
  const actor = typeof actorBits === "bigint" ? actorBits : fromPgBigint(actorBits);
  let bits;
  if (isOwner) {
    bits = desired;
  } else {
    const preserved = existing & ~actor;
    const granted = desired & actor;
    bits = preserved | granted;
  }
  if (isEveryone) bits = stripEveryonePrivilegeBits(bits);
  return bits;
}

function toPgBigint(value) {
  return String(typeof value === "bigint" ? value : BigInt(value || 0));
}

function fromPgBigint(value) {
  if (value == null) return 0n;
  return BigInt(value);
}

function hasPermission(bits, flag) {
  const b = typeof bits === "bigint" ? bits : fromPgBigint(bits);
  const f = typeof flag === "bigint" ? flag : Permissions[flag];
  if (f == null) return false;
  if ((b & Permissions.ADMINISTRATOR) === Permissions.ADMINISTRATOR) return true;
  return (b & f) === f;
}

/**
 * Resolve effective permissions for a member.
 * Owner → all bits. Else OR(@everyone, assigned roles). ADMINISTRATOR → all.
 *
 * @param {object} supabase
 * @param {string} serverId
 * @param {string} userId
 * @returns {Promise<{ bits: bigint, isOwner: boolean, isMember: boolean }>}
 */
// server_members.rules_pending missing (before 20261212d): not selected again for 10 min.
let rulesColumnOffUntil = 0;
function isMissingRulesColumn(error) {
  const code = String(error?.code || "");
  return (code === "42703" || code === "PGRST204") && /rules_pending/.test(String(error?.message || ""));
}

async function resolveMemberPermissions(supabase, serverId, userId, preloaded = null) {
  const knowsMembership = Boolean(preloaded && Object.prototype.hasOwnProperty.call(preloaded, "isMember"));
  // Perf (toplu/performans): the server row and the membership row do not depend on each
  // other, so they are read in the same wave (was two sequential PostgREST round trips,
  // ~17 ms p50 / ~90 ms p95 each in production). An owner pays one cheap extra read.
  const readMembership = async () => {
    const withRules = Date.now() >= rulesColumnOffUntil;
    let { data: membership, error: mErr } = await supabase
      .from("server_members")
      .select(withRules ? "user_id, timeout_until, rules_pending" : "user_id, timeout_until")
      .eq("server_id", serverId)
      .eq("user_id", userId)
      .maybeSingle();
    if (mErr && withRules && isMissingRulesColumn(mErr)) {
      rulesColumnOffUntil = Date.now() + 10 * 60_000;
      ({ data: membership, error: mErr } = await supabase
        .from("server_members")
        .select("user_id, timeout_until")
        .eq("server_id", serverId)
        .eq("user_id", userId)
        .maybeSingle());
    }
    return { membership, mErr, withRules };
  };
  const readServer = async () => {
    if (preloaded?.server) return preloaded.server;
    const { data, error: sErr } = await supabase
      .from("servers")
      .select("id, owner_id")
      .eq("id", serverId)
      .maybeSingle();
    if (sErr) throw sErr;
    return data;
  };
  // A preloaded owner never reads anything (callers rely on that).
  if (preloaded?.server && sameId(preloaded.server.owner_id, userId)) {
    return { bits: ALL_PERMISSIONS, isOwner: true, isMember: true, timeoutUntil: null };
  }
  const [server, memberRead] = await Promise.all([
    readServer(),
    knowsMembership ? Promise.resolve(null) : readMembership(),
  ]);
  if (!server) {
    return { bits: 0n, isOwner: false, isMember: false };
  }

  if (sameId(server.owner_id, userId)) {
    return { bits: ALL_PERMISSIONS, isOwner: true, isMember: true, timeoutUntil: null };
  }

  let isMember;
  let timeoutUntil = null;
  // Rules screening (20261212d): the gate reuses this row's rules_pending instead of
  // reading the membership again. Undefined = not known (column missing / preloaded).
  let rulesPending;
  if (knowsMembership) {
    isMember = Boolean(preloaded.isMember);
    timeoutUntil = activeTimeoutUntil(preloaded.timeoutUntil);
    if (typeof preloaded.rulesPending === "boolean") rulesPending = preloaded.rulesPending;
  } else {
    const { membership, mErr, withRules } = memberRead;
    if (mErr) throw mErr;
    isMember = Boolean(membership);
    timeoutUntil = activeTimeoutUntil(membership?.timeout_until);
    if (withRules && Date.now() >= rulesColumnOffUntil && membership) rulesPending = Boolean(membership.rules_pending);
  }
  if (!isMember) {
    return { bits: 0n, isOwner: false, isMember: false };
  }

  let roles;
  let assigned;
  if (preloaded?.roles && preloaded?.assigned) {
    roles = preloaded.roles;
    assigned = preloaded.assigned;
  } else {
    const [rolesRes, assignedRes] = await Promise.all([
      supabase
        .from("server_roles")
        .select("id, permissions, is_everyone")
        .eq("server_id", serverId),
      supabase
        .from("server_member_roles")
        .select("role_id")
        .eq("server_id", serverId)
        .eq("user_id", userId),
    ]);
    if (rolesRes.error) throw rolesRes.error;
    if (assignedRes.error) throw assignedRes.error;
    roles = rolesRes.data;
    assigned = assignedRes.data;
  }

  return { bits: computeMemberBaseBits(roles, assigned), isOwner: false, isMember: true, timeoutUntil, ...(rulesPending === undefined ? {} : { rulesPending }) };
}

/**
 * True when a timeout freezes this member's management powers: a running timeout on a
 * non-owner, non-ADMINISTRATOR member (Discord: admins cannot be timed out).
 */
function isTimeoutRestricted(resolved) {
  if (!resolved?.isMember || resolved.isOwner) return false;
  if (!resolved.timeoutUntil || !activeTimeoutUntil(resolved.timeoutUntil)) return false;
  return !hasPermission(resolved.bits, Permissions.ADMINISTRATOR);
}

function timeoutRestrictedError(resolved) {
  const { templatedError } = require("./apiError");
  const until = resolved?.timeoutUntil || new Date().toISOString();
  const err = templatedError("You are timed out until {until}.", { until: new Date(until).toLocaleString("en-US") }, { status: 403, code: "TIMED_OUT" });
  err.timeout = { until, reason: null };
  return err;
}

/**
 * Pure part of resolveMemberPermissions for a non-owner member:
 * OR(@everyone minus privilege bits, assigned roles); ADMINISTRATOR -> all bits.
 * roles: [{ id, permissions, is_everyone }], assigned: [{ role_id }].
 */
function computeMemberBaseBits(roles, assigned) {
  const assignedIds = new Set((assigned || []).map((r) => r.role_id));
  let bits = 0n;
  for (const role of roles || []) {
    if (role.is_everyone) {
      bits |= stripEveryonePrivilegeBits(fromPgBigint(role.permissions));
    } else if (assignedIds.has(role.id)) {
      bits |= fromPgBigint(role.permissions);
    }
  }

  if ((bits & Permissions.ADMINISTRATOR) === Permissions.ADMINISTRATOR) {
    bits = ALL_PERMISSIONS;
  }
  return bits;
}

async function getMemberHighestPosition(supabase, serverId, userId, preloaded = null) {
  if (!serverId || !userId) return 0;

  if (preloaded?.roles && preloaded?.assigned) {
    const roleIds = new Set((preloaded.assigned || []).map((row) => row.role_id).filter(Boolean));
    return (preloaded.roles || []).reduce((top, row) => {
      if (!roleIds.has(row.id)) return top;
      const pos = Number(row?.position);
      return Number.isFinite(pos) ? Math.max(top, pos) : top;
    }, 0);
  }

  // Prefer a plain join shape — nested `role:role_id(...)` embeds are flaky
  // across PostgREST versions and silently returned position 0 before.
  const { data: assigned, error } = await supabase
    .from("server_member_roles")
    .select("role_id")
    .eq("server_id", serverId)
    .eq("user_id", userId);
  if (error) throw error;
  const roleIds = (assigned || []).map((r) => r.role_id).filter(Boolean);
  if (!roleIds.length) return 0;

  const { data: roles, error: rErr } = await supabase
    .from("server_roles")
    .select("id, position")
    .eq("server_id", serverId)
    .in("id", roleIds);
  if (rErr) throw rErr;

  return (roles || []).reduce((top, row) => {
    const pos = Number(row?.position);
    return Number.isFinite(pos) ? Math.max(top, pos) : top;
  }, 0);
}

function canModerateTarget(
  actorResolved,
  targetResolved,
  { actorPos = 0, targetPos = 0, actorIsOwner = false, targetIsOwner = false } = {}
) {
  if (!actorResolved?.isMember || !targetResolved?.isMember) return false;
  if (targetIsOwner || targetResolved?.isOwner) return false;
  if (actorIsOwner || actorResolved?.isOwner) return true;
  return Number(actorPos) > Number(targetPos);
}

/**
 * Only owner / ADMINISTRATOR bypass channel VIEW_CHANNEL overwrites in the
 * sidebar list. MANAGE_ROLES / MANAGE_CHANNELS must not reveal private chats.
 */
function canBrowsePrivateChannels(resolved) {
  if (!resolved?.isMember) return false;
  if (resolved.isOwner) return true;
  return hasPermission(resolved.bits, Permissions.ADMINISTRATOR);
}

async function assertHierarchy(supabase, serverId, actorId, targetUserId) {
  const [actorResolved, targetResolved, actorPos, targetPos] = await Promise.all([
    resolveMemberPermissions(supabase, serverId, actorId),
    resolveMemberPermissions(supabase, serverId, targetUserId),
    getMemberHighestPosition(supabase, serverId, actorId),
    getMemberHighestPosition(supabase, serverId, targetUserId),
  ]);

  if (!targetResolved.isMember) {
    const err = new Error("Member not found in this server.");
    err.status = 404;
    err.code = "MEMBER_NOT_FOUND";
    throw err;
  }
  // A frozen (timed-out) moderator cannot act on anyone (audit M4).
  if (isTimeoutRestricted(actorResolved)) throw timeoutRestrictedError(actorResolved);
  // Nobody moderates themselves through this path, whatever spelling of the id is used.
  if (sameId(actorId, targetUserId)) {
    const err = new Error("You cannot manage a member with an equal or higher role.");
    err.status = 403;
    err.code = "HIERARCHY";
    throw err;
  }

  if (
    !canModerateTarget(actorResolved, targetResolved, {
      actorPos,
      targetPos,
      actorIsOwner: actorResolved.isOwner,
      targetIsOwner: targetResolved.isOwner,
    })
  ) {
    const err = new Error("You cannot manage a member with an equal or higher role.");
    err.status = 403;
    err.code = "HIERARCHY";
    throw err;
  }

  return { actorResolved, targetResolved, actorPos, targetPos };
}

async function assertCanManageRole(supabase, serverId, actorId, role) {
  if (!role) {
    const err = new Error("Role not found.");
    err.status = 404;
    err.code = "ROLE_NOT_FOUND";
    throw err;
  }

  const actorResolved = await resolveMemberPermissions(supabase, serverId, actorId);
  if (!actorResolved.isMember) {
    const err = new Error("You are not a member of this server.");
    err.status = 403;
    throw err;
  }
  if (actorResolved.isOwner) return { actorResolved, actorPos: Number.MAX_SAFE_INTEGER };

  const actorPos = await getMemberHighestPosition(supabase, serverId, actorId);
  const rolePos = Number(role.position) || 0;
  if (rolePos >= actorPos) {
    const err = new Error("You cannot manage a role at or above your highest role.");
    err.status = 403;
    err.code = "HIERARCHY";
    throw err;
  }
  return { actorResolved, actorPos };
}

/** Compact flags object for API clients. */
function permissionsToFlags(bits) {
  const b = typeof bits === "bigint" ? bits : fromPgBigint(bits);
  const flags = {};
  for (const [key, flag] of Object.entries(Permissions)) {
    flags[key] = hasPermission(b, flag);
  }
  return flags;
}

/**
 * Apply Discord-style channel overwrites onto base member bits.
 * Order: @everyone override → all of the member's role overrides together
 * (denies ORed, allows ORed; deny then allow, so any role allow beats any role deny)
 * → member override. Deny clears bits, then allow sets bits.
 * (Before 2026-10-18 roles were applied one by one by position, so a higher role's
 * deny could cancel a lower role's allow, unlike Discord.)
 */
function applyOverwrites(baseBits, overwrites, { everyoneRoleId, memberRoleIds, userId }) {
  let bits = typeof baseBits === "bigint" ? baseBits : fromPgBigint(baseBits);
  const list = Array.isArray(overwrites) ? overwrites : [];

  const applyPair = (deny, allow) => {
    bits = (bits & ~(deny & ~NON_OVERWRITABLE_BITS)) | (allow & ~NON_OVERWRITABLE_BITS);
  };

  if (everyoneRoleId) {
    const row = list.find((o) => o.target_type === "role" && String(o.target_id) === String(everyoneRoleId));
    if (row) applyPair(fromPgBigint(row.deny_permissions), fromPgBigint(row.allow_permissions));
  }

  let roleDeny = 0n;
  let roleAllow = 0n;
  for (const o of list) {
    if (o.target_type !== "role") continue;
    if (String(o.target_id) === String(everyoneRoleId || "")) continue;
    if (!memberRoleIds.has(String(o.target_id))) continue;
    roleDeny |= fromPgBigint(o.deny_permissions);
    roleAllow |= fromPgBigint(o.allow_permissions);
  }
  applyPair(roleDeny, roleAllow);

  const member = list.find((o) => o.target_type === "member" && sameId(o.target_id, userId));
  if (member) applyPair(fromPgBigint(member.deny_permissions), fromPgBigint(member.allow_permissions));
  return bits;
}

/**
 * Which overwrites govern a channel (Discord "synced" model): the channel's own when
 * it has any, otherwise its category's. Category and channel rules are never stacked
 * (stacking let a channel @everyone allow cancel a category member deny).
 */
function effectiveOverwrites(ownRows, parentRows) {
  const own = Array.isArray(ownRows) ? ownRows : [];
  if (own.length) return own;
  return Array.isArray(parentRows) ? parentRows : [];
}

/**
 * Resolve effective permissions for a member in a specific channel.
 * Owner / ADMINISTRATOR ignore channel denies.
 * Discord-like: the channel's own overwrites, or its category's when it has none (synced).
 */
async function resolveChannelPermissions(supabase, serverId, userId, channelId) {
  // Perf (toplu/performans): the channel row is read in the same wave as the member's
  // base permissions (it does not depend on them).
  const [base, channelRes] = await Promise.all([
    resolveMemberPermissions(supabase, serverId, userId),
    // The channel must belong to serverId. A channel of another server used to
    // resolve to this server's base bits (ALL for the owner / an ADMINISTRATOR),
    // skipping that channel's own overwrites. Now it grants nothing.
    supabase
      .from("server_channels")
      .select("id, parent_id")
      .eq("id", channelId)
      .eq("server_id", serverId)
      .maybeSingle(),
  ]);
  if (!base.isMember) {
    return { ...base, channelId, overwritesApplied: false };
  }
  const { data: channelRow, error: chErr } = channelRes;
  if (chErr) throw chErr;
  if (!channelRow) {
    return { bits: 0n, isOwner: base.isOwner, isMember: true, channelId, channelMissing: true, overwritesApplied: false };
  }

  if (base.isOwner || hasPermission(base.bits, Permissions.ADMINISTRATOR)) {
    return { bits: ALL_PERMISSIONS, isOwner: base.isOwner, isMember: true, channelId, overwritesApplied: false };
  }

  const parentId = channelRow?.parent_id || null;
  const overrideChannelIds = parentId ? [parentId, channelId] : [channelId];

  const [{ data: overrides, error: oErr }, { data: roles, error: rErr }, { data: assigned, error: aErr }] =
    await Promise.all([
      supabase
        .from("server_channel_overrides")
        .select("id, channel_id, target_type, target_id, allow_permissions, deny_permissions")
        .in("channel_id", overrideChannelIds),
      supabase
        .from("server_roles")
        .select("id, position, is_everyone")
        .eq("server_id", serverId),
      supabase
        .from("server_member_roles")
        .select("role_id")
        .eq("server_id", serverId)
        .eq("user_id", userId),
    ]);
  if (oErr) throw oErr;
  if (rErr) throw rErr;
  if (aErr) throw aErr;

  const bits = computeChannelOverwriteBits({
    baseBits: base.bits,
    roles,
    assigned,
    overrides,
    channelId,
    parentId,
    userId,
  });

  return {
    bits,
    isOwner: false,
    isMember: true,
    channelId,
    overwritesApplied: (overrides || []).length > 0,
    ...(typeof base.rulesPending === "boolean" ? { rulesPending: base.rulesPending } : {}),
  };
}

/**
 * Pure part of resolveChannelPermissions for a non-owner, non-ADMINISTRATOR member:
 * apply the governing overwrites (the channel's own, else its category's) onto baseBits.
 * roles: [{ id, position, is_everyone }], assigned: the member's [{ role_id }],
 * overrides: rows of channelId and parentId.
 */
function computeChannelOverwriteBits({ baseBits, roles, assigned, overrides, channelId, parentId, userId }) {
  const everyoneRoleId = (roles || []).find((r) => r.is_everyone)?.id || null;
  const rolePos = new Map((roles || []).map((r) => [String(r.id), Number(r.position) || 0]));
  const memberRoleIds = new Set((assigned || []).map((r) => String(r.role_id)));
  if (everyoneRoleId) memberRoleIds.add(String(everyoneRoleId));

  const decorate = (rows) =>
    (rows || []).map((o) => ({
      ...o,
      _position: o.target_type === "role" ? rolePos.get(String(o.target_id)) || 0 : 0,
    }));

  const ctx = { everyoneRoleId, memberRoleIds, userId };
  const own = (overrides || []).filter((o) => String(o.channel_id) === String(channelId));
  const parentRows = parentId ? (overrides || []).filter((o) => String(o.channel_id) === String(parentId)) : [];
  return applyOverwrites(baseBits, decorate(effectiveOverwrites(own, parentRows)), ctx);
}

/**
 * Pure: channel permission bits of one member from preloaded rows, the same bits
 * resolveChannelPermissions returns. server: { owner_id } (null when missing),
 * channel: { id, parent_id } of that server (null when missing), roles: the server's
 * [{ id, permissions, position, is_everyone }], assigned: this member's [{ role_id }],
 * overrides: rows of the channel and its category.
 */
function computeChannelPermissionsFromRows({ server, channel, roles, assigned, overrides, userId, isMember }) {
  if (!server) return 0n;
  const owner = sameId(server.owner_id, userId);
  if (!owner && !isMember) return 0n;
  if (!channel) return 0n;
  if (owner) return ALL_PERMISSIONS;
  const baseBits = computeMemberBaseBits(roles, assigned);
  if (hasPermission(baseBits, Permissions.ADMINISTRATOR)) return ALL_PERMISSIONS;
  return computeChannelOverwriteBits({
    baseBits,
    roles,
    assigned,
    overrides,
    channelId: channel.id,
    parentId: channel.parent_id || null,
    userId,
  });
}

const BULK_ID_CHUNK = 100;
const BULK_PAGE = 1000;

/** Every row of a select filtered by .in(inCol, ids): ids in chunks, pages past the row cap. */
// Perf (toplu/performans): id chunks are read a few at a time instead of one after the
// other (a 1 426-member server needed 15 sequential round trips just for the users).
const BULK_PARALLEL = 5;

async function selectAllIn(supabase, table, columns, applyFilters, inCol, ids) {
  const chunks = [];
  for (let i = 0; i < ids.length; i += BULK_ID_CHUNK) chunks.push(ids.slice(i, i + BULK_ID_CHUNK));
  const results = new Array(chunks.length);
  const readChunk = async (chunk) => {
    const rowsOut = [];
    for (let from = 0; ; from += BULK_PAGE) {
      const { data, error } = await applyFilters(supabase.from(table).select(columns))
        .in(inCol, chunk)
        .range(from, from + BULK_PAGE - 1);
      if (error) throw error;
      const rows = data || [];
      rowsOut.push(...rows);
      if (rows.length < BULK_PAGE) break;
    }
    return rowsOut;
  };
  let next = 0;
  const worker = async () => {
    while (next < chunks.length) {
      const k = next;
      next += 1;
      results[k] = await readChunk(chunks[k]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(BULK_PARALLEL, chunks.length) }, worker));
  // Same order as before (chunk by chunk).
  return results.flat();
}

/**
 * Channel permission bits of many members of serverId at once: the same bits as
 * resolveChannelPermissions per member, from 5 queries in total instead of ~8 per
 * member. `memberIds` must be current members of serverId (the caller just read
 * them from server_members). Returns Map userId -> bits (bigint). Throws on a
 * query error.
 */
async function resolveChannelPermissionsBulk(supabase, serverId, channelId, memberIds) {
  const ids = [...new Set((memberIds || []).filter(Boolean))];
  const result = new Map();
  if (!ids.length) return result;

  const [serverRes, channelRes, rolesRes] = await Promise.all([
    supabase.from("servers").select("id, owner_id").eq("id", serverId).maybeSingle(),
    supabase
      .from("server_channels")
      .select("id, parent_id")
      .eq("id", channelId)
      .eq("server_id", serverId)
      .maybeSingle(),
    supabase.from("server_roles").select("id, permissions, position, is_everyone").eq("server_id", serverId),
  ]);
  if (serverRes.error) throw serverRes.error;
  if (channelRes.error) throw channelRes.error;
  if (rolesRes.error) throw rolesRes.error;
  const server = serverRes.data;
  const channel = channelRes.data;
  if (!server || !channel) {
    for (const uid of ids) result.set(uid, 0n);
    return result;
  }

  const parentId = channel.parent_id || null;
  const [assignedRows, overridesRes] = await Promise.all([
    selectAllIn(supabase, "server_member_roles", "user_id, role_id", (q) => q.eq("server_id", serverId), "user_id", ids),
    supabase
      .from("server_channel_overrides")
      .select("id, channel_id, target_type, target_id, allow_permissions, deny_permissions")
      .in("channel_id", parentId ? [parentId, channelId] : [channelId]),
  ]);
  if (overridesRes.error) throw overridesRes.error;

  const assignedByUser = new Map();
  for (const row of assignedRows) {
    if (!assignedByUser.has(row.user_id)) assignedByUser.set(row.user_id, []);
    assignedByUser.get(row.user_id).push({ role_id: row.role_id });
  }

  for (const uid of ids) {
    result.set(
      uid,
      computeChannelPermissionsFromRows({
        server,
        channel,
        roles: rolesRes.data || [],
        assigned: assignedByUser.get(uid) || [],
        overrides: overridesRes.data || [],
        userId: uid,
        isMember: true,
      })
    );
  }
  return result;
}

module.exports = {
  Permissions,
  ALL_PERMISSIONS,
  EVERYONE_DEFAULT,
  EVERYONE_PRIVILEGE_BITS,
  NON_OVERWRITABLE_BITS,
  TIMEOUT_KEEP_BITS,
  sameId,
  idKey,
  activeTimeoutUntil,
  isTimeoutRestricted,
  timeoutRestrictedError,
  toPgBigint,
  fromPgBigint,
  hasPermission,
  resolveMemberPermissions,
  getMemberHighestPosition,
  canModerateTarget,
  assertHierarchy,
  assertCanManageRole,
  resolveChannelPermissions,
  resolveChannelPermissionsBulk,
  selectAllIn,
  computeMemberBaseBits,
  computeChannelOverwriteBits,
  computeChannelPermissionsFromRows,
  applyOverwrites,
  effectiveOverwrites,
  permissionsToFlags,
  canBrowsePrivateChannels,
  clipRolePermissions,
  stripEveryonePrivilegeBits,
};
