"use strict";

/**
 * Geçici sesli odalar service (owner pick draft A, docs/design/temp-voice-rooms/).
 *
 *   openRoom      "Oda oluştur" clicked: the caller's room under that creator (one owned room
 *                 per server: an open one is reused), caps + rate limit, overwrites copied from
 *                 the creator, owner member row, audit TEMP_ROOM_CREATE, channel:created to viewers
 *   updateRoom    rename / limit / lock / hide (owner with the creator's rights, or MANAGE_CHANNELS)
 *   kick          owner (kick right) or MOVE_MEMBERS; never the server owner, an ADMINISTRATOR,
 *                 a moderator (MOVE_MEMBERS / MANAGE_CHANNELS) or a higher role
 *   transfer      to someone in the room
 *   invite        a member may enter while the room is locked / hidden
 *   closeRoom     "Odayı kapat" / empty room: voice ended, row + overwrites deleted, deleted event
 *   setCreator    channel settings "Geçici odalar" (MANAGE_CHANNELS on that channel)
 *   onAccessChanged  the creator's (or its category's) overrides changed: rooms re-copy them
 *   onSeatJoined / onSeatLeft   hooks from socket/serverVoiceHandlers.js (seat map changes):
 *                 a room is "empty" only once its last seat is gone, i.e. after the 45 s seat
 *                 reconnect grace (a dropped member keeps the seat until then), then it waits
 *                 the creator's empty delay (never shorter than the 0.6 s fade) and closes. The
 *                 owner leaving hands the room to the person in it longest.
 *   start         leader sweeper (opsJobs "tempVoiceRoomsSweep"): rooms left without a timer
 *                 (node restart) are marked empty and close after their delay (at least the
 *                 60 s orphan grace); 15 min between passes, skipped while the breaker is open.
 *
 * Sockets go only to people who can VIEW the room (lib/channelViewers.js) or to the user.
 */

const supabase = require("../../db/supabase");
const model = require("./model");
const store = require("./store");
const {
  Permissions,
  hasPermission,
  resolveChannelPermissions,
  resolveChannelPermissionsBulk,
  resolveMemberPermissions,
  getMemberHighestPosition,
  isTimeoutRestricted,
} = require("../serverPermissions");
const { activeServerVoiceCalls } = require("../../runtime/sharedState");
const { emitToChannelViewers, canViewChannel, clearChannelViewCache } = require("../channelViewers");
const { acquireCapLock } = require("../capLock");

const MAX_CHANNELS_PER_SERVER = 500;
const SWEEP_MS = 15 * 60_000;

/** channelId -> latest room row (rooms this node has seen). */
const rooms = new Map();
/** channelIds known not to be rooms (bounded). */
const plain = new Set();
/** channelId -> close timer. */
const timers = new Map();
/** Rooms the sweeper saw empty on its previous pass. */
const seenEmpty = new Set();
/** Creator config cache (creatorId -> { at, config }) for the close delay. */
const creatorCache = new Map();
/** Rooms being closed right now: the seat hooks of their last seats stand down. */
const closing = new Set();
/** roomId -> timer that hands a fresh room on when its owner never took a seat. */
const ownerChecks = new Map();

function fail(status, code, message = code) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

const lower = (v) => (v == null ? "" : String(v).toLowerCase());
const same = model.sameId;

function seatedIds(channelId) {
  const call = activeServerVoiceCalls.get(lower(channelId)) || activeServerVoiceCalls.get(String(channelId));
  if (!call?.participants) return [];
  return [...call.participants.values()].map((p) => String(p?.id ?? "")).filter(Boolean);
}

function seatedMembers(channelId) {
  const call = activeServerVoiceCalls.get(lower(channelId)) || activeServerVoiceCalls.get(String(channelId));
  if (!call?.participants) return [];
  return [...call.participants.values()].filter((p) => p && p.id != null);
}

/** Remember what a loaded channel row is (no DB read later on every voice leave). */
function noteChannel(row) {
  if (!row?.id) return;
  const id = lower(row.id);
  if (model.isTempRoom(row)) {
    rooms.set(id, row);
    plain.delete(id);
  } else if (row.temp_room === false || row.temp_room === undefined) {
    if (plain.size > 20_000) plain.clear();
    plain.add(id);
    rooms.delete(id);
  }
  if (row.temp_creator !== undefined && !row.temp_room) creatorCache.set(id, { at: Date.now(), config: model.configOf(row) });
}

function publicChannel(row) {
  try {
    const fn = require("../../routes/servers").publicChannel;
    if (typeof fn === "function") return fn(row);
  } catch {
    /* servers router not loaded (unit tests) */
  }
  return {
    id: row.id,
    serverId: row.server_id,
    name: row.name,
    type: row.type,
    topic: row.topic || null,
    position: row.position ?? 0,
    parentId: row.parent_id || null,
    slowmodeSeconds: row.slowmode_seconds ?? 0,
    nsfw: Boolean(row.nsfw),
    userLimit: Number(row.user_limit) || 0,
    createdAt: row.created_at,
    ...model.publicTempFields(row),
  };
}

function emitChannel(io, serverId, row, event = "server:channel:updated") {
  if (!io || !row) return Promise.resolve();
  return emitToChannelViewers(io, serverId, row.id, event, { serverId, channel: publicChannel(row) });
}

function toUser(io, userId, event, payload) {
  try {
    io?.to?.(`user:${userId}`)?.emit?.(event, payload);
  } catch {
    /* ignore */
  }
}

