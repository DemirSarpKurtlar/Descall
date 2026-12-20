"use strict";
// Ortak beyaz tahta: real socket/handlers.js + whiteboardHandlers.js on the fake db, real
// socket.io + socket.io-client. DM, group and server voice scopes, refusals for people
// outside the call, a hidden channel, another server's id, rate / size caps, late join,
// undo echo, leave / call end cleanup.
// Run from frontend/: node backend/test/whiteboard.integration.test.cjs
const B = require("path").join(__dirname, "..");
process.env.JWT_SECRET = "x".repeat(32);
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "p";
process.env.NODE_ENV = "test";
process.env.WB_VIEWER_GRACE_MS = "200";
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
    { id: "srv-2", owner_id: "u-carol", afk_channel_id: null, afk_timeout_seconds: 300, community_enabled: false, rules_text: "" },
  ],
  server_channels: [{ id: "ch-voice", server_id: "srv-1", type: "voice", name: "sohbet" }],
  server_members: ["u-alice", "u-bob", "u-dave"].map((user_id) => ({ server_id: "srv-1", user_id })),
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
// dave sits in the channel (moved there) but cannot VIEW it.
const bitsFor = (uid) => (uid === "u-dave" ? P.CONNECT | P.SPEAK : VOICE);
perms.resolveChannelPermissions = async (_db, serverId, uid) => ({ isMember: serverId === "srv-1" && uid !== "u-carol", isOwner: false, bits: BigInt(bitsFor(uid)) });
perms.resolveMemberPermissions = async (_db, serverId, uid) => ({ isMember: serverId === "srv-1" && uid !== "u-carol", isOwner: false, bits: BigInt(bitsFor(uid)) });
const ve = require(B + "/lib/serverVoiceEnforce");
ve._setRoomServiceForTest({ removeParticipant: async () => {}, updateParticipant: async () => {}, deleteRoom: async () => {}, listParticipants: async () => [] });
const { Server } = require(require.resolve("socket.io", { paths: [B] }));
const { io: ioClient } = require(path.join(B, "../node_modules/socket.io-client"));
const { registerSocketHandlers } = require(B + "/socket/handlers");
const dmCallLog = require(B + "/lib/dmCallLog");
const { activeGroupCalls, activeServerVoiceCalls } = require(B + "/runtime/sharedState");
const wbStore = require(B + "/lib/whiteboard");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const DM = (peer) => ({ kind: "dm", peerId: USERS[peer].id });
const GROUP = { kind: "group", groupId: "g-1" };
const SRV = { kind: "server", serverId: "srv-1", channelId: "ch-voice" };
const pen = (id, pts = [10, 10, 0.5]) => ({ t: "begin", id, tool: "pen", color: "#7C97FF", pts });

