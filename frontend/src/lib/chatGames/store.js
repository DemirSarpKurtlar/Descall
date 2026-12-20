/**
 * Chat games client store: one copy of every game the app has seen, by game id and by card
 * message id. Cards (components/chat/games) and chat list lines read it; the socket event
 * `chatgame:update` and REST answers write it. A newer server version always wins; an equal
 * version keeps the viewer's own quiz pick (the broadcast view never carries it).
 * Fetches are batched (one request for every card of a chat page). Nothing polls: the clock
 * on a card is local, the server settles timeouts itself.
 */
import { parseToken, previewOf } from "./model.js";

const games = new Map();
const byMessage = new Map();
const subs = new Map();
const versionSubs = new Set();
let version = 0;
let meId = null;
let readyState = null; // null unknown, true, false
let readyPromise = null;
const readySubs = new Set();
const pendingMessages = new Set();
const pendingIds = new Set();
const requested = new Set();
// Loads that failed (offline, 5xx, breaker): retried with backoff and on every reconnect,
// so a card never stays a skeleton for the rest of the session.
const failedMessages = new Set();
const failedIds = new Set();
const RETRY_DELAYS_MS = [3000, 10000, 30000, 60000];
let retryDelays = RETRY_DELAYS_MS;
let retryAttempt = 0;
let retryTimer = 0;
let flushTimer = 0;
let apiOverride = null;
const api = {
  call: async (name, ...args) => {
    if (apiOverride) return apiOverride[name](...args);
    const m = await import("../../api/chatGames.js");
    return m[name](...args);
  },
};

function emit(key) {
  const set = subs.get(key);
  if (set) for (const fn of [...set]) fn();
}

function bump() {
  version += 1;
  for (const fn of [...versionSubs]) fn();
}

/**
 * The viewer's own pick of the open quiz question: the broadcast view never carries it, so a
 * newer version (another player answered) must not drop it. Kept only for the same question
 * and while the newer view still lists the viewer among those who answered.
 */
function keepQuizPick(prev, next) {
  if (next.kind !== "quiz" || !prev.game || !next.game) return next;
  if (next.game.mine != null || prev.game.mine == null || prev.game.index !== next.game.index) return next;
  const answered = Array.isArray(next.game.answered) ? next.game.answered.map(String) : null;
  if (meId && answered && !answered.includes(meId)) return next;
  return { ...next, game: { ...next.game, mine: prev.game.mine } };
}

function merge(prev, next) {
  if (!prev) return next;
  const pv = Number(prev.version) || 0;
  const nv = Number(next.version) || 0;
  if (nv < pv) return prev;
  let out = keepQuizPick(prev, next);
  if (nv === pv && !out.people && prev.people) out = { ...out, people: prev.people };
  return out;
}

/** Keeps a game view from the server (REST answer or socket event). */
export function putGame(game) {
  if (!game || !game.id) return null;
  const prev = games.get(game.id);
  const merged = merge(prev, game);
  if (merged === prev) return prev;
  games.set(game.id, merged);
  if (merged.messageId) byMessage.set(String(merged.messageId), merged.id);
  emit(`g:${merged.id}`);
  if (merged.messageId) emit(`m:${merged.messageId}`);
  bump();
  return merged;
}

export function getGame(id) {
  return id ? games.get(id) || null : null;
}

export function getGameByMessage(messageId) {
  const id = byMessage.get(String(messageId));
  return id ? games.get(id) || null : null;
}

/** The newest open game of a DM pair (header chip shows that game's series), else null. */
export function openDmGameWith(peerId) {
  const peer = String(peerId || "");
  let best = null;
  for (const g of games.values()) {
    if (g.scope !== "dm" || g.phase === "ended") continue;
    const ids = [...(g.players || []), ...(g.invited || []), g.creatorId].map(String);
    if (!ids.includes(peer)) continue;
    if (!best || (Number(g.createdAt) || 0) > (Number(best.createdAt) || 0)) best = g;
  }
  return best;
}

export function subscribeGame(key, fn) {
  if (!subs.has(key)) subs.set(key, new Set());
  subs.get(key).add(fn);
  return () => {
    const set = subs.get(key);
    if (!set) return;
    set.delete(fn);
    if (!set.size) subs.delete(key);
  };
}

export function subscribeGamesVersion(fn) {
  versionSubs.add(fn);
  return () => versionSubs.delete(fn);
}

export function gamesVersion() {
  return version;
}

function scheduleFlush() {
  if (flushTimer) return;
  flushTimer = setTimeout(flush, 40);
}

async function flush() {
  flushTimer = 0;
  const msgIds = [...pendingMessages];
  const ids = [...pendingIds];
  pendingMessages.clear();
  pendingIds.clear();
  const jobs = [];
  for (let i = 0; i < msgIds.length; i += 100) jobs.push({ kind: "m", ids: msgIds.slice(i, i + 100), run: api.call("getGamesByMessages", msgIds.slice(i, i + 100)) });
  for (let i = 0; i < ids.length; i += 100) jobs.push({ kind: "g", ids: ids.slice(i, i + 100), run: api.call("getGamesByIds", ids.slice(i, i + 100)) });
  const out = await Promise.allSettled(jobs.map((j) => Promise.resolve(j.run)));
  let failed = false;
  out.forEach((r, i) => {
    const job = jobs[i];
    if (r.status !== "fulfilled" || !r.value || !Array.isArray(r.value.games)) {
      failed = true;
      for (const id of job.ids) (job.kind === "m" ? failedMessages : failedIds).add(id);
      return;
    }
    if (r.value.ready === false) setReady(false);
    for (const g of r.value.games) putGame(g);
  });
  if (failed) scheduleRetry();
  else retryAttempt = 0;
}

