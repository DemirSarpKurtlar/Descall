"use strict";

/**
 * Ortak beyaz tahta (draft A "Sahnede tahta") socket events. Only people in the same
 * call reach a board: DM = both ends of an active DM call, group = seated group call
 * participants, server voice = seated members of that channel who can VIEW it.
 *
 *   wb:state  { scope }          -> { ok, open, meta?, board? }       (no join)
 *   wb:open   { scope }          -> { ok, created, meta, board, hist } (creates or joins)
 *   wb:leave  { scope }          -> { ok, closed }                     (last viewer closes it)
 *   wb:ops    { scope, ops[] }   -> { ok, z, hist, rejected }
 *   wb:cursor { scope, x, y }    (volatile, no ack; x = null hides the cursor)
 * Server -> members: wb:opened, wb:ops { key, by, ops }, wb:cursor, wb:viewers, wb:closed.
 * Everything is in memory (lib/whiteboard); nothing is written to the database.
 */

const M = require("../lib/whiteboard/model");
const store = require("../lib/whiteboard");
const { getCachedPublicUser } = require("../lib/userProfile");

/* ------------------------------------------------------------ rate limits */

function bucket(capacity, perSec) {
  return { capacity, perSec, tokens: capacity, at: Date.now() };
}

function take(b, n = 1) {
  const now = Date.now();
  b.tokens = Math.min(b.capacity, b.tokens + ((now - b.at) / 1000) * b.perSec);
  b.at = now;
  if (b.tokens < n) return false;
  b.tokens -= n;
  return true;
}

/* ------------------------------------------------------------ membership */

function displayNameOf(userId, fallback = "") {
  const u = getCachedPublicUser(userId);
  return u?.displayName || u?.display_name || u?.username || fallback || "";
}

/**
 * Who is in the call this scope names, seen from `myId`.
 * Returns { ok: true, members } or { ok: false, code, gone } (gone = the call itself is over).
 */
async function resolveMembers(scope, myId) {
  const me = String(myId);
  if (scope.kind === "dm") {
    const { isActiveDmCall } = require("../lib/dmCallLog");
    if (scope.peerId === me) return { ok: false, code: "NOT_IN_CALL" };
    if (!isActiveDmCall(me, scope.peerId)) return { ok: false, code: "NOT_IN_CALL", gone: true };
    return { ok: true, members: [me, scope.peerId] };
  }
  if (scope.kind === "group") {
    const { activeGroupCalls } = require("../runtime/sharedState");
    const call = activeGroupCalls.get(scope.groupId);
    if (!call) return { ok: false, code: "NOT_IN_CALL", gone: true };
    const ids = [...(call.participants || [])].map(String);
    if (!ids.includes(me)) return { ok: false, code: "NOT_IN_CALL" };
    return { ok: true, members: ids };
  }
  if (scope.kind === "server") {
    const { findUserInChannel } = require("./serverVoiceHandlers");
    const { canViewChannel } = require("../lib/channelViewers");
    const hit = findUserInChannel(scope.channelId, me);
    // The channel must belong to the server the client named (server scope rule).
    if (!hit || String(hit.call.serverId).toLowerCase() !== String(scope.serverId).toLowerCase()) {
      return { ok: false, code: "NOT_IN_CALL" };
    }
    if (!(await canViewChannel(hit.call.serverId, scope.channelId, me))) return { ok: false, code: "NOT_IN_CALL" };
    const seated = [...hit.call.participants.values()].map((p) => String(p?.id)).filter(Boolean);
    const members = [];
    for (const uid of seated) {
      if (uid === me || (await canViewChannel(hit.call.serverId, scope.channelId, uid))) members.push(uid);
    }
    return { ok: true, members };
  }
  return { ok: false, code: "BAD_SCOPE" };
}

function emitToMembers(io, members, event, payload, exceptSocketId = null) {
  for (const uid of new Set(members)) {
    const target = io.to(`user:${uid}`);
    (exceptSocketId ? target.except(exceptSocketId) : target).emit(event, payload);
  }
}

/** Members to tell about a board that is going away (best effort, no access check left). */
function lastKnownMembers(session) {
  return session.lastMembers || store.viewerIds(session);
}

/* ------------------------------------------------------------ lifecycle */

function closeSession(io, session, reason) {
  if (!store.drop(session.key)) return false;
  emitToMembers(io, lastKnownMembers(session), "wb:closed", { key: session.key, reason });
  return true;
}

