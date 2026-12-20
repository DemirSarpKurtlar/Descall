/**
 * Shared group call lifecycle helpers — end, broadcast, disconnect cleanup.
 */
const supabase = require("../db/supabase");
const { activeGroupCalls } = require("../runtime/sharedState");
const { mapGroupCallRow } = require("../lib/dmCallLog");
const clock = require("../lib/callClock");
const { computeGroupCallSummary } = require("../lib/callSummary");
const callCoinSessions = require("../lib/callCoinSessions");
const { groupCallSeatChanged } = require("../lib/callSeatSync");

/**
 * A group call seat belongs to the socket that took it (start / accept / join /
 * resume), like a server voice seat (V9). When that socket goes away the seat is
 * kept this long for a reconnect (`group:call:resume`), then dropped. It covers
 * socket.io's dead-link detection (ping 12 + 10 s) plus reconnect backoff, the
 * same budget as SEAT_RECONNECT_GRACE_MS in serverVoiceHandlers.js.
 */
const GROUP_SEAT_GRACE_MS = 45_000;
function groupSeatGraceMs() {
  const v = Number(process.env.GROUP_CALL_SEAT_GRACE_MS);
  return Number.isFinite(v) && v > 0 ? v : GROUP_SEAT_GRACE_MS;
}

/**
 * Seat holder socket ids live on the call (`holders`: userId -> socket id, a
 * plain object so it replicates with the call): a resume on another node moves
 * the holder there and the grace timer on the old node sees it.
 */
function seatHolderOf(activeCall, userId) {
  const h = activeCall?.holders;
  if (!h || typeof h !== "object" || h instanceof Map) return null;
  return h[String(userId)] || null;
}

function setSeatHolder(activeCall, userId, socketId) {
  if (!activeCall || userId == null || !socketId) return;
  if (!activeCall.holders || typeof activeCall.holders !== "object" || activeCall.holders instanceof Map) {
    activeCall.holders = {};
  }
  activeCall.holders[String(userId)] = String(socketId);
}

function clearSeatHolder(activeCall, userId) {
  const h = activeCall?.holders;
  if (h && typeof h === "object" && !(h instanceof Map)) delete h[String(userId)];
}

/** `${groupId}|${userId}` -> when the seat's socket went away (node-local, logs only). */
const seatLostAt = new Map();

async function getGroupMemberIds(groupId) {
  const { data } = await supabase
    .from("group_members")
    .select("user_id")
    .eq("group_id", groupId);
  return (data || []).map((r) => r.user_id).filter(Boolean);
}

async function broadcastToGroupMembers(io, groupId, event, payload) {
  const memberIds = await getGroupMemberIds(groupId);
  const unique = new Set(memberIds);
  unique.forEach((userId) => {
    io.to(`user:${userId}`).emit(event, payload);
  });
  io.to(`group:${groupId}`).emit(event, payload);
}

function buildBannerFromCall(groupId, activeCall) {
  if (!activeCall || activeCall.participants.size === 0) return null;
  return {
    groupId,
    initiatorId: activeCall.initiatorId,
    initiatorUsername: activeCall.initiatorUsername,
    initiatorAvatarUrl: activeCall.initiatorAvatarUrl || null,
    callType: activeCall.callType,
    hangout: Boolean(activeCall.hangout),
    participantCount: activeCall.participants.size,
    participants: Array.from(activeCall.participants),
    startTime: activeCall.startTime,
  };
}

async function emitBannerUpdate(io, groupId) {
  const activeCall = activeGroupCalls.get(groupId);
  const banner = buildBannerFromCall(groupId, activeCall);
  await broadcastToGroupMembers(io, groupId, "group:call:banner-update", {
    groupId,
    banner,
  });
}

async function pushGroupCallHistory(io, groupId, activeCall, endedBy, endedAt, durationSeconds) {
  if (!activeCall?.dbCallId) return;

  let groupMeta = { id: groupId, name: "Group", avatar_url: null };
  try {
    const { data } = await supabase
      .from("groups")
      .select("id, name, avatar_url")
      .eq("id", groupId)
      .maybeSingle();
    if (data) groupMeta = data;
  } catch {
    /* ignore */
  }

  const callRow = {
    id: activeCall.dbCallId,
    group_id: groupId,
    started_by: activeCall.initiatorId,
    call_type: activeCall.callType,
    started_at: activeCall.startTime
      ? new Date(activeCall.startTime).toISOString()
      : null,
    ended_at: endedAt,
    duration_seconds: durationSeconds,
    participant_count: activeCall.allParticipants.size,
    status: "ended",
    group_name: groupMeta.name,
    group_avatar_url: groupMeta.avatar_url,
  };

  const memberIds = await getGroupMemberIds(groupId);
  const participantIds = new Set(activeCall.allParticipants || []);

  for (const userId of new Set([...memberIds, ...participantIds])) {
    const joined = participantIds.has(userId);
    const record = mapGroupCallRow(callRow, userId, { joined });
    io.to(`user:${userId}`).emit("calls:updated", { call: record });
  }
}