/** Users connected to the server room who can see the room (computed before a delete). */
async function viewerIds(io, serverId, channelId) {
  const out = new Set(seatedIds(channelId));
  try {
    const sockets = await io.in(`server:${serverId}`).fetchSockets();
    const users = new Set();
    for (const s of sockets || []) {
      const uid = s?.user?.id ?? s?.data?.userId;
      if (uid != null) users.add(String(uid));
    }
    for (const uid of users) if (await canViewChannel(serverId, channelId, uid)) out.add(uid);
  } catch {
    /* no socket map (tests) */
  }
  return [...out];
}

async function creatorConfig(serverId, creatorId) {
  if (!creatorId) return null;
  const hit = creatorCache.get(lower(creatorId));
  if (hit && Date.now() - hit.at < 60_000) return hit.config;
  try {
    const row = await store.loadChannel(serverId, creatorId);
    const config = row ? model.configOf(row) : null;
    creatorCache.set(lower(creatorId), { at: Date.now(), config });
    return config;
  } catch {
    return null;
  }
}

async function roomOf(serverId, roomId) {
  const row = await store.loadChannel(serverId, roomId);
  if (!row || !model.isTempRoom(row)) throw fail(404, "NOT_FOUND", "Room not found.");
  noteChannel(row);
  return row;
}

/** Rebuild a room's overwrites from its creator (or its own copy when the creator is gone). */
async function rebuildAccess(room, { extraAllow = [] } = {}) {
  const serverId = room.server_id;
  let source = null;
  if (room.temp_parent_id) {
    const creator = await store.loadChannel(serverId, room.temp_parent_id).catch(() => null);
    if (creator) source = await store.effectiveRows(creator);
  }
  if (!source) {
    // Creator deleted: keep the room's own non-member rows as the base.
    const { data } = await supabase
      .from("server_channel_overrides")
      .select("target_type, target_id, allow_permissions, deny_permissions")
      .eq("channel_id", room.id);
    source = (data || []).filter((r) => r.target_type === "role");
  }
  const everyone = await store.everyoneRoleId(serverId);
  const allowIds = [...(room.temp_invited || []), ...seatedIds(room.id), ...extraAllow];
  const rows = model.accessRows({
    sourceRows: source,
    everyoneRoleId: everyone,
    ownerId: room.temp_owner_id,
    allowIds: room.temp_locked || room.temp_hidden ? allowIds : extraAllow,
    locked: Boolean(room.temp_locked),
    hidden: Boolean(room.temp_hidden),
  });
  await store.writeAccess(room.id, rows);
  clearChannelViewCache(serverId);
}

function spend(key, limit) {
  const { recordFailure } = require("../rateLimit");
  const r = recordFailure(key, limit);
  if (r && r.ok === false) {
    const err = fail(429, "RATE_LIMITED", "Too many requests.");
    err.retryAfterSec = r.retryAfterSec || null;
    throw err;
  }
}

/** Member checks every room route shares: member, not timed out, rules accepted. */
async function assertActiveMember(serverId, userId) {
  const resolved = await resolveMemberPermissions(supabase, serverId, userId);
  if (!resolved.isMember) throw fail(403, "NOT_MEMBER", "You are not a member of this server.");
  if (isTimeoutRestricted(resolved)) throw fail(403, "TIMED_OUT", "You are timed out in this server.");
  const { needsRulesAcceptance } = require("../serverRulesGate");
  if (await needsRulesAcceptance(supabase, serverId, userId, { resolved })) throw fail(403, "RULES_REQUIRED", "You must accept the server rules first.");
  return resolved;
}

/**
 * Who may act on a room: its owner when the creator gives the right, or a member with
 * MANAGE_CHANNELS on the room (MOVE_MEMBERS for kick). Both must see the room (else 404).
 */
async function roomActor(room, actorId, action) {
  const serverId = room.server_id;
  await assertActiveMember(serverId, actorId);
  const perms = await resolveChannelPermissions(supabase, serverId, actorId, room.id);
  if (!perms.isMember || perms.channelMissing || !hasPermission(perms.bits, Permissions.VIEW_CHANNEL)) {
    throw fail(404, "NOT_FOUND", "Room not found.");
  }
  const modFlag = action === "kick" ? Permissions.MOVE_MEMBERS : Permissions.MANAGE_CHANNELS;
  const isMod = perms.isOwner || hasPermission(perms.bits, modFlag) || hasPermission(perms.bits, Permissions.MANAGE_CHANNELS);
  const isRoomOwner = same(room.temp_owner_id, actorId);
  if (isMod) return { isMod: true, isRoomOwner };
  if (!isRoomOwner) throw fail(403, "NOT_ROOM_OWNER", "Only the room owner can do this.");
  const config = (await creatorConfig(serverId, room.temp_parent_id)) || model.normalizeConfig({}).config;
  if (action && action !== "close" && action !== "invite" && !model.ownerMay(config, action)) {
    throw fail(403, "OWNER_RIGHT_OFF", "The room owner cannot do this here.");
  }
  return { isMod: false, isRoomOwner, config };
}

// ── open ────────────────────────────────────────────────────────────────────

/**
 * The caller's open room is handed back: when nobody sits in it (it may be closing, "now"
 * is 0.6 s) it waits for the owner's join like a new room instead of closing under them.
 */
function reuse(io, row) {
  noteChannel(row);
  if (!seatedIds(row.id).length) schedule(io, row, model.LIMITS.pendingJoinMs);
  return { room: row, reused: true };
}