/** Puts the failed loads back in the queue (backoff timer or a socket reconnect). */
function retryFailed() {
  clearRetryTimer(retryTimer);
  retryTimer = 0;
  let any = false;
  for (const id of failedMessages) {
    if (!getGameByMessage(id)) {
      pendingMessages.add(id);
      any = true;
    }
  }
  for (const id of failedIds) {
    if (!games.has(id)) {
      pendingIds.add(id);
      any = true;
    }
  }
  failedMessages.clear();
  failedIds.clear();
  if (any) scheduleFlush();
}

function scheduleRetry() {
  if (retryTimer) return;
  const delay = retryDelays[Math.min(retryAttempt, retryDelays.length - 1)];
  retryAttempt += 1;
  retryTimer = setTimeout(retryFailed, delay);
}

function clearRetryTimer(id) {
  if (id) clearTimeout(id);
}

export function __setRetryDelaysForTests(list) {
  retryDelays = Array.isArray(list) && list.length ? list : RETRY_DELAYS_MS;
  retryAttempt = 0;
}

/** Loads the card of a message once (batched). */
export function ensureByMessage(messageId) {
  const key = `m:${messageId}`;
  if (!messageId || getGameByMessage(messageId) || requested.has(key)) return;
  requested.add(key);
  pendingMessages.add(String(messageId));
  scheduleFlush();
}

/** Loads a game by id once (batched; chat list previews). */
export function ensureById(gameId, { force = false } = {}) {
  const key = `g:${gameId}`;
  if (!gameId || (!force && (games.has(gameId) || requested.has(key)))) return;
  requested.add(key);
  pendingIds.add(String(gameId));
  scheduleFlush();
}

function setReady(v) {
  if (readyState === v) return;
  readyState = v;
  for (const fn of [...readySubs]) fn();
}

/** Is the feature live (migration applied)? Loads /status once per session. */
export function loadReady() {
  if (readyState !== null) return Promise.resolve(readyState);
  if (!readyPromise) {
    readyPromise = api
      .call("getChatGamesStatus")
      .then((r) => setReady(Boolean(r?.ready)))
      .catch(() => {
        readyPromise = null;
      })
      .then(() => readyState);
  }
  return readyPromise;
}

export function gamesReady() {
  return readyState;
}

export function subscribeReady(fn) {
  readySubs.add(fn);
  return () => readySubs.delete(fn);
}

export function setChatGamesMe(id) {
  meId = id ? String(id) : null;
}

export function chatGamesMe() {
  return meId;
}

let boundSocket = null;
let offSocket = null;

/** Live updates; on reconnect the open games refresh (a missed update never sticks). */
export function bindChatGameSocket(socket, me) {
  if (me?.id) setChatGamesMe(me.id);
  if (!socket || socket === boundSocket) return;
  offSocket?.();
  boundSocket = socket;
  const onUpdate = (payload) => {
    if (payload?.game) putGame(payload.game);
  };
  const onConnect = () => {
    for (const g of games.values()) if (g.phase !== "ended") ensureById(g.id, { force: true });
    retryAttempt = 0;
    retryFailed();
  };
  socket.on("chatgame:update", onUpdate);
  socket.on("connect", onConnect);
  offSocket = () => {
    socket.off("chatgame:update", onUpdate);
    socket.off("connect", onConnect);
  };
}

/**
 * The chat list line for a card token ("XOX · sıra sende"); the game loads on first sight.
 * Returns null for text that is not a game token.
 */
export function gamePreviewText(text, t) {
  const tok = parseToken(text);
  if (!tok) return null;
  const game = games.get(tok.gameId);
  const kindName = t(`cgm.kind.${tok.kind}`);
  if (!game) {
    ensureById(tok.gameId);
    return kindName;
  }
  const p = previewOf(game, meId);
  if (!p) return kindName;
  return t(p.key, { ...p.vars, game: kindName });
}

export function __resetChatGamesStore(over = null) {
  games.clear();
  byMessage.clear();
  subs.clear();
  versionSubs.clear();
  readySubs.clear();
  requested.clear();
  pendingMessages.clear();
  pendingIds.clear();
  failedMessages.clear();
  failedIds.clear();
  clearTimeout(flushTimer);
  flushTimer = 0;
  clearTimeout(retryTimer);
  retryTimer = 0;
  retryAttempt = 0;
  retryDelays = RETRY_DELAYS_MS;
  version = 0;
  readyState = null;
  readyPromise = null;
  meId = null;
  boundSocket = null;
  offSocket = null;
  apiOverride = over || null;
}