/** The call behind `key` ended (DM finished, group call ended, voice channel empty). */
function endForKey(io, key, reason = "call_ended") {
  const session = store.get(key);
  if (!session) return false;
  return closeSession(io, session, reason);
}

/**
 * Someone stopped viewing: closed the board (wb:leave) or left the call (inCall false,
 * then they also stop receiving its events). An empty board closes.
 */
function leftCall(io, key, userId, { inCall = false } = {}) {
  const session = store.get(key);
  if (!session) return false;
  const uid = String(userId);
  const ops = M.closeOpenItems(session.board, uid);
  if (!inCall && session.lastMembers) session.lastMembers = session.lastMembers.filter((id) => id !== uid);
  if (ops.length) emitToMembers(io, lastKnownMembers(session), "wb:ops", { key, by: uid, ops });
  if (!store.removeViewer(session, uid)) return false;
  if (session.viewers.size === 0) return closeSession(io, session, "empty");
  emitToMembers(io, lastKnownMembers(session), "wb:viewers", { key, viewers: store.viewerIds(session) });
  return true;
}

function sessionPayload(session, userId) {
  return {
    meta: store.meta(session),
    board: M.snapshot(session.board),
    hist: M.historyCounts(session.board, userId),
  };
}

/* ------------------------------------------------------------ handlers */