async function openRoom({ io, serverId, creatorId, userId }) {
  await store.requireReady();
  const creator = await store.loadChannel(serverId, creatorId);
  if (!creator || creator.type !== "voice") throw fail(404, "NOT_FOUND", "Channel not found.");
  noteChannel(creator);
  const config = model.configOf(creator);
  if (!config) throw fail(404, "NOT_CREATOR", "This channel does not open rooms.");
  await assertActiveMember(serverId, userId);
  const perms = await resolveChannelPermissions(supabase, serverId, userId, creator.id);
  if (!hasPermission(perms.bits, Permissions.VIEW_CHANNEL)) throw fail(404, "NOT_FOUND", "Channel not found.");
  if (!hasPermission(perms.bits, Permissions.CONNECT)) throw fail(403, "MISSING_PERMISSION", "Missing CONNECT permission.");

  const existing = await store.listRooms(serverId);
  const mine = existing.find((r) => same(r.temp_owner_id, userId));
  if (mine) {
    const row = await store.loadChannel(serverId, mine.id);
    if (row) return reuse(io, row);
  }

  spend(`temp-room-create:${userId}`, model.LIMITS.creates);
  const release = await acquireCapLock(`temprooms:${serverId}`);
  let room = null;
  try {
    const fresh = await store.listRooms(serverId);
    const own = fresh.find((r) => same(r.temp_owner_id, userId));
    if (own) {
      const row = await store.loadChannel(serverId, own.id);
      if (row) return reuse(io, row);
    }
    if (fresh.length >= model.LIMITS.roomsPerServer) throw fail(409, "ROOMS_FULL", "This server has too many rooms open.");
    const siblings = fresh.filter((r) => same(r.temp_parent_id, creator.id));
    if (siblings.length >= model.LIMITS.roomsPerCreator) throw fail(409, "ROOMS_FULL", "This server has too many rooms open.");
    if ((await store.countChannels(serverId)) >= MAX_CHANNELS_PER_SERVER) throw fail(409, "MAX_CHANNELS", "Servers can have at most 500 channels.");

    let parentId = creator.parent_id || null;
    if (config.placement === "category" && config.categoryId) {
      const cat = await store.loadChannel(serverId, config.categoryId).catch(() => null);
      if (cat && cat.type === "category") parentId = cat.id;
    }
    const number = model.nextNumber(siblings.map((r) => r.temp_number));
    const [who, game] = await Promise.all([
      store.displayNameIn(serverId, userId),
      config.template.includes("{oyun}") ? store.currentGame(userId) : Promise.resolve(""),
    ]);
    const row = {
      server_id: serverId,
      name: model.renderName(config.template, { name: who, game, number }),
      type: "voice",
      topic: null,
      position: Number(creator.position) || 0,
      parent_id: parentId,
      slowmode_seconds: 0,
      nsfw: false,
      ...(config.userLimit ? { user_limit: config.userLimit } : {}),
      temp_room: true,
      temp_parent_id: creator.id,
      temp_owner_id: userId,
      temp_number: number,
      temp_locked: false,
      temp_hidden: false,
      temp_invited: [],
    };
    room = await store.insertRoom(row);
    try {
      await rebuildAccess(room);
    } catch (accessErr) {
      // A room without its rules is never left behind (it would be public).
      await store.deleteRoom(serverId, room.id).catch(() => {});
      throw accessErr;
    }
    const after = await store.listRooms(serverId);
    if (after.length > model.LIMITS.roomsPerServer) {
      await store.deleteRoom(serverId, room.id).catch(() => {});
      throw fail(409, "ROOMS_FULL", "This server has too many rooms open.");
    }
  } finally {
    release();
  }
  noteChannel(room);
  // Opened from the list: the owner's seat follows; nobody comes = it closes.
  schedule(io, room, model.LIMITS.pendingJoinMs);
  void store.writeAudit({ serverId, actorId: userId, action: "TEMP_ROOM_CREATE", targetId: room.id, changes: { name: room.name, creatorId: creator.id } });
  void emitChannel(io, serverId, room, "server:channel:created");
  return { room, reused: false };
}

// ── owner actions ─────────────────────────────────────────────────────────────

