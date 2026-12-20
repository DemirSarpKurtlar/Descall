"use strict";

/**
 * Chat games service (Sohbet içi mini oyunlar, draft A "Sohbet kartı"). Routes in
 * routes/chatGames.js call it; the sweeper (./sweeper.js) settles games whose timer ran out.
 *
 * Flow: start = access check (./access.js) -> chat_games row (state from ./model.js) -> card
 * message (./messages.js) -> `chatgame:update` to the chat -> invite push (./notify.js).
 * Every change runs M.apply / M.tick on the stored state and writes it back with a
 * compare-and-set on `version` (store.casUpdate), so any node can serve any move; the loser of a
 * race re-reads once and re-applies (an out-of-turn move then fails NOT_YOUR_TURN, silently on
 * the client). Reads tick lazily too, so a card is never shown past its own deadline.
 *
 * Live update: `chatgame:update { game }` to user:<lo> + user:<hi> (DM), group:<id> (group) or
 * the VIEW-checked server-channel:<channelId> room (server). The broadcast view never carries
 * a hidden quiz answer or another player's pick (M.view without a viewer).
 * Points only: winner +3, draw +1 (chat_game_scores). No credits, DesCoin, stakes or prizes.
 */

const crypto = require("crypto");
const M = require("./model");
const C = require("./engines/common");
const store = require("./store");
const access = require("./access");
const messages = require("./messages");
const notify = require("./notify");
const dictionary = require("./dictionary");

const START_LIMIT = { max: 12, windowMs: 60000 };
const ACT_LIMIT = { max: 120, windowMs: 60000 };
const SCORE_TTL_MS = 30000;
const startHits = new Map();
const actHits = new Map();
const scoreCache = new Map();
let deadlineListener = null;

function err(status, code) {
  return access.accessError(status, code);
}

function limited(map, userId, { max, windowMs }, now = Date.now()) {
  const key = String(userId);
  const list = (map.get(key) || []).filter((t) => now - t < windowMs);
  if (list.length >= max) {
    map.set(key, list);
    return true;
  }
  list.push(now);
  map.set(key, list);
  if (map.size > 20000) map.delete(map.keys().next().value);
  return false;
}

function ctxFor(now = Date.now()) {
  return { now, rng: C.cryptoRng, dict: (lang) => dictionary.load(lang) };
}

function iso(ms) {
  return ms == null ? null : new Date(ms).toISOString();
}

function roomsOf(row) {
  if (row.scope === "dm") return [`user:${row.dm_user_lo}`, `user:${row.dm_user_hi}`];
  if (row.scope === "group") return [`group:${row.group_id}`];
  return [`server-channel:${row.channel_id}`];
}

async function peopleOf(ids) {
  const out = {};
  const missing = [];
  const { getCachedPublicUser } = require("../userProfile");
  for (const id of ids) {
    const u = getCachedPublicUser(id);
    if (u && u.username) out[id] = { id, username: u.username || null, displayName: u.displayName || null, avatarUrl: u.avatarUrl || null };
    else missing.push(id);
  }
  if (missing.length) {
    try {
      const { data } = await require("../../db/supabase").from("users").select("id, username, display_name, avatar_url").in("id", missing);
      for (const u of data || []) out[u.id] = { id: u.id, username: u.username || null, displayName: u.display_name || null, avatarUrl: u.avatar_url || null };
    } catch {
      /* names are best effort */
    }
  }
  return out;
}

async function pairScore(state) {
  const pair = M.pairOf(state);
  if (!pair) return null;
  const key = `${pair[0]}:${pair[1]}:${state.kind}`;
  const hit = scoreCache.get(key);
  if (hit && Date.now() - hit.at < SCORE_TTL_MS) return hit.v;
  let rows = [];
  try {
    rows = await store.getScores(pair[0], pair[1]);
  } catch {
    return null;
  }
  const r = rows.find((x) => x.kind === state.kind);
  const v = { kind: state.kind, wins: { [pair[0]]: Number(r?.lo_wins) || 0, [pair[1]]: Number(r?.hi_wins) || 0 }, draws: Number(r?.draws) || 0 };
  scoreCache.set(key, { at: Date.now(), v });
  if (scoreCache.size > 5000) scoreCache.delete(scoreCache.keys().next().value);
  return v;
}

