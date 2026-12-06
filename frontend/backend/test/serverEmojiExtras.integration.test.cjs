"use strict";

/**
 * Server emoji and stickers, draft C extras (routes/serverExpressions.js,
 * lib/serverExpressions/extras*.js, migration 20261206i_server_expressions_extras.sql).
 * Alice owns S1 (#genel, #emoji-istekleri), Bob owns S2; Alice and Pam are members of S2 too.
 * Pam has Descall+, Alice does not. Carol is a plain member of S1, Dave is not a member.
 * Covers: before the extras migration (archive / favourites / requests empty, writes 503,
 * delete stays a hard delete), the boost ladder, use counts, archive + restore (slots, name,
 * other server's id), favourites (membership scope, cap), "other servers" list, the Descall+
 * rule on server / DM / group text and reactions, drop to create from a chat image (channel
 * permission + server scope), #emoji-istekleri requests with votes, and the public image redirect.
 * Run: node frontend/backend/test/serverEmojiExtras.integration.test.cjs
 */

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
process.env.NODE_ENV = "test";

const http = require("http");
const assert = require("node:assert/strict");
const sharp = require("sharp");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const supabasePath = require.resolve("../db/supabase");
const pushPath = require.resolve("../lib/webPush");
require.cache[pushPath] = { id: pushPath, filename: pushPath, loaded: true, exports: new Proxy({}, { get: () => async () => ({ ok: true }) }) };

const { Permissions, EVERYONE_DEFAULT, toPgBigint } = require("../lib/serverPermissions");

const S1 = "5e1f0000-0000-4000-8000-000000000011";
const S2 = "5e1f0000-0000-4000-8000-000000000012";
const S3 = "5e1f0000-0000-4000-8000-000000000013";
const C1 = "c1000000-0000-4000-8000-000000000011";
const CREQ = "c1000000-0000-4000-8000-0000000000aa";
const CHIDDEN = "c1000000-0000-4000-8000-0000000000bb";
const C2 = "c2000000-0000-4000-8000-000000000012";
const S2_EMOJI = "e2000000-0000-4000-8000-0000000000a1";
const S3_EMOJI = "e3000000-0000-4000-8000-0000000000a1";
const MSG_IMG = "a1000000-0000-4000-8000-000000000001";
const MSG_TXT = "a1000000-0000-4000-8000-000000000002";
const MSG_HIDDEN = "a1000000-0000-4000-8000-000000000003";
const MSG_S2 = "a2000000-0000-4000-8000-000000000001";
const REQ_PIZZA = "a1000000-0000-4000-8000-0000000000f1";
const REQ_TACO = "a1000000-0000-4000-8000-0000000000f2";
const REQ_DONE = "a1000000-0000-4000-8000-0000000000f3";
const uid = (u) => `u-${u}`;
const img = (name) => `sb://media-private/images/${name}.png`;

