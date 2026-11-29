"use strict";

/**
 * Regression (security audit 29 Nov 2026): the old POST /api/groups/:id/invite let any group
 * member invite anyone (no friendship needed) and ignored blocks in both directions. It now
 * answers like group create and POST /:id/members: 403 NOT_FRIENDS, 403 BLOCKED, and a pending
 * invite across a block made later cannot be accepted.
 * Run: node test/groupInviteFriendsOnly.integration.test.cjs
 */

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";

const assert = require("assert");
const http = require("http");
const express = require("express");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

// UUID-like ids: the route reads anything else as a username.
const ID = Object.fromEntries(["owner", "friend", "stranger", "blocker", "blocked", "late"].map((n, i) => [n, `${String(i + 1).repeat(8)}-0000-4000-8000-${String(i + 1).repeat(12)}`]));
const users = [
  { id: ID.owner, username: "owner", blocked_users: [] },
  { id: ID.friend, username: "friend", blocked_users: [] },
  { id: ID.stranger, username: "stranger", blocked_users: [] },
  // Friends with owner, but blocked the owner.
  { id: ID.blocker, username: "blocker", blocked_users: [ID.owner] },
  // Friends with owner; the owner blocked them.
  { id: ID.blocked, username: "blockedone", blocked_users: [] },
  { id: ID.late, username: "late", blocked_users: [] },
];
users[0].blocked_users = [ID.blocked];
for (const u of users) u.active_sessions = [{ id: `s-${u.username}` }];
const accepted = (a, b) => ({ id: `f-${a.slice(0, 1)}-${b.slice(0, 1)}`, user_id: a, friend_id: b, status: "accepted" });
const fake = createFakeSupabase(
  {
    users,
    groups: [{ id: "g1", name: "Ekip", avatar_url: null, created_by: ID.owner }],
    group_members: [{ group_id: "g1", user_id: ID.owner }],
    friendships: [accepted(ID.owner, ID.friend), accepted(ID.blocker, ID.owner), accepted(ID.owner, ID.blocked), accepted(ID.owner, ID.late)],
    group_invites: [],
  },
  { uniqueKeys: { group_members: ["group_id", "user_id"] } },
);
require.cache[require.resolve("../db/supabase")] = { id: "s", filename: "s", loaded: true, exports: fake };

const { signToken } = require("../config/jwt");
const app = express();
app.use(express.json());
app.set("io", null);
app.use("/api/groups", require("../routes/groups"));

(async () => {
  const srv = http.createServer(app);
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${srv.address().port}/api/groups`;
  const as = (n) => {
    const u = users.find((x) => x.username === n);
    return { "Content-Type": "application/json", Authorization: `Bearer ${signToken({ id: u.id, username: n, sid: `s-${n}` })}` };
  };
  const invite = async (body, who = "owner", group = "g1") => {
    const r = await fetch(`${base}/${group}/invite`, { method: "POST", headers: as(who), body: JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  const invites = () => fake._tables.group_invites.rows;
  try {
    let r = await invite({ invitedUserId: ID.stranger });
    assert.strictEqual(r.status, 403, "a non-friend cannot be invited by id");
    assert.strictEqual(r.body.code, "NOT_FRIENDS");
    assert.strictEqual(r.body.error, "You can only add your friends");
    r = await invite({ username: "stranger" });
    assert.strictEqual(r.status, 403, "nor by username");
    assert.strictEqual(r.body.code, "NOT_FRIENDS");

    r = await invite({ invitedUserId: ID.blocker });
    assert.strictEqual(r.status, 403, "a friend who blocked the inviter cannot be invited");
    assert.strictEqual(r.body.code, "BLOCKED");
    assert.strictEqual(r.body.error, "You can't add this user.");
    r = await invite({ invitedUsername: "blockedone" });
    assert.strictEqual(r.status, 403, "a friend the inviter blocked cannot be invited");
    assert.strictEqual(r.body.code, "BLOCKED");

    r = await invite({ invitedUserId: ID.friend }, "stranger");
    assert.strictEqual(r.status, 403, "only members invite");
    assert.strictEqual(r.body.code, "NOT_MEMBER");
    r = await invite({ invitedUserId: { $ne: null } });
    assert.strictEqual(r.status, 400, "a non-string target is refused");
    assert.strictEqual(invites().length, 0, "no invite row was written so far");

    r = await invite({ invitedUserId: ID.friend });
    assert.strictEqual(r.status, 200, "a friend can still be invited");
    assert.strictEqual(invites().length, 1);

    // A block placed after the invite was sent: the invite can no longer be accepted.
    r = await invite({ username: "late" });
    assert.strictEqual(r.status, 200);
    const lateInvite = invites().find((i) => i.invited_user_id === ID.late);
    lateInvite.status = lateInvite.status || "pending"; // the column default in the database
    fake._tables.users.rows.find((u) => u.id === ID.late).blocked_users = [ID.owner];
    require("../lib/blocking").invalidate?.(ID.late);
    const acc = await fetch(`${base}/invites/${lateInvite.id}/respond`, { method: "POST", headers: as("late"), body: JSON.stringify({ accept: true }) });
    assert.strictEqual(acc.status, 403, "accepting across a later block is refused");
    assert.ok(!fake._tables.group_members.rows.some((m) => m.user_id === ID.late), "not added");

    // The direct add path refuses a block too.
    const add = await fetch(`${base}/g1/members`, { method: "POST", headers: as("owner"), body: JSON.stringify({ userId: ID.blocker }) });
    assert.strictEqual(add.status, 403, "POST /:id/members refuses a block");
    assert.strictEqual((await add.json()).code, "BLOCKED");
    console.log("groupInviteFriendsOnly integration: ok");
  } finally {
    srv.close();
  }
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
