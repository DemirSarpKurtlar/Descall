"use strict";

/**
 * Cross-server scope (2026-10-18 security audit). Every route / socket event that
 * takes a channel, role, member, invite, ban or message id must check that the
 * object belongs to the server the caller was authorized on. Here Alice owns
 * server A and is a plain member of server B (Bob's). Nothing she does through
 * A may read or change B, and B's private channel #secret stays hidden.
 * Run: node frontend/backend/test/serverCrossScope.integration.test.cjs
 */

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";

const http = require("http");
const crypto = require("crypto");
const assert = require("node:assert/strict");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const supabasePath = require.resolve("../db/supabase");
const pushPath = require.resolve("../lib/webPush");
require.cache[pushPath] = { id: pushPath, filename: pushPath, loaded: true, exports: new Proxy({}, { get: () => async () => ({ ok: true }) }) };

const { Permissions, EVERYONE_DEFAULT, toPgBigint } = require("../lib/serverPermissions");

const MSG_SECRET = crypto.randomUUID();
const MSG_A = crypto.randomUUID();
const EMOJI_B = crypto.randomUUID();
const STICKER_B = crypto.randomUUID();
const EMOJI_ARCH_B = crypto.randomUUID();
const EVENT_B = crypto.randomUUID();
const EVENT_B_STAGE = crypto.randomUUID();
const CH_B_VOICE2 = crypto.randomUUID();
const inAnHour = new Date(Date.now() + 3600e3).toISOString();
const eventRow = (id, extra) => ({ id, server_id: "srv-B", creator_id: "u-bob", title: "B night", description: "", location_kind: "external", channel_id: null, location_text: "Park", starts_at: inAnHour, ends_at: null, tz: "UTC", repeat: "none", status: "scheduled", next_start_at: inAnHour, starts_set_at: inAnHour, created_at: inAnHour, updated_at: inAnHour, ...extra });
const users = ["alice", "bob", "carol", "dave", "erin"].map((u) => ({ id: `u-${u}`, username: u, active_sessions: [{ id: `s-${u}` }] }));
const fake = createFakeSupabase({
  users,
  servers: [
    { id: "srv-A", name: "Alice Town", owner_id: "u-alice" },
    { id: "srv-B", name: "Bob Base", owner_id: "u-bob" },
  ],
  server_members: [
    { server_id: "srv-A", user_id: "u-alice" },
    { server_id: "srv-A", user_id: "u-erin" },
    { server_id: "srv-B", user_id: "u-bob" },
    { server_id: "srv-B", user_id: "u-alice" },
    { server_id: "srv-B", user_id: "u-carol" },
  ],
  server_roles: [
    { id: "rA-every", server_id: "srv-A", name: "@everyone", is_everyone: true, position: 0, permissions: toPgBigint(EVERYONE_DEFAULT) },
    { id: "rA-mod", server_id: "srv-A", name: "Mod", is_everyone: false, position: 1, permissions: "0" },
    { id: "rB-every", server_id: "srv-B", name: "@everyone", is_everyone: true, position: 0, permissions: toPgBigint(EVERYONE_DEFAULT) },
    { id: "rB-staff", server_id: "srv-B", name: "Staff", is_everyone: false, position: 2, permissions: "0" },
  ],
  server_member_roles: [{ server_id: "srv-B", user_id: "u-carol", role_id: "rB-staff" }],
  server_channels: [
    { id: "cA-text", server_id: "srv-A", name: "general", type: "text", position: 0 },
    { id: "cA-voice", server_id: "srv-A", name: "Voice", type: "voice", position: 1 },
    { id: "cB-text", server_id: "srv-B", name: "lobby", type: "text", position: 0 },
    { id: "cB-secret", server_id: "srv-B", name: "secret", type: "text", position: 1 },
    { id: "cB-voice", server_id: "srv-B", name: "Staff Voice", type: "voice", position: 2 },
    { id: "cB-stage", server_id: "srv-B", name: "Staff Stage", type: "stage", position: 3 },
    { id: CH_B_VOICE2, server_id: "srv-B", name: "Open Voice", type: "voice", position: 4 },
    { id: "cB-maker", server_id: "srv-B", name: "Oda oluştur", type: "voice", position: 5, temp_creator: { template: "{ad}" } },
    { id: "cB-room", server_id: "srv-B", name: "Bob room", type: "voice", position: 6, temp_room: true, temp_parent_id: "cB-maker", temp_owner_id: "u-bob", temp_invited: [] },
  ],
  server_channel_overrides: [
    { id: "ov-secret", channel_id: "cB-secret", target_type: "role", target_id: "rB-every", allow_permissions: "0", deny_permissions: toPgBigint(Permissions.VIEW_CHANNEL) },
    { id: "ov-secret-staff", channel_id: "cB-secret", target_type: "role", target_id: "rB-staff", allow_permissions: toPgBigint(Permissions.VIEW_CHANNEL), deny_permissions: "0" },
    { id: "ov-stage", channel_id: "cB-stage", target_type: "role", target_id: "rB-every", allow_permissions: "0", deny_permissions: toPgBigint(Permissions.VIEW_CHANNEL) },
    { id: "ov-stage-staff", channel_id: "cB-stage", target_type: "role", target_id: "rB-staff", allow_permissions: toPgBigint(Permissions.VIEW_CHANNEL), deny_permissions: "0" },
    { id: "ov-a", channel_id: "cA-text", target_type: "member", target_id: "u-erin", allow_permissions: toPgBigint(Permissions.ATTACH_FILES), deny_permissions: "0" },
  ],
  server_bans: [{ server_id: "srv-B", user_id: "u-dave", moderator_id: "u-bob" }],
  server_invites: [{ code: "BINVITE1", server_id: "srv-B", creator_id: "u-bob", uses: 0 }],
  server_messages: [
    { id: MSG_SECRET, server_id: "srv-B", channel_id: "cB-secret", sender_id: "u-bob", content: "B staff only" },
    { id: MSG_A, server_id: "srv-A", channel_id: "cA-text", sender_id: "u-alice", content: "hi A" },
  ],
  reactions: [{ id: "rx1", message_id: MSG_SECRET, conversation_type: "server", conversation_id: "cB-secret", user_id: "u-bob", emoji: "🔥" }],
  group_members: [{ group_id: "g1", user_id: "u-bob" }],
  server_emojis: [{ id: EMOJI_B, server_id: "srv-B", name: "bobface", storage_path: `server-expressions/srv-B/emoji/${EMOJI_B}.webp`, animated: false, created_by: "u-bob" }],
  server_events: [eventRow(EVENT_B), eventRow(EVENT_B_STAGE, { title: "B staff stage", location_kind: "stage", channel_id: "cB-stage", location_text: null })],
  server_event_interest: [],
  server_event_reminders: [],
  server_stickers: [{ id: STICKER_B, server_id: "srv-B", name: "bobwave", storage_path: `server-expressions/srv-B/sticker/${STICKER_B}.webp`, animated: false, description: null, created_by: "u-bob" }],
  polls: [
    { id: "poll-secret", scope: "server", server_id: "srv-B", channel_id: "cB-secret", server_message_id: MSG_SECRET, creator_id: "u-bob", question: "Staff?", allow_multiselect: false, anonymous: false, ends_at: new Date(Date.now() + 3600e3).toISOString(), closed_at: null, version: 0 },
    { id: "poll-a", scope: "server", server_id: "srv-A", channel_id: "cA-text", server_message_id: MSG_A, creator_id: "u-alice", question: "A?", allow_multiselect: false, anonymous: false, ends_at: new Date(Date.now() + 3600e3).toISOString(), closed_at: null, version: 0 },
  ],
  poll_options: [
    { id: "po-s1", poll_id: "poll-secret", position: 0, text: "Yes" },
    { id: "po-s2", poll_id: "poll-secret", position: 1, text: "No" },
    { id: "po-a1", poll_id: "poll-a", position: 0, text: "Yes" },
    { id: "po-a2", poll_id: "poll-a", position: 1, text: "No" },
  ],
  poll_votes: [],
});
// Minimal stand-in for public.poll_cast_vote (single choice, open polls only).
fake.rpc = async (name, args) => {
  if (name === "poll_tally") {
    const out = {};
    for (const id of args.p_poll_ids) {
      const vs = fake._tables.poll_votes.rows.filter((v) => v.poll_id === id);
      const counts = {};
      for (const v of vs) counts[v.option_id] = (counts[v.option_id] || 0) + 1;
      out[id] = { counts, voters: new Set(vs.map((v) => v.user_id)).size, mine: vs.filter((v) => v.user_id === args.p_user_id).map((v) => v.option_id) };
    }
    return { data: out, error: null };
  }
  if (name !== "poll_cast_vote") return { data: null, error: { message: `unknown rpc ${name}` } };
  const poll = fake._tables.polls.rows.find((p) => p.id === args.p_poll_id);
  if (!poll || poll.closed_at) return { data: null, error: { message: poll ? "POLL_CLOSED" : "POLL_NOT_FOUND" } };
  const votes = fake._tables.poll_votes.rows;
  for (let i = votes.length - 1; i >= 0; i -= 1) if (votes[i].poll_id === poll.id && votes[i].user_id === args.p_user_id) votes.splice(i, 1);
  for (const o of args.p_option_ids) votes.push({ poll_id: poll.id, option_id: o, user_id: args.p_user_id, created_at: new Date().toISOString() });
  poll.version += 1;
  return { data: { version: poll.version, voters: new Set(votes.filter((v) => v.poll_id === poll.id).map((v) => v.user_id)).size }, error: null };
};
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const express = require("express");
const { signToken } = require("../config/jwt");
const serversRouter = require("../routes/servers");
const reactionsRouter = require("../routes/reactions");
const translateRouter = require("../routes/translate");
const unreadMarksRouter = require("../routes/unreadMarks");
const chatGamesRouter = require("../routes/chatGames");
// Message translation: a stub provider that counts calls (no network).
let translateCalls = 0;
require("../lib/messageTranslate/provider").__setClientForTests({
  messages: { create: async () => { translateCalls += 1; return { content: [{ type: "text", text: JSON.stringify({ source_language: "en", translation: "x" }) }] }; } },
});
const { resolveChannelPermissions } = require("../lib/serverPermissions");

