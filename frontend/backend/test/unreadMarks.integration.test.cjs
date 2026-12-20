"use strict";

/**
 * "Okunmadı olarak işaretle" (draft A "Çizgi taşınır"): GET / PUT / DELETE /api/unread-marks.
 * The reader's own mark: counts, the line anchor, socket sync to the user's devices only,
 * never dm_messages.read_at / group_read_state (nobody's "Görüldü" moves), access by the
 * history rules, ready:false / 503 before the migration.
 * Run: node frontend/backend/test/unreadMarks.integration.test.cjs
 */

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
process.env.NODE_ENV = "test";

const http = require("http");
const assert = require("node:assert/strict");
const { createFakeSupabase } = require("./fakeSupabase.cjs");
const { Permissions, EVERYONE_DEFAULT, toPgBigint } = require("../lib/serverPermissions");

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const A = id(1), B = id(2), C = id(3);
const G = id(10), G2 = id(11), S = id(20), CH = id(21), SECRET = id(22), S2 = id(25), CH2 = id(26);
const at = (m) => `2026-12-19T20:${String(m).padStart(2, "0")}:00Z`;
const READ_AT = "2026-12-19T20:50:00Z";
const seed = () => ({
  users: [
    { id: A, username: "demir", active_sessions: [{ id: "s-a" }] },
    { id: B, username: "mert", active_sessions: [{ id: "s-b" }] },
    { id: C, username: "ceren", active_sessions: [{ id: "s-c" }] },
  ],
  friendships: [{ user_id: A, friend_id: B, status: "accepted" }, { user_id: B, friend_id: A, status: "accepted" }],
  dm_messages: [
    { id: id(101), from_user_id: B, to_user_id: A, content: "Akşam turnuvaya giriyor muyuz?", created_at: at(31), read_at: READ_AT },
    { id: id(102), from_user_id: A, to_user_id: B, content: "Büyük ihtimalle", created_at: at(33), read_at: READ_AT },
    { id: id(103), from_user_id: B, to_user_id: A, content: "Kayıt 21:00'de kapanıyor.", created_at: at(41), read_at: READ_AT },
    { id: id(104), from_user_id: B, to_user_id: A, content: "Kerem de gelecekmiş", created_at: at(42), read_at: READ_AT },
    { id: id(105), from_user_id: B, to_user_id: A, content: "Discord'dan bir arkadaşı var", created_at: at(44), read_at: READ_AT },
    { id: id(106), from_user_id: B, to_user_id: A, content: "Saat 9 gibi girerim, sen?", created_at: at(46), read_at: READ_AT },
    { id: id(107), from_user_id: C, to_user_id: B, content: "ceren to mert", created_at: at(47) },
  ],
  groups: [{ id: G, name: "Hafta sonu ekibi" }, { id: G2, name: "Başka" }],
  group_members: [{ group_id: G, user_id: A }, { group_id: G, user_id: B }, { group_id: G2, user_id: B }],
  group_removals: [],
  group_read_state: [{ group_id: G, user_id: A, last_read_at: READ_AT }],
  group_messages: [
    { id: id(201), group_id: G, sender_id: B, content: "Pazar uygun mu?", created_at: at(10) },
    { id: id(202), group_id: G, sender_id: A, content: "Bence evet", created_at: at(12) },
    { id: id(203), group_id: G2, sender_id: B, content: "other group", created_at: at(13) },
  ],
  servers: [{ id: S, name: "Turnuva", owner_id: C }, { id: S2, name: "Other", owner_id: B }],
  server_members: [{ server_id: S, user_id: A }, { server_id: S, user_id: C }, { server_id: S2, user_id: B }],
  server_roles: [
    { id: id(30), server_id: S, name: "@everyone", is_everyone: true, position: 0, permissions: toPgBigint(EVERYONE_DEFAULT) },
    { id: id(31), server_id: S2, name: "@everyone", is_everyone: true, position: 0, permissions: toPgBigint(EVERYONE_DEFAULT) },
  ],
  server_member_roles: [],
  server_channels: [
    { id: CH, server_id: S, name: "turnuva-duyuru", type: "text", position: 0 },
    { id: SECRET, server_id: S, name: "yetkili", type: "text", position: 1 },
    { id: CH2, server_id: S2, name: "lobby", type: "text", position: 0 },
  ],
  server_channel_overrides: [
    { id: id(40), channel_id: SECRET, target_type: "role", target_id: id(30), allow_permissions: "0", deny_permissions: toPgBigint(Permissions.VIEW_CHANNEL) },
  ],
  server_channel_reads: [{ user_id: A, channel_id: CH, unread_count: 0, last_read_at: READ_AT }],
  server_messages: [
    { id: id(301), server_id: S, channel_id: CH, sender_id: C, content: "Kayıtlar açıldı", created_at: at(1) },
    { id: id(302), server_id: S, channel_id: CH, sender_id: C, content: "Kurallar", created_at: at(2) },
    { id: id(303), server_id: S, channel_id: CH, sender_id: C, content: "Saat 21:00", created_at: at(3) },
    { id: id(304), server_id: S, channel_id: SECRET, sender_id: C, content: "staff only", created_at: at(4) },
    { id: id(305), server_id: S2, channel_id: CH2, sender_id: B, content: "other server", created_at: at(5) },
  ],
  conversation_unread_marks: [],
});

