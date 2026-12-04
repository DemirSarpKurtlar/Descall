"use strict";

/**
 * Voice reliability follow-up (Dec 2026): a call seat written on one node is on
 * the other node's copy of the call at once, not on the next replication watch
 * tick (250 ms in production). Signal relays check seats against their own
 * node's copy (lib/signalSerial.js waitForSeat), so the existing member's first
 * offer and candidates waited (or, before waitForSeat, were dropped) while the
 * seat was in flight.
 *
 * Two backend nodes in one process (as clusterTwoNodes.integration.test.cjs),
 * sharing the fake Key Value, with the watch tick slowed to 5 s: only the
 * immediate publish of a seat write (lib/callSeatSync.js -> replica `touch`)
 * can bring the seat over in time.
 *  1. group call: join on B visible on A, leave on B gone on A, well under 250 ms
 *  2. server voice: a seat taken on B visible on A, well under 250 ms
 *  3. touching an unchanged call publishes nothing (no extra KV / pub-sub load)
 *
 * Run: node test/clusterSeatPublish.integration.test.cjs
 */

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
process.env.NODE_ENV = "test";
for (const [k, v] of Object.entries({
  DESCALL_CLUSTER_BEAT_MS: "80",
  DESCALL_CLUSTER_ALIVE_TTL_MS: "400",
  DESCALL_CLUSTER_LEADER_TTL_MS: "400",
  DESCALL_CLUSTER_METRICS_MS: "200",
  DESCALL_CLUSTER_WATCH_MS: "5000",
})) process.env[k] = v;

const path = require("path");
const http = require("http");
const { createFakeSupabase } = require("./fakeSupabase.cjs");
const { createFakeRedisServer } = require("./fakeRedis.cjs");

const BACKEND = path.join(__dirname, "..");
const USERS = {
  alice: { id: "u-alice", username: "alice" },
  bob: { id: "u-bob", username: "bob" },
};
const GROUP = "g-team";
const LIMIT_MS = 120;

const fakeSupabase = createFakeSupabase({
  users: Object.values(USERS).map((u) => ({ ...u, blocked_users: [], active_sessions: [{ id: `s-${u.username}` }], dm_privacy: "everyone" })),
  friendships: [],
  groups: [{ id: GROUP, name: "Team", owner_id: USERS.alice.id }],
  group_members: [
    { group_id: GROUP, user_id: USERS.alice.id, role: "owner" },
    { group_id: GROUP, user_id: USERS.bob.id, role: "member" },
  ],
  group_calls: [],
  group_call_participants: [],
  group_messages: [],
  servers: [{ id: "srv-1", owner_id: USERS.alice.id, afk_channel_id: null, afk_timeout_seconds: 300, community_enabled: false, rules_text: "" }],
  server_channels: [{ id: "ch-voice", server_id: "srv-1", type: "voice", name: "General" }],
  server_members: [{ server_id: "srv-1", user_id: USERS.alice.id }, { server_id: "srv-1", user_id: USERS.bob.id }],
});
{
  const proto = Object.getPrototypeOf(fakeSupabase.from("__probe__"));
  for (const m of ["lt", "lte", "range", "contains", "filter", "match", "returns", "abortSignal", "like", "overlaps", "textSearch", "ilike", "not", "is", "gt", "gte", "neq"]) {
    if (!proto[m]) proto[m] = function () { return this; };
  }
  const syncThen = proto.then;
  proto.then = function (resolve, reject) {
    return Promise.resolve().then(() => new Promise((res, rej) => syncThen.call(this, res, rej))).then(resolve, reject);
  };
}
fakeSupabase.rpc = async () => ({ data: null, error: null });
fakeSupabase.storage = { from: () => ({ upload: async () => ({ data: null, error: null }), getPublicUrl: () => ({ data: { publicUrl: "" } }) }) };

const kvServer = createFakeRedisServer();
const asyncNoop = new Proxy({}, { get: () => async () => ({ ok: true }) });

function stub(rel, exportsObj) {
  const p = require.resolve(rel);
  require.cache[p] = { id: p, filename: p, loaded: true, exports: exportsObj };
}

function freshGraph() {
  for (const k of Object.keys(require.cache)) {
    if (!k.startsWith(BACKEND)) continue;
    if (k.includes(`${path.sep}node_modules${path.sep}`)) continue;
    if (k.endsWith("fakeSupabase.cjs") || k.endsWith("fakeRedis.cjs")) continue;
    delete require.cache[k];
  }
  stub("../db/supabase", fakeSupabase);
  stub("../lib/webPush", asyncNoop);
  stub("../lib/voipPush", asyncNoop);
}

const express = require("express");
const { Server } = require("socket.io");
const { io: ioClient } = require(path.join(BACKEND, "../node_modules/socket.io-client"));

function assert(cond, msg) {
  if (!cond) throw new Error("FAIL: " + msg);
  console.log("  ok -", msg);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms, label, step = 20) {
  const until = Date.now() + ms;
  for (;;) {
    if (fn()) return true;
    if (Date.now() > until) throw new Error(`FAIL: timed out waiting for ${label}`);
    await sleep(step);
  }
}
/** Time from `startCond` true to `endCond` true, polling every 2 ms. */
async function lagBetween(startCond, endCond, ms, label) {
  await waitFor(startCond, ms, `${label} (written)`, 1);
  const t0 = Date.now();
  await waitFor(endCond, ms, `${label} (replicated)`, 1);
  return Date.now() - t0;
}

