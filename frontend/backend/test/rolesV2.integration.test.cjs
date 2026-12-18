"use strict";

/**
 * Roles v2 (Dec 2026): what the redesigned role editor / channel overrides need from the API,
 * and that old apps keep working.
 *   - MANAGE_EMOJIS_AND_STICKERS and SEND_VOICE_MESSAGES are grantable (v2 list), clipped to
 *     what the actor holds
 *   - a legacy flag map (old app, legacy key list) never strips the v2-only bits
 *   - ADMINISTRATOR no longer fills every other bit
 *   - GET roles: legacy list unchanged, v2 list + memberCounts added
 *   - overrides: v2 keys only with keysVersion 2; a legacy PUT keeps a stored v2-only bit;
 *     categories take text + voice keys in v2
 *   - PUT roles/positions is one request
 * Run: node frontend/backend/test/rolesV2.integration.test.cjs
 */

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";

const http = require("http");
const assert = require("node:assert/strict");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const supabasePath = require.resolve("../db/supabase");
const pushPath = require.resolve("../lib/webPush");
require.cache[pushPath] = { id: pushPath, filename: pushPath, loaded: true, exports: new Proxy({}, { get: () => async () => ({ ok: true }) }) };

const P = require("../lib/serverPermissions");
const K = require("../lib/permissionKeys");
const { Permissions: F } = P;
const S = "srv-1";
const fake = createFakeSupabase({
  users: ["owner", "mod", "member", "member2"].map((id) => ({ id, username: id, active_sessions: [{ id: `s-${id}` }] })),
  servers: [{ id: S, owner_id: "owner", name: "S1" }],
  server_members: ["owner", "mod", "member", "member2"].map((u) => ({ server_id: S, user_id: u })),
  server_roles: [
    { id: "everyone", server_id: S, is_everyone: true, position: 0, permissions: P.toPgBigint(P.EVERYONE_DEFAULT) },
    { id: "low", server_id: S, is_everyone: false, position: 1, permissions: "0" },
    { id: "low2", server_id: S, is_everyone: false, position: 2, permissions: "0" },
    { id: "modrole", server_id: S, is_everyone: false, position: 3, permissions: P.toPgBigint(F.MANAGE_ROLES | F.KICK_MEMBERS) },
  ],
  server_member_roles: [
    { server_id: S, user_id: "mod", role_id: "modrole" },
    { server_id: S, user_id: "member", role_id: "low" },
    { server_id: S, user_id: "member2", role_id: "low" },
  ],
  server_channels: [
    { id: "general", server_id: S, type: "text", name: "general", position: 0 },
    { id: "cat", server_id: S, type: "category", name: "Cat", position: 1 },
    { id: "child", server_id: S, type: "text", name: "child", position: 2, parent_id: "cat" },
  ],
  server_channel_overrides: [],
  server_audit_logs: [],
});
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const io = {
  on() {},
  to() { return { emit() {} }; },
  in() { return { emit() {}, fetchSockets: async () => [], socketsJoin() {}, socketsLeave() {} }; },
  emit() {},
  of() { return io; },
  fetchSockets: async () => [],
  sockets: { adapter: { rooms: new Map() }, sockets: new Map() },
};

const express = require("express");
const { signToken } = require("../config/jwt");
const serversRouter = require("../routes/servers");
const rows = (t) => fake._tables[t]?.rows || [];
const role = (id) => rows("server_roles").find((r) => r.id === id);
const bits = (id) => BigInt(role(id).permissions);
const ovRow = (ch, id) => rows("server_channel_overrides").find((o) => o.channel_id === ch && o.target_id === id);

const failures = [];
let passed = 0;
async function check(name, fn) {
  try { await fn(); passed += 1; } catch (err) { failures.push(`${name}: ${String(err.message).split("\n")[0]}`); }
}
function legacyFlags(overrides) {
  const out = {};
  for (const k of K.EDITABLE_PERMISSION_KEYS) out[k] = false;
  return { ...out, ...overrides };
}