/** The game as clients get it (viewerId adds the viewer's own quiz pick). */
async function present(row, viewerId = null, { people = null, score } = {}) {
  const state = row.state;
  const ids = [...new Set([state.creatorId, ...(state.players || []), ...(state.invited || [])].filter(Boolean))];
  return {
    id: row.id,
    messageId: row.message_id || null,
    version: row.version,
    serverId: row.server_id || null,
    channelId: row.channel_id || null,
    groupId: row.group_id || null,
    ...M.view(state, viewerId),
    people: people || (await peopleOf(ids)),
    score: score === undefined ? await pairScore(state) : score,
  };
}

async function emitUpdate(io, row) {
  if (!io) return;
  try {
    const game = await present(row);
    let target = io;
    for (const room of roomsOf(row)) target = target.to(room);
    target.emit("chatgame:update", { game });
  } catch (e) {
    console.warn("[chatGames] emit failed:", e?.message || e);
  }
}

function patchOf(state) {
  const d = M.deadline(state);
  const patch = { state, status: state.phase, deadline_at: iso(d) };
  if (state.phase === "ended") {
    patch.ended_at = iso(state.endedAt || Date.now());
    const pair = M.pairOf(state);
    if (pair && M.scoreDelta(state)) {
      patch.pair_lo = pair[0];
      patch.pair_hi = pair[1];
    }
  }
  return patch;
}

async function recordScore(state) {
  const delta = M.scoreDelta(state);
  if (!delta) return;
  try {
    await store.bumpScore(delta.lo, delta.hi, delta.kind, (row) => M.addScore(row, delta));
    scoreCache.delete(`${delta.lo}:${delta.hi}:${delta.kind}`);
  } catch (e) {
    console.warn("[chatGames] score update failed:", e?.message || e);
  }
}

function noteDeadline(state) {
  const d = M.deadline(state);
  if (d != null && deadlineListener) {
    try {
      deadlineListener(d);
    } catch {
      /* sweeper hint only */
    }
  }
}

/** After a stored change: score, live update, turn push, sweeper hint. */
async function afterChange(io, before, after, actorId) {
  if (before.state.phase !== "ended" && after.state.phase === "ended") await recordScore(after.state);
  noteDeadline(after.state);
  await emitUpdate(io, after);
  const turn = M.turnOf(after.state);
  const beforeTurn = M.turnOf(before.state);
  if (turn && before.state.phase === "active" && turn !== beforeTurn && actorId && actorId !== turn) {
    const people = await peopleOf([actorId]);
    const p = people[actorId] || {};
    void notify.notifyTurn(io, after, turn, { id: actorId, name: p.displayName || p.username || null, avatar: p.avatarUrl || null });
  }
}

/** Applies the clock (expiry, timeouts) to a row and stores it when something changed. */
async function tickRow(io, row, now = Date.now()) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const r = M.tick(row.state, ctxFor(now));
    if (r.state === row.state) return row;
    const next = await store.casUpdate(row.id, row.version, patchOf(r.state));
    if (next) {
      await afterChange(io, row, next, null);
      return next;
    }
    row = await store.getGame(row.id);
    if (!row) return null;
  }
  return row;
}

async function status() {
  return { ready: await store.probe() };
}

/** Platform admin (the same rule as the message handlers): exempt from the chat switches. */
async function isPlatformAdmin(me) {
  if (me?.username === "admin") return true;
  try {
    const { data } = await require("../../db/supabase").from("users").select("is_admin").eq("id", String(me?.id || "")).maybeSingle();
    return Boolean(data?.is_admin);
  } catch {
    return false;
  }
}

function policyError(verdict) {
  const code = verdict.code === "SLOW_MODE" ? "SLOWMODE" : verdict.code;
  const status = code === "SLOWMODE" || code === "RATE_LIMITED" ? 429 : 403;
  const e = err(status, code);
  if (verdict.retryAfterMs) e.retryAfterSeconds = Math.max(1, Math.ceil(verdict.retryAfterMs / 1000));
  return e;
}

