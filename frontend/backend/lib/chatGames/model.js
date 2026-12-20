"use strict";

/**
 * Chat games (Sohbet içi mini oyunlar, draft A "Sohbet kartı"): the pure game wrapper around
 * the engines (./engines). One game = one chat_games row = one card message in a DM, group or
 * server text channel. Points only (winner +3, draw +1): no credits, DesCoin, stakes or prizes,
 * nothing here touches the casino code (socket/gameHandlers.js) or the DesCoin ledger.
 *
 * Phases:
 *   invite  2-player games anywhere and every DM game: the invited person (DM peer, a picked
 *           member) or, when nobody was picked in a group / channel ("herkese açık"), the first
 *           member who accepts plays. INVITE_MS (2 min) to answer, then "Süresi doldu".
 *   lobby   Kelime zinciri / Bilgi yarışması in a group or channel: members join ("Katıl"), the
 *           starter presses "Başlat" (2+ players); when the 2 minutes run out it starts by
 *           itself with 2+ players, otherwise it expires.
 *   active  the engine runs (turn timer, timeouts, forfeit).
 *   ended   result = { outcome: win | draw | expired | declined | cancelled, winners, reason,
 *           points } and the card stays in the chat with "Rövanş".
 *
 * Wrapper shape (chat_games.state):
 *   { v, kind, phase, creatorId, invited (ids | null = anyone), players, lang,
 *     createdAt, inviteExpiresAt, startedAt, endedAt, rematchOf, game, result }
 */

const C = require("./engines/common");
const { ENGINES, KINDS } = require("./engines");

const INVITE_MS = 120000;
const PHASES = Object.freeze(["invite", "lobby", "active", "ended"]);
const OPEN_PHASES = Object.freeze(["invite", "lobby", "active"]);
const SCOPES = Object.freeze(["dm", "group", "server"]);
const POINTS = Object.freeze({ win: 3, draw: 1 });
const TOKEN_RE = /^__game__:(xox|c4|words|quiz):([0-9a-f-]{8,64})$/i;

/** Players and rough length per kind (picker: "2 kişi · 1 dk"). */
const META = Object.freeze({
  xox: { min: 2, max: 2, minutes: 1 },
  c4: { min: 2, max: 2, minutes: 3 },
  words: { min: 2, max: 8, minutes: 5 },
  quiz: { min: 2, max: 20, minutes: 2 },
});

/** Words accepted after "/oyun" or "/game" for each kind (every app language). */
const COMMANDS = require("../../content/chatGames/commands.json");
const ALIASES = Object.freeze(Object.fromEntries(Object.entries(COMMANDS.aliases).map(([k, v]) => [k, Object.freeze(v.slice())])));
const COMMAND_WORDS = Object.freeze(COMMANDS.commandWords.slice());

function foldTr(s) {
  return String(s || "")
    .toLocaleLowerCase("tr-TR")
    .normalize("NFC");
}

/** "/oyun xox @ayse" -> { kind, mention } | { kind: null } (no kind yet) | null (not a game command). */
function parseCommand(text) {
  const m = String(text || "").trim().match(/^\/(\S+)(?:\s+(\S+))?(?:\s+@?(\S+))?\s*$/u);
  if (!m) return null;
  if (!COMMAND_WORDS.includes(foldTr(m[1]))) return null;
  if (!m[2]) return { kind: null, mention: null };
  const word = foldTr(m[2]);
  const kind = KINDS.find((k) => ALIASES[k].includes(word) || k === word) || null;
  if (!kind) return { kind: null, unknown: word, mention: null };
  return { kind, mention: m[3] ? String(m[3]).replace(/^@/, "") : null };
}

function previewToken(kind, gameId) {
  return `__game__:${kind}:${gameId}`;
}

function parseToken(text) {
  const m = String(text || "").trim().match(TOKEN_RE);
  return m ? { kind: m[1].toLowerCase(), gameId: m[2] } : null;
}

function isKind(kind) {
  return KINDS.includes(kind);
}

/**
 * New game. scope "dm": `peerId` is invited. Elsewhere 2-player kinds invite `opponentId`
 * (null = anyone may accept) and multi-player kinds open a lobby.
 */
