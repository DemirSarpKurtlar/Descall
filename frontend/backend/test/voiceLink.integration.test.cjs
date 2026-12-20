"use strict";

/**
 * Doğrudan ses linki (draft A "Davet kartı"): create / public preview / join.
 *   - create: CREATE_INSTANT_INVITE, voice channels only, a channel of another server or a hidden
 *     one is 404, only the menu's choices, silent start stored (and dropped before the migration)
 *   - preview: public, minimal (names + https photos of the seated people only), a channel hidden
 *     from @everyone shows neither its name nor its room, expired = 410 with the inviter's name,
 *     a plain invite is NOT_VOICE_LINK, per-IP limit
 *   - join: joins the server through the invite rules (ban, use claim), then says whether the
 *     voice channel may be entered (no_access / full / rules / timeout); a member never claims a use
 * Synthetic data in an in-memory fake Supabase. Run: node frontend/backend/test/voiceLink.integration.test.cjs
 */

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
process.env.PUBLIC_APP_URL = "https://descall.com";

const http = require("http");
const assert = require("node:assert/strict");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const supabasePath = require.resolve("../db/supabase");
const pushPath = require.resolve("../lib/webPush");
require.cache[pushPath] = { id: pushPath, filename: pushPath, loaded: true, exports: new Proxy({}, { get: () => async () => ({ ok: true }) }) };
const P = require("../lib/serverPermissions");

const ts = (i) => new Date(Date.UTC(2026, 9, 1, 0, 0, i)).toISOString();
const future = new Date(Date.now() + 86400000).toISOString();
const past = new Date(Date.now() - 1000).toISOString();
const ids = ["owner", "member", "newbie", "newbie2", "newbie3", "banned", "stranger", "outsider"];
const users = ids.map((id) => ({ id, username: id, display_name: id === "owner" ? "Demir" : id.toUpperCase(), avatar_url: id === "member" ? "https://cdn.example/m.png" : null, active_sessions: [{ id: `s-${id}` }] }));
const noConnect = P.toPgBigint(P.Permissions.CONNECT);
const noView = P.toPgBigint(P.Permissions.VIEW_CHANNEL);

function makeFake(missing) {
  return createFakeSupabase({
    users,
    servers: [
      { id: "srv", owner_id: "owner", name: "Akşam Ekibi", icon_url: null, rules_text: null, verification_level: "none", created_at: ts(1) },
      { id: "other", owner_id: "outsider", name: "Başka", verification_level: "none", created_at: ts(1) },
    ],
    server_members: [
      { server_id: "srv", user_id: "owner", joined_at: ts(1) },
      { server_id: "srv", user_id: "member", joined_at: ts(2) },
      { server_id: "other", user_id: "outsider", joined_at: ts(2) },
      { server_id: "other", user_id: "member", joined_at: ts(3) },
    ],
    server_roles: [
      { id: "srv-everyone", server_id: "srv", is_everyone: true, position: 0, permissions: P.toPgBigint(P.EVERYONE_DEFAULT), created_at: ts(0) },
      { id: "other-everyone", server_id: "other", is_everyone: true, position: 0, permissions: P.toPgBigint(P.EVERYONE_DEFAULT), created_at: ts(0) },
    ],
    server_member_roles: [],
    server_channels: [
      { id: "srv-general", server_id: "srv", type: "text", name: "genel", position: 0, created_at: ts(1) },
      { id: "srv-voice", server_id: "srv", type: "voice", name: "sohbet", position: 1, user_limit: 2, created_at: ts(1) },
      { id: "srv-secret", server_id: "srv", type: "voice", name: "yonetim", position: 2, created_at: ts(1) },
      { id: "srv-closed", server_id: "srv", type: "voice", name: "kapali", position: 3, created_at: ts(1) },
      { id: "other-voice", server_id: "other", type: "voice", name: "baska", position: 0, created_at: ts(1) },
    ],
    server_channel_overrides: [
      { id: "o1", channel_id: "srv-secret", target_type: "role", target_id: "srv-everyone", allow_permissions: "0", deny_permissions: noView },
      { id: "o2", channel_id: "srv-closed", target_type: "role", target_id: "srv-everyone", allow_permissions: "0", deny_permissions: noConnect },
    ],
    server_invites: [
      { code: "VOICE001", server_id: "srv", creator_id: "owner", channel_id: "srv-voice", uses: 0, max_uses: null, expires_at: future, voice_muted: true, created_at: ts(1) },
      { code: "SECRET01", server_id: "srv", creator_id: "owner", channel_id: "srv-secret", uses: 0, max_uses: null, expires_at: future, created_at: ts(1) },
      { code: "CLOSED01", server_id: "srv", creator_id: "owner", channel_id: "srv-closed", uses: 0, max_uses: null, expires_at: future, created_at: ts(1) },
      { code: "OLDVOICE", server_id: "srv", creator_id: "owner", channel_id: "srv-voice", uses: 0, expires_at: past, created_at: ts(1) },
      { code: "PLAIN001", server_id: "srv", creator_id: "owner", channel_id: null, uses: 0, expires_at: future, created_at: ts(1) },
      // A row pointing at another server's channel: never resolves.
      { code: "CROSS001", server_id: "srv", creator_id: "owner", channel_id: "other-voice", uses: 0, expires_at: future, created_at: ts(1) },
    ],
    server_bans: [{ server_id: "srv", user_id: "banned" }],
    server_audit_logs: [],
  }, missing ? { missingColumns: { server_invites: ["voice_muted"] } } : undefined);
}

