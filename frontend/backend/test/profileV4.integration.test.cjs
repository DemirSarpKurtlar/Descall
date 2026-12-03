"use strict";

/**
 * Settings v4 "Profil" (draft A): links, per-field visibility, status timer, weekly views.
 *   - /api/me/profile GET / PUT (validation, 503 before the migration), /views, /links/verify
 *   - GET /auth/users/:id per viewer: stranger, friend, self, ?as=public preview; view counting
 *   - /friends/mutual hides shared servers when the owner switched them off
 *   - toPublicUser / pickChatCosmetics / enrichFriendEntry for strangers
 *   - the status timer sweep empties the status and broadcasts it
 *   node frontend/backend/test/profileV4.integration.test.cjs
 */

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
process.env.NODE_ENV = "test";

const http = require("http");
const assert = require("node:assert/strict");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const OWNER = "11111111-1111-4111-8111-111111111111";
const FRIEND = "22222222-2222-4222-8222-222222222222";
const STRANGER = "33333333-3333-4333-8333-333333333333";
const session = (id) => [{ id: `s-${id.slice(0, 4)}`, createdAt: new Date().toISOString() }];

const fake = createFakeSupabase({
  users: [
    { id: OWNER, username: "owner", display_name: "Owner", bio: "Gizli biyografi", custom_status: "Çalışıyorum", created_at: "2025-01-01T00:00:00Z", active_sessions: session(OWNER), profile_links: [], profile_visibility: {}, custom_status_expires_at: null, equipped_country_id: null },
    { id: FRIEND, username: "friend", active_sessions: session(FRIEND), profile_links: [], profile_visibility: {} },
    { id: STRANGER, username: "stranger", active_sessions: session(STRANGER), profile_links: [], profile_visibility: {} },
  ],
  friendships: [{ user_id: OWNER, friend_id: FRIEND, status: "accepted", created_at: "2025-02-01T00:00:00Z" }],
  server_members: [
    { server_id: "srv-1", user_id: OWNER, temporary: false },
    { server_id: "srv-1", user_id: STRANGER, temporary: false },
  ],
  servers: [{ id: "srv-1", name: "Ortak", icon_url: null }],
  profile_views: [],
});
const supabasePath = require.resolve("../db/supabase");
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const express = require("express");
const { signToken } = require("../config/jwt");
const privacy = require("../lib/profilePrivacy");
const views = require("../lib/profileViews");
const userProfile = require("../lib/userProfile");
const statusExpiry = require("../lib/statusExpiry");
const { createProfileExtrasRouter } = require("../routes/profileExtras");

const pages = new Map(); // url -> html for the rel="me" check
const fetchPage = async (url) => {
  if (!pages.has(url)) throw new Error("unreachable");
  return { body: pages.get(url), finalUrl: url };
};

