"use strict";

/**
 * Chat games routes (/api/chat-games): every route, DM / group / server access, cross-server
 * scope, turn rules, timers, rematch, scores, pushes, and the not-ready path.
 * Run: node frontend/backend/test/chatGames.integration.test.cjs
 */

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
process.env.NODE_ENV = "test";

const http = require("http");
const assert = require("node:assert/strict");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const supabasePath = require.resolve("../db/supabase");
const pushPath = require.resolve("../lib/webPush");
const pushes = [];
require.cache[pushPath] = {
  id: pushPath,
  filename: pushPath,
  loaded: true,
  exports: new Proxy({}, { get: (_t, name) => async (ids, p) => { if (name === "sendGrowthPush") pushes.push({ ids, p }); return { ok: true }; } }),
};

const { Permissions, EVERYONE_DEFAULT, toPgBigint } = require("../lib/serverPermissions");

const users = ["alice", "bob", "carol", "dave", "erin"].map((u) => ({ id: `u-${u}`, username: u, display_name: u[0].toUpperCase() + u.slice(1), active_sessions: [{ id: `s-${u}` }], blocked_users: u === "erin" ? ["u-bob"] : [] }));
const fake = createFakeSupabase({
  users,
  friendships: [
    { user_id: "u-alice", friend_id: "u-bob", status: "accepted" },
    { user_id: "u-alice", friend_id: "u-carol", status: "pending" },
    { user_id: "u-bob", friend_id: "u-erin", status: "accepted" },
  ],
  group_members: [
    { group_id: "g1", user_id: "u-alice" },
    { group_id: "g1", user_id: "u-bob" },
  ],
  servers: [
    { id: "srv-A", name: "Alice Town", owner_id: "u-alice" },
    { id: "srv-B", name: "Dave Den", owner_id: "u-dave" },
  ],
  server_members: [
    { server_id: "srv-A", user_id: "u-alice" },
    { server_id: "srv-A", user_id: "u-bob" },
    { server_id: "srv-A", user_id: "u-carol" },
    { server_id: "srv-B", user_id: "u-dave" },
    { server_id: "srv-B", user_id: "u-bob" },
  ],
  server_roles: [
    { id: "rA-every", server_id: "srv-A", name: "@everyone", is_everyone: true, position: 0, permissions: toPgBigint(EVERYONE_DEFAULT) },
    { id: "rB-every", server_id: "srv-B", name: "@everyone", is_everyone: true, position: 0, permissions: toPgBigint(EVERYONE_DEFAULT) },
  ],
  server_member_roles: [],
  server_channels: [
    { id: "cA-text", server_id: "srv-A", name: "general", type: "text", position: 0 },
    { id: "cA-secret", server_id: "srv-A", name: "secret", type: "text", position: 1 },
    { id: "cA-ro", server_id: "srv-A", name: "readonly", type: "text", position: 2 },
    { id: "cA-voice", server_id: "srv-A", name: "Voice", type: "voice", position: 3 },
    { id: "cB-text", server_id: "srv-B", name: "lobby", type: "text", position: 0 },
  ],
  server_channel_overrides: [
    { id: "ov-secret", channel_id: "cA-secret", target_type: "role", target_id: "rA-every", allow_permissions: "0", deny_permissions: toPgBigint(Permissions.VIEW_CHANNEL) },
    { id: "ov-ro", channel_id: "cA-ro", target_type: "role", target_id: "rA-every", allow_permissions: "0", deny_permissions: toPgBigint(Permissions.SEND_MESSAGES) },
  ],
  dm_messages: [],
  group_messages: [],
  server_messages: [],
  chat_games: [],
  chat_game_scores: [],
});
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const express = require("express");
const { signToken } = require("../config/jwt");
const router = require("../routes/chatGames");
const store = require("../lib/chatGames/store");
const service = require("../lib/chatGames");
const sweeper = require("../lib/chatGames/sweeper");
const M = require("../lib/chatGames/model");

const rows = (t) => fake._tables[t]?.rows || [];
const emitted = [];
const makeTarget = (rooms) => ({
  to: (room) => makeTarget([...rooms, room]),
  emit: (event, payload) => {
    for (const room of rooms) emitted.push({ room, event, payload });
  },
});
const io = {
  to: (room) => makeTarget([room]),
  in: () => ({ fetchSockets: async () => [] }),
  sockets: { adapter: { rooms: new Map() }, sockets: new Map() },
};
require("../lib/reengage/io").setIo(io);