async function updateRoom({ io, serverId, roomId, actorId, patch = {} }) {
  await store.requireReady();
  const room = await roomOf(serverId, roomId);
  const changes = {};
  const dbPatch = {};
  const wants = (k) => Object.prototype.hasOwnProperty.call(patch, k) && patch[k] !== undefined;
  const asked = ["name", "userLimit", "locked", "hidden"].filter(wants);
  if (!asked.length) throw fail(400, "NOTHING_TO_CHANGE", "Nothing to change.");
  const action = { name: "rename", userLimit: "limit", locked: "lock", hidden: "hide" };
  for (const key of asked) await roomActor(room, actorId, action[key]);
  spend(`temp-room-action:${actorId}`, model.LIMITS.actions);
  if (wants("name")) {
    const name = model.cleanText(patch.name, model.LIMITS.nameMax);
    if (name.length < model.LIMITS.nameMin) throw fail(400, "NAME_REQUIRED", "Room name is required.");
    if (name !== room.name) {
      dbPatch.name = name;
      changes.name = { from: room.name, to: name };
    }
  }
  if (wants("userLimit")) {
    const n = Number(patch.userLimit);
    if (!Number.isInteger(n) || n < 0 || n > model.LIMITS.userLimitMax) throw fail(400, "INVALID_USER_LIMIT", "User limit must be between 0 and 99.");
    if ((Number(room.user_limit) || 0) !== n) {
      dbPatch.user_limit = n;
      changes.userLimit = n;
    }
  }
  let accessChanged = false;
  if (wants("locked") && Boolean(patch.locked) !== Boolean(room.temp_locked)) {
    dbPatch.temp_locked = Boolean(patch.locked);
    changes.locked = Boolean(patch.locked);
    accessChanged = true;
  }
  if (wants("hidden") && Boolean(patch.hidden) !== Boolean(room.temp_hidden)) {
    dbPatch.temp_hidden = Boolean(patch.hidden);
    changes.hidden = Boolean(patch.hidden);
    accessChanged = true;
  }
  if (!Object.keys(dbPatch).length) return room;
  const next = await store.updateChannel(serverId, room.id, dbPatch);
  if (!next) throw fail(404, "NOT_FOUND", "Room not found.");
  noteChannel(next);
  const hiddenNow = changes.hidden !== undefined;
  let before = [];
  if (hiddenNow && next.temp_hidden) before = await viewerIds(io, serverId, room.id);
  if (accessChanged) await rebuildAccess(next);
  void store.writeAudit({ serverId, actorId, action: "TEMP_ROOM_UPDATE", targetId: room.id, changes });
  await emitChannel(io, serverId, next);
  if (hiddenNow) {
    // People who can no longer see it drop it; people who now can (hidden off) refetch.
    for (const uid of before) {
      if (!(await canViewChannel(serverId, room.id, uid))) toUser(io, uid, "server:channel:deleted", { serverId, channelId: room.id, type: "voice" });
    }
    if (!next.temp_hidden) {
      try {
        io?.to?.(`server:${serverId}`)?.emit?.("server:channels:resync", { serverId });
      } catch {
        /* ignore */
      }
    }
  }
  return next;
}

async function assertKickTarget(serverId, actorId, targetId, { isMod }) {
  const target = await resolveMemberPermissions(supabase, serverId, targetId);
  if (!target.isMember) throw fail(404, "MEMBER_NOT_FOUND", "Member not found in this server.");
  if (target.isOwner || hasPermission(target.bits, Permissions.ADMINISTRATOR)) throw fail(403, "HIERARCHY", "You cannot remove this member.");
  if (!isMod && (hasPermission(target.bits, Permissions.MOVE_MEMBERS) || hasPermission(target.bits, Permissions.MANAGE_CHANNELS))) {
    throw fail(403, "HIERARCHY", "You cannot remove this member.");
  }
  const [mine, theirs] = await Promise.all([
    getMemberHighestPosition(supabase, serverId, actorId),
    getMemberHighestPosition(supabase, serverId, targetId),
  ]);
  if (theirs > mine) throw fail(403, "HIERARCHY", "You cannot remove this member.");
}

async function kick({ io, serverId, roomId, actorId, targetId }) {
  await store.requireReady();
  const room = await roomOf(serverId, roomId);
  if (same(actorId, targetId)) throw fail(400, "SELF", "You cannot remove yourself.");
  const who = await roomActor(room, actorId, "kick");
  if (!seatedIds(room.id).some((id) => same(id, targetId))) throw fail(404, "NOT_IN_ROOM", "This person is not in the room.");
  await assertKickTarget(serverId, actorId, targetId, who);
  spend(`temp-room-action:${actorId}`, model.LIMITS.actions);
  // Drop them from the allow list too, so a locked / hidden room keeps them out.
  if ((room.temp_invited || []).some((id) => same(id, targetId))) {
    const invited = (room.temp_invited || []).filter((id) => !same(id, targetId));
    const next = await store.updateChannel(serverId, room.id, { temp_invited: invited });
    if (next) noteChannel(next);
  }
  const voice = require("../../socket/serverVoiceHandlers");
  voice._internals.removeFromVoice(io, room.id, targetId);
  toUser(io, targetId, "server:voice:force-disconnected", { serverId, channelId: room.id, reason: "temp_kick", byUserId: actorId });
  const fresh = rooms.get(lower(room.id)) || room;
  if (fresh.temp_locked || fresh.temp_hidden) await rebuildAccess(fresh).catch(() => {});
  void store.writeAudit({ serverId, actorId, action: "TEMP_ROOM_KICK", targetId: room.id, changes: { userId: String(targetId) } });
  return { ok: true };
}