async function main() {
  const app = express();
  app.use(express.json());
  const events = [];
  app.set("io", { to: (room) => ({ emit: (ev, p) => events.push({ room, ev, p }) }), sockets: { adapter: { rooms: new Map() }, sockets: new Map() } });
  app.use("/api/me/profile", createProfileExtrasRouter({ fetchPage }));
  app.use("/auth", require("../routes/auth"));
  app.use("/friends", require("../routes/friends"));
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const tok = (id, username) => signToken({ id, username, sid: `s-${id.slice(0, 4)}` });
  const call = async (method, path, id, username, body) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { Authorization: `Bearer ${tok(id, username)}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };
  const owner = (m, p, b) => call(m, p, OWNER, "owner", b);
  const ownerRow = () => fake._tables.users.rows.find((u) => u.id === OWNER);

  try {
    // Defaults
    let r = await owner("GET", "/api/me/profile");
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.ready, true);
    assert.equal(r.body.visibility.bio, "everyone");
    assert.deepEqual(r.body.links, []);
    assert.equal(r.body.profileUrl, "https://descall.com/r/owner");

    // Validation
    r = await owner("PUT", "/api/me/profile", { links: ["http://insecure.com"] });
    assert.equal(r.status, 400);
    assert.equal(r.body.error, "link_https_only");
    r = await owner("PUT", "/api/me/profile", { links: ["a.com", "b.com", "c.com", "d.com", "e.com", "f.com"] });
    assert.equal(r.body.error, "links_too_many");
    r = await owner("PUT", "/api/me/profile", { visibility: { bio: "secret" } });
    assert.equal(r.body.error, "visibility_invalid");
    r = await owner("PUT", "/api/me/profile", { customStatusExpiresAt: "2001-01-01T00:00:00Z" });
    assert.equal(r.body.error, "expiry_past");

    // Save links + visibility + a timer
    const in4h = new Date(Date.now() + 4 * 3600 * 1000).toISOString();
    events.length = 0;
    r = await owner("PUT", "/api/me/profile", {
      links: ["github.com/owner", "https://owner.dev"],
      visibility: { bio: "friends", links: "friends", joined: "friends", country: "everyone", status: "everyone", sharedServers: false },
      customStatusExpiresAt: in4h,
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.links.map((l) => l.kind), ["github", "website"]);
    assert.equal(r.body.links.every((l) => l.verified === false), true);
    assert.equal(r.body.customStatusExpiresAt, new Date(in4h).toISOString());
    assert.deepEqual(ownerRow().profile_links.map((l) => l.url), ["https://github.com/owner", "https://owner.dev/"]);
    assert.equal(ownerRow().profile_visibility.bio, "friends");
    assert.ok(events.some((e) => e.room === `user:${OWNER}` && e.ev === "user:profile:updated"), "profile re-broadcast");

    // Stranger: friends-only fields are gone; the view is counted once.
    r = await call("GET", `/auth/users/${OWNER}`, STRANGER, "stranger");
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.user.bio, null);
    assert.equal(r.body.user.createdAt, null);
    assert.equal(r.body.user.created_at, null);
    assert.deepEqual(r.body.user.profileLinks, []);
    assert.equal(r.body.user.customStatus, "Çalışıyorum", "status left on Herkes");
    assert.deepEqual(r.body.user.profileHidden, ["bio", "links", "joined"]);
    assert.ok(!JSON.stringify(r.body).includes("Gizli biyografi"), "no bio anywhere in the payload");
    await call("GET", `/auth/users/${OWNER}`, STRANGER, "stranger");
    // Friend: everything.
    r = await call("GET", `/auth/users/${OWNER}`, FRIEND, "friend");
    assert.equal(r.body.user.bio, "Gizli biyografi");
    assert.equal(r.body.user.profileLinks.length, 2);
    assert.equal(r.body.user.profileLinks[0].label, "github.com/owner");
    assert.ok(r.body.user.createdAt);
    // Self: everything, not counted. Preview: like a stranger, not counted.
    r = await owner("GET", `/auth/users/${OWNER}`);
    assert.equal(r.body.user.bio, "Gizli biyografi");
    r = await owner("GET", `/auth/users/${OWNER}?as=public`);
    assert.equal(r.body.user.bio, null);
    assert.equal(r.body.user.profilePreview, true);
    await new Promise((res) => setTimeout(res, 20));
    const rows = fake._tables.profile_views.rows;
    assert.equal(rows.length, 2, "one row per viewer per day: " + JSON.stringify(rows));
    assert.ok(rows.every((row) => !JSON.stringify(row).includes(STRANGER) && !JSON.stringify(row).includes(FRIEND)), "viewer ids never stored");
    assert.equal(rows.filter((row) => row.from_friend).length, 1);
    r = await owner("GET", "/api/me/profile/views");
    assert.equal(r.status, 200);
    assert.equal(r.body.ready, true);
    assert.equal(r.body.total, 2);
    assert.equal(r.body.fromFriends, 1);
    assert.equal(r.body.days.length, 7);
    assert.ok(!JSON.stringify(r.body).includes("viewer"), "counts only");

    // Mutual servers off for strangers (and friends).
    r = await call("GET", "/friends/mutual/owner", STRANGER, "stranger");
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.mutualServers, []);
    assert.equal(r.body.mutualServersHidden, true);
    await owner("PUT", "/api/me/profile", { visibility: { sharedServers: true } });
    r = await call("GET", "/friends/mutual/owner", STRANGER, "stranger");
    assert.equal(r.body.mutualServers.length, 1);
    assert.equal(r.body.mutualServersHidden, undefined);

    // Sync payloads strangers read (presence rows, pending requests, message authors).
    await owner("PUT", "/api/me/profile", { visibility: { bio: "friends", status: "friends", country: "friends", links: "friends", joined: "friends" } });
    const cached = userProfile.cacheUserProfile({ ...ownerRow() });
    cached.equippedCountry = { code: "TR" };
    const strangerView = userProfile.toPublicUser(cached);
    assert.equal(strangerView.bio, null);
    assert.equal(strangerView.customStatus, null);
    assert.equal(strangerView.equippedCountry, null);
    const friendView = userProfile.toPublicUser(cached, { relation: "friend" });
    assert.equal(friendView.bio, "Gizli biyografi");
    assert.deepEqual(friendView.equippedCountry, { code: "TR" });
    assert.equal(userProfile.pickChatCosmetics(cached).equippedCountry, undefined, "chat author: no friends-only flag");
    assert.ok(userProfile.pickChatCosmetics(cached, { relation: "friend" }).equippedCountry);
    assert.equal(userProfile.enrichFriendEntry(OWNER, { relation: "other" }).bio, null);
    assert.equal(userProfile.enrichFriendEntry(OWNER).bio, "Gizli biyografi");

    // rel="me" verification: only a page that points back is verified.
    pages.set("https://owner.dev/", '<html><body><a rel="me" href="https://descall.com/r/owner">Descall</a></body></html>');
    pages.set("https://github.com/owner", "<html><body>no link</body></html>");
    r = await owner("POST", "/api/me/profile/links/verify", { url: "https://owner.dev/" });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.verified, true);
    assert.equal(r.body.links.find((l) => l.url === "https://owner.dev/").verified, true);
    r = await owner("POST", "/api/me/profile/links/verify", { url: "https://github.com/owner" });
    assert.equal(r.body.verified, false);
    assert.equal(r.body.reason, "no_rel_me");
    r = await owner("POST", "/api/me/profile/links/verify", { url: "https://elsewhere.com" });
    assert.equal(r.status, 404);
    // Re-saving the same list keeps the mark; the page losing the link drops it.
    r = await owner("PUT", "/api/me/profile", { links: ["https://owner.dev/", "github.com/owner"] });
    assert.equal(r.body.links.find((l) => l.url === "https://owner.dev/").verified, true);
    pages.set("https://owner.dev/", "<html><body>gone</body></html>");
    r = await owner("POST", "/api/me/profile/links/verify", { url: "https://owner.dev/" });
    assert.equal(r.body.verified, false);
    assert.equal(r.body.links.find((l) => l.url === "https://owner.dev/").verified, false);

    // Status timer: payloads hide an expired status at once, the sweep empties it.
    const past = new Date(Date.now() - 1000).toISOString();
    ownerRow().custom_status_expires_at = past;
    ownerRow().custom_status = "Toplantıdayım";
    privacy.__reset();
    r = await call("GET", `/auth/users/${OWNER}`, FRIEND, "friend");
    assert.equal(r.body.user.customStatus, null, "expired status hidden before the sweep");
    events.length = 0;
    const cleared = await statusExpiry.runOnce({ io: app.get("io") });
    assert.deepEqual(cleared, [OWNER]);
    assert.equal(ownerRow().custom_status, "");
    assert.equal(ownerRow().custom_status_expires_at, null);
    assert.ok(events.some((e) => e.ev === "user:profile:updated"), "everyone sees the change");
    assert.deepEqual(await statusExpiry.runOnce({ io: app.get("io") }), [], "nothing left");
  } finally {
    server.close();
  }

  // Before the migration: columns and table missing.
  const old = createFakeSupabase(
    { users: [{ id: OWNER, username: "owner", bio: "b", active_sessions: session(OWNER) }] },
    { missingColumns: { users: ["profile_visibility", "profile_links", "custom_status_expires_at"] }, missingTables: ["profile_views"] },
  );
  privacy.__reset();
  views.__reset();
  const getDb = () => old;
  const e = await privacy.get(OWNER, { getDb });
  assert.equal(e.known, true);
  assert.equal(e.defaults, true);
  assert.equal(privacy.isReady(), false);
  assert.deepEqual(await privacy.save(OWNER, { visibility: { bio: "friends" } }, { getDb }), { ok: false, error: "not_ready" });
  assert.deepEqual(await views.summary(OWNER, { getDb }), { ready: false });
  assert.equal((await views.record(OWNER, FRIEND, { getDb })).recorded, false);
  assert.deepEqual(await privacy.sweepExpired({ getDb }), []);
  console.log("profileV4 integration test OK");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
