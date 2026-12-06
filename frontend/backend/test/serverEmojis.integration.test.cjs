"use strict";

/**
 * Server emoji and stickers (routes/serverExpressions.js, lib/serverExpressions/*).
 * Alice owns S1, Bob owns S2 (Alice is a plain member there). Carol is a plain member
 * of S1, Erin has a role with MANAGE_EMOJIS_AND_STICKERS, Dave is not a member.
 * Covers: before the migration (ready:false / 503 not_ready / tokens become text),
 * list / upload / rename / delete, permission, type and size checks, Descall+ level
 * slots, audit rows, the live event, cross-server ids, message token sanitizing on
 * send and edit, and image cleanup when the server is deleted.
 * Run: node frontend/backend/test/serverEmojis.integration.test.cjs
 */

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
process.env.NODE_ENV = "test";

const http = require("http");
const crypto = require("crypto");
const assert = require("node:assert/strict");
const sharp = require("sharp");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const supabasePath = require.resolve("../db/supabase");
const pushPath = require.resolve("../lib/webPush");
require.cache[pushPath] = { id: pushPath, filename: pushPath, loaded: true, exports: new Proxy({}, { get: () => async () => ({ ok: true }) }) };

const { Permissions, EVERYONE_DEFAULT, toPgBigint } = require("../lib/serverPermissions");

const S1 = "5e1f0000-0000-4000-8000-000000000001";
const S2 = "5e1f0000-0000-4000-8000-000000000002";
const C1 = "c1000000-0000-4000-8000-000000000001";
const C2 = "c2000000-0000-4000-8000-000000000002";
const S2_EMOJI = "e2000000-0000-4000-8000-0000000000aa";
const S2_STICKER = "f2000000-0000-4000-8000-0000000000bb";
const MSG_OLD = "a0000000-0000-4000-8000-000000000001";
const uid = (u) => `u-${u}`;

const users = ["alice", "bob", "carol", "dave", "erin", "tim"].map((u) => ({ id: uid(u), username: u, display_name: u.toUpperCase(), active_sessions: [{ id: `s-${u}` }] }));
const dbOpts = { missingTables: ["server_emojis", "server_stickers"] };
const fake = createFakeSupabase({
  users,
  servers: [
    { id: S1, name: "Kedi Kulubu", owner_id: uid("alice") },
    { id: S2, name: "Bob Base", owner_id: uid("bob") },
  ],
  server_members: [
    { server_id: S1, user_id: uid("alice") },
    { server_id: S1, user_id: uid("carol") },
    { server_id: S1, user_id: uid("erin") },
    { server_id: S1, user_id: uid("tim"), timeout_until: new Date(Date.now() + 3600e3).toISOString() },
    { server_id: S2, user_id: uid("bob") },
    { server_id: S2, user_id: uid("alice") },
  ],
  server_roles: [
    { id: "r1-every", server_id: S1, name: "@everyone", is_everyone: true, position: 0, permissions: toPgBigint(EVERYONE_DEFAULT) },
    { id: "r1-emoji", server_id: S1, name: "Emoji", is_everyone: false, position: 1, permissions: toPgBigint(Permissions.MANAGE_EMOJIS_AND_STICKERS) },
    { id: "r2-every", server_id: S2, name: "@everyone", is_everyone: true, position: 0, permissions: toPgBigint(EVERYONE_DEFAULT) },
  ],
  server_member_roles: [
    { server_id: S1, user_id: uid("erin"), role_id: "r1-emoji" },
    { server_id: S1, user_id: uid("tim"), role_id: "r1-emoji" },
  ],
  server_channels: [
    { id: C1, server_id: S1, name: "genel", type: "text", position: 0 },
    { id: C2, server_id: S2, name: "lobby", type: "text", position: 0 },
  ],
  server_channel_overrides: [],
  server_messages: [{ id: MSG_OLD, server_id: S1, channel_id: C1, sender_id: uid("alice"), content: "eski" }],
}, dbOpts);

