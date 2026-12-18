"use strict";

/**
 * Server mute on the account (20261218n_server_mute_sync.sql) through the real routes:
 *   - PATCH /servers/:id/me/settings takes mutedUntil / suppressEveryone / suppressRoles,
 *     keeps the old body (notificationLevel only) working, tells the member's other devices
 *     (server:member:settings on user:<id>), and gives the old level back on the first sync
 *     of a device-only mute (restoreLevel)
 *   - before the migration (no muted_until column): 409 MUTE_SYNC_UNAVAILABLE, level still works
 *   - PUT /servers/:id/channels/:cid/mute takes a category and announces server:channel:mute
 *   node frontend/backend/test/serverMuteSync.integration.test.cjs
 */

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";

const http = require("http");
const assert = require("node:assert/strict");
const { createFakeSupabase } = require("./fakeSupabase.cjs");
const { EVERYONE_DEFAULT, toPgBigint } = require("../lib/serverPermissions");

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const A = id(1);
const S = id(20);
const S2 = id(21);
const CAT = id(30);
const TXT = id(31);
const VOICE = id(32);
const fake = createFakeSupabase({
  users: [{ id: A, username: "alice", active_sessions: [{ id: "s-a" }] }],
  servers: [{ id: S, name: "Kamp", owner_id: id(9) }, { id: S2, name: "Eski", owner_id: id(9) }],
  server_members: [
    // Migrated row (has the new columns) and an old one (no columns yet).
    { server_id: S, user_id: A, notification_level: "mentions", muted_until: null, suppress_everyone: false, suppress_roles: false },
    { server_id: S2, user_id: A, notification_level: "all" },
  ],
  server_channels: [
    { id: CAT, server_id: S, name: "Arşiv", type: "category", position: 0 },
    { id: TXT, server_id: S, name: "genel", type: "text", position: 1, parent_id: CAT },
    { id: VOICE, server_id: S, name: "Ses", type: "voice", position: 2 },
  ],
  server_roles: [{ id: id(40), server_id: S, name: "@everyone", is_everyone: true, position: 0, permissions: toPgBigint(EVERYONE_DEFAULT), mentionable: false }],
  server_member_roles: [],
  server_channel_overrides: [],
  server_channel_mutes: [],
});
const supabasePath = require.resolve("../db/supabase");
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

(async () => {
  const express = require("express");
  const { signToken } = require("../config/jwt");
  const app = express();
  app.use(express.json());
  const emitted = [];
  app.set("io", { to: (room) => ({ emit: (ev, p) => emitted.push({ room, ev, p }) }) });
  app.use("/api/servers", require("../routes/servers"));
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}/api/servers`;
  const headers = { Authorization: `Bearer ${signToken({ id: A, username: "alice", sid: "s-a" })}`, "Content-Type": "application/json" };
  const patch = (sid, body) => fetch(`${base}/${sid}/me/settings`, { method: "PATCH", headers, body: JSON.stringify(body) });
  const row = (sid) => fake._tables.server_members.rows.find((r) => r.server_id === sid && r.user_id === A);

  try {
    // Old body still works.
    let res = await patch(S, { notificationLevel: "mentions" });
    assert.equal(res.status, 200);
    let body = await res.json();
    assert.equal(body.notificationLevel, "mentions");
    assert.equal(body.mutedUntil, null, "migrated row reports the mute");

    // First sync of a device-only mute: forever + the level from before it.
    emitted.length = 0;
    res = await patch(S, { mutedUntil: "forever", restoreLevel: "all" });
    assert.equal(res.status, 200);
    body = await res.json();
    assert.equal(body.mutedUntil, "forever");
    assert.equal(body.notificationLevel, "all", "level put back from before the device mute");
    assert.equal(row(S).muted_until, "infinity");
    const live = emitted.find((e) => e.ev === "server:member:settings");
    assert.equal(live?.room, `user:${A}`, "other devices told");
    assert.equal(live.p.mutedUntil, "forever");
    assert.equal(live.p.serverId, S);

    // A timed mute, suppress switches, then unmute: the level is not touched.
    const until = new Date(Date.now() + 3600e3).toISOString();
    body = await (await patch(S, { mutedUntil: until, suppressEveryone: true, suppressRoles: true })).json();
    assert.equal(body.mutedUntil, until);
    assert.equal(body.suppressEveryone, true);
    assert.equal(body.suppressRoles, true);
    assert.equal(body.notificationLevel, "all");
    body = await (await patch(S, { mutedUntil: null })).json();
    assert.equal(body.mutedUntil, null);
    assert.equal(body.notificationLevel, "all");

    // Validation.
    assert.equal((await patch(S, {})).status, 400);
    assert.equal((await patch(S, { mutedUntil: "yarın" })).status, 400);
    assert.equal((await patch(S, { notificationLevel: "loud" })).status, 400);

    // Before the migration (row without the columns): the level works, sync says 409.
    res = await patch(S2, { mutedUntil: "forever" });
    assert.equal(res.status, 409);
    assert.equal((await res.json()).code, "MUTE_SYNC_UNAVAILABLE");
    res = await patch(S2, { notificationLevel: "mentions" });
    assert.equal(res.status, 200);
    body = await res.json();
    assert.equal(body.notificationLevel, "mentions");
    assert.equal("mutedUntil" in body, false, "no mute key before the migration");

    // Category mute, announced to the member's devices; voice channels are refused.
    emitted.length = 0;
    res = await fetch(`${base}/${S}/channels/${CAT}/mute`, { method: "PUT", headers, body: JSON.stringify({ muted: true }) });
    assert.equal(res.status, 200, await res.clone().text());
    assert.ok(fake._tables.server_channel_mutes.rows.some((r) => r.channel_id === CAT && r.user_id === A));
    assert.deepEqual(emitted.find((e) => e.ev === "server:channel:mute")?.p, { serverId: S, channelId: CAT, muted: true });
    res = await fetch(`${base}/${S}/channels/${VOICE}/mute`, { method: "PUT", headers, body: JSON.stringify({ muted: true }) });
    assert.equal(res.status, 400);
    res = await fetch(`${base}/me/channel-mutes`, { headers });
    assert.deepEqual((await res.json()).channelIds, [CAT]);
    console.log("serverMuteSync integration test OK");
  } finally {
    server.close();
  }
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