/**
 * A game card is a message: Yönetici Paneli switches (chat frozen / read-only lock, DMs off,
 * global slow mode, messages per minute) apply as for dm:send, group:message and
 * server:channel:message. Before, starting a game posted a card while chat was frozen.
 */
async function assertCardAllowed(me, scope) {
  const { checkMessageSend } = require("../platformPolicy");
  const { systemConfig } = require("../../runtime/sharedState");
  const verdict = checkMessageSend({ config: systemConfig, userId: String(me?.id || ""), isAdmin: me?.username === "admin", kind: scope });
  if (verdict.ok || (await isPlatformAdmin(me))) return;
  throw policyError(verdict);
}

/** Moves and joins are writes too: none while chat is frozen (same rule as the casino games). */
async function assertNotFrozen(me) {
  const { checkChatFrozen } = require("../platformPolicy");
  const { systemConfig } = require("../../runtime/sharedState");
  const verdict = checkChatFrozen({ config: systemConfig, isAdmin: me?.username === "admin" });
  if (verdict.ok || (await isPlatformAdmin(me))) return;
  throw policyError(verdict);
}

/**
 * Server channel slow mode for the card message (socket/serverChannelHandlers assertSlowmode:
 * same history, same MANAGE_MESSAGES / ADMINISTRATOR bypass). Returns the reservation
 * ({ commit, undo }) or throws 429 SLOWMODE.
 */
async function reserveSlowmode(uid, chat) {
  const noop = { commit() {}, undo() {} };
  if (chat.scope !== "server" || !chat.channel) return noop;
  const { assertSlowmode } = require("../../socket/serverChannelHandlers");
  let refusal = null;
  const socket = { emit: (_event, payload) => (refusal = payload) };
  const r = await assertSlowmode({ userId: uid, channel: chat.channel, channelId: chat.channelId, channelBits: chat.channelBits, socket });
  if (r.blocked) {
    const e = err(429, "SLOWMODE");
    if (refusal?.retryAfterSeconds) e.retryAfterSeconds = refusal.retryAfterSeconds;
    throw e;
  }
  return r;
}

/** "/oyun xox @ayse": the account named ayse (exact, case-folded), or null. */
async function idOfUsername(name) {
  const u = String(name || "").replace(/^@/, "").trim().toLowerCase();
  if (!/^[a-z0-9_.-]{1,32}$/.test(u)) return null;
  try {
    const { data } = await require("../../db/supabase").from("users").select("id").eq("username", u).limit(1).maybeSingle();
    return data?.id ? String(data.id) : null;
  } catch {
    return null;
  }
}