function create({ kind, scope, creatorId, peerId = null, opponentId = null, lang = "tr", now = Date.now(), rematchOf = null } = {}) {
  if (!isKind(kind)) throw new RangeError("unknown kind");
  if (!SCOPES.includes(scope)) throw new RangeError("unknown scope");
  const creator = C.id(creatorId);
  const multi = META[kind].max > 2;
  let phase = "invite";
  let invited = null;
  if (scope === "dm") invited = [C.id(peerId)];
  else if (multi) phase = "lobby";
  else if (opponentId) invited = [C.id(opponentId)];
  return {
    v: 1,
    kind,
    scope,
    phase,
    creatorId: creator,
    invited,
    players: [creator],
    lang: String(lang || "tr").slice(0, 8),
    createdAt: now,
    inviteExpiresAt: now + INVITE_MS,
    startedAt: null,
    endedAt: null,
    rematchOf: rematchOf || null,
    game: null,
    result: null,
  };
}

function maxPlayers(w, scope = w.scope) {
  return scope === "dm" ? 2 : META[w.kind].max;
}

function startEngine(w, ctx) {
  const s = C.clone(w);
  const engine = ENGINES[s.kind];
  s.game = engine.start(s.players, ctx, { lang: s.lang });
  s.phase = "active";
  s.startedAt = C.nowOf(ctx);
  return s;
}

function end(w, outcome, { winners = [], reason = outcome, now }) {
  const s = C.clone(w);
  const points = {};
  if (outcome === "win") for (const p of winners) points[p] = POINTS.win;
  if (outcome === "draw") for (const p of winners) points[p] = POINTS.draw;
  s.phase = "ended";
  s.endedAt = now;
  s.result = { outcome, winners: winners.map(C.id), draw: outcome === "draw", reason, points };
  return s;
}

/** Turns a finished engine state into the result. */
function settle(w, now) {
  const out = ENGINES[w.kind].outcome(w.game);
  if (!out) return w;
  if (out.draw) return end(w, "draw", { winners: out.winners.length ? out.winners : w.players.slice(), reason: out.reason, now });
  return end(w, "win", { winners: out.winners, reason: out.reason, now });
}

function invitedHas(w, uid) {
  return Array.isArray(w.invited) && w.invited.includes(uid);
}

/** Can `userId` take the invite (not checking chat access, the service does that)? */
function canAccept(w, userId) {
  const uid = C.id(userId);
  if (w.phase !== "invite" || uid === w.creatorId) return false;
  return w.invited === null || invitedHas(w, uid);
}

/**
 * The lobby / invite operations and moves. op: accept | decline | join | leave | begin |
 * cancel | move | forfeit. Returns { state, events, error } like the engines.
 */
function apply(w, userId, op, payload = {}, ctx = {}, { scope = w.scope } = {}) {
  const uid = C.id(userId);
  const now = C.nowOf(ctx);
  const ticked = tick(w, ctx).state;
  if (ticked !== w) w = ticked;
  switch (op) {
    case "accept": {
      if (w.phase !== "invite") return C.fail(w, w.phase === "ended" ? "GAME_OVER" : "NOT_INVITE");
      if (!canAccept(w, uid)) return C.fail(w, uid === w.creatorId ? "OWN_INVITE" : "NOT_INVITED");
      const s = C.clone(w);
      s.players = [s.creatorId, uid];
      return C.ok(startEngine(s, ctx), [{ type: "start" }]);
    }
    case "decline": {
      if (w.phase !== "invite") return C.fail(w, "NOT_INVITE");
      if (!invitedHas(w, uid)) return C.fail(w, "NOT_INVITED");
      return C.ok(end(w, "declined", { now, reason: "declined" }), [{ type: "declined" }]);
    }
    case "cancel": {
      if (w.phase !== "invite" && w.phase !== "lobby") return C.fail(w, "NOT_OPEN");
      if (uid !== w.creatorId) return C.fail(w, "NOT_CREATOR");
      return C.ok(end(w, "cancelled", { now, reason: "cancelled" }), [{ type: "cancelled" }]);
    }
    case "join": {
      if (w.phase !== "lobby") return C.fail(w, "NOT_LOBBY");
      if (w.players.includes(uid)) return C.fail(w, "ALREADY_IN");
      if (w.players.length >= maxPlayers(w, scope)) return C.fail(w, "FULL");
      const s = C.clone(w);
      s.players.push(uid);
      return C.ok(s, [{ type: "join", id: uid }]);
    }
    case "leave": {
      if (w.phase !== "lobby") return C.fail(w, "NOT_LOBBY");
      if (uid === w.creatorId) return C.fail(w, "CREATOR_CANCELS");
      if (!w.players.includes(uid)) return C.fail(w, "NOT_A_PLAYER");
      const s = C.clone(w);
      s.players = s.players.filter((p) => p !== uid);
      return C.ok(s, [{ type: "leave", id: uid }]);
    }
    case "begin": {
      if (w.phase !== "lobby") return C.fail(w, "NOT_LOBBY");
      if (uid !== w.creatorId) return C.fail(w, "NOT_CREATOR");
      if (w.players.length < META[w.kind].min) return C.fail(w, "NEED_PLAYERS");
      return C.ok(startEngine(w, ctx), [{ type: "start" }]);
    }
    case "move":
    case "forfeit": {
      if (w.phase !== "active") return C.fail(w, w.phase === "ended" ? "GAME_OVER" : "NOT_STARTED");
      if (!w.players.includes(uid)) return C.fail(w, "NOT_A_PLAYER");
      const action = op === "forfeit" ? { type: "forfeit" } : { ...(payload && typeof payload === "object" ? payload : {}), type: actionType(w.kind) };
      const r = ENGINES[w.kind].act(w.game, uid, action, ctx);
      if (r.error) return C.fail(w, r.error);
      let s = C.clone(w);
      s.game = r.state;
      s = settle(s, now);
      return C.ok(s, r.events);
    }
    default:
      return C.fail(w, "BAD_OP");
  }
}