/** Owner -> someone in the room. reason "owner_left" = automatic hand-off (no actor checks). */
async function transfer({ io, serverId, roomId, actorId = null, targetId, reason = "manual" }) {
  await store.requireReady();
  const room = await roomOf(serverId, roomId);
  if (reason === "manual") {
    await roomActor(room, actorId, "transfer");
    if (same(room.temp_owner_id, targetId)) throw fail(400, "ALREADY_OWNER", "This person already owns the room.");
    if (!seatedIds(room.id).some((id) => same(id, targetId))) throw fail(404, "NOT_IN_ROOM", "This person is not in the room.");
    const target = await resolveMemberPermissions(supabase, serverId, targetId);
    if (!target.isMember) throw fail(404, "MEMBER_NOT_FOUND", "Member not found in this server.");
    spend(`temp-room-action:${actorId}`, model.LIMITS.actions);
  }
  const previousOwnerId = room.temp_owner_id;
  const patch = { temp_owner_id: targetId };
  // A name nobody changed follows the new owner ("Elif'in odası").
  const config = (await creatorConfig(serverId, room.temp_parent_id)) || model.normalizeConfig({}).config;
  const [prevName, nextName] = await Promise.all([
    previousOwnerId ? store.displayNameIn(serverId, previousOwnerId) : Promise.resolve(""),
    store.displayNameIn(serverId, targetId),
  ]);
  const wasDefault = prevName && model.renderName(config.template, { name: prevName, number: room.temp_number }) === room.name;
  if (wasDefault) patch.name = model.renderName(config.template, { name: nextName, number: room.temp_number });
  const next = await store.updateChannel(serverId, room.id, patch);
  if (!next) throw fail(404, "NOT_FOUND", "Room not found.");
  noteChannel(next);
  await rebuildAccess(next).catch((e) => console.warn("[TEMP_ROOMS] access after transfer failed:", e?.message || e));
  void store.writeAudit({ serverId, actorId, action: "TEMP_ROOM_TRANSFER", targetId: room.id, changes: { from: previousOwnerId ? String(previousOwnerId) : null, to: String(targetId), reason } });
  await emitChannel(io, serverId, next);
  toUser(io, targetId, "server:temp-room:owner", {
    serverId,
    channelId: next.id,
    name: next.name,
    previousOwnerName: prevName || null,
    reason,
  });
  return next;
}

/**
 * An invite (and the member row a locked / hidden room writes for it) only lifts the lock:
 * the invited person must pass the creator's own rules (VIEW + CONNECT on the creator), or
 * VIEW on the room itself once the creator is gone. Otherwise the owner could open a
 * private creator's room to anyone. Refused like an unknown member (404).
 */
async function assertInvitable(room, targetId) {
  const serverId = room.server_id;
  const creator = room.temp_parent_id ? await store.loadChannel(serverId, room.temp_parent_id).catch(() => null) : null;
  const perms = await resolveChannelPermissions(supabase, serverId, targetId, creator ? creator.id : room.id);
  const ok =
    perms.isMember &&
    !perms.channelMissing &&
    hasPermission(perms.bits, Permissions.VIEW_CHANNEL) &&
    (!creator || hasPermission(perms.bits, Permissions.CONNECT));
  if (!ok) throw fail(404, "MEMBER_NOT_FOUND", "Member not found in this server.");
}

/**
 * Which of `userIds` an invite would accept (same rule as assertInvitable, in one batch):
 * the room's invite list hides or marks the others. The invite itself still checks each one.
 */
async function invitable({ serverId, roomId, actorId, userIds = [] }) {
  await store.requireReady();
  const room = await roomOf(serverId, roomId);
  await roomActor(room, actorId, "invite");
  spend(`temp-room-invitable:${actorId}`, model.LIMITS.actions);
  const ids = [...new Set((Array.isArray(userIds) ? userIds : []).map((id) => String(id || "").trim().toLowerCase()).filter(Boolean))].slice(0, 50);
  if (!ids.length) return { invitable: [], refused: [] };
  const creator = room.temp_parent_id ? await store.loadChannel(serverId, room.temp_parent_id).catch(() => null) : null;
  const [membersRes, serverRes] = await Promise.all([
    supabase.from("server_members").select("user_id").eq("server_id", serverId).in("user_id", ids),
    supabase.from("servers").select("owner_id").eq("id", serverId).maybeSingle(),
  ]);
  if (membersRes.error) throw membersRes.error;
  if (serverRes.error) throw serverRes.error;
  const members = new Set((membersRes.data || []).map((r) => lower(r.user_id)));
  if (serverRes.data?.owner_id) members.add(lower(serverRes.data.owner_id));
  const memberIds = ids.filter((id) => members.has(id));
  const bits = memberIds.length ? await resolveChannelPermissionsBulk(supabase, serverId, creator ? creator.id : room.id, memberIds) : new Map();
  const out = { invitable: [], refused: [] };
  for (const id of ids) {
    const b = bits.get(id);
    const ok =
      !same(id, actorId) &&
      members.has(id) &&
      b != null &&
      hasPermission(b, Permissions.VIEW_CHANNEL) &&
      (!creator || hasPermission(b, Permissions.CONNECT));
    (ok ? out.invitable : out.refused).push(id);
  }
  return out;
}

async function invite({ io, serverId, roomId, actorId, targetId }) {
  await store.requireReady();
  const room = await roomOf(serverId, roomId);
  await roomActor(room, actorId, "invite");
  if (same(actorId, targetId)) throw fail(400, "SELF", "You cannot invite yourself.");
  const target = await resolveMemberPermissions(supabase, serverId, targetId);
  if (!target.isMember) throw fail(404, "MEMBER_NOT_FOUND", "Member not found in this server.");
  await assertInvitable(room, targetId);
  spend(`temp-room-action:${actorId}`, model.LIMITS.actions);
  const invited = [...new Set([...(room.temp_invited || []).map(String), String(targetId)])];
  if (invited.length > model.LIMITS.invitedMax) throw fail(409, "INVITES_FULL", "Too many people invited.");
  const next = await store.updateChannel(serverId, room.id, { temp_invited: invited });
  if (!next) throw fail(404, "NOT_FOUND", "Room not found.");
  noteChannel(next);
  if (next.temp_locked || next.temp_hidden) await rebuildAccess(next);
  // The invited person must see the room to get the card (the creator's rules still apply).
  if (await canViewChannel(serverId, room.id, targetId)) {
    if (next.temp_hidden) toUser(io, targetId, "server:channel:created", { serverId, channel: publicChannel(next) });
    const inviterName = await store.displayNameIn(serverId, actorId);
    toUser(io, targetId, "server:temp-room:invited", { serverId, channelId: next.id, name: next.name, byUserId: String(actorId), byName: inviterName || null });
  }
  void store.writeAudit({ serverId, actorId, action: "TEMP_ROOM_INVITE", targetId: room.id, changes: { userId: String(targetId) } });
  return next;
}

