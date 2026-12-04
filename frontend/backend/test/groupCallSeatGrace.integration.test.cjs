"use strict";
// Voice reliability follow-up (Dec 2026): a group call seat after a socket drop.
//  1. A ~10 s drop (production grace, 45 s): the seat, the peers' links and the
//     signaling survive. The reconnecting socket gets `group:call:resumed`
//     { rejoin: true } (no join sounds anywhere) and its replayed ICE / the
//     peer's offer are relayed again.
//  2. A drop longer than the grace: the seat goes, the others get
//     group:call:left { reason: "disconnected" }. Coming back, `resumed`
//     { rejoin: false } and a new seat (the peers offer on participant-joined).
//  3. The seat belongs to the socket that took it: another tab of the same
//     account staying connected no longer keeps a dead call socket's seat
//     forever (ghost participant), and that other tab going away never starts
//     a grace for the seat.
//  4. A resume seen through the replicated holder (the other node) keeps the
//     seat although this node's timer runs out.
// Real socket/handlers.js + groupHandlers.js on the fake db, real socket.io.
// Run from frontend/: node backend/test/groupCallSeatGrace.integration.test.cjs
const B = require("path").join(__dirname, "..");
process.env.JWT_SECRET = "x".repeat(32);
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "p";
process.env.NODE_ENV = "test";
delete process.env.GROUP_CALL_SEAT_GRACE_MS;
const path = require("path");
const assert = require("node:assert/strict");
const http = require("http");
const { createFakeSupabase } = require(B + "/test/fakeSupabase.cjs");
const USERS = { alice: { id: "u-alice", username: "alice" }, bob: { id: "u-bob", username: "bob" } };
const GROUP = "g-team";
const db = createFakeSupabase({
  users: Object.values(USERS).map((u) => ({ ...u, blocked_users: [], dm_privacy: "everyone" })),
  friendships: [],
  groups: [{ id: GROUP, name: "Team", owner_id: "u-alice" }],
  group_members: [
    { group_id: GROUP, user_id: "u-alice", role: "owner" },
    { group_id: GROUP, user_id: "u-bob", role: "member" },
  ],
  group_calls: [],
  group_call_participants: [],
  group_messages: [],
  server_members: [],
});
{
  const proto = Object.getPrototypeOf(db.from("__p__"));
  for (const m of ["lt", "lte", "range", "contains", "filter", "match", "returns", "abortSignal", "like", "overlaps", "textSearch", "ilike", "not", "is", "gt", "gte", "neq"]) if (!proto[m]) proto[m] = function () { return this; };
  const syncThen = proto.then;
  proto.then = function (res, rej) { return Promise.resolve().then(() => new Promise((a, b) => syncThen.call(this, a, b))).then(res, rej); };
}
db.rpc = async () => ({ data: null, error: null });
db.storage = { from: () => ({ upload: async () => ({}), getPublicUrl: () => ({ data: { publicUrl: "" } }) }) };
const stub = (rel, ex) => { const p = require.resolve(B + "/" + rel); require.cache[p] = { id: p, filename: p, loaded: true, exports: ex }; };
stub("db/supabase", db);
const noop = new Proxy({}, { get: () => async () => ({ ok: true }) });
stub("lib/webPush", noop); stub("lib/voipPush", noop);
const { Server } = require(require.resolve("socket.io", { paths: [B] }));
const { io: ioClient } = require(path.join(B, "../node_modules/socket.io-client"));
const { registerSocketHandlers } = require(B + "/socket/handlers");
const { activeGroupCalls } = require(B + "/runtime/sharedState");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms, label) {
  const until = Date.now() + ms;
  for (;;) {
    if (fn()) return;
    if (Date.now() > until) throw new Error(`timed out: ${label}`);
    await sleep(20);
  }
}

