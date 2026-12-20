"use strict";

/**
 * Chat game wrapper: invites, lobbies, expiry, rematch-ready results, pair scores, commands.
 * Run: node frontend/backend/lib/chatGames/model.selftest.cjs
 */

// dmMessages / groupList (list previews) load the database client; it is never called here.
process.env.SUPABASE_URL = process.env.SUPABASE_URL || "http://127.0.0.1:1";
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "test";
process.env.JWT_SECRET = process.env.JWT_SECRET || "test";

const assert = require("node:assert/strict");
const M = require("./model");
const C = require("./engines/common");

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (err) {
    console.error(`FAIL ${name}\n`, err);
    process.exitCode = 1;
  }
}
const A = "u-a";
const B = "u-b";
const D = "u-d";
const ctx = (now) => ({ now, rng: C.createSeededRng("m"), dict: () => ({ has: () => true, startsWith: () => true }) });

test("DM invite: peer accepts, starter moves first, win gives +3", () => {
  let w = M.create({ kind: "xox", scope: "dm", creatorId: A, peerId: B, now: 0 });
  assert.equal(w.phase, "invite");
  assert.deepEqual(w.invited, [B]);
  assert.equal(M.deadline(w), M.INVITE_MS);
  assert.equal(M.apply(w, A, "accept", {}, ctx(1)).error, "OWN_INVITE");
  assert.equal(M.apply(w, D, "accept", {}, ctx(1)).error, "NOT_INVITED");
  w = M.apply(w, B, "accept", {}, ctx(10)).state;
  assert.equal(w.phase, "active");
  assert.deepEqual(w.players, [A, B]);
  assert.equal(M.turnOf(w), A);
  for (const [who, cell] of [[A, 0], [B, 3], [A, 1], [B, 4], [A, 2]]) {
    const r = M.apply(w, who, "move", { cell }, ctx(20));
    assert.equal(r.error, null);
    w = r.state;
  }
  assert.equal(w.phase, "ended");
  assert.deepEqual(w.result, { outcome: "win", winners: [A], draw: false, reason: "line", points: { [A]: 3 } });
  const d = M.scoreDelta(w);
  assert.deepEqual(d, { lo: A, hi: B, kind: "xox", draw: false, loWin: true, hiWin: false });
  const row = M.addScore(null, d);
  assert.equal(row.lo_wins, 1);
  assert.equal(row.lo_points, 3);
  const row2 = M.addScore(row, { ...d, draw: true, loWin: false });
  assert.equal(row2.draws, 1);
  assert.equal(row2.hi_points, 1);
});

test("invite expires after 2 minutes, decline ends it, no score", () => {
  const w = M.create({ kind: "c4", scope: "dm", creatorId: A, peerId: B, now: 0 });
  assert.equal(M.tick(w, ctx(M.INVITE_MS - 1)).state, w);
  const e = M.tick(w, ctx(M.INVITE_MS)).state;
  assert.equal(e.result.outcome, "expired");
  assert.equal(M.apply(w, B, "accept", {}, ctx(M.INVITE_MS + 5)).error, "GAME_OVER");
  const dec = M.apply(w, B, "decline", {}, ctx(5)).state;
  assert.equal(dec.result.outcome, "declined");
  assert.equal(M.scoreDelta(dec), null);
  assert.equal(M.apply(w, B, "cancel", {}, ctx(5)).error, "NOT_CREATOR");
  assert.equal(M.apply(w, A, "cancel", {}, ctx(5)).state.result.outcome, "cancelled");
});

test("group 2-player game open to anyone: first accept plays", () => {
  const w = M.create({ kind: "xox", scope: "group", creatorId: A, opponentId: null, now: 0 });
  assert.equal(w.invited, null);
  const r = M.apply(w, D, "accept", {}, ctx(5));
  assert.equal(r.error, null);
  assert.deepEqual(r.state.players, [A, D]);
  assert.equal(M.apply(w, D, "decline", {}, ctx(5)).error, "NOT_INVITED", "public invites are not declined");
});

test("lobby: join, begin needs 2, auto start or expiry", () => {
  let w = M.create({ kind: "words", scope: "server", creatorId: A, now: 0 });
  assert.equal(w.phase, "lobby");
  assert.equal(M.apply(w, A, "begin", {}, ctx(1)).error, "NEED_PLAYERS");
  assert.equal(M.tick(w, ctx(M.INVITE_MS)).state.result.outcome, "expired");
  w = M.apply(w, B, "join", {}, ctx(2)).state;
  assert.equal(M.apply(w, B, "join", {}, ctx(2)).error, "ALREADY_IN");
  assert.equal(M.apply(w, B, "begin", {}, ctx(3)).error, "NOT_CREATOR");
  const auto = M.tick(w, ctx(M.INVITE_MS));
  assert.equal(auto.state.phase, "active");
  w = M.apply(w, A, "begin", {}, ctx(3)).state;
  assert.equal(w.phase, "active");
  assert.equal(M.turnOf(w), A);
  const q = M.create({ kind: "quiz", scope: "group", creatorId: A, now: 0 });
  let qq = q;
  for (let i = 0; i < 19; i += 1) qq = M.apply(qq, `p${i}`, "join", {}, ctx(1)).state;
  assert.equal(qq.players.length, 20);
  assert.equal(M.apply(qq, "p99", "join", {}, ctx(1)).error, "FULL");
});