async function run() {
  const app = express();
  app.use(express.json());
  app.set("io", io);
  app.use("/servers", serversRouter);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (who, method, path, body) => {
    const res = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${signToken({ id: who, username: who, sid: `s-${who}` })}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };

  try {
    await check("GET roles keeps the legacy list and adds the v2 list + member counts", async () => {
      const r = await call("member", "GET", `/servers/${S}/roles`);
      assert.equal(r.status, 200);
      assert.deepEqual(r.body.editablePermissions, K.EDITABLE_PERMISSION_KEYS);
      assert.ok(!r.body.editablePermissions.includes("SEND_VOICE_MESSAGES"), "old apps never see the new keys");
      assert.ok(r.body.editablePermissionsV2.includes("MANAGE_EMOJIS_AND_STICKERS"));
      assert.ok(r.body.editablePermissionsV2.includes("SEND_VOICE_MESSAGES"));
      assert.equal(r.body.editablePermissionsV2.at(-1), "ADMINISTRATOR");
      assert.deepEqual(r.body.memberCounts, { low: 2, low2: 0, modrole: 1 });
    });

    await check("owner grants Ifadeleri yonet + Sesli mesaj (v2 flag map)", async () => {
      const r = await call("owner", "PATCH", `/servers/${S}/roles/low`, { permissions: { MANAGE_EMOJIS_AND_STICKERS: true, SEND_VOICE_MESSAGES: true, KICK_MEMBERS: false } });
      assert.equal(r.status, 200);
      assert.equal(bits("low") & F.MANAGE_EMOJIS_AND_STICKERS, F.MANAGE_EMOJIS_AND_STICKERS);
      assert.equal(bits("low") & F.SEND_VOICE_MESSAGES, F.SEND_VOICE_MESSAGES);
    });

    await check("a legacy flag map keeps the v2-only bits it cannot see", async () => {
      const before = bits("everyone");
      assert.equal(before & F.SEND_VOICE_MESSAGES, F.SEND_VOICE_MESSAGES);
      const flags = legacyFlags({ VIEW_CHANNEL: true, SEND_MESSAGES: true, ADD_REACTIONS: true });
      const r = await call("owner", "PATCH", `/servers/${S}/roles/everyone`, { permissions: flags });
      assert.equal(r.status, 200);
      assert.equal(bits("everyone") & F.SEND_VOICE_MESSAGES, F.SEND_VOICE_MESSAGES, "voice messages not stripped");
      assert.equal(bits("everyone") & F.USE_VAD, F.USE_VAD, "non-editable bit kept");
      assert.equal(bits("everyone") & F.ATTACH_FILES, 0n, "a named key is written");
      const r2 = await call("owner", "PATCH", `/servers/${S}/roles/low`, { permissions: legacyFlags({ KICK_MEMBERS: true }) });
      assert.equal(r2.status, 200);
      assert.equal(bits("low") & F.MANAGE_EMOJIS_AND_STICKERS, F.MANAGE_EMOJIS_AND_STICKERS, "emoji bit kept by an old app");
    });

    await check("a v2 flag map can turn the new bits off", async () => {
      const r = await call("owner", "PATCH", `/servers/${S}/roles/everyone`, { permissions: { SEND_VOICE_MESSAGES: false } });
      assert.equal(r.status, 200);
      assert.equal(bits("everyone") & F.SEND_VOICE_MESSAGES, 0n);
      await call("owner", "PATCH", `/servers/${S}/roles/everyone`, { permissions: { SEND_VOICE_MESSAGES: true, ATTACH_FILES: true } });
    });

    await check("non-owner cannot grant Ifadeleri yonet without holding it", async () => {
      const r = await call("mod", "PATCH", `/servers/${S}/roles/low2`, { permissions: { MANAGE_EMOJIS_AND_STICKERS: true, KICK_MEMBERS: true } });
      assert.equal(r.status, 200);
      assert.equal(bits("low2") & F.MANAGE_EMOJIS_AND_STICKERS, 0n, "clipped");
      assert.equal(bits("low2") & F.KICK_MEMBERS, F.KICK_MEMBERS, "held bit granted");
    });

    await check("ADMINISTRATOR no longer fills every editable bit", async () => {
      const r = await call("owner", "PATCH", `/servers/${S}/roles/low2`, { permissions: { ADMINISTRATOR: true, KICK_MEMBERS: false, BAN_MEMBERS: false } });
      assert.equal(r.status, 200);
      assert.equal(bits("low2") & F.ADMINISTRATOR, F.ADMINISTRATOR);
      assert.equal(bits("low2") & F.BAN_MEMBERS, 0n, "Yönetici alone, no hidden extra bits");
      const res = await P.resolveChannelPermissions(fake, S, "member", "general");
      assert.ok(res, "resolver still works");
      const r2 = await call("owner", "PATCH", `/servers/${S}/roles/low2`, { permissions: { ADMINISTRATOR: false } });
      assert.equal(r2.status, 200);
      assert.equal(bits("low2") & F.ADMINISTRATOR, 0n);
      assert.equal(bits("low2") & F.KICK_MEMBERS, 0n, "Hepsini kapat result");
    });

    await check("override GET: legacy keys unchanged, v2 keys listed separately", async () => {
      const r = await call("owner", "GET", `/servers/${S}/channels/general/overrides`);
      assert.equal(r.status, 200);
      assert.ok(!r.body.editableKeys.includes("SEND_VOICE_MESSAGES"));
      assert.ok(r.body.editableKeysV2.includes("SEND_VOICE_MESSAGES"));
      const c = await call("owner", "GET", `/servers/${S}/channels/cat/overrides`);
      assert.deepEqual(c.body.editableKeys, ["VIEW_CHANNEL", "CONNECT", "SPEAK", "SEND_MESSAGES", "CREATE_INSTANT_INVITE"]);
      for (const k of ["ATTACH_FILES", "EMBED_LINKS", "SEND_VOICE_MESSAGES", "STREAM", "MUTE_MEMBERS", "REQUEST_TO_SPEAK"]) assert.ok(c.body.editableKeysV2.includes(k), k);
    });

    await check("v2 override PUT denies voice messages; a legacy PUT keeps that deny", async () => {
      let r = await call("owner", "PUT", `/servers/${S}/channels/general/overrides`, { targetType: "role", targetId: "everyone", keysVersion: 2, permissions: { SEND_VOICE_MESSAGES: "deny", ADD_REACTIONS: "deny" } });
      assert.equal(r.status, 200);
      assert.equal(BigInt(ovRow("general", "everyone").deny_permissions) & F.SEND_VOICE_MESSAGES, F.SEND_VOICE_MESSAGES);
      // An old app clears the reactions deny (it omits inherit keys).
      r = await call("owner", "PUT", `/servers/${S}/channels/general/overrides`, { targetType: "role", targetId: "everyone", permissions: {} });
      assert.equal(r.status, 200);
      const row = ovRow("general", "everyone");
      assert.ok(row, "row not deleted: a v2-only deny is still in it");
      assert.equal(BigInt(row.deny_permissions), F.SEND_VOICE_MESSAGES);
      const can = P.hasPermission((await P.resolveChannelPermissions(fake, S, "member", "general")).bits, F.SEND_VOICE_MESSAGES);
      assert.equal(can, false, "voice messages denied in the channel");
      // A legacy PUT without keysVersion cannot write the v2 key.
      r = await call("owner", "PUT", `/servers/${S}/channels/general/overrides`, { targetType: "role", targetId: "everyone", permissions: { SEND_VOICE_MESSAGES: "allow" } });
      assert.equal(BigInt(ovRow("general", "everyone").allow_permissions) & F.SEND_VOICE_MESSAGES, 0n);
    });

    await check("v2 category override takes ATTACH_FILES and a synced child follows it", async () => {
      const r = await call("owner", "PUT", `/servers/${S}/channels/cat/overrides`, { targetType: "role", targetId: "everyone", keysVersion: 2, permissions: { ATTACH_FILES: "deny" } });
      assert.equal(r.status, 200);
      const can = P.hasPermission((await P.resolveChannelPermissions(fake, S, "member", "child")).bits, F.ATTACH_FILES);
      assert.equal(can, false);
      // Legacy category PUT (5 keys) keeps the ATTACH_FILES deny.
      await call("owner", "PUT", `/servers/${S}/channels/cat/overrides`, { targetType: "role", targetId: "everyone", permissions: { SEND_MESSAGES: "allow" } });
      assert.equal(BigInt(ovRow("cat", "everyone").deny_permissions) & F.ATTACH_FILES, F.ATTACH_FILES);
    });

    await check("one PUT reorders every role", async () => {
      const r = await call("owner", "PUT", `/servers/${S}/roles/positions`, { roleIds: ["low", "modrole", "low2"] });
      assert.equal(r.status, 200);
      assert.equal(role("low").position, 3);
      assert.equal(role("modrole").position, 2);
      assert.equal(role("low2").position, 1);
    });
  } finally {
    server.close();
  }

  console.log(`rolesV2: ${passed} passed, ${failures.length} failed`);
  if (failures.length) {
    for (const f of failures) console.error("  FAIL " + f);
    process.exit(1);
  }
  console.log("rolesV2.integration.test.cjs: ok");
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