/** Starts a game. input: { scope, kind, peerId | groupId | serverId + channelId, opponentId, lang, rematchOf } */
async function start(io, me, input = {}) {
  const uid = String(me?.id || "");
  if (!uid) throw err(401, "UNAUTHORIZED");
  if (!store.ready()) throw err(503, "not_ready");
  const kind = String(input.kind || "");
  if (!M.isKind(kind)) throw err(400, "BAD_KIND");
  if (limited(startHits, uid, START_LIMIT)) throw err(429, "RATE_LIMITED");
  const chat = await access.resolveChatForStart(uid, input);
  const open = await store.getOpenByConv(chat.convKey);
  if (open) {
    const ticked = await tickRow(io, open);
    if (ticked && ticked.status !== "ended") {
      const e = err(409, "GAME_OPEN");
      e.gameId = ticked.id;
      throw e;
    }
  }
  let opponentId = null;
  if (chat.scope !== "dm" && M.META[kind].max === 2 && !input.opponentId && input.opponentUsername) {
    input = { ...input, opponentId: await idOfUsername(input.opponentUsername) };
    if (!input.opponentId) throw err(400, "BAD_OPPONENT");
  }
  if (chat.scope !== "dm" && M.META[kind].max === 2 && input.opponentId) {
    opponentId = String(input.opponentId);
    if (opponentId === uid || !(await access.opponentAllowed(chat, opponentId))) throw err(400, "BAD_OPPONENT");
  }
  let lang = String(input.lang || "tr").slice(0, 8);
  if (kind === "words") lang = dictionary.dictLang(lang);
  await assertCardAllowed(me, chat.scope);
  const slow = await reserveSlowmode(uid, chat);
  const now = Date.now();
  const state = M.create({ kind, scope: chat.scope, creatorId: uid, peerId: chat.peerId || null, opponentId, lang, now, rematchOf: input.rematchOf || null });
  const id = crypto.randomUUID();
  const rowIn = {
    id,
    kind,
    scope: chat.scope,
    server_id: chat.serverId || null,
    channel_id: chat.channelId || null,
    group_id: chat.groupId || null,
    dm_user_lo: chat.dmLo || null,
    dm_user_hi: chat.dmHi || null,
    conv_key: chat.convKey,
    creator_id: uid,
    status: state.phase,
    state,
    version: 1,
    deadline_at: iso(M.deadline(state)),
    rematch_of: input.rematchOf || null,
  };
  let row;
  try {
    row = await store.insertGame(rowIn);
  } catch (e) {
    slow.undo();
    if (e.code === "conflict") throw err(409, "GAME_OPEN");
    throw e;
  }
  let messageId = null;
  try {
    ({ messageId } = await messages.postCard(io, { row, senderId: uid, content: M.previewToken(kind, id) }));
    await store.setMessageId(id, messageId);
    row = { ...row, message_id: String(messageId) };
  } catch (e) {
    slow.undo();
    if (messageId) await messages.dropCard(row, messageId);
    await store.deleteGame(id).catch(() => {});
    console.warn("[chatGames] card failed:", e?.message || e);
    throw err(502, "NOT_SENT");
  }
  slow.commit();
  noteDeadline(state);
  await emitUpdate(io, row);
  const people = await peopleOf([uid]);
  const p = people[uid] || {};
  void notify.notifyInvite(io, row, state, { id: uid, name: p.displayName || p.username || null, avatar: p.avatarUrl || null });
  return present(row, uid);
}

const PLAY_OPS = new Set(["accept", "join", "begin", "move", "forfeit"]);
const OPS = new Set([...PLAY_OPS, "decline", "cancel", "leave"]);
const STATUS_OF = { NOT_A_PLAYER: 403, NOT_INVITED: 403, NOT_CREATOR: 403, OWN_INVITE: 409, BAD_OP: 400, BAD_ACTION: 400, BAD_CELL: 400, BAD_COLUMN: 400, BAD_WORD: 400 };

/** One operation on a game: accept | decline | cancel | join | leave | begin | move | forfeit. */
async function act(io, me, gameId, op, payload = {}) {
  const uid = String(me?.id || "");
  if (!uid) throw err(401, "UNAUTHORIZED");
  if (!access.isUuid(String(gameId || ""))) throw err(404, "NOT_FOUND");
  if (!OPS.has(op)) throw err(400, "BAD_OP");
  if (!store.ready()) throw err(503, "not_ready");
  if (limited(actHits, uid, ACT_LIMIT)) throw err(429, "RATE_LIMITED");
  let row = await store.getGame(gameId);
  if (!row) throw err(404, "NOT_FOUND");
  if (PLAY_OPS.has(op)) {
    await access.assertCanPlay(uid, row);
    await assertNotFrozen(me);
  } else if (!(await access.canSee(uid, row))) throw err(404, "NOT_FOUND");
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const r = M.apply(row.state, uid, op, payload, ctxFor());
    if (r.error) {
      // The clock may still have ended it: store that first so everyone sees the same card.
      const ticked = await tickRow(io, row);
      const e = err(STATUS_OF[r.error] || 409, r.error);
      e.game = ticked ? await present(ticked, uid) : null;
      throw e;
    }
    const next = await store.casUpdate(row.id, row.version, patchOf(r.state));
    if (next) {
      await afterChange(io, row, next, uid);
      return present(next, uid);
    }
    row = await store.getGame(gameId);
    if (!row) throw err(404, "NOT_FOUND");
  }
  throw err(409, "BUSY");
}

