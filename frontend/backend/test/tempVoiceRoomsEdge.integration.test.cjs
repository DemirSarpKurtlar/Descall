"use strict";
/**
 * Geçici sesli odalar, edge cases found in the 4.8.6 bug hunt (each check failed before its fix):
 *   1. a member who joins a fresh room before its owner's seat lands does not take the room
 *   2. the room owner cannot invite someone the creator's rules keep out (no VIEW / CONNECT
 *      through the invite + lock member rows)
 *   3. reopening your own room while it is closing ("now" = 0.6 s) keeps it open for the join
 *   4. closing a room with people inside: the seat hooks of the seats it ends stand down (they
 *      tried to hand the closing room to the next person and logged "seat-left hook failed"
 *      on every close), the delete is the last event viewers get
 *   5. a fresh room whose owner never comes passes to the person inside once the wait is over
 *   6. changing the creator's rules (or its category's, when the creator follows it) reaches
 *      the rooms already open: they kept the old copy, so a creator made private left its
 *      rooms public until they closed
 *   7. a room left over by a restart (no seat, no empty mark) closes on the first sweep's
 *      timer, not after a second sweep 15 minutes later
 *   8. the invite list asks /invitable and marks the people the invite would refuse (it showed
 *      everyone, the invite then failed with "member not found")
 *   9. a creator not set up yet offers the default room name in the reader's language, and
 *      the tags of any language work in a template (it was Turkish for everyone)
 * Same harness as tempVoiceRooms.integration.test.cjs (fake db, real routes + sockets).
 * Run from frontend/: node backend/test/tempVoiceRoomsEdge.integration.test.cjs
 */