function registerWhiteboardHandlers(io, socket) {
  const myId = socket.user?.id != null ? String(socket.user.id) : null;
  const msgBucket = bucket(60, 30);
  const pointBucket = bucket(6000, 2500);
  const cursorBucket = bucket(30, 20);
  const metaBucket = bucket(12, 2);

  const resolve = async (raw) => {
    const scope = M.parseScope(raw);
    if (!scope) return { ok: false, code: "BAD_SCOPE" };
    const res = await resolveMembers(scope, myId);
    const key = M.scopeKey(scope, myId);
    if (!res.ok) {
      // The call is over but its board is still here (a missed hook): drop it now.
      if (res.gone) endForKey(io, key, "call_ended");
      return { ...res, key, scope };
    }
    const session = store.get(key);
    if (session) session.lastMembers = res.members;
    return { ok: true, key, scope, members: res.members, session };
  };

  const handle = (event, limiter, fn) => {
    socket.on(event, async (payload = {}, cb) => {
      const reply = (out) => {
        if (typeof cb === "function") cb(out);
      };
      if (!myId) return reply({ ok: false, code: "NO_ACCESS" });
      if (limiter && !take(limiter)) return reply({ ok: false, code: "RATE_LIMITED" });
      try {
        reply(await fn(payload || {}));
      } catch (err) {
        console.warn(`[whiteboard] ${event} failed:`, err?.message || err);
        reply({ ok: false, code: "WB_ERROR" });
      }
    });
  };

  handle("wb:state", metaBucket, async ({ scope }) => {
    const r = await resolve(scope);
    if (!r.ok) return { ok: false, code: r.code };
    if (!r.session) return { ok: true, open: false };
    return { ok: true, open: true, ...sessionPayload(r.session, myId) };
  });

  handle("wb:open", metaBucket, async ({ scope }) => {
    const r = await resolve(scope);
    if (!r.ok) return { ok: false, code: r.code };
    const name = displayNameOf(myId, socket.user?.display_name || socket.user?.username);
    const opened = store.open(r.key, r.scope, { id: myId, name });
    if (opened.error) return { ok: false, code: opened.error };
    const { session, created } = opened;
    session.lastMembers = r.members;
    const isNew = store.addViewer(session, myId, socket.id);
    if (created) {
      emitToMembers(io, r.members, "wb:opened", { key: r.key, meta: store.meta(session) }, socket.id);
    } else if (isNew) {
      emitToMembers(io, r.members, "wb:viewers", { key: r.key, viewers: store.viewerIds(session) }, socket.id);
    }
    return { ok: true, created, ...sessionPayload(session, myId) };
  });

  handle("wb:leave", metaBucket, async ({ scope }) => {
    const parsed = M.parseScope(scope);
    if (!parsed) return { ok: false, code: "BAD_SCOPE" };
    const key = M.scopeKey(parsed, myId);
    const session = store.get(key);
    if (!session) return { ok: true, closed: true };
    leftCall(io, key, myId, { inCall: true });
    return { ok: true, closed: !store.get(key) };
  });

  handle("wb:ops", msgBucket, async ({ scope, ops }) => {
    if (!Array.isArray(ops) || !ops.length || ops.length > M.LIMITS.opsPerMessage) return { ok: false, code: "BAD_OPS" };
    let size = 0;
    try {
      size = JSON.stringify(ops).length;
    } catch {
      return { ok: false, code: "BAD_OPS" };
    }
    if (size > M.LIMITS.messageBytes) return { ok: false, code: "TOO_LARGE" };
    const clean = ops.map(M.sanitizeOp);
    const points = clean.reduce((s, op) => s + (op?.pts ? op.pts.length / 3 : 0), 0);
    if (points && !take(pointBucket, points)) return { ok: false, code: "RATE_LIMITED" };
    const r = await resolve(scope);
    if (!r.ok) return { ok: false, code: r.code };
    if (!r.session) return { ok: false, code: "NOT_OPEN" };
    const session = r.session;
    // Drawing on a board counts as viewing it (e.g. after a reconnect).
    if (!session.viewers.has(myId)) {
      store.addViewer(session, myId, socket.id);
      emitToMembers(io, r.members, "wb:viewers", { key: r.key, viewers: store.viewerIds(session) }, socket.id);
    } else {
      store.addViewer(session, myId, socket.id);
    }
    const toOthers = [];
    const toAll = [];
    const z = {};
    const rejected = [];
    clean.forEach((op, i) => {
      if (!op) {
        rejected.push({ i, code: "BAD_OP" });
        return;
      }
      const res = M.applyOp(session.board, myId, op);
      if (!res.ok) {
        rejected.push({ i, id: op.id || null, code: res.code });
        return;
      }
      if (res.z != null) z[op.id] = res.z;
      if (res.echo) toAll.push(...res.out);
      else toOthers.push(...res.out);
    });
    if (toOthers.length) emitToMembers(io, r.members, "wb:ops", { key: r.key, by: myId, ops: toOthers }, socket.id);
    if (toAll.length) emitToMembers(io, r.members, "wb:ops", { key: r.key, by: myId, ops: toAll });
    return { ok: true, z, hist: M.historyCounts(session.board, myId), rejected, applied: toAll };
  });

  socket.on("wb:cursor", async (payload = {}) => {
    if (!myId || !take(cursorBucket)) return;
    const scope = M.parseScope(payload.scope);
    if (!scope) return;
    const key = M.scopeKey(scope, myId);
    const session = store.get(key);
    // Cheap path: only viewers of an open board; members are the ones the last op resolved.
    if (!session || !session.viewers.has(myId) || !session.lastMembers?.includes(myId)) return;
    const hide = payload.x == null;
    const x = Number(payload.x);
    const y = Number(payload.y);
    if (!hide && (!Number.isFinite(x) || !Number.isFinite(y))) return;
    const out = hide
      ? { key, by: myId, x: null }
      : { key, by: myId, x: Math.round(Math.min(M.BOUNDS.maxX, Math.max(M.BOUNDS.minX, x))), y: Math.round(Math.min(M.BOUNDS.maxY, Math.max(M.BOUNDS.minY, y))) };
    for (const uid of session.lastMembers) {
      if (uid === myId) continue;
      io.to(`user:${uid}`).volatile.emit("wb:cursor", out);
    }
  });

  socket.on("disconnect", () => {
    for (const { session, userId, empty } of store.dropSocket(socket.id)) {
      const ops = M.closeOpenItems(session.board, userId);
      if (ops.length) emitToMembers(io, lastKnownMembers(session), "wb:ops", { key: session.key, by: userId, ops });
      if (empty) {
        // A reconnect within the grace keeps the board (wb:open / wb:ops add the viewer back).
        store.scheduleGrace(session, () => closeSession(io, session, "empty"));
      } else {
        emitToMembers(io, lastKnownMembers(session), "wb:viewers", { key: session.key, viewers: store.viewerIds(session) });
      }
    }
  });
}

/* Hooks for the call lifecycles (lazy-required from handlers / groupCallLifecycle / serverVoice). */
function dmKey(a, b) {
  return M.scopeKey({ kind: "dm", peerId: String(b) }, String(a));
}

module.exports = {
  registerWhiteboardHandlers,
  resolveMembers,
  endForKey,
  leftCall,
  dmKey,
  groupKey: (groupId) => `group:${groupId}`,
  serverKey: (channelId) => `server:${String(channelId).toLowerCase()}`,
};
