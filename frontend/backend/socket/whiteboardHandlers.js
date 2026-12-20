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
 *
 * Two nodes (Render + the PC node, lib/cluster): a board lives on ONE node, its home (the
 * node where it was opened), so every call member draws on the same board and a late
 * joiner gets all of it. Fan-out already crosses nodes (io.to("user:<id>") goes through
 * the Socket.IO adapter) and call membership is replicated (group / server voice calls,
 * DM call state). What a node does not own it forwards over cluster pub/sub
 * (`dc:wb`): a node that gets wb:state / wb:open / wb:ops / wb:leave / wb:cursor for a
 * board homed elsewhere runs it on the home node and hands back the ack; a node that does
 * not know where a board lives asks once (`who`, WHO_WAIT_MS). Lost sockets, a person
 * leaving the call and the call ending are broadcast to every node. A home node that
 * does not answer within FORWARD_TIMEOUT_MS is forgotten and the board is served here.
 * Single node (no cluster): none of this runs, nothing is published.
 */

const M = require("../lib/whiteboard/model");
const defaultStore = require("../lib/whiteboard");

const WB_CHANNEL = "dc:wb";
const FORWARD_TIMEOUT_MS = 4000;
const WHO_WAIT_MS = 250;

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
  const { getCachedPublicUser } = require("../lib/userProfile");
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
  if (!io) return;
  for (const uid of new Set(members)) {
    const target = io.to(`user:${uid}`);
    (exceptSocketId ? target.except(exceptSocketId) : target).emit(event, payload);
  }
}

/** The cluster's pub/sub as a whiteboard link (lib/cluster; single node = disabled). */
function clusterLink() {
  let cluster = null;
  const get = () => {
    if (!cluster) cluster = require("../lib/cluster");
    return cluster;
  };
  return {
    enabled: () => {
      try {
        return Boolean(get().enabled());
      } catch {
        return false;
      }
    },
    get nodeId() {
      return String(get().nodeId || "");
    },
    publish: (msg) => get().publish(WB_CHANNEL, msg),
    subscribe: (cb) => get().subscribe(WB_CHANNEL, (msg, meta) => cb(msg, meta)),
  };
}

/**
 * One node's whiteboard: its boards (`store`), the socket handlers and the call hooks.
 * `link` = { enabled(), nodeId, publish(msg), subscribe(cb) } (cluster pub/sub).
 */