/** Remove a room. actorId null = it emptied out. */
async function closeRoom({ io, serverId, roomId, actorId = null, reason = "empty" }) {
  await store.requireReady();
  const room = await roomOf(serverId, roomId);
  if (actorId) {
    await roomActor(room, actorId, "close");
    spend(`temp-room-action:${actorId}`, model.LIMITS.actions);
  }
  cancel(room.id);
  cancelOwnerCheck(room.id);
  const viewers = await viewerIds(io, serverId, room.id);
  closing.add(lower(room.id));
  try {
    if (io) require("../../socket/serverVoiceHandlers").endServerVoiceChannel(io, room.id, "temp_room_closed");
    await store.deleteRoom(serverId, room.id);
  } finally {
    closing.delete(lower(room.id));
  }
  cancel(room.id);
  rooms.delete(lower(room.id));
  seenEmpty.delete(lower(room.id));
  clearChannelViewCache(serverId);
  for (const uid of viewers) {
    toUser(io, uid, "server:channel:deleted", { serverId, channelId: room.id, type: "voice", temp: { closed: true, reason, name: room.name } });
  }
  try {
    io?.in?.(`server-channel:${room.id}`)?.socketsLeave?.(`server-channel:${room.id}`);
  } catch {
    /* ignore */
  }
  void store.writeAudit({ serverId, actorId, action: "TEMP_ROOM_DELETE", targetId: room.id, changes: { name: room.name, reason } });
  return { ok: true };
}

// ── creator settings ──────────────────────────────────────────────────────────

async function assertChannelManager(serverId, channelId, actorId) {
  await assertActiveMember(serverId, actorId);
  const perms = await resolveChannelPermissions(supabase, serverId, actorId, channelId);
  if (!perms.isMember || perms.channelMissing || !hasPermission(perms.bits, Permissions.VIEW_CHANNEL)) throw fail(404, "NOT_FOUND", "Channel not found.");
  if (!hasPermission(perms.bits, Permissions.MANAGE_CHANNELS)) throw fail(403, "MISSING_PERMISSION", "Missing MANAGE_CHANNELS permission.");
}

async function getCreator({ serverId, channelId, actorId, lang = null }) {
  // A creator not set up yet shows the default room name in the reader's language.
  const defaults = () => model.normalizeConfig({}, { lang }).config;
  if (!(await store.ready())) return { ready: false, enabled: false, config: defaults() };
  const channel = await store.loadChannel(serverId, channelId);
  if (!channel) throw fail(404, "NOT_FOUND", "Channel not found.");
  await assertChannelManager(serverId, channel.id, actorId);
  if (channel.type !== "voice" || model.isTempRoom(channel)) throw fail(400, "NOT_VOICE_CHANNEL", "Only a voice channel can open rooms.");
  const config = model.configOf(channel);
  const open = config ? (await store.listRooms(serverId)).filter((r) => same(r.temp_parent_id, channel.id)).length : 0;
  return { ready: true, enabled: Boolean(config), config: config || defaults(), openRooms: open, maxRooms: model.LIMITS.roomsPerServer };
}

async function setCreator({ io, serverId, channelId, actorId, enabled, config: input, lang = null }) {
  await store.requireReady();
  const channel = await store.loadChannel(serverId, channelId);
  if (!channel) throw fail(404, "NOT_FOUND", "Channel not found.");
  await assertChannelManager(serverId, channel.id, actorId);
  if (channel.type !== "voice" || model.isTempRoom(channel)) throw fail(400, "NOT_VOICE_CHANNEL", "Only a voice channel can open rooms.");
  spend(`temp-creator-write:${actorId}`, model.LIMITS.configWrites);
  let value = null;
  if (enabled) {
    const parsed = model.normalizeConfig(input || {}, { lang });
    if (!parsed.ok) throw fail(400, parsed.error, parsed.error);
    if (parsed.config.placement === "category") {
      const cat = await store.loadChannel(serverId, parsed.config.categoryId);
      if (!cat || cat.type !== "category") throw fail(400, "BAD_CATEGORY", "Pick a category of this server.");
    }
    value = parsed.config;
  }
  const next = await store.updateChannel(serverId, channel.id, { temp_creator: value });
  if (!next) throw fail(404, "NOT_FOUND", "Channel not found.");
  noteChannel(next);
  // Nobody sits in a creator: whoever was there leaves (the next click opens a room).
  if (value && io) {
    const voice = require("../../socket/serverVoiceHandlers");
    for (const uid of seatedIds(channel.id)) {
      voice._internals.removeFromVoice(io, channel.id, uid);
      toUser(io, uid, "server:voice:force-disconnected", { serverId, channelId: channel.id, reason: "temp_creator" });
    }
  }
  void store.writeAudit({ serverId, actorId, action: "TEMP_CREATOR_UPDATE", targetId: channel.id, changes: { enabled: Boolean(value), ...(value || {}) } });
  await emitChannel(io, serverId, next);
  return next;
}

// ── creator rules changed ─────────────────────────────────────────────────────