const rows = (t) => fake._tables[t]?.rows || [];
const emitted = [];
const io = {
  to: (room) => ({ emit: (event, payload) => emitted.push({ room, event, payload }) }),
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
    failures.push(`${name}: ${err.message.split("\n")[0]}`);
  }
}

async function run() {
  const app = express();
  app.use(express.json());
  app.set("io", io);
  app.use("/servers", serversRouter);
  app.use("/reactions", reactionsRouter);
  app.use("/api/translate", translateRouter);
  app.use("/api/unread-marks", unreadMarksRouter);
  app.use("/api/chat-games", chatGamesRouter);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (who, method, path, body) => {
    const res = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${signToken({ id: `u-${who}`, username: who, sid: `s-${who}` })}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };
  const auditsOn = (serverId, action) => rows("server_audit_logs").filter((r) => r.server_id === serverId && (!action || r.action === action));

  try {
    // ---- The reported bug: override DELETE via a server the caller manages.
    await check("override DELETE via foreign server → 404, override kept, no audit", async () => {
      const r = await call("alice", "DELETE", "/servers/srv-A/channels/cB-secret/overrides/role/rB-every");
      assert.equal(r.status, 404, JSON.stringify(r.body));
      assert.equal(r.body.error, "Channel not found.");
      assert.ok(rows("server_channel_overrides").some((o) => o.id === "ov-secret"), "B's @everyone VIEW deny must survive");
      assert.equal(auditsOn("srv-A", "CHANNEL_OVERRIDE_DELETE").length, 0, "no audit row on A for B's channel");
    });
    await check("override DELETE on B without MANAGE_ROLES → 403", async () => {
      const r = await call("alice", "DELETE", "/servers/srv-B/channels/cB-secret/overrides/role/rB-every");
      assert.equal(r.status, 403);
      assert.ok(rows("server_channel_overrides").some((o) => o.id === "ov-secret"));
    });
    await check("override DELETE own channel still works (owner of A)", async () => {
      const r = await call("alice", "DELETE", "/servers/srv-A/channels/cA-text/overrides/member/u-erin");
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.ok(!rows("server_channel_overrides").some((o) => o.id === "ov-a"));
      assert.equal(auditsOn("srv-A", "CHANNEL_OVERRIDE_DELETE").length, 1);
    });
    await check("override PUT via foreign server → 404", async () => {
      const r = await call("alice", "PUT", "/servers/srv-A/channels/cB-secret/overrides", { targetType: "role", targetId: "rA-every", permissions: { VIEW_CHANNEL: "allow" } });
      assert.equal(r.status, 404);
      const r2 = await call("alice", "PUT", "/servers/srv-A/channels/cB-secret/overrides", { targetType: "role", targetId: "rB-every", permissions: {} });
      assert.equal(r2.status, 404);
      assert.ok(rows("server_channel_overrides").some((o) => o.id === "ov-secret"));
    });
    await check("override PUT with a role of another server → 404", async () => {
      const r = await call("alice", "PUT", "/servers/srv-A/channels/cA-text/overrides", { targetType: "role", targetId: "rB-every", permissions: { VIEW_CHANNEL: "deny" } });
      assert.equal(r.status, 404);
    });
    await check("override GET via foreign server → 404", async () => {
      const r = await call("alice", "GET", "/servers/srv-A/channels/cB-secret/overrides");
      assert.equal(r.status, 404);
    });

    // ---- Chat games (Sohbet içi mini oyunlar): the channel decides the server.
    await check("chat game start with B's channel under server A -> 404, nothing stored", async () => {
      require("../lib/reengage/io").setIo(io);
      const r = await call("alice", "POST", "/api/chat-games/start", { scope: "server", kind: "xox", serverId: "srv-A", channelId: "cB-text" });
      assert.equal(r.status, 404, JSON.stringify(r.body));
      assert.equal(rows("chat_games").length, 0);
      assert.equal(rows("server_messages").filter((m) => m.media_type === "chat_game").length, 0);
    });
    await check("chat game in B's hidden channel -> 404; open / messages leak nothing", async () => {
      assert.equal((await call("alice", "POST", "/api/chat-games/start", { scope: "server", kind: "xox", serverId: "srv-B", channelId: "cB-secret" })).status, 404);
      assert.equal((await call("alice", "GET", "/api/chat-games/open?scope=server&serverId=srv-B&channelId=cB-secret")).status, 404);
      const g = await call("carol", "POST", "/api/chat-games/start", { scope: "server", kind: "xox", serverId: "srv-B", channelId: "cB-secret" });
      assert.equal(g.status, 201, JSON.stringify(g.body));
      const seen = await call("alice", "GET", `/api/chat-games/messages?ids=${g.body.game.messageId}`);
      assert.equal(seen.body.games.length, 0, "Alice cannot see #secret's card");
      assert.equal((await call("alice", "POST", `/api/chat-games/${g.body.game.id}/accept`)).status, 404);
      assert.equal(emitted.filter((e) => e.event === "chatgame:update" && e.room !== "server-channel:cB-secret").length, 0, "updates only to the VIEW-checked room");
    });

    await check("chat game ids of B's hidden channel: every id route answers 404 and changes nothing", async () => {
      const row = rows("chat_games").find((g) => g.channel_id === "cB-secret");
      assert.ok(row, "carol's #secret game from the previous case");
      const version = row.version;
      const id = row.id;
      assert.equal((await call("alice", "GET", `/api/chat-games/${id}`)).status, 404);
      assert.equal((await call("alice", "GET", `/api/chat-games/games?ids=${id}`)).body.games.length, 0);
      for (const op of ["accept", "decline", "join", "leave", "begin", "forfeit", "cancel", "rematch"]) {
        const r = await call("alice", "POST", `/api/chat-games/${id}/${op}`);
        assert.equal(r.status, 404, `${op}: ${JSON.stringify(r.body)}`);
        assert.equal(r.body.game, undefined, `${op} leaks no game view`);
      }
      const mv = await call("alice", "POST", `/api/chat-games/${id}/move`, { cell: 4 });
      assert.equal(mv.status, 404);
      assert.equal(mv.body.game, undefined);
      assert.equal(rows("chat_games").find((g) => g.id === id).version, version, "the game was not touched");
      assert.equal(rows("chat_games").filter((g) => g.rematch_of === id).length, 0, "no rematch card");
    });
    await check("chat game open / start: a channel of B under server A -> 404 even where Alice can read it", async () => {
      // Alice is a member of B and reads #lobby; under A's id it is still another server's channel.
      assert.equal((await call("alice", "GET", "/api/chat-games/open?scope=server&serverId=srv-B&channelId=cB-text")).status, 200);
      assert.equal((await call("alice", "GET", "/api/chat-games/open?scope=server&serverId=srv-A&channelId=cB-text")).status, 404);
      const before = rows("chat_games").length;
      assert.equal((await call("alice", "POST", "/api/chat-games/start", { scope: "server", kind: "quiz", serverId: "srv-A", channelId: "cB-text" })).status, 404);
      assert.equal(rows("chat_games").length, before);
    });
    await check("chat game of B's #lobby: a rematch keeps it in B's channel", async () => {
      const g = await call("alice", "POST", "/api/chat-games/start", { scope: "server", kind: "xox", serverId: "srv-B", channelId: "cB-text" });
      assert.equal(g.status, 201, JSON.stringify(g.body));
      assert.equal((await call("alice", "POST", `/api/chat-games/${g.body.game.id}/cancel`)).status, 200);
      const r = await call("alice", "POST", `/api/chat-games/${g.body.game.id}/rematch`);
      assert.equal(r.status, 201, JSON.stringify(r.body));
      assert.equal(r.body.game.serverId, "srv-B");
      assert.equal(r.body.game.channelId, "cB-text");
      await call("alice", "POST", `/api/chat-games/${r.body.game.id}/cancel`);
    });

    // ---- Channels
    await check("channel PATCH via foreign server → 404", async () => {
      const r = await call("alice", "PATCH", "/servers/srv-A/channels/cB-secret", { name: "pwned" });
      assert.equal(r.status, 404);
      assert.equal(rows("server_channels").find((c) => c.id === "cB-secret").name, "secret");
    });
    await check("channel PATCH parentId of another server → 400", async () => {
      const r = await call("alice", "PATCH", "/servers/srv-A/channels/cA-text", { parentId: "cB-text" });
      assert.equal(r.status, 400);
    });
    await check("channel DELETE via foreign server → 404", async () => {
      const r = await call("alice", "DELETE", "/servers/srv-A/channels/cB-secret");
      assert.equal(r.status, 404);
      assert.ok(rows("server_channels").some((c) => c.id === "cB-secret"));
    });
    await check("channel messages via foreign server → 404", async () => {
      const r = await call("alice", "GET", "/servers/srv-A/channels/cB-secret/messages");
      assert.equal(r.status, 404);
    });
    await check("channel mute / read via foreign server → 404", async () => {
      assert.equal((await call("alice", "PUT", "/servers/srv-A/channels/cB-secret/mute", { muted: true })).status, 404);
      assert.equal((await call("alice", "POST", "/servers/srv-A/channels/cB-secret/read", {})).status, 404);
    });

    // ---- Roles
    await check("role PATCH via foreign server → 404", async () => {
      const r = await call("alice", "PATCH", "/servers/srv-A/roles/rB-staff", { permissions: { ADMINISTRATOR: true } });
      assert.equal(r.status, 404);
      assert.equal(rows("server_roles").find((x) => x.id === "rB-staff").permissions, "0");
    });
    await check("role DELETE via foreign server → 404", async () => {
      const r = await call("alice", "DELETE", "/servers/srv-A/roles/rB-staff");
      assert.equal(r.status, 404);
      assert.ok(rows("server_roles").some((x) => x.id === "rB-staff"));
    });
    await check("member role PUT with a foreign role → 404", async () => {
      const r = await call("alice", "PUT", "/servers/srv-A/members/u-erin/roles/rB-staff");
      assert.equal(r.status, 404);
      assert.ok(!rows("server_member_roles").some((x) => x.role_id === "rB-staff" && x.user_id === "u-erin"));
    });
    await check("member role PUT/DELETE for a member of another server → 404", async () => {
      assert.equal((await call("alice", "PUT", "/servers/srv-A/members/u-carol/roles/rA-mod")).status, 404);
      assert.equal((await call("alice", "DELETE", "/servers/srv-A/members/u-carol/roles/rB-staff")).status, 404);
      assert.ok(rows("server_member_roles").some((x) => x.role_id === "rB-staff" && x.user_id === "u-carol"));
    });

    // ---- Members, bans
    await check("kick a member of another server → 404", async () => {
      const r = await call("alice", "DELETE", "/servers/srv-A/members/u-carol");
      assert.equal(r.status, 404);
      assert.ok(rows("server_members").some((m) => m.server_id === "srv-B" && m.user_id === "u-carol"));
    });
    await check("timeout set/clear for a member of another server → 404", async () => {
      assert.equal((await call("alice", "POST", "/servers/srv-A/members/u-carol/timeout", { durationSeconds: 600 })).status, 404);
      assert.equal((await call("alice", "DELETE", "/servers/srv-A/members/u-carol/timeout")).status, 404);
      assert.ok(!rows("server_members").find((m) => m.server_id === "srv-B" && m.user_id === "u-carol").timeout_until);
    });
    await check("nickname: non-member cannot probe membership (403 first)", async () => {
      const r = await call("dave", "PATCH", "/servers/srv-B/members/u-carol/nickname", { nickname: "x" });
      assert.equal(r.status, 403, JSON.stringify(r.body));
      const r2 = await call("dave", "PATCH", "/servers/srv-B/members/u-nobody/nickname", { nickname: "x" });
      assert.equal(r2.status, 403, "same answer whether or not the target is a member");
    });
    await check("nickname for a member of another server → 404", async () => {
      const r = await call("alice", "PATCH", "/servers/srv-A/members/u-carol/nickname", { nickname: "x" });
      assert.equal(r.status, 404);
    });
    await check("unban a ban of another server → 404", async () => {
      const r = await call("alice", "DELETE", "/servers/srv-A/bans/u-dave");
      assert.equal(r.status, 404);
      assert.ok(rows("server_bans").some((b) => b.server_id === "srv-B" && b.user_id === "u-dave"));
    });
    await check("ban through A does not touch B membership", async () => {
      const r = await call("alice", "PUT", "/servers/srv-A/bans/u-carol", {});
      assert.equal(r.status, 200);
      assert.ok(rows("server_members").some((m) => m.server_id === "srv-B" && m.user_id === "u-carol"));
      assert.ok(!rows("server_bans").some((b) => b.server_id === "srv-B" && b.user_id === "u-carol"));
    });

    // ---- Invites
    await check("invite revoke of another server's code → 404", async () => {
      const r = await call("alice", "DELETE", "/servers/srv-A/invites/BINVITE1");
      assert.equal(r.status, 404);
      assert.ok(rows("server_invites").some((i) => i.code === "BINVITE1"));
    });
    await check("invite create pointing at another server's channel → 400", async () => {
      const before = rows("server_invites").length;
      const r = await call("alice", "POST", "/servers/srv-A/invites", { channelId: "cB-secret" });
      assert.equal(r.status, 400, JSON.stringify(r.body));
      assert.equal(rows("server_invites").length, before);
      const ok = await call("alice", "POST", "/servers/srv-A/invites", { channelId: "cA-text" });
      assert.equal(ok.status, 201);
      assert.equal(ok.body.invite.channelId, "cA-text");
    });
    await check("voice link for another server's voice channel → 404, nothing stored", async () => {
      const before = rows("server_invites").length;
      const r = await call("alice", "POST", "/servers/srv-A/channels/cB-voice/voice-link", {});
      assert.equal(r.status, 404, JSON.stringify(r.body));
      assert.equal(rows("server_invites").length, before);
      const ok = await call("alice", "POST", "/servers/srv-A/channels/cA-voice/voice-link", {});
      assert.equal(ok.status, 201, JSON.stringify(ok.body));
      assert.equal(ok.body.link.channelId, "cA-voice");
    });

    // ---- Server settings channel refs
    await check("server PATCH rules/afk/system/welcome channel of another server → 400", async () => {
      for (const body of [{ rulesChannelId: "cB-secret" }, { afkChannelId: "cB-voice" }, { systemChannelId: "cB-text" }, { welcomeChannelId: "cB-text" }]) {
        const r = await call("alice", "PATCH", "/servers/srv-A", body);
        assert.equal(r.status, 400, `${JSON.stringify(body)} → ${r.status}`);
      }
      const a = rows("servers").find((s) => s.id === "srv-A");
      assert.ok(!a.rules_channel_id && !a.afk_channel_id && !a.system_channel_id && !a.welcome_channel_id);
      const ok = await call("alice", "PATCH", "/servers/srv-A", { rulesChannelId: "cA-text" });
      assert.equal(ok.status, 200, JSON.stringify(ok.body));
    });

    // ---- Reactions REST
    await check("reactions of a private channel: hidden member → 403", async () => {
      const r = await call("alice", "GET", "/reactions/conversation/server/cB-secret");
      assert.equal(r.status, 403, JSON.stringify(r.body));
    });
    await check("reactions of a server channel: outsider → 403", async () => {
      const r = await call("dave", "GET", "/reactions/conversation/server/cB-text");
      assert.equal(r.status, 403);
    });
    await check("reactions of a server channel: allowed member → 200", async () => {
      const r = await call("bob", "GET", "/reactions/conversation/server/cB-secret");
      assert.equal(r.status, 200);
      assert.equal(r.body.reactions[MSG_SECRET][0].emoji, "🔥");
      assert.equal((await call("carol", "GET", "/reactions/conversation/server/cB-secret")).status, 200, "staff override allows");
    });
    await check("reactions with an unknown conversation type → 400", async () => {
      assert.equal((await call("dave", "GET", "/reactions/conversation/whatever/cB-secret")).status, 400);
    });

    // ---- Rules screening (routes/serverRules.js)
    await check("rules acceptance list / save / accept only on the authorized server", async () => {
      const own = await call("alice", "GET", "/servers/srv-A/rules/acceptance");
      assert.equal(own.status, 200, JSON.stringify(own.body));
      assert.ok(!(own.body.items || []).some((i) => ["u-bob", "u-carol"].includes(i.user?.id)), "no member of B in A's list");
      assert.equal((await call("alice", "GET", "/servers/srv-B/rules/acceptance")).status, 403, "plain member of B");
      assert.equal((await call("alice", "PUT", "/servers/srv-B/rules", { rules: [{ title: "x" }] })).status, 403);
      assert.equal((await call("dave", "POST", "/servers/srv-B/accept-rules", {})).status, 403, "not a member");
      assert.equal((await call("dave", "GET", "/servers/srv-B/rules")).status, 403);
    });

    // ---- Server emoji / stickers (routes/serverExpressions.js)
    await check("emoji / sticker of another server via own server → 404, untouched, no audit", async () => {
      assert.equal((await call("alice", "PATCH", `/servers/srv-A/emojis/${EMOJI_B}`, { name: "pwned" })).status, 404);
      assert.equal((await call("alice", "DELETE", `/servers/srv-A/emojis/${EMOJI_B}`)).status, 404);
      assert.equal((await call("alice", "PATCH", `/servers/srv-A/stickers/${STICKER_B}`, { name: "pwned" })).status, 404);
      assert.equal((await call("alice", "DELETE", `/servers/srv-A/stickers/${STICKER_B}`)).status, 404);
      assert.equal(rows("server_emojis").find((e) => e.id === EMOJI_B).name, "bobface");
      assert.ok(rows("server_stickers").some((e) => e.id === STICKER_B));
      assert.equal(rows("server_audit_logs").filter((r) => r.target_id === EMOJI_B || r.target_id === STICKER_B).length, 0);
    });
    await check("emoji extras: archive / chat image / request / favourite of another server → refused, untouched", async () => {
      fake._tables.server_expression_archive = { rows: [{ id: EMOJI_ARCH_B, kind: "emoji", server_id: "srv-B", name: "gone", storage_path: `server-expressions/srv-B/emoji/${EMOJI_ARCH_B}.webp`, animated: false, deleted_at: new Date().toISOString(), purge_after: new Date(Date.now() + 86400e3).toISOString() }] };
      assert.equal((await call("alice", "POST", `/servers/srv-A/emojis/archive/${EMOJI_ARCH_B}/restore`)).status, 404);
      assert.ok(!(await call("alice", "GET", "/servers/srv-A/emojis/archive")).body.items.some((i) => i.id === EMOJI_ARCH_B));
      assert.ok(rows("server_expression_archive").some((a) => a.id === EMOJI_ARCH_B), "archive row untouched");
      const before = rows("server_emojis").length;
      const fm = await call("alice", "POST", "/servers/srv-A/emojis/from-message", { channelId: "cB-secret", messageId: MSG_SECRET, name: "stolen" });
      assert.ok([400, 404].includes(fm.status), `from-message of B's message via A refused (${fm.status})`);
      assert.equal(rows("server_emojis").length, before, "nothing created");
      assert.equal((await call("alice", "POST", `/servers/srv-A/emojis/requests/${MSG_SECRET}/dismiss`)).status, 404);
      assert.equal((await call("dave", "PUT", "/servers/expressions/favorites", { kind: "emoji", id: EMOJI_B, on: true })).status, 404, "favourite of a server you are not in");
      assert.ok(!rows("server_expression_favorites").some((f) => f.item_id === EMOJI_B));
    });
    await check("server event of another server through own server id → 404, untouched", async () => {
      for (const [m, p, b] of [
        ["GET", `/servers/srv-A/events/${EVENT_B}`],
        ["PATCH", `/servers/srv-A/events/${EVENT_B}`, { title: "pwned" }],
        ["DELETE", `/servers/srv-A/events/${EVENT_B}`],
        ["POST", `/servers/srv-A/events/${EVENT_B}/start`],
        ["POST", `/servers/srv-A/events/${EVENT_B}/end`],
        ["PUT", `/servers/srv-A/events/${EVENT_B}/interest`, {}],
        ["DELETE", `/servers/srv-A/events/${EVENT_B}/interest`],
      ]) {
        assert.equal((await call("alice", m, p, b)).status, 404, `${m} ${p}`);
      }
      const ev = rows("server_events").find((e) => e.id === EVENT_B);
      assert.equal(ev.title, "B night");
      assert.equal(ev.status, "scheduled");
      assert.ok(!rows("server_event_interest").some((r) => r.event_id === EVENT_B));
      assert.ok(!(await call("alice", "GET", "/servers/srv-A/events")).body.events.some((e) => e.id === EVENT_B));
    });
    await check("server event create with another server's voice channel → 404, nothing inserted", async () => {
      const before = rows("server_events").length;
      const r = await call("alice", "POST", "/servers/srv-A/events", { title: "x", locationKind: "voice", channelId: CH_B_VOICE2, startsAt: inAnHour, tz: "UTC" });
      assert.equal(r.status, 404, JSON.stringify(r.body));
      assert.equal(r.body.code, "channel_not_found");
      assert.equal(rows("server_events").length, before);
    });
    await check("server event in a hidden stage: not listed, detail / interest 404 for a member without VIEW", async () => {
      const list = await call("alice", "GET", "/servers/srv-B/events");
      assert.equal(list.status, 200);
      assert.ok(list.body.events.some((e) => e.id === EVENT_B));
      assert.ok(!list.body.events.some((e) => e.id === EVENT_B_STAGE));
      assert.equal((await call("alice", "GET", `/servers/srv-B/events/${EVENT_B_STAGE}`)).status, 404);
      assert.equal((await call("alice", "PUT", `/servers/srv-B/events/${EVENT_B_STAGE}/interest`, {})).status, 404);
      assert.ok((await call("carol", "GET", "/servers/srv-B/events")).body.events.some((e) => e.id === EVENT_B_STAGE), "staff sees it");
      assert.equal((await call("dave", "GET", "/servers/srv-B/events")).status, 403, "non-member (banned)");
      assert.equal((await call("alice", "PATCH", `/servers/srv-B/events/${EVENT_B}`, { title: "mine" })).status, 403, "plain member cannot edit");
    });
    await check("emoji list of own server never shows another server's", async () => {
      const r = await call("alice", "GET", "/servers/srv-A/emojis");
      assert.equal(r.status, 200);
      assert.ok(!r.body.emojis.some((e) => e.id === EMOJI_B));
      assert.equal((await call("dave", "GET", "/servers/srv-B/emojis")).status, 403, "non-member (banned) cannot list");
    });
    await check("emoji / sticker change on B without MANAGE_EMOJIS_AND_STICKERS → 403", async () => {
      assert.equal((await call("alice", "DELETE", `/servers/srv-B/emojis/${EMOJI_B}`)).status, 403);
      assert.equal((await call("alice", "PATCH", `/servers/srv-B/stickers/${STICKER_B}`, { name: "pwned" })).status, 403);
      assert.ok(rows("server_emojis").some((e) => e.id === EMOJI_B));
    });

    // ---- Message translation (routes/translate.js): ids only, the history rules decide
    await check("translate a message of another server's hidden channel → refused, provider never called", async () => {
      const viaA = await call("alice", "POST", "/api/translate/message", { kind: "server", serverId: "srv-A", channelId: "cB-secret", messageId: MSG_SECRET, target: "tr" });
      assert.ok([400, 404].includes(viaA.status), `via A (${viaA.status})`);
      const hidden = await call("alice", "POST", "/api/translate/message", { kind: "server", serverId: "srv-B", channelId: "cB-secret", messageId: MSG_SECRET, target: "tr" });
      assert.ok([400, 404].includes(hidden.status), `hidden channel (${hidden.status})`);
      const wrongChannel = await call("alice", "POST", "/api/translate/message", { kind: "server", serverId: "srv-B", channelId: "cB-text", messageId: MSG_SECRET, target: "tr" });
      assert.ok([400, 404].includes(wrongChannel.status), `message of another channel (${wrongChannel.status})`);
      assert.ok(!JSON.stringify([viaA.body, hidden.body, wrongChannel.body]).includes("B staff only"));
      assert.equal(translateCalls, 0);
    });

    // ---- "Okunmadı olarak işaretle" (routes/unreadMarks.js): the channel is loaded inside its server
    await check("mark unread on another server's hidden channel / a foreign message → refused, nothing stored", async () => {
      const viaA = await call("alice", "PUT", "/api/unread-marks", { kind: "channel", serverId: "srv-A", channelId: "cB-secret", messageId: MSG_SECRET });
      assert.ok([400, 404].includes(viaA.status), `via A (${viaA.status})`);
      const hidden = await call("alice", "PUT", "/api/unread-marks", { kind: "channel", serverId: "srv-B", channelId: "cB-secret", messageId: MSG_SECRET });
      assert.ok([400, 404].includes(hidden.status), `hidden channel (${hidden.status})`);
      const wrongChannel = await call("alice", "PUT", "/api/unread-marks", { kind: "channel", serverId: "srv-B", channelId: "cB-text", messageId: MSG_SECRET });
      assert.ok([400, 404].includes(wrongChannel.status), `message of another channel (${wrongChannel.status})`);
      const crossA = await call("alice", "PUT", "/api/unread-marks", { kind: "channel", serverId: "srv-A", channelId: "cB-text" });
      assert.ok([400, 404].includes(crossA.status), `B channel through A (${crossA.status})`);
      assert.ok(!JSON.stringify([viaA.body, hidden.body, wrongChannel.body, crossA.body]).includes("B staff only"));
      assert.equal(rows("conversation_unread_marks").length, 0, "no mark stored");
    });

    // ---- Temporary voice rooms (routes/serverTempRooms.js)
    await check("temp voice rooms: another server's creator / room through own server → 404, untouched", async () => {
      assert.equal((await call("alice", "GET", "/servers/srv-A/channels/cB-maker/temp-creator")).status, 404);
      assert.equal((await call("alice", "PUT", "/servers/srv-A/channels/cB-maker/temp-creator", { enabled: false })).status, 404);
      const before = rows("server_channels").length;
      assert.equal((await call("alice", "POST", "/servers/srv-A/temp-rooms", { creatorId: "cB-maker" })).status, 404);
      assert.equal(rows("server_channels").length, before, "no room opened");
      for (const [m, p, b] of [["PATCH", "", { name: "mine" }], ["POST", "/kick", { userId: "u-bob" }], ["POST", "/transfer", { userId: "u-alice" }], ["POST", "/invite", { userId: "u-alice" }], ["DELETE", "", null]]) {
        assert.equal((await call("alice", m, `/servers/srv-A/temp-rooms/cB-room${p}`, b)).status, 404, `${m} ${p} via A`);
      }
      assert.equal((await call("alice", "PATCH", "/servers/srv-B/temp-rooms/cB-room", { name: "mine" })).status, 403, "member, not the owner");
      assert.equal((await call("alice", "PUT", "/servers/srv-B/channels/cB-maker/temp-creator", { enabled: false })).status, 403, "no MANAGE_CHANNELS");
      const room = rows("server_channels").find((c) => c.id === "cB-room");
      assert.equal(room.name, "Bob room");
      assert.equal(room.temp_owner_id, "u-bob");
      assert.ok(rows("server_channels").find((c) => c.id === "cB-maker").temp_creator);
    });

    await check("temp voice rooms: own server's route with another server's member / channel ids → refused, untouched", async () => {
      // Erin is a member of srv-A only: Bob's room in srv-B cannot take her in any way.
      for (const action of ["invite", "kick", "transfer"]) {
        const r = await call("bob", "POST", `/servers/srv-B/temp-rooms/cB-room/${action}`, { userId: "u-erin" });
        assert.equal(r.status, 404, `${action} of a member of another server: ${r.status}`);
      }
      const room = rows("server_channels").find((c) => c.id === "cB-room");
      assert.deepEqual(room.temp_invited || [], []);
      assert.equal(room.temp_owner_id, "u-bob");
      // A channel of srv-A as srv-B's creator or as the category rooms open in.
      assert.equal((await call("bob", "POST", "/servers/srv-B/temp-rooms", { creatorId: "cA-voice" })).status, 404);
      const cat = await call("bob", "PUT", "/servers/srv-B/channels/cB-maker/temp-creator", { enabled: true, config: { template: "{ad}", placement: "category", categoryId: "cA-text" } });
      assert.equal(cat.status, 400, JSON.stringify(cat.body));
      assert.equal(rows("server_channels").find((c) => c.id === "cB-maker").temp_creator?.categoryId ?? null, null);
    });

    // ---- Permission resolver
    await check("resolveChannelPermissions on a channel of another server grants nothing", async () => {
      const owner = await resolveChannelPermissions(fake, "srv-A", "u-alice", "cB-secret");
      assert.equal(owner.bits, 0n, "owner of A gets no bits on B's channel");
      const member = await resolveChannelPermissions(fake, "srv-A", "u-erin", "cB-secret");
      assert.equal(member.bits, 0n);
      const own = await resolveChannelPermissions(fake, "srv-A", "u-alice", "cA-text");
      assert.ok(own.bits > 0n, "own channel still resolves");
    });
  } finally {
    server.close();
  }

  await socketChecks();

  console.log(`serverCrossScope: ${passed.length} passed, ${failures.length} failed`);
  if (failures.length) {
    for (const f of failures) console.error("  FAIL " + f);
    process.exit(1);
  }
  console.log("serverCrossScope.integration.test.cjs: ok");
  process.exit(0);
}