function createWhiteboardNode({ store = defaultStore, link = clusterLink(), forwardTimeoutMs = FORWARD_TIMEOUT_MS, whoWaitMs = WHO_WAIT_MS } = {}) {
  let ioRef = null;
  /** key -> node id of a board that lives on another node (learned from home / here). */
  const homes = new Map();
  /** reqId -> { resolve, timer } of a forwarded request or a `who` question. */
  const pending = new Map();
  let seq = 0;
  let subscribed = false;
  const clustered = () => Boolean(link && link.enabled());
  const self = () => String(link?.nodeId || "");

  const publish = (msg) => {
    if (!clustered()) return;
    try {
      link.publish({ ...msg, from: self() });
    } catch {
      /* the board keeps working on this node */
    }
  };

  /** Members to tell about a board that is going away (best effort, no access check left). */
  function lastKnownMembers(session) {
    return session.lastMembers || store.viewerIds(session);
  }

  /* ---------------------------------------------------------- lifecycle (local) */

  function closeSession(io, session, reason) {
    if (!store.drop(session.key)) return false;
    emitToMembers(io, lastKnownMembers(session), "wb:closed", { key: session.key, reason });
    publish({ k: "gone", key: session.key });
    return true;
  }

  function endLocal(io, key, reason) {
    const session = store.get(key);
    if (!session) return false;
    return closeSession(io, session, reason);
  }

  function leftLocal(io, key, userId, { inCall = false } = {}) {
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

  function dropSocketLocal(io, socketId) {
    for (const { session, userId, empty } of store.dropSocket(socketId)) {
      const ops = M.closeOpenItems(session.board, userId);
      if (ops.length) emitToMembers(io, lastKnownMembers(session), "wb:ops", { key: session.key, by: userId, ops });
      if (empty) {
        // A reconnect within the grace keeps the board (wb:open / wb:ops add the viewer back).
        store.scheduleGrace(session, () => closeSession(io, session, "empty"));
      } else {
        emitToMembers(io, lastKnownMembers(session), "wb:viewers", { key: session.key, viewers: store.viewerIds(session) });
      }
    }
  }

  /** The call behind `key` ended (DM finished, group call ended, voice channel empty). */
  function endForKey(io, key, reason = "call_ended") {
    if (io) ioRef = io;
    const done = endLocal(io, key, reason);
    // The board may live on the other node.
    if (!done) publish({ k: "end", key, reason });
    return done;
  }

  /**
   * Someone stopped viewing: closed the board (wb:leave) or left the call (inCall false,
   * then they also stop receiving its events). An empty board closes.
   */
  function leftCall(io, key, userId, { inCall = false } = {}) {
    if (io) ioRef = io;
    if (store.get(key)) return leftLocal(io, key, userId, { inCall });
    publish({ k: "left", key, userId: String(userId), inCall: Boolean(inCall) });
    return false;
  }

  function sessionPayload(session, userId) {
    return {
      meta: store.meta(session),
      board: M.snapshot(session.board),
      hist: M.historyCounts(session.board, userId),
    };
  }

  /* ---------------------------------------------------------- events (run on the home node) */

  /** ctx = { myId, socketId, name }: the person, their socket (any node) and display name. */
  const resolve = async (io, ctx, raw) => {
    const scope = M.parseScope(raw);
    if (!scope) return { ok: false, code: "BAD_SCOPE" };
    const res = await resolveMembers(scope, ctx.myId);
    const key = M.scopeKey(scope, ctx.myId);
    if (!res.ok) {
      // The call is over but its board is still here (a missed hook): drop it now.
      if (res.gone) endLocal(io, key, "call_ended");
      return { ...res, key, scope };
    }
    const session = store.get(key);
    if (session) session.lastMembers = res.members;
    return { ok: true, key, scope, members: res.members, session };
  };

  const events = {
    async "wb:state"(io, ctx, { scope }) {
      const r = await resolve(io, ctx, scope);
      if (!r.ok) return { ok: false, code: r.code };
      if (!r.session) return { ok: true, open: false };
      return { ok: true, open: true, ...sessionPayload(r.session, ctx.myId) };
    },

    async "wb:open"(io, ctx, { scope }) {
      const r = await resolve(io, ctx, scope);
      if (!r.ok) return { ok: false, code: r.code };
      const opened = store.open(r.key, r.scope, { id: ctx.myId, name: ctx.name });
      if (opened.error) return { ok: false, code: opened.error };
      const { session, created } = opened;
      session.lastMembers = r.members;
      const isNew = store.addViewer(session, ctx.myId, ctx.socketId);
      if (created) {
        homes.delete(r.key);
        publish({ k: "home", key: r.key });
        emitToMembers(io, r.members, "wb:opened", { key: r.key, meta: store.meta(session) }, ctx.socketId);
      } else if (isNew) {
        emitToMembers(io, r.members, "wb:viewers", { key: r.key, viewers: store.viewerIds(session) }, ctx.socketId);
      }
      return { ok: true, created, ...sessionPayload(session, ctx.myId) };
    },

    async "wb:leave"(io, ctx, { scope }) {
      const parsed = M.parseScope(scope);
      if (!parsed) return { ok: false, code: "BAD_SCOPE" };
      const key = M.scopeKey(parsed, ctx.myId);
      const session = store.get(key);
      if (!session) return { ok: true, closed: true };
      leftLocal(io, key, ctx.myId, { inCall: true });
      return { ok: true, closed: !store.get(key) };
    },

    async "wb:ops"(io, ctx, { scope, ops }) {
      const r = await resolve(io, ctx, scope);
      if (!r.ok) return { ok: false, code: r.code };
      if (!r.session) return { ok: false, code: "NOT_OPEN" };
      const session = r.session;
      // Drawing on a board counts as viewing it (e.g. after a reconnect).
      if (!session.viewers.has(ctx.myId)) {
        store.addViewer(session, ctx.myId, ctx.socketId);
        emitToMembers(io, r.members, "wb:viewers", { key: r.key, viewers: store.viewerIds(session) }, ctx.socketId);
      } else {
        store.addViewer(session, ctx.myId, ctx.socketId);
      }
      const toOthers = [];
      const toAll = [];
      const z = {};
      const rejected = [];
      ops.forEach((op, i) => {
        if (!op) {
          rejected.push({ i, code: "BAD_OP" });
          return;
        }
        const res = M.applyOp(session.board, ctx.myId, op);
        if (!res.ok) {
          rejected.push({ i, id: op.id || null, code: res.code });
          return;
        }
        if (res.z != null) z[op.id] = res.z;
        if (res.echo) toAll.push(...res.out);
        else toOthers.push(...res.out);
      });
      if (toOthers.length) emitToMembers(io, r.members, "wb:ops", { key: r.key, by: ctx.myId, ops: toOthers }, ctx.socketId);
      if (toAll.length) emitToMembers(io, r.members, "wb:ops", { key: r.key, by: ctx.myId, ops: toAll });
      return { ok: true, z, hist: M.historyCounts(session.board, ctx.myId), rejected, applied: toAll };
    },
  };

  function cursorLocal(io, ctx, payload) {
    const scope = M.parseScope(payload.scope);
    if (!scope) return;
    const key = M.scopeKey(scope, ctx.myId);
    const session = store.get(key);
    // Cheap path: only viewers of an open board; members are the ones the last op resolved.
    if (!session || !session.viewers.has(ctx.myId) || !session.lastMembers?.includes(ctx.myId)) return;
    const hide = payload.x == null;
    const x = Number(payload.x);
    const y = Number(payload.y);
    if (!hide && (!Number.isFinite(x) || !Number.isFinite(y))) return;
    const out = hide
      ? { key, by: ctx.myId, x: null }
      : { key, by: ctx.myId, x: Math.round(Math.min(M.BOUNDS.maxX, Math.max(M.BOUNDS.minX, x))), y: Math.round(Math.min(M.BOUNDS.maxY, Math.max(M.BOUNDS.minY, y))) };
    if (!io) return;
    for (const uid of session.lastMembers) {
      if (uid === ctx.myId) continue;
      io.to(`user:${uid}`).volatile.emit("wb:cursor", out);
    }
  }

  /* ---------------------------------------------------------- cross-node routing */

  function waitFor(reqId, ms) {
    return new Promise((resolveWait) => {
      const timer = setTimeout(() => {
        pending.delete(reqId);
        resolveWait(undefined);
      }, ms);
      timer.unref?.();
      pending.set(reqId, { resolve: resolveWait, timer });
    });
  }

  function settle(reqId, value) {
    const p = pending.get(reqId);
    if (!p) return;
    pending.delete(reqId);
    clearTimeout(p.timer);
    p.resolve(value);
  }

  const nextId = () => `${self()}:${Date.now().toString(36)}:${(seq += 1)}`;

  /** Where the board `key` lives: this node (null), a known node, or the answer to `who`. */
  async function homeOf(key, { ask = true } = {}) {
    if (store.get(key)) return null;
    const known = homes.get(key);
    if (known && known !== self()) return known;
    if (!ask) return null;
    const reqId = nextId();
    publish({ k: "who", key, reqId });
    const node = await waitFor(reqId, whoWaitMs);
    if (node && node !== self()) {
      homes.set(key, node);
      return node;
    }
    return null;
  }

  async function forward(node, event, ctx, payload) {
    const reqId = nextId();
    publish({ k: "rpc", to: node, reqId, event, ctx, payload });
    return waitFor(reqId, forwardTimeoutMs);
  }

  /** Run `event` where its board lives; the ack comes back here either way. */
  async function route(io, event, ctx, payload) {
    if (!clustered()) return events[event](io, ctx, payload);
    const parsed = M.parseScope(payload.scope);
    if (!parsed) return events[event](io, ctx, payload);
    const key = M.scopeKey(parsed, ctx.myId);
    const node = await homeOf(key, { ask: event !== "wb:leave" });
    if (node) {
      const out = await forward(node, event, ctx, payload);
      if (out !== undefined) return out;
      // The home node did not answer: forget it, the board starts over here.
      if (homes.get(key) === node) homes.delete(key);
    }
    return events[event](io, ctx, payload);
  }

  async function onMessage(msg) {
    if (!msg || typeof msg !== "object" || msg.from === self()) return;
    const io = ioRef;
    switch (msg.k) {
      case "home":
        if (msg.key && msg.from) homes.set(String(msg.key), String(msg.from));
        return;
      case "gone":
        if (homes.get(msg.key) === msg.from) homes.delete(msg.key);
        return;
      case "who":
        if (store.get(msg.key)) publish({ k: "here", to: msg.from, key: msg.key, reqId: msg.reqId });
        return;
      case "here":
        if (msg.to === self()) settle(msg.reqId, String(msg.from));
        return;
      case "rpc": {
        if (msg.to !== self() || !events[msg.event] || !msg.ctx?.myId) return;
        let out;
        try {
          out = await events[msg.event](io, msg.ctx, msg.payload || {});
        } catch (err) {
          console.warn(`[whiteboard] remote ${msg.event} failed:`, err?.message || err);
          out = { ok: false, code: "WB_ERROR" };
        }
        publish({ k: "reply", to: msg.from, reqId: msg.reqId, out });
        return;
      }
      case "reply":
        if (msg.to === self()) settle(msg.reqId, msg.out);
        return;
      case "cursor":
        if (msg.to === self() && msg.ctx?.myId) cursorLocal(io, msg.ctx, msg.payload || {});
        return;
      case "drop":
        if (msg.socketId) dropSocketLocal(io, String(msg.socketId));
        return;
      case "end":
        endLocal(io, msg.key, msg.reason || "call_ended");
        return;
      case "left":
        leftLocal(io, msg.key, msg.userId, { inCall: Boolean(msg.inCall) });
        return;
      default:
    }
  }

  function ensureSubscribed() {
    if (subscribed || !link?.subscribe) return;
    subscribed = true;
    try {
      link.subscribe((msg) => {
        void onMessage(msg);
      });
    } catch {
      subscribed = false;
    }
  }

  /* ---------------------------------------------------------- socket handlers */

  function registerWhiteboardHandlers(io, socket) {
    ioRef = io;
    ensureSubscribed();
    const myId = socket.user?.id != null ? String(socket.user.id) : null;
    const msgBucket = bucket(60, 30);
    const pointBucket = bucket(6000, 2500);
    const cursorBucket = bucket(30, 20);
    const metaBucket = bucket(12, 2);
    const ctxOf = () => ({ myId, socketId: socket.id, name: displayNameOf(myId, socket.user?.display_name || socket.user?.username) });

    const handle = (event, limiter, check = null) => {
      socket.on(event, async (payload = {}, cb) => {
        const reply = (out) => {
          if (typeof cb === "function") cb(out);
        };
        if (!myId) return reply({ ok: false, code: "NO_ACCESS" });
        if (limiter && !take(limiter)) return reply({ ok: false, code: "RATE_LIMITED" });
        try {
          let body = payload || {};
          if (check) {
            const c = check(body);
            if (c.error) return reply(c.error);
            body = c.body;
          }
          reply(await route(io, event, ctxOf(), body));
        } catch (err) {
          console.warn(`[whiteboard] ${event} failed:`, err?.message || err);
          reply({ ok: false, code: "WB_ERROR" });
        }
      });
    };

    handle("wb:state", metaBucket);
    handle("wb:open", metaBucket);
    handle("wb:leave", metaBucket);
    // Size and point caps are checked on the node the socket is on, before any forwarding.
    handle("wb:ops", msgBucket, ({ scope, ops }) => {
      if (!Array.isArray(ops) || !ops.length || ops.length > M.LIMITS.opsPerMessage) return { error: { ok: false, code: "BAD_OPS" } };
      let size = 0;
      try {
        size = JSON.stringify(ops).length;
      } catch {
        return { error: { ok: false, code: "BAD_OPS" } };
      }
      if (size > M.LIMITS.messageBytes) return { error: { ok: false, code: "TOO_LARGE" } };
      const clean = ops.map(M.sanitizeOp);
      const points = clean.reduce((s, op) => s + (op?.pts ? op.pts.length / 3 : 0), 0);
      if (points && !take(pointBucket, points)) return { error: { ok: false, code: "RATE_LIMITED" } };
      return { body: { scope, ops: clean } };
    });

    socket.on("wb:cursor", async (payload = {}) => {
      if (!myId || !take(cursorBucket)) return;
      const ctx = { myId, socketId: socket.id };
      if (!clustered()) return cursorLocal(io, ctx, payload);
      const scope = M.parseScope(payload.scope);
      if (!scope) return;
      const key = M.scopeKey(scope, myId);
      if (store.get(key)) return cursorLocal(io, ctx, payload);
      const node = homes.get(key);
      // Volatile: no `who` question for a cursor; it follows once an op found the home.
      if (node && node !== self()) publish({ k: "cursor", to: node, ctx, payload: { scope: payload.scope, x: payload.x, y: payload.y } });
    });

    socket.on("disconnect", () => {
      dropSocketLocal(io, socket.id);
      // A board on another node may count this socket as a viewer.
      if (clustered() && homes.size) publish({ k: "drop", socketId: socket.id });
    });
  }

  return {
    registerWhiteboardHandlers,
    endForKey,
    leftCall,
    /** Tests / Operasyon: boards known to live on other nodes. */
    remoteHomes: () => new Map(homes),
    _onMessage: onMessage,
  };
}

/* Hooks for the call lifecycles (lazy-required from handlers / groupCallLifecycle / serverVoice). */
function dmKey(a, b) {
  return M.scopeKey({ kind: "dm", peerId: String(b) }, String(a));
}

const node = createWhiteboardNode();

module.exports = {
  registerWhiteboardHandlers: node.registerWhiteboardHandlers,
  resolveMembers,
  endForKey: node.endForKey,
  leftCall: node.leftCall,
  dmKey,
  groupKey: (groupId) => `group:${groupId}`,
  serverKey: (channelId) => `server:${String(channelId).toLowerCase()}`,
  createWhiteboardNode,
  WB_CHANNEL,
};