const users = ["alice", "bob", "carol", "dave", "pam", "zeynep"].map((u) => ({ id: uid(u), username: u, display_name: u.toUpperCase(), active_sessions: [{ id: `s-${u}` }] }));
const dbOpts = { missingTables: ["server_expression_archive", "server_expression_favorites", "server_emoji_request_state"] };
const now = Date.now();
const at = (min) => new Date(now - min * 60000).toISOString();
const fake = createFakeSupabase({
  users,
  servers: [
    { id: S1, name: "Gece Kuslari", owner_id: uid("alice") },
    { id: S2, name: "Piksel Atolye", owner_id: uid("bob") },
    { id: S3, name: "Uzak", owner_id: uid("bob") },
  ],
  server_members: [
    { server_id: S1, user_id: uid("alice") },
    { server_id: S1, user_id: uid("carol") },
    { server_id: S1, user_id: uid("pam") },
    { server_id: S1, user_id: uid("zeynep") },
    { server_id: S2, user_id: uid("bob") },
    { server_id: S2, user_id: uid("alice") },
    { server_id: S2, user_id: uid("pam") },
    { server_id: S3, user_id: uid("bob") },
  ],
  server_roles: [
    { id: "r1-every", server_id: S1, name: "@everyone", is_everyone: true, position: 0, permissions: toPgBigint(EVERYONE_DEFAULT) },
    { id: "r2-every", server_id: S2, name: "@everyone", is_everyone: true, position: 0, permissions: toPgBigint(EVERYONE_DEFAULT) },
    { id: "r3-every", server_id: S3, name: "@everyone", is_everyone: true, position: 0, permissions: toPgBigint(EVERYONE_DEFAULT) },
  ],
  server_member_roles: [],
  server_channels: [
    { id: C1, server_id: S1, name: "genel", type: "text", position: 0 },
    { id: CREQ, server_id: S1, name: "emoji-istekleri", type: "text", position: 1 },
    { id: CHIDDEN, server_id: S1, name: "yonetim", type: "text", position: 2 },
    { id: C2, server_id: S2, name: "lobby", type: "text", position: 0 },
  ],
  server_channel_overrides: [
    { id: "ov-hidden", channel_id: CHIDDEN, target_type: "role", target_id: "r1-every", allow_permissions: "0", deny_permissions: toPgBigint(Permissions.VIEW_CHANNEL) },
  ],
  server_messages: [
    { id: MSG_IMG, server_id: S1, channel_id: C1, sender_id: uid("carol"), content: "kahve", media_url: img("kahve"), media_type: "image", created_at: at(30) },
    { id: MSG_TXT, server_id: S1, channel_id: C1, sender_id: uid("carol"), content: "sadece yazi", media_url: null, media_type: null, created_at: at(29) },
    { id: MSG_HIDDEN, server_id: S1, channel_id: CHIDDEN, sender_id: uid("alice"), content: "gizli", media_url: img("gizli"), media_type: "image", created_at: at(28) },
    { id: MSG_S2, server_id: S2, channel_id: C2, sender_id: uid("bob"), content: "bob", media_url: img("bob"), media_type: "image", created_at: at(27) },
    { id: REQ_PIZZA, server_id: S1, channel_id: CREQ, sender_id: uid("zeynep"), content: "ekler misiniz :pizza:", media_url: img("pizza"), media_type: "image", created_at: at(20) },
    { id: REQ_TACO, server_id: S1, channel_id: CREQ, sender_id: uid("carol"), content: "taco lutfen", media_url: img("taco"), media_type: "image", created_at: at(19) },
    { id: REQ_DONE, server_id: S1, channel_id: CREQ, sender_id: uid("carol"), content: "metin, gorsel yok :kalp:", media_url: null, media_type: null, created_at: at(18) },
  ],
  reactions: [
    { message_id: REQ_PIZZA, conversation_type: "server", conversation_id: CREQ, user_id: uid("alice"), emoji: "+" },
    { message_id: REQ_PIZZA, conversation_type: "server", conversation_id: CREQ, user_id: uid("carol"), emoji: "+" },
    { message_id: REQ_PIZZA, conversation_type: "server", conversation_id: CREQ, user_id: uid("carol"), emoji: "x" },
    { message_id: REQ_PIZZA, conversation_type: "server", conversation_id: CREQ, user_id: uid("zeynep"), emoji: "+" },
    { message_id: REQ_TACO, conversation_type: "server", conversation_id: CREQ, user_id: uid("pam"), emoji: "+" },
  ],
  server_emojis: [
    { id: S2_EMOJI, server_id: S2, name: "gecekusu", storage_path: `server-expressions/${S2}/emoji/${S2_EMOJI}.webp`, animated: false, created_by: uid("bob"), created_at: at(100) },
    { id: S3_EMOJI, server_id: S3, name: "uzak", storage_path: `server-expressions/${S3}/emoji/${S3_EMOJI}.webp`, animated: false, created_by: uid("bob"), created_at: at(100) },
  ],
  server_stickers: [],
}, dbOpts);

const boosts = {};
const plusUsers = new Set([uid("pam")]);
fake.rpc = async (name, args) => {
  if (name === "premium_boost_counts") {
    const out = {};
    for (const id of args.p_server_ids || []) out[id] = boosts[id] || 0;
    return { data: out, error: null };
  }
  if (name === "premium_me") {
    return { data: plusUsers.has(args.p_user) ? { plan: "plus", status: "active" } : { plan: null, status: "none" }, error: null };
  }
  if (name === "server_expression_bump") {
    const table = args.p_kind === "sticker" ? "server_stickers" : "server_emojis";
    for (const r of fake._tables[table]?.rows || []) if ((args.p_ids || []).includes(r.id)) r.use_count = (Number(r.use_count) || 0) + 1;
    return { data: null, error: null };
  }
  return { data: null, error: { code: "PGRST202", message: `Could not find the function ${name}` } };
};
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const express = require("express");
const { signToken } = require("../config/jwt");
const serversRouter = require("../routes/servers");
const extrasStore = require("../lib/serverExpressions/extrasStore");

