"use strict";
/**
 * Geçici sesli odalar (routes/serverTempRooms.js, lib/tempVoiceRooms/*, the seat hooks in
 * socket/serverVoiceHandlers.js). Real routes/servers.js + socket/handlers.js on the fake db,
 * real socket.io + socket.io-client, real permission resolution.
 *
 * S1 (Alice owns): category Odalar, creator "Oda oluştur" (C1), private creator CP (Staff only),
 * plain voice V1. Carol, Erin, Dave plain members, Mona has MOVE_MEMBERS + MANAGE_CHANNELS,
 * Tim is timed out. S2 (Bob owns, Alice member): creator C2.
 * Covers: before the migration (ready:false / 503, voice unchanged), creator settings (rights,
 * validation, other server's category / channel), opening (201, reuse, audit, copied rules,
 * owner row, socket created event, creator join refused), cross-scope + permission refusals,
 * owner actions (rename / limit / lock / invite / kick / transfer / close) and their refusals,
 * locked room join refused, owner leaving hands the room to the longest member, an empty room
 * closes after the fade, a dropped member keeps it open through the 45 s seat grace (400 ms here).
 * Run from frontend/: node backend/test/tempVoiceRooms.integration.test.cjs
 */
const B = require("path").join(__dirname, "..");
process.env.VOICE_SEAT_GRACE_MS = "400";
process.env.JWT_SECRET = "x".repeat(32);
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "p";
process.env.NODE_ENV = "test";
const path = require("path");
const http = require("http");
const assert = require("node:assert/strict");
const { createFakeSupabase } = require(B + "/test/fakeSupabase.cjs");
const { Permissions, EVERYONE_DEFAULT, toPgBigint, fromPgBigint } = require(B + "/lib/serverPermissions");

const S1 = "51000000-0000-4000-8000-000000000001";
const S2 = "52000000-0000-4000-8000-000000000002";
const CAT = "c1000000-0000-4000-8000-0000000000ca";
const C1 = "c1000000-0000-4000-8000-0000000000c1";
const CP = "c1000000-0000-4000-8000-0000000000cf";
const V1 = "c1000000-0000-4000-8000-0000000000a1";
const C2 = "c2000000-0000-4000-8000-0000000000c2";
const CAT2 = "c2000000-0000-4000-8000-0000000000ca";
const uid = (u) => `u-${u}`;
const NAMES = ["alice", "bob", "carol", "dave", "erin", "mona", "tim", "zed"];
const TEMP_COLS = ["temp_creator", "temp_room", "temp_parent_id", "temp_owner_id", "temp_locked", "temp_hidden", "temp_invited", "temp_number", "temp_empty_since"];
const dbOpts = { missingColumns: { server_channels: TEMP_COLS } };
const db = createFakeSupabase(
  {
    users: NAMES.map((u) => ({ id: uid(u), username: u, display_name: u[0].toUpperCase() + u.slice(1), blocked_users: [], active_sessions: [{ id: `s-${u}` }] })),
    servers: [
      { id: S1, name: "Kamp Ateşi", owner_id: uid("alice"), afk_channel_id: null, afk_timeout_seconds: 300, community_enabled: false, rules_text: "" },
      { id: S2, name: "Bob Base", owner_id: uid("bob"), afk_channel_id: null, afk_timeout_seconds: 300, community_enabled: false, rules_text: "" },
    ],
    server_members: [
      ...["alice", "carol", "dave", "erin", "mona"].map((u) => ({ server_id: S1, user_id: uid(u) })),
      { server_id: S1, user_id: uid("tim"), timeout_until: new Date(Date.now() + 3600e3).toISOString() },
      { server_id: S2, user_id: uid("bob") },
      { server_id: S2, user_id: uid("alice") },
    ],
    server_roles: [
      { id: "r1-every", server_id: S1, name: "@everyone", is_everyone: true, position: 0, permissions: toPgBigint(EVERYONE_DEFAULT) },
      { id: "r1-mod", server_id: S1, name: "Mod", is_everyone: false, position: 2, permissions: toPgBigint(Permissions.MOVE_MEMBERS | Permissions.MANAGE_CHANNELS) },
      { id: "r1-staff", server_id: S1, name: "Staff", is_everyone: false, position: 1, permissions: "0" },
      { id: "r2-every", server_id: S2, name: "@everyone", is_everyone: true, position: 0, permissions: toPgBigint(EVERYONE_DEFAULT) },
    ],
    server_member_roles: [{ server_id: S1, user_id: uid("mona"), role_id: "r1-mod" }],
    server_channels: [
      { id: CAT, server_id: S1, name: "Odalar", type: "category", position: 0 },
      { id: C1, server_id: S1, name: "Oda oluştur", type: "voice", position: 1, parent_id: CAT },
      { id: CP, server_id: S1, name: "Ekip odası aç", type: "voice", position: 2, parent_id: CAT },
      { id: V1, server_id: S1, name: "Ateş Başı", type: "voice", position: 3 },
      { id: CAT2, server_id: S2, name: "B", type: "category", position: 0 },
      { id: C2, server_id: S2, name: "Oda oluştur", type: "voice", position: 1, temp_creator: { template: "{ad}" } },
    ],
    server_channel_overrides: [
      { id: "o1", channel_id: CP, target_type: "role", target_id: "r1-every", allow_permissions: "0", deny_permissions: toPgBigint(Permissions.VIEW_CHANNEL) },
      { id: "o2", channel_id: CP, target_type: "role", target_id: "r1-staff", allow_permissions: toPgBigint(Permissions.VIEW_CHANNEL), deny_permissions: "0" },
    ],
    server_audit_logs: [],
    reactions: [],
    user_presence: [],
  },
  dbOpts
);
{
  const proto = Object.getPrototypeOf(db.from("__p__"));
  for (const m of ["lt", "lte", "range", "contains", "filter", "match", "returns", "abortSignal", "like", "overlaps", "textSearch"]) if (!proto[m]) proto[m] = function () { return this; };
  const syncThen = proto.then;
  proto.then = function (res, rej) { return Promise.resolve().then(() => new Promise((a, b) => syncThen.call(this, a, b))).then(res, rej); };
}
db.rpc = async () => ({ data: null, error: null });
db.storage = { from: () => ({ upload: async () => ({}), getPublicUrl: () => ({ data: { publicUrl: "" } }), remove: async () => ({}) }) };
const stub = (rel, ex) => { const p = require.resolve(B + "/" + rel); require.cache[p] = { id: p, filename: p, loaded: true, exports: ex }; };
stub("db/supabase", db);
const noop = new Proxy({}, { get: () => async () => ({ ok: true }) });
stub("lib/webPush", noop);
stub("lib/voipPush", noop);
const ve = require(B + "/lib/serverVoiceEnforce");
ve._setRoomServiceForTest({ removeParticipant: async () => {}, updateParticipant: async () => {}, deleteRoom: async () => {}, listParticipants: async () => [] });

