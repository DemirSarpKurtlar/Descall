"use strict";

const cluster = require("../lib/cluster");
const { apiText } = require("../lib/apiError");
const { forwardedReplyMeta } = require("../lib/forwardedMessage");
const { resolveDmReplyMeta } = require("../lib/replyMeta");
const { bothShare: bothShareReceipts } = require("../lib/readReceipts");
const { typingFromUser } = require("../lib/typingUser");
const notifyPrefs = require("../lib/notifyPrefs");
const { checkMessageSend } = require("../lib/platformPolicy");
const { fanoutDmMessage } = require("../lib/messageFanout");
const supabase = require("../db/supabase");
const { normalizeIncomingMediaUrl } = require("../lib/privateMedia");
const iosPushContext = require("../lib/iosPushContext");
const { bt } = require("../lib/i18n");
const { put } = require("../lib/botText");
const friendSince = require("../lib/friendSince");
const premiumBadges = require("../lib/premium/badges");
const {
  loadUserProfile,
  savePresenceStatus,
  cacheUserProfile,
  broadcastUserProfileUpdate,
  enrichFriendEntry,
  toPublicUser,
  getCachedPublicUser,
  publicPresenceStatus,
  ensureCosmeticsCached,
  pickChatCosmetics,
} = require("../lib/userProfile");
const {
  presence,
  socketToUser,
  friends,
  pendingRequests,
  lastSeenByUserId,
  usernameById,
  dmUnreadByUser,
  notificationsByUser,
  dmHistory,
  MAX_DM_PER_CONV,
  MAX_NOTIFICATIONS,
  systemConfig,
  profanityWords,
  bannedUserIds,
  userRoles,
  rateLimitDm,
  userSessionStartMs,
  userOnlineAccumMs,
  dmBlockPairs,
  appendAudit,
  appendErrorLog,
} = require("../runtime/sharedState");
const { setupAdminSocket, notifyAdminRoom } = require("./adminHandlers");
const { publicFeatureFlags } = require("../lib/systemSettings");
const dmPrefs = require("../lib/dmConversationPrefs");
const {
  convKey,
  formatDmPreview,
  getLastDmMessage,
  cacheDmMessages,
  messageSender,
  mapDmRow,
  loadDmMessages,
  isAcceptedFriend,
  buildDmPreviewMaps,
  attachReactions,
} = require("../lib/dmMessages");
const { remainingUserSocketIds } = require("../lib/presenceRoster");
const { getPresenceFanout, refreshPresenceFor } = require("../runtime/presenceFanoutInstance");
const { registerGroupHandlers, removeUserFromAllGroupCalls } = require("./groupHandlers");
const { registerServerChannelHandlers } = require("./serverChannelHandlers");
const { registerPollHandlers } = require("./pollHandlers");
const { startPollSweeper } = require("../lib/polls");
const { registerServerVoiceHandlers, startAfkIdleScanner } = require("./serverVoiceHandlers");
const { scheduleTemporaryMemberCleanup } = require("../lib/serverMemberJoin");
const { groupSeatSocketGone } = require("./groupCallLifecycle");
const { toUtcIso } = require("../lib/datetime");
const {
  trackOffer,
  markAnswered,
  dropCrossedRing,
  bufferCalleeIce,
  answerReplayForCaller,
  isActiveDmCall,
  finalizeCall,
  getPendingCall,
  endedRecently,
  bufferCallerIce,
  listRingingForCallee,
  callStateByUuid,
  listActiveDmCalls,
  noteOfferStarted,
  hasOfferInFlight,
  dropEarlyIce,
  bufferedCallerIceCount,
} = require("../lib/dmCallLog");
const callDiag = require("../lib/callDiag");
const netq = require("../lib/connectionBar/model");
const { createRingFanout } = require("../lib/callRingFanout");
const { buildDmCallSummary, callSummaryMessageFields } = require("../lib/callSummary");
const { isBlockedEitherWay } = require("../lib/blocking");
const { routeDmSlashCommand } = require("../lib/dmSlashCommands");
const { planDmSend, planCallOffer } = require("../lib/messageRequestPolicy");
const {
  upsertMessageRequest,
  listMessageRequests,
  deleteMessageRequest,
  dropPendingRequestMessages,
  countPendingUnread,
  messageRequestPreview,
} = require("../lib/messageRequestStore");
const shop = require("../lib/shop");
const descoin = require("../lib/descoin");
const { touchLastSeen } = require("../lib/presenceTouch");
const { recordFirstMessage } = require("../lib/userAnalyticsStore");
const { screenShareSessions } = require("../runtime/sharedState");

// Basic anti-farm guards that don't belong in the ledger caps themselves:
// throttle how often a single socket can even ask for a heartbeat credit,
// and skip paying out messages that are exact repeats of the sender's last
// message (classic "spam the same text for coins" bot behavior).
const { rewardMessage } = require("../lib/descoinMessageReward");
// DesCoin anti-bot Faz 0 (monitor only): observes messages / heartbeats /
// connects and scores risk in the background. It never changes a credit.
const descoinAntibot = require("../lib/descoinAntibot");
const { socketIp } = require("../middleware/socketAuth");
const { registerDescoinHeartbeat } = require("./descoinHeartbeat");
const callCoinSessions = require("../lib/callCoinSessions");
// DM calls have no DB-backed screen-share session (unlike group calls' own
// `screenShareSessions`), so track it in-memory here purely to validate
// DesCoin screenshare heartbeats server-side instead of trusting the client.
const dmScreenSharingUsers = new Set();

async function notifyCallHistory(io, record) {
  if (!record) return;
  const payload = { call: record };
  emitToUser(io, record.callerId, "calls:updated", payload);
  emitToUser(io, record.calleeId, "calls:updated", payload);
}

/**
 * Drop a WhatsApp-style ended-call row into the DM thread for both people.
 * Presence does not matter: an offline callee still sees it on the next open.
 */
async function publishDmCallSummary(io, record) {
  if (!record?.callerId || !record?.calleeId) return;
  const callerName =
    usernameById.get(record.callerId) ||
    getCachedPublicUser(record.callerId)?.username ||
    "User";
  const summary = buildDmCallSummary(record, callerName);
  const content = JSON.stringify(summary);
  const { data: row, error } = await supabase
    .from("dm_messages")
    .insert({
      from_user_id: record.callerId,
      to_user_id: record.calleeId,
      content,
    })
    .select("id, created_at")
    .single();
  if (error || !row) {
    console.warn("[Call] DM summary insert failed:", error?.message || error);
    return;
  }

  const sender = messageSender(record.callerId, callerName);
  const timestamp = toUtcIso(row.created_at) || row.created_at;
  // Summary fields ride on the message itself: clients render the card from
  // msg.durationSeconds / msg.participantCount (the JSON text alone rendered
  // "< 1s · 0 participants" for every DM call since 2.9.88).
  const messagePayload = {
    ...callSummaryMessageFields(summary),
    id: row.id,
    from: sender,
    text: content,
    type: "call_summary",
    mediaUrl: null,
    mediaType: null,
    timestamp,
  };
  cacheDmMessages(convKey(record.callerId, record.calleeId), [
    { ...messagePayload, to: { id: record.calleeId } },
  ]);
  cluster.invalidate("dmConv", convKey(record.callerId, record.calleeId));

  const calleeSocket = getSocketForUser(io, record.calleeId);
  const calleeViewing = calleeSocket?.data?.activeDmPeer === record.callerId;
  if (!calleeViewing) {
    const unreadMap = ensureDmUnreadMap(record.calleeId);
    const unreadCount = (unreadMap.get(record.callerId) || 0) + 1;
    unreadMap.set(record.callerId, unreadCount);
    emitToUser(io, record.calleeId, "dm:unread:sync", {
      peerId: record.callerId,
      count: unreadCount,
    });
  }

  emitToUser(io, record.calleeId, "dm:message", { ...messagePayload, convWith: record.callerId });
  emitToUser(io, record.callerId, "dm:message", { ...messagePayload, convWith: record.calleeId });
}

let ringFanout = null;
/**
 * One ring-state tracker per process (lib/callRingFanout.js). Every way a DM
 * ring can end goes through it so the callee's other devices — sockets, the
 * iPhone's CallKit screen (VoIP end push) and closed-tab web notifications —
 * stop at once.
 */
function getRingFanout(io) {
  if (ringFanout) return ringFanout;
  ringFanout = createRingFanout({
    emitToUserRoom: (userId, event, payload, exceptSocketId) => {
      const target = io.to(`user:${userId}`);
      (exceptSocketId ? target.except(exceptSocketId) : target).emit(event, payload);
    },
    emitToUser: (userId, event, payload) => emitToUser(io, userId, event, payload),
    sendVoipEnd: (calleeId, end) => require("../lib/voipPush").sendCallEndVoip(calleeId, end),
    sendWebPushEnd: (calleeId, end) => require("../lib/webPush").sendCallRingEndedPush([calleeId], end),
    onMissed: (ring) => finishDmCall(io, ring.callerId, ring.calleeId, "missed"),
    onCallerLost: (ring) => finishDmCall(io, ring.callerId, ring.calleeId, "missed"),
    hasLiveSockets: (userId) => (io.sockets?.adapter?.rooms?.get(`user:${userId}`)?.size || 0) > 0 || cluster.hasRemoteUser(userId),
  });
  return ringFanout;
}

/** Peer ids of the connected DM calls `userId` is in. */
function activeDmPeersOf(userId) {
  const out = [];
  for (const call of listActiveDmCalls()) {
    if (call.callerId === userId) out.push(call.calleeId);
    else if (call.calleeId === userId) out.push(call.callerId);
  }
  return out;
}

async function finishDmCall(io, userA, userB, status, { originSocketId = null } = {}) {
  const record = await finalizeCall(userA, userB, status);
  // Ortak beyaz tahta: the call's board ends with the call (in memory only).
  try {
    const wb = require("./whiteboardHandlers");
    wb.endForKey(io, wb.dmKey(userA, userB), "call_ended");
  } catch {
    /* never block the call end */
  }
  // End-of-call DesCoin summary for both sides (only sessions that earned; never throws).
  // The side that hung up gets it on the device that hung up, the other on its devices.
  void callCoinSessions.finish(io, userA, { context: "dm", peerId: userB }, { originSocketId });
  void callCoinSessions.finish(io, userB, { context: "dm", peerId: userA });
  await notifyCallHistory(io, record);
  await publishDmCallSummary(io, record);
  return record;
}

function ensureSet(map, key) {
  if (!map.has(key)) map.set(key, new Set());
  return map.get(key);
}

function ensurePending(userId) {
  if (!pendingRequests.has(userId)) pendingRequests.set(userId, new Map());
  return pendingRequests.get(userId);
}

function ensureDmUnreadMap(userId) {
  if (!dmUnreadByUser.has(userId)) dmUnreadByUser.set(userId, new Map());
  return dmUnreadByUser.get(userId);
}

function getNotifications(userId) {
  return notificationsByUser.get(userId) || [];
}

/**
 * In-app notification. Pass the words as `titleKey` / `bodyKey` (+ `vars`) from the bot.notify.*
 * catalog: the entry gets the English text plus `i18n: { title, body }` refs (lib/botText.js),
 * so the app shows it in the user's language. Literal `title` / `body` (user content) stay as is.
 */
function pushNotification(io, userId, n) {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  const texts = {};
  if (n.titleKey) put(texts, "title", n.titleKey, n.vars);
  if (n.bodyKey) put(texts, "body", n.bodyKey, n.vars);
  const entry = {
    id,
    type: n.type,
    title: texts.title ?? n.title,
    body: texts.body ?? n.body,
    ...(texts.i18n ? { i18n: texts.i18n } : {}),
    read: false,
    createdAt: new Date().toISOString(),
    meta: n.meta || {},
  };
  const list = notificationsByUser.get(userId) || [];
  list.unshift(entry);
  if (list.length > MAX_NOTIFICATIONS) list.length = MAX_NOTIFICATIONS;
  notificationsByUser.set(userId, list);
  cluster.invalidate("notif", userId, { item: entry });
  emitToUser(io, userId, "notification:new", { notification: entry });
}

// Presence fan-out is scoped (friends + shared servers/groups) and coalesced
// in runtime/presenceFanoutInstance.js. `presenceScoped: false` restores the
// legacy global roster.
function broadcastUsers(io, userId) {
  const fanout = getPresenceFanout(io);
  if (fanout && userId != null) fanout.markDirty(userId);
  else if (fanout) fanout.flush();
}

function getSocketForUser(io, userId) {
  const p = presence.get(userId);
  if (!p?.socketId) return null;
  return io.sockets.sockets.get(p.socketId);
}

function getFriendList(userId) {
  const set = friends.get(userId);
  if (!set) return [];
  const out = [];
  for (const fid of set) {
    const last = getLastDmMessage(userId, fid);
    out.push({
      ...enrichFriendEntry(fid),
      lastMessage: formatDmPreview(last, userId),
      lastActivity: last?.timestamp || last?.created_at || null,
      friendsSince: friendSince.friendSinceFor(userId, fid),
    });
  }
  return out.sort((a, b) =>
    String(a?.username || "").localeCompare(String(b?.username || ""))
  );
}

function getPendingList(userId) {
  const m = pendingRequests.get(userId);
  if (!m) return [];
  // Newest request first.
  return friendSince.newestFirst(
    Array.from(m.keys()).map((id) => ({
      ...enrichFriendEntry(id, { relation: "other" }), // requester is not a friend yet
      requestedAt: friendSince.requestSinceFor(id, userId),
    })),
    "requestedAt",
  );
}

function emitToUser(io, userId, event, payload) {
  if (!userId) return;
  // Prefer durable per-user room so call invites survive presence-map races
  // and multi-tab sessions (socket always joins `user:${id}` on connect).
  const room = `user:${userId}`;
  const roomSet = io.sockets?.adapter?.rooms?.get(room);
  // Clustered: the room may only exist on another node; the adapter carries it there.
  if ((roomSet && roomSet.size > 0) || cluster.hasRemoteUser(userId)) {
    io.to(room).emit(event, payload);
    return;
  }
  const p = presence.get(userId);
  if (p?.socketId) {
    io.to(p.socketId).emit(event, payload);
  }
}

/**
 * Fresh friend list + pending requests to every device of `userId`
 * (`user:<id>` room). REST routes use this; they have no socket of their own.
 */
async function emitFriendState(io, userId, { requests = true } = {}) {
  if (!io || !userId) return;
  await loadFriendsFromDB(userId);
  // Other nodes reload their friends cache for this user (no-op on a single node).
  cluster.invalidate("friends", userId);
  await ensureCosmeticsCached([...(friends.get(userId) || [])]).catch(() => {});
  io.to(`user:${userId}`).emit("friend:list", getFriendList(userId));
  if (requests) io.to(`user:${userId}`).emit("friend:requests", getPendingList(userId));
  io.to(`user:${userId}`).emit("friend:outgoing", await listOutgoingRequests(userId));
}

async function buildSyncState(userId) {
  const dmMap = ensureDmUnreadMap(userId);
  // After a restart the in-memory counts are empty: fill them from dm_messages once.
  await require("../lib/dmUnread")
    .hydrateDmUnread({ db: supabase, userId, unreadMap: dmMap, friendIds: friends.get(userId) || null })
    .catch(() => {});
  const dmUnreadByPeer = {};
  for (const [k, v] of dmMap) {
    dmUnreadByPeer[k] = v;
  }
  const { dmPreviewsByPeer, dmLastActivityByPeer } = await buildDmPreviewMaps(userId);
  const dmPrefsList = await dmPrefs.listPrefs(userId);
  return {
    dmUnreadByPeer,
    dmPreviewsByPeer,
    dmLastActivityByPeer,
    dmPrefs: dmPrefsList,
    notifications: getNotifications(userId),
  };
}

function emitSyncState(io, userId, socket = null) {
  buildSyncState(userId)
    .then((state) => {
      if (socket) socket.emit("sync:state", state);
      else emitToUser(io, userId, "sync:state", state);
    })
    .catch((error) => console.warn("[DM] Sync state build failed:", error?.message || error));
}

/**
 * Requests I sent that are still waiting (polish world-social-10): the list behind
 * "Gönderilen" with its "Geri çek" button. Newest first.
 */
async function listOutgoingRequests(userId) {
  if (!userId) return [];
  try {
    const { data: rows, error } = await supabase
      .from("friendships")
      .select("friend_id, created_at")
      .eq("user_id", userId)
      .eq("status", "pending");
    if (error || !Array.isArray(rows) || rows.length === 0) return [];
    const ids = rows.map((r) => r.friend_id).filter(Boolean);
    const { data: users } = await supabase
      .from("users")
      .select("id, username, display_name, avatar_url")
      .in("id", ids);
    const byId = new Map((users || []).map((u) => [u.id, u]));
    return rows
      .map((r) => {
        const u = byId.get(r.friend_id);
        if (!u) return null;
        return {
          id: u.id,
          username: u.username,
          displayName: u.display_name || null,
          avatarUrl: u.avatar_url || null,
          requestedAt: r.created_at || null,
        };
      })
      .filter(Boolean)
      .sort((a, b) => String(b.requestedAt || "").localeCompare(String(a.requestedAt || "")));
  } catch {
    return [];
  }
}