function makeSocket(userId, sockEmitted) {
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
    emit(ev, data) { sockEmitted.push({ ev, data }); },
    join(r) { (Array.isArray(r) ? r : [r]).forEach((x) => rooms.add(x)); },
    leave(r) { rooms.delete(r); },
    to(room) { return { emit: (event, payload) => emitted.push({ room, event, payload }) }; },
    broadcast: { emit() {}, to: (r) => ({ emit: (event, payload) => emitted.push({ room: r, event, payload }) }) },
    disconnect() {},
  };
  return { sock, handlers };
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
  const aliceOut = [];
  const erinOut = [];
  const outsiderOut = [];
  const alice = makeSocket("u-alice", aliceOut);
  const erin = makeSocket("u-erin", erinOut);
  const dave = makeSocket("u-dave", outsiderOut);
  for (const s of [alice, erin, dave]) {
    sio.sockets.sockets.set(s.sock.id, s.sock);
    sio._conn(s.sock);
  }
  const settle = () => new Promise((r) => setTimeout(r, 30));
  await settle();

  await check("socket reaction:add with a message of another channel → not stored", async () => {
    const before = rows("reactions").length;
    await alice.handlers.get("reaction:add")({ messageId: MSG_SECRET, conversationType: "server", conversationId: "cA-text", emoji: "👀" });
    await settle();
    assert.equal(rows("reactions").length, before, "no reaction row for B's hidden message");
    await alice.handlers.get("reaction:add")({ messageId: MSG_A, conversationType: "server", conversationId: "cA-text", emoji: "👍" });
    await settle();
    assert.equal(rows("reactions").length, before + 1, "own-channel reaction still stored");
  });
  await check("socket reaction:add on a hidden channel → not stored, live room not joined", async () => {
    const before = rows("reactions").length;
    await alice.handlers.get("reaction:add")({ messageId: MSG_SECRET, conversationType: "server", conversationId: "cB-secret", emoji: "👀" });
    await settle();
    assert.equal(rows("reactions").length, before);
    assert.ok(!alice.sock.rooms.has("server-channel:cB-secret"), "must not join the hidden channel's live room");
  });
  await check("socket reaction:remove into a group the caller is not in → no broadcast", async () => {
    const n = emitted.filter((e) => e.room === "group:g1").length;
    await dave.handlers.get("reaction:remove")({ messageId: "m1", conversationType: "group", conversationId: "g1", emoji: "x" });
    await settle();
    assert.equal(emitted.filter((e) => e.room === "group:g1").length, n);
  });
  await check("socket message delete in a hidden channel of another server → refused", async () => {
    await alice.handlers.get("server:channel:message:delete")({ serverId: "srv-A", channelId: "cB-secret", messageId: MSG_SECRET });
    await settle();
    assert.ok(rows("server_messages").some((m) => m.id === MSG_SECRET));
  });
  await check("socket pin a message of another channel → refused", async () => {
    await alice.handlers.get("server:channel:message:pin")({ serverId: "srv-A", channelId: "cA-text", messageId: MSG_SECRET });
    await settle();
    assert.ok(!rows("server_messages").find((m) => m.id === MSG_SECRET).pinned_at);
  });

  // Voice: Erin and Alice sit in A's voice channel; Carol sits in B's staff voice.
  const { activeServerVoiceCalls } = require("../runtime/sharedState");
  activeServerVoiceCalls.set("cA-voice", { serverId: "srv-A", channelName: "Voice", participants: new Map([["u-alice", { id: "u-alice" }], ["u-erin", { id: "u-erin" }]]), startTime: Date.now() });
  activeServerVoiceCalls.set("cB-voice", { serverId: "srv-B", channelName: "Staff Voice", participants: new Map([["u-carol", { id: "u-carol", muted: false }]]), startTime: Date.now() });

  // ---- Polls (2.12.0): every poll event is authorized against the poll's own channel.
  const ask = (who, event, payload) => new Promise((resolve) => who.handlers.get(event)(payload, resolve));
  await check("poll:vote on a poll in a hidden channel of another server → refused, no vote", async () => {
    const r = await ask(alice, "poll:vote", { pollId: "poll-secret", optionIds: ["po-s1"] });
    assert.equal(r.ok, false);
    assert.equal(r.code, "NO_ACCESS");
    assert.equal(rows("poll_votes").length, 0);
  });
  await check("poll:get with a hidden message id returns nothing", async () => {
    const r = await ask(alice, "poll:get", { scope: "server", messageIds: [MSG_SECRET, MSG_A] });
    assert.equal(r.ok, true);
    assert.deepEqual(r.polls.map((p) => p.id), ["poll-a"], "only the poll of a channel she can view");
    assert.equal(r.polls[0].revealed, false, "results hidden before voting");
  });
  await check("poll:close / poll:voters / poll:edit on a foreign poll → refused", async () => {
    assert.equal((await ask(alice, "poll:close", { pollId: "poll-secret" })).ok, false);
    assert.equal(rows("polls").find((p) => p.id === "poll-secret").closed_at, null);
    assert.equal((await ask(alice, "poll:voters", { pollId: "poll-secret" })).ok, false);
    assert.equal((await ask(alice, "poll:edit", { pollId: "poll-secret", poll: { question: "pwned", options: ["a", "b"] } })).ok, false);
    assert.equal(rows("polls").find((p) => p.id === "poll-secret").question, "Staff?");
  });
  await check("poll:vote by an outsider → refused; by a member → counted and revealed", async () => {
    assert.equal((await ask(dave, "poll:vote", { pollId: "poll-a", optionIds: ["po-a1"] })).ok, false);
    const r = await ask(erin, "poll:vote", { pollId: "poll-a", optionIds: ["po-a2"] });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.poll.revealed, true);
    assert.deepEqual(r.poll.myVotes, ["po-a2"]);
    assert.equal(r.poll.options.find((o) => o.id === "po-a2").votes, 1);
    assert.ok(emitted.some((e) => e.room === "server-channel:cA-text" && e.event === "poll:changed" && e.payload.pollId === "poll-a" && e.payload.options === undefined), "room update carries no counts");
  });
  await check("poll:vote with an option of another poll → refused", async () => {
    const r = await ask(erin, "poll:vote", { pollId: "poll-a", optionIds: ["po-s1"] });
    assert.equal(r.ok, false);
  });
  await check("poll:close by a non-creator without MANAGE_MESSAGES → refused; creator → closed + end message", async () => {
    assert.equal((await ask(erin, "poll:close", { pollId: "poll-a" })).ok, false);
    const r = await ask(alice, "poll:close", { pollId: "poll-a" });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.ok(rows("polls").find((p) => p.id === "poll-a").closed_at);
    const end = rows("server_messages").find((m) => m.media_type === "poll_end");
    assert.ok(end && end.channel_id === "cA-text" && end.server_id === "srv-A", "end line posted in the poll's own channel");
    assert.match(end.content, /has ended/);
  });

  // ---- "Kanala paylaş": only the invoker, only into the channel the reply was made in, only with VIEW+SEND.
  await check("server:app:share into another server's hidden channel → refused, nothing inserted", async () => {
    const slash = require("../lib/slashCommands");
    const before = rows("server_messages").length;
    slash.rememberShareable({ id: "share-x", type: "user", server_id: "srv-B", channel_id: "cB-secret", content: "x", embed: {} }, "u-alice");
    const r = await ask(alice, "server:app:share", { serverId: "srv-B", channelId: "cB-secret", messageId: "share-x" });
    assert.equal(r.ok, false);
    slash.rememberShareable({ id: "share-y", type: "user", server_id: "srv-A", channel_id: "cA-text", content: "y", embed: {} }, "u-bob");
    const r2 = await ask(alice, "server:app:share", { serverId: "srv-A", channelId: "cA-text", messageId: "share-y" });
    assert.equal(r2.ok, false, "someone else's reply");
    slash.rememberShareable({ id: "share-z", type: "user", server_id: "srv-A", channel_id: "cA-text", content: "z", embed: {} }, "u-alice");
    const r3 = await ask(alice, "server:app:share", { serverId: "srv-B", channelId: "cB-secret", messageId: "share-z" });
    assert.equal(r3.ok, false, "a reply cannot be moved to another channel");
    assert.equal(rows("server_messages").length, before);
  });

  await check("server message with another server's emoji / sticker token → stored as :name: text", async () => {
    const before = rows("server_messages").length;
    await alice.handlers.get("server:channel:message")({ serverId: "srv-A", channelId: "cA-text", tempId: "t-emoji", content: `hi <:bobface:${EMOJI_B}>` });
    await alice.handlers.get("server:channel:message")({ serverId: "srv-A", channelId: "cA-text", tempId: "t-sticker", content: `<sticker:bobwave:${STICKER_B}>` });
    const added = rows("server_messages").slice(before).map((m) => m.content);
    assert.deepEqual(added, ["hi :bobface:", ":bobwave:"]);
  });

  await check("voice offer/answer/ice only relay to a peer in the same call", async () => {
    const mark = emitted.length;
    erin.handlers.get("server:voice:offer")({ channelId: "cA-voice", toUserId: "u-carol", offer: { sdp: "x" } });
    erin.handlers.get("server:voice:answer")({ channelId: "cA-voice", toUserId: "u-carol", answer: { sdp: "x" } });
    erin.handlers.get("server:voice:ice")({ channelId: "cA-voice", toUserId: "u-carol", candidate: { c: 1 } });
    assert.equal(emitted.slice(mark).filter((e) => e.room === "user:u-carol").length, 0, "nothing reaches a user outside the call");
    // Relays run in a per-peer queue (and wait briefly for a replicated seat): await it.
    await erin.handlers.get("server:voice:offer")({ channelId: "cA-voice", toUserId: "u-alice", offer: { sdp: "x" } });
    assert.equal(emitted.slice(mark).filter((e) => e.room === "user:u-alice" && e.event === "server:voice:offer").length, 1, "peer in call still gets the offer");
    assert.equal(emitted.slice(mark).filter((e) => e.room === "user:u-carol").length, 0, "nothing reached the user outside the call");
  });
  await check("voice mute/deafen/disconnect/move of a user in another server's voice → refused", async () => {
    const mark = emitted.length;
    await alice.handlers.get("server:voice:server-mute")({ serverId: "srv-A", channelId: "cB-voice", userId: "u-carol", muted: true });
    await alice.handlers.get("server:voice:server-deafen")({ serverId: "srv-A", channelId: "cB-voice", userId: "u-carol", deafened: true });
    await alice.handlers.get("server:voice:disconnect")({ serverId: "srv-A", channelId: "cB-voice", userId: "u-carol" });
    await alice.handlers.get("server:voice:move")({ serverId: "srv-A", userId: "u-carol", fromChannelId: "cB-voice", toChannelId: "cA-voice" });
    await settle();
    const carol = activeServerVoiceCalls.get("cB-voice").participants.get("u-carol");
    assert.ok(carol && !carol.serverMuted && !carol.serverDeafened, "Carol untouched");
    assert.equal(emitted.slice(mark).filter((e) => e.room === "user:u-carol").length, 0);
  });
  await check("voice move into another server's channel → refused", async () => {
    await alice.handlers.get("server:voice:move")({ serverId: "srv-A", userId: "u-erin", fromChannelId: "cA-voice", toChannelId: "cB-voice" });
    await settle();
    assert.ok(activeServerVoiceCalls.get("cA-voice").participants.has("u-erin"));
    assert.ok(!activeServerVoiceCalls.get("cB-voice").participants.has("u-erin"));
  });
  await check("voice stage set-role with a channel of another server → refused", async () => {
    const mark = emitted.length;
    await alice.handlers.get("server:voice:stage:set-role")({ serverId: "srv-A", channelId: "cB-voice", userId: "u-carol", stageRole: "speaker" });
    await settle();
    assert.equal(emitted.slice(mark).filter((e) => e.room === "user:u-carol").length, 0);
  });
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