const B = require("path").join(__dirname, "..");
process.env.VOICE_SEAT_GRACE_MS = "400";
process.env.TEMP_ROOMS_ORPHAN_GRACE_MS = "300";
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
const NAMES = ["alice", "bob", "carol", "dave", "erin", "frank", "mona", "tim", "zed"];
const TEMP_COLS = ["temp_creator", "temp_room", "temp_parent_id", "temp_owner_id", "temp_locked", "temp_hidden", "temp_invited", "temp_number", "temp_empty_since"];
const dbOpts = {};
const dbLatency = { ms: 0 };
const db = createFakeSupabase(
  {
    users: NAMES.map((u) => ({ id: uid(u), username: u, display_name: u[0].toUpperCase() + u.slice(1), blocked_users: [], active_sessions: [{ id: `s-${u}` }] })),
    servers: [
      { id: S1, name: "Kamp Ateşi", owner_id: uid("alice"), afk_channel_id: null, afk_timeout_seconds: 300, community_enabled: false, rules_text: "" },
      { id: S2, name: "Bob Base", owner_id: uid("bob"), afk_channel_id: null, afk_timeout_seconds: 300, community_enabled: false, rules_text: "" },
    ],
    server_members: [
      ...["alice", "carol", "dave", "erin", "frank", "mona"].map((u) => ({ server_id: S1, user_id: uid(u) })),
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
    server_member_roles: [{ server_id: S1, user_id: uid("mona"), role_id: "r1-mod" }, { server_id: S1, user_id: uid("frank"), role_id: "r1-staff" }],
    server_channels: [
      { id: CAT, server_id: S1, name: "Odalar", type: "category", position: 0 },
      { id: C1, server_id: S1, name: "Oda oluştur", type: "voice", position: 1, parent_id: CAT, temp_creator: { template: "{ad}'in odası", placement: "below", userLimit: 5, emptyMode: "now" }, temp_room: false, temp_invited: [] },
      { id: CP, server_id: S1, name: "Ekip odası aç", type: "voice", position: 2, parent_id: CAT, temp_creator: { template: "{ad}'in odası", placement: "below", userLimit: 5, emptyMode: "now" }, temp_room: false, temp_invited: [] },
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
  // dbLatency.ms > 0: every query answers after that delay (network timing, check 4).
  proto.then = function (res, rej) {
    const wait = dbLatency.ms ? new Promise((r) => setTimeout(r, dbLatency.ms)) : Promise.resolve();
    return wait.then(() => new Promise((a, b) => syncThen.call(this, a, b))).then(res, rej);
  };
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
  const call = async (who, method, p, body, extra = {}) => {
    const res = await fetch(base + p, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${signToken({ id: uid(who), username: who, sid: `s-${who}` })}`, ...extra },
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


  for (const who of ["alice", "carol", "dave", "erin", "frank", "mona", "zed"]) await conn(who);
  const open = async (who, creatorId = C1) => {
    const r = await call(who, "POST", `/servers/${S1}/temp-rooms`, { creatorId });
    assert.ok(r.status === 201 || r.status === 200, JSON.stringify(r.body));
    return r.body.channel;
  };

  await check("a member joining before the owner's seat lands does not take the fresh room", async () => {
    const room = await open("carol");
    // Erin saw server:channel:created and clicks first (Carol's mic prompt is still open).
    assert.equal((await join("erin", room.id)).kind, "joined");
    await sleep(120);
    assert.equal(channel(room.id).temp_owner_id, uid("carol"), "the opener keeps the room");
    assert.equal(channel(room.id).name, "Carol'un odası");
    assert.equal(audits("TEMP_ROOM_TRANSFER").length, 0);
    assert.equal((await join("carol", room.id)).kind, "joined");
    const r = await call("carol", "PATCH", `/servers/${S1}/temp-rooms/${room.id}`, { locked: true });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    await call("carol", "DELETE", `/servers/${S1}/temp-rooms/${room.id}`);
    await sleep(120);
  });

  await check("invite + lock never lets someone in whom the creator's rules keep out", async () => {
    // CP is visible to Staff only: Frank (Staff) opens a room there; Dave cannot see CP.
    const room = await open("frank", CP);
    assert.equal((await join("frank", room.id)).kind, "joined");
    assert.equal((await join("dave", room.id)).code, "MISSING_PERMISSION", "Dave cannot see the room");
    const inv = await call("frank", "POST", `/servers/${S1}/temp-rooms/${room.id}/invite`, { userId: uid("dave") });
    assert.equal(inv.status, 404, `invite answered ${inv.status} ${JSON.stringify(inv.body)}`);
    await call("frank", "PATCH", `/servers/${S1}/temp-rooms/${room.id}`, { locked: true });
    const j = await join("dave", room.id);
    assert.equal(j.kind, "error", "a locked room did not open the creator's rules to Dave");
    const daveRow = rows("server_channel_overrides").find((o) => o.channel_id === room.id && o.target_type === "member" && o.target_id === uid("dave"));
    assert.equal(daveRow, undefined, "no member row for Dave");
    // Someone the rules let in (Staff) can still be invited.
    await call("frank", "DELETE", `/servers/${S1}/temp-rooms/${room.id}`);
    await sleep(120);
  });

  await check("the invite list knows who the invite would refuse (same rule as the invite)", async () => {
    const room = await open("frank", CP);
    assert.equal((await join("frank", room.id)).kind, "joined");
    const ask = ["alice", "carol", "dave", "mona", "frank", "bob", "tim"].map(uid);
    const r = await call("frank", "POST", `/servers/${S1}/temp-rooms/${room.id}/invitable`, { userIds: ask });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.invitable, [uid("alice")], `invitable ${JSON.stringify(r.body)}`);
    assert.deepEqual([...r.body.refused].sort(), ["bob", "carol", "dave", "frank", "mona", "tim"].map(uid).sort());
    // The list and the invite agree for every member asked.
    for (const id of ask.filter((x) => x !== uid("frank") && x !== uid("bob"))) {
      const inv = await call("frank", "POST", `/servers/${S1}/temp-rooms/${room.id}/invite`, { userId: id });
      assert.equal(inv.status === 200, r.body.invitable.includes(id), `invite ${id} answered ${inv.status}`);
    }
    // Only someone who may invite asks (Dave cannot see the room: 404).
    assert.equal((await call("dave", "POST", `/servers/${S1}/temp-rooms/${room.id}/invitable`, { userIds: [uid("alice")] })).status, 404);
    await call("frank", "DELETE", `/servers/${S1}/temp-rooms/${room.id}`);
    await sleep(120);
    // A public creator: everyone in the server can be invited.
    const pub = await open("carol");
    const r2 = await call("carol", "POST", `/servers/${S1}/temp-rooms/${pub.id}/invitable`, { userIds: [uid("dave"), uid("erin"), uid("bob")] });
    assert.deepEqual([...r2.body.invitable].sort(), [uid("dave"), uid("erin")]);
    assert.deepEqual(r2.body.refused, [uid("bob")]);
    await call("carol", "DELETE", `/servers/${S1}/temp-rooms/${pub.id}`);
    await sleep(120);
  });

  await check("a creator not set up yet offers the default room name in the reader's language", async () => {
    const de = await call("alice", "GET", `/servers/${S1}/channels/${V1}/temp-creator`, null, { "Accept-Language": "de-DE,de;q=0.9" });
    assert.equal(de.status, 200, JSON.stringify(de.body));
    assert.equal(de.body.enabled, false);
    assert.equal(de.body.config.template, "Raum von {name}");
    const tr = await call("alice", "GET", `/servers/${S1}/channels/${V1}/temp-creator`, null, { "Accept-Language": "tr" });
    assert.equal(tr.body.config.template, "{ad}'in odası");
    // A German template works: rooms take the opener's name.
    const put = await call("alice", "PUT", `/servers/${S1}/channels/${V1}/temp-creator`, { enabled: true, config: { placement: "below", userLimit: 0, emptyMode: "now" } }, { "Accept-Language": "en" });
    assert.equal(put.status, 200, JSON.stringify(put.body));
    assert.equal(channel(V1).temp_creator.template, "{name}'s room", "saved without a template = the reader's default");
    await call("alice", "PUT", `/servers/${S1}/channels/${V1}/temp-creator`, { enabled: true, config: { template: "Raum von {name} #{nummer}", placement: "below", userLimit: 0, emptyMode: "now" } });
    const room = await open("dave", V1);
    assert.equal(channel(room.id).name, "Raum von Dave #1");
    await call("dave", "DELETE", `/servers/${S1}/temp-rooms/${room.id}`);
    await sleep(120);
    await call("alice", "PUT", `/servers/${S1}/channels/${V1}/temp-creator`, { enabled: false });
  });

  await check("reopening your own room while it closes keeps it for the join", async () => {
    const room = await open("dave");
    assert.equal((await join("dave", room.id)).kind, "joined");
    await leave("dave", room.id); // empty: "now" closes after the 0.6 s fade
    const again = await open("dave");
    assert.equal(again.id, room.id, "the open room is reused");
    await sleep(900);
    assert.ok(channel(room.id), "the reused room was not closed under the joining owner");
    assert.equal((await join("dave", room.id)).kind, "joined");
    await call("dave", "DELETE", `/servers/${S1}/temp-rooms/${room.id}`);
    await sleep(150);
  });

  await check("closing a room with people inside: the seat hooks stand down, the delete is the last event", async () => {
    const room = await open("erin");
    assert.equal((await join("erin", room.id)).kind, "joined");
    assert.equal((await join("carol", room.id)).kind, "joined");
    await sleep(80);
    const mark = seen.alice.length;
    const warns = [];
    const warn = console.warn;
    console.warn = (...a) => { warns.push(a.join(" ")); warn(...a); };
    dbLatency.ms = 8;
    const d = await call("erin", "DELETE", `/servers/${S1}/temp-rooms/${room.id}`);
    assert.equal(d.status, 200, JSON.stringify(d.body));
    await sleep(1500);
    dbLatency.ms = 0;
    console.warn = warn;
    assert.deepEqual(warns.filter((w) => /TEMP_ROOMS/.test(w)), [], "no seat-hook failures while closing");
    assert.equal(audits("TEMP_ROOM_TRANSFER").filter((a) => a.target_id === room.id).length, 0, "a closing room is not handed on");
    const about = seen.alice.slice(mark).filter((e) => /^server:channel:/.test(e.event) && (e.payload?.channelId === room.id || e.payload?.channel?.id === room.id));
    assert.ok(about.length, "alice heard about the room");
    assert.equal(about[about.length - 1].event, "server:channel:deleted", `events: ${about.map((e) => e.event).join(", ")}`);
    assert.equal(channel(room.id), undefined);
    await sleep(800);
    assert.equal(temp.isKnownRoom(room.id), false, "the closed room is forgotten");
  });

  await check("a fresh room whose owner never takes a seat passes to the person inside", async () => {
    const room = await open("carol");
    assert.equal((await join("erin", room.id)).kind, "joined");
    await sleep(80);
    assert.equal(channel(room.id).temp_owner_id, uid("carol"));
    // The 30 s wait for the owner is over (fast-forward: the row was opened 31 s ago).
    channel(room.id).created_at = new Date(Date.now() - 31e3).toISOString();
    temp.noteChannel(channel(room.id));
    assert.equal((await join("dave", room.id)).kind, "joined");
    await sleep(200);
    assert.equal(channel(room.id).temp_owner_id, uid("erin"), "after the wait the room goes to whoever has been in it longest");
    await call("dave", "DELETE", `/servers/${S1}/temp-rooms/${room.id}`);
    await sleep(120);
  });

  await check("the creator's new rules reach its open rooms (own rules and category rules)", async () => {
    const room = await open("carol");
    assert.equal((await join("carol", room.id)).kind, "joined");
    // The owner makes the creator Staff-only: @everyone loses VIEW there.
    const put = await call("alice", "PUT", `/servers/${S1}/channels/${C1}/overrides`, { targetType: "role", targetId: "r1-every", permissions: { VIEW_CHANNEL: "deny" } });
    assert.equal(put.status, 200, JSON.stringify(put.body));
    await sleep(200);
    assert.equal((await join("dave", room.id)).kind, "error", "Dave still got into a room of a creator he can no longer see");
    assert.equal((await join("carol", room.id)).kind, "joined", "the owner keeps her room");
    // Back to open, then the category (which the creator follows once it has no own rules).
    const del = await call("alice", "DELETE", `/servers/${S1}/channels/${C1}/overrides/role/r1-every`);
    assert.ok(del.status === 200 || del.status === 204, JSON.stringify(del.body));
    await sleep(200);
    assert.equal((await join("dave", room.id)).kind, "joined", "open again");
    await leave("dave", room.id);
    const cat = await call("alice", "PUT", `/servers/${S1}/channels/${CAT}/overrides`, { targetType: "role", targetId: "r1-every", permissions: { CONNECT: "deny" } });
    assert.equal(cat.status, 200, JSON.stringify(cat.body));
    await sleep(200);
    assert.equal((await join("dave", room.id)).kind, "error", "the category's CONNECT deny did not reach the room");
    await call("alice", "DELETE", `/servers/${S1}/channels/${CAT}/overrides/role/r1-every`);
    await call("carol", "DELETE", `/servers/${S1}/temp-rooms/${room.id}`);
    await sleep(150);
  });

  await check("a room left over by a restart closes from the first sweep, not 15 minutes later", async () => {
    const room = await open("carol");
    assert.equal((await join("carol", room.id)).kind, "joined");
    // Restart: the node's seat map and timers are gone, the row is still there.
    const { activeServerVoiceCalls } = require(B + "/runtime/sharedState");
    activeServerVoiceCalls.delete(room.id);
    temp._reset();
    channel(room.id).created_at = new Date(Date.now() - 3600e3).toISOString();
    const out = await temp.sweepOnce(io);
    assert.equal(out.closed, 0, "nothing closes on the first look");
    assert.ok(channel(room.id).temp_empty_since, "the leftover room is marked empty");
    await sleep(700);
    assert.equal(channel(room.id), undefined, "closed after the orphan grace, without a second sweep");
  });

  console.log(`tempVoiceRoomsEdge.integration: ${passed} checks passed`);
  for (const s of Object.values(sockets)) s.close();
  io.close();
  server.close();
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
