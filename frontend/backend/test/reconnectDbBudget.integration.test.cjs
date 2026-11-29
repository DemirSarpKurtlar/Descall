"use strict";

/**
 * DB budget of one reconnect wave (DB incident 29 Nov 2026: after two deploys every client
 * reconnected and re-read at once, PostgREST went from ~2k to 16.5k requests per 5 min).
 *
 * One cold process, one user in the five-day onboarding window (8 friends, 2 pending
 * requests, 3 servers, invited by a friend) with TWO tabs that reconnect at the same moment.
 * Each tab does what the app does after a reconnect: the socket handshake + connect
 * handler, GET /servers/my, GET /api/friends/list, GET /auth/me and GET /api/onboarding/state
 * twice (the 60 s poll and the visibilitychange refetch landing together). Every
 * supabase.from(table) / rpc() call is counted per table. The test prints the counts and
 * fails when the wave costs more than BUDGET calls (155 calls before the fix, 92-95 after;
 * one warm onboarding poll 14 before, 5 after).
 *
 * Run: node test/reconnectDbBudget.integration.test.cjs
 */

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
process.env.NODE_ENV = "test";

const path = require("path");
const http = require("http");
const { createFakeSupabase } = require("./fakeSupabase.cjs");
const { EVERYONE_DEFAULT } = require("../lib/serverPermissions");

const BUDGET = Number(process.env.RECONNECT_DB_BUDGET || 0) || 110; // 155 before the fix, 92-95 after
const POLL_BUDGET = Number(process.env.RECONNECT_DB_BUDGET || 0) || 6; // 14 before, 5 after

const D = 86400000;
const now = Date.now();
const iso = (ms) => new Date(ms).toISOString();
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ME = U(1);
const INVITER = U(2);
const FRIENDS = Array.from({ length: 7 }, (_, i) => U(10 + i));
const PENDING = [U(30), U(31)];
const COMM = U(100);
const S1 = U(101);
const S2 = U(102);

const user = (id, username, extra = {}) => ({
  id,
  username,
  display_name: null,
  avatar_url: null,
  active_sessions: [{ id: `s-${id}` }],
  descoin_balance: 0,
  blocked_users: [],
  created_at: iso(now - 90 * D),
  ...extra,
});
const everyone = (server_id) => ({ id: `${server_id}-everyone`, server_id, is_everyone: true, position: 0, permissions: String(EVERYONE_DEFAULT) });

const fake = createFakeSupabase(
  {
    users: [
      user(ME, "ece", { created_at: iso(now - 1 * D), referred_by: INVITER }),
      user(INVITER, "zeynep"),
      ...FRIENDS.map((id, i) => user(id, `friend${i}`)),
      ...PENDING.map((id, i) => user(id, `pending${i}`)),
    ],
    friendships: [
      { id: "f-inv", user_id: INVITER, friend_id: ME, status: "accepted", created_at: iso(now - D) },
      ...FRIENDS.map((id, i) => ({ id: `f${i}`, user_id: ME, friend_id: id, status: "accepted", created_at: iso(now - D) })),
      ...PENDING.map((id, i) => ({ id: `p${i}`, user_id: id, friend_id: ME, status: "pending", created_at: iso(now - D) })),
    ],
    servers: [
      { id: COMM, name: "Descall Topluluk", owner_id: INVITER, is_public: false, updated_at: iso(now) },
      { id: S1, name: "Bir", owner_id: INVITER, is_public: true, updated_at: iso(now) },
      { id: S2, name: "İki", owner_id: INVITER, is_public: true, updated_at: iso(now) },
    ],
    server_members: [COMM, S1, S2].flatMap((sid, i) => [
      { server_id: sid, user_id: ME, joined_at: iso(now - D / 2), list_position: i },
      { server_id: sid, user_id: INVITER, joined_at: iso(now - 30 * D), list_position: 0 },
    ]),
    server_channels: [COMM, S1, S2].map((sid, i) => ({ id: U(200 + i), server_id: sid, name: "genel", type: "text", position: 0 })),
    server_roles: [everyone(COMM), everyone(S1), everyone(S2)],
    server_member_roles: [],
    server_channel_overrides: [],
    onboarding_settings: [{ id: "default", enabled: true, community_server_id: COMM, auto_join: true, rehber_enabled: true, rewards_enabled: true }],
    user_onboarding: [{ user_id: ME, interests: ["oyun"], interests_at: iso(now - D / 2), opened_at: iso(now - D / 2), community_joined_at: iso(now - D / 2), rehber_greeted_at: iso(now - D / 2), created_at: iso(now - D), updated_at: iso(now - D) }],
    // Mid-onboarding: three steps already paid, voice still open (a reconnect pays nothing).
    onboarding_rewards: ["interests", "join", "friend"].map((step) => ({ user_id: ME, step, amount: 10 })),
    descoin_ledger: [],
    referral_rewards: [],
    message_requests: [],
    dm_messages: [],
    user_inventory: [],
  },
  { uniqueKeys: { onboarding_rewards: ["user_id", "step"], user_onboarding: ["user_id"] } }
);
{
  const probe = fake.from("__probe__");
  const proto = Object.getPrototypeOf(probe);
  for (const m of ["lt", "lte", "range", "contains", "filter", "match", "returns", "abortSignal", "like", "overlaps", "textSearch"]) {
    if (!proto[m]) proto[m] = function () { return this; };
  }
  // Real supabase-js resolves asynchronously: concurrent callers really overlap.
  const syncThen = proto.then;
  proto.then = function (resolve, reject) {
    return new Promise((r) => setTimeout(r, 2))
      .then(() => new Promise((res, rej) => syncThen.call(this, res, rej)))
      .then(resolve, reject);
  };
}