/** Rematch ("Rövanş"): a new game of the same kind in the same chat, same opponent. */
async function rematch(io, me, gameId, { lang } = {}) {
  const uid = String(me?.id || "");
  if (!access.isUuid(String(gameId || ""))) throw err(404, "NOT_FOUND");
  if (!store.ready()) throw err(503, "not_ready");
  const row = await store.getGame(gameId);
  if (!row) throw err(404, "NOT_FOUND");
  if (!(await access.canSee(uid, row))) throw err(404, "NOT_FOUND");
  if (row.status !== "ended") throw err(409, "NOT_ENDED");
  const st = row.state;
  const input = { kind: row.kind, scope: row.scope, rematchOf: row.id, lang: lang || st.lang };
  if (row.scope === "dm") input.peerId = uid === String(row.dm_user_lo) ? row.dm_user_hi : row.dm_user_lo;
  else if (row.scope === "group") input.groupId = row.group_id;
  else {
    input.serverId = row.server_id;
    input.channelId = row.channel_id;
  }
  if (row.scope !== "dm" && M.META[row.kind].max === 2) {
    const other = (st.players || []).find((p) => p !== uid) || null;
    if ((st.players || []).includes(uid) && other) input.opponentId = other;
  }
  return start(io, me, input);
}

/** Cards of a chat page: games by their message ids, only the ones the caller may see. */
async function forMessages(io, me, messageIds = [], { byGameId = false } = {}) {
  const uid = String(me?.id || "");
  if (!store.ready()) return { ready: false, games: [] };
  const ids = [...new Set(messageIds.map(String).filter((x) => x && x.length <= 64))].slice(0, 100);
  if (!ids.length) return { ready: true, games: [] };
  let rows;
  try {
    rows = byGameId ? await store.listByIds(ids.filter((x) => access.isUuid(x))) : await store.listByMessageIds(ids);
  } catch (e) {
    if (e.code === "not_ready") return { ready: false, games: [] };
    throw e;
  }
  const seen = new Map();
  const out = [];
  for (let row of rows) {
    if (!seen.has(row.conv_key)) seen.set(row.conv_key, await access.canSee(uid, row));
    if (!seen.get(row.conv_key)) continue;
    const d = M.deadline(row.state);
    if (d != null && d <= Date.now()) row = (await tickRow(io, row)) || row;
    out.push(await present(row, uid));
  }
  return { ready: true, games: out };
}

/** Games by id (chat list previews "XOX · sıra sende"), only the visible ones. */
async function forGames(io, me, gameIds = []) {
  return forMessages(io, me, gameIds, { byGameId: true });
}

/** One game by id (reconnect / deep link). */
async function getOne(io, me, gameId) {
  const uid = String(me?.id || "");
  if (!access.isUuid(String(gameId || ""))) throw err(404, "NOT_FOUND");
  if (!store.ready()) throw err(503, "not_ready");
  let row = await store.getGame(gameId);
  if (!row || !(await access.canSee(uid, row))) throw err(404, "NOT_FOUND");
  const d = M.deadline(row.state);
  if (d != null && d <= Date.now()) row = (await tickRow(io, row)) || row;
  return present(row, uid);
}

/** The open game of a chat, if any (the composer greys "Oyun başlat" out while one runs). */
async function openFor(io, me, input) {
  const uid = String(me?.id || "");
  if (!store.ready()) return { ready: false, game: null };
  let chat;
  try {
    chat = await accessForRead(uid, input);
  } catch (e) {
    throw e;
  }
  let row = await store.getOpenByConv(chat.convKey);
  // The clock runs on read here too (the same tickRow the sweeper uses): an invite or a turn
  // whose time ran out is settled and stored first, so /open never answers a stale running game.
  if (row) {
    const d = M.deadline(row.state);
    if (d != null && d <= Date.now()) row = await tickRow(io, row);
  }
  if (!row || row.status === "ended") return { ready: true, game: null };
  return { ready: true, game: await present(row, uid) };
}

