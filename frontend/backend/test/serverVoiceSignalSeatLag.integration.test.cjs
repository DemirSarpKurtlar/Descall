"use strict";
// Dec 2026 "Server voice peer link failed (no-remote-cands)": with the PC node live,
// the joiner's seat reaches the other node's copy of the call (replicated: dirty
// check every 250 ms, then pub/sub) after member-joined did (Socket.IO adapter). The
// existing member's offer and candidates were relayed on a node that did not see
// the joiner yet and were dropped without a word; the offer came back with the
// 8 s resend, the candidates never did. A relay now waits a moment for the seat
// (lib/signalSerial.js waitForSeat), per target peer.
// Real socket/handlers.js + serverVoiceHandlers.js on the fake db, real socket.io.
// Run from frontend/: node backend/test/serverVoiceSignalSeatLag.integration.test.cjs
const B = require("path").join(__dirname, "..");
process.env.JWT_SECRET = "x".repeat(32);
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "p";
process.env.NODE_ENV = "test";
process.env.LIVEKIT_URL = "ws://127.0.0.1:9";
process.env.LIVEKIT_API_KEY = "k";
process.env.LIVEKIT_API_SECRET = "y".repeat(48);
const path = require("path");
const assert = require("node:assert/strict");
const http = require("http");
const { createFakeSupabase } = require(B + "/test/fakeSupabase.cjs");
const USERS = { alice: { id: "u-alice", username: "alice" }, bob: { id: "u-bob", username: "bob" } };
const db = createFakeSupabase({
  users: Object.values(USERS).map((u) => ({ ...u, blocked_users: [] })),
  servers: [{ id: "srv-1", owner_id: "u-alice", afk_channel_id: null, afk_timeout_seconds: 300, community_enabled: false, rules_text: "" }],
  server_channels: [{ id: "ch-voice", server_id: "srv-1", type: "voice", name: "General" }],
  server_members: [{ server_id: "srv-1", user_id: "u-alice" }, { server_id: "srv-1", user_id: "u-bob" }],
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
perms.resolveChannelPermissions = async () => ({ isMember: true, isOwner: false, bits: VOICE });
perms.resolveMemberPermissions = async () => ({ isMember: true, isOwner: false, bits: VOICE });
const lk = [];
const ve = require(B + "/lib/serverVoiceEnforce");
ve._setRoomServiceForTest({
  removeParticipant: async (room, identity, o) => void lk.push({ t: Date.now(), op: "remove", room, identity, revoke: o?.revokeTokenTs != null }),
  updateParticipant: async () => {}, deleteRoom: async () => {}, listParticipants: async () => [],
});
const { Server } = require(require.resolve("socket.io", { paths: [B] }));
const { io: ioClient } = require(path.join(B, "../node_modules/socket.io-client"));
const { registerSocketHandlers } = require(B + "/socket/handlers");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { activeServerVoiceCalls } = require(B + "/runtime/sharedState");

(async () => {
  const server = http.createServer();
  const io = new Server(server, { cors: { origin: "*" } });
  io.use((s, next) => { const u = USERS[s.handshake.auth?.as]; if (!u) return next(new Error("x")); s.user = { ...u }; next(); });
  registerSocketHandlers(io);
  await new Promise((r) => server.listen(0, r));
  const port = server.address().port;
  const conn = async (as) => { const s = ioClient(`http://127.0.0.1:${port}`, { auth: { as }, transports: ["websocket"], reconnection: false, forceNew: true }); await new Promise((r, j) => { s.once("connect", r); s.once("connect_error", j); }); await sleep(50); return s; };
  const join = (s) => new Promise((r) => { s.once("server:voice:joined", r); s.emit("server:voice:join", { serverId: "srv-1", channelId: "ch-voice" }); });
  const alice = await conn("alice");
  const bob = await conn("bob");
  await join(alice);
  await join(bob);
  await sleep(50);

  const bobGot = [];
  bob.on("server:voice:offer", (p) => bobGot.push(["offer", p.fromUserId, Boolean(p.fromUser?.id)]));
  bob.on("server:voice:ice", (p) => bobGot.push(["ice", p.candidate.candidate, Date.now()]));
  const aliceGot = [];
  alice.on("server:voice:answer", (p) => aliceGot.push(["answer", p.fromUserId]));
  alice.on("server:voice:ice", (p) => aliceGot.push(["ice", p.candidate.candidate]));

  const call = activeServerVoiceCalls.get("ch-voice");
  const bobEntry = [...call.participants.entries()].find(([k, v]) => String(k) === "u-bob" || String(v?.member?.id ?? v?.id) === "u-bob");
  assert.ok(bobEntry, "bob is seated");

  // 1) This node's copy of the call does not show bob's seat yet (it was written
  //    on the other node): alice's offer and candidates wait for it, in order.
  call.participants.delete(bobEntry[0]);
  alice.emit("server:voice:offer", { channelId: "ch-voice", toUserId: "u-bob", offer: { type: "offer", sdp: "v=0" } });
  alice.emit("server:voice:ice", { channelId: "ch-voice", toUserId: "u-bob", candidate: { candidate: "a1" } });
  alice.emit("server:voice:ice", { channelId: "ch-voice", toUserId: "u-bob", candidate: { candidate: "a2" } });
  await sleep(300);
  assert.deepEqual(bobGot, [], "nothing relayed while bob's seat is not visible here");
  call.participants.set(bobEntry[0], bobEntry[1]); // the replicated seat lands
  await sleep(200);
  assert.deepEqual(
    bobGot.map((e) => e.slice(0, 2)),
    [["offer", "u-alice"], ["ice", "a1"], ["ice", "a2"]],
    "offer and candidates delivered in order once the seat is here"
  );
  assert.equal(bobGot[0][2], true, "the offer still carries alice's seat profile");
  console.log("PASS signals wait for a lagging replicated seat instead of being dropped");

  // 2) The sender's own seat check waits the same way.
  call.participants.delete(bobEntry[0]);
  bob.emit("server:voice:answer", { channelId: "ch-voice", toUserId: "u-alice", answer: { type: "answer", sdp: "v=0" } });
  bob.emit("server:voice:ice", { channelId: "ch-voice", toUserId: "u-alice", candidate: { candidate: "b1" } });
  await sleep(150);
  assert.deepEqual(aliceGot, []);
  call.participants.set(bobEntry[0], bobEntry[1]);
  await sleep(200);
  assert.deepEqual(aliceGot, [["answer", "u-bob"], ["ice", "b1"]]);
  console.log("PASS the sender seat check waits too");

  // 3) A target that never sits down is still refused, and waiting for it never
  //    holds up this socket's signals to the people who are seated.
  bobGot.length = 0;
  const t0 = Date.now();
  alice.emit("server:voice:ice", { channelId: "ch-voice", toUserId: "u-nobody", candidate: { candidate: "lost" } });
  alice.emit("server:voice:ice", { channelId: "ch-voice", toUserId: "u-bob", candidate: { candidate: "a3" } });
  await sleep(150);
  assert.deepEqual(bobGot.map((e) => e[1]), ["a3"], "the seated peer is not held up by the missing one");
  assert.ok(bobGot[0][2] - t0 < 150, "relayed without waiting");
  await sleep(2300);
  assert.deepEqual(bobGot.map((e) => e[1]), ["a3"], "a signal to someone not in the call is never relayed");
  console.log("PASS an unseated target is refused without blocking the others");

  console.log("serverVoiceSignalSeatLag.integration: 3 checks passed");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