// premium_boost_counts stand-in: boosts per server, changed by the test.
const boosts = {};
fake.rpc = async (name, args) => {
  if (name === "premium_boost_counts") {
    const out = {};
    for (const id of args.p_server_ids || []) out[id] = boosts[id] || 0;
    return { data: out, error: null };
  }
  return { data: null, error: { code: "PGRST202", message: `Could not find the function ${name}` } };
};
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const express = require("express");
const { signToken } = require("../config/jwt");
const serversRouter = require("../routes/servers");

const rows = (t) => fake._tables[t]?.rows || [];
const bucket = () => (fake.storage._buckets.media ||= new Map());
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

// ---- images
const frame = (data) => [0x21, 0xf9, 0x04, 0x00, 0x0a, 0x00, 0x00, 0x00, 0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0x02, 0x02, ...data, 0x00];
const ANIMATED_GIF = Buffer.from([
  ...Buffer.from("GIF89a", "latin1"), 1, 0, 1, 0, 0x80, 0, 0, 0, 0, 0, 255, 255, 255,
  0x21, 0xff, 0x0b, ...Buffer.from("NETSCAPE2.0", "latin1"), 3, 1, 0, 0, 0,
  ...frame([0x44, 0x01]), ...frame([0x4c, 0x01]), 0x3b,
]);
const png = (w = 200, h = 160, color = "#587af5") => sharp({ create: { width: w, height: h, channels: 4, background: color } }).png().toBuffer();
async function noisePng(side) {
  const raw = Buffer.alloc(side * side * 3);
  crypto.randomFillSync(raw);
  return sharp(raw, { raw: { width: side, height: side, channels: 3 } }).png({ compressionLevel: 0 }).toBuffer();
}

