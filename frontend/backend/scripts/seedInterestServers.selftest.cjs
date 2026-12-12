"use strict";

/**
 * seedInterestServers.cjs against an in-memory database: a dry run writes nothing, --apply
 * creates every first-wave server once (owner `admin`, channels, read-only overrides,
 * welcome channel + pinned message with <#id> links, icon + banner, catalog row), and a
 * second run only refreshes (idempotent, ids looked up by key).
 */

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
process.env.NODE_ENV = "test";

const assert = require("node:assert/strict");
const { createFakeSupabase } = require("../test/fakeSupabase.cjs");
const { INTEREST_SERVERS } = require("../content/interestServers");

const ADMIN = "00000000-0000-4000-8000-000000000009";
const fake = createFakeSupabase(
  {
    users: [{ id: ADMIN, username: "admin" }],
    servers: [],
    server_members: [],
    server_roles: [],
    server_channels: [],
    server_channel_overrides: [],
    server_messages: [],
    server_audit_logs: [],
    interest_servers: [],
  },
  { uniqueKeys: { interest_servers: ["key"] } }
);
const dbPath = require.resolve("../db/supabase");
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: fake };
const uploads = [];
const mediaPath = require.resolve("../routes/media");
require.cache[mediaPath] = {
  id: mediaPath,
  filename: mediaPath,
  loaded: true,
  exports: {
    _uploadPublicImage: async (file, folder) => {
      assert.equal(file.mimetype, "image/png");
      assert.ok(file.buffer.length > 500);
      uploads.push(folder);
      return { url: `https://placeholder.supabase.co/storage/v1/object/public/media/${folder}/${file.originalname}` };
    },
  },
};

const seed = require("./seedInterestServers.cjs");
const T = fake._tables;

(async () => {
  const quiet = console.log;
  console.log = () => {};
  try {
    assert.deepEqual(seed.parseArgs(["--apply", "--only=help,music"]), { apply: true, only: new Set(["help", "music"]) });

    await seed.main({ apply: false });
    assert.equal(T.servers.rows.length, 0, "dry run writes nothing");
    assert.equal(T.interest_servers.rows.length, 0);

    await seed.main({ apply: true });
    assert.equal(T.servers.rows.length, INTEREST_SERVERS.length);
    assert.equal(T.interest_servers.rows.length, INTEREST_SERVERS.length);
    assert.equal(uploads.length, INTEREST_SERVERS.length * 2, "icon + banner each");
    for (const entry of INTEREST_SERVERS) {
      const row = T.interest_servers.rows.find((r) => r.key === entry.key);
      const server = T.servers.rows.find((s) => s.id === row.server_id);
      assert.ok(server, entry.key);
      assert.equal(server.owner_id, ADMIN);
      assert.equal(server.is_public, true);
      assert.equal(server.listed_in_directory, true);
      assert.ok(server.icon_url.startsWith("https://"));
      assert.equal(row.min_age, entry.minAge);
      assert.equal(row.active, true);
      assert.ok(T.server_members.rows.some((m) => m.server_id === server.id && m.user_id === ADMIN));
      const welcome = T.server_messages.rows.find((m) => m.server_id === server.id);
      assert.equal(welcome.channel_id, server.welcome_channel_id);
      assert.ok(welcome.pinned_at);
      assert.ok(/<#[0-9a-f-]{36}>/.test(welcome.content), `${entry.key}: channel links`);
      assert.ok(T.server_audit_logs.rows.some((a) => a.server_id === server.id && a.action === "SERVER_CREATE"));
      const names = T.server_channels.rows.filter((c) => c.server_id === server.id && c.type === "text").map((c) => c.name);
      assert.ok(names.every((n) => /^[a-z0-9_-]+$/.test(n)), `${entry.key}: ascii slugs ${names}`);
    }
    const readOnly = INTEREST_SERVERS.flatMap((e) => e.categories.flatMap((c) => c.channels)).filter((c) => c.readOnly).length;
    assert.equal(T.server_channel_overrides.rows.length, readOnly);
    assert.ok(!/val[o]rant|league of leg[e]nds|riot/i.test(JSON.stringify(T.servers.rows) + JSON.stringify(T.server_channels.rows)));

    const before = { servers: T.servers.rows.length, channels: T.server_channels.rows.length, messages: T.server_messages.rows.length };
    T.interest_servers.rows.find((r) => r.key === "music").active = false; // an admin switched it off
    await seed.main({ apply: true });
    assert.deepEqual({ servers: T.servers.rows.length, channels: T.server_channels.rows.length, messages: T.server_messages.rows.length }, before, "second run creates nothing");
    assert.equal(T.interest_servers.rows.find((r) => r.key === "music").active, false, "a switched-off row stays off");

    // A half-finished run (server there, catalog row gone) is finished, not duplicated.
    T.interest_servers.rows = T.interest_servers.rows.filter((r) => r.key !== "code");
    await seed.main({ apply: true, only: new Set(["code"]) });
    assert.equal(T.servers.rows.length, before.servers);
    assert.ok(T.interest_servers.rows.find((r) => r.key === "code").server_id);

    // Boot auto seed (lib/interestServers/autoSeed.js): only keys without a server, never twice.
    const auto = require("../lib/interestServers/autoSeed");
    assert.deepEqual(auto.missingKeys(["a", "b", "c"], [{ key: "a", server_id: "s1" }, { key: "b", server_id: null }]), ["b", "c"]);
    const serversBefore = T.servers.rows.length;
    assert.deepEqual(await auto._attempt(), { done: true, created: 0 }, "everything seeded: nothing to do");
    assert.equal(T.servers.rows.length, serversBefore);
    const dropped = T.interest_servers.rows.find((r) => r.key === "code");
    T.servers.rows = T.servers.rows.filter((s) => s.id !== dropped.server_id);
    T.interest_servers.rows = T.interest_servers.rows.filter((r) => r.key !== "code");
    const res = await auto._attempt();
    assert.deepEqual(res, { done: true, created: 1 }, "a missing server is created again");
    assert.equal(T.servers.rows.length, serversBefore);
    assert.deepEqual(await auto._attempt(), { done: true, created: 0 });
  } finally {
    console.log = quiet;
  }
  console.log("seedInterestServers: ok");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
