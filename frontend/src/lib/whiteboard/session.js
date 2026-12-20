/**
 * Ortak beyaz tahta: the client side of one live board (the call this device is in).
 *
 *   attachWhiteboardSocket(socket, meId)  App.jsx, on every new socket
 *   useWhiteboardScope(scope, { active })  the call screen registers its call
 *   useWhiteboard()                        snapshot for React (useSyncExternalStore)
 *   openBoard() / leaveBoard()             show / close the board on this device
 *   localOp(op)                            apply one of our ops now and queue it (40 ms batches)
 *   sendCursor(x, y)                       world coords, throttled; null hides it
 *
 * Server events are accepted only for the registered call's key. A socket reconnect
 * while the board is open re-opens it and replaces the board with the server snapshot.
 */
import { useEffect, useSyncExternalStore } from "react";
import { applyRemote, createClientBoard, mergeOps, parseScope, scopeKey } from "./model.js";

const FLUSH_MS = 40;
const CURSOR_MS = 50;
const CURSOR_STALE_MS = 6000;

let socket = null;
let meId = null;
const listeners = new Set();

const state = {
  key: "",
  scope: null,
  open: false, // a board exists for this call (someone opened it)
  viewing: false, // this device shows it
  meta: null, // { key, startedBy: { id, name }, startedAt, viewers: [] }
  board: createClientBoard(),
  version: 0,
  cursors: new Map(), // userId -> { x, y, at }
  hist: { u: 0, r: 0 },
  error: "",
  invite: null, // { key, by } while someone else just opened it
};
let snap = makeSnap();
const queue = [];
let flushTimer = null;
let cursorTimer = null;
let cursorPending = null;
let lastCursorAt = 0;
let staleTimer = null;
const inviteHandlers = new Set();

function makeSnap() {
  return {
    key: state.key,
    scope: state.scope,
    open: state.open,
    viewing: state.viewing,
    meta: state.meta,
    board: state.board,
    version: state.version,
    cursors: state.cursors,
    hist: state.hist,
    error: state.error,
    invite: state.invite,
  };
}

function publish() {
  snap = makeSnap();
  for (const fn of listeners) fn();
}

function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getWhiteboardSnapshot() {
  return snap;
}

export function useWhiteboard() {
  return useSyncExternalStore(subscribe, getWhiteboardSnapshot, getWhiteboardSnapshot);
}

/** "Ayşe tahta açtı · Katıl": the app shows a toast; handlers get { key, meta }. */
export function onWhiteboardInvite(fn) {
  inviteHandlers.add(fn);
  return () => inviteHandlers.delete(fn);
}

function resetBoard() {
  state.board = createClientBoard();
  state.version += 1;
  state.cursors = new Map();
  state.hist = { u: 0, r: 0 };
  queue.length = 0;
}

function emitAck(event, payload) {
  return new Promise((resolve) => {
    if (!socket?.connected) {
      resolve({ ok: false, code: "OFFLINE" });
      return;
    }
    let done = false;
    const timer = setTimeout(() => {
      if (!done) {
        done = true;
        resolve({ ok: false, code: "TIMEOUT" });
      }
    }, 8000);
    socket.emit(event, payload, (res) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(res || { ok: false });
    });
  });
}

function applySession(res) {
  state.meta = res.meta || null;
  state.open = true;
  state.board = createClientBoard(res.board);
  state.version += 1;
  if (res.hist) state.hist = res.hist;
}

/** Ask the server whether this call has a board (no join). */
async function probe() {
  if (!state.scope) return;
  const key = state.key;
  const res = await emitAck("wb:state", { scope: state.scope });
  if (key !== state.key || !res?.ok) return;
  if (res.open) {
    state.open = true;
    state.meta = res.meta || null;
    if (state.viewing) applySession(res);
  } else if (!state.viewing) {
    state.open = false;
    state.meta = null;
  }
  publish();
}

/** Register the call this device is in; null when no call. */
export function setWhiteboardScope(raw) {
  const scope = parseScope(raw);
  const key = scope && meId ? scopeKey(scope, meId) : "";
  if (key === state.key) {
    state.scope = scope;
    return;
  }
  if (state.viewing && state.scope) socket?.emit?.("wb:leave", { scope: state.scope }, () => {});
  state.key = key;
  state.scope = scope;
  state.open = false;
  state.viewing = false;
  state.meta = null;
  state.invite = null;
  state.error = "";
  resetBoard();
  publish();
  if (scope) void probe();
}