async function accessForRead(uid, input) {
  if (input.scope === "dm") {
    const peerId = String(input.peerId || "");
    if (!access.isUuid(peerId) || peerId === uid) throw err(400, "BAD_TARGET");
    const [lo, hi] = [uid, peerId].sort();
    return { convKey: `dm:${lo}:${hi}` };
  }
  if (input.scope === "group") {
    const row = { scope: "group", group_id: String(input.groupId || "") };
    if (!access.isUuid(row.group_id) || !(await access.canSee(uid, row))) throw err(404, "NOT_FOUND");
    return { convKey: `group:${row.group_id}` };
  }
  if (input.scope === "server") {
    const channelId = String(input.channelId || "");
    if (!access.isUuid(channelId)) throw err(400, "BAD_TARGET");
    const { assertTextChannelAccess } = require("../../socket/serverChannelHandlers");
    const { Permissions } = require("../serverPermissions");
    let channel;
    try {
      ({ channel } = await assertTextChannelAccess(uid, channelId, Permissions.READ_MESSAGE_HISTORY));
    } catch {
      throw err(404, "NOT_FOUND");
    }
    if (input.serverId && String(input.serverId) !== String(channel.server_id)) throw err(404, "NOT_FOUND");
    return { convKey: `channel:${channelId}` };
  }
  throw err(400, "BAD_SCOPE");
}

/** Score with one person (DM header chip + score card). */
async function scoreWith(me, peerId) {
  const uid = String(me?.id || "");
  const pid = String(peerId || "");
  if (!access.isUuid(pid) || pid === uid) throw err(400, "BAD_TARGET");
  if (!store.ready()) return { ready: false };
  const [lo, hi] = [uid, pid].sort();
  try {
    const [rows, recent] = await Promise.all([store.getScores(lo, hi), store.recentPairGames(lo, hi, 5)]);
    return { ready: true, ...M.scoreBoard(uid, pid, rows, recent) };
  } catch (e) {
    if (e.code === "not_ready") return { ready: false };
    throw e;
  }
}

/**
 * The card message of a game was deleted (DM / group / server delete, moderation removal):
 * an open game ends like a cancel (no points, "cancelled", reason card_deleted) and everyone in
 * the chat gets the update, instead of the game running on until its timers end.
 * `mediaType` (when the caller knows it) skips every non-card message without a read.
 * Best effort: never throws.
 */
async function onCardDeleted(io, { messageId, mediaType } = {}) {
  try {
    if (!messageId || !store.ready()) return null;
    if (mediaType !== undefined && String(mediaType || "").toLowerCase() !== messages.MEDIA_TYPE) return null;
    let row = (await store.listByMessageIds([String(messageId)]))[0] || null;
    for (let attempt = 0; row && attempt < 3; attempt += 1) {
      const r = M.cancelForDeletedCard(row.state, ctxFor());
      if (r.state === row.state) return row;
      const next = await store.casUpdate(row.id, row.version, patchOf(r.state));
      if (next) {
        await afterChange(io, row, next, null);
        return next;
      }
      row = await store.getGame(row.id);
    }
    return row;
  } catch (e) {
    console.warn("[chatGames] card delete cleanup failed:", e?.message || e);
    return null;
  }
}

/** A deleted server / channel takes its games with it. Best effort: never throws. */
async function removeForServer(serverId) {
  try {
    if (!serverId || !store.ready()) return 0;
    return await store.deleteByServer(String(serverId));
  } catch (e) {
    if (e?.code !== "not_ready") console.warn("[chatGames] server cleanup failed:", e?.message || e);
    return 0;
  }
}

async function removeForChannel(channelId) {
  try {
    if (!channelId || !store.ready()) return 0;
    return await store.deleteByChannel(String(channelId));
  } catch (e) {
    if (e?.code !== "not_ready") console.warn("[chatGames] channel cleanup failed:", e?.message || e);
    return 0;
  }
}

function onDeadline(fn) {
  deadlineListener = typeof fn === "function" ? fn : null;
}

function _resetForTests() {
  startHits.clear();
  actHits.clear();
  scoreCache.clear();
}

module.exports = { start, act, rematch, forMessages, forGames, getOne, openFor, scoreWith, status, tickRow, emitUpdate, present, onDeadline, onCardDeleted, removeForServer, removeForChannel, _resetForTests, _recordScoreForTests: recordScore };