function boot(fake) {
  for (const k of Object.keys(require.cache)) {
    if (k.includes("/routes/") || k.includes("/lib/voiceLink") || k.includes("/lib/serverPermissions") || k.includes("/lib/channelViewers")) delete require.cache[k];
  }
  require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };
  return require("../routes/servers");
}

async function withApp(fake, fn) {
  const express = require("express");
  const { signToken } = require("../config/jwt");
  const emitted = [];
  const sockets = new Map();
  const io = {
    to: (room) => ({ emit: (ev, p) => emitted.push({ room, ev, p }) }),
    in: () => ({ emit() {}, fetchSockets: async () => [], socketsJoin() {}, socketsLeave() {} }),
    emit() {}, of() { return io; }, fetchSockets: async () => [],
    sockets: { adapter: { rooms: new Map() }, sockets },
  };
  const router = boot(fake);
  const app = express();
  app.use(express.json());
  app.set("io", io);
  app.use("/servers", router);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (who, method, p, body) => {
    const headers = { "Content-Type": "application/json" };
    if (who) headers.Authorization = `Bearer ${signToken({ id: who, username: who, sid: `s-${who}` })}`;
    const res = await fetch(base + p, { method, headers, body: method === "POST" ? JSON.stringify(body || {}) : undefined });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };
  try {
    await fn(call, emitted);
  } finally {
    server.close();
  }
}