/**
 * Channel overrides changed (routes/servers.js notifyAccess). Rooms hold a copy of their
 * creator's effective rules, so when the creator's own rules change, or its category's (it
 * follows them while it has none of its own), every open room of it is re-copied and the
 * normal access pass runs for the rooms (lists resync, seats that lost VIEW / CONNECT leave).
 * Returns the number of rooms rebuilt. Never throws.
 */
async function onAccessChanged(io, serverId, { channelId = null, channelIds = null } = {}) {
  const changed = new Set([channelId, ...(Array.isArray(channelIds) ? channelIds : [])].filter(Boolean).map(lower));
  if (!serverId || !changed.size) return 0;
  try {
    if (!(await store.ready())) return 0;
    const list = await store.listRooms(serverId);
    if (!list.length) return 0;
    const byCreator = new Map();
    for (const r of list) {
      const cid = lower(r.temp_parent_id);
      if (!cid) continue;
      if (!byCreator.has(cid)) byCreator.set(cid, []);
      byCreator.get(cid).push(r);
    }
    const rebuilt = [];
    for (const [cid, group] of byCreator) {
      let hit = changed.has(cid);
      if (!hit) {
        const creator = await store.loadChannel(serverId, cid).catch(() => null);
        hit = Boolean(creator?.parent_id && changed.has(lower(creator.parent_id)));
      }
      if (!hit) continue;
      for (const r of group) {
        if (changed.has(lower(r.id)) || closing.has(lower(r.id))) continue;
        const row = await store.loadChannel(serverId, r.id).catch(() => null);
        if (!row || !model.isTempRoom(row)) continue;
        noteChannel(row);
        await rebuildAccess(row);
        rebuilt.push(String(row.id));
      }
    }
    if (rebuilt.length) {
      const { notifyServerAccessChanged } = require("../serverAccessRealtime");
      void notifyServerAccessChanged(io, serverId, { channelIds: rebuilt });
    }
    return rebuilt.length;
  } catch (err) {
    console.warn("[TEMP_ROOMS] rules re-copy failed:", err?.message || err);
    return 0;
  }
}

// ── seat hooks ────────────────────────────────────────────────────────────────

function cancel(channelId) {
  const id = lower(channelId);
  const t = timers.get(id);
  if (t) clearTimeout(t);
  timers.delete(id);
}

function schedule(io, room, ms) {
  const id = lower(room.id);
  cancel(id);
  const t = setTimeout(() => {
    timers.delete(id);
    void closeIfEmpty(io, room.server_id, room.id);
  }, Math.max(0, ms));
  t.unref?.();
  timers.set(id, t);
}

async function closeIfEmpty(io, serverId, roomId) {
  if (seatedIds(roomId).length) return false;
  try {
    await closeRoom({ io, serverId, roomId, actorId: null, reason: "empty" });
    return true;
  } catch (err) {
    if (err?.code !== "NOT_FOUND") console.warn("[TEMP_ROOMS] close failed:", err?.message || err);
    return false;
  }
}

/** A seat was taken in channelId (socket join / move). */
function onSeatJoined(io, row, userId) {
  if (row) noteChannel(row);
  const id = lower(row?.id);
  const room = rooms.get(id);
  if (!room) return;
  cancel(id);
  seenEmpty.delete(id);
  if (room.temp_empty_since) {
    void store
      .updateChannel(room.server_id, room.id, { temp_empty_since: null })
      .then((next) => {
        if (!next) return;
        noteChannel(next);
        return emitChannel(io, next.server_id, next);
      })
      .catch(() => {});
  }
  if (userId == null || !room.temp_owner_id) return;
  if (same(room.temp_owner_id, userId)) {
    cancelOwnerCheck(id);
    return;
  }
  if (seatedIds(room.id).some((sid) => same(sid, room.temp_owner_id))) return;
  // A fresh room whose owner is still on the way (mic prompt, slow network): someone who
  // clicks it first does not take it. If the owner never comes, the room passes on once the
  // pending window is over.
  const left = ownerPendingMs(room);
  if (!room.temp_empty_since && left > 0) {
    armOwnerCheck(io, room, left);
    return;
  }
  // The owner left an emptying room (or never came) and someone is in it: the room goes to
  // whoever has been in it longest (the newcomer when the room was empty).
  const heir = model.pickNextOwner(seatedMembers(room.id), room.temp_owner_id) || String(userId);
  void transfer({ io, serverId: room.server_id, roomId: room.id, targetId: heir, reason: "owner_left" }).catch(() => {});
}

/** Time left in a fresh room's wait for its owner's first seat (0 = over). */
function ownerPendingMs(room, now = Date.now()) {
  const created = Date.parse(room?.created_at || "") || 0;
  if (!created) return 0;
  return Math.max(0, created + model.LIMITS.pendingJoinMs - now);
}

function cancelOwnerCheck(roomId) {
  const id = lower(roomId);
  const t = ownerChecks.get(id);
  if (t) clearTimeout(t);
  ownerChecks.delete(id);
}

function armOwnerCheck(io, room, ms) {
  const id = lower(room.id);
  if (ownerChecks.has(id)) return;
  const t = setTimeout(() => {
    ownerChecks.delete(id);
    const cur = rooms.get(id) || room;
    if (closing.has(id) || !cur.temp_owner_id) return;
    const seated = seatedMembers(cur.id);
    if (!seated.length || seated.some((p) => same(p.id, cur.temp_owner_id))) return;
    const heir = model.pickNextOwner(seated, cur.temp_owner_id);
    if (heir) void transfer({ io, serverId: cur.server_id, roomId: cur.id, targetId: heir, reason: "owner_left" }).catch(() => {});
  }, Math.max(0, ms) + 50);
  t.unref?.();
  ownerChecks.set(id, t);
}