export function useWhiteboardScope(scope, { active = true } = {}) {
  const raw = active && scope ? JSON.stringify(scope) : "";
  useEffect(() => {
    setWhiteboardScope(raw ? JSON.parse(raw) : null);
    const mineKey = state.key;
    return () => {
      if (mineKey && state.key === mineKey) setWhiteboardScope(null);
    };
  }, [raw]);
}

export async function openBoard() {
  if (!state.scope) return { ok: false, code: "NO_CALL" };
  const key = state.key;
  state.viewing = true;
  state.invite = null;
  state.error = "";
  publish();
  const res = await emitAck("wb:open", { scope: state.scope });
  if (key !== state.key) return res;
  if (!res?.ok) {
    state.viewing = false;
    state.error = res?.code || "WB_ERROR";
    publish();
    return res;
  }
  applySession(res);
  publish();
  return res;
}

/** Close the board on this device (the last viewer's close ends it for everyone). */
export async function leaveBoard() {
  if (!state.scope) return { ok: true };
  flush();
  const scope = state.scope;
  state.viewing = false;
  publish();
  const res = await emitAck("wb:leave", { scope });
  if (res?.closed && scope === state.scope) {
    state.open = false;
    state.meta = null;
    resetBoard();
    publish();
  }
  return res;
}

export function amLastViewer() {
  const viewers = state.meta?.viewers || [];
  return viewers.length <= 1;
}

function flush() {
  clearTimeout(flushTimer);
  flushTimer = null;
  if (!queue.length || !state.scope || !socket) {
    queue.length = 0;
    return;
  }
  const batch = mergeOps(queue.splice(0, queue.length));
  const key = state.key;
  // Keep each message under the server's op cap.
  for (let i = 0; i < batch.length; i += 24) {
    const ops = batch.slice(i, i + 24);
    void emitAck("wb:ops", { scope: state.scope, ops }).then((res) => {
      if (key !== state.key) return;
      if (!res?.ok) {
        if (res?.code === "NOT_OPEN" || res?.code === "NOT_IN_CALL") void probe();
        return;
      }
      let changed = false;
      for (const [id, z] of Object.entries(res.z || {})) {
        const item = state.board.items.get(id);
        if (item) {
          item.z = z;
          delete item.local;
          changed = true;
        }
      }
      for (const rej of res.rejected || []) {
        if (rej.id && state.board.items.get(rej.id)?.local) {
          state.board.items.delete(rej.id);
          changed = true;
        }
      }
      if (res.hist) state.hist = res.hist;
      if (changed) state.version += 1;
      publish();
    });
  }
}

function scheduleFlush() {
  if (!flushTimer) flushTimer = setTimeout(flush, FLUSH_MS);
}

let localSeq = 0;
export function newItemId() {
  localSeq += 1;
  const rand = Math.random().toString(36).slice(2, 8);
  return `${String(meId || "u").replace(/[^A-Za-z0-9]/g, "").slice(-6)}-${Date.now().toString(36)}${localSeq.toString(36)}${rand}`.slice(0, 40);
}

/**
 * One of our ops: applied to the board at once (optimistic), then sent. undo / redo
 * wait for the server (it decides what comes back).
 */
export function localOp(op) {
  if (!state.viewing || !op) return;
  if (op.t === "begin") {
    const item = { id: op.id, by: String(meId), z: state.board.seq + 1e6, tool: op.tool, color: op.color, w: op.w, pts: op.pts.slice(), open: true, local: true };
    if (op.text != null) item.text = op.text;
    state.board.items.set(item.id, item);
  } else if (op.t === "add" || op.t === "set" || op.t === "end") {
    applyRemote(state.board, op);
  } else if (op.t === "erase") {
    applyRemote(state.board, { t: "remove", ids: op.ids });
  } else if (op.t === "clear") {
    applyRemote(state.board, { t: "remove", ids: [...state.board.items.keys()] });
  }
  state.version += 1;
  queue.push(op);
  if (op.t === "undo" || op.t === "redo" || op.t === "end" || op.t === "clear" || op.t === "erase") flush();
  else scheduleFlush();
  publish();
}