(async () => {
  const server = http.createServer();
  const io = new Server(server, { cors: { origin: "*" } });
  io.use((s, next) => { const u = USERS[s.handshake.auth?.as]; if (!u) return next(new Error("x")); s.user = { ...u }; next(); });
  registerSocketHandlers(io);
  await new Promise((r) => server.listen(0, r));
  const port = server.address().port;
  const conn = async (as) => {
    const s = ioClient(`http://127.0.0.1:${port}`, { auth: { as }, transports: ["websocket"], reconnection: false, forceNew: true });
    await new Promise((r, j) => { s.once("connect", r); s.once("connect_error", j); });
    s.seen = [];
    for (const ev of ["wb:opened", "wb:ops", "wb:viewers", "wb:closed", "wb:cursor"]) s.on(ev, (p) => s.seen.push([ev, p]));
    await sleep(40);
    return s;
  };
  const ask = (s, ev, payload) => new Promise((r) => s.emit(ev, payload, r));
  const alice = await conn("alice");
  const bob = await conn("bob");
  const carol = await conn("carol");
  const dave = await conn("dave");
  const clear = () => { for (const s of [alice, bob, carol, dave]) s.seen.length = 0; };
  let checks = 0;
  const pass = (m) => { checks += 1; console.log(`PASS ${m}`); };

  // 1) no call -> no board
  assert.equal((await ask(alice, "wb:open", { scope: DM("bob") })).code, "NOT_IN_CALL");
  assert.equal((await ask(alice, "wb:open", { scope: { kind: "dm" } })).code, "BAD_SCOPE");
  pass("a board needs a call");

  // 2) DM call: open, invite, join, draw, late snapshot, outsiders refused
  dmCallLog.ensureActiveDmCall({ userId: USERS.alice.id, peerId: USERS.bob.id });
  const opened = await ask(alice, "wb:open", { scope: DM("bob") });
  assert.equal(opened.ok, true);
  assert.equal(opened.created, true);
  assert.equal(opened.meta.startedBy.id, "u-alice");
  await sleep(60);
  assert.ok(bob.seen.some(([ev, p]) => ev === "wb:opened" && p.key === opened.meta.key), "bob is invited");
  assert.ok(!carol.seen.length, "carol hears nothing");
  const drawn = await ask(alice, "wb:ops", { scope: DM("bob"), ops: [pen("a-0001"), { t: "add", id: "a-0001", pts: [20, 20, 0.6] }, { t: "end", id: "a-0001" }] });
  assert.equal(drawn.ok, true);
  assert.equal(drawn.z["a-0001"], 1);
  assert.deepEqual(drawn.hist, { u: 1, r: 0 });
  await sleep(60);
  const bobOps = bob.seen.filter(([ev]) => ev === "wb:ops").flatMap(([, p]) => p.ops.map((o) => o.t));
  assert.deepEqual(bobOps, ["begin", "add", "end"]);
  assert.ok(!alice.seen.some(([ev]) => ev === "wb:ops"), "the sender does not get its own strokes back");
  const late = await ask(bob, "wb:open", { scope: DM("alice") });
  assert.equal(late.created, false);
  assert.equal(late.board.items.length, 1);
  assert.deepEqual(late.board.items[0].pts, [10, 10, 0.5, 20, 20, 0.6]);
  assert.deepEqual(late.meta.viewers.sort(), ["u-alice", "u-bob"]);
  const outsider = await ask(carol, "wb:ops", { scope: DM("alice"), ops: [pen("c-0001")] });
  assert.equal(outsider.code, "NOT_IN_CALL");
  assert.equal((await ask(carol, "wb:state", { scope: DM("bob") })).code, "NOT_IN_CALL");
  pass("DM: invite, strokes to the peer only, late joiner snapshot, outsider refused");

  // 3) ownership + undo echo + cursor
  clear();
  const steal = await ask(bob, "wb:ops", { scope: DM("alice"), ops: [{ t: "add", id: "a-0001", pts: [1, 1, 1] }] });
  assert.equal(steal.rejected[0].code, "NOT_OPEN");
  await ask(bob, "wb:ops", { scope: DM("alice"), ops: [{ t: "erase", ids: ["a-0001"] }] });
  const und = await ask(bob, "wb:ops", { scope: DM("alice"), ops: [{ t: "undo" }] });
  assert.equal(und.applied[0].t, "restore");
  await sleep(60);
  assert.ok(alice.seen.some(([ev, p]) => ev === "wb:ops" && p.ops[0].t === "restore"), "undo goes to everyone");
  assert.ok(bob.seen.some(([ev, p]) => ev === "wb:ops" && p.ops[0].t === "restore"), "including the sender's devices");
  bob.emit("wb:cursor", { scope: DM("alice"), x: 400, y: 300 });
  await sleep(60);
  assert.ok(alice.seen.some(([ev, p]) => ev === "wb:cursor" && p.by === "u-bob" && p.x === 400), "cursor relayed");
  pass("only the author extends a stroke; undo echoes; cursors relay");

  // 4) caps
  const big = await ask(alice, "wb:ops", { scope: DM("bob"), ops: new Array(40).fill({ t: "undo" }) });
  assert.equal(big.code, "BAD_OPS", "too many ops in one message");
  const huge = await ask(alice, "wb:ops", { scope: DM("bob"), ops: [{ t: "begin", id: "a-big1", tool: "pen", color: "#FFFFFF", pts: new Array(240 * 3).fill(123.456789) }, ...new Array(30).fill({ t: "set", id: "a-big1", text: "y".repeat(2000) })] });
  assert.equal(huge.code, "TOO_LARGE");
  let limited = 0;
  await Promise.all(Array.from({ length: 90 }, (_, i) => ask(alice, "wb:ops", { scope: DM("bob"), ops: [{ t: "end", id: "a-0001" }] }).then((r) => { if (r.code === "RATE_LIMITED") limited += 1; })));
  assert.ok(limited > 0, "a burst is rate limited");
  pass("message size, op count and rate caps");

  // 5) DM call end drops the board
  clear();
  await new Promise((r) => alice.emit("call:end", { toUserId: USERS.bob.id }, r));
  await sleep(120);
  assert.equal(wbStore.get(opened.meta.key), null);
  assert.ok(bob.seen.some(([ev, p]) => ev === "wb:closed" && p.reason === "call_ended"));
  pass("DM call end closes the board");

  // 6) group call: participants only; leaving as the last viewer closes it
  activeGroupCalls.set("g-1", { participants: new Set(["u-alice", "u-bob"]), allParticipants: new Set(["u-alice", "u-bob"]) });
  const g = await ask(bob, "wb:open", { scope: GROUP });
  assert.equal(g.ok, true);
  assert.equal((await ask(carol, "wb:open", { scope: GROUP })).code, "NOT_IN_CALL");
  await ask(alice, "wb:open", { scope: GROUP });
  clear();
  assert.equal((await ask(bob, "wb:leave", { scope: GROUP })).closed, false, "alice still watches");
  await sleep(60);
  assert.ok(alice.seen.some(([ev, p]) => ev === "wb:viewers" && p.viewers.join() === "u-alice"));
  assert.equal((await ask(alice, "wb:leave", { scope: GROUP })).closed, true);
  await sleep(60);
  assert.ok(bob.seen.some(([ev]) => ev === "wb:closed"));
  activeGroupCalls.delete("g-1");
  pass("group: participants only, last viewer closes");

  // 7) server voice: seated + VIEW only, server id must match, hidden channel member gets nothing
  const join = (s) => new Promise((r) => { s.once("server:voice:joined", r); s.emit("server:voice:join", { serverId: "srv-1", channelId: "ch-voice" }); });
  await join(alice);
  await join(bob);
  activeServerVoiceCalls.get("ch-voice").participants.set("u-dave", { id: "u-dave" });
  clear();
  assert.equal((await ask(carol, "wb:open", { scope: SRV })).code, "NOT_IN_CALL", "not seated");
  assert.equal((await ask(alice, "wb:open", { scope: { kind: "server", serverId: "srv-2", channelId: "ch-voice" } })).code, "NOT_IN_CALL", "another server's id");
  assert.equal((await ask(dave, "wb:open", { scope: SRV })).code, "NOT_IN_CALL", "seated without VIEW");
  const s1 = await ask(alice, "wb:open", { scope: SRV });
  assert.equal(s1.ok, true);
  await ask(alice, "wb:ops", { scope: SRV, ops: [pen("s-0001")] });
  await sleep(80);
  assert.ok(bob.seen.some(([ev]) => ev === "wb:opened") && bob.seen.some(([ev]) => ev === "wb:ops"), "seated viewer gets the board");
  assert.ok(!dave.seen.length, "a member who cannot VIEW the channel gets nothing");
  pass("server voice: seated members who can VIEW the channel only");

  // 8) leaving the voice channel; the last one out ends the board; a dropped socket has a grace
  await ask(bob, "wb:open", { scope: SRV });
  clear();
  bob.emit("server:voice:leave", { serverId: "srv-1", channelId: "ch-voice" });
  await sleep(120);
  const sess = wbStore.get("server:ch-voice");
  assert.ok(sess, "board survives one leaver");
  assert.deepEqual(wbStore.viewerIds(sess), ["u-alice"]);
  alice.disconnect();
  await sleep(60);
  assert.ok(wbStore.get("server:ch-voice"), "kept during the grace");
  await sleep(300);
  activeServerVoiceCalls.get("ch-voice")?.participants.delete("u-dave");
  assert.equal(wbStore.get("server:ch-voice"), null, "dropped after the grace");
  pass("leave keeps the board for the others; a lost socket is dropped after the grace");

  console.log(`whiteboard.integration: ${checks} checks passed`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