async function run() {
  const { activeServerVoiceCalls } = require("../runtime/sharedState");
  activeServerVoiceCalls.set("srv-voice", {
    serverId: "srv",
    startTime: Date.now() - 72 * 60_000,
    participants: new Map([
      ["member", { id: "member", username: "member", displayName: "Ayşe", avatarUrl: "https://cdn.example/m.png", muted: true, joinedAt: 1 }],
      ["owner", { id: "owner", username: "owner", displayName: "Demir", avatarUrl: "http://plain/x.png", joinedAt: 2 }],
    ]),
  });

  const fake = makeFake(false);
  await withApp(fake, async (call, emitted) => {
    const vl = require("../lib/voiceLink");
    vl.noteSpeaking("srv-voice", "member");

    // ---- create
    let r = await call("owner", "POST", "/servers/srv/channels/srv-voice/voice-link", { maxAgeSeconds: 604800, maxUses: 0, silent: true });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.match(r.body.link.url, /^https:\/\/descall\.com\/v\/[A-Za-z0-9]{8}$/);
    assert.equal(r.body.link.silent, true);
    assert.equal(r.body.link.maxUses, null);
    const row = fake._tables.server_invites.rows.find((x) => x.code === r.body.link.code);
    assert.equal(row.channel_id, "srv-voice");
    assert.equal(row.voice_muted, true);
    assert.ok(fake._tables.server_audit_logs.rows.some((a) => a.action === "INVITE_CREATE" && a.changes?.voiceLink === true));
    r = await call("owner", "POST", "/servers/srv/channels/srv-voice/voice-link", { maxAgeSeconds: 3600, maxUses: 5, silent: false });
    assert.equal(r.status, 201);
    assert.equal(r.body.link.silent, false);
    assert.equal(r.body.link.maxUses, 5);
    r = await call("owner", "POST", "/servers/srv/channels/srv-general/voice-link", {});
    assert.equal(r.status, 400, "text channel");
    assert.equal(r.body.code, "NOT_VOICE_CHANNEL");
    r = await call("owner", "POST", "/servers/srv/channels/other-voice/voice-link", {});
    assert.equal(r.status, 404, "channel of another server");
    r = await call("member", "POST", "/servers/srv/channels/srv-secret/voice-link", {});
    assert.equal(r.status, 404, "hidden channel");
    r = await call("owner", "POST", "/servers/srv/channels/srv-voice/voice-link", { maxAgeSeconds: 61 });
    assert.equal(r.status, 400);
    r = await call("stranger", "POST", "/servers/srv/channels/srv-voice/voice-link", {});
    assert.equal(r.status, 403, "not a member");
    r = await call(null, "POST", "/servers/srv/channels/srv-voice/voice-link", {});
    assert.equal(r.status, 401);

    // ---- public preview
    r = await call(null, "GET", "/servers/voice-links/VOICE001");
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.channel.name, "sohbet");
    assert.ok(!("id" in r.body.channel), "visitor gets no channel id");
    assert.equal(r.body.server.name, "Akşam Ekibi");
    assert.equal(r.body.server.isMember, false);
    for (const k of ["ownerId", "owner_id", "rulesText"]) assert.ok(!(k in r.body.server));
    assert.equal(r.body.link.inviter.name, "Demir");
    assert.equal(r.body.link.silent, true);
    assert.equal(r.body.voice.count, 2);
    assert.equal(r.body.voice.speakingName, "Ayşe");
    assert.deepEqual(Object.keys(r.body.voice.members[0]).sort(), ["avatarUrl", "name", "speaking"]);
    assert.equal(r.body.voice.members.find((x) => x.name === "Demir").avatarUrl, null, "only https photos");
    assert.ok(r.body.voice.openSince);
    assert.equal(r.body.access, "full", "2 of 2 seats taken");
    assert.ok(!JSON.stringify(r.body).includes("\"member\""), "no user ids");

    r = await call(null, "GET", "/servers/voice-links/SECRET01");
    assert.equal(r.status, 200);
    assert.equal(r.body.channel, null, "hidden channel name not shown");
    assert.equal(r.body.voice, null, "hidden room not shown");
    assert.equal(r.body.access, "no_access");
    r = await call(null, "GET", "/servers/voice-links/CLOSED01");
    assert.equal(r.body.channel.name, "kapali");
    assert.equal(r.body.access, "no_access");
    r = await call("member", "GET", "/servers/voice-links/VOICE001");
    assert.equal(r.body.server.isMember, true);
    assert.equal(r.body.channel.id, "srv-voice");
    assert.equal(r.body.access, "ok", "already seated");
    r = await call("banned", "GET", "/servers/voice-links/VOICE001");
    assert.equal(r.body.access, "banned");
    r = await call(null, "GET", "/servers/voice-links/OLDVOICE");
    assert.equal(r.status, 410);
    assert.equal(r.body.code, "INVITE_EXPIRED");
    assert.equal(r.body.inviter.name, "Demir");
    r = await call(null, "GET", "/servers/voice-links/PLAIN001");
    assert.equal(r.status, 404);
    assert.equal(r.body.code, "NOT_VOICE_LINK");
    assert.equal(r.body.inviteCode, "PLAIN001");
    r = await call(null, "GET", "/servers/voice-links/CROSS001");
    assert.equal(r.status, 404, "channel of another server never resolves");
    assert.equal(r.body.code, "NOT_VOICE_LINK");
    r = await call(null, "GET", "/servers/voice-links/NOPE0000");
    assert.equal(r.status, 404);
    assert.equal(r.body.code, "INVITE_INVALID");

    // ---- join
    r = await call(null, "POST", "/servers/voice-links/VOICE001/join");
    assert.equal(r.status, 401);
    r = await call("banned", "POST", "/servers/voice-links/VOICE001/join");
    assert.equal(r.status, 403);
    assert.equal(r.body.code, "BANNED");
    // The room is full (limit 2): the newcomer joins the server and hears why the room is closed.
    r = await call("newbie", "POST", "/servers/voice-links/VOICE001/join");
    assert.equal(r.status, 201, JSON.stringify(r.body).slice(0, 200));
    assert.equal(r.body.server.id, "srv");
    assert.equal(r.body.voice.access, "full");
    assert.equal(r.body.voice.silent, true);
    assert.equal(r.body.channelId, "srv-voice");
    assert.ok(fake._tables.server_members.rows.some((x) => x.server_id === "srv" && x.user_id === "newbie"));
    assert.equal(fake._tables.server_invites.rows.find((x) => x.code === "VOICE001").uses, 1);
    assert.ok(fake._tables.server_audit_logs.rows.some((a) => a.action === "MEMBER_JOIN" && a.changes?.via === "voice_link"));
    await new Promise((res) => setTimeout(res, 30));
    void emitted;
    // A free seat: ok.
    activeServerVoiceCalls.get("srv-voice").participants.delete("owner");
    r = await call("newbie2", "POST", "/servers/voice-links/VOICE001/join");
    assert.equal(r.status, 201);
    assert.equal(r.body.voice.access, "ok");
    assert.equal(r.body.voice.channel.name, "sohbet");
    // A member uses the link: no use claimed, 200.
    r = await call("member", "POST", "/servers/voice-links/VOICE001/join");
    assert.equal(r.status, 200);
    assert.equal(r.body.alreadyMember, true);
    assert.equal(r.body.voice.access, "ok");
    assert.equal(fake._tables.server_invites.rows.find((x) => x.code === "VOICE001").uses, 2);
    // Hidden channel: joined the server, channel not named, no access.
    r = await call("newbie3", "POST", "/servers/voice-links/SECRET01/join");
    assert.equal(r.status, 201);
    assert.equal(r.body.voice.access, "no_access");
    assert.equal(r.body.voice.channel, null);
    assert.equal(r.body.channelId, null);
    r = await call("newbie3", "POST", "/servers/voice-links/CLOSED01/join");
    assert.equal(r.status, 200);
    assert.equal(r.body.voice.access, "no_access");
    assert.equal(r.body.voice.channel.name, "kapali");
    r = await call("newbie3", "POST", "/servers/voice-links/OLDVOICE/join");
    assert.equal(r.status, 410);
    r = await call("newbie3", "POST", "/servers/voice-links/CROSS001/join");
    assert.equal(r.status, 404);
    // Timed out member.
    fake._tables.server_members.rows.find((x) => x.user_id === "newbie2" && x.server_id === "srv").timeout_until = future;
    r = await call("newbie2", "POST", "/servers/voice-links/VOICE001/join");
    assert.equal(r.body.voice.access, "timeout");
    // Rules screening: pending rules first.
    const n3 = fake._tables.server_members.rows.find((x) => x.user_id === "newbie3" && x.server_id === "srv");
    n3.rules_pending = true;
    r = await call("newbie3", "POST", "/servers/voice-links/VOICE001/join");
    assert.equal(r.body.voice.access, "rules");

    // Anonymous lookups are limited per IP.
    let limited = false;
    for (let i = 0; i < 140 && !limited; i++) limited = (await call(null, "GET", `/servers/voice-links/GUESS${i}xx`)).status === 429;
    assert.ok(limited, "lookup flood is limited");
  });

  // Before the migration: no voice_muted column, links still created (start muted).
  const old = makeFake(true);
  await withApp(old, async (call) => {
    const r = await call("owner", "POST", "/servers/srv/channels/srv-voice/voice-link", { silent: false });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.link.silent, true);
  });

  console.log("voiceLink integration OK");
  process.exit(0);
}
run().catch((err) => {
  console.error("voiceLink integration FAIL:", err);
  process.exit(1);
});