/** Repaint without a publish (pointer moves inside one stroke). */
export function bumpVersion() {
  state.version += 1;
  publish();
}

export function sendCursor(x, y) {
  if (!state.viewing || !socket?.connected) return;
  cursorPending = x == null ? { x: null } : { x, y };
  const now = Date.now();
  const wait = Math.max(0, CURSOR_MS - (now - lastCursorAt));
  if (cursorTimer) return;
  cursorTimer = setTimeout(() => {
    cursorTimer = null;
    lastCursorAt = Date.now();
    if (cursorPending && state.scope && socket) (socket.volatile || socket).emit("wb:cursor", { scope: state.scope, ...cursorPending });
    cursorPending = null;
  }, wait);
}

function scheduleStaleSweep() {
  if (staleTimer || !state.cursors.size) return;
  staleTimer = setTimeout(() => {
    staleTimer = null;
    const now = Date.now();
    let changed = false;
    for (const [uid, c] of state.cursors) {
      if (now - c.at > CURSOR_STALE_MS) {
        state.cursors.delete(uid);
        changed = true;
      }
    }
    if (changed) {
      state.cursors = new Map(state.cursors);
      publish();
    }
    scheduleStaleSweep();
  }, CURSOR_STALE_MS);
}

/** Wire one socket (App.jsx). Returns the cleanup. */
export function attachWhiteboardSocket(next, myId) {
  socket = next;
  meId = myId != null ? String(myId) : null;
  if (!next?.on) return () => {};
  const mine = (p) => p && p.key && p.key === state.key;
  const onOpened = (p = {}) => {
    if (!mine(p)) return;
    state.open = true;
    state.meta = p.meta || state.meta;
    if (!state.viewing) {
      state.invite = { key: p.key, by: p.meta?.startedBy || null };
      for (const fn of inviteHandlers) fn({ key: p.key, meta: p.meta });
    }
    publish();
  };
  const onOps = (p = {}) => {
    if (!mine(p) || !state.viewing) return;
    let changed = false;
    for (const op of p.ops || []) changed = applyRemote(state.board, op) || changed;
    if (p.by && String(p.by) !== String(meId) && state.cursors.has(String(p.by))) {
      state.cursors.get(String(p.by)).at = Date.now();
    }
    if (changed) {
      state.version += 1;
      publish();
    }
  };
  const onCursor = (p = {}) => {
    if (!mine(p) || !state.viewing || !p.by) return;
    const next = new Map(state.cursors);
    if (p.x == null) next.delete(String(p.by));
    else next.set(String(p.by), { x: p.x, y: p.y, at: Date.now() });
    state.cursors = next;
    publish();
    scheduleStaleSweep();
  };
  const onViewers = (p = {}) => {
    if (!mine(p)) return;
    state.meta = { ...(state.meta || {}), viewers: p.viewers || [] };
    const keep = new Set((p.viewers || []).map(String));
    if ([...state.cursors.keys()].some((id) => !keep.has(id))) state.cursors = new Map([...state.cursors].filter(([id]) => keep.has(id)));
    publish();
  };
  const onClosed = (p = {}) => {
    if (!mine(p)) return;
    state.open = false;
    state.viewing = false;
    state.meta = null;
    state.invite = null;
    resetBoard();
    publish();
  };
  const onConnect = () => {
    if (!state.scope) return;
    if (state.viewing) void openBoard();
    else void probe();
  };
  next.on("wb:opened", onOpened);
  next.on("wb:ops", onOps);
  next.on("wb:cursor", onCursor);
  next.on("wb:viewers", onViewers);
  next.on("wb:closed", onClosed);
  next.on("connect", onConnect);
  return () => {
    next.off?.("wb:opened", onOpened);
    next.off?.("wb:ops", onOps);
    next.off?.("wb:cursor", onCursor);
    next.off?.("wb:viewers", onViewers);
    next.off?.("wb:closed", onClosed);
    next.off?.("connect", onConnect);
    if (socket === next) socket = null;
  };
}

export function whiteboardSocket() {
  return socket;
}

export function whiteboardMeId() {
  return meId;
}

/** Tests only. */
export function _resetWhiteboardForTests() {
  setWhiteboardScope(null);
  socket = null;
  meId = null;
  inviteHandlers.clear();
}