async function startNode({ id, role }) {
  freshGraph();
  process.env.DESCALL_NODE_ID = id;
  process.env.DESCALL_NODE_ROLE = role;
  process.env.DESCALL_NODE_PUBLIC_URL = `http://${id}.test`;
  const perms = require("../lib/serverPermissions");
  const P = perms.Permissions;
  const VOICE = P.VIEW_CHANNEL | P.CONNECT | P.SPEAK;
  perms.resolveChannelPermissions = async () => ({ isMember: true, isOwner: false, bits: VOICE });
  perms.resolveMemberPermissions = async () => ({ isMember: true, isOwner: false, bits: VOICE });
  const cluster = require("../lib/cluster");
  cluster.useRedisFactory((_url, opts) => kvServer.createClient(opts));
  const state = require("../runtime/sharedState");
  const { registerSocketHandlers } = require("../socket/handlers");
  const app = express();
  const server = http.createServer(app);
  const io = new Server(server, { cors: { origin: "*" } });
  const adapter = cluster.socketAdapter();
  if (adapter) io.adapter(adapter);
  app.set("io", io);
  io.use((socket, next) => {
    const u = USERS[socket.handshake.auth?.as];
    if (!u) return next(new Error("unknown test user"));
    socket.user = { ...u, sid: `s-${u.username}` };
    next();
  });
  registerSocketHandlers(io);
  cluster.start({ io, state });
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  return {
    id,
    cluster,
    state,
    io,
    port,
    async close() {
      await cluster.stop({ graceful: true });
      io.close();
      await new Promise((r) => server.close(() => r()));
    },
  };
}

const openSockets = new Set();
async function device(node, as) {
  const s = ioClient(`http://127.0.0.1:${node.port}`, { auth: { as, presence: 2 }, transports: ["websocket"], reconnection: false, forceNew: true });
  openSockets.add(s);
  await new Promise((resolve, reject) => {
    s.once("connect", resolve);
    s.once("connect_error", reject);
  });
  await sleep(150);
  return s;
}

async function run() {
  const A = await startNode({ id: "render", role: "primary" });
  const Bn = await startNode({ id: "pc-test", role: "secondary" });
  try {
    await waitFor(() => A.cluster.enabled() && Bn.cluster.enabled(), 8000, "both nodes on the KV");
    await sleep(300);
    const alice = await device(A, "alice");
    const bob = await device(Bn, "bob");

    console.log("1. group call seats");
    alice.emit("group:call:start", { groupId: GROUP, callType: "voice" });
    await waitFor(() => Bn.state.activeGroupCalls.has(GROUP), 3000, "B has the call (Map.set, immediate)");
    const inA = (uid) => Boolean(A.state.activeGroupCalls.get(GROUP)?.participants?.has(uid));
    const inB = (uid) => Boolean(Bn.state.activeGroupCalls.get(GROUP)?.participants?.has(uid));
    bob.emit("group:call:join", { groupId: GROUP, callType: "voice" });
    const joinLag = await lagBetween(() => inB(USERS.bob.id), () => inA(USERS.bob.id), 3000, "bob's group seat");
    console.log(`  bob's seat written on B reached A in ${joinLag} ms`);
    assert(joinLag < LIMIT_MS, `group join seat replicated in < ${LIMIT_MS} ms (watch tick is 5 s)`);
    assert(A.state.activeGroupCalls.get(GROUP).holders?.[USERS.bob.id] === bob.id, "the seat holder travels with the call");

    console.log("3. an unchanged call is not published again");
    await sleep(50);
    const before = Bn.cluster.replicator.stats.published;
    Bn.cluster.touch("groupCalls", GROUP);
    Bn.cluster.touch("groupCalls", GROUP);
    await sleep(50);
    assert(Bn.cluster.replicator.stats.published === before, "touching an unchanged seat sends nothing");

    bob.emit("group:call:leave", { groupId: GROUP });
    const leaveLag = await lagBetween(() => !inB(USERS.bob.id), () => !inA(USERS.bob.id), 3000, "bob's group leave");
    console.log(`  bob's leave on B reached A in ${leaveLag} ms`);
    assert(leaveLag < LIMIT_MS, `group leave replicated in < ${LIMIT_MS} ms`);

    console.log("2. server voice seats");
    const seated = (node, uid) => {
      const call = node.state.activeServerVoiceCalls.get("ch-voice");
      if (!call?.participants) return false;
      for (const [k, v] of call.participants) if (String(k) === uid || String(v?.id) === uid) return true;
      return false;
    };
    alice.emit("server:voice:join", { serverId: "srv-1", channelId: "ch-voice" });
    await waitFor(() => seated(A, USERS.alice.id) && seated(Bn, USERS.alice.id), 3000, "alice seated on both");
    bob.emit("server:voice:join", { serverId: "srv-1", channelId: "ch-voice" });
    const voiceLag = await lagBetween(() => seated(Bn, USERS.bob.id), () => seated(A, USERS.bob.id), 3000, "bob's voice seat");
    console.log(`  bob's voice seat written on B reached A in ${voiceLag} ms`);
    assert(voiceLag < LIMIT_MS, `server voice seat replicated in < ${LIMIT_MS} ms`);
  } finally {
    for (const s of openSockets) s.close();
    await Bn.close().catch(() => {});
    await A.close().catch(() => {});
  }
}

run()
  .then(() => {
    console.log("clusterSeatPublish: all passed");
    process.exit(0);
  })
  .catch((err) => {
    console.error(err && err.stack ? err.stack : err);
    process.exit(1);
  });