async function endGroupCall(io, groupId, endedBy, activeCall) {
  if (!activeCall) return;
  for (const timer of activeCall.disconnectGraceByUser?.values?.() || []) clearTimeout(timer);
  activeCall.disconnectGraceByUser?.clear?.();

  // Duration counts from when the call actually connected (a second person
  // joined), not from the ring; participants = people who actually joined.
  const nowMs = clock.now();
  const stats = computeGroupCallSummary(activeCall, nowMs);
  const durationSeconds = stats.durationSeconds;
  const endedAt = new Date(nowMs).toISOString();
  const summary = {
    id: `call-summary-${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
    type: "call_summary",
    callType: activeCall.callType,
    status: stats.status,
    hangout: Boolean(activeCall.hangout),
    initiatorId: activeCall.initiatorId,
    initiatorUsername: activeCall.initiatorUsername,
    participantCount: stats.participantCount,
    durationSeconds,
    durationMinutes: stats.durationMinutes,
    connectedAt: stats.connectedAt,
    endedAt,
  };

  const dbCallId = activeCall.dbCallId;
  // Snapshot participants before deleting active call
  const participantSnapshot = new Set(activeCall.allParticipants || []);
  activeGroupCalls.delete(groupId);
  try {
    const wb = require("./whiteboardHandlers");
    wb.endForKey(io, wb.groupKey(groupId), "call_ended");
  } catch {
    /* never block the call end */
  }
  // End-of-call DesCoin summary for whoever was still in (server-driven: all their devices).
  for (const uid of activeCall.participants || []) {
    void callCoinSessions.finish(io, uid, { context: "group", groupId });
  }

  if (dbCallId) {
    supabase
      .from("group_calls")
      .update({
        ended_at: endedAt,
        ended_by: endedBy,
        duration_seconds: durationSeconds,
        participant_count: participantSnapshot.size,
        status: "ended",
      })
      .eq("id", dbCallId)
      .then(({ error }) => {
        if (error) console.error("[GroupCall] DB end update error:", error.message);
      });

    supabase
      .from("group_call_participants")
      .update({ left_at: endedAt })
      .eq("call_id", dbCallId)
      .is("left_at", null)
      .then(({ error }) => {
        if (error) console.error("[GroupCall] Participant left_at error:", error.message);
      });
  }

  supabase
    .from("group_messages")
    .insert({
      group_id: groupId,
      sender_id: activeCall.initiatorId,
      content: JSON.stringify(summary),
      message_type: "call_summary",
    })
    .then(({ error }) => {
      if (error) console.error("[GroupCall] Summary message insert error:", error.message);
    });

  const endedPayload = { groupId, endedBy, summary };
  await broadcastToGroupMembers(io, groupId, "group:call:ended", endedPayload);
  await broadcastToGroupMembers(io, groupId, "group:call:summary", { groupId, summary });
  await broadcastToGroupMembers(io, groupId, "group:call:banner-update", { groupId, banner: null });

  try {
    await pushGroupCallHistory(
      io,
      groupId,
      { ...activeCall, allParticipants: participantSnapshot, dbCallId },
      endedBy,
      endedAt,
      durationSeconds
    );
  } catch (err) {
    console.warn("[GroupCall] history push failed:", err?.message || err);
  }
}

async function removeUserFromGroupCall(io, groupId, userId, socket, { reason = null } = {}) {
  const activeCall = activeGroupCalls.get(groupId);
  if (!activeCall || !activeCall.participants.has(userId)) return false;
  const graceTimer = activeCall.disconnectGraceByUser?.get(userId);
  if (graceTimer) clearTimeout(graceTimer);
  activeCall.disconnectGraceByUser?.delete(userId);
  seatLostAt.delete(`${groupId}|${userId}`);

  activeCall.participants.delete(userId);
  clearSeatHolder(activeCall, userId);
  try {
    const wb = require("./whiteboardHandlers");
    wb.leftCall(io, wb.groupKey(groupId), userId);
  } catch {
    /* whiteboard cleanup is best effort */
  }
  if (activeCall.participants.size > 0) groupCallSeatChanged(groupId);
  // End-of-call DesCoin summary: on the device that left when it asked, else all devices.
  void callCoinSessions.finish(io, userId, { context: "group", groupId }, { originSocketId: socket?.id || null });

  // Tell remaining peers this user left — do NOT broadcast "ended" while anyone remains.
  const leftPayload = reason ? { groupId, userId, reason } : { groupId, userId };
  if (socket) {
    socket.to(`group:${groupId}`).emit("group:call:left", leftPayload);
  } else {
    io.to(`group:${groupId}`).emit("group:call:left", leftPayload);
  }

  if (activeCall.dbCallId) {
    supabase
      .from("group_call_participants")
      .update({ left_at: new Date(clock.now()).toISOString() })
      .eq("call_id", activeCall.dbCallId)
      .eq("user_id", userId)
      .then(({ error }) => {
        if (error) console.error("[GroupCall] Participant left_at error:", error.message);
      });
  }

  // Room stays alive for remaining participants (solo lobby until they leave or others join).
  if (activeCall.participants.size === 0) {
    await endGroupCall(io, groupId, userId, activeCall);
  } else {
    await emitBannerUpdate(io, groupId);
  }
  return true;
}

/**
 * Start the reconnect grace of a user's seat. `socketId`: the socket that went
 * away; a socket that does not hold the seat (another device of the user holds
 * it) starts nothing. When the grace runs out the seat is dropped only if nobody
 * took it back meanwhile: a resume anywhere (this node or the other one, the
 * holder is replicated) changes the holder.
 */
function scheduleParticipantDisconnectGrace(io, groupId, userId, { socketId = null } = {}) {
  const activeCall = activeGroupCalls.get(groupId);
  if (!activeCall?.participants?.has(userId)) return;
  const holderAtDrop = seatHolderOf(activeCall, userId);
  if (socketId && holderAtDrop && holderAtDrop !== String(socketId)) return;
  if (!activeCall.disconnectGraceByUser) activeCall.disconnectGraceByUser = new Map();
  const previous = activeCall.disconnectGraceByUser.get(userId);
  if (previous) clearTimeout(previous);
  const lostKey = `${groupId}|${userId}`;
  if (!seatLostAt.has(lostKey)) seatLostAt.set(lostKey, clock.now());
  const graceMs = groupSeatGraceMs();
  const timer = setTimeout(() => {
    const call = activeGroupCalls.get(groupId);
    call?.disconnectGraceByUser?.delete(userId);
    if (!call?.participants?.has(userId)) return;
    if (seatHolderOf(call, userId) !== holderAtDrop) return; // taken back (resume)
    console.log(`[GroupSeat] seat dropped after grace graceMs=${graceMs}`);
    removeUserFromGroupCall(io, groupId, userId, null, { reason: "disconnected" }).catch((error) => {
      console.warn("[GroupCall] delayed disconnect cleanup failed:", error?.message || error);
    });
  }, graceMs);
  timer.unref?.();
  activeCall.disconnectGraceByUser.set(userId, timer);
}

/**
 * A socket of `userId` disconnected: start the grace for every group call seat
 * it holds. A seat with no recorded holder (a call from before holders existed)
 * keeps the old rule: only when the user has no other socket anywhere.
 */
function groupSeatSocketGone(io, userId, socketId, { userGone = false } = {}) {
  for (const [groupId, call] of activeGroupCalls.entries()) {
    if (!call?.participants?.has(userId)) continue;
    const holder = seatHolderOf(call, userId);
    if (holder ? holder === String(socketId) : userGone) {
      console.log("[GroupSeat] holder socket lost");
      scheduleParticipantDisconnectGrace(io, groupId, userId, { socketId: holder || null });
    }
  }
}

/** The socket holds the user's seat from now on (start / accept / join / resume). */
function takeGroupSeat(activeCall, groupId, userId, socket) {
  if (!activeCall || !socket?.id) return;
  setSeatHolder(activeCall, userId, socket.id);
  groupCallSeatChanged(groupId);
}

/**
 * Reconnect within the grace: the seat (and the peers' links) stay, the socket
 * becomes the holder. False when the seat is gone (grace over, call ended).
 */
function resumeParticipantInGroupCall(io, groupId, userId, socket) {
  const activeCall = activeGroupCalls.get(groupId);
  if (!activeCall?.participants?.has(userId)) return false;
  const timer = activeCall.disconnectGraceByUser?.get(userId);
  if (timer) clearTimeout(timer);
  activeCall.disconnectGraceByUser?.delete(userId);
  const lostKey = `${groupId}|${userId}`;
  const lostAt = seatLostAt.get(lostKey);
  if (lostAt) {
    seatLostAt.delete(lostKey);
    console.log(`[GroupSeat] seat kept, holder back after ms=${clock.now() - lostAt}`);
  }
  takeGroupSeat(activeCall, groupId, userId, socket);
  socket.join(`group:${groupId}`);
  socket.to(`group:${groupId}`).emit("group:call:participant-resumed", { groupId, userId });
  return true;
}

async function removeUserFromAllGroupCalls(io, userId, socket) {
  const groupIds = [...activeGroupCalls.keys()];
  for (const groupId of groupIds) {
    await removeUserFromGroupCall(io, groupId, userId, socket);
  }
}

module.exports = {
  broadcastToGroupMembers,
  buildBannerFromCall,
  emitBannerUpdate,
  endGroupCall,
  removeUserFromGroupCall,
  removeUserFromAllGroupCalls,
  scheduleParticipantDisconnectGrace,
  groupSeatSocketGone,
  takeGroupSeat,
  seatHolderOf,
  groupSeatGraceMs,
  resumeParticipantInGroupCall,
};