(async () => {
  const server = http.createServer();
  const io = new Server(server, { cors: { origin: "*" } });
  io.use((s, next) => { const u = USERS[s.handshake.auth?.as]; if (!u) return next(new Error("x")); s.user = { ...u }; next(); });
  registerSocketHandlers(io);
  await new Promise((r) => server.listen(0, r));
  const port = server.address().port;
  const conn = async (as) => {
    const s = ioClient(`http://127.0.0.1:${port}`, { auth: { as }, transports: ["websocket"], reconnection: false, forceNew: true });
    s.log = [];
    s.onAny((event, payload) => s.log.push({ event, payload }));
    await new Promise((r, j) => { s.once("connect", r); s.once("connect_error", j); });
    await sleep(60);
    return s;
  };
  const got = (s, event, pred = () => true) => s.log.filter((e) => e.event === event && pred(e.payload || {}));
  const once = (s, event) => new Promise((r) => s.once(event, r));
  const inCall = (uid) => Boolean(activeGroupCalls.get(GROUP)?.participants?.has(uid));

  const alice = await conn("alice");
  let bob = await conn("bob");
  alice.emit("groups:rejoin", [GROUP]);
  bob.emit("groups:rejoin", [GROUP]);
  await sleep(80);
  alice.emit("group:call:start", { groupId: GROUP, callType: "voice" });
  await waitFor(() => activeGroupCalls.has(GROUP), 2000, "call started");
  bob.emit("group:call:join", { groupId: GROUP, callType: "voice" });
  await waitFor(() => inCall("u-bob"), 2000, "bob joined");
  await sleep(100);
  assert.equal(activeGroupCalls.get(GROUP).holders?.["u-bob"], bob.id, "bob's call socket holds his seat");

  // ---- 1) ~10 s drop with the production grace ---------------------------------
  alice.log.length = 0;
  bob.disconnect();
  await sleep(10_000);
  assert.ok(inCall("u-bob"), "bob still holds his seat 10 s after the drop");
  assert.equal(got(alice, "group:call:left").length, 0, "alice was not told bob left");
  bob = await conn("bob");
  const resumed = once(bob, "group:call:resumed");
  bob.emit("group:call:resume", { groupId: GROUP });
  const r1 = await Promise.race([resumed, sleep(2000).then(() => null)]);
  assert.ok(r1, "the reconnecting socket gets group:call:resumed");
  assert.equal(r1.rejoin, true, "seat kept: rejoin true");
  assert.deepEqual(r1.participants, ["u-alice"], "roster in the answer");
  assert.equal(activeGroupCalls.get(GROUP).holders?.["u-bob"], bob.id, "the new socket holds the seat");
  // Links heal: bob replays his candidates, alice's restart offer reaches the new socket.
  bob.emit("group:call:ice", { groupId: GROUP, toUserId: "u-alice", candidate: { candidate: "bob-replayed" } });
  alice.emit("group:call:offer", { groupId: GROUP, toUserId: "u-bob", offer: { type: "offer", sdp: "v=0" } });
  alice.emit("group:call:ice", { groupId: GROUP, toUserId: "u-bob", candidate: { candidate: "alice-1" } });
  await waitFor(() => got(alice, "group:call:ice").length && got(bob, "group:call:ice").length, 2000, "signals relayed");
  assert.equal(got(alice, "group:call:ice")[0].payload.candidate.candidate, "bob-replayed", "bob's replayed ICE reached alice");
  assert.equal(got(bob, "group:call:offer").length, 1, "alice's offer reached bob's new socket");
  assert.equal(got(alice, "group:call:participant-joined").length, 0, "no join (sound) for a kept seat");
  assert.equal(got(alice, "group:call:left").length, 0, "no leave either");
  console.log("PASS a 10 s drop keeps the seat; resume answers rejoin, replayed ICE and offers flow");

  // ---- 2) drop longer than the grace ------------------------------------------------
  process.env.GROUP_CALL_SEAT_GRACE_MS = "1500";
  alice.log.length = 0;
  bob.disconnect();
  await sleep(700);
  assert.ok(inCall("u-bob"), "within the grace");
  await waitFor(() => !inCall("u-bob"), 3000, "seat dropped after the grace");
  await waitFor(() => got(alice, "group:call:left", (p) => p.userId === "u-bob").length === 1, 2000, "alice told");
  assert.equal(got(alice, "group:call:left")[0].payload.reason, "disconnected");
  assert.ok(inCall("u-alice"), "the call stays up for alice");
  bob = await conn("bob");
  alice.log.length = 0;
  const resumed2 = once(bob, "group:call:resumed");
  bob.emit("group:call:resume", { groupId: GROUP });
  const r2 = await Promise.race([resumed2, sleep(2000).then(() => null)]);
  assert.ok(r2 && r2.rejoin === false && !r2.ended, "seat lost: rejoin false, call still running");
  await waitFor(() => inCall("u-bob"), 2000, "bob seated again");
  await waitFor(() => got(alice, "group:call:participant-joined", (p) => p.fromUserId === "u-bob").length === 1, 2000, "alice offers again");
  await waitFor(() => got(bob, "group:call:participants").length === 1, 2000, "bob gets the roster");
  const evOrder = bob.log.map((e) => e.event).filter((e) => e === "group:call:resumed" || e === "group:call:participant-joined");
  assert.equal(evOrder[0], "group:call:resumed", "resumed arrives before the new seat's events");
  console.log("PASS a drop past the grace removes the seat (others told), resume takes a new one");

  // ---- 3) per-socket seat: another tab of the same account ------------------------
  const bobTab2 = await conn("bob"); // not in the call
  alice.log.length = 0;
  bobTab2.disconnect(); // a tab that does not hold the seat goes away
  await sleep(2200);
  assert.ok(inCall("u-bob"), "another tab closing never starts a grace for the seat");
  const bobTab3 = await conn("bob"); // stays connected
  bob.disconnect(); // the call socket dies for good
  await waitFor(() => !inCall("u-bob"), 3500, "ghost seat dropped although another tab is connected");
  assert.ok(bobTab3.connected, "the other tab is still connected");
  await waitFor(() => got(alice, "group:call:left", (p) => p.userId === "u-bob").length >= 1, 2000, "alice told");
  await sleep(100);
  assert.equal(got(alice, "group:call:left", (p) => p.userId === "u-bob").length, 1, "alice told once");
  console.log("PASS the seat belongs to its socket: no ghost with another tab open, no drop from a non-holder tab");

  // ---- 4) resumed on the other node (replicated holder) -----------------------------
  bob = await conn("bob");
  bob.emit("group:call:resume", { groupId: GROUP });
  await waitFor(() => inCall("u-bob"), 2000, "bob back in the call");
  await sleep(100);
  bob.disconnect();
  await sleep(200);
  activeGroupCalls.get(GROUP).holders["u-bob"] = "pc-node-socket"; // the PC node's resume, replicated
  await sleep(2000);
  assert.ok(inCall("u-bob"), "a resume elsewhere keeps the seat when this node's grace runs out");
  console.log("PASS the grace timer honours a resume on the other node");

  console.log("groupCallSeatGrace.integration: 4 checks passed");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