async function run() {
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
      headers: { "Content-Type": "application/json", ...auth(who) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };
  const upload = async (who, path, buf, { name, filename = "image.png", type = "image/png", description } = {}) => {
    const form = new FormData();
    form.append("file", new Blob([buf], { type }), filename);
    if (name !== undefined) form.append("name", name);
    if (description !== undefined) form.append("description", description);
    const res = await fetch(base + path, { method: "POST", headers: auth(who), body: form });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };
  const audits = (action) => rows("server_audit_logs").filter((r) => r.action === action);

  let kediId = null;
  let danceId = null;
  let stickerId = null;
  try {
    // ---- before the migration
    await check("before migration: list ready:false, nothing listed", async () => {
      const r = await call("carol", "GET", `/servers/${S1}/emojis`);
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.ready, false);
      assert.deepEqual(r.body.emojis, []);
      assert.equal(r.body.limits.slots, 50);
      const s = await call("carol", "GET", `/servers/${S1}/stickers`);
      assert.equal(s.body.ready, false);
      assert.deepEqual(s.body.stickers, []);
    });
    await check("before migration: upload / rename / delete → 503 not_ready", async () => {
      const r = await upload("alice", `/servers/${S1}/emojis`, await png(), { name: "kedi" });
      assert.equal(r.status, 503, JSON.stringify(r.body));
      assert.equal(r.body.code, "not_ready");
      assert.equal(bucket().size, 0, "nothing stored");
      const p = await call("alice", "PATCH", `/servers/${S1}/emojis/${S2_EMOJI}`, { name: "yeni" });
      assert.equal(p.status, 503);
      const d = await call("alice", "DELETE", `/servers/${S1}/emojis/${S2_EMOJI}`);
      assert.equal(d.status, 503);
    });

    dbOpts.missingTables = [];
    fake._tables.server_emojis = { rows: [{ id: S2_EMOJI, server_id: S2, name: "bobface", storage_path: `server-expressions/${S2}/emoji/${S2_EMOJI}.webp`, animated: false, created_by: uid("bob"), created_at: new Date().toISOString() }] };
    fake._tables.server_stickers = { rows: [{ id: S2_STICKER, server_id: S2, name: "bobwave", storage_path: `server-expressions/${S2}/sticker/${S2_STICKER}.webp`, animated: false, description: null, created_by: uid("bob"), created_at: new Date().toISOString() }] };
    bucket().set(`server-expressions/${S2}/emoji/${S2_EMOJI}.webp`, { body: Buffer.from("x"), contentType: "image/webp" });

    // ---- access
    await check("non-member list → 403", async () => {
      const r = await call("dave", "GET", `/servers/${S1}/emojis`);
      assert.equal(r.status, 403);
      assert.equal(r.body.code, "NOT_MEMBER");
    });
    await check("plain member cannot upload → 403 MISSING_PERMISSION", async () => {
      const r = await upload("carol", `/servers/${S1}/emojis`, await png(), { name: "kedi" });
      assert.equal(r.status, 403);
      assert.equal(r.body.code, "MISSING_PERMISSION");
      assert.equal(rows("server_emojis").filter((e) => e.server_id === S1).length, 0);
    });
    await check("timed-out manager cannot upload → 403 TIMED_OUT", async () => {
      const r = await upload("tim", `/servers/${S1}/emojis`, await png(), { name: "kedi" });
      assert.equal(r.status, 403);
      assert.equal(r.body.code, "TIMED_OUT");
    });

    // ---- upload
    await check("owner uploads a PNG → 201, resized WebP stored, audit, live event", async () => {
      const mark = emitted.length;
      const r = await upload("alice", `/servers/${S1}/emojis`, await png(300, 200), { name: "kedi" });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      kediId = r.body.emoji.id;
      assert.equal(r.body.emoji.name, "kedi");
      assert.equal(r.body.emoji.animated, false);
      assert.equal(r.body.emoji.createdBy.username, "alice");
      assert.match(r.body.emoji.url, new RegExp(`/media/server-expressions/${S1}/emoji/${kediId}\\.webp$`));
      const row = rows("server_emojis").find((e) => e.id === kediId);
      assert.equal(row.server_id, S1);
      const obj = bucket().get(row.storage_path);
      assert.equal(obj.contentType, "image/webp");
      const meta = await sharp(obj.body).metadata();
      assert.equal(meta.format, "webp");
      assert.ok(meta.width <= 128 && meta.height <= 128, `resized to fit 128 (${meta.width}x${meta.height})`);
      assert.equal(audits("EMOJI_CREATE").length, 1);
      assert.equal(audits("EMOJI_CREATE")[0].server_id, S1);
      const ev = emitted.slice(mark).find((e) => e.event === "server:emojis:updated");
      assert.ok(ev, "server:emojis:updated emitted");
      assert.equal(ev.room, `server:${S1}`);
      assert.equal(ev.payload.action, "create");
      assert.equal(ev.payload.item.id, kediId);
      assert.equal(ev.payload.item.createdBy, undefined, "the room event carries no uploader");
    });
    await check("animated GIF → animated emoji", async () => {
      const r = await upload("erin", `/servers/${S1}/emojis`, ANIMATED_GIF, { name: "dans", filename: "dans.gif", type: "image/gif" });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      danceId = r.body.emoji.id;
      assert.equal(r.body.emoji.animated, true);
      const obj = bucket().get(rows("server_emojis").find((e) => e.id === danceId).storage_path);
      assert.equal((await sharp(obj.body, { animated: true }).metadata()).pages, 2, "animation kept");
    });
    await check("name from the file name when none is given", async () => {
      const r = await upload("alice", `/servers/${S1}/emojis`, await png(64, 64, "#ffffff"), { filename: "Gülen Yüz.png" });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      assert.equal(r.body.emoji.name, "Gulen_Yuz");
    });
    await check("type is checked by bytes: JPEG, SVG and a renamed text file → 415", async () => {
      const jpeg = await sharp({ create: { width: 20, height: 20, channels: 3, background: "#000" } }).jpeg().toBuffer();
      assert.equal((await upload("alice", `/servers/${S1}/emojis`, jpeg, { name: "foto" })).status, 415);
      const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>');
      assert.equal((await upload("alice", `/servers/${S1}/emojis`, svg, { name: "vektor", filename: "a.png", type: "image/png" })).status, 415);
      assert.equal((await upload("alice", `/servers/${S1}/emojis`, Buffer.from("hello world, not an image"), { name: "metin" })).status, 415);
    });
    await check("size caps: emoji over 256 KB → 413, sticker over 512 KB → 413", async () => {
      const big = await noisePng(320);
      assert.ok(big.length > 256 * 1024 && big.length < 512 * 1024, `fixture ${big.length}`);
      const r = await upload("alice", `/servers/${S1}/emojis`, big, { name: "buyuk" });
      assert.equal(r.status, 413, JSON.stringify(r.body));
      assert.equal(r.body.code, "too_large");
      const huge = await noisePng(460);
      assert.ok(huge.length > 512 * 1024);
      const s = await upload("alice", `/servers/${S1}/stickers`, huge, { name: "kocaman" });
      assert.equal(s.status, 413);
    });
    await check("bad and duplicate names → 400 / 409 (case-insensitive)", async () => {
      assert.equal((await upload("alice", `/servers/${S1}/emojis`, await png(), { name: "k" })).status, 400);
      assert.equal((await upload("alice", `/servers/${S1}/emojis`, await png(), { name: "kötü isim" })).status, 400);
      const dup = await upload("alice", `/servers/${S1}/emojis`, await png(), { name: "KEDI" });
      assert.equal(dup.status, 409);
      assert.equal(dup.body.code, "name_taken");
    });

    // ---- list
    await check("member list: emojis, slots, no uploader for plain members", async () => {
      const r = await call("carol", "GET", `/servers/${S1}/emojis`);
      assert.equal(r.status, 200);
      assert.equal(r.body.ready, true);
      assert.deepEqual(r.body.emojis.map((e) => e.name), ["kedi", "dans", "Gulen_Yuz"]);
      assert.ok(r.body.emojis.every((e) => e.serverId === S1), "only this server");
      assert.equal(r.body.emojis[0].createdBy, undefined);
      assert.equal(r.body.emojis[0].storage_path, undefined, "no storage path");
      assert.deepEqual([r.body.limits.used, r.body.limits.slots, r.body.limits.level, r.body.limits.canManage], [3, 50, 0, false]);
      const m = await call("erin", "GET", `/servers/${S1}/emojis`);
      assert.equal(m.body.emojis[0].createdBy.username, "alice");
      assert.equal(m.body.limits.canManage, true);
    });

    // ---- slots follow the Descall+ level
    await check("free server: 50 emoji slots, then 409 slots_full", async () => {
      const now = Date.now();
      for (let i = 0; i < 46; i += 1) {
        rows("server_emojis").push({ id: crypto.randomUUID(), server_id: S1, name: `dolgu_${i}`, storage_path: `server-expressions/${S1}/emoji/d${i}.webp`, animated: false, created_by: uid("alice"), created_at: new Date(now + i).toISOString() });
      }
      const ok = await upload("alice", `/servers/${S1}/emojis`, await png(), { name: "elli" });
      assert.equal(ok.status, 201, JSON.stringify(ok.body));
      const full = await upload("alice", `/servers/${S1}/emojis`, await png(), { name: "ellibir" });
      assert.equal(full.status, 409);
      assert.deepEqual([full.body.code, full.body.used, full.body.slots], ["slots_full", 50, 50]);
    });
    await check("level 1 (2 boosts) → 100 slots", async () => {
      boosts[S1] = 2;
      const r = await upload("alice", `/servers/${S1}/emojis`, await png(), { name: "ellibir" });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      assert.equal(r.body.limits.slots, 100);
      assert.equal(r.body.limits.level, 1);
    });
    await check("stickers need level 3: 403 stickers_locked, then allowed at 10 boosts", async () => {
      const locked = await upload("alice", `/servers/${S1}/stickers`, await png(400, 400), { name: "selam" });
      assert.equal(locked.status, 403);
      assert.equal(locked.body.code, "stickers_locked");
      boosts[S1] = 10;
      const r = await upload("alice", `/servers/${S1}/stickers`, await png(400, 400), { name: "selam", description: "El sallayan kedi" });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      stickerId = r.body.sticker.id;
      assert.equal(r.body.sticker.description, "El sallayan kedi");
      assert.equal(r.body.limits.slots, 60);
      const meta = await sharp(bucket().get(rows("server_stickers").find((s) => s.id === stickerId).storage_path).body).metadata();
      assert.ok(meta.width <= 320 && meta.height <= 320);
      assert.equal(audits("STICKER_CREATE").length, 1);
    });

    // ---- rename / delete
    await check("rename → 200, audit with previous name, live event", async () => {
      const mark = emitted.length;
      const r = await call("erin", "PATCH", `/servers/${S1}/emojis/${kediId}`, { name: "kedicik" });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.emoji.name, "kedicik");
      const a = audits("EMOJI_UPDATE").at(-1);
      assert.deepEqual([a.changes.name, a.changes.previousName], ["kedicik", "kedi"]);
      assert.ok(emitted.slice(mark).some((e) => e.event === "server:emojis:updated" && e.payload.action === "update"));
      assert.equal((await call("erin", "PATCH", `/servers/${S1}/emojis/${kediId}`, { name: "DANS" })).status, 409);
      assert.equal((await call("erin", "PATCH", `/servers/${S1}/emojis/${kediId}`, { name: "a b" })).status, 400);
      assert.equal((await call("carol", "PATCH", `/servers/${S1}/emojis/${kediId}`, { name: "carolun" })).status, 403);
    });
    await check("sticker description edit", async () => {
      const r = await call("alice", "PATCH", `/servers/${S1}/stickers/${stickerId}`, { description: "Merhaba" });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.sticker.description, "Merhaba");
    });

    // ---- cross-server ids (AGENTS.md server scope)
    await check("rename / delete another server's emoji through own server → 404, untouched", async () => {
      const p = await call("alice", "PATCH", `/servers/${S1}/emojis/${S2_EMOJI}`, { name: "pwned" });
      assert.equal(p.status, 404);
      const d = await call("alice", "DELETE", `/servers/${S1}/emojis/${S2_EMOJI}`);
      assert.equal(d.status, 404);
      const ds = await call("alice", "DELETE", `/servers/${S1}/stickers/${S2_STICKER}`);
      assert.equal(ds.status, 404);
      assert.equal(rows("server_emojis").find((e) => e.id === S2_EMOJI).name, "bobface");
      assert.ok(rows("server_stickers").some((s) => s.id === S2_STICKER));
      assert.ok(bucket().has(`server-expressions/${S2}/emoji/${S2_EMOJI}.webp`));
      assert.equal(rows("server_audit_logs").filter((r) => r.target_id === S2_EMOJI || r.target_id === S2_STICKER).length, 0);
    });
    await check("on the other server without the permission → 403", async () => {
      assert.equal((await call("alice", "DELETE", `/servers/${S2}/emojis/${S2_EMOJI}`)).status, 403);
      assert.equal((await upload("alice", `/servers/${S2}/emojis`, await png(), { name: "sizma" })).status, 403);
    });
    await check("an emoji id of one kind used as the other → 404", async () => {
      assert.equal((await call("alice", "DELETE", `/servers/${S1}/stickers/${kediId}`)).status, 404);
    });

    await check("delete → 200, archived 7 days (image kept), audit, live event", async () => {
      const row = rows("server_emojis").find((e) => e.id === danceId);
      const mark = emitted.length;
      const r = await call("alice", "DELETE", `/servers/${S1}/emojis/${danceId}`);
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.archived, true);
      assert.equal(r.body.archivedItem.daysLeft, 7);
      assert.ok(!rows("server_emojis").some((e) => e.id === danceId));
      assert.ok(bucket().has(row.storage_path), "image kept for undo");
      assert.ok(rows("server_expression_archive").some((a) => a.id === danceId && a.server_id === S1 && a.kind === "emoji"));
      assert.equal(audits("EMOJI_DELETE").at(-1).changes.name, "dans");
      const ev = emitted.slice(mark).find((e) => e.event === "server:emojis:updated");
      assert.deepEqual([ev.payload.action, ev.payload.id, ev.payload.kind], ["delete", danceId, "emoji"]);
      assert.equal((await call("alice", "DELETE", `/servers/${S1}/emojis/${danceId}`)).status, 404);
    });
  } finally {
    server.close();
  }

  await socketChecks({ kediId, danceId, stickerId });

  await check("deleting the server removes its emoji images", async () => {
    const { deleteServerFully } = require("../lib/serverDeletion");
    const before = [...bucket().keys()].filter((k) => k.startsWith(`server-expressions/${S1}/`));
    assert.ok(before.length >= 3, `S1 has images (${before.length})`);
    await deleteServerFully(null, rows("servers").find((s) => s.id === S1), { actorId: uid("alice") });
    assert.equal([...bucket().keys()].filter((k) => k.startsWith(`server-expressions/${S1}/`)).length, 0);
    assert.ok(bucket().has(`server-expressions/${S2}/emoji/${S2_EMOJI}.webp`), "other server untouched");
  });

  console.log(`serverEmojis: ${passed.length} passed, ${failures.length} failed`);
  if (failures.length) {
    for (const f of failures) console.error("  FAIL " + f);
    process.exit(1);
  }
  console.log("serverEmojis.integration.test.cjs: ok");
  process.exit(0);
}

