"use strict";
// Connection bar (draft A "Kutucuk rozeti"): every member shares its own link summary
// (numbers only) with the people of the same call: DM (answered call only), group (seated
// people only, not the whole group room) and server voice (the call room; the seat keeps
// it, and the channel list of viewers outside the call gets it through channel-state).
// Real socket/handlers.js on the fake db, real socket.io.
// Run from frontend/: node backend/test/connectionBar.integration.test.cjs
const B = require("path").join(__dirname, "..");
process.env.JWT_SECRET = "x".repeat(32);
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "p";
process.env.NODE_ENV = "test";
const path = require("path");
const assert = require("node:assert/strict");
const http = require("http");
const { createFakeSupabase } = require(B + "/test/fakeSupabase.cjs");
const USERS = {
  alice: { id: "u-alice", username: "alice" },
  bob: { id: "u-bob", username: "bob" },
  carol: { id: "u-carol", username: "carol" },
  dave: { id: "u-dave", username: "dave" },
};
const db = createFakeSupabase({
  users: Object.values(USERS).map((u) => ({ ...u, blocked_users: [] })),
  servers: [
    { id: "srv-1", owner_id: "u-alice", afk_channel_id: null, afk_timeout_seconds: 300, community_enabled: false, rules_text: "" },
    { id: "srv-2", owner_id: "u-dave", afk_channel_id: null, afk_timeout_seconds: 300, community_enabled: false, rules_text: "" },
  ],
  server_channels: [
    { id: "ch-voice", server_id: "srv-1", type: "voice", name: "General" },
    { id: "ch-other", server_id: "srv-2", type: "voice", name: "Other" },
  ],
  server_members: [
    { server_id: "srv-1", user_id: "u-alice" }, { server_id: "srv-1", user_id: "u-bob" }, { server_id: "srv-1", user_id: "u-carol" },
    { server_id: "srv-2", user_id: "u-dave" },
  ],
});
{
  const proto = Object.getPrototypeOf(db.from("__p__"));
  for (const m of ["lt", "lte", "range", "contains", "filter", "match", "returns", "abortSignal", "like", "overlaps", "textSearch"]) if (!proto[m]) proto[m] = function () { return this; };
  const syncThen = proto.then;
  proto.then = function (res, rej) { return Promise.resolve().then(() => new Promise((a, b) => syncThen.call(this, a, b))).then(res, rej); };
}
db.rpc = async () => ({ data: null, error: null });
db.storage = { from: () => ({ upload: async () => ({}), getPublicUrl: () => ({ data: { publicUrl: "" } }) }) };
const stub = (rel, ex) => { const p = require.resolve(B + "/" + rel); require.cache[p] = { id: p, filename: p, loaded: true, exports: ex }; };
stub("db/supabase", db);
const noop = new Proxy({}, { get: () => async () => ({ ok: true }) });
stub("lib/webPush", noop); stub("lib/voipPush", noop);
const perms = require(B + "/lib/serverPermissions");
const P = perms.Permissions; const VOICE = P.VIEW_CHANNEL | P.CONNECT | P.SPEAK;
// carol can view the voice channel but is not in the call; dave belongs to another server.
perms.resolveChannelPermissions = async (_db, serverId, userId) => {
  if (serverId === "srv-1" && userId === "u-dave") return { isMember: false, isOwner: false, bits: 0n };
  if (serverId === "srv-2" && userId !== "u-dave") return { isMember: false, isOwner: false, bits: 0n };
  return { isMember: true, isOwner: false, bits: VOICE };
};
perms.resolveMemberPermissions = async () => ({ isMember: true, isOwner: false, bits: VOICE });
const { Server } = require(require.resolve("socket.io", { paths: [B] }));
const { io: ioClient } = require(path.join(B, "../node_modules/socket.io-client"));
const { registerSocketHandlers } = require(B + "/socket/handlers");
const { activeServerVoiceCalls, activeGroupCalls } = require(B + "/runtime/sharedState");
const { pendingDmCalls } = require(B + "/lib/dmCallLog");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const server = http.createServer();
  const io = new Server(server, { cors: { origin: "*" } });
  io.use((s, next) => { const u = USERS[s.handshake.auth?.as]; if (!u) return next(new Error("x")); s.user = { ...u }; next(); });
  registerSocketHandlers(io);
  await new Promise((r) => server.listen(0, r));
  const port = server.address().port;
  const conn = async (as) => { const s = ioClient(`http://127.0.0.1:${port}`, { auth: { as }, transports: ["websocket"], reconnection: false, forceNew: true }); await new Promise((r, j) => { s.once("connect", r); s.once("connect_error", j); }); await sleep(60); return s; };
  const record = (s, ev) => { const out = []; s.on(ev, (p) => out.push(p)); return out; };
  const alice = await conn("alice");
  const bob = await conn("bob");
  const carol = await conn("carol");
  const dave = await conn("dave");
  const leak = (list) => JSON.stringify(list).match(/10\.0\.0\.|candidate|udp/);

  // ---------- server voice ----------
  const join = (s, channelId = "ch-voice", serverId = "srv-1") => new Promise((r) => { s.once("server:voice:joined", r); s.emit("server:voice:join", { serverId, channelId }); });
  for (const s of [alice, bob, carol, dave]) s.emit("server:voice:subscribe", { serverId: s === dave ? "srv-2" : "srv-1" });
  await sleep(80);
  await join(alice);
  await join(bob);
  await sleep(80);
  const bobQ = record(bob, "server:voice:quality");
  const carolQ = record(carol, "server:voice:quality");
  const carolState = record(carol, "server:voice:channel-state");
  const daveState = record(dave, "server:voice:channel-state");
  const daveQ = record(dave, "server:voice:quality");
  alice.emit("server:voice:quality", { channelId: "ch-voice", q: { l: 1, r: 412, p: 92, j: 48, d: 1, ip: "10.0.0.7", candidate: "candidate:1 udp" } });
  await sleep(150);
  assert.equal(bobQ.length, 1, "the other member of the call gets the summary");
  assert.deepEqual(bobQ[0], { channelId: "ch-voice", fromUserId: "u-alice", q: { l: 1, r: 412, p: 92, j: 48, d: 1 } });
  assert.equal(leak(bobQ), null, "no address or candidate reaches anyone");
  assert.equal(carolQ.length, 0, "a viewer outside the call does not get the live relay");
  const seat = activeServerVoiceCalls.get("ch-voice").participants.get("u-alice");
  assert.deepEqual(seat.net, { l: 1, r: 412, p: 92, j: 48, d: 1 }, "the seat keeps the summary");
  assert.ok(carolState.some((st) => st.members.some((m) => m.id === "u-alice" && m.net?.l === 1)), "the channel list of a viewer outside the call gets the level");
  assert.equal(daveState.length + daveQ.length, 0, "a member of another server gets nothing");
  console.log("PASS server voice: call room relay + seat summary in channel-state for viewers only");

  // Same level again: no extra channel state; a level change inside 15 s waits.
  carolState.length = 0;
  alice.emit("server:voice:quality", { channelId: "ch-voice", q: { l: 1, r: 420 } });
  await sleep(120);
  alice.emit("server:voice:quality", { channelId: "ch-voice", q: { l: 4, r: 30 } });
  await sleep(120);
  assert.equal(carolState.length, 0, "no channel-state storm from quality reports");
  assert.equal(bobQ.length, 3, "the call still gets every report");
  console.log("PASS server voice: channel-state only on a level change, rate limited per seat");

  // Not seated / other channel / garbage / rate limit.
  const before = bobQ.length;
  carol.emit("server:voice:quality", { channelId: "ch-voice", q: { l: 4 } });
  dave.emit("server:voice:quality", { channelId: "ch-voice", q: { l: 4 } });
  bob.emit("server:voice:quality", { channelId: "ch-other", q: { l: 4 } });
  alice.emit("server:voice:quality", { channelId: "ch-voice", q: { l: 9 } });
  alice.emit("server:voice:quality", { channelId: "ch-voice", q: "x" });
  await sleep(150);
  assert.equal(bobQ.length, before, "people without a seat in the channel and garbage are dropped");
  for (let i = 0; i < 8; i += 1) alice.emit("server:voice:quality", { channelId: "ch-voice", q: { l: 3, r: 100 + i } });
  await sleep(200);
  assert.ok(bobQ.length - before <= 4, `rate limited per socket (${bobQ.length - before} relayed)`);
  console.log("PASS server voice: refusals (no seat, other server, bad payload, rate limit)");

  // ---------- group call ----------
  activeGroupCalls.set("grp-1", { participants: new Set(["u-alice", "u-bob"]), allParticipants: new Set(["u-alice", "u-bob"]), holders: {}, disconnectGraceByUser: new Map() });
  await sleep(8100); // let the per-socket window from the burst above pass
  const bobG = record(bob, "group:call:quality");
  const carolG = record(carol, "group:call:quality");
  const aliceG = record(alice, "group:call:quality");
  alice.emit("group:call:quality", { groupId: "grp-1", q: { l: 2, r: 236, p: 20, d: 0, addr: "10.0.0.1" } });
  carol.emit("group:call:quality", { groupId: "grp-1", q: { l: 4 } });
  await sleep(150);
  assert.deepEqual(bobG, [{ groupId: "grp-1", fromUserId: "u-alice", q: { l: 2, r: 236, p: 20, d: 0 } }]);
  assert.equal(carolG.length, 0, "a group member who is not in the call gets nothing");
  assert.equal(aliceG.length, 0, "a person not seated cannot send, and the sender never gets their own");
  console.log("PASS group call: seated people only");

  // ---------- DM call ----------
  const bobD = record(bob, "call:quality");
  const carolD = record(carol, "call:quality");
  alice.emit("call:quality", { toUserId: "u-bob", q: { l: 4, r: 38 } });
  await sleep(120);
  assert.equal(bobD.length, 0, "no answered call: refused");
  pendingDmCalls.set("u-alice:u-bob", { callerId: "u-alice", calleeId: "u-bob", status: "active", startedAt: Date.now() });
  alice.emit("call:quality", { toUserId: "u-bob", q: { l: 4, r: 38, d: 0 } });
  alice.emit("call:quality", { toUserId: "u-carol", q: { l: 4, r: 38 } });
  await sleep(150);
  assert.deepEqual(bobD, [{ fromUserId: "u-alice", q: { l: 4, r: 38, d: 0 } }]);
  assert.equal(carolD.length, 0, "only the other side of the answered call");
  console.log("PASS DM call: answered call only, to the other side only");

  for (const s of [alice, bob, carol, dave]) s.close();
  io.close();
  server.close();
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