const rows = (t) => fake._tables[t]?.rows || [];
const media = () => (fake.storage._buckets.media ||= new Map());
const privateBucket = () => (fake.storage._buckets["media-private"] ||= new Map());
const emitted = [];
const io = {
  to: (room) => ({ emit: (event, payload) => emitted.push({ room, event, payload }), to: () => io.to(room) }),
  in: () => ({ fetchSockets: async () => [], socketsLeave() {}, socketsJoin() {} }),
  sockets: { adapter: { rooms: new Map() }, sockets: new Map() },
};

const failures = [];
const passed = [];
async function check(name, fn) {
  try {
    await fn();
    passed.push(name);
  } catch (err) {
    failures.push(`${name}: ${String(err.message).slice(0, 400)}`);
  }
}

const png = (w = 120, h = 120, color = "#587af5") => sharp({ create: { width: w, height: h, channels: 4, background: color } }).png().toBuffer();

async function run() {
  for (const n of ["kahve", "gizli", "bob", "pizza", "taco"]) privateBucket().set(`images/${n}.png`, { body: await png(), contentType: "image/png" });
  media().set(`server-expressions/${S2}/emoji/${S2_EMOJI}.webp`, { body: Buffer.from("x"), contentType: "image/webp" });

  const app = express();
  app.use(express.json());
  app.set("io", io);
  app.use("/servers", serversRouter);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const auth = (who) => ({ Authorization: `Bearer ${signToken({ id: uid(who), username: who, sid: `s-${who}` })}` });
  const call = async (who, method, path, body) => {
    const res = await fetch(base + path, {
      method,
      redirect: "manual",
      headers: { "Content-Type": "application/json", ...(who ? auth(who) : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => ({})), location: res.headers.get("location") };
  };
  const upload = async (who, path, buf, name) => {
    const form = new FormData();
    form.append("file", new Blob([buf], { type: "image/png" }), "a.png");
    if (name) form.append("name", name);
    const res = await fetch(base + path, { method: "POST", headers: auth(who), body: form });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };

  let kediId = null;
  try {
    // ---- before the extras migration
    await check("before extras migration: archive / favourites / requests empty, writes 503, delete is a hard delete", async () => {
      const up = await upload("alice", `/servers/${S1}/emojis`, await png(), "gecici");
      assert.equal(up.status, 201, JSON.stringify(up.body));
      const a = await call("alice", "GET", `/servers/${S1}/emojis/archive`);
      assert.equal(a.status, 200);
      assert.equal(a.body.ready, false);
      assert.deepEqual(a.body.items, []);
      const f = await call("alice", "GET", "/servers/expressions/favorites");
      assert.equal(f.body.ready, false);
      assert.equal((await call("alice", "PUT", "/servers/expressions/favorites", { kind: "emoji", id: up.body.emoji.id, on: true })).status, 503);
      const r = await call("alice", "GET", `/servers/${S1}/emojis/requests`);
      assert.equal(r.body.ready, false);
      assert.deepEqual(r.body.items, []);
      const path = rows("server_emojis").find((e) => e.id === up.body.emoji.id).storage_path;
      const d = await call("alice", "DELETE", `/servers/${S1}/emojis/${up.body.emoji.id}`);
      assert.equal(d.status, 200);
      assert.equal(d.body.archived, false);
      assert.ok(!media().has(path), "image removed");
      assert.equal((await call("alice", "POST", `/servers/${S1}/emojis/archive/${up.body.emoji.id}/restore`)).status, 503);
    });
    dbOpts.missingTables = [];

    // ---- ladder + use counts
    await check("limits carry the boost ladder (50 / 100 / 150 / 250 + stickers)", async () => {
      boosts[S1] = 11;
      const r = await call("alice", "GET", `/servers/${S1}/emojis`);
      assert.equal(r.status, 200);
      const l = r.body.limits.ladder;
      assert.deepEqual(l.map((s) => s.emojiSlots), [50, 100, 150, 250]);
      assert.deepEqual(l.map((s) => s.boosts), [0, 2, 5, 10]);
      assert.equal(l[3].stickerSlots, 60);
      assert.equal(l[3].current, true);
      assert.ok(l.every((s) => s.reached));
      boosts[S1] = 3;
      const r2 = await call("carol", "GET", `/servers/${S1}/emojis`);
      assert.deepEqual(r2.body.limits.ladder.map((s) => [s.reached, s.current]), [[true, false], [true, true], [false, false], [false, false]]);
      boosts[S1] = 11;
    });

    await check("use count: managers see how often each emoji was sent", async () => {
      const up = await upload("alice", `/servers/${S1}/emojis`, await png(), "kedi");
      assert.equal(up.status, 201);
      kediId = up.body.emoji.id;
      assert.equal(up.body.emoji.useCount, 0);
      extrasStore.bumpUsage(`hey <:kedi:${kediId}> <:kedi:${kediId}>`);
      await new Promise((r) => setTimeout(r, 20));
      const r = await call("alice", "GET", `/servers/${S1}/emojis`);
      assert.equal(r.body.emojis.find((e) => e.id === kediId).useCount, 1, "one message = one use");
      const c = await call("carol", "GET", `/servers/${S1}/emojis`);
      assert.equal(c.body.emojis.find((e) => e.id === kediId).useCount, undefined, "plain members get no counts");
    });

    // ---- archive + restore
    await check("delete → archive 7 days, restore brings the same id back", async () => {
      const row = rows("server_emojis").find((e) => e.id === kediId);
      const d = await call("alice", "DELETE", `/servers/${S1}/emojis/${kediId}`);
      assert.equal(d.status, 200);
      assert.equal(d.body.archived, true);
      assert.ok(media().has(row.storage_path), "image kept");
      const list = await call("alice", "GET", `/servers/${S1}/emojis/archive`);
      assert.equal(list.body.ready, true);
      assert.deepEqual(list.body.items.map((i) => [i.id, i.name, i.daysLeft]), [[kediId, "kedi", 7]]);
      assert.equal((await call("carol", "GET", `/servers/${S1}/emojis/archive`)).status, 403, "plain member");
      assert.equal((await call("carol", "POST", `/servers/${S1}/emojis/archive/${kediId}/restore`)).status, 403);
      const r = await call("alice", "POST", `/servers/${S1}/emojis/archive/${kediId}/restore`);
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.emoji.id, kediId);
      assert.equal(r.body.emoji.useCount, 1, "counter comes back");
      assert.ok(rows("server_emojis").some((e) => e.id === kediId && e.server_id === S1));
      assert.ok(!rows("server_expression_archive").some((a) => a.id === kediId));
      assert.ok(rows("server_audit_logs").some((a) => a.action === "EMOJI_RESTORE" && a.target_id === kediId));
    });

    await check("restore refuses a taken name, an expired row and another server's archive", async () => {
      await call("alice", "DELETE", `/servers/${S1}/emojis/${kediId}`);
      const again = await upload("alice", `/servers/${S1}/emojis`, await png(), "KEDI");
      assert.equal(again.status, 201);
      assert.equal((await call("alice", "POST", `/servers/${S1}/emojis/archive/${kediId}/restore`)).body.code, "name_taken");
      await call("alice", "DELETE", `/servers/${S1}/emojis/${again.body.emoji.id}`);
      // Another server's archived id through S1 (alice manages S1, not S2).
      await call("bob", "DELETE", `/servers/${S2}/emojis/${S2_EMOJI}`);
      assert.equal((await call("alice", "POST", `/servers/${S1}/emojis/archive/${S2_EMOJI}/restore`)).status, 404);
      assert.equal((await call("alice", "POST", `/servers/${S2}/emojis/archive/${S2_EMOJI}/restore`)).status, 403);
      assert.ok(rows("server_expression_archive").some((a) => a.id === S2_EMOJI), "untouched");
      const ok = await call("bob", "POST", `/servers/${S2}/emojis/archive/${S2_EMOJI}/restore`);
      assert.equal(ok.status, 200);
      // Expired: purge_after in the past.
      const arch = rows("server_expression_archive").find((a) => a.id === kediId);
      arch.purge_after = new Date(Date.now() - 1000).toISOString();
      assert.equal((await call("alice", "POST", `/servers/${S1}/emojis/archive/${kediId}/restore`)).status, 404);
      const n = await extrasStore.purgeExpired({ serverId: S1, force: true });
      assert.equal(n, 1);
      assert.ok(!rows("server_expression_archive").some((a) => a.id === kediId));
      assert.ok(!media().has(arch.storage_path), "image purged");
    });

    // ---- favourites
    await check("favourites: own servers' items only, list, unpin, cap", async () => {
      const made = await upload("alice", `/servers/${S1}/emojis`, await png(), "favori");
      assert.equal(made.status, 201);
      const mine = rows("server_emojis").find((e) => e.id === made.body.emoji.id);
      assert.equal((await call("carol", "PUT", "/servers/expressions/favorites", { kind: "emoji", id: mine.id, on: true })).status, 200);
      assert.equal((await call("carol", "PUT", "/servers/expressions/favorites", { kind: "emoji", id: S2_EMOJI, on: true })).status, 404, "S2: not a member");
      assert.equal((await call("carol", "PUT", "/servers/expressions/favorites", { kind: "sticker", id: mine.id, on: true })).status, 404, "wrong kind");
      assert.equal((await call("carol", "PUT", "/servers/expressions/favorites", { kind: "emoji", id: "nope" })).status, 400);
      const l = await call("carol", "GET", "/servers/expressions/favorites");
      assert.equal(l.body.ready, true);
      assert.deepEqual(l.body.items.map((i) => [i.kind, i.id, i.serverId]), [["emoji", mine.id, S1]]);
      assert.equal((await call("alice", "GET", "/servers/expressions/favorites")).body.items.length, 0, "per account");
      await call("carol", "PUT", "/servers/expressions/favorites", { kind: "emoji", id: mine.id, on: false });
      assert.equal((await call("carol", "GET", "/servers/expressions/favorites")).body.items.length, 0);
      for (let i = 0; i < 60; i += 1) fake._tables.server_expression_favorites.rows.push({ user_id: uid("carol"), kind: "emoji", item_id: `f${i}`, server_id: S1, created_at: at(1) });
      assert.equal((await call("carol", "PUT", "/servers/expressions/favorites", { kind: "emoji", id: mine.id, on: true })).body.code, "favorites_full");
      fake._tables.server_expression_favorites.rows = [];
    });

    // ---- other servers (Descall+)
    await check("other servers list: member servers only, plus flag", async () => {
      const p = await call("pam", "GET", `/servers/expressions/mine?except=${S1}`);
      assert.equal(p.status, 200);
      assert.equal(p.body.plus, true);
      assert.deepEqual(p.body.servers.map((s) => s.id), [S2]);
      assert.deepEqual(p.body.servers[0].emojis.map((e) => e.name), ["gecekusu"]);
      const a = await call("alice", "GET", `/servers/expressions/mine?except=${S1}`);
      assert.equal(a.body.plus, false);
      assert.ok(!a.body.servers.some((s) => s.id === S3), "never a server you are not in");
    });

    await check("Descall+ rule: server, DM and group text", async () => {
      const tok = `<:gecekusu:${S2_EMOJI}>`;
      const far = `<:uzak:${S3_EMOJI}>`;
      assert.equal(await extrasStore.sanitizeForSender(`hey ${tok}`, { serverId: S1, senderId: uid("pam") }), `hey ${tok}`, "plus member of S2");
      assert.equal(await extrasStore.sanitizeForSender(`hey ${tok}`, { serverId: S1, senderId: uid("alice") }), "hey :gecekusu:", "no plus");
      assert.equal(await extrasStore.sanitizeForSender(far, { serverId: S1, senderId: uid("pam") }), ":uzak:", "plus but not a member of S3");
      assert.equal(await extrasStore.sanitizeForSender(`dm ${tok}`, { senderId: uid("pam") }), `dm ${tok}`, "DM with plus");
      assert.equal(await extrasStore.sanitizeForSender(`dm ${tok}`, { senderId: uid("alice") }), "dm :gecekusu:", "DM without plus");
      assert.equal(await extrasStore.sanitizeForSender(`dm ${tok}`, { senderId: null }), "dm :gecekusu:");
    });

    // ---- drop to create from a chat image
    await check("from-message: image of a readable channel becomes an emoji", async () => {
      const r = await call("alice", "POST", `/servers/${S1}/emojis/from-message`, { channelId: C1, messageId: MSG_IMG, name: "kahve_vakti" });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      assert.equal(r.body.emoji.name, "kahve_vakti");
      const row = rows("server_emojis").find((e) => e.id === r.body.emoji.id);
      assert.equal(row.server_id, S1);
      assert.ok(media().has(row.storage_path));
      assert.ok(rows("server_audit_logs").some((a) => a.action === "EMOJI_CREATE" && a.changes?.fromMessage === MSG_IMG));
    });
    await check("from-message: sticker kind, text-only message, bad name", async () => {
      const s = await call("alice", "POST", `/servers/${S1}/stickers/from-message`, { channelId: C1, messageId: MSG_IMG, name: "kahve_st" });
      assert.equal(s.status, 201, JSON.stringify(s.body));
      assert.equal((await call("alice", "POST", `/servers/${S1}/emojis/from-message`, { channelId: C1, messageId: MSG_TXT, name: "yazi" })).body.code, "no_image");
      assert.equal((await call("alice", "POST", `/servers/${S1}/emojis/from-message`, { channelId: C1, messageId: MSG_IMG, name: "x" })).body.code, "invalid_name");
    });
    await check("from-message: server scope (other server's message / channel → 404) and permission", async () => {
      const before = rows("server_emojis").length;
      assert.equal((await call("alice", "POST", `/servers/${S1}/emojis/from-message`, { channelId: C2, messageId: MSG_S2, name: "calinti" })).status, 404);
      assert.equal((await call("alice", "POST", `/servers/${S1}/emojis/from-message`, { channelId: C1, messageId: MSG_S2, name: "calinti" })).status, 404);
      assert.equal((await call("carol", "POST", `/servers/${S1}/emojis/from-message`, { channelId: C1, messageId: MSG_IMG, name: "carolun" })).status, 403);
      assert.equal(rows("server_emojis").length, before, "nothing created");
    });

    // ---- requests
    await check("requests: #emoji-istekleri images with a name, most votes first, author not counted", async () => {
      const r = await call("carol", "GET", `/servers/${S1}/emojis/requests`);
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.channel.id, CREQ);
      assert.deepEqual(r.body.items.map((i) => [i.name, i.votes]), [["pizza", 2], ["taco", 1]]);
      assert.equal(r.body.items[0].author.username, "zeynep");
      assert.equal(r.body.canManage, false);
      assert.equal((await call("dave", "GET", `/servers/${S1}/emojis/requests`)).status, 403);
    });
    await check("requests: add through from-message marks it added, dismiss hides it", async () => {
      const add = await call("alice", "POST", `/servers/${S1}/emojis/from-message`, { channelId: CREQ, messageId: REQ_PIZZA, name: "pizza", fromRequest: true });
      assert.equal(add.status, 201, JSON.stringify(add.body));
      assert.equal(rows("server_emoji_request_state").find((s) => s.message_id === REQ_PIZZA).state, "added");
      assert.equal((await call("carol", "POST", `/servers/${S1}/emojis/requests/${REQ_TACO}/dismiss`)).status, 403);
      assert.equal((await call("alice", "POST", `/servers/${S1}/emojis/requests/${MSG_IMG}/dismiss`)).status, 404, "not a request channel message");
      assert.equal((await call("bob", "POST", `/servers/${S2}/emojis/requests/${REQ_TACO}/dismiss`)).status, 404, "other server");
      assert.equal((await call("alice", "POST", `/servers/${S1}/emojis/requests/${REQ_TACO}/dismiss`)).status, 200);
      const r = await call("alice", "GET", `/servers/${S1}/emojis/requests`);
      assert.deepEqual(r.body.items, []);
    });

    // ---- public image
    await check("image redirect: 302 to the public object, unknown → 404", async () => {
      const r = await call(null, "GET", `/servers/expressions/emoji/${S2_EMOJI}/image`);
      assert.equal(r.status, 302);
      assert.ok(r.location.endsWith(`server-expressions/${S2}/emoji/${S2_EMOJI}.webp`));
      assert.equal((await call(null, "GET", `/servers/expressions/emoji/${crypto.randomUUID()}/image`)).status, 404);
      assert.equal((await call(null, "GET", `/servers/expressions/banana/${S2_EMOJI}/image`)).status, 404);
    });
  } finally {
    server.close();
  }

  await socketChecks();

  console.log(`serverEmojiExtras: ${passed.length} passed, ${failures.length} failed`);
  if (failures.length) {
    for (const f of failures) console.error("  FAIL " + f);
    process.exit(1);
  }
  console.log("serverEmojiExtras.integration.test.cjs: ok");
  process.exit(0);
}

