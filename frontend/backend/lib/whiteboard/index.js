"use strict";

/**
 * Ortak beyaz tahta: the live boards of this node, in memory only (draft A: a board is
 * a live session, never stored). One board per call: `dm:<a>|<b>`, `group:<id>`,
 * `server:<channelId>` (model.scopeKey). A board is dropped when the last viewer closes
 * it, when its call ends, or VIEWER_GRACE_MS after the last viewer's socket went away.
 *
 * Membership and fan-out live in socket/whiteboardHandlers.js; this module only keeps
 * the sessions and their viewers.
 */

const M = require("./model");

const MAX_BOARDS = 400;

function viewerGraceMs() {
  const v = Number(process.env.WB_VIEWER_GRACE_MS);
  return Number.isFinite(v) && v >= 0 ? v : 30_000;
}

/**
 * One node's boards. The module exports the default store; tests (and a second node in the
 * cross-node test) make their own with createStore().
 */
function createStore() {
  /** key -> session */
  const sessions = new Map();

  function createSession(key, scope, starter) {
    return {
      key,
      kind: scope.kind,
      serverId: scope.kind === "server" ? scope.serverId : null,
      board: M.createBoard(),
      startedBy: { id: String(starter.id), name: starter.name || "" },
      startedAt: Date.now(),
      viewers: new Map(), // userId -> Set(socketId)
      graceTimer: null,
    };
  }

  function get(key) {
    return sessions.get(key) || null;
  }

  /** Existing session or a new one. Returns { session, created } or { error: "TOO_MANY" }. */
  function open(key, scope, starter) {
    const hit = sessions.get(key);
    if (hit) return { session: hit, created: false };
    if (sessions.size >= MAX_BOARDS) return { error: "TOO_MANY" };
    const session = createSession(key, scope, starter);
    sessions.set(key, session);
    return { session, created: true };
  }

  function viewerIds(session) {
    return [...session.viewers.keys()];
  }

  function addViewer(session, userId, socketId) {
    const uid = String(userId);
    let set = session.viewers.get(uid);
    const isNew = !set;
    if (!set) {
      set = new Set();
      session.viewers.set(uid, set);
    }
    if (socketId) set.add(String(socketId));
    if (session.graceTimer) {
      clearTimeout(session.graceTimer);
      session.graceTimer = null;
    }
    return isNew;
  }

  /** Remove a person from the viewers (all their sockets). Returns true when they were one. */
  function removeViewer(session, userId) {
    const uid = String(userId);
    if (!session.viewers.has(uid)) return false;
    session.viewers.delete(uid);
    return true;
  }

  /**
   * A socket went away: remove it from every board it viewed. Returns the sessions whose
   * viewer list changed as [{ session, userId, empty }] (empty = nobody left watching).
   */
  function dropSocket(socketId) {
    const sid = String(socketId);
    const changed = [];
    for (const session of sessions.values()) {
      for (const [uid, set] of session.viewers) {
        if (!set.delete(sid)) continue;
        if (set.size === 0) {
          session.viewers.delete(uid);
          changed.push({ session, userId: uid, empty: session.viewers.size === 0 });
        }
      }
    }
    return changed;
  }

  /** Run `fn` after the grace unless someone opens the board again. */
  function scheduleGrace(session, fn) {
    if (session.graceTimer) clearTimeout(session.graceTimer);
    session.graceTimer = setTimeout(() => {
      session.graceTimer = null;
      if (sessions.get(session.key) === session && session.viewers.size === 0) fn();
    }, viewerGraceMs());
    session.graceTimer.unref?.();
  }

  function drop(key) {
    const session = sessions.get(key);
    if (!session) return null;
    if (session.graceTimer) clearTimeout(session.graceTimer);
    sessions.delete(key);
    return session;
  }

  function meta(session) {
    return {
      key: session.key,
      startedBy: session.startedBy,
      startedAt: new Date(session.startedAt).toISOString(),
      viewers: viewerIds(session),
    };
  }

  function _resetForTests() {
    for (const s of sessions.values()) if (s.graceTimer) clearTimeout(s.graceTimer);
    sessions.clear();
  }

  function stats() {
    let points = 0;
    for (const s of sessions.values()) points += s.board.points;
    return { boards: sessions.size, points };
  }

  return {
    MAX_BOARDS,
    get,
    open,
    addViewer,
    removeViewer,
    dropSocket,
    scheduleGrace,
    drop,
    meta,
    viewerIds,
    stats,
    keys: () => [...sessions.keys()],
    _resetForTests,
  };
}

const defaultStore = createStore();

module.exports = { ...defaultStore, createStore };