function makeSocket(userId, out) {
  const handlers = new Map();
  const rooms = new Set();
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

async function socketChecks({ kediId, stickerId }) {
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
  const alice = makeSocket(uid("alice"), []);
  sio.sockets.sockets.set(alice.sock.id, alice.sock);
  sio._conn(alice.sock);
  await new Promise((r) => setTimeout(r, 30));
  const send = async (content) => {
    const before = rows("server_messages").length;
    await alice.handlers.get("server:channel:message")({ serverId: S1, channelId: C1, tempId: `t-${Math.random()}`, content });
    const added = rows("server_messages").slice(before);
    const err = alice.out.filter((o) => o.ev === "server:channel:message:error").at(-1);
    assert.equal(added.length, 1, `stored (${err ? JSON.stringify(err.data) : "no error"})`);
    return added[0].content;
  };

  await check("send: own emoji kept (normalised), another server's emoji becomes :name:", async () => {
    const stored = await send(`selam <a:KEDI:${kediId}> ve <:bobface:${S2_EMOJI}>`);
    assert.equal(stored, `selam <:kedicik:${kediId}> ve :bobface:`);
  });
  await check("send: unknown / deleted emoji id becomes :name:", async () => {
    assert.equal(await send(`<:yok:${crypto.randomUUID()}>`), ":yok:");
  });
  await check("send: own sticker as the whole message is kept, another server's is text", async () => {
    assert.equal(await send(`<sticker:selam:${stickerId}>`), `<sticker:selam:${stickerId}>`);
    assert.equal(await send(`<sticker:bobwave:${S2_STICKER}>`), ":bobwave:");
    assert.equal(await send(`bak <sticker:selam:${stickerId}>`), "bak :selam:");
  });
  await check("edit: tokens sanitized the same way", async () => {
    await alice.handlers.get("server:channel:message:edit")({ serverId: S1, channelId: C1, messageId: MSG_OLD, newText: `yeni <:bobface:${S2_EMOJI}> <:kedi:${kediId}>` });
    assert.equal(rows("server_messages").find((m) => m.id === MSG_OLD).content, `yeni :bobface: <:kedicik:${kediId}>`);
  });
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