async function emitOutgoingRequests(io, userId) {
  emitToUser(io, userId, "friend:outgoing", await listOutgoingRequests(userId));
}

async function findUserByUsername(username) {
  const clean = String(username || "").trim();
  if (!clean) return null;
  const { data, error } = await supabase
    .from("users")
    .select("id, username")
    // Exact name, case-insensitive: _ and % are not wildcards (polish world-social-13).
    .ilike("username", require("../lib/usernamePolicy").escapeLike(clean))
    .maybeSingle();
  if (error || !data) return null;
  return data;
}

// Load friends from database into memory
async function loadFriendsFromDB(userId) {
  try {
    // Fetch all accepted friendship rows involving this user
    const { data: rows, error } = await supabase
      .from("friendships")
      .select("user_id, friend_id, created_at")
      .or(`user_id.eq.${userId},friend_id.eq.${userId}`)
      .eq("status", "accepted");

    if (error) {
      console.error("[FRIENDS] loadFriendsFromDB query error:", error);
      return new Set();
    }

    // Collect the IDs of the OTHER party in each row
    const friendIds = [];
    for (const row of (rows || [])) {
      const otherId = row.user_id === userId ? row.friend_id : row.user_id;
      if (otherId && otherId !== userId) {
        friendIds.push(otherId);
        friendSince.rememberFriendSince(userId, otherId, row.created_at);
      }
    }

    if (friendIds.length === 0) {
      friends.set(userId, new Set());
      console.log(`[FRIENDS] No friends found for user ${userId}`);
      return new Set();
    }

    // Batch-fetch profile fields for friend rows / hover cards
    const { data: users, error: usersError } = await supabase
      .from("users")
      .select("id, username, avatar_url, display_name, bio, custom_status, banner_url, updated_at")
      .in("id", friendIds);

    if (usersError) console.error("[FRIENDS] loadFriendsFromDB users fetch error:", usersError);

    const friendSet = new Set();
    // Keep every accepted friendship id even if a profile row is missing —
    // otherwise a partial users query silently drops chats from the sidebar.
    for (const id of friendIds) friendSet.add(id);
    for (const u of (users || [])) {
      if (u?.username) usernameById.set(u.id, u.username);
      cacheUserProfile(u);
    }
    if ((users || []).length < friendIds.length) {
      console.warn(
        `[FRIENDS] Profile rows ${ (users || []).length }/${friendIds.length} for user ${userId}`
      );
    }

    friends.set(userId, friendSet);
    console.log(`[FRIENDS] Loaded ${friendSet.size} friends for user ${userId}`);
    return friendSet;
  } catch (e) {
    console.error("[FRIENDS] Error in loadFriendsFromDB:", e);
    return new Set();
  }
}

// Load pending friend requests from DB into memory
async function loadPendingRequestsFromDB(userId) {
  try {
    const { data: rows, error } = await supabase
      .from("friendships")
      .select("user_id, created_at")
      .eq("friend_id", userId)
      .eq("status", "pending");

    if (error) {
      console.error("[FRIENDS] loadPendingRequestsFromDB error:", error);
      return;
    }

    if (!rows || rows.length === 0) return;
    for (const r of rows) friendSince.rememberRequest(r.user_id, userId, r.created_at);

    const senderIds = rows.map((r) => r.user_id);
    const { data: users, error: usersError } = await supabase
      .from("users")
      .select("id, username, avatar_url, display_name, updated_at")
      .in("id", senderIds);

    if (usersError) {
      console.error("[FRIENDS] loadPendingRequestsFromDB users error:", usersError);
      return;
    }

    const pending = ensurePending(userId);
    for (const u of (users || [])) {
      if (!pending.has(u.id)) {
        pending.set(u.id, {
          id: u.id,
          username: u.username,
          avatarUrl: u.avatar_url || null,
        });
        usernameById.set(u.id, u.username);
        cacheUserProfile(u);
      }
    }
  } catch (e) {
    console.error("[FRIENDS] Error in loadPendingRequestsFromDB:", e);
  }
}

// Accept the pending friend request in the 'friendships' table (one row, requester → acceptor)
async function saveFriendshipToDB(requesterId, acceptorId) {
  try {
    const { data, error } = await supabase
      .from("friendships")
      .update({ status: "accepted" })
      .eq("user_id", requesterId)
      .eq("friend_id", acceptorId)
      .eq("status", "pending")
      .select("id");

    if (error) {
      console.error("[FRIENDS] Error accepting friendship in DB:", error);
      return false;
    }
    if (Array.isArray(data) && data.length > 0) {
      friendSince.markFriendsNow(requesterId, acceptorId);
      return true;
    }

    // No pending row (e.g. socket-only legacy request) — upsert accepted friendship.
    const { error: upsertError } = await supabase.from("friendships").upsert(
      {
        user_id: requesterId,
        friend_id: acceptorId,
        status: "accepted",
      },
      { onConflict: "user_id,friend_id" }
    );
    if (upsertError) {
      console.error("[FRIENDS] Error upserting accepted friendship:", upsertError);
      return false;
    }
    friendSince.markFriendsNow(requesterId, acceptorId);
    return true;
  } catch (e) {
    console.error("[FRIENDS] Error in saveFriendshipToDB:", e);
    return false;
  }
}

/** Persist a pending friend request (requester → target). */
async function createPendingFriendshipInDB(requesterId, targetId) {
  try {
    // Clear any stale non-accepted rows either direction, then insert pending.
    await supabase
      .from("friendships")
      .delete()
      .or(
        `and(user_id.eq.${requesterId},friend_id.eq.${targetId}),and(user_id.eq.${targetId},friend_id.eq.${requesterId})`
      )
      .neq("status", "accepted");

    const { data: existingAccepted } = await supabase
      .from("friendships")
      .select("id")
      .or(
        `and(user_id.eq.${requesterId},friend_id.eq.${targetId}),and(user_id.eq.${targetId},friend_id.eq.${requesterId})`
      )
      .eq("status", "accepted")
      .limit(1);

    if (existingAccepted?.length) return { ok: false, reason: "already_friends" };

    const { error } = await supabase.from("friendships").insert({
      user_id: requesterId,
      friend_id: targetId,
      status: "pending",
    });

    if (error) {
      // Unique conflict — treat as already pending
      if (String(error.code) === "23505" || /duplicate|unique/i.test(error.message || "")) {
        return { ok: false, reason: "already_pending" };
      }
      console.error("[FRIENDS] Error creating pending friendship:", error);
      return { ok: false, reason: "db_error", error };
    }
    return { ok: true };
  } catch (e) {
    console.error("[FRIENDS] Error in createPendingFriendshipInDB:", e);
    return { ok: false, reason: "db_error", error: e };
  }
}

// Remove friendship from the 'friends' table (both directions)
const FRIEND_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

async function removeFriendshipFromDB(userId, friendId) {
  // Both ids go into a PostgREST or() filter: anything with PostgREST syntax could widen the DELETE to
  // every row (security scan 17 Nov 2026, P0). Never run it with anything else.
  if (!FRIEND_ID_RE.test(String(userId)) || !FRIEND_ID_RE.test(String(friendId))) return false;
  try {
    const { error } = await supabase
      .from("friendships")
      .delete()
      .or(`and(user_id.eq.${userId},friend_id.eq.${friendId}),and(user_id.eq.${friendId},friend_id.eq.${userId})`);

    if (error) console.error("[FRIENDS] Error removing friendship from DB:", error);
    else friendSince.forgetFriendship(userId, friendId);
    return !error;
  } catch (e) {
    console.error("[FRIENDS] Error in removeFriendshipFromDB:", e);
    return false;
  }
}