function makeSocket(userId) {
  const handlers = new Map();
  const rooms = new Set();
  const out = [];
  const sock = {
    id: `sock-${userId}`,
    user: { id: userId, username: userId.slice(2) },
    handshake: { auth: {} },
    data: {},
    rooms,
    on(ev, fn) { handlers.set(ev, fn); },
    onAny() {}, use() {},
    emit(ev, data) { out.push({ ev, data }); },
    join(r) { (Array.isArray(r) ? r : [r]).forEach((x) => rooms.add(x)); },
    leave(r) { rooms.delete(r); },
    to(room) { return { emit: (event, payload) => emitted.push({ room, event, payload }) }; },
    broadcast: { emit() {}, to: (r) => ({ emit: (event, payload) => emitted.push({ room: r, event, payload }) }) },
    disconnect() {},
  };
  return { sock, handlers, out };
}

async function socketChecks() {
  const sio = {
    _conn: null,
    on(ev, fn) { if (ev === "connection") this._conn = fn; },
    to(room) { return { emit: (event, payload) => emitted.push({ room, event, payload }), to: () => sio.to(room) }; },
    in(room) { return { ...sio.to(room), socketsLeave() {}, socketsJoin() {}, fetchSockets: async () => [] }; },
    emit() {},
    sockets: { sockets: new Map(), adapter: { rooms: new Map() } },
    of() { return sio; },
    fetchSockets: async () => [],
  };
  const { registerSocketHandlers } = require("../socket/handlers");
  registerSocketHandlers(sio);
  const connect = async (who) => {
    const s = makeSocket(uid(who));
    sio.sockets.sockets.set(s.sock.id, s.sock);
    sio._conn(s.sock);
    await new Promise((r) => setTimeout(r, 30));
    return s;
  };
  const pam = await connect("pam");
  const alice = await connect("alice");
  const send = async (s, content) => {
    const before = rows("server_messages").length;
    await s.handlers.get("server:channel:message")({ serverId: S1, channelId: C1, tempId: `t-${Math.random()}`, content });
    const added = rows("server_messages").slice(before);
    assert.equal(added.length, 1, "stored");
    return added[0].content;
  };
  const react = (s, emoji) => new Promise((resolve) => {
    s.handlers.get("reaction:add")({ messageId: MSG_IMG, conversationType: "server", conversationId: C1, emoji }, resolve);
  });
  const own = rows("server_emojis").find((e) => e.server_id === S1);
  const ownTok = `<:${own.name}:${own.id}>`;
  const foreignTok = `<:gecekusu:${S2_EMOJI}>`;

  await check("server send: Descall+ member keeps another server's emoji, others get :name:", async () => {
    assert.equal(await send(pam, `selam ${foreignTok}`), `selam ${foreignTok}`);
    assert.equal(await send(alice, `selam ${foreignTok}`), "selam :gecekusu:");
    assert.equal(await send(pam, `<:uzak:${S3_EMOJI}>`), ":uzak:", "not a member of S3");
  });
  await check("server send bumps the use counter", async () => {
    const before = Number(rows("server_emojis").find((e) => e.id === own.id).use_count) || 0;
    await send(alice, `bak ${ownTok}`);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(Number(rows("server_emojis").find((e) => e.id === own.id).use_count), before + 1);
  });
  await check("reactions: own server emoji ok, another server's only with Descall+", async () => {
    assert.deepEqual(await react(alice, ownTok), { ok: true });
    assert.equal((await react(alice, foreignTok)).ok, false);
    assert.deepEqual(await react(pam, foreignTok), { ok: true });
    assert.equal((await react(pam, `<:uzak:${S3_EMOJI}>`)).ok, false);
    assert.ok(rows("reactions").some((r) => r.emoji === ownTok && r.user_id === uid("alice")));
  });
}

const crypto = require("crypto");

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