/**
 * A seat left channelId (after the reconnect grace, a leave, a kick or a move). remaining =
 * the participants still seated. Never throws.
 */
async function onSeatLeft(io, serverId, channelId, userId, remaining = []) {
  const id = lower(channelId);
  if (!id || plain.has(id) || closing.has(id)) return;
  let room = rooms.get(id);
  try {
    if (!room) {
      if (!(await store.ready())) return;
      const row = await store.loadChannel(serverId, channelId);
      noteChannel(row);
      room = row && model.isTempRoom(row) ? row : null;
      if (!room) return;
    }
    if (!remaining.length) {
      const config = (await creatorConfig(serverId, room.temp_parent_id)) || model.normalizeConfig({}).config;
      const next = await store.updateChannel(serverId, room.id, { temp_empty_since: new Date().toISOString() }).catch(() => null);
      if (next) {
        noteChannel(next);
        await emitChannel(io, serverId, next);
      }
      schedule(io, next || room, model.closeDelayMs(config));
      return;
    }
    if (same(room.temp_owner_id, userId)) {
      const heir = model.pickNextOwner(remaining, userId);
      if (heir) await transfer({ io, serverId, roomId: room.id, targetId: heir, reason: "owner_left" });
    }
  } catch (err) {
    console.warn("[TEMP_ROOMS] seat-left hook failed:", err?.message || err);
  }
}

// ── sweeper ───────────────────────────────────────────────────────────────────

async function sweepOnce(io, now = Date.now()) {
  const { ready, rows } = await store.listAllRooms();
  if (!ready) return { ready: false, closed: 0 };
  let closed = 0;
  const seenNow = new Set();
  for (const room of rows) {
    noteChannel(room);
    const id = lower(room.id);
    if (timers.has(id)) continue;
    const seated = seatedIds(room.id).length > 0;
    const config = (await creatorConfig(room.server_id, room.temp_parent_id)) || model.normalizeConfig({}).config;
    const verdict = model.sweepVerdict({ room, seated, now, seenEmptyBefore: seenEmpty.has(id), delayMs: model.closeDelayMs(config) });
    if (verdict === "close") {
      if (await closeIfEmpty(io, room.server_id, room.id)) closed += 1;
    } else if (verdict === "wait" && !seated) {
      seenNow.add(id);
      // Left over without an empty mark (the node that held its seats restarted): mark it
      // now and close it after its delay (at least the orphan grace for reconnects) instead
      // of a second pass 15 minutes later. The timer re-checks the seats.
      if (!room.temp_empty_since && orphanAge(room, now) && !closing.has(id)) {
        const next = await store.updateChannel(room.server_id, room.id, { temp_empty_since: new Date(now).toISOString() }).catch(() => null);
        if (next) {
          noteChannel(next);
          void emitChannel(io, next.server_id, next);
        }
        schedule(io, next || room, Math.max(model.closeDelayMs(config), orphanGraceMs()));
      }
    }
  }
  seenEmpty.clear();
  for (const id of seenNow) seenEmpty.add(id);
  return { ready: true, closed };
}

/** A seatless room this old has outlived its owner's pending wait (sweepVerdict's own floor). */
function orphanAge(room, now) {
  const created = Date.parse(room?.created_at || "") || 0;
  return now - created >= model.LIMITS.pendingJoinMs * 2;
}

function orphanGraceMs() {
  const v = Number(process.env.TEMP_ROOMS_ORPHAN_GRACE_MS);
  return Number.isFinite(v) && v >= 0 ? v : 60_000;
}

let sweepTimer = null;
let started = false;

function start(io) {
  if (started || !io || process.env.NODE_ENV === "test" || process.env.TEMP_ROOMS_SWEEPER === "off") return;
  started = true;
  const job = require("../opsJobs").job("tempVoiceRoomsSweep", { everyMs: SWEEP_MS, where: "leader" });
  const tick = async () => {
    sweepTimer = null;
    try {
      if (job.gate({ leader: true, breaker: true })) {
        await job.run(async () => {
          const out = await sweepOnce(io);
          if (!out.ready) job.skip("not_ready");
          if (out.closed) console.log(`[TEMP_ROOMS] sweep closed ${out.closed} empty room(s)`);
        }, { onError: (e) => console.warn("[TEMP_ROOMS] sweep failed:", e?.message || e) });
      }
    } finally {
      sweepTimer = setTimeout(tick, SWEEP_MS);
      sweepTimer.unref?.();
    }
  };
  sweepTimer = setTimeout(tick, 90_000);
  sweepTimer.unref?.();
}

function _reset() {
  rooms.clear();
  plain.clear();
  for (const t of timers.values()) clearTimeout(t);
  timers.clear();
  for (const t of ownerChecks.values()) clearTimeout(t);
  ownerChecks.clear();
  closing.clear();
  seenEmpty.clear();
  creatorCache.clear();
  store.forgetReady();
}

module.exports = {
  model,
  store,
  noteChannel,
  openRoom,
  updateRoom,
  kick,
  transfer,
  invite,
  invitable,
  closeRoom,
  getCreator,
  setCreator,
  onSeatJoined,
  onSeatLeft,
  onAccessChanged,
  sweepOnce,
  start,
  isKnownRoom: (id) => rooms.has(lower(id)),
  hasCloseTimer: (id) => timers.has(lower(id)),
  _reset,
};