function registerSocketHandlers(io) {
  startAfkIdleScanner(io);
  // Geçici sesli odalar: leader sweeper for rooms left without a close timer.
  require("../lib/tempVoiceRooms").start(io);
  if (process.env.NODE_ENV !== "test") startPollSweeper(io);
  io.on("connection", (socket) => {
    const me = socket.user;
    const myId = me.id;

    if (systemConfig.maintenanceMode && me.username !== "admin") {
      socket.emit("system:maintenance", { message: "Server is in maintenance mode." });
      socket.disconnect(true);
      return;
    }

    try {
      descoinAntibot.onSocketConnect(socket, myId, socketIp(socket));
    } catch {
      /* monitoring must never affect the connection */
    }
    // Optional client hints for the anti-bot monitor (webdriver / headless /
    // device fingerprint, hashed on arrival). At most 3 per connection, small
    // payloads only; nothing is sent back.
    let antibotSignalsLeft = 3;
    socket.on("antibot:signals", (payload) => {
      if (antibotSignalsLeft <= 0) return;
      antibotSignalsLeft -= 1;
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) return;
      try {
        if (JSON.stringify(payload).length > 2048) return;
      } catch {
        return;
      }
      descoinAntibot.onClientSignals(myId, payload);
    });

    // Liveness probe used by clients right after returning to the foreground
    // (zombie-socket detection). Registered first, answers immediately.
    socket.on("app:ping", (ack) => {
      if (typeof ack === "function") ack(Date.now());
    });

    // "Rozet kazandın" was opened on one device: the user's other sockets drop the same card
    // (frontend/src/lib/badgeCelebration.js). Ids only, to the sender's own room, no DB.
    socket.on("special-badge:celebrated", (payload = {}) => {
      const ids = Array.isArray(payload?.ids) ? payload.ids : [];
      const clean = [...new Set(ids.filter((id) => typeof id === "string" && /^[a-z0-9]{2,32}$/.test(id)))].slice(0, 20);
      if (!clean.length) return;
      socket.to(`user:${myId}`).emit("special-badge:celebrated", { ids: clean });
    });

    // Sistem page: rollout rules resolved for this account and platform (lib/featureRollout.js).
    socket.emit("features:updated", publicFeatureFlags(systemConfig.featureFlags, { userId: myId, platform: require("../lib/edgeRealtime").clientPlatform(socket) }));
    try {
      const { service: maintenance } = require("../runtime/maintenanceInstance");
      socket.emit("maintenance:state", { maintenance: maintenance.publicState(), serverTime: new Date().toISOString() });
    } catch {
      /* best effort */
    }
    // 2.11.6: where this client should connect next time (Cloudflare Hub or Render).
    require("../runtime/edgeRuntime").sendAdvice(socket);

    if (!userRoles.has(myId)) {
      userRoles.set(myId, me.username === "admin" || me.is_admin ? "admin" : "user");
    }
    userSessionStartMs.set(myId, Date.now());

    usernameById.set(myId, me.username);

    const existingPresence = presence.get(myId);
    presence.set(myId, {
      username: me.username,
      status: existingPresence?.status || "online",
      socketId: socket.id,
      avatar_url: existingPresence?.avatar_url || me.avatar_url || null,
    });
    socket.join(`user:${myId}`);
    socketToUser.set(socket.id, myId);
    // A caller whose app blipped keeps ringing; a DM peer learns we are back
    // (its client stops counting toward "peer lost").
    getRingFanout(io).callerSocketsBack(myId);
    for (const peerId of activeDmPeersOf(myId)) {
      emitToUser(io, peerId, "call:peer-presence", { peerId: myId, online: true });
    }
    // Native iOS app sockets identify with auth.platform === "ios" (used for push context).
    const fromIosApp = String(socket?.handshake?.auth?.platform || "").toLowerCase() === "ios";
    socket.data.activeDmPeer = null;
    // 2.11.3+ clients merge `presence:delta`; older builds get scoped snapshots.
    socket.data.presenceDelta = Number(socket.handshake?.auth?.presence) >= 2;

    // Durable activity timestamp for admin "recently active" boards.
    touchLastSeen(myId).catch(() => {});
    // DB incident 29 Nov 2026: offline deliveries below wait a random 1-45 s right after a
    // deploy or during a reconnect wave (lib/dbLoad/connectWave.js).
    const connectWave = require("../lib/dbLoad/connectWave");
    connectWave.noteConnect();
    const stillHere = () => socket.connected;
    // Davet ödülleri: a visit the day after sign-up is the invitee's return; unread notices toast.
    connectWave.deferDuringWave(
      () => void require("../lib/referrals/engine").noteSeen({ io, userId: myId }).catch(() => {}),
      { stillWanted: stillHere }
    );

    setupAdminSocket(io, socket);
    // Sunucu Ağı live push (admin:nodes:watch, owner room only): lib/nodeKeys/monitor.js.
    require("../lib/nodeKeys/monitor").setupSocket(io, socket);
    // Canlı popup: receipts from the recipient + missed popups shown on connect.
    require("./popupReceipts").registerPopupReceipts(io, socket);

    // Load friends + full profile, then emit connected with displayName etc.
    // Never let a single failed sub-task block friend:list / connected —
    // that left the SPA with empty chats/friends/groups until reconnect.
    Promise.allSettled([
      loadFriendsFromDB(myId),
      loadPendingRequestsFromDB(myId),
      loadUserProfile(myId),
    ]).then((results) => {
      const profile = results[2]?.status === "fulfilled" ? results[2].value : null;
      for (let i = 0; i < results.length; i++) {
        if (results[i].status === "rejected") {
          console.error(`[FRIENDS] Boot task ${i} failed for ${myId}:`, results[i].reason);
        }
      }
      if (profile) {
        me.avatar_url = profile.avatar_url;
        me.display_name = profile.display_name;
        me.displayName = profile.display_name;
        me.bio = profile.bio;
        me.custom_status = profile.custom_status;
        me.banner_url = profile.banner_url;
        me.updated_at = profile.updated_at;
        me.is_admin = Boolean(profile.is_admin);
        socket.user.avatar_url = profile.avatar_url;
        socket.user.display_name = profile.display_name;
        socket.user.displayName = profile.display_name;
        socket.user.is_admin = Boolean(profile.is_admin);
        if (profile.is_admin || me.username === "admin") {
          userRoles.set(myId, "admin");
          try {
            socket.join("admin");
          } catch {
            /* admin live-listen room is best-effort */
          }
        }
        const p = presence.get(myId);
        if (p) {
          p.avatar_url = profile.avatar_url;
          if (!existingPresence) {
            const allowed = ["online", "idle", "dnd", "invisible"];
            const restored = allowed.includes(profile.presence_status)
              ? profile.presence_status
              : "online";
            p.status = restored;
          }
          presence.set(myId, p);
        }
      }

      try {
        socket.emit("connected", {
          user: profile ? toPublicUser(profile, { relation: "self" }) : me,
          message: "Socket connected successfully.",
        });
        socket.emit("status:current", { status: presence.get(myId)?.status || "online" });
        const friendIds = [...(friends.get(myId) || [])];
        // Descall+ / Ultra badges of the friends (one batched lookup, cached) ride on the same rows.
        Promise.all([
          ensureCosmeticsCached(friendIds).catch(() => {}),
          premiumBadges.plansFor([myId, ...friendIds, ...(pendingRequests.get(myId)?.keys() || [])]).catch(() => {}),
        ])
          .then(() => {
            // My own roster row gets the badge once it is known.
            if (premiumBadges.cachedPlan(myId)) broadcastUsers(io, myId);
          })
          .finally(() => {
            // 2.11.7: reconnects with an unchanged list get "same" (boot diet).
            require("../lib/bootDiet").emitBootFriendList(socket, getFriendList(myId), {
              enabled: require("../lib/systemSettings").flagEnabledFor(systemConfig.featureFlags, "bootDiet", { userId: myId, platform: require("../lib/edgeRealtime").clientPlatform(socket) }),
            });
            socket.emit("friend:requests", getPendingList(myId));
            listMessageRequests(supabase, myId)
              .then((list) => socket.emit("dm:requests", list))
              .catch(() => {});
          });
      } catch (emitErr) {
        console.error("[FRIENDS] Boot emit failed:", emitErr);
        socket.emit("connected", { user: me, message: "Socket connected successfully." });
        socket.emit("friend:list", []);
        socket.emit("friend:requests", []);
        socket.emit("dm:requests", []);
      }
      emitSyncState(io, myId, socket);
      getPresenceFanout(io).userOnline(myId);

      try {
        const { getActiveTimeout } = require("../lib/moderation");
        const activeTimeout = getActiveTimeout(myId);
        if (activeTimeout) socket.emit("system:timeout", activeTimeout);
      } catch {
        /* ignore */
      }

      // End-of-call DesCoin summaries that finished while no socket was online (memory only).
      callCoinSessions.flushPending(socket, myId);

      connectWave.deferDuringWave(
        () => {
          // Deliver any gift popups the recipient missed while offline (e.g. an
          // admin gifted them a cosmetic before they ever connected this
          // session). Delivered once per gift via the notified_at flag.
          shop
            .getUnnotifiedGifts(myId)
            .then((pending) => {
              if (!pending.length) return;
              pending.forEach((gift) => {
                if (!gift.item) return;
                socket.emit("shop:gift:received", { item: gift.item, message: gift.message, from: gift.from });
              });
              shop.markGiftsNotified(pending.map((g) => g.inventoryId)).catch(() => {});
            })
            .catch((err) => console.warn("[shop] failed to deliver pending gifts:", err.message));

          // Special badges granted or taken back while this person was offline.
          require("../lib/specialBadgeNotify")
            .deliverPending(io, myId, { socket })
            .catch((err) => console.warn("[special-badges] failed to deliver pending:", err.message));
          // Automatic badges whose date window is open right now (lib/autoBadges).
          require("../lib/autoBadges").noteActive(myId, { io }).catch(() => {});

          // Same deferred-delivery pattern for admin DesCoin grants that carried
          // a message (the recipient was offline when the admin sent it).
          descoin
            .getUnnotifiedGrants(myId)
            .then((pending) => {
              if (!pending.length) return;
              pending.forEach((grant) => {
                socket.emit("descoin:gift", { amount: grant.amount, message: grant.message, from: grant.from });
              });
              descoin.markGrantsNotified(pending.map((g) => g.ledgerId)).catch(() => {});
            })
            .catch((err) => console.warn("[descoin] failed to deliver pending grants:", err.message));
        },
        { stillWanted: stillHere }
      );
    });

    socket.on("status:set", async ({ status } = {}) => {
      const allowed = ["online", "idle", "dnd", "invisible"];
      const s = allowed.includes(status) ? status : "online";
      const p = presence.get(myId);
      const prevStatus = p?.status || "online";
      if (p) {
        p.status = s;
        presence.set(myId, p);
      }
      await savePresenceStatus(myId, s);
      socket.emit("status:current", { status: s });
      broadcastUsers(io, myId);
      io.to(socket.id).emit("friend:list", getFriendList(myId));
      // Invisible hides the live game / app too (polish world-social-04).
      void require("./activityHandlers").onPresenceStatusChange(io, myId, me.username, prevStatus, s);
    });

    socket.on("friend:list", async () => {
      // Always rehydrate from DB — an empty in-memory Set must not stick
      // forever after a transient boot failure or missed accept event.
      await loadFriendsFromDB(myId);
      await loadPendingRequestsFromDB(myId);
      await Promise.all([
        ensureCosmeticsCached([...(friends.get(myId) || [])]).catch(() => {}),
        premiumBadges.plansFor([...(friends.get(myId) || []), ...(pendingRequests.get(myId)?.keys() || [])]).catch(() => {}),
      ]);
      socket.emit("friend:list", getFriendList(myId));
      socket.emit("friend:requests", getPendingList(myId));
      socket.emit("friend:outgoing", await listOutgoingRequests(myId));
      socket.emit("dm:requests", await listMessageRequests(supabase, myId));
    });

    socket.on("friend:request", async ({ toUsername } = {}) => {
      try {
        const target = await findUserByUsername(toUsername);
        if (!target) {
          appendErrorLog("friend:request", "User not found", { toUsername }, myId, me.username);
          return socket.emit("friend:error", { message: "User not found." });
        }
        if (target.id === myId) {
          appendErrorLog("friend:request", "Cannot add self", {}, myId, me.username);
          return socket.emit("friend:error", { message: "You cannot add yourself." });
        }
        if (await isBlockedEitherWay(myId, target.id)) {
          return socket.emit("friend:error", { message: "You can't send a request to this user." });
        }
        const myFriends = ensureSet(friends, myId);
        if (myFriends.has(target.id) || ensureSet(friends, target.id).has(myId)) {
          appendErrorLog("friend:request", "Already friends", { targetId: target.id, targetUsername: target.username }, myId, me.username);
          return socket.emit("friend:error", { message: "Already friends." });
        }

        // DB is source of truth — also catches REST-sent / cross-instance pending rows
        const { data: existingRows } = await supabase
          .from("friendships")
          .select("id, status, user_id, friend_id")
          .or(
            `and(user_id.eq.${myId},friend_id.eq.${target.id}),and(user_id.eq.${target.id},friend_id.eq.${myId})`
          );

        if (existingRows?.some((r) => r.status === "accepted")) {
          ensureSet(friends, myId).add(target.id);
          ensureSet(friends, target.id).add(myId);
          refreshPresenceFor(myId, target.id);
          return socket.emit("friend:error", { message: "Already friends." });
        }
        // They already asked me: adding them accepts it (polish world-social-19).
        if (
          existingRows?.some((r) => r.status === "pending" && String(r.user_id) === String(target.id))
          || pendingRequests.get(myId)?.has(target.id)
        ) {
          return acceptFrom(target.id);
        }
        if (existingRows?.some((r) => r.status === "pending")) {
          return socket.emit("friend:error", { message: "Request already pending." });
        }

        const theirPending = ensurePending(target.id);
        if (theirPending.has(myId)) {
          appendErrorLog("friend:request", "Request already pending", { targetId: target.id }, myId, me.username);
          return socket.emit("friend:error", { message: "Request already pending." });
        }

        // Request -> remove -> request loops pushed the target every round (world-social-05).
        const limit = require("../lib/friendRequestLimits").takeFriendRequest(myId, target.id);
        if (!limit.ok) {
          return socket.emit("friend:error", { message: limit.error, code: "rate_limited", retryAfterSec: limit.retryAfterSec });
        }

        const created = await createPendingFriendshipInDB(myId, target.id);
        if (!created.ok) {
          if (created.reason === "already_friends") {
            return socket.emit("friend:error", { message: "Already friends." });
          }
          if (created.reason === "already_pending") {
            return socket.emit("friend:error", { message: "Request already pending." });
          }
          return socket.emit("friend:error", { message: "Could not send request." });
        }

        theirPending.set(myId, { id: myId, username: me.username, avatarUrl: me.avatar_url || null });
        friendSince.markRequestNow(myId, target.id);
        usernameById.set(myId, me.username);
        emitToUser(io, target.id, "friend:request:incoming", {
          from: enrichFriendEntry(myId, { relation: "other" }),
        });
        // Keep recipient's pending list in sync even if they missed the incoming event
        emitToUser(io, target.id, "friend:requests", getPendingList(target.id));
        pushNotification(io, target.id, {
          type: "friend_request",
          titleKey: "bot.notify.friendRequestTitle",
          bodyKey: "bot.notify.friendRequestBody",
          vars: { from: me.username },
          meta: { fromUserId: myId },
        });
        try {
          // Only the first request of a pair in 24 h reaches the target's devices.
          if (require("../lib/friendRequestLimits").shouldPushFriendRequest(myId, target.id)) {
            const { sendFriendRequestPush } = require("../lib/webPush");
            void sendFriendRequestPush(target.id, {
              fromId: myId,
              from: me.username,
            });
            // Re-engagement: email fallback when they are away (lib/reengage.js, off by default).
            require("../lib/reengage").fire("onFriendRequest", { toUserId: target.id, fromId: myId, fromName: me.username });
          }
        } catch (pushErr) {
          console.warn("[Friends] request push skipped:", pushErr?.message || pushErr);
        }
        socket.emit("friend:request:sent", { to: target.username });
        void emitOutgoingRequests(io, myId);
      } catch (e) {
        console.error("[Friends] request error:", e);
        socket.emit("friend:error", { message: "Could not send request." });
      }
    });

    socket.on("friend:accept", async (payload = {}) => {
      const fromUserId = String(payload?.fromUserId || payload?.userId || "").trim();
      if (!fromUserId) {
        socket.emit("friend:error", { message: "Invalid user ID" });
        return;
      }
      await acceptFrom(fromUserId);
    });

    // Shared with friend:request: adding someone who already asked you accepts it.
    async function acceptFrom(fromUserId) {
      // Never across a block, either way (REST /friends/accept already refused it).
      if (fromUserId === myId || await isBlockedEitherWay(myId, fromUserId)) {
        socket.emit("friend:error", apiText("message", "You can't add this user.", null, { code: "blocked" }));
        return;
      }

      // Verify pending request exists in DB (handles REST-sent requests not in memory)
      const { data: pendingRow, error: checkError } = await supabase
        .from("friendships")
        .select("id")
        .eq("user_id", fromUserId)
        .eq("friend_id", myId)
        .eq("status", "pending")
        .maybeSingle();

      if (checkError) {
        console.error("[Friends] Accept check error:", checkError);
        socket.emit("friend:error", { message: "Database error checking request" });
        return;
      }

      const theirPending = pendingRequests.get(myId);
      const inMemory = Boolean(theirPending?.has(fromUserId));

      if (!pendingRow && !inMemory) {
        console.log("[Friends] No pending request found:", { fromUserId, myId });
        socket.emit("friend:error", { message: "Friend request not found or already processed" });
        socket.emit("friend:requests", getPendingList(myId));
        return;
      }

      // Update memory
      const fromProf = theirPending?.get(fromUserId);
      if (theirPending?.has(fromUserId)) {
        theirPending.delete(fromUserId);
        if (theirPending.size === 0) pendingRequests.delete(myId);
      }

      ensureSet(friends, myId).add(fromUserId);
      ensureSet(friends, fromUserId).add(myId);
      refreshPresenceFor(myId, fromUserId);
      if (fromProf?.username) usernameById.set(fromUserId, fromProf.username);

      // Accept in DB — update pending, or upsert accepted for legacy memory-only requests
      const saved = await saveFriendshipToDB(fromUserId, myId);
      if (!saved) {
        // Roll back memory so UI can restore the pending request
        ensureSet(friends, myId).delete(fromUserId);
        ensureSet(friends, fromUserId).delete(myId);
        ensurePending(myId).set(fromUserId, fromProf || { id: fromUserId, username: usernameById.get(fromUserId) || "?" });
        socket.emit("friend:error", { message: "Failed to save friendship" });
        socket.emit("friend:requests", getPendingList(myId));
        return;
      }

      emitToUser(io, fromUserId, "friend:accepted", { by: { id: myId, username: me.username } });
      pushNotification(io, fromUserId, {
        type: "friend_accepted",
        titleKey: "bot.notify.friendAcceptedTitle",
        bodyKey: "bot.notify.friendAcceptedBody",
        vars: { from: me.username },
        meta: { userId: myId },
      });

      // Every device of the acceptor (phone app + web tab), not just this socket.
      emitToUser(io, myId, "friend:accepted", { by: { id: fromUserId } });
      emitToUser(io, myId, "friend:list", getFriendList(myId));
      emitToUser(io, myId, "friend:requests", getPendingList(myId));
      emitSyncState(io, myId);
      emitToUser(io, fromUserId, "friend:list", getFriendList(fromUserId));
      emitToUser(io, fromUserId, "friend:requests", getPendingList(fromUserId));
      emitSyncState(io, fromUserId);
      
      void emitOutgoingRequests(io, fromUserId);
      console.log("[Friends] Request accepted:", { fromUserId, by: myId });
    }

    // Take back a request I sent (polish world-social-10).
    socket.on("friend:cancel", async (payload = {}) => {
      const toUserId = String(payload?.toUserId || payload?.userId || "").trim();
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(toUserId)) {
        socket.emit("friend:error", apiText("message", "Invalid user ID"));
        return;
      }
      const { error } = await supabase
        .from("friendships")
        .delete()
        .eq("user_id", myId)
        .eq("friend_id", toUserId)
        .eq("status", "pending");
      if (error) {
        socket.emit("friend:error", apiText("message", "Could not cancel the request."));
        await emitOutgoingRequests(io, myId);
        return;
      }
      const theirPending = pendingRequests.get(toUserId);
      if (theirPending?.has(myId)) {
        theirPending.delete(myId);
        if (theirPending.size === 0) pendingRequests.delete(toUserId);
      }
      emitToUser(io, toUserId, "friend:requests", getPendingList(toUserId));
      await emitOutgoingRequests(io, myId);
    });

    socket.on("friend:decline", async (payload = {}) => {
      const fromUserId = String(payload?.fromUserId || payload?.userId || "").trim();
      if (!fromUserId) {
        socket.emit("friend:error", { message: "Invalid user ID" });
        return;
      }
      
      try {
        // First delete from database
        const { error: deleteError } = await supabase
          .from("friendships")
          .delete()
          .eq("user_id", fromUserId)
          .eq("friend_id", myId)
          .eq("status", "pending");
        
        if (deleteError) {
          console.error("[Friends] Decline error:", deleteError);
          socket.emit("friend:error", { message: "Failed to decline request" });
          return;
        }
        
        // Then remove from memory
        const theirPending = pendingRequests.get(myId);
        if (theirPending?.has(fromUserId)) {
          theirPending.delete(fromUserId);
          if (theirPending.size === 0) pendingRequests.delete(myId);
        }
        
        // Update friend list for the sender to remove pending status
        io.to(`user:${fromUserId}`).emit("friend:list", getFriendList(fromUserId));
        void emitOutgoingRequests(io, fromUserId);
        
        emitToUser(io, myId, "friend:requests", getPendingList(myId));
        emitToUser(io, myId, "friend:list", getFriendList(myId));
        
        console.log("[Friends] Request declined:", { fromUserId, by: myId });
      } catch (err) {
        console.error("[Friends] Decline error:", err);
        socket.emit("friend:error", { message: "Failed to decline request" });
      }
    });

    socket.on("dm:request:list", async () => {
      socket.emit("dm:requests", await listMessageRequests(supabase, myId));
    });

    socket.on("dm:request:accept", async ({ fromUserId } = {}) => {
      const fromId = String(fromUserId || "").trim();
      if (!fromId || fromId === myId) {
        socket.emit("dm:request:error", { message: "Message request not found.", fromUserId: fromId || null });
        return;
      }
      // A request that outlived a block (either way) is dropped, never accepted.
      if (await isBlockedEitherWay(myId, fromId)) {
        const stale = await deleteMessageRequest(supabase, fromId, myId);
        if (stale && !(await isAcceptedFriend(myId, fromId))) {
          await dropPendingRequestMessages(supabase, { fromUserId: fromId, toUserId: myId, since: stale.createdAt });
        }
        socket.emit("dm:request:error", { ...apiText("message", "Message request not found."), fromUserId: fromId });
        socket.emit("dm:requests", await listMessageRequests(supabase, myId));
        return;
      }
      const removed = await deleteMessageRequest(supabase, fromId, myId);
      if (!removed) {
        socket.emit("dm:request:error", { message: "Message request not found.", fromUserId: fromId });
        socket.emit("dm:requests", await listMessageRequests(supabase, myId));
        return;
      }
      if (removed.username) usernameById.set(fromId, removed.username);
      ensureSet(friends, myId).add(fromId);
      ensureSet(friends, fromId).add(myId);
      refreshPresenceFor(myId, fromId);
      const saved = await saveFriendshipToDB(fromId, myId);
      if (!saved) {
        ensureSet(friends, myId).delete(fromId);
        ensureSet(friends, fromId).delete(myId);
        await upsertMessageRequest(supabase, {
          fromUserId: fromId,
          toUserId: myId,
          username: removed.username,
          avatarUrl: removed.avatarUrl,
          preview: removed.preview,
        });
        socket.emit("dm:request:error", { message: "Could not accept message request.", fromUserId: fromId });
        socket.emit("dm:requests", await listMessageRequests(supabase, myId));
        return;
      }
      emitToUser(io, myId, "dm:requests", await listMessageRequests(supabase, myId));
      emitToUser(io, myId, "friend:list", getFriendList(myId));
      emitToUser(io, myId, "friend:accepted", { by: { id: fromId, username: removed.username } });
      emitToUser(io, fromId, "dm:request:accepted", { byUserId: myId, username: me.username });
      emitToUser(io, fromId, "friend:list", getFriendList(fromId));
      // The messages written while the request was pending are in dm_messages: hand both
      // sides the thread now (the recipient had nothing loaded, the sender only local rows)
      // and give the recipient the unread badge they would have had as a friend.
      try {
        const key = convKey(myId, fromId);
        dmHistory.delete(key);
        cluster.invalidate("dmConv", key);
        const [mine, theirs] = await Promise.all([
          loadDmMessages(myId, fromId),
          loadDmMessages(fromId, myId),
        ]);
        const unread = countPendingUnread(mine.messages, { fromUserId: fromId, since: removed.createdAt });
        if (unread > 0) {
          const unreadMap = ensureDmUnreadMap(myId);
          const count = Math.max(unreadMap.get(fromId) || 0, unread);
          unreadMap.set(fromId, count);
          cluster.invalidate("dmUnread", myId, { peer: fromId, count });
        }
        emitToUser(io, myId, "dm:history", { withUserId: fromId, messages: mine.messages });
        emitToUser(io, fromId, "dm:history", { withUserId: myId, messages: theirs.messages });
        if (unread > 0) emitToUser(io, myId, "dm:unread:sync", { peerId: fromId, count: ensureDmUnreadMap(myId).get(fromId) || unread });
      } catch (err) {
        console.warn("[DM request] thread after accept failed:", err?.message || err);
      }
      emitSyncState(io, myId);
      emitSyncState(io, fromId);
    });

    socket.on("dm:request:decline", async ({ fromUserId } = {}) => {
      const fromId = String(fromUserId || "").trim();
      if (!fromId) return;
      const declined = await deleteMessageRequest(supabase, fromId, myId);
      // A declined request takes its stored messages with it, unless the two became
      // friends some other way meanwhile (then the thread is already theirs).
      if (declined && !(await isAcceptedFriend(myId, fromId))) {
        await dropPendingRequestMessages(supabase, { fromUserId: fromId, toUserId: myId, since: declined.createdAt });
      }
      emitToUser(io, myId, "dm:requests", await listMessageRequests(supabase, myId));
      emitToUser(io, fromId, "dm:request:declined", { byUserId: myId });
    });

    socket.on("friend:remove", async ({ friendId } = {}) => {
      if (typeof friendId !== "string" || !FRIEND_ID_RE.test(friendId)) return;
      const a = friends.get(myId);
      const b = friends.get(friendId);
      if (a) a.delete(friendId);
      if (b) b.delete(myId);
      refreshPresenceFor(myId, friendId);
      ensureDmUnreadMap(myId).delete(friendId);
      ensureDmUnreadMap(friendId).delete(myId);
      
      // Remove friendship from database
      await removeFriendshipFromDB(myId, friendId);
      // Yakın arkadaşlar: the pair leaves both close friends lists (fire and forget).
      void require("../lib/closeFriends").onFriendshipEnded(myId, friendId);
      
      emitToUser(io, myId, "friend:list", getFriendList(myId));
      emitSyncState(io, myId);
      emitToUser(io, friendId, "friend:list", getFriendList(friendId));
      emitSyncState(io, friendId);
    });

    socket.on("dm:set_active", ({ withUserId } = {}) => {
      socket.data.activeDmPeer = typeof withUserId === "string" ? withUserId : null;
    });

    // Native iOS app: which chat is on screen and whether the app is in the
    // foreground, so its alert pushes skip the chat being read (lib/iosPushContext.js).
    socket.on("push:ios-context", (payload = {}) => {
      if (!fromIosApp || !payload || typeof payload !== "object") return;
      iosPushContext.report({
        userId: myId,
        socketId: socket.id,
        token: payload.token,
        foreground: payload.foreground === true,
        chat: payload.chat,
      });
    });

    socket.on("typing:start", async (payload = {}) => {
      const { context = "dm", toUserId, groupId, channelId } = payload || {};
      // Ayarlar › Gizlilik › "Yazıyor göstergesi" off: this user's typing reaches nobody
      // (DMs, groups and server channels). typing:stop still goes through.
      // The check is cached (60 s); typing:stop waits for it so a stop never overtakes its start.
      const gate = require("../lib/privacySettings").typingEnabled(myId);
      socket.data.typingGate = gate;
      if (!(await gate)) return;
      // Photo + display name for the typing strip (lib/typingUser.js): read from the profile
      // this socket loaded at connect, never a DB read per burst; https avatars only.
      const fromUser = typingFromUser(me);
      if (context === "dm" && typeof toUserId === "string") {
        // Friends only and never across a block (polish messaging-14).
        if (!friends.get(myId)?.has(toUserId) || dmBlockPairs.has(convKey(myId, toUserId))) return;
        emitToUser(io, toUserId, "typing:update", { context: "dm", fromUser, typing: true });
      } else if (context === "group" && typeof groupId === "string") {
        // Only sockets in the group room (removed / left members are taken out).
        if (!socket.rooms?.has?.(`group:${groupId}`)) return;
        socket.to(`group:${groupId}`).emit("typing:update", { context: "group", groupId, fromUser, typing: true });
      } else if (context === "server" && typeof channelId === "string") {
        // Only from a VIEW-checked live room, with SEND_MESSAGES and not timed out
        // (anyone could fake typing into any channel before). Cached 10 s per socket.
        if (!socket.rooms?.has?.(`server-channel:${channelId}`)) return;
        void (async () => {
          const cache = socket.data.typingOk || (socket.data.typingOk = new Map());
          const hit = cache.get(channelId);
          let ok = hit && Date.now() - hit.at < 10000 ? hit.ok : null;
          if (ok === null) {
            try {
              const { assertTextChannelAccess } = require("./serverChannelHandlers");
              const { Permissions } = require("../lib/serverPermissions");
              const { getActiveServerTimeout } = require("../lib/serverTimeoutState");
              const { channel } = await assertTextChannelAccess(myId, channelId, Permissions.SEND_MESSAGES);
              ok = !(await getActiveServerTimeout(channel.server_id, myId));
            } catch {
              ok = false;
            }
            cache.set(channelId, { ok, at: Date.now() });
          }
          if (!ok) return;
          socket
            .to(`server-channel:${channelId}`)
            .emit("typing:update", { context: "server", channelId, fromUser, typing: true });
        })();
      }
    });

    socket.on("typing:stop", async (payload = {}) => {
      const { context = "dm", toUserId, groupId, channelId } = payload || {};
      if (socket.data.typingGate) await socket.data.typingGate.catch(() => true);
      const fromUser = { id: myId, username: me.username };
      if (context === "dm" && typeof toUserId === "string") {
        if (!friends.get(myId)?.has(toUserId)) return;
        emitToUser(io, toUserId, "typing:update", { context: "dm", fromUser, typing: false });
      } else if (context === "group" && typeof groupId === "string") {
        // Same room gate as typing:start (any socket could post into any group room).
        if (!socket.rooms?.has?.(`group:${groupId}`)) return;
        socket.to(`group:${groupId}`).emit("typing:update", { context: "group", groupId, fromUser, typing: false });
      } else if (context === "server" && typeof channelId === "string") {
        if (!socket.rooms?.has?.(`server-channel:${channelId}`)) return;
        socket
          .to(`server-channel:${channelId}`)
          .emit("typing:update", { context: "server", channelId, fromUser, typing: false });
      }
    });

    socket.on("dm:send", async ({ toUserId, tempId, text, mediaUrl, mediaType, mimeType, size, originalName, duration, replyTo, forwarded, poll: pollInput, poke, spoiler: spoilerFlag, mediaSpoiler: mediaSpoilerFlag } = {}) => {
      let pollDraft = null;
      // "Dürt" (DM serisi): an empty message with media_type "poke", friends only, one per pair per
      // 5 minutes, counts for the streak, earns no DesCoin (lib/dmStreaks).
      const isPoke = poke === true;
      // Every refusal of a poke says so (poke: true), so the client never starts the 5 minute
      // cooldown for a poke the server refused (ban, timeout, filter, rate limit...).
      const emitDmError = (payload) => socket.emit("dm:error", isPoke ? { ...payload, poke: true } : payload);
      if (isPoke) {
        text = "";
        mediaUrl = null;
        mediaType = null;
        pollInput = null;
        replyTo = null;
        forwarded = null;
      }
      {
        // Types + Sistem › maxMessageLength (polish messaging-06): DMs had no cap at all.
        const { checkText, maxMessageLength, optionalString } = require("../lib/messageText");
        const tid = optionalString(tempId, 128);
        tempId = tid || null;
        const textCheck = checkText(text, { max: maxMessageLength(systemConfig) });
        const media = optionalString(mediaUrl);
        if (!textCheck.ok || media === false || tid === false || optionalString(mediaType, 32) === false) {
          return emitDmError({
            message: textCheck.ok ? "Invalid message." : textCheck.message,
            code: textCheck.ok ? "BAD_TEXT" : textCheck.code,
            tempId,
            toUserId: typeof toUserId === "string" ? toUserId : null,
          });
        }
        text = textCheck.text;
        mediaUrl = media;
      }
      // Server emoji / stickers in a DM: only Descall+ members keep those of servers they are in
      // (others become ":name:" text, lib/serverExpressions/extrasStore.js).
      if (typeof text === "string" && text.includes("<")) {
        text = await require("../lib/serverExpressions/extrasStore").sanitizeForSender(text, { senderId: myId });
      }
      if (mediaType === "poll_v2" || mediaType === "poll_end" || mediaType === "app_card" || mediaType === "poke" || mediaType === "birthday_card" || mediaType === "chat_game") mediaType = null;
      if (bannedUserIds.has(myId)) {
        appendErrorLog("dm:send", "User is banned", { toUserId }, myId, me.username);
        return emitDmError({ message: "You are banned.", tempId: tempId || null, toUserId });
      }
      {
        const { getActiveTimeout } = require("../lib/moderation");
        const to = getActiveTimeout(myId);
        if (to) {
          return emitDmError({
            message: to.message || "You are timed out and cannot send messages.",
            code: "TIMED_OUT",
            timeout: to,
            tempId: tempId || null,
            toUserId,
          });
        }
      }
      // Moderasyon kelime filtresi (lib/contentFilter.js): block / flag / auto-timeout rules.
      const dmFilterCtx = { convType: "dm", peerId: typeof toUserId === "string" ? toUserId : null };
      const dmFiltered = require("../lib/contentFilter").gate({ io, userId: myId, text, ctx: dmFilterCtx });
      if (dmFiltered.blocked) {
        return emitDmError({ ...require("../lib/contentFilter").blockedPayload(), tempId: tempId || null, toUserId });
      }
      if (dmBlockPairs.has(convKey(myId, toUserId))) {
        appendErrorLog("dm:send", "Conversation blocked", { toUserId }, myId, me.username);
        return emitDmError({ message: "Conversation blocked.", tempId: tempId || null, toUserId });
      }
      if (await isBlockedEitherWay(myId, toUserId)) {
        return emitDmError({ message: "You can't message this user.", tempId: tempId || null, toUserId });
      }
      if (typeof toUserId !== "string" || !toUserId || toUserId === myId) {
        return emitDmError({ message: "You can't message this user.", tempId: tempId || null, toUserId });
      }
      const now = Date.now();
      const last = rateLimitDm.get(myId) || 0;
      if (now - last < systemConfig.dmRateLimitMs) {
        appendErrorLog("dm:send", "Rate limited", { toUserId }, myId, me.username);
        return emitDmError({ message: "Rate limited.", tempId: tempId || null, toUserId });
      }
      rateLimitDm.set(myId, now);
      {
        // Güvenlik Merkezi: minimum account age before the first DMs (0 = off, admins exempt).
        const young = await require("../lib/securityCenter").dmAccountAgeBlock({ config: systemConfig, userId: myId, isAdmin: Boolean(me.is_admin) || me.username === "admin", now });
        if (young) return emitDmError({ ...young, tempId: tempId || null, toUserId });
      }
      {
        // Yönetici Paneli switches (3.1.3): freeze, DMs off, slow mode, per-minute cap.
        const verdict = checkMessageSend({ config: systemConfig, userId: myId, isAdmin: Boolean(me.is_admin) || me.username === "admin", kind: "dm", now });
        if (!verdict.ok) {
          return emitDmError({ message: verdict.message, messageKey: verdict.messageKey, messageVars: verdict.messageVars, code: verdict.code, retryAfterMs: verdict.retryAfterMs, tempId: tempId || null, toUserId });
        }
      }

      if (mediaUrl) {
        // 2.11.2: attachments are private; store the stable ref, never a public URL.
        const original = mediaUrl;
        mediaUrl = await normalizeIncomingMediaUrl(supabase, myId, mediaUrl);
        if (!mediaUrl && original && !(typeof text === "string" && text.trim())) {
          return emitDmError({ message: "Attachment unavailable.", tempId: tempId || null, toUserId });
        }
      }

      // Slash commands in a 1:1 DM: casino games and DM-safe app commands.
      // Friends only (never via a message request), not blocked, not banned or
      // timed out; age + iOS gates still run inside handleGameCommand.
      if (!mediaUrl && typeof text === "string" && text.trim().startsWith("/")) {
        const routed = await routeDmSlashCommand({ io, socket, myId, me, toUserId, tempId, text: text.trim() });
        if (routed.handled && !routed.dmText && !routed.dmPoll) return;
        if (routed.dmPoll) pollInput = routed.dmPoll;
        else if (routed.dmText) text = routed.dmText;
      }
      if (pollInput) {
        const { normalizePollInput, pollFallbackText } = require("../lib/pollCore");
        const normalized = normalizePollInput(pollInput);
        if (!normalized.ok) {
          return emitDmError({ message: normalized.message, code: normalized.code, tempId: tempId || null, toUserId });
        }
        // Polls never travel as a message request: friends only.
        if (!(await isAcceptedFriend(myId, toUserId))) {
          return emitDmError({ message: "You can only send polls to your friends.", code: "NOT_FRIENDS", tempId: tempId || null, toUserId });
        }
        pollDraft = normalized.poll;
        text = pollFallbackText(pollDraft);
        mediaUrl = null;
        mediaType = "poll_v2";
        replyTo = null;
      }

      const friendsOk = await isAcceptedFriend(myId, toUserId);
      if (isPoke) {
        if (!friendsOk) {
          return emitDmError({ code: "NOT_FRIENDS", poke: true, tempId: tempId || null, toUserId });
        }
        const dmStreaks = require("../lib/dmStreaks");
        const gap = dmStreaks.pokeCheck(myId, toUserId);
        if (!gap.ok) {
          return emitDmError({ code: "POKE_RATE_LIMITED", poke: true, retryAfterMs: gap.retryAfterMs, tempId: tempId || null, toUserId });
        }
        dmStreaks.notePoke(myId, toUserId);
        mediaType = "poke";
      }
      // Messaging phase 4: a forward carries { forwarded: true } in reply_to and never quotes.
      // The quote is read from the database (this conversation only), never taken from the client.
      const replyMeta = forwardedReplyMeta(forwarded) || await resolveDmReplyMeta(supabase, replyTo, myId, toUserId).catch(() => null);
      const isVoice = mediaType === "voice" || mediaType === "audio";
      // Voice notes: canonical "__voice__:N" (1..360 s) from lib/voiceNote, never the client's text.
      const { voiceNoteSeconds, voiceNoteContent } = require("../lib/voiceNote");
      const voiceDuration = isVoice ? voiceNoteSeconds({ duration, text }) : null;
      const storedText = isVoice ? voiceNoteContent({ duration, text }) : (text || "");
      // Spoiler picture / video (draft A): `spoiler: true` or a SPOILER_ file name. The name
      // gets the prefix too, so the flag survives before the media_spoiler column exists.
      const spoilerLib = require("../lib/spoiler");
      const mediaSpoiler = !isPoke && !isVoice && Boolean(mediaUrl) && spoilerLib.canSpoilerMedia(mediaType)
        && (spoilerLib.mediaSpoilerFlag({ spoiler: spoilerFlag, mediaSpoiler: mediaSpoilerFlag }) || spoilerLib.isSpoilerName(originalName));
      if (mediaSpoiler) originalName = spoilerLib.spoilerName(originalName);
      const dmRow = spoilerLib.withSpoilerColumn("dm_messages", {
        from_user_id: myId,
        to_user_id: toUserId,
        content: storedText,
        media_url: mediaUrl || null,
        media_type: isVoice ? "voice" : (mediaType || null),
        mime_type: mimeType || null,
        file_size: size ?? null,
        original_name: originalName || null,
        duration: voiceDuration,
        reply_to: replyMeta,
      }, mediaSpoiler);
      if (planDmSend({ friends: friendsOk }) === "request") {
        const preview = messageRequestPreview({ text, mediaType, mediaUrl });
        const request = await upsertMessageRequest(supabase, {
          fromUserId: myId,
          toUserId,
          username: me.username,
          avatarUrl: me.avatar_url || socket.user?.avatar_url || null,
          preview,
        });
        // The message itself is stored too (after the request row, so it falls inside the
        // request's window): it only had the 140-character preview, and accepting the
        // request opened an empty conversation. dm:history / dm:fetch, previews and unread
        // counts are friends only, so nothing shows before the accept; a decline or a
        // block deletes these rows (dropPendingRequestMessages).
        const { data: requestRow, error: requestRowError } = await require("../lib/messageTranslate/lang").insertMessage(supabase, "dm_messages", dmRow);
        if (requestRowError || !requestRow) {
          console.warn("[DM request] message not stored:", requestRowError?.message || "No row returned");
        }
        socket.emit("dm:request:sent", {
          toUserId,
          tempId: tempId || null,
          request,
          messageId: requestRow?.id || null,
          timestamp: requestRow ? (toUtcIso(requestRow.created_at) || requestRow.created_at) : null,
        });
        emitToUser(io, toUserId, "dm:request:incoming", { request });
        emitToUser(io, toUserId, "dm:requests", await listMessageRequests(supabase, toUserId));
        pushNotification(io, toUserId, {
          type: "message_request",
          titleKey: "bot.notify.messageRequestTitle",
          bodyKey: "bot.notify.messageRequestBody",
          vars: { from: me.username || { key: "bot.notify.someone" } },
          meta: { fromUserId: myId },
        });
        try {
          const { sendMessageRequestPush } = require("../lib/webPush");
          void sendMessageRequestPush(toUserId, {
            fromId: myId,
            from: me.username,
            preview,
          });
        } catch (pushErr) {
          console.warn("[DM request] push skipped:", pushErr?.message || pushErr);
        }
        return;
      }
      socket.data.activeDmPeer = toUserId;
      await ensureCosmeticsCached([myId]).catch(() => {});
      const sender = messageSender(myId, me.username, me.avatar_url || socket.user?.avatar_url);
      // `lang` for the translate button (lib/messageTranslate/lang.js; works before its migration).
      const { data: row, error: persistError } = await require("../lib/messageTranslate/lang").insertMessage(supabase, "dm_messages", dmRow);
      if (persistError || !row) {
        console.error("[DM] Database insert failed:", persistError?.message || "No row returned");
        return emitDmError({
          message: "Failed to send message. Please try again.",
          tempId: tempId || null,
          toUserId,
        });
      }
      const messageId = row.id;
      require("../lib/contentFilter").after(dmFiltered.verdict, { io, userId: myId, text: storedText, messageId, ctx: dmFilterCtx });
      const timestamp = toUtcIso(row.created_at) || row.created_at;
      let pollSnapshot = null;
      if (pollDraft) {
        try {
          const { createPollForMessage } = require("../lib/polls");
          const { buildPollSnapshot } = require("../lib/pollCore");
          const made = await createPollForMessage({ scope: "dm", messageId, dmUsers: [myId, toUserId], creatorId: myId, poll: pollDraft });
          pollSnapshot = buildPollSnapshot(made.poll, made.options, null, {});
        } catch (pollErr) {
          console.error("[DM] poll create failed:", pollErr?.message || pollErr);
          await supabase.from("dm_messages").delete().eq("id", messageId).eq("from_user_id", myId);
          return emitDmError({ message: "Could not create the poll. Try again.", tempId: tempId || null, toUserId });
        }
      }
      void recordFirstMessage(myId);
      // "İlk Selam" (Başla panosu): the first real DM to another person, after the undo window.
      void require("../lib/onboarding/firstHello").noteMessage({ io, userId: myId, kind: "dm", text: storedText, messageId, peerId: toUserId });
      // Davet ödülleri: the invitee's first message (lib/referrals/engine.js; cached, cheap for everyone else).
      void require("../lib/referrals/engine").noteFirstMessage({ io, userId: myId, peerId: toUserId });

      // DesCoin: a small, capped reward per genuine message. Fully
      // server-driven (no client heartbeat) since it fires only after the
      // message actually persisted; a repeat of the same text within 60s
      // (copy/paste spam bots) earns nothing.
      // Anti-bot monitor (Faz 0): shadow evaluation only, never awaited, never
      // changes whether / how much this message earns.
      if (!isVoice && !isPoke) {
        void descoinAntibot.observeMessage({
          userId: myId,
          convKey: `dm:${[myId, toUserId].sort().join(":")}`,
          dmPeerId: toUserId,
          text: storedText,
        });
      }
      void rewardMessage({
        userId: myId,
        text: storedText,
        meta: { context: "dm", toUserId },
        emit: (ev, payload) => socket.emit(ev, payload),
      });

      // Unread for recipient — skip if they currently have this DM open
      const recipientSocket = getSocketForUser(io, toUserId);
      const recipientActivePeer = recipientSocket?.data?.activeDmPeer;
      let unreadCount = 0;
      if (recipientActivePeer !== myId) {
        const unreadMap = ensureDmUnreadMap(toUserId);
        unreadCount = (unreadMap.get(myId) || 0) + 1;
        unreadMap.set(myId, unreadCount);
      } else {
        ensureDmUnreadMap(toUserId).delete(myId);
      }
      cluster.invalidate("dmUnread", toUserId, { peer: myId, count: unreadCount });

      const messagePayload = {
        id: messageId,
        from: sender,
        // The peer, so "Görüldü" can match live rows too (polish messaging-02).
        to: { id: toUserId },
        text: isVoice ? "" : storedText,
        mediaUrl,
        mediaType: isVoice ? "voice" : mediaType,
        mimeType,
        size,
        originalName,
        duration: voiceDuration,
        replyTo: replyMeta,
        timestamp,
        ...(mediaSpoiler ? { mediaSpoiler: true } : {}),
        ...(pollSnapshot ? { poll: pollSnapshot } : {}),
      };
      cacheDmMessages(convKey(myId, toUserId), [{ ...messagePayload, to: { id: toUserId } }]);
      cluster.invalidate("dmConv", convKey(myId, toUserId));
      void Promise.all([
        dmPrefs.revealOnMessage(myId, toUserId),
        dmPrefs.revealOnMessage(toUserId, myId),
      ]);
      // Peer + every device of the sender (iOS → Electron / web / other iOS).
      // Matches notifyActions quick-reply fan-out; tempId lets the sending
      // socket replace its optimistic row, other devices just append.
      fanoutDmMessage(io, {
        senderId: myId,
        peerId: toUserId,
        messagePayload,
        tempId,
      });

      // Sync unread after the message so the list can reorder first, then badge updates
      if (recipientActivePeer !== myId) {
        emitToUser(io, toUserId, "dm:unread:sync", { peerId: myId, count: unreadCount });
      } else {
        emitToUser(io, toUserId, "dm:unread:sync", { peerId: myId, count: 0 });
      }

      // Emit mention:received if text contains @recipient — used by notification service
      let dmMentioned = false;
      if (text) {
        const recipientUsername = usernameById.get(toUserId);
        const mentionPattern = new RegExp(`@${recipientUsername}\\b`, "i");
        if (recipientUsername && mentionPattern.test(text)) {
          dmMentioned = true;
          emitToUser(io, toUserId, "mention:received", {
            dmConversationId: myId,
            from: me.username,
            text: spoilerLib.maskSpoilers(text),
          });
        }
      }

      // Growth 3B: shared streak, today's tasks, return tracking (lib/reengage/hooks.js).
      require("../lib/reengage/hooks").onDm(myId, toUserId);
      // Doğum günü: a typed wish on the friend's birthday joins their "Gelen kutlamalar" list.
      if (!isPoke && !isVoice && storedText) require("../lib/birthdays").noteDm(myId, toUserId, storedText, messageId);

      // Wake backgrounded clients (web push + FCM) when the recipient isn't
      // looking at this DM. Mentions get a distinct payload for notification UX.
      if (recipientActivePeer !== myId) {
        try {
          const muted = await dmPrefs.isMuted(toUserId, myId);
          // Messaging phase 4: the recipient's options for this chat (all / mentions / none, timed mute).
          const notifyOk = notifyPrefs.allows(await notifyPrefs.levelFor(toUserId, "dm", myId), { mention: Boolean(dmMentioned) });
          if (!muted && notifyOk) {
            const { sendDmMessagePush, sendMentionPush } = require("../lib/webPush");
            // Voice / attachment / empty previews are catalog text, localized per recipient (lib/webPush.js).
            // Spoiler: hidden parts masked before the cut, a spoiler picture is a label (no thumbnail).
            const shownText = spoilerLib.maskSpoilers(String(storedText || text || ""));
            const literalPreview = isVoice || mediaUrl ? "" : shownText.slice(0, 140);
            const previewKey = isPoke ? "push.pokePlain" : isVoice ? "push.voicePlain" : mediaSpoiler ? spoilerLib.spoilerMediaKey(mediaType) : mediaUrl ? "push.attachmentPlain" : literalPreview ? null : "push.newMessage";
            const preview = literalPreview || bt("en", previewKey);
            const previewKind = isVoice ? "voice" : mediaSpoiler ? (mediaType === "video" ? "spoiler-video" : "spoiler") : mediaUrl ? "media" : "text";
            const rawText = isVoice ? "" : shownText.slice(0, 140);
            const fromRef = me.username || { key: "push.someone" };
            if (dmMentioned) {
              void sendMentionPush([toUserId], {
                body: literalPreview,
                text: preview,
                i18n: {
                  title: { key: "push.mentioned", vars: { from: fromRef } },
                  ...(previewKey ? { body: { key: previewKey } } : {}),
                },
                rawText,
                previewKind,
                from: me.username,
                fromId: myId,
                dmConversationId: myId,
                messageId,
                deepLink: `/?dm=${encodeURIComponent(myId)}`,
              });
            } else {
              void sendDmMessagePush([toUserId], {
                title: me.username || null,
                body: literalPreview,
                ...(previewKey ? { i18n: { body: { key: previewKey } } } : {}),
                rawText,
                previewKind,
                from: me.username,
                fromId: myId,
                messageId,
                deepLink: `/?dm=${encodeURIComponent(myId)}`,
              });
            }
            // Re-engagement: a server invite link in the DM also gets an email fallback (lib/reengage.js).
            if (text && /\/(?:servers\/join|invite\/s)\//i.test(String(text))) {
              require("../lib/reengage").fire("onServerInviteDm", { toUserId, fromId: myId, fromName: me.username, text: String(text) });
            }
          }
        } catch (pushErr) {
          console.warn("[WebPush] DM push skipped:", pushErr?.message || pushErr);
        }
      }
    });

    socket.on("dm:delivered", async ({ msgId, fromUserId } = {}) => {
      if (typeof msgId !== "string" || typeof fromUserId !== "string") return;
      const key = convKey(myId, fromUserId);
      const arr = dmHistory.get(key);
      const m = arr?.find((x) => x.id === msgId);
      const at = new Date().toISOString();
      const { error } = await supabase
        .from("dm_messages")
        .update({ delivered_at: at })
        .eq("id", msgId)
        .eq("from_user_id", fromUserId)
        .eq("to_user_id", myId)
        .is("delivered_at", null);
      if (error) return console.error("[DM] Delivery update failed:", error.message);
      if (m) m.deliveredAt = m.deliveredAt || at;
      emitToUser(io, fromUserId, "dm:message:update", {
        msgId,
        convWith: myId,
        deliveredAt: m?.deliveredAt || at,
      });
    });

    socket.on("dm:mark_read", async ({ withUserId } = {}) => {
      if (typeof withUserId !== "string") return;
      const key = convKey(myId, withUserId);
      const arr = dmHistory.get(key);
      const at = new Date().toISOString();
      const { error } = await supabase
        .from("dm_messages")
        .update({ read_at: at })
        .eq("from_user_id", withUserId)
        .eq("to_user_id", myId)
        .is("read_at", null);
      if (error) return console.error("[DM] Read update failed:", error.message);
      if (arr) {
        for (const m of arr) {
          if (m.from?.id === withUserId && m.to?.id === myId) {
            m.readAt = m.readAt || at;
          }
        }
      }
      const umap = ensureDmUnreadMap(myId);
      umap.delete(withUserId);
      cluster.invalidate("dmUnread", myId, { peer: withUserId, count: 0 });
      emitToUser(io, myId, "dm:unread:sync", { peerId: withUserId, count: 0 });
      // "Görüldü" (messaging phase 4): only when both people share read receipts.
      if (await bothShareReceipts(myId, withUserId).catch(() => true)) {
        emitToUser(io, withUserId, "dm:peer_read", { peerId: myId, at });
      }
      void dmPrefs.clearMarkedUnread(myId, withUserId);
    });

    socket.on("dm:mark_unread", async ({ withUserId } = {}) => {
      if (typeof withUserId !== "string" || !dmPrefs.isUuid(withUserId)) return;
      const umap = ensureDmUnreadMap(myId);
      const cur = umap.get(withUserId) || 0;
      if (cur < 1) umap.set(withUserId, 1);
      cluster.invalidate("dmUnread", myId, { peer: withUserId, count: umap.get(withUserId) || 1 });
      emitToUser(io, myId, "dm:unread:sync", { peerId: withUserId, count: umap.get(withUserId) || 1 });
      void dmPrefs.upsertPref(myId, withUserId, { markedUnread: true });
    });

    socket.on("dm:history", async ({ withUserId } = {}) => {
      if (typeof withUserId !== "string") return;
      if (!(await isAcceptedFriend(myId, withUserId))) {
        return socket.emit("dm:history", { withUserId, messages: [] });
      }
      try {
        const { messages } = await loadDmMessages(myId, withUserId);
        const withReactions = await attachReactions(messages, "dm", convKey(myId, withUserId));
        socket.emit("dm:history", { withUserId, messages: withReactions });
      } catch (error) {
        console.error("[DM] History load failed:", error.message);
        socket.emit("dm:error", { message: "Failed to load message history.", toUserId: withUserId });
      }
    });

    socket.on("dm:fetch", async ({ withUserId, before, limit = 50 } = {}) => {
      if (typeof withUserId !== "string") return;
      if (!(await isAcceptedFriend(myId, withUserId))) {
        return socket.emit("dm:page", { withUserId, messages: [], hasMore: false });
      }
      try {
        const { messages, hasMore } = await loadDmMessages(myId, withUserId, {
          before: typeof before === "string" ? before : null,
          limit,
        });
        const withReactions = await attachReactions(messages, "dm", convKey(myId, withUserId));
        socket.emit("dm:page", { withUserId, messages: withReactions, hasMore });
      } catch (error) {
        console.error("[DM] Page load failed:", error.message);
        socket.emit("dm:error", { message: "Failed to load older messages.", toUserId: withUserId });
      }
    });

    socket.on("notification:read", ({ id } = {}) => {
      if (typeof id !== "string") return;
      const list = notificationsByUser.get(myId);
      if (!list) return;
      const n = list.find((x) => x.id === id);
      if (n) n.read = true;
      cluster.invalidate("notifRead", myId, { nid: id });
      emitToUser(io, myId, "notifications:sync", { notifications: getNotifications(myId) });
    });

    socket.on("notification:read_all", () => {
      const list = notificationsByUser.get(myId);
      if (list) for (const n of list) n.read = true;
      cluster.invalidate("notifRead", myId, { all: true });
      emitToUser(io, myId, "notifications:sync", { notifications: getNotifications(myId) });
    });

    socket.on("call:offer", async ({ toUserId, offer, callType, renegotiate, screen } = {}, ack) => {
      // 3.0.0 (C3): delivery ack; the client re-sends after 3 s without it.
      if (typeof ack === "function") ack({ ok: true });
      if (typeof toUserId !== "string" || !offer) return;
      const targetId = toUserId.trim();
      if (!targetId) return;
      const offerReceivedAt = Date.now();
      // The checks below await the database (cold block-list cache after a
      // deploy, slow Supabase). The caller trickles its ICE meanwhile; keep
      // it for this offer so a callee woken by VoIP still gets it (27 Nov 2026).
      if (renegotiate !== true && /^[A-Za-z0-9_-]{1,64}$/.test(targetId) && targetId !== myId) {
        noteOfferStarted(myId, targetId);
      }
      if (await isBlockedEitherWay(myId, targetId)) {
        dropEarlyIce(myId, targetId);
        return socket.emit("call:error", { message: "You can't call this user.", toUserId: targetId });
      }

      // Always attempt delivery via durable user room + presence fallback.
      const room = io.sockets?.adapter?.rooms?.get(`user:${targetId}`);
      const presenceHit = Boolean(presence.get(targetId)?.socketId) || cluster.hasRemoteUser(targetId);
      const delivered = (room && room.size > 0) || presenceHit;

      // Clients since 2.9.133 say whether this is a renegotiation inside a
      // connected call; older clients don't, so fall back to "already active".
      // A client flag alone must not ring someone who is not a friend.
      const prior = getPendingCall(myId, targetId);
      const activeRenegotiation = prior?.status === "active";
      const renegotiation =
        renegotiate === true || (renegotiate === undefined && activeRenegotiation);
      const friendsOk = await isAcceptedFriend(myId, targetId);
      if (planCallOffer({ friends: friendsOk, activeRenegotiation }) === "deny") {
        dropEarlyIce(myId, targetId);
        return socket.emit("call:error", {
          message: "You can call this person after they accept your message request.",
          code: "not_friends",
          toUserId: targetId,
        });
      }
      const tracked = trackOffer({
        callerId: myId,
        calleeId: targetId,
        callType: callType || "voice",
        offer,
        renegotiation,
      });
      const { callUuid } = tracked;
      if (!tracked.renegotiation) {
        callDiag.logRing("offer", {
          ref: callDiag.ringRef(callUuid),
          setupMs: Date.now() - offerReceivedAt,
          earlyIce: tracked.earlyIce || 0,
          keptIce: tracked.keptIce || 0,
          online: delivered,
        });
      }

      // Full public user (frame / name effect / badge) so the callee call
      // tile can render shop cosmetics — bare id+username stripped them.
      const fromUser =
        enrichFriendEntry(myId) ||
        getCachedPublicUser(myId) || {
          id: myId,
          username: me.username,
          avatar_url: me.avatar_url || socket.user?.avatar_url || null,
          avatarUrl: me.avatar_url || socket.user?.avatar_url || null,
        };
      const { sanitizeScreenAnnouncement } = require("../lib/screenShareSignal");
      const announced = sanitizeScreenAnnouncement(screen);
      emitToUser(io, targetId, "call:offer", {
        fromUser,
        offer,
        callType: callType || "voice",
        callUuid,
        renegotiate: renegotiation,
        ...(announced ? { screen: announced } : {}),
      });

      if (!renegotiation && callUuid) {
        getRingFanout(io).ringStarted({
          callUuid,
          callerId: myId,
          calleeId: targetId,
          callerName: fromUser.displayName || fromUser.display_name || fromUser.username || me.username,
        });
      }

      // Native iOS: PushKit VoIP ring → CallKit. Fresh rings only, never a
      // renegotiation (that would ring a phone that is already in the call).
      if (!renegotiation && callUuid) {
        try {
          const { sendIncomingCallVoip } = require("../lib/voipPush");
          const voipStartedAt = Date.now();
          Promise.resolve(
            sendIncomingCallVoip(targetId, {
              callUuid,
              callerId: myId,
              callerName:
                fromUser.displayName || fromUser.display_name || fromUser.username || me.username,
              callerAvatar: fromUser.avatarUrl || fromUser.avatar_url || "",
              video: (callType || "voice") === "video",
              conversationId: myId,
            })
          )
            .then((r) => {
              if (!r || (!r.tokens && !r.sent && !r.failed && !r.dropped && !r.skipped)) return;
              callDiag.logRing("voip", {
                ref: callDiag.ringRef(callUuid),
                tokens: r.tokens || 0,
                sent: r.sent || 0,
                failed: r.failed || 0,
                dropped: r.dropped || 0,
                skipped: Boolean(r.skipped),
                reason: Array.isArray(r.reasons) && r.reasons[0] ? String(r.reasons[0]) : undefined,
                ms: Date.now() - voipStartedAt,
                // ICE the woken phone will get with the offer (0 = it can't connect).
                callerIce: bufferedCallerIceCount(myId, targetId),
              });
            })
            .catch(() => {});
        } catch (err) {
          console.warn("[Call] VoIP ring failed:", err?.message || err);
        }
      }

      // Wake backgrounded Android / PWA clients even when Socket.IO is asleep.
      // Push carries no SDP — opening the app lets the live offer (or a retry) connect.
      // iOS: only phones without CallKit/VoIP get this as an alert (lib/iosAlertPush.js).
      // A renegotiation is an already-running call, so nothing should ring.
      if (!renegotiation) try {
        const { sendIncomingCallPush } = require("../lib/webPush");
        void sendIncomingCallPush([targetId], {
          type: "call",
          callType: callType || "voice",
          fromId: myId,
          from: me.username,
          conversationId: myId,
          i18n: {
            title: { key: "push.calling", vars: { from: fromUser.displayName || fromUser.display_name || me.username } },
            body: { key: (callType || "voice") === "video" ? "push.videoCall" : "push.voiceCall" },
          },
          callUuid,
          // 3.0.0 (C3): the tap resolver tells a live ring from an old one.
          callKind: "dm",
          startedAt: Date.now(),
          tag: `call-${myId}`,
          deepLink: `/?dm=${encodeURIComponent(myId)}&call=1`,
          action: "answer",
        });
      } catch (err) {
        console.warn("[Call] incoming push failed:", err?.message || err);
      }

      // Inform caller only when we truly have no socket for the callee.
      // Do not block the offer attempt — emitToUser is best-effort.
      if (!delivered) {
        console.warn(`[Call] offer — callee may be offline: ${targetId}`);
        socket.emit("call:unreachable", {
          toUserId: targetId,
          reason: "offline_or_no_socket",
        });
      }
    });

    // Call signalling (answer / ICE / media state / screen share) is relayed only to someone
    // this user has a tracked call with, or to a friend (a call that outlived a server
    // restart has no tracked state); never to strangers or blocked pairs, and with bounded
    // payloads (security scan 17 Nov 2026: any user id was accepted).
    const MAX_SIGNAL_JSON = 64 * 1024;
    const MAX_ICE_JSON = 8 * 1024;
    const signalSize = (value) => {
      try {
        return JSON.stringify(value).length;
      } catch {
        return Infinity;
      }
    };
    const mayCallSignal = (toUserId) => {
      if (typeof toUserId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(toUserId) || toUserId === myId) return false;
      if (dmBlockPairs.has(convKey(myId, toUserId))) return false;
      if (getPendingCall(myId, toUserId) || getPendingCall(toUserId, myId) || isActiveDmCall(myId, toUserId)) return true;
      return Boolean(friends.get(myId)?.has(toUserId));
    };

    // Aramayı devret: move this account's live DM call to another of its devices (lib/callHandoff).
    require("../lib/callHandoff").registerCallHandoff(socket, {
      io,
      myId,
      emitToUser,
      mayCallSignal,
      getPendingCall,
      publicUser: (id) => enrichFriendEntry(id) || getCachedPublicUser(id) || null,
    });

    socket.on("call:answer", ({ toUserId, answer } = {}, ack) => {
      // 3.0.0 (C3): delivery ack; the client re-sends after 3 s without it.
      if (typeof ack === "function") ack({ ok: true });
      if (typeof toUserId !== "string" || !answer) return;
      if (!mayCallSignal(toUserId) || signalSize(answer) > MAX_SIGNAL_JSON) return;
      const ringing = getPendingCall(toUserId, myId);
      const wasRinging = ringing?.status === "ringing" && ringing.calleeId === myId;
      if (wasRinging) {
        callDiag.logRing("answer", {
          ref: callDiag.ringRef(ringing.callUuid),
          ringMs: require("../lib/callClock").now() - (Date.parse(ringing.offeredAt || "") || require("../lib/callClock").now()),
          callerIce: Array.isArray(ringing.callerIce) ? ringing.callerIce.length : 0,
          resumed: Boolean(ringing.answeringAt),
        });
      }
      // Callee answers → caller is toUserId
      markAnswered({ callerId: toUserId, calleeId: myId, answer });
      if (isActiveDmCall(myId, toUserId)) {
        callCoinSessions.start(myId, { context: "dm", peerId: toUserId });
        callCoinSessions.start(toUserId, { context: "dm", peerId: myId });
        // "İlk Arama" automatic badge (off unless the admin switch is on).
        require("../lib/autoBadges").noteCallAnswered([myId, toUserId], { io }).catch(() => {});
      }
      // Crossed calls (both pressed call): this answer settles it. Our own
      // ring to the caller ends quietly on every device of theirs (their
      // iPhone got a VoIP ring for it) and is never logged as missed.
      if (dropCrossedRing(myId, toUserId)) {
        getRingFanout(io).endRingByPair(myId, toUserId, "cancelled");
      }
      if (wasRinging) {
        // Stop the ring on every other device of the callee: sockets
        // (call:ring-ended + legacy call:answered-elsewhere), the iPhone's
        // CallKit screen even when locked / killed (VoIP end push), and
        // closed-tab web notifications (web push).
        const fanout = getRingFanout(io);
        const plan =
          fanout.endRingByPair(toUserId, myId, "answered_elsewhere", { exceptSocketId: socket.id }) ||
          null;
        if (!plan) {
          // Ring not tracked (server restarted mid-ring): sockets still need it.
          socket.to(`user:${myId}`).emit("call:answered-elsewhere", {
            fromUserId: toUserId,
            callUuid: ringing.callUuid || null,
          });
          socket.to(`user:${myId}`).emit("call:ring-ended", {
            fromUserId: toUserId,
            callUuid: ringing.callUuid || null,
            reason: "answered_elsewhere",
          });
        }
      }
      emitToUser(io, toUserId, "call:answer", {
        fromUserId: myId,
        answer,
      });
    });

    socket.on("call:ice-candidate", ({ toUserId, candidate } = {}) => {
      if (typeof toUserId !== "string" || !candidate) return;
      if (signalSize(candidate) > MAX_ICE_JSON) return;
      if (!mayCallSignal(toUserId)) {
        // Our own offer to this user is still being checked (no ring record
        // yet, friend list maybe not loaded): keep the candidate for it, but
        // relay nothing until the offer has passed the checks.
        if (hasOfferInFlight(myId, toUserId)) bufferCallerIce({ callerId: myId, calleeId: toUserId, candidate });
        return;
      }
      bufferCallerIce({ callerId: myId, calleeId: toUserId, candidate });
      bufferCalleeIce({ fromId: myId, toId: toUserId, candidate });
      emitToUser(io, toUserId, "call:ice-candidate", {
        fromUserId: myId,
        candidate,
      });
    });

    socket.on("call:end", async ({ toUserId } = {}, ack) => {
      // 3.0.0 (C3): delivery ack; the client re-sends after 3 s without it.
      if (typeof ack === "function") ack({ ok: true });
      if (typeof toUserId !== "string") return;
      emitToUser(io, toUserId, "call:ended", { fromUserId: myId });
      // Aramayı devret: a device of mine that handed this call off shows "Buraya geri al";
      // the call is over now, so that strip goes away.
      socket.to(`user:${myId}`).emit("call:handoff:away-ended", { peerId: toUserId });
      // Hung up before the callee answered (older caller clients send end,
      // not cancel): the callee's other devices must stop ringing too.
      getRingFanout(io).endRingByPair(myId, toUserId, "cancelled");
      try {
        await finishDmCall(io, myId, toUserId, "completed", { originSocketId: socket.id });
      } catch (err) {
        console.warn("[Call] finalize end failed:", err?.message || err);
      }
    });

    socket.on("call:cancel", async ({ toUserId } = {}, ack) => {
      // 3.0.0 (C3): delivery ack; the client re-sends after 3 s without it.
      if (typeof ack === "function") ack({ ok: true });
      if (typeof toUserId !== "string") return;
      emitToUser(io, toUserId, "call:cancelled", { fromUserId: myId });
      getRingFanout(io).endRingByPair(myId, toUserId, "cancelled");
      try {
        // Unanswered cancel = missed for the callee history
        await finishDmCall(io, myId, toUserId, "missed");
      } catch (err) {
        console.warn("[Call] finalize cancel failed:", err?.message || err);
      }
    });

    socket.on("call:decline", async ({ toUserId } = {}, ack) => {
      // 3.0.0 (C3): delivery ack; the client re-sends after 3 s without it.
      if (typeof ack === "function") ack({ ok: true });
      if (typeof toUserId !== "string") return;
      const ringing = getPendingCall(toUserId, myId);
      if (ringing?.status === "ringing" && ringing.calleeId === myId) {
        const plan = getRingFanout(io).endRingByPair(toUserId, myId, "declined_elsewhere", {
          exceptSocketId: socket.id,
        });
        if (!plan) {
          socket.to(`user:${myId}`).emit("call:declined-elsewhere", {
            fromUserId: toUserId,
            callUuid: ringing.callUuid || null,
          });
          socket.to(`user:${myId}`).emit("call:ring-ended", {
            fromUserId: toUserId,
            callUuid: ringing.callUuid || null,
            reason: "declined_elsewhere",
          });
        }
      }
      emitToUser(io, toUserId, "call:declined", { fromUserId: myId });
      try {
        await finishDmCall(io, myId, toUserId, "declined");
      } catch (err) {
        console.warn("[Call] finalize decline failed:", err?.message || err);
      }
    });

    // Caller back after its socket was suspended while ringing (iPhone locked
    // / app in background): replay the answer + callee ICE it missed.
    socket.on("call:caller-resume", ({ toUserId } = {}) => {
      if (typeof toUserId !== "string" || !toUserId) return;
      getRingFanout(io).callerSocketsBack(myId);
      const replay = answerReplayForCaller(myId, toUserId);
      // 3.0.0 (C3): tell the caller what the server knows about its ring.
      // "unknown" = no record at all (backend restarted mid-ring): the caller
      // re-sends its offer so the callee's ring survives the restart.
      const known = getPendingCall(myId, toUserId);
      socket.emit("call:caller-resume:result", {
        toUserId,
        state: known
          ? known.status === "active"
            ? "active"
            : "ringing"
          : endedRecently(myId, toUserId)
            ? "ended"
            : "unknown",
      });
      if (!replay) return;
      socket.emit("call:answer", { fromUserId: toUserId, answer: replay.answer, resumed: true });
      for (const candidate of replay.candidates) {
        socket.emit("call:ice-candidate", { fromUserId: toUserId, candidate });
      }
    });

    // Connection telemetry from clients (no ids / names): one line per call
    // setup so failed iOS calls show up in the Render logs.
    let telemetryCount = 0;
    socket.on("call:telemetry", (summary = {}) => {
      const { sanitizeCallTelemetry, MAX_PER_SOCKET } = require("../lib/callTelemetry");
      if (!summary || typeof summary !== "object" || ++telemetryCount > MAX_PER_SOCKET) return;
      const pick = sanitizeCallTelemetry(summary);
      if (!pick) return;
      console.log("[CallTelemetry]", JSON.stringify(pick));
      // A DM whose media never connected → one grouped warning in Hata Kayıtları.
      if (callDiag.isSetupFailure(pick)) void callDiag.recordCallSetupFailure(pick);
      // Ses kalitesi: hourly counters in memory, flushed once a minute (lib/callQuality).
      require("../lib/callQuality").note(pick);
    });

    // Screen share start timings (DM, group and server voice; no ids / names): one log line,
    // slow (> 4 s) or failed starts also land in Hata Kayıtları (lib/screenTelemetry.js).
    let screenTelemetryCount = 0;
    socket.on("screen:telemetry", (summary = {}) => {
      screenTelemetryCount += 1;
      require("../lib/screenTelemetry").handleScreenTelemetry(summary, { count: screenTelemetryCount });
    });

    // Native iOS after a VoIP wake / CallKit answer: replay still-ringing offers
    // (plus buffered caller ICE) to THIS socket only, and report the state of
    // the CallKit calls it was woken for so it can end stale ones.
    socket.on("call:resume-pending", ({ callUuids } = {}) => {
      const wanted = Array.isArray(callUuids)
        ? callUuids.filter((id) => typeof id === "string" && id.length <= 64).slice(0, 8)
        : [];
      const ringing = listRingingForCallee(myId);
      for (const call of ringing) {
        callDiag.logRing("resume", {
          ref: callDiag.ringRef(call.callUuid),
          callerIce: Array.isArray(call.callerIce) ? call.callerIce.length : 0,
          ringMs: require("../lib/callClock").now() - (Date.parse(call.offeredAt || "") || require("../lib/callClock").now()),
        });
        const fromUser =
          enrichFriendEntry(call.callerId) ||
          getCachedPublicUser(call.callerId) || { id: call.callerId };
        socket.emit("call:offer", {
          fromUser,
          offer: call.offer,
          callType: call.callType,
          callUuid: call.callUuid,
          resumed: true,
        });
        for (const candidate of call.callerIce) {
          socket.emit("call:ice-candidate", { fromUserId: call.callerId, candidate });
        }
      }
      socket.emit("call:resume-pending:result", {
        calls: wanted.map((callUuid) => ({ callUuid, state: callStateByUuid(callUuid, myId) })),
      });
    });

    // A tab / device that was asleep while it rang asks whether that ring is
    // still on (it may have missed call:ring-ended). "ringing" | "active" | "ended".
    socket.on("call:ring-status", ({ fromUserId, callUuid } = {}) => {
      if (typeof fromUserId !== "string" || !fromUserId) return;
      const pending = getPendingCall(fromUserId, myId);
      // "unknown" (3.0.0, C3): no record and not recently ended, i.e. the
      // backend restarted mid-ring. The callee keeps ringing; the caller
      // re-sends its offer (call:caller-resume:result).
      let state = pending || endedRecently(fromUserId, myId) ? "ended" : "unknown";
      if (pending && pending.calleeId === myId) {
        if (pending.status === "active") state = "active";
        else if (pending.status === "ringing" && (!callUuid || !pending.callUuid || pending.callUuid === callUuid)) {
          state = "ringing";
        }
      }
      socket.emit("call:ring-status:result", { fromUserId, callUuid: callUuid || null, state });
    });

    socket.on("screen:share-start", ({ toUserId, screen } = {}) => {
      if (typeof toUserId !== "string" || !mayCallSignal(toUserId)) return;
      // Screen-share DesCoin is earned only while the DM call is really connected.
      if (isActiveDmCall(myId, toUserId)) dmScreenSharingUsers.add(myId);
      const { sanitizeScreenAnnouncement } = require("../lib/screenShareSignal");
      const announced = sanitizeScreenAnnouncement(screen);
      emitToUser(io, toUserId, "screen:share-start", {
        fromUserId: myId,
        ...(announced ? { screen: announced } : {}),
      });
    });

    socket.on("screen:share-stop", ({ toUserId } = {}) => {
      dmScreenSharingUsers.delete(myId);
      if (typeof toUserId !== "string" || !mayCallSignal(toUserId)) return;
      emitToUser(io, toUserId, "screen:share-stop", { fromUserId: myId });
    });

    // DesCoin earning heartbeat (dm / group / server voice): socket/descoinHeartbeat.js.
    registerDescoinHeartbeat(socket, { userId: myId, dmScreenSharingUsers });

    // Media state is presentation-only; it lets the remote tile immediately
    // show muted/camera-off status instead of inferring it from a frozen track.
    // `deafened` and `requestState` (ask the peer to re-send its state, e.g.
    // after this client connected or its socket reconnected) are optional.
    socket.on("call:media-state", ({ toUserId, muted, cameraOn, deafened, requestState, sending } = {}) => {
      if (typeof toUserId !== "string" || !mayCallSignal(toUserId)) return;
      emitToUser(io, toUserId, "call:media-state", {
        fromUserId: myId,
        muted: Boolean(muted),
        cameraOn: Boolean(cameraOn),
        deafened: Boolean(deafened),
        requestState: Boolean(requestState),
        // 3.0.0 (C2): sender's outbound audio verified flowing; omitted by old clients.
        ...(typeof sending === "boolean" ? { sending } : {}),
      });
    });

    // Connection bar (draft A): this side's own link summary for the other person of an
    // answered DM call (lib/connectionBar/model.js, numbers only, never an address).
    socket.on("call:quality", ({ toUserId, q } = {}) => {
      if (typeof toUserId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(toUserId) || toUserId === myId) return;
      if (!require("./serverChannelHandlers").allowSocketEvent(socket, "netq", netq.RATE_MAX, netq.RATE_WINDOW_MS)) return;
      if (!isActiveDmCall(myId, toUserId)) return;
      const next = netq.sanitizeQuality(q);
      if (!next) return;
      emitToUser(io, toUserId, "call:quality", { fromUserId: myId, q: next });
    });

    // 2.11.1 security: the old generic "room:join" / "room:message" events let any
    // logged-in socket join any room (user:<otherId>, admin, …) and inject events
    // into it. No client used them, so they are gone. Rooms are only joined
    // server-side after an authorization check (user:<self>, admin for admins,
    // group/server/voice rooms in their own handlers).

    // Emoji Reactions
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    socket.on("reaction:add", async (payload = {}, ack) => {
      // Optional ack (Master Update A2): the client rolls its optimistic chip
      // back on ok:false or a 5 s timeout. Old clients pass no callback.
      const reply = (res) => { if (typeof ack === "function") { try { ack(res); } catch { /* client gone */ } } };
      const refuse = (error) => { reply({ ok: false, error }); };
      let { messageId, conversationType, conversationId, emoji } = payload || {};
      if (!messageId || !conversationType || !conversationId || !emoji) {
        return refuse("rejected");
      }
      // One emoji or a custom emoji token, nothing else (server audit MSG-9), and a
      // per-socket budget shared with reaction:remove.
      const { isValidReactionEmoji, MAX_DISTINCT_REACTIONS } = require("../lib/reactionEmoji");
      if (!isValidReactionEmoji(emoji) || typeof messageId !== "string" || messageId.length > 128 || typeof conversationId !== "string") {
        return refuse("rejected");
      }
      if (!require("./serverChannelHandlers").allowSocketEvent(socket, "reaction", 20)) return refuse("rate_limited");
      
      // Verify user is part of this conversation
      let reactionServerId = null;
      let otherId = null;
      let dmKey = conversationId;
      if (conversationType === "dm") {
        // Accept either "a::b" or a bare peer user id
        if (typeof conversationId === "string" && conversationId.includes("::")) {
          const ids = conversationId.split("::");
          if (ids.length !== 2) {
            return refuse("rejected");
          }
          otherId = ids[0] === myId ? ids[1] : ids[0];
          dmKey = convKey(myId, otherId);
        } else {
          otherId = conversationId;
          dmKey = convKey(myId, otherId);
        }
        if (!otherId || otherId === myId) {
          return refuse("rejected");
        }
        // Soft-check friendship: still allow if already in an open DM thread
        const knownThread = dmHistory.has(dmKey);
        if (!friends.get(myId)?.has(otherId) && !knownThread) {
          return refuse("rejected");
        }
        // A block (either way) also stops reactions, not just messages and calls.
        if (dmBlockPairs.has(dmKey) || await isBlockedEitherWay(myId, otherId)) {
          return refuse("blocked");
        }
        // A stored message (uuid id) must be in this DM (polish messaging-18), like the
        // server-channel check below. Live-only app/game rows have other ids.
        if (UUID_RE.test(String(messageId))) {
          const { data: own } = await supabase
            .from("dm_messages")
            .select("from_user_id, to_user_id")
            .eq("id", messageId)
            .maybeSingle();
          const pair = own ? [String(own.from_user_id), String(own.to_user_id)].sort().join("::") : null;
          if (pair !== [String(myId), String(otherId)].sort().join("::")) return refuse("rejected");
        }
        conversationId = dmKey;
      } else if (conversationType === "group") {
        // Check group membership - room has 'group:' prefix
        const roomId = `group:${conversationId}`;
        const isMember = socket.rooms.has(roomId);
        if (!isMember) {
          // Fallback: allow if user is in the group's member list in DB / previously joined
          try {
            const { data: mem } = await supabase
              .from("group_members")
              .select("user_id")
              .eq("group_id", conversationId)
              .eq("user_id", myId)
              .maybeSingle();
            if (!mem) {
              return refuse("rejected");
            }
            socket.join(roomId);
          } catch {
            return refuse("rejected");
          }
        }
        if (UUID_RE.test(String(messageId))) {
          const { data: inGroup } = await supabase
            .from("group_messages")
            .select("id")
            .eq("id", messageId)
            .eq("group_id", conversationId)
            .maybeSingle();
          if (!inGroup) return refuse("rejected");
        }
      } else if (conversationType === "server") {
        // conversationId is the text channel id
        try {
          const { assertTextChannelAccess } = require("./serverChannelHandlers");
          const { Permissions, hasPermission } = require("../lib/serverPermissions");
          // assertTextChannelAccess always requires VIEW_CHANNEL; reacting also
          // needs READ_MESSAGE_HISTORY (you can only react to what you can read).
          const { channel, permissions } = await assertTextChannelAccess(myId, conversationId, Permissions.ADD_REACTIONS);
          if (!hasPermission(permissions, Permissions.READ_MESSAGE_HISTORY)) {
            return refuse("rejected");
          }
          reactionServerId = channel.server_id;
          // Timed-out members (server or site-wide) are refused inside
          // assertTextChannelAccess(ADD_REACTIONS); removing your own reaction stays allowed.
          // A stored message (uuid id) must live in that channel; a foreign
          // messageId used to be accepted. Live-only app/game messages have
          // non-uuid ids, are never stored, and keep working as before.
          if (/^[A-Za-z0-9_-]{1,64}$/.test(String(messageId))) {
            const { data: msg } = await supabase
              .from("server_messages")
              .select("id")
              .eq("id", messageId)
              .eq("channel_id", channel.id)
              .eq("server_id", channel.server_id)
              .maybeSingle();
            if (!msg) {
              return refuse("rejected");
            }
          }
          // No socket.join here: a reaction never grants live-room membership
          // (K1, 2026-10-18). Only server:channel:join / rejoin do, after VIEW_CHANNEL.
        } catch (err) {
          // Rules screening: the client opens the rules card (code RULES_REQUIRED).
          if (err?.code === "RULES_REQUIRED") return reply({ ok: false, error: "rules_required", code: "RULES_REQUIRED", errorKey: "rsc.err.required" });
          return refuse("rejected");
        }
      } else {
        return refuse("rejected");
      }

      // A server emoji reaction (<:name:id>): that server's own emoji in its channels, and with
      // Descall+ emoji of servers the reactor is a member of anywhere (same rule as messages).
      if (require("../lib/reactionEmoji").serverEmojiOfReaction(emoji)) {
        try {
          const kept = await require("../lib/serverExpressions/extrasStore").sanitizeForSender(emoji, { serverId: reactionServerId, senderId: myId });
          if (kept !== emoji) return refuse("rejected");
        } catch {
          return refuse("rejected");
        }
      }

      try {
        // At most MAX_DISTINCT_REACTIONS different emojis on one message (Discord: 20).
        const { data: existing, error: exErr } = await supabase
          .from("reactions")
          .select("emoji")
          .eq("message_id", messageId)
          .eq("conversation_type", conversationType)
          .eq("conversation_id", conversationId)
          .limit(5000);
        if (exErr) throw exErr;
        const distinct = new Set((existing || []).map((r) => r.emoji));
        if (!distinct.has(emoji) && distinct.size >= MAX_DISTINCT_REACTIONS) return refuse("limit");

        const { data, error } = await supabase
          .from("reactions")
          .upsert({
            message_id: messageId,
            conversation_type: conversationType,
            conversation_id: conversationId,
            user_id: myId,
            emoji: emoji,
          }, { onConflict: "message_id,user_id,emoji" })
          .select();

        if (error) {
          console.error("[reaction:add] Supabase error:", error);
          throw error;
        }


        // Broadcast to all users in conversation
        const reactionData = {
          messageId,
          emoji,
          userId: myId,
          username: me.username,
          conversationType,
          conversationId,
        };


        if (conversationType === "dm" && otherId) {
          const otherPresence = presence.get(otherId);
          emitToUser(io, otherId, "reaction:update", reactionData);
        } else if (conversationType === "server") {
          io.to(`server-channel:${conversationId}`).emit("reaction:update", reactionData);
        } else {
          io.to(`group:${conversationId}`).emit("reaction:update", reactionData);
        }
        socket.emit("reaction:update", reactionData);
        reply({ ok: true });
      } catch (err) {
        console.error("[reaction:add] Error:", err);
        refuse("failed");
      }
    });

    socket.on("reaction:remove", async (payload = {}, ack) => {
      // Optional ack (Master Update A2): the client rolls its optimistic chip
      // back on ok:false or a 5 s timeout. Old clients pass no callback.
      const reply = (res) => { if (typeof ack === "function") { try { ack(res); } catch { /* client gone */ } } };
      const refuse = (error) => { reply({ ok: false, error }); };
      let { messageId, conversationType, conversationId, emoji } = payload || {};
      if (!messageId || !conversationType || !conversationId || !emoji) return refuse("rejected");
      if (typeof emoji !== "string" || emoji.length > 256 || typeof messageId !== "string" || typeof conversationId !== "string") return refuse("rejected");
      if (!require("./serverChannelHandlers").allowSocketEvent(socket, "reaction", 20)) return refuse("rate_limited");

      // Get otherId for DM
      let otherId = null;
      if (conversationType === "dm") {
        if (typeof conversationId === "string" && conversationId.includes("::")) {
          const ids = conversationId.split("::");
          if (ids.length === 2) {
            otherId = ids[0] === myId ? ids[1] : ids[0];
            conversationId = convKey(myId, otherId);
          }
        } else {
          otherId = conversationId;
          conversationId = convKey(myId, otherId);
        }
      } else if (conversationType === "server") {
        try {
          const { assertTextChannelAccess } = require("./serverChannelHandlers");
          const { Permissions, hasPermission } = require("../lib/serverPermissions");
          // Removing your own reaction needs no ADD_REACTIONS and works while timed out
          // (server audit MSG-15 / SK-11); you must still see and read the channel.
          // A member who has not accepted the rules yet cannot react, nor take one back.
          const { permissions } = await assertTextChannelAccess(myId, conversationId, Permissions.VIEW_CHANNEL, { rulesGate: true });
          if (!hasPermission(permissions, Permissions.READ_MESSAGE_HISTORY)) return refuse("rejected");
        } catch (err) {
          if (err?.code === "RULES_REQUIRED") return reply({ ok: false, error: "rules_required", code: "RULES_REQUIRED", errorKey: "rsc.err.required" });
          return refuse("rejected");
        }
      } else if (conversationType === "group") {
        // Same membership gate as reaction:add, so an outsider cannot push
        // reaction:update events into a group room.
        if (!socket.rooms.has(`group:${conversationId}`)) {
          try {
            const { data: mem } = await supabase
              .from("group_members")
              .select("user_id")
              .eq("group_id", conversationId)
              .eq("user_id", myId)
              .maybeSingle();
            if (!mem) return refuse("rejected");
          } catch {
            return refuse("rejected");
          }
        }
      } else {
        return refuse("rejected");
      }

      try {
        const { error } = await supabase
          .from("reactions")
          .delete()
          .eq("message_id", messageId)
          .eq("user_id", myId)
          .eq("emoji", emoji);

        if (error) throw error;

        const reactionData = {
          messageId,
          emoji,
          userId: myId,
          username: me.username,
          removed: true,
          conversationType,
          conversationId,
        };

        if (conversationType === "dm" && otherId) {
          emitToUser(io, otherId, "reaction:update", reactionData);
        } else if (conversationType === "server") {
          io.to(`server-channel:${conversationId}`).emit("reaction:update", reactionData);
        } else {
          io.to(`group:${conversationId}`).emit("reaction:update", reactionData);
        }
        socket.emit("reaction:update", reactionData);
        reply({ ok: true });
      } catch (err) {
        console.error("[reaction:remove] Error:", err);
        refuse("failed");
      }
    });

    // Message Edit - DM
    socket.on("dm:message:edit", async ({ messageId, newText, toUserId } = {}) => {
      const fail = (message, extra = {}) => socket.emit("dm:error", {
        message: message || "Failed to edit message.",
        toUserId,
        messageId,
        code: "EDIT_FAILED",
        ...extra,
      });
      if (typeof messageId !== "string" || !messageId || typeof toUserId !== "string" || !toUserId) {
        return fail("Failed to edit message.");
      }
      // Same rules as sending (polish messaging-04): string, trimmed, Sistem cap,
      // not while timed out, and the Moderasyon word filter.
      const { checkText, maxMessageLength } = require("../lib/messageText");
      const textCheck = checkText(newText, { max: maxMessageLength(systemConfig), optional: false });
      if (!textCheck.ok) return fail(textCheck.message, { code: textCheck.code });
      newText = textCheck.text.trim();
      if (!newText) return fail("Message cannot be empty.");
      if (newText.includes("<")) newText = await require("../lib/serverExpressions/extrasStore").sanitizeForSender(newText, { senderId: myId });
      {
        const { getActiveTimeout } = require("../lib/moderation");
        const to = getActiveTimeout(myId);
        if (to) return fail(to.message || "You are timed out and cannot send messages.", { code: "TIMED_OUT", timeout: to });
      }
      const contentFilter = require("../lib/contentFilter");
      const filterCtx = { convType: "dm", peerId: toUserId };
      const filtered = contentFilter.gate({ io, userId: myId, text: newText, ctx: filterCtx });
      if (filtered.blocked) return fail(null, { ...contentFilter.blockedPayload() });

      // Verify friendship
      if (!friends.get(myId)?.has(toUserId)) return fail("Failed to edit message.");
      // The stored row is the source of truth for the edit history (polish messaging-05):
      // the in-memory copy is gone after a restart and only holds the newest 500.
      const { data: current } = await supabase
        .from("dm_messages")
        .select("media_type, content, edit_history")
        .eq("id", messageId)
        .eq("from_user_id", myId)
        .eq("to_user_id", toUserId)
        .maybeSingle();
      if (!current) return fail("Failed to edit message.");
      if (["poll_v2", "poll_end", "app_card", "birthday_card", "poke", "chat_game"].includes(current.media_type)) return fail("This message can't be edited as text.");

      const key = convKey(myId, toUserId);
      cluster.invalidate("dmConv", key); // other nodes drop their cached copy of this thread
      const arr = dmHistory.get(key) || [];
      const msg = arr.find((message) => message.id === messageId && message.from?.id === myId);
      const editedAt = new Date().toISOString();
      const storedHistory = Array.isArray(current.edit_history) ? current.edit_history : [];
      const nextEditHistory = [
        ...storedHistory,
        { text: typeof current.content === "string" ? current.content : String(current.content ?? ""), editedAt },
      ].slice(-50);
      const { data, error } = await supabase
        .from("dm_messages")
        .update({
          content: newText,
          edited_at: editedAt,
          edit_history: nextEditHistory,
        })
        .eq("id", messageId)
        .eq("from_user_id", myId)
        .eq("to_user_id", toUserId)
        .select("id")
        .maybeSingle();
      if (error || !data) {
        console.error("[DM] Edit failed:", error?.message || "Message not found");
        return fail("Failed to edit message.");
      }
      contentFilter.after(filtered.verdict, { io, userId: myId, text: newText, messageId, ctx: filterCtx });
      if (msg) {
        msg.editHistory = nextEditHistory;
        msg.text = newText;
        msg.editedAt = editedAt;
      }
      emitToUser(io, toUserId, "dm:message:edited", {
        messageId, newText, editedAt, withUserId: myId, from: myId,
      });
      socket.emit("dm:message:edited", { messageId, newText, editedAt, withUserId: toUserId });
    });

    // Message delete — DM. Own messages only, removed for both people.
    socket.on("dm:message:delete", async ({ messageId, toUserId } = {}) => {
      if (!messageId || !toUserId) return;
      const fail = (message) => socket.emit("dm:error", {
        message: message || "Failed to delete message.",
        toUserId,
        messageId,
        code: "DELETE_FAILED",
      });
      if (!friends.get(myId)?.has(toUserId)) return fail("Failed to delete message.");
      try {
        const { data, error } = await supabase
          .from("dm_messages")
          .delete()
          .eq("id", messageId)
          .eq("from_user_id", myId)
          .eq("to_user_id", toUserId)
          .select("id, media_type")
          .maybeSingle();
        if (error || !data) return fail(error?.message || "Failed to delete message.");
        // A deleted game card ends its game (lib/chatGames onCardDeleted, never throws).
        if (data.media_type === "chat_game") void require("../lib/chatGames").onCardDeleted(io, { messageId, mediaType: data.media_type });
        const key = convKey(myId, toUserId);
        cluster.invalidate("dmConv", key); // other nodes drop their cached copy of this thread
        const arr = dmHistory.get(key);
        if (arr) {
          const idx = arr.findIndex((m) => m.id === messageId);
          if (idx >= 0) arr.splice(idx, 1);
        }
        socket.emit("dm:message:deleted", { messageId, withUserId: toUserId });
        emitToUser(io, toUserId, "dm:message:deleted", { messageId, withUserId: myId });
      } catch (err) {
        fail(err?.message);
      }
    });

    // Message pinning - DM (either participant may pin/unpin)
    socket.on("dm:message:pin", async ({ messageId, toUserId } = {}) => {
      if (!messageId || !toUserId) return;
      if (!(await isAcceptedFriend(myId, toUserId))) return;

      const pinnedAt = new Date().toISOString();
      const { data, error } = await supabase
        .from("dm_messages")
        .update({ pinned_at: pinnedAt, pinned_by: myId })
        .eq("id", messageId)
        .or(`and(from_user_id.eq.${myId},to_user_id.eq.${toUserId}),and(from_user_id.eq.${toUserId},to_user_id.eq.${myId})`)
        .select("id")
        .maybeSingle();
      if (error || !data) {
        return socket.emit("dm:error", { message: "Failed to pin message.", toUserId });
      }

      const key = convKey(myId, toUserId);
      cluster.invalidate("dmConv", key); // other nodes drop their cached copy of this thread
      const msg = (dmHistory.get(key) || []).find((m) => m.id === messageId);
      if (msg) {
        msg.pinnedAt = pinnedAt;
        msg.pinnedBy = myId;
      }

      const payload = { messageId, pinnedAt, pinnedBy: myId, byUsername: me.username };
      socket.emit("dm:message:pinned", { ...payload, toUserId });
      emitToUser(io, toUserId, "dm:message:pinned", { ...payload, toUserId: myId });
    });

    socket.on("dm:message:unpin", async ({ messageId, toUserId } = {}) => {
      if (!messageId || !toUserId) return;
      if (!(await isAcceptedFriend(myId, toUserId))) return;

      const { data, error } = await supabase
        .from("dm_messages")
        .update({ pinned_at: null, pinned_by: null })
        .eq("id", messageId)
        .or(`and(from_user_id.eq.${myId},to_user_id.eq.${toUserId}),and(from_user_id.eq.${toUserId},to_user_id.eq.${myId})`)
        .select("id")
        .maybeSingle();
      if (error || !data) {
        return socket.emit("dm:error", { message: "Failed to unpin message.", toUserId });
      }

      const key = convKey(myId, toUserId);
      cluster.invalidate("dmConv", key); // other nodes drop their cached copy of this thread
      const msg = (dmHistory.get(key) || []).find((m) => m.id === messageId);
      if (msg) {
        msg.pinnedAt = null;
        msg.pinnedBy = null;
      }

      socket.emit("dm:message:unpinned", { messageId, toUserId });
      emitToUser(io, toUserId, "dm:message:unpinned", { messageId, toUserId: myId });
    });

    socket.on("dm:pinned:list", async ({ withUserId } = {}) => {
      if (typeof withUserId !== "string") return socket.emit("dm:pinned:list", { withUserId, pinned: [] });
      if (!(await isAcceptedFriend(myId, withUserId))) {
        return socket.emit("dm:pinned:list", { withUserId, pinned: [] });
      }
      try {
        const { data: rows, error } = await supabase
          .from("dm_messages")
          .select("id, from_user_id, to_user_id, content, media_url, media_type, mime_type, original_name, pinned_at, pinned_by, created_at")
          .or(`and(from_user_id.eq.${myId},to_user_id.eq.${withUserId}),and(from_user_id.eq.${withUserId},to_user_id.eq.${myId})`)
          .not("pinned_at", "is", null)
          .order("pinned_at", { ascending: false })
          .limit(100);
        if (error) throw error;
        const userIds = [...new Set((rows || []).map((r) => r.from_user_id))];
        const { data: profiles } = userIds.length
          ? await supabase.from("users").select("id, username, avatar_url").in("id", userIds)
          : { data: [] };
        const usersById = new Map((profiles || []).map((p) => [p.id, p]));
        const pinned = (rows || []).map((row) => mapDmRow(row, usersById));
        socket.emit("dm:pinned:list", { withUserId, pinned });
      } catch (err) {
        console.error("[DM] pinned list failed:", err.message);
        socket.emit("dm:pinned:list", { withUserId, pinned: [] });
      }
    });

    // Message Edit - Group
    socket.on("group:message:edit", async ({ messageId, newText, groupId } = {}) => {
      const fail = (message) => socket.emit("group:message:error", {
        groupId,
        messageId,
        message: message || "Failed to edit message.",
        code: "EDIT_FAILED",
      });
      if (!messageId || typeof newText !== "string" || !groupId) return fail("Failed to edit message.");
      let trimmed = newText.trim();
      if (!trimmed) return fail("Message cannot be empty.");
      if (trimmed.length > (Number(systemConfig.maxMessageLength) || 2000)) return fail("Message is too long.");
      if (trimmed.includes("<")) trimmed = await require("../lib/serverExpressions/extrasStore").sanitizeForSender(trimmed, { senderId: myId });

      {
        // Same gate as sending (polish messaging-04): timeout + Moderasyon word filter.
        const { getActiveTimeout } = require("../lib/moderation");
        const to = getActiveTimeout(myId);
        if (to) return fail(to.message || "You are timed out and cannot send messages.");
      }
      const groupEditFilterCtx = { convType: "group", groupId };
      const groupEditFiltered = require("../lib/contentFilter").gate({ io, userId: myId, text: trimmed, ctx: groupEditFilterCtx });
      if (groupEditFiltered.blocked) {
        return socket.emit("group:message:error", { groupId, messageId, ...require("../lib/contentFilter").blockedPayload() });
      }

      // Check membership
      if (!socket.rooms.has(`group:${groupId}`)) return fail("Failed to edit message.");
      {
        const { data: kind } = await supabase.from("group_messages").select("media_type").eq("id", messageId).eq("group_id", groupId).maybeSingle();
        if (["poll_v2", "poll_end", "app_card", "chat_game"].includes(kind?.media_type)) return fail("This message can't be edited as text.");
      }
      
      const editedAt = new Date().toISOString();
      
      try {
        // Update message in Supabase
        const { data: updated, error } = await supabase
          .from("group_messages")
          .update({
            content: trimmed,
            edited_at: editedAt,
            edited_by: myId,
            is_edited: true
          })
          .eq("id", messageId)
          .eq("group_id", groupId)
          .eq("sender_id", myId) // Only edit own messages
          .select("id")
          .maybeSingle();
        
        if (error) {
          console.error("[group:message:edit] Error updating message:", error);
          return fail("Failed to edit message.");
        }
        // Not my message (or not in this group): nothing changed, nothing to broadcast.
        if (!updated) return fail("You can only edit your own messages.");
        require("../lib/contentFilter").after(groupEditFiltered.verdict, { io, userId: myId, text: trimmed, messageId, ctx: groupEditFilterCtx });
        
        // Broadcast edit to group room
        const editData = {
          groupId,
          messageId,
          newText: trimmed,
          editedAt,
          editedBy: myId,
          username: me.username
        };
        
        io.to(`group:${groupId}`).emit("group:message:edited", editData);
      } catch (err) {
        console.error("[group:message:edit] Error:", err);
        fail("Failed to edit message.");
      }
    });

    // Message delete — group. Own messages only, removed for every member.
    socket.on("group:message:delete", async ({ messageId, groupId } = {}) => {
      if (!messageId || !groupId) return;
      const fail = (message) => socket.emit("group:message:error", {
        groupId,
        messageId,
        message: message || "Failed to delete message.",
      });
      if (!socket.rooms.has(`group:${groupId}`)) return fail("Failed to delete message.");
      try {
        const { data, error } = await supabase
          .from("group_messages")
          .delete()
          .eq("id", messageId)
          .eq("group_id", groupId)
          .eq("sender_id", myId)
          .select("id, media_type")
          .maybeSingle();
        if (error || !data) return fail(error?.message || "Failed to delete message.");
        if (data.media_type === "chat_game") void require("../lib/chatGames").onCardDeleted(io, { messageId, mediaType: data.media_type });
        const payload = { messageId, groupId };
        io.to(`group:${groupId}`).emit("group:message:deleted", payload);
        socket.emit("group:message:deleted", payload);
      } catch (err) {
        console.error("[group:message:delete] Error:", err);
        fail(err?.message);
      }
    });

    // Message pinning - Group (any member may pin/unpin, mirrors edit's membership check)
    socket.on("group:message:pin", async ({ messageId, groupId } = {}) => {
      if (!messageId || !groupId) return;
      if (!socket.rooms.has(`group:${groupId}`)) return;

      const pinnedAt = new Date().toISOString();
      try {
        const { data, error } = await supabase
          .from("group_messages")
          .update({ pinned_at: pinnedAt, pinned_by: myId })
          .eq("id", messageId)
          .eq("group_id", groupId)
          .select("id")
          .maybeSingle();
        if (error || !data) throw error || new Error("Message not found");

        io.to(`group:${groupId}`).emit("group:message:pinned", {
          messageId,
          groupId,
          pinnedAt,
          pinnedBy: myId,
          byUsername: me.username,
        });
      } catch (err) {
        console.error("[group:message:pin] Error:", err.message || err);
        // Tell the member it failed (polish messaging-18); DMs already did.
        socket.emit("group:message:error", { groupId, messageId, ...apiText("message", "Failed to pin message.") });
      }
    });

    socket.on("group:message:unpin", async ({ messageId, groupId } = {}) => {
      if (!messageId || !groupId) return;
      if (!socket.rooms.has(`group:${groupId}`)) return;

      try {
        const { data, error } = await supabase
          .from("group_messages")
          .update({ pinned_at: null, pinned_by: null })
          .eq("id", messageId)
          .eq("group_id", groupId)
          .select("id")
          .maybeSingle();
        if (error || !data) throw error || new Error("Message not found");

        io.to(`group:${groupId}`).emit("group:message:unpinned", { messageId, groupId });
      } catch (err) {
        console.error("[group:message:unpin] Error:", err.message || err);
        socket.emit("group:message:error", { groupId, messageId, ...apiText("message", "Failed to unpin message.") });
      }
    });

    socket.on("group:pinned:list", async ({ groupId } = {}) => {
      if (typeof groupId !== "string") return socket.emit("group:pinned:list", { groupId, pinned: [] });
      if (!socket.rooms.has(`group:${groupId}`)) return socket.emit("group:pinned:list", { groupId, pinned: [] });
      try {
        const { data: rows, error } = await supabase
          .from("group_messages")
          .select("id, group_id, sender_id, content, media_url, media_type, original_name, pinned_at, pinned_by, created_at")
          .eq("group_id", groupId)
          .not("pinned_at", "is", null)
          .order("pinned_at", { ascending: false })
          .limit(100);
        if (error) throw error;
        const senderIds = [...new Set((rows || []).map((r) => r.sender_id))];
        const { data: profiles } = senderIds.length
          ? await supabase.from("users").select("id, username, avatar_url").in("id", senderIds)
          : { data: [] };
        const usersById = new Map((profiles || []).map((p) => [p.id, p]));
        const pinned = (rows || []).map((row) => ({
          id: row.id,
          groupId: row.group_id,
          sender: messageSender(row.sender_id, usersById.get(row.sender_id)?.username),
          text: row.content || "",
          mediaUrl: row.media_url || null,
          mediaType: row.media_type || null,
          originalName: row.original_name || null,
          pinnedAt: row.pinned_at,
          pinnedBy: row.pinned_by,
          timestamp: toUtcIso(row.created_at) || row.created_at,
        }));
        socket.emit("group:pinned:list", { groupId, pinned });
      } catch (err) {
        console.error("[group:pinned:list] Error:", err.message || err);
        socket.emit("group:pinned:list", { groupId, pinned: [] });
      }
    });

    socket.on("disconnect", async () => {
      if (fromIosApp) iosPushContext.clearSocket(socket.id);
      // Only drop group-call participation when THIS user has no other live
      // sockets (other tabs / reconnect). Removing on every socket disconnect
      // kicked the remaining participant out of the room on brief blips and
      // made "peer hangup" look like mutual disconnect.
      const remaining = io.sockets?.adapter?.rooms?.get(`user:${myId}`);
      const otherSocketIds = remainingUserSocketIds(remaining, socket.id);
      const hasOtherSockets = otherSocketIds.length > 0;
      // Clustered: still connected on another node = not gone (calls, rings, temp members).
      const userGone = !hasOtherSockets && !cluster.hasRemoteUser(myId);
      // Group calls: a seat belongs to the socket that took it. Its loss starts the
      // reconnect grace even with another tab open (that tab is not in the call);
      // another socket going away never touches it (groupCallLifecycle.js).
      groupSeatSocketGone(io, myId, socket.id, { userGone });
      if (userGone) {
        // DM: an outgoing ring whose caller vanished is cancelled after a
        // short grace; a connected call is never ended here (WebRTC often
        // outlives the socket) — the peer is only told we are offline.
        getRingFanout(io).callerSocketsGone(myId);
        for (const peerId of activeDmPeersOf(myId)) {
          emitToUser(io, peerId, "call:peer-presence", { peerId: myId, online: false });
        }
        // Server voice: no immediate removal. The seat belongs to the socket that
        // joined it and serverVoiceHandlers' disconnect grace (SEAT_RECONNECT_GRACE_MS)
        // drops it only if no reconnect re-took it. Removing here cut the audio of
        // everyone in the channel on every short blip (voice-drops-01).
        dmScreenSharingUsers.delete(myId);
        scheduleTemporaryMemberCleanup(io, myId);
      }
      socketToUser.delete(socket.id);

      // Keep presence if another tab/socket for this user is still connected.
      // Filter out this socket — on disconnect it may still be listed in the room.
      if (hasOtherSockets) {
        const nextSocketId = otherSocketIds[0];
        const prev = presence.get(myId);
        if (prev) {
          presence.set(myId, { ...prev, socketId: nextSocketId, status: prev.status || "online" });
        } else {
          presence.set(myId, {
            username: me.username,
            status: "online",
            socketId: nextSocketId,
          });
        }
        getPresenceFanout(io).socketGone(socket.id);
        broadcastUsers(io, myId);
        notifyAdminRoom(io, { type: "presence", online: presence.size });
        return;
      }

      const sessStart = userSessionStartMs.get(myId);
      if (sessStart) {
        userOnlineAccumMs.set(myId, (userOnlineAccumMs.get(myId) || 0) + (Date.now() - sessStart));
      }
      userSessionStartMs.delete(myId);
      const p = presence.get(myId);
      if (p?.username) usernameById.set(myId, p.username);
      lastSeenByUserId.set(myId, new Date().toISOString());
      // Batched with every other disconnect (a deploy closes all sockets at once).
      touchLastSeen(myId, { urgent: true }).catch(() => {});
      presence.delete(myId);
      getPresenceFanout(io).socketGone(socket.id);
      getPresenceFanout(io).userOffline(myId);
      notifyAdminRoom(io, { type: "presence", online: presence.size });
    });

    // Grup DM handlerları
    registerGroupHandlers(io, socket, {
      presence,
      socketToUser,
      friends,
    });

    // Server channel text chat (Step 4) + voice hangouts (Step 10)
    registerServerChannelHandlers(io, socket);
    registerServerVoiceHandlers(io, socket);
    registerPollHandlers(io, socket);
    require("./whiteboardHandlers").registerWhiteboardHandlers(io, socket);
  });
}

module.exports = { registerSocketHandlers, loadFriendsFromDB, loadPendingRequestsFromDB, finishDmCall, getRingFanout, pushNotification, emitFriendState };