const counts = new Map();
let counting = false;
const bump = (key) => {
  if (counting) counts.set(key, (counts.get(key) || 0) + 1);
};
const counted = {
  _tables: fake._tables,
  storage: { from: () => ({ upload: async () => ({ data: null, error: null }), getPublicUrl: () => ({ data: { publicUrl: "" } }) }) },
  from(name) {
    bump(name);
    return fake.from(name);
  },
  async rpc(name) {
    bump(`rpc:${name}`);
    return { data: null, error: null };
  },
  channel: () => ({ on() { return this; }, subscribe() { return this; } }),
};

function stubModule(rel, exportsObj) {
  const p = require.resolve(rel);
  require.cache[p] = { id: p, filename: p, loaded: true, exports: exportsObj };
}
stubModule("../db/supabase", counted);
const asyncNoop = new Proxy({}, { get: () => async () => ({ ok: true }) });
stubModule("../lib/webPush", asyncNoop);
stubModule("../lib/voipPush", asyncNoop);

const express = require("express");
const { Server } = require("socket.io");
const { io: ioClient } = require(path.join(__dirname, "../../node_modules/socket.io-client"));
const { registerSocketHandlers } = require("../socket/handlers");
const { socketAuthMiddleware } = require("../middleware/socketAuth");
const { signToken } = require("../config/jwt");

function fail(msg) {
  console.error("FAIL:", msg);
  process.exit(1);
}

async function main() {
  const app = express();
  app.use(express.json());
  app.use("/auth", require("../routes/auth"));
  app.use("/servers", require("../routes/servers"));
  app.use("/api/friends", require("../routes/friends"));
  app.use("/api/onboarding", require("../routes/onboarding"));
  const server = http.createServer(app);
  const io = new Server(server, { cors: { origin: "*" } });
  app.set("io", io);
  io.use(socketAuthMiddleware);
  registerSocketHandlers(io);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const token = signToken({ id: ME, username: "ece", sid: `s-${ME}` });
  const get = (p) => fetch(`${base}${p}`, { headers: { Authorization: `Bearer ${token}` } }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));

  const tab = async () => {
    const socket = ioClient(base, { auth: { token }, transports: ["websocket"], reconnection: false, forceNew: true });
    const connected = new Promise((resolve, reject) => {
      socket.once("connected", resolve);
      socket.once("connect_error", reject);
    });
    const friendList = new Promise((resolve) => socket.once("friend:list", resolve));
    const rest = await Promise.all([get("/servers/my"), get("/api/friends/list"), get("/auth/me"), get("/api/onboarding/state"), get("/api/onboarding/state")]);
    await connected;
    await Promise.race([friendList, new Promise((r) => setTimeout(r, 1500))]);
    return { socket, rest };
  };

  counting = true;
  const tabs = await Promise.all([tab(), tab()]);
  // Let fire-and-forget connect work (pending gifts, badges, grants, referrals) settle.
  await new Promise((r) => setTimeout(r, 1500));
  counting = false;

  for (const t of tabs) {
    for (const r of t.rest) if (r.status !== 200) fail(`REST status ${r.status}: ${JSON.stringify(r.body).slice(0, 200)}`);
    t.socket.close();
  }
  const servers = tabs[0].rest[0].body?.servers || [];
  if (servers.length !== 3) fail(`expected 3 servers, got ${servers.length}`);
  if (!servers.every((s) => s.memberCount === 2)) fail(`member counts wrong: ${servers.map((s) => s.memberCount)}`);
  const state = tabs[0].rest[3].body;
  if (!state?.inWindow || !Array.isArray(state?.checklist?.items)) fail(`onboarding state wrong: ${JSON.stringify(state).slice(0, 200)}`);

  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  const rows = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  console.log(`reconnect wave (2 tabs, cold process): ${total} DB calls`);
  for (const [k, v] of rows) console.log(`  ${String(v).padStart(4)}  ${k}`);

  // The dashboard's 60 s poll a minute later (warm process): what one poll costs.
  counts.clear();
  counting = true;
  const poll = await get("/api/onboarding/state");
  counting = false;
  if (poll.status !== 200) fail(`poll status ${poll.status}`);
  const pollTotal = [...counts.values()].reduce((a, b) => a + b, 0);
  console.log(`one onboarding poll (warm): ${pollTotal} DB calls (${[...counts.entries()].map(([k, v]) => `${k} ${v}`).join(", ")})`);
  io.close();
  server.close();
  if (total > BUDGET) fail(`reconnect wave used ${total} DB calls, budget ${BUDGET}`);
  if (pollTotal > POLL_BUDGET) fail(`one onboarding poll used ${pollTotal} DB calls, budget ${POLL_BUDGET}`);
  console.log("PASS reconnect DB budget");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