function actionType(kind) {
  if (kind === "words") return "word";
  if (kind === "quiz") return "answer";
  return "move";
}

/** Expires invites, starts / expires lobbies, runs the engine clock. */
function tick(w, ctx = {}) {
  const now = C.nowOf(ctx);
  if (w.phase === "invite" && now >= w.inviteExpiresAt) return C.ok(end(w, "expired", { now: w.inviteExpiresAt, reason: "expired" }), [{ type: "expired" }]);
  if (w.phase === "lobby" && now >= w.inviteExpiresAt) {
    if (w.players.length >= META[w.kind].min) return C.ok(startEngine(w, { ...ctx, now: w.inviteExpiresAt }), [{ type: "start" }]);
    return C.ok(end(w, "expired", { now: w.inviteExpiresAt, reason: "expired" }), [{ type: "expired" }]);
  }
  if (w.phase !== "active") return C.ok(w, []);
  const r = ENGINES[w.kind].tick(w.game, ctx);
  if (r.state === w.game) {
    // A lobby that started late may already be past the first deadline.
    return C.ok(w, []);
  }
  let s = C.clone(w);
  s.game = r.state;
  s = settle(s, now);
  if (s.phase === "active") {
    const again = tick(s, ctx);
    if (again.state !== s) return C.ok(again.state, [...r.events, ...again.events]);
  }
  return C.ok(s, r.events);
}

/**
 * The card message of an open game was deleted (DM, group or server channel): the game ends
 * as "cancelled" without points, the same result as the starter's "İptal" (reason
 * "card_deleted"). A finished game stays as it is. Returns { state, events } like apply.
 */
function cancelForDeletedCard(w, ctx = {}) {
  if (!isOpen(w)) return C.ok(w, []);
  return C.ok(end(w, "cancelled", { now: C.nowOf(ctx), reason: "card_deleted" }), [{ type: "cancelled" }]);
}

/**
 * The list / notification text of a stored message (`text`, `mediaType` of the row). Only a
 * card the server made (media type "chat_game") may read as a game: a typed
 * "__game__:xox:<id>" is plain text, so its preview gets PLAIN_TOKEN_MARK (U+2060 word joiner,
 * invisible) in front and the apps never map it to a game line.
 */
const PLAIN_TOKEN_MARK = "\u2060";
function plainPreview(text, mediaType) {
  const s = String(text ?? "");
  if (String(mediaType || "").toLowerCase() === "chat_game") return s;
  return parseToken(s) ? PLAIN_TOKEN_MARK + s : s;
}

/** Next time something happens by itself, ms (null when nothing will). */
function deadline(w) {
  if (w.phase === "invite" || w.phase === "lobby") return w.inviteExpiresAt;
  if (w.phase === "active") return ENGINES[w.kind].deadline(w.game);
  return null;
}

function isOpen(w) {
  return OPEN_PHASES.includes(w?.phase);
}

/** The id whose turn it is (2-player and word chain); null for the quiz and when not active. */
function turnOf(w) {
  if (w.phase !== "active" || !w.game) return null;
  const v = ENGINES[w.kind].view(w.game);
  return v.turn || null;
}

/** Broadcast-safe view (viewerId adds only the viewer's own quiz pick). */
function view(w, viewerId = null) {
  return {
    v: w.v,
    kind: w.kind,
    scope: w.scope,
    phase: w.phase,
    creatorId: w.creatorId,
    invited: w.invited ? w.invited.slice() : null,
    players: w.players.slice(),
    lang: w.lang,
    createdAt: w.createdAt,
    inviteExpiresAt: w.inviteExpiresAt,
    startedAt: w.startedAt,
    endedAt: w.endedAt,
    rematchOf: w.rematchOf,
    deadlineAt: deadline(w),
    game: w.game ? ENGINES[w.kind].view(w.game, viewerId) : null,
    result: w.result ? C.clone(w.result) : null,
  };
}