test("view is broadcast-safe for the quiz", () => {
  let w = M.create({ kind: "quiz", scope: "dm", creatorId: A, peerId: B, now: 0 });
  w = M.apply(w, B, "accept", {}, ctx(1)).state;
  const v = M.view(w);
  assert.equal(v.game.correct, null);
  assert.ok(!JSON.stringify(v).includes('"qs"'));
  w = M.apply(w, A, "move", { pick: 1 }, ctx(5)).state;
  assert.equal(M.view(w, A).game.mine, 1);
  assert.equal(M.view(w).game.mine, null);
});

test("forfeit and timeout end active games through the wrapper", () => {
  let w = M.apply(M.create({ kind: "c4", scope: "dm", creatorId: A, peerId: B, now: 0 }), B, "accept", {}, ctx(0)).state;
  const f = M.apply(w, B, "forfeit", {}, ctx(5)).state;
  assert.deepEqual(f.result.winners, [A]);
  const t = M.tick(w, ctx(60000)).state;
  assert.equal(t.result.reason, "timeout");
  assert.deepEqual(t.result.winners, [B]);
});

test("score board from the viewer's side", () => {
  const rows = [
    { kind: "xox", user_lo: A, user_hi: B, lo_wins: 4, hi_wins: 3, draws: 2, lo_points: 14, hi_points: 11 },
    { kind: "c4", user_lo: A, user_hi: B, lo_wins: 3, hi_wins: 2, draws: 0, lo_points: 9, hi_points: 6 },
  ];
  const games = [{ kind: "xox", result: { outcome: "win", winners: [A] } }, { kind: "c4", result: { outcome: "win", winners: [B] } }, { kind: "xox", result: { outcome: "draw", winners: [A, B] } }];
  const mine = M.scoreBoard(A, B, rows, games);
  assert.deepEqual(mine.total, { me: 7, them: 5, draws: 2, games: 14, mePoints: 23, themPoints: 17 });
  assert.deepEqual(mine.recent.map((r) => r.r), ["w", "l", "d"]);
  const theirs = M.scoreBoard(B, A, rows, games);
  assert.equal(theirs.byKind.xox.me, 3);
  assert.equal(theirs.recent[0].r, "l");
});

test("commands, tokens, conversation keys", () => {
  assert.deepEqual(M.parseCommand("/oyun xox @mert"), { kind: "xox", mention: "mert" });
  assert.deepEqual(M.parseCommand("/OYUN dörtbağla"), { kind: "c4", mention: null });
  assert.deepEqual(M.parseCommand("/game quiz"), { kind: "quiz", mention: null });
  assert.equal(M.parseCommand("/oyun").kind, null);
  assert.equal(M.parseCommand("/poll x"), null);
  assert.equal(M.parseCommand("hello"), null);
  const id = "0a1b2c3d-1111-2222-3333-444455556666";
  assert.deepEqual(M.parseToken(M.previewToken("words", id)), { kind: "words", gameId: id });
  assert.equal(M.parseToken("__game__:chess:" + id), null);
  assert.equal(M.convKeyOf({ scope: "dm", peerA: B, peerB: A }), `dm:${A}:${B}`);
  assert.equal(M.convKeyOf({ scope: "server", channelId: "c1" }), "channel:c1");
});

test("a typed game token is plain text in every list preview; only a card row reads as a game", () => {
  const id = "0a1b2c3d-1111-2222-3333-444455556666";
  const tok = M.previewToken("xox", id);
  assert.equal(M.plainPreview(tok, "chat_game"), tok);
  assert.equal(M.plainPreview(tok, null), M.PLAIN_TOKEN_MARK + tok);
  assert.equal(M.plainPreview(tok, "image"), M.PLAIN_TOKEN_MARK + tok);
  assert.equal(M.plainPreview("hello", null), "hello");
  assert.equal(M.parseToken(M.plainPreview(tok, null)), null, "the marked text never parses back to a game");
  const { formatDmPreview } = require("../dmMessages");
  assert.equal(formatDmPreview({ text: tok, mediaType: "chat_game" }), tok);
  assert.equal(formatDmPreview({ text: tok }), M.PLAIN_TOKEN_MARK + tok);
  const { formatGroupListPreview } = require("../groupList");
  assert.equal(formatGroupListPreview({ content: tok, media_type: "chat_game", sender: { username: "can" } }), `can: ${tok}`);
  assert.equal(formatGroupListPreview({ content: tok, sender: { username: "can" } }), `can: ${M.PLAIN_TOKEN_MARK}${tok}`);
});

test("a deleted card cancels an open game without points; a finished one stays", () => {
  for (const make of [
    () => M.create({ kind: "xox", scope: "dm", creatorId: A, peerId: B, now: 0 }),
    () => M.apply(M.create({ kind: "xox", scope: "dm", creatorId: A, peerId: B, now: 0 }), B, "accept", {}, ctx(1)).state,
    () => M.create({ kind: "words", scope: "group", creatorId: A, now: 0 }),
  ]) {
    const w = make();
    const r = M.cancelForDeletedCard(w, ctx(5));
    assert.equal(r.state.phase, "ended");
    assert.equal(r.state.result.outcome, "cancelled");
    assert.equal(r.state.result.reason, "card_deleted");
    assert.equal(M.scoreDelta(r.state), null);
    assert.equal(M.cancelForDeletedCard(r.state, ctx(6)).state, r.state);
  }
});

if (!process.exitCode) console.log(`chatGames model selftest: ${passed} passed`);