const express = require(require.resolve("express", { paths: [B] }));
const { Server } = require(require.resolve("socket.io", { paths: [B] }));
const { io: ioClient } = require(path.join(B, "../node_modules/socket.io-client"));
const { signToken } = require(B + "/config/jwt");
const { registerSocketHandlers } = require(B + "/socket/handlers");
const serversRouter = require(B + "/routes/servers");
const temp = require(B + "/lib/tempVoiceRooms");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rows = (t) => db._tables[t]?.rows || [];
const channel = (id) => rows("server_channels").find((c) => c.id === id);

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

(async () => {
  const app = express();
  app.use(express.json());
  const server = http.createServer(app);
  const io = new Server(server, { cors: { origin: "*" } });
  app.set("io", io);
  app.use("/servers", serversRouter);
  io.use((s, next) => {
    const who = s.handshake.auth?.as;
    if (!NAMES.includes(who)) return next(new Error("x"));
    s.user = { id: uid(who), username: who };
    s.data.userId = uid(who);
    next();
  });
  registerSocketHandlers(io);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (who, method, p, body) => {
    const res = await fetch(base + p, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${signToken({ id: uid(who), username: who, sid: `s-${who}` })}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };
  const sockets = {};
  const seen = {};
  const conn = async (who) => {
    const s = ioClient(base, { auth: { as: who }, transports: ["websocket"], reconnection: false, forceNew: true });
    await new Promise((r, j) => { s.once("connect", r); s.once("connect_error", j); });
    seen[who] = seen[who] || [];
    s.onAny((event, payload) => seen[who].push({ event, payload }));
    s.emit("server:voice:subscribe", { serverId: S1 });
    await sleep(60);
    sockets[who] = s;
    return s;
  };
  const join = (who, channelId) => new Promise((resolve) => {
    const s = sockets[who];
    const done = (kind) => (p) => { s.off("server:voice:joined", ok); s.off("server:voice:error", bad); resolve({ kind, ...p }); };
    const ok = done("joined");
    const bad = done("error");
    s.once("server:voice:joined", ok);
    s.once("server:voice:error", bad);
    s.emit("server:voice:join", { serverId: S1, channelId });
  });
  const leave = async (who, channelId) => { sockets[who].emit("server:voice:leave", { channelId }); await sleep(120); };
  const got = (who, event, pred = () => true) => (seen[who] || []).some((e) => e.event === event && pred(e.payload));
  const audits = (action) => rows("server_audit_logs").filter((r) => r.action === action);
  const config = { template: "{ad}'in odası", placement: "below", userLimit: 5, emptyMode: "now", perms: { rename: true, limit: true, lock: true, kick: true, transfer: true, hide: false } };

  for (const who of ["alice", "carol", "dave", "erin", "mona", "zed"]) await conn(who);

  await check("before the migration: ready:false, writes 503 not_ready, plain voice unchanged", async () => {
    const g = await call("alice", "GET", `/servers/${S1}/channels/${C1}/temp-creator`);
    assert.equal(g.status, 200, JSON.stringify(g.body));
    assert.equal(g.body.ready, false);
    const p = await call("alice", "PUT", `/servers/${S1}/channels/${C1}/temp-creator`, { enabled: true, config });
    assert.equal(p.status, 503);
    assert.equal(p.body.code, "not_ready");
    const o = await call("carol", "POST", `/servers/${S1}/temp-rooms`, { creatorId: C1 });
    assert.equal(o.status, 503);
    const j = await join("carol", V1);
    assert.equal(j.kind, "joined", JSON.stringify(j));
    await leave("carol", V1);
  });

  dbOpts.missingColumns = {};
  temp._reset();
  for (const c of rows("server_channels")) {
    if (c.temp_room === undefined) c.temp_room = false;
    if (c.temp_invited === undefined) c.temp_invited = [];
  }

  await check("creator settings: rights, validation, other server's ids", async () => {
    assert.equal((await call("carol", "PUT", `/servers/${S1}/channels/${C1}/temp-creator`, { enabled: true, config })).status, 403);
    assert.equal((await call("zed", "GET", `/servers/${S1}/channels/${C1}/temp-creator`)).status, 403);
    assert.equal((await call("alice", "PUT", `/servers/${S1}/channels/${C2}/temp-creator`, { enabled: true, config })).status, 404, "a channel of S2 through S1");
    const badCat = await call("alice", "PUT", `/servers/${S1}/channels/${C1}/temp-creator`, { enabled: true, config: { ...config, placement: "category", categoryId: CAT2 } });
    assert.equal(badCat.status, 400);
    assert.equal(badCat.body.code, "BAD_CATEGORY");
    assert.equal((await call("alice", "PUT", `/servers/${S1}/channels/${CAT}/temp-creator`, { enabled: true, config })).status, 400);
    assert.equal((await call("alice", "PUT", `/servers/${S1}/channels/${C1}/temp-creator`, { enabled: true, config: { template: "Oda" } })).body.code, "template_no_token");
    const ok = await call("mona", "PUT", `/servers/${S1}/channels/${C1}/temp-creator`, { enabled: true, config });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.channel.tempCreator.userLimit, 5);
    assert.ok(audits("TEMP_CREATOR_UPDATE").length >= 1);
    await call("alice", "PUT", `/servers/${S1}/channels/${CP}/temp-creator`, { enabled: true, config });
    const g = await call("alice", "GET", `/servers/${S1}/channels/${C1}/temp-creator`);
    assert.equal(g.body.enabled, true);
    assert.equal(g.body.openRooms, 0);
  });

  let room = null;
  await check("open: 201 under the creator, name, limit, rules copied + owner row, audit, created event, reuse", async () => {
    const r = await call("carol", "POST", `/servers/${S1}/temp-rooms`, { creatorId: C1 });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    room = r.body.channel;
    assert.equal(room.name, "Carol'un odası");
    assert.equal(room.parentId, CAT);
    assert.equal(room.userLimit, 5);
    assert.equal(room.temp.parentId, C1);
    assert.equal(room.temp.ownerId, uid("carol"));
    const own = rows("server_channel_overrides").filter((o) => o.channel_id === room.id);
    assert.ok(own.some((o) => o.target_type === "member" && o.target_id === uid("carol") && (fromPgBigint(o.allow_permissions) & Permissions.CONNECT)));
    assert.equal(audits("TEMP_ROOM_CREATE").length, 1);
    await sleep(80);
    assert.ok(got("dave", "server:channel:created", (p) => p.channel?.id === room.id), "viewers hear about the room");
    const again = await call("carol", "POST", `/servers/${S1}/temp-rooms`, { creatorId: C1 });
    assert.equal(again.status, 200);
    assert.equal(again.body.reused, true);
    assert.equal(again.body.channel.id, room.id);
  });

  await check("open refusals: creator join, other server's creator, private creator, non-member, timed out", async () => {
    const j = await join("dave", C1);
    assert.equal(j.kind, "error");
    assert.equal(j.code, "TEMP_CREATOR");
    assert.equal((await call("alice", "POST", `/servers/${S1}/temp-rooms`, { creatorId: C2 })).status, 404, "S2 creator through S1");
    assert.equal((await call("dave", "POST", `/servers/${S1}/temp-rooms`, { creatorId: CP })).status, 404, "creator dave cannot see");
    assert.equal((await call("dave", "POST", `/servers/${S1}/temp-rooms`, { creatorId: V1 })).body.code, "NOT_CREATOR");
    assert.equal((await call("zed", "POST", `/servers/${S1}/temp-rooms`, { creatorId: C1 })).status, 403);
    assert.equal((await call("tim", "POST", `/servers/${S1}/temp-rooms`, { creatorId: C1 })).status, 403);
  });

  await check("seats: owner + two members join the room", async () => {
    assert.equal((await join("carol", room.id)).kind, "joined");
    await sleep(20);
    assert.equal((await join("erin", room.id)).kind, "joined");
    await sleep(20);
    assert.equal((await join("dave", room.id)).kind, "joined");
    assert.equal(temp.hasCloseTimer(room.id), false, "a seated room has no close timer");
  });

  await check("owner actions: rename, limit, lock; refusals for others and other server paths", async () => {
    const r = await call("carol", "PATCH", `/servers/${S1}/temp-rooms/${room.id}`, { name: "Gece sohbeti", userLimit: 4, locked: true });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.channel.name, "Gece sohbeti");
    assert.equal(r.body.channel.userLimit, 4);
    assert.equal(r.body.channel.temp.locked, true);
    assert.equal((await call("erin", "PATCH", `/servers/${S1}/temp-rooms/${room.id}`, { name: "x" })).body.code, "NOT_ROOM_OWNER");
    assert.equal((await call("alice", "PATCH", `/servers/${S2}/temp-rooms/${room.id}`, { name: "x" })).status, 404, "room of S1 through S2");
    assert.equal((await call("carol", "PATCH", `/servers/${S1}/temp-rooms/${room.id}`, { hidden: true })).body.code, "OWNER_RIGHT_OFF");
    assert.equal((await call("carol", "PATCH", `/servers/${S1}/temp-rooms/${room.id}`, { userLimit: 120 })).status, 400);
    assert.equal((await call("carol", "PATCH", `/servers/${S1}/temp-rooms/${V1}`, { name: "x" })).status, 404, "plain channel is not a room");
    assert.ok(audits("TEMP_ROOM_UPDATE").length >= 1);
  });

  await check("locked: a newcomer is refused with ROOM_LOCKED, an invited one gets in; a mod may still act", async () => {
    const j = await join("mona", room.id);
    // Mona is a moderator with MANAGE_CHANNELS but no ADMINISTRATOR: the lock applies to her too.
    assert.equal(j.kind, "error");
    assert.equal(j.code, "ROOM_LOCKED");
    const inv = await call("carol", "POST", `/servers/${S1}/temp-rooms/${room.id}/invite`, { userId: uid("mona") });
    assert.equal(inv.status, 200, JSON.stringify(inv.body));
    await sleep(60);
    assert.ok(got("mona", "server:temp-room:invited", (p) => p.channelId === room.id));
    assert.equal((await join("mona", room.id)).kind, "joined");
    assert.equal((await call("carol", "POST", `/servers/${S1}/temp-rooms/${room.id}/invite`, { userId: uid("bob") })).status, 404, "a member of another server");
  });

  await check("kick: owner removes Erin; never the moderator; not someone outside the room", async () => {
    assert.equal((await call("carol", "POST", `/servers/${S1}/temp-rooms/${room.id}/kick`, { userId: uid("mona") })).body.code, "HIERARCHY");
    assert.equal((await call("carol", "POST", `/servers/${S1}/temp-rooms/${room.id}/kick`, { userId: uid("alice") })).body.code, "NOT_IN_ROOM");
    assert.equal((await call("erin", "POST", `/servers/${S1}/temp-rooms/${room.id}/kick`, { userId: uid("dave") })).body.code, "NOT_ROOM_OWNER");
    const k = await call("carol", "POST", `/servers/${S1}/temp-rooms/${room.id}/kick`, { userId: uid("erin") });
    assert.equal(k.status, 200, JSON.stringify(k.body));
    await sleep(80);
    assert.ok(got("erin", "server:voice:force-disconnected", (p) => p.reason === "temp_kick"));
    assert.equal((await join("erin", room.id)).code, "ROOM_LOCKED", "kicked from a locked room stays out");
    assert.equal(audits("TEMP_ROOM_KICK").length, 1);
  });

  await check("transfer: to Dave; the owner card goes to him; not to someone outside", async () => {
    assert.equal((await call("carol", "POST", `/servers/${S1}/temp-rooms/${room.id}/transfer`, { userId: uid("erin") })).body.code, "NOT_IN_ROOM");
    const t = await call("carol", "POST", `/servers/${S1}/temp-rooms/${room.id}/transfer`, { userId: uid("dave") });
    assert.equal(t.status, 200, JSON.stringify(t.body));
    assert.equal(t.body.channel.temp.ownerId, uid("dave"));
    assert.equal(t.body.channel.name, "Gece sohbeti", "a renamed room keeps its name");
    await sleep(60);
    assert.ok(got("dave", "server:temp-room:owner", (p) => p.channelId === room.id));
    assert.equal((await call("carol", "PATCH", `/servers/${S1}/temp-rooms/${room.id}`, { name: "x" })).body.code, "NOT_ROOM_OWNER");
  });

  await check("owner leaves: the room passes to whoever has been in it longest (Carol)", async () => {
    await leave("dave", room.id);
    await sleep(150);
    assert.equal(channel(room.id).temp_owner_id, uid("carol"));
    assert.ok(audits("TEMP_ROOM_TRANSFER").some((a) => a.changes?.reason === "owner_left"));
  });

  await check("a dropped member keeps the room through the seat grace; empty afterwards = closed", async () => {
    await leave("mona", room.id);
    // Carol's connection drops: her seat (and so the room) stays for the grace.
    sockets.carol.io.engine.close();
    await sleep(250);
    assert.ok(channel(room.id), "room kept while the seat is in its reconnect grace");
    await sleep(1200); // grace 400 ms + fade 600 ms
    assert.equal(channel(room.id), undefined, "room removed once the last seat is gone");
    assert.equal(audits("TEMP_ROOM_DELETE").length, 1);
    assert.ok(got("dave", "server:channel:deleted", (p) => p.channelId === room.id && p.temp?.closed));
  });

  await check("a new room with the default name follows its next owner; close by owner; refusals", async () => {
    await conn("carol");
    const r = await call("dave", "POST", `/servers/${S1}/temp-rooms`, { creatorId: C1 });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const id = r.body.channel.id;
    assert.equal(r.body.channel.name, "Dave'nin odası");
    await join("dave", id);
    await sleep(20);
    await join("erin", id);
    await leave("dave", id);
    await sleep(150);
    assert.equal(channel(id).temp_owner_id, uid("erin"));
    assert.equal(channel(id).name, "Erin'in odası");
    assert.equal((await call("carol", "DELETE", `/servers/${S1}/temp-rooms/${id}`)).status, 403);
    assert.equal((await call("alice", "DELETE", `/servers/${S2}/temp-rooms/${id}`)).status, 404);
    const d = await call("erin", "DELETE", `/servers/${S1}/temp-rooms/${id}`);
    assert.equal(d.status, 200, JSON.stringify(d.body));
    await sleep(80);
    assert.equal(channel(id), undefined);
    assert.ok(got("erin", "server:voice:force-disconnected", (p) => p.channelId === id));
  });

  await check("an opened room nobody joins closes after the pending window (sweeper verdict)", async () => {
    const r = await call("carol", "POST", `/servers/${S1}/temp-rooms`, { creatorId: C1 });
    const id = r.body.channel.id;
    assert.equal(temp.hasCloseTimer(id), true, "pending-join timer armed");
    channel(id).created_at = new Date(Date.now() - 3600e3).toISOString();
    channel(id).temp_empty_since = new Date(Date.now() - 60e3).toISOString();
    temp._reset();
    const out = await temp.sweepOnce(io);
    assert.equal(out.closed, 1);
    assert.equal(channel(id), undefined);
  });

  console.log(`tempVoiceRooms.integration: ${passed} checks passed`);
  for (const s of Object.values(sockets)) s.close();
  io.close();
  server.close();
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