const supabasePath = require.resolve("../db/supabase");
let fake = createFakeSupabase(seed());
const proxy = new Proxy({}, { get: (_t, k) => (typeof fake[k] === "function" ? fake[k].bind(fake) : fake[k]) });
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: proxy };

const express = require("express");
const { signToken } = require("../config/jwt");
const marks = require("../lib/unreadMarks");

const emitted = [];
const io = { to: (room) => ({ emit: (event, payload) => emitted.push({ room, event, payload }) }) };
const rows = (t) => fake._tables[t]?.rows || [];

(async () => {
  const app = express();
  app.use(express.json());
  app.set("io", io);
  app.use("/api/unread-marks", require("../routes/unreadMarks"));
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const users = { demir: [A, "s-a"], mert: [B, "s-b"], ceren: [C, "s-c"] };
  const call = async (who, method, body) => {
    const [uid, sid] = users[who];
    const res = await fetch(`${base}/api/unread-marks`, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${signToken({ id: uid, username: who, sid })}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };
  try {
    // Unauthenticated
    assert.equal((await fetch(`${base}/api/unread-marks`)).status, 401);

    // ---- DM, on a message (draft: Mert 20:41 -> 4, line above it)
    const dm = await call("demir", "PUT", { kind: "dm", peerId: B, messageId: id(103) });
    assert.equal(dm.status, 200, JSON.stringify(dm.body));
    assert.equal(dm.body.mark.count, 4);
    assert.equal(dm.body.mark.fromId, id(103));
    assert.equal(dm.body.mark.key, `dm:${B}`);
    const ev = emitted.filter((e) => e.event === "unread:mark");
    assert.equal(ev.length, 1);
    assert.equal(ev[0].room, `user:${A}`, "only my own devices hear about it");
    assert.ok(!emitted.some((e) => e.room === `user:${B}`), "the other person gets nothing");
    assert.ok(rows("dm_messages").filter((r) => r.to_user_id === A).every((r) => r.read_at === READ_AT), "read_at never rolled back");

    // My own message (20:33): the others after it, here 4.
    const own = await call("demir", "PUT", { kind: "dm", peerId: B, messageId: id(102) });
    assert.equal(own.body.mark.count, 4);
    assert.equal(rows("conversation_unread_marks").length, 1, "one mark per chat (upsert)");

    // Whole chat (list row): line above the newest, count at least 1.
    const whole = await call("demir", "PUT", { kind: "dm", peerId: B });
    assert.equal(whole.status, 200);
    assert.equal(whole.body.mark.fromId, id(106));
    assert.equal(whole.body.mark.count, 1);

    // Refusals: a message of another conversation, not a friend, myself, bad ids.
    assert.equal((await call("demir", "PUT", { kind: "dm", peerId: B, messageId: id(107) })).status, 404);
    assert.equal((await call("demir", "PUT", { kind: "dm", peerId: C })).status, 404, "not a friend");
    assert.equal((await call("demir", "PUT", { kind: "dm", peerId: A })).status, 400, "own DM");
    assert.equal((await call("demir", "PUT", { kind: "dm", peerId: B, messageId: "temp-1" })).status, 400);
    assert.equal((await call("demir", "PUT", { kind: "server", peerId: B })).status, 400);

    // ---- Group: member only; group_read_state untouched
    const grp = await call("demir", "PUT", { kind: "group", groupId: G, messageId: id(201) });
    assert.equal(grp.status, 200, JSON.stringify(grp.body));
    assert.equal(grp.body.mark.count, 1, "my own reply after it is not counted");
    assert.equal(rows("group_read_state")[0].last_read_at, READ_AT, "group read state never rolled back");
    assert.ok([403, 404].includes((await call("demir", "PUT", { kind: "group", groupId: G2 })).status), "not a member");
    assert.equal((await call("demir", "PUT", { kind: "group", groupId: G, messageId: id(203) })).status, 404, "a message of another group");

    // ---- Channel: VIEW_CHANNEL, the channel inside its server, unread_count raised
    const ch = await call("demir", "PUT", { kind: "channel", serverId: S, channelId: CH, messageId: id(302) });
    assert.equal(ch.status, 200, JSON.stringify(ch.body));
    assert.equal(ch.body.mark.count, 2);
    assert.equal(ch.body.mark.serverId, S);
    assert.equal(rows("server_channel_reads").find((r) => r.channel_id === CH).unread_count, 2, "white dot follows");
    assert.equal((await call("demir", "PUT", { kind: "channel", serverId: S, channelId: SECRET })).status, 404, "hidden channel");
    assert.equal((await call("demir", "PUT", { kind: "channel", serverId: S, channelId: CH2 })).status, 404, "another server's channel through mine");
    assert.equal((await call("demir", "PUT", { kind: "channel", serverId: S2, channelId: CH2 })).status, 404, "not a member");
    assert.equal((await call("demir", "PUT", { kind: "channel", serverId: S, channelId: CH, messageId: id(305) })).status, 404, "message of another server");

    // ---- List: live counts (a new message after the mark counts)
    rows("dm_messages").push({ id: id(108), from_user_id: B, to_user_id: A, content: "?", created_at: at(48) });
    const list = await call("demir", "GET");
    assert.equal(list.status, 200);
    assert.equal(list.body.ready, true);
    const byKey = Object.fromEntries(list.body.marks.map((m) => [m.key, m]));
    assert.equal(byKey[`dm:${B}`].count, 2, "newest + the one after it");
    assert.equal(byKey[`group:${G}`].count, 1);
    assert.equal(byKey[`channel:${CH}`].count, 2);
    assert.equal((await call("mert", "GET")).body.marks.length, 0, "marks are per user");

    // A mark whose access is gone drops out of the list.
    fake._tables.server_members.rows = rows("server_members").filter((r) => !(r.user_id === A && r.server_id === S));
    const after = await call("demir", "GET");
    assert.ok(!after.body.marks.some((m) => m.kind === "channel"), "left the server: channel mark gone");
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(!rows("conversation_unread_marks").some((r) => r.kind === "channel"), "and deleted");

    // ---- Clear
    emitted.length = 0;
    const cl = await call("demir", "DELETE", { kind: "dm", peerId: B });
    assert.equal(cl.status, 200);
    assert.equal(cl.body.cleared.cleared, true);
    assert.deepEqual(emitted.map((e) => [e.room, e.event]), [[`user:${A}`, "unread:mark"]]);
    assert.ok(!rows("conversation_unread_marks").some((r) => r.kind === "dm"));
    assert.equal((await call("demir", "DELETE", { kind: "dm", peerId: "nope" })).status, 400);

    // ---- Before the migration
    fake = createFakeSupabase(seed(), { missingTables: ["conversation_unread_marks"] });
    marks.__resetForTests();
    const nr = await call("demir", "GET");
    assert.equal(nr.status, 200);
    assert.equal(nr.body.ready, false);
    assert.deepEqual(nr.body.marks, []);
    const w = await call("demir", "PUT", { kind: "dm", peerId: B, messageId: id(103) });
    assert.equal(w.status, 503);
    assert.equal(w.body.code, "not_ready");
    assert.equal((await call("demir", "DELETE", { kind: "dm", peerId: B })).status, 503);

    console.log("unreadMarks.integration.test.cjs: ok");
  } finally {
    server.close();
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