const failures = [];
const passed = [];
async function check(name, fn) {
  try {
    await fn();
    passed.push(name);
  } catch (err) {
    failures.push(`${name}: ${err.message.split("\n").slice(0, 6).join(" | ")}`);
  }
}
const tick = () => new Promise((r) => setTimeout(r, 30));

async function run() {
  const app = express();
  app.use(express.json());
  app.use("/api/chat-games", router);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (who, method, path, body) => {
    const res = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${signToken({ id: `u-${who}`, username: who, sid: `s-${who}` })}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };

  let dmGame = null;
  try {
    await check("unauthenticated -> 401", async () => {
      const r = await fetch(`${base}/api/chat-games/status`);
      assert.equal(r.status, 401);
    });
    await check("GET /status ready", async () => {
      const r = await call("alice", "GET", "/api/chat-games/status");
      assert.equal(r.status, 200);
      assert.equal(r.body.ready, true);
    });

    // ---- DM
    await check("DM start: card message, live update to both, invite push to the offline peer", async () => {
      pushes.length = 0;
      const r = await call("alice", "POST", "/api/chat-games/start", { scope: "dm", kind: "xox", peerId: "u-bob", lang: "tr" });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      dmGame = r.body.game;
      assert.equal(dmGame.phase, "invite");
      assert.deepEqual(dmGame.invited, ["u-bob"]);
      assert.ok(dmGame.messageId);
      const msg = rows("dm_messages").find((m) => m.id === dmGame.messageId);
      assert.equal(msg.media_type, "chat_game");
      assert.equal(msg.content, `__game__:xox:${dmGame.id}`);
      assert.equal(msg.to_user_id, "u-bob");
      assert.ok(emitted.some((e) => e.room === "user:u-bob" && e.event === "dm:message"));
      assert.ok(emitted.some((e) => e.room === "user:u-bob" && e.event === "chatgame:update"));
      assert.ok(emitted.some((e) => e.room === "user:u-alice" && e.event === "chatgame:update"));
      await tick();
      const p = pushes.find((x) => x.p.type === "chat-game");
      assert.ok(p, "invite push");
      assert.deepEqual(p.ids, ["u-bob"]);
      assert.equal(p.p.extra.notice, "invite");
      assert.match(p.p.texts("tr").title, /Alice seni oyuna çağırıyor/);
      assert.equal(dmGame.people["u-alice"].displayName, "Alice");
    });
    await check("one open game per chat -> 409 GAME_OPEN", async () => {
      const r = await call("bob", "POST", "/api/chat-games/start", { scope: "dm", kind: "c4", peerId: "u-alice" });
      assert.equal(r.status, 409);
      assert.equal(r.body.code, "GAME_OPEN");
      assert.equal(r.body.gameId, dmGame.id);
    });
    await check("DM with a non-friend / a blocked friend -> 403", async () => {
      assert.equal((await call("carol", "POST", "/api/chat-games/start", { scope: "dm", kind: "xox", peerId: "u-alice" })).body.code, "NOT_FRIENDS");
      const r = await call("bob", "POST", "/api/chat-games/start", { scope: "dm", kind: "xox", peerId: "u-erin" });
      assert.equal(r.status, 403);
      assert.equal(r.body.code, "NOT_FRIENDS");
    });
    await check("bad kind / bad scope / self -> 400", async () => {
      assert.equal((await call("alice", "POST", "/api/chat-games/start", { scope: "dm", kind: "chess", peerId: "u-bob" })).status, 400);
      assert.equal((await call("alice", "POST", "/api/chat-games/start", { scope: "nope", kind: "xox" })).status, 400);
      assert.equal((await call("alice", "POST", "/api/chat-games/start", { scope: "dm", kind: "xox", peerId: "u-alice" })).status, 400);
    });
    await check("someone outside the DM sees nothing: GET / accept / messages", async () => {
      assert.equal((await call("carol", "GET", `/api/chat-games/${dmGame.id}`)).status, 404);
      assert.equal((await call("carol", "POST", `/api/chat-games/${dmGame.id}/accept`)).status, 404);
      const m = await call("carol", "GET", `/api/chat-games/messages?ids=${dmGame.messageId}`);
      assert.equal(m.body.games.length, 0);
      const mine = await call("alice", "GET", `/api/chat-games/messages?ids=${dmGame.messageId}`);
      assert.equal(mine.body.games.length, 1);
    });
    await check("GET /open finds the chat's game", async () => {
      const r = await call("bob", "GET", "/api/chat-games/open?scope=dm&peerId=u-alice");
      assert.equal(r.status, 200);
      assert.equal(r.body.game.id, dmGame.id);
    });
    await check("own invite cannot be accepted; the peer accepts, starter moves first", async () => {
      assert.equal((await call("alice", "POST", `/api/chat-games/${dmGame.id}/accept`)).body.code, "OWN_INVITE");
      pushes.length = 0;
      const r = await call("bob", "POST", `/api/chat-games/${dmGame.id}/accept`);
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.game.phase, "active");
      assert.equal(r.body.game.game.turn, "u-alice");
    });
    await check("out of turn / taken cell refused with the current game", async () => {
      const r = await call("bob", "POST", `/api/chat-games/${dmGame.id}/move`, { cell: 4 });
      assert.equal(r.status, 409);
      assert.equal(r.body.code, "NOT_YOUR_TURN");
      assert.equal(r.body.game.id, dmGame.id);
      assert.equal((await call("alice", "POST", `/api/chat-games/${dmGame.id}/move`, { cell: 0 })).status, 200);
      const taken = await call("bob", "POST", `/api/chat-games/${dmGame.id}/move`, { cell: 0 });
      assert.equal(taken.body.code, "CELL_TAKEN");
    });
    await check("turn push after a move, at most once per player per 5 minutes", async () => {
      assert.equal((await call("bob", "POST", `/api/chat-games/${dmGame.id}/move`, { cell: 3 })).status, 200);
      await tick();
      const turn = pushes.filter((x) => x.p.extra?.notice === "turn");
      // Alice's move -> Bob's turn, Bob's move -> Alice's turn (accepting sends no turn notice).
      assert.equal(turn.filter((x) => x.ids[0] === "u-alice").length, 1);
      assert.equal(turn.filter((x) => x.ids[0] === "u-bob").length, 1);
      assert.equal(turn[0].p.texts("en").title, "Your turn");
      assert.match(turn[0].p.texts("tr").body, /^XOX · Alice hamlesini yaptı\.$/);
    });
    await check("win settles points and the pair score", async () => {
      await call("alice", "POST", `/api/chat-games/${dmGame.id}/move`, { cell: 1 });
      await call("bob", "POST", `/api/chat-games/${dmGame.id}/move`, { cell: 4 });
      const r = await call("alice", "POST", `/api/chat-games/${dmGame.id}/move`, { cell: 2 });
      assert.equal(r.body.game.phase, "ended");
      assert.deepEqual(r.body.game.result.winners, ["u-alice"]);
      assert.equal(r.body.game.result.points["u-alice"], 3);
      const row = rows("chat_game_scores").find((x) => x.kind === "xox");
      assert.equal(row.lo_wins, 1);
      assert.equal(row.lo_points, 3);
      assert.equal(r.body.game.score.wins["u-alice"], 1);
      const s = await call("bob", "GET", "/api/chat-games/score/u-alice");
      assert.equal(s.body.total.them, 1);
      assert.equal(s.body.total.me, 0);
      assert.deepEqual(s.body.recent.map((x) => x.r), ["l"]);
      assert.equal((await call("alice", "POST", `/api/chat-games/${dmGame.id}/move`, { cell: 8 })).body.code, "GAME_OVER");
    });
    let rematchGame = null;
    await check("rematch: a new card in the same chat, invite to the other player", async () => {
      const r = await call("bob", "POST", `/api/chat-games/${dmGame.id}/rematch`);
      assert.equal(r.status, 201, JSON.stringify(r.body));
      rematchGame = r.body.game;
      assert.equal(rematchGame.rematchOf, dmGame.id);
      assert.deepEqual(rematchGame.invited, ["u-alice"]);
      assert.equal(rows("dm_messages").filter((m) => m.media_type === "chat_game").length, 2);
      assert.equal((await call("carol", "POST", `/api/chat-games/${dmGame.id}/rematch`)).status, 404);
    });
    await check("decline ends the invite without points", async () => {
      const r = await call("alice", "POST", `/api/chat-games/${rematchGame.id}/decline`);
      assert.equal(r.body.game.result.outcome, "declined");
      assert.equal(rows("chat_game_scores").find((x) => x.kind === "c4"), undefined);
    });
    await check("turn timeout = loss through the sweeper", async () => {
      const g = (await call("alice", "POST", "/api/chat-games/start", { scope: "dm", kind: "c4", peerId: "u-bob" })).body.game;
      await call("bob", "POST", `/api/chat-games/${g.id}/accept`);
      const n = await sweeper.sweep({ io, service, store, now: Date.now() + 46000 });
      assert.ok(n >= 1);
      const after = await call("bob", "GET", `/api/chat-games/${g.id}`);
      assert.equal(after.body.game.phase, "ended");
      assert.equal(after.body.game.result.reason, "timeout");
      assert.deepEqual(after.body.game.result.winners, ["u-bob"]);
    });
    await check("invite expires after 2 minutes (lazy on read)", async () => {
      const g = (await call("bob", "POST", "/api/chat-games/start", { scope: "dm", kind: "xox", peerId: "u-alice" })).body.game;
      const row = rows("chat_games").find((x) => x.id === g.id);
      row.state.inviteExpiresAt = Date.now() - 1;
      row.deadline_at = new Date(Date.now() - 1).toISOString();
      const r = await call("alice", "GET", `/api/chat-games/${g.id}`);
      assert.equal(r.body.game.result.outcome, "expired");
      assert.equal(r.body.game.phase, "ended");
    });
    await check("forfeit gives the win to the other player", async () => {
      const g = (await call("alice", "POST", "/api/chat-games/start", { scope: "dm", kind: "xox", peerId: "u-bob" })).body.game;
      await call("bob", "POST", `/api/chat-games/${g.id}/accept`);
      const r = await call("bob", "POST", `/api/chat-games/${g.id}/forfeit`);
      assert.deepEqual(r.body.game.result.winners, ["u-alice"]);
    });

    await check("GET /open settles a game whose time ran out, like the sweeper (no stale running game)", async () => {
      service._resetForTests();
      const g = (await call("alice", "POST", "/api/chat-games/start", { scope: "dm", kind: "xox", peerId: "u-bob" })).body.game;
      const row = rows("chat_games").find((x) => x.id === g.id);
      row.state.inviteExpiresAt = Date.now() - 1;
      row.deadline_at = new Date(Date.now() - 1).toISOString();
      emitted.length = 0;
      const r = await call("bob", "GET", "/api/chat-games/open?scope=dm&peerId=u-alice");
      assert.equal(r.status, 200);
      assert.equal(r.body.game, null, "an expired invite is not the chat's open game");
      const stored = rows("chat_games").find((x) => x.id === g.id);
      assert.equal(stored.status, "ended");
      assert.equal(stored.state.result.outcome, "expired");
      assert.ok(emitted.some((e) => e.event === "chatgame:update" && e.payload.game.id === g.id && e.payload.game.phase === "ended"), "everyone in the chat sees the expiry");
      // The same row through the sweeper gives the same result (already settled: nothing to do).
      assert.equal(await sweeper.sweep({ io, service, store, now: Date.now() }), 0);
    });
    await check("deleting the card message of an open game ends it like a cancel (DM, group, server)", async () => {
      service._resetForTests();
      // DM: the card goes, the game ends "cancelled" without points and the chat gets the update.
      const g = (await call("alice", "POST", "/api/chat-games/start", { scope: "dm", kind: "xox", peerId: "u-bob" })).body.game;
      await call("bob", "POST", `/api/chat-games/${g.id}/accept`);
      emitted.length = 0;
      const scoresBefore = JSON.stringify(rows("chat_game_scores"));
      const out = await service.onCardDeleted(io, { messageId: g.messageId, mediaType: "chat_game" });
      assert.equal(out.status, "ended");
      assert.equal(out.state.result.outcome, "cancelled");
      assert.equal(out.state.result.reason, "card_deleted");
      assert.equal(JSON.stringify(rows("chat_game_scores")), scoresBefore, "no points");
      assert.ok(emitted.some((e) => e.room === "user:u-bob" && e.event === "chatgame:update" && e.payload.game.phase === "ended"));
      assert.equal((await call("alice", "POST", `/api/chat-games/${g.id}/move`, { cell: 0 })).body.code, "GAME_OVER");
      // A message that is not a card costs no read and changes nothing.
      assert.equal(await service.onCardDeleted(io, { messageId: "m-plain", mediaType: null }), null);
      // A finished game stays as it is.
      const again = await service.onCardDeleted(io, { messageId: g.messageId });
      assert.equal(again.version, out.version);
      // The socket delete handlers call it for card rows (DM / group in socket/handlers.js).
      const src = require("fs").readFileSync(require.resolve("../socket/handlers.js"), "utf8");
      const dmDel = src.slice(src.indexOf('socket.on("dm:message:delete"'), src.indexOf('socket.on("dm:message:pin"'));
      const grDel = src.slice(src.indexOf('socket.on("group:message:delete"'), src.indexOf('socket.on("group:message:pin"'));
      assert.match(dmDel, /onCardDeleted\(io, \{ messageId, mediaType: data\.media_type \}\)/);
      assert.match(grDel, /onCardDeleted\(io, \{ messageId, mediaType: data\.media_type \}\)/);
      assert.match(dmDel, /select\("id, media_type"\)/);
      assert.match(grDel, /select\("id, media_type"\)/);
    });
    // ---- Group
    let groupGame = null;
    await check("group: lobby, outsiders cannot start / join / see", async () => {
      assert.equal((await call("carol", "POST", "/api/chat-games/start", { scope: "group", kind: "words", groupId: "g1" })).status, 404);
      const r = await call("alice", "POST", "/api/chat-games/start", { scope: "group", kind: "words", groupId: "g1", lang: "tr" });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      groupGame = r.body.game;
      assert.equal(groupGame.phase, "lobby");
      assert.equal(groupGame.lang, "tr");
      assert.ok(rows("group_messages").some((m) => m.id === groupGame.messageId && m.media_type === "chat_game"));
      assert.ok(emitted.some((e) => e.room === "group:g1" && e.event === "group:message"));
      assert.equal((await call("carol", "POST", `/api/chat-games/${groupGame.id}/join`)).status, 404);
      assert.equal((await call("carol", "GET", `/api/chat-games/${groupGame.id}`)).status, 404);
    });
    await check("group: join, only the starter begins, word chain plays", async () => {
      assert.equal((await call("alice", "POST", `/api/chat-games/${groupGame.id}/begin`)).body.code, "NEED_PLAYERS");
      assert.equal((await call("bob", "POST", `/api/chat-games/${groupGame.id}/join`)).status, 200);
      assert.equal((await call("bob", "POST", `/api/chat-games/${groupGame.id}/begin`)).body.code, "NOT_CREATOR");
      const b = await call("alice", "POST", `/api/chat-games/${groupGame.id}/begin`);
      assert.equal(b.body.game.phase, "active");
      const w = await call("alice", "POST", `/api/chat-games/${groupGame.id}/move`, { word: "elma" });
      assert.equal(w.status, 200, JSON.stringify(w.body));
      assert.equal(w.body.game.game.need, "a");
      assert.equal(w.body.game.game.turn, "u-bob");
      const wrong = await call("bob", "POST", `/api/chat-games/${groupGame.id}/move`, { word: "kalem" });
      assert.equal(wrong.body.code, "WRONG_LETTER");
      const bad = await call("bob", "POST", `/api/chat-games/${groupGame.id}/move`, { word: "aqzxw" });
      assert.equal(bad.status, 200);
      assert.equal(bad.body.game.phase, "ended", "unknown word eliminates, last one wins");
      assert.deepEqual(bad.body.game.result.winners, ["u-alice"]);
      assert.ok(emitted.some((e) => e.room === "group:g1" && e.event === "chatgame:update"));
    });

    // ---- Server
    let quiz = null;
    await check("server: lobby in a text channel, card to the channel room", async () => {
      const r = await call("alice", "POST", "/api/chat-games/start", { scope: "server", kind: "quiz", serverId: "srv-A", channelId: "cA-text", lang: "en" });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      quiz = r.body.game;
      assert.equal(quiz.serverId, "srv-A");
      assert.ok(rows("server_messages").some((m) => m.id === quiz.messageId && m.channel_id === "cA-text" && m.media_type === "chat_game"));
      assert.ok(emitted.some((e) => e.room === "server-channel:cA-text" && e.event === "server:channel:message"));
      assert.ok(emitted.some((e) => e.room === "server-channel:cA-text" && e.event === "chatgame:update"));
    });
    await check("server: hidden channel -> 404, no SEND -> 403, voice channel -> 400", async () => {
      assert.equal((await call("carol", "POST", "/api/chat-games/start", { scope: "server", kind: "xox", serverId: "srv-A", channelId: "cA-secret" })).status, 404);
      const ro = await call("carol", "POST", "/api/chat-games/start", { scope: "server", kind: "xox", serverId: "srv-A", channelId: "cA-ro" });
      assert.equal(ro.status, 403);
      assert.equal(ro.body.code, "MISSING_PERMISSION");
      assert.equal((await call("carol", "POST", "/api/chat-games/start", { scope: "server", kind: "xox", serverId: "srv-A", channelId: "cA-voice" })).status, 400);
    });
    await check("server cross-scope: another server's channel under this server id -> 404", async () => {
      const r = await call("bob", "POST", "/api/chat-games/start", { scope: "server", kind: "xox", serverId: "srv-A", channelId: "cB-text" });
      assert.equal(r.status, 404);
      assert.equal(rows("chat_games").filter((g) => g.channel_id === "cB-text").length, 0);
      assert.equal((await call("alice", "POST", "/api/chat-games/start", { scope: "server", kind: "xox", serverId: "srv-B", channelId: "cB-text" })).status, 404, "not a member of B");
      assert.equal((await call("alice", "GET", "/api/chat-games/open?scope=server&serverId=srv-A&channelId=cB-text")).status, 404);
    });
    await check("server: picked opponent must be able to play there", async () => {
      const bad = await call("bob", "POST", "/api/chat-games/start", { scope: "server", kind: "xox", serverId: "srv-B", channelId: "cB-text", opponentId: "u-carol" });
      assert.equal(bad.body.code, "BAD_OPPONENT");
      const ok = await call("bob", "POST", "/api/chat-games/start", { scope: "server", kind: "xox", serverId: "srv-B", channelId: "cB-text", opponentId: "u-dave" });
      assert.equal(ok.status, 201, JSON.stringify(ok.body));
      assert.deepEqual(ok.body.game.invited, ["u-dave"]);
      const g = ok.body.game;
      assert.equal((await call("alice", "GET", `/api/chat-games/messages?ids=${g.messageId}`)).body.games.length, 0, "a non-member gets nothing");
      assert.equal((await call("alice", "POST", `/api/chat-games/${g.id}/accept`)).status, 404);
      assert.equal((await call("bob", "POST", `/api/chat-games/${g.id}/cancel`)).body.game.result.outcome, "cancelled");
    });
    await check("server: opponent by username (\"/oyun xox @dave\") and games by id", async () => {
      const ok = await call("bob", "POST", "/api/chat-games/start", { scope: "server", kind: "c4", serverId: "srv-B", channelId: "cB-text", opponentUsername: "@Dave" });
      assert.equal(ok.status, 201, JSON.stringify(ok.body));
      assert.deepEqual(ok.body.game.invited, ["u-dave"]);
      assert.equal((await call("dave", "GET", `/api/chat-games/games?ids=${ok.body.game.id}`)).body.games.length, 1);
      assert.equal((await call("alice", "GET", `/api/chat-games/games?ids=${ok.body.game.id}`)).body.games.length, 0);
      assert.equal((await call("bob", "POST", "/api/chat-games/start", { scope: "group", kind: "xox", groupId: "g1", opponentUsername: "nobody" })).body.code, "BAD_OPPONENT");
      await call("bob", "POST", `/api/chat-games/${ok.body.game.id}/cancel`);
    });
    await check("server: deleting the card through server:channel:message:delete ends the game", async () => {
      service._resetForTests();
      const { registerServerChannelHandlers } = require("../socket/serverChannelHandlers");
      const g = (await call("bob", "POST", "/api/chat-games/start", { scope: "server", kind: "xox", serverId: "srv-B", channelId: "cB-text", opponentId: "u-dave" })).body.game;
      assert.ok(g && g.messageId, "card posted");
      const handlers = new Map();
      const sock = {
        id: "sock-bob", user: { id: "u-bob", username: "bob" }, handshake: { auth: {}, headers: {} }, data: {}, rooms: new Set(["user:u-bob"]),
        on(ev, fn) { handlers.set(ev, fn); }, emit() {}, join() {}, leave() {}, to: (room) => io.to(room), broadcast: { emit() {}, to: (room) => io.to(room) },
      };
      registerServerChannelHandlers(io, sock);
      await handlers.get("server:channel:message:delete")({ serverId: "srv-B", channelId: "cB-text", messageId: g.messageId });
      await tick();
      assert.equal(rows("server_messages").some((m) => m.id === g.messageId), false, "card deleted");
      const stored = rows("chat_games").find((x) => x.id === g.id);
      assert.equal(stored.status, "ended");
      assert.equal(stored.state.result.reason, "card_deleted");
      // The channel is free for a new game at once.
      const next = await call("bob", "POST", "/api/chat-games/start", { scope: "server", kind: "c4", serverId: "srv-B", channelId: "cB-text", opponentId: "u-dave" });
      assert.equal(next.status, 201, JSON.stringify(next.body));
      await call("bob", "POST", `/api/chat-games/${next.body.game.id}/cancel`);
    });

    await check("server: read-only member can see but not join", async () => {
      const ro = rows("server_channel_overrides").find((o) => o.id === "ov-ro");
      ro.channel_id = "cA-text";
      const r = await call("carol", "POST", `/api/chat-games/${quiz.id}/join`);
      assert.equal(r.status, 403);
      assert.equal((await call("carol", "GET", `/api/chat-games/${quiz.id}`)).status, 200);
      ro.channel_id = "cA-ro";
    });
    await check("server: quiz hides the answer until the reveal, scores the fast", async () => {
      assert.equal((await call("carol", "POST", `/api/chat-games/${quiz.id}/join`)).status, 200);
      const b = await call("alice", "POST", `/api/chat-games/${quiz.id}/begin`);
      assert.equal(b.body.game.game.correct, null);
      const live = emitted.filter((e) => e.event === "chatgame:update" && e.payload.game.id === quiz.id).pop();
      assert.equal(live.payload.game.game.correct, null);
      const a = await call("carol", "POST", `/api/chat-games/${quiz.id}/move`, { pick: 2 });
      assert.equal(a.status, 200);
      assert.equal(a.body.game.game.mine, 2);
      assert.equal(a.body.game.game.picks, null, "others' picks hidden while open");
      const again = await call("carol", "POST", `/api/chat-games/${quiz.id}/move`, { pick: 1 });
      assert.equal(again.status, 409);
    });

    // ---- Platform switches and channel slow mode: a game card is a message.
    await check("chat frozen: no new game card, no moves (admins exempt)", async () => {
      const shared = require("../runtime/sharedState");
      const g = (await call("alice", "POST", "/api/chat-games/start", { scope: "dm", kind: "xox", peerId: "u-bob" })).body.game;
      assert.ok(g && g.id, "game before the freeze");
      await call("bob", "POST", `/api/chat-games/${g.id}/accept`);
      shared.systemConfig.chatFrozen = true;
      try {
        const cards = rows("group_messages").length;
        const r = await call("alice", "POST", "/api/chat-games/start", { scope: "group", kind: "words", groupId: "g1" });
        assert.equal(r.status, 403, JSON.stringify(r.body));
        assert.equal(r.body.code, "CHAT_FROZEN");
        assert.equal(rows("group_messages").length, cards, "no card posted while chat is frozen");
        const mv = await call("alice", "POST", `/api/chat-games/${g.id}/move`, { cell: 4 });
        assert.equal(mv.status, 403, JSON.stringify(mv.body));
        assert.equal(mv.body.code, "CHAT_FROZEN");
      } finally {
        shared.systemConfig.chatFrozen = false;
      }
      assert.equal((await call("alice", "POST", `/api/chat-games/${g.id}/move`, { cell: 4 })).status, 200);
      await call("alice", "POST", `/api/chat-games/${g.id}/forfeit`);
    });
    await check("DMs switched off platform-wide: no DM game card", async () => {
      const shared = require("../runtime/sharedState");
      shared.systemConfig.dmEnabled = false;
      try {
        const r = await call("alice", "POST", "/api/chat-games/start", { scope: "dm", kind: "xox", peerId: "u-bob" });
        assert.equal(r.status, 403, JSON.stringify(r.body));
        assert.equal(r.body.code, "DMS_DISABLED");
      } finally {
        shared.systemConfig.dmEnabled = true;
      }
    });
    await check("server channel slow mode: a second game card waits like a message", async () => {
      const ch = rows("server_channels").find((c) => c.id === "cA-text");
      ch.slowmode_seconds = 300;
      try {
        // The open quiz lobby of #general is finished first, so only slow mode can refuse.
        for (const g of rows("chat_games").filter((x) => x.channel_id === "cA-text" && x.status !== "ended")) {
          g.status = "ended";
          g.state = { ...g.state, phase: "ended" };
        }
        const first = await call("carol", "POST", "/api/chat-games/start", { scope: "server", kind: "xox", serverId: "srv-A", channelId: "cA-text" });
        assert.equal(first.status, 201, JSON.stringify(first.body));
        assert.equal((await call("carol", "POST", `/api/chat-games/${first.body.game.id}/cancel`)).status, 200);
        const cards = rows("server_messages").filter((m) => m.channel_id === "cA-text").length;
        const second = await call("carol", "POST", "/api/chat-games/start", { scope: "server", kind: "c4", serverId: "srv-A", channelId: "cA-text" });
        assert.equal(second.status, 429, JSON.stringify(second.body));
        assert.equal(second.body.code, "SLOWMODE");
        assert.ok(second.body.retryAfterSeconds > 0);
        assert.equal(rows("server_messages").filter((m) => m.channel_id === "cA-text").length, cards, "no card posted");
        // The owner bypasses slow mode, as for messages.
        const owner = await call("alice", "POST", "/api/chat-games/start", { scope: "server", kind: "c4", serverId: "srv-A", channelId: "cA-text" });
        assert.equal(owner.status, 201, JSON.stringify(owner.body));
        await call("alice", "POST", `/api/chat-games/${owner.body.game.id}/cancel`);
      } finally {
        ch.slowmode_seconds = 0;
      }
    });

    // ---- Scores: two games of one pair ending at once both count.
    await check("pair score: concurrent finishes never lose a win", async () => {
      const kind = "words";
      const found = rows("chat_game_scores").find((x) => x.kind === kind && x.user_lo === "u-alice" && x.user_hi === "u-bob");
      const before = found ? { ...found } : null;
      const base = before ? before.lo_wins + before.hi_wins : 0;
      const ended = (winner) => ({ ...M.create({ kind, scope: "group", creatorId: "u-alice", now: 0 }), phase: "ended", players: ["u-alice", "u-bob"], result: { outcome: "win", winners: [winner], draw: false, reason: "last", points: { [winner]: 3 } } });
      await Promise.all([service._recordScoreForTests(ended("u-alice")), service._recordScoreForTests(ended("u-bob")), service._recordScoreForTests(ended("u-alice"))]);
      const row = rows("chat_game_scores").find((x) => x.kind === kind && x.user_lo === "u-alice" && x.user_hi === "u-bob");
      assert.equal(row.lo_wins + row.hi_wins, base + 3, `all three wins counted (${JSON.stringify(row)})`);
      assert.equal(row.lo_points, (before?.lo_points || 0) + 6);
      assert.equal(row.hi_points, (before?.hi_points || 0) + 3);
    });

    // ---- Server / channel deletion takes the games along (no FK on chat_games).
    await check("channel delete and server delete remove that channel's / server's games", async () => {
      service._resetForTests();
      // A text channel of srv-B with a game, then the channel goes through the real route.
      fake._tables.server_channels.rows.push({ id: "cB-games", server_id: "srv-B", name: "games", type: "text", position: 5 });
      const g = (await call("bob", "POST", "/api/chat-games/start", { scope: "server", kind: "quiz", serverId: "srv-B", channelId: "cB-games" })).body.game;
      assert.ok(g && g.id, "game in the channel");
      const serversRouter = require("../routes/servers");
      const app2 = express();
      app2.use(express.json());
      app2.set("io", io);
      app2.use("/servers", serversRouter);
      const srv2 = http.createServer(app2);
      await new Promise((r) => srv2.listen(0, r));
      try {
        const res = await fetch(`http://127.0.0.1:${srv2.address().port}/servers/srv-B/channels/cB-games`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${signToken({ id: "u-dave", username: "dave", sid: "s-dave" })}` },
        });
        assert.equal(res.status, 200, await res.text());
      } finally {
        srv2.close();
      }
      assert.equal(rows("chat_games").some((x) => x.channel_id === "cB-games"), false, "the channel's games are gone");
      assert.ok(rows("chat_games").some((x) => x.server_id === "srv-B"), "other channels of the server keep theirs");
      // Server delete: every game of the server goes.
      await require("../lib/serverDeletion").deleteServerFully(io, { id: "srv-B", name: "Dave Den", owner_id: "u-dave" }, { actorId: "u-dave" });
      assert.equal(rows("chat_games").some((x) => x.server_id === "srv-B"), false, "the server's games are gone");
      assert.ok(rows("chat_games").some((x) => x.server_id === "srv-A"), "another server keeps its games");
      // Best effort: a store error never throws out of the cleanup.
      store._setDbForTests({ from: () => { throw new Error("boom"); } });
      try {
        assert.equal(await service.removeForServer("srv-A"), 0);
        assert.equal(await service.removeForChannel("cA-text"), 0);
        assert.equal(await service.onCardDeleted(io, { messageId: "x" }), null);
      } finally {
        store._setDbForTests(null);
      }
    });

    // ---- Not ready
    await check("before the migration: status ready:false, writes 503 not_ready", async () => {
      const missing = createFakeSupabase({}, { missingTables: ["chat_games", "chat_game_scores"] });
      store._resetForTests();
      store._setDbForTests(missing);
      const s = await call("alice", "GET", "/api/chat-games/status");
      assert.equal(s.body.ready, false);
      const w = await call("alice", "POST", "/api/chat-games/start", { scope: "dm", kind: "xox", peerId: "u-bob" });
      assert.equal(w.status, 503);
      assert.equal(w.body.code, "not_ready");
      const m = await call("alice", "GET", "/api/chat-games/messages?ids=x");
      assert.equal(m.body.ready, false);
      store._resetForTests();
    });

    // ---- Model / token sanity across the stack
    await check("card token parses back to its game", async () => {
      const t = M.parseToken(rows("dm_messages")[0].content);
      assert.equal(t.gameId, dmGame.id);
    });
  } finally {
    server.close();
  }
  for (const p of passed) console.log(`ok - ${p}`);
  for (const f of failures) console.error(`FAIL - ${f}`);
  console.log(`chatGames integration: ${passed.length} passed, ${failures.length} failed`);
  if (failures.length) process.exit(1);
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