/** The two players when the game had exactly two (sorted), else null. */
function pairOf(w) {
  if (!Array.isArray(w.players) || w.players.length !== 2) return null;
  return w.players.map(C.id).sort();
}

/** Pair score change of a finished 2-player game: { lo, hi, loWin, hiWin, draw } or null. */
function scoreDelta(w) {
  if (w.phase !== "ended" || !w.result) return null;
  if (w.result.outcome !== "win" && w.result.outcome !== "draw") return null;
  const pair = pairOf(w);
  if (!pair) return null;
  const [lo, hi] = pair;
  const draw = w.result.outcome === "draw";
  const winner = draw ? null : w.result.winners[0];
  return { lo, hi, kind: w.kind, draw, loWin: !draw && winner === lo, hiWin: !draw && winner === hi };
}

/** Applies a delta to a stored score row (or a fresh one). */
function addScore(row, delta) {
  const r = row ? { ...row } : { user_lo: delta.lo, user_hi: delta.hi, kind: delta.kind, lo_wins: 0, hi_wins: 0, draws: 0, lo_points: 0, hi_points: 0 };
  if (delta.draw) {
    r.draws = (r.draws || 0) + 1;
    r.lo_points = (r.lo_points || 0) + POINTS.draw;
    r.hi_points = (r.hi_points || 0) + POINTS.draw;
  } else if (delta.loWin) {
    r.lo_wins = (r.lo_wins || 0) + 1;
    r.lo_points = (r.lo_points || 0) + POINTS.win;
  } else if (delta.hiWin) {
    r.hi_wins = (r.hi_wins || 0) + 1;
    r.hi_points = (r.hi_points || 0) + POINTS.win;
  }
  return r;
}

/**
 * Score table for `meId` against `peerId` from the stored rows (one per kind) and the last
 * finished games: { total: { me, them, draws, games, mePoints, themPoints }, byKind, recent }.
 */
function scoreBoard(meId, peerId, rows = [], recentGames = []) {
  const me = C.id(meId);
  const lo = [me, C.id(peerId)].sort()[0];
  const meLo = me === lo;
  const byKind = {};
  const total = { me: 0, them: 0, draws: 0, games: 0, mePoints: 0, themPoints: 0 };
  for (const k of KINDS) byKind[k] = { me: 0, them: 0, draws: 0, games: 0 };
  for (const r of rows) {
    if (!byKind[r.kind]) continue;
    const mine = Number(meLo ? r.lo_wins : r.hi_wins) || 0;
    const theirs = Number(meLo ? r.hi_wins : r.lo_wins) || 0;
    const draws = Number(r.draws) || 0;
    byKind[r.kind] = { me: mine, them: theirs, draws, games: mine + theirs + draws };
    total.me += mine;
    total.them += theirs;
    total.draws += draws;
    total.games += mine + theirs + draws;
    total.mePoints += Number(meLo ? r.lo_points : r.hi_points) || 0;
    total.themPoints += Number(meLo ? r.hi_points : r.lo_points) || 0;
  }
  const recent = recentGames.slice(0, 5).map((g) => {
    const res = g.result || g.state?.result || null;
    const kind = g.kind || g.state?.kind;
    if (!res) return { kind, r: "d" };
    if (res.outcome === "draw") return { kind, r: "d" };
    return { kind, r: (res.winners || []).map(C.id).includes(me) ? "w" : "l" };
  });
  return { total, byKind, recent };
}

/** Conversation key: one open game per chat. */
function convKeyOf({ scope, peerA, peerB, groupId, channelId }) {
  if (scope === "dm") return `dm:${[C.id(peerA), C.id(peerB)].sort().join(":")}`;
  if (scope === "group") return `group:${C.id(groupId)}`;
  return `channel:${C.id(channelId)}`;
}

module.exports = {
  INVITE_MS, PHASES, OPEN_PHASES, SCOPES, POINTS, META, ALIASES, COMMAND_WORDS, KINDS,
  parseCommand, previewToken, parseToken, isKind, create, apply, tick, deadline, isOpen, turnOf,
  view, pairOf, scoreDelta, addScore, scoreBoard, convKeyOf, canAccept, maxPlayers,
  cancelForDeletedCard, plainPreview, PLAIN_TOKEN_MARK,
};
