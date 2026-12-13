"use strict";

/**
 * Rules screening (draft A "Kapıda kabul"): every write path refuses a member who joined
 * while the switch was on until they accept; existing members, the owner and MANAGE_GUILD
 * pass; reading stays open; accept is refused with 409 when the rules changed meanwhile;
 * the acceptance list needs MANAGE_GUILD or KICK_MEMBERS. A second pass (child process,
 * RSC_LEGACY=1) runs before the migration and checks the old community gate.
 * Run: node frontend/backend/test/rulesScreening.integration.test.cjs
 */

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
process.env.NODE_ENV = "test";

const http = require("http");
const crypto = require("crypto");
const assert = require("node:assert/strict");
const { spawnSync } = require("child_process");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const LEGACY = process.env.RSC_LEGACY === "1";

const supabasePath = require.resolve("../db/supabase");
const pushPath = require.resolve("../lib/webPush");
require.cache[pushPath] = { id: pushPath, filename: pushPath, loaded: true, exports: new Proxy({}, { get: () => async () => ({ ok: true }) }) };

const { Permissions, EVERYONE_DEFAULT, toPgBigint } = require("../lib/serverPermissions");

const SRV = crypto.randomUUID();
const CH_TEXT = crypto.randomUUID();
const CH_VOICE = crypto.randomUUID();
const MSG_NEW = crypto.randomUUID();
const MSG_OWN = crypto.randomUUID();
const POLL = crypto.randomUUID();
const ids = Object.fromEntries(["own", "old", "mod", "kick", "nina", "zed"].map((u) => [u, crypto.randomUUID()]));
const users = Object.entries(ids).map(([u, id]) => ({ id, username: u, display_name: u.toUpperCase(), active_sessions: [{ id: `s-${u}` }] }));

const LEGACY_TEXT = "Be kind\nNo spam";
const fake = createFakeSupabase(
  {
    users,
    servers: [
      LEGACY
        ? { id: SRV, name: "Kahve ve Kod", owner_id: ids.own, community_enabled: true, rules_text: LEGACY_TEXT }
        : { id: SRV, name: "Kahve ve Kod", owner_id: ids.own, community_enabled: false, rules_text: null, rules_screening: false, rules: null, rules_version: 0, rules_updated_at: null },
    ],
    server_members: [
      { server_id: SRV, user_id: ids.own, joined_at: "2026-01-01T00:00:00Z", rules_pending: false },
      { server_id: SRV, user_id: ids.old, joined_at: "2026-02-01T00:00:00Z", rules_pending: false },
      { server_id: SRV, user_id: ids.mod, joined_at: "2026-02-02T00:00:00Z", rules_pending: false },
      { server_id: SRV, user_id: ids.kick, joined_at: "2026-02-03T00:00:00Z", rules_pending: false },
    ].map((m) => (LEGACY ? { server_id: m.server_id, user_id: m.user_id, joined_at: m.joined_at, rules_accepted_at: "2026-02-04T00:00:00Z" } : m)),
    server_roles: [
      { id: "r-every", server_id: SRV, name: "@everyone", is_everyone: true, position: 0, permissions: toPgBigint(EVERYONE_DEFAULT) },
      { id: "r-mod", server_id: SRV, name: "Mod", is_everyone: false, position: 2, permissions: toPgBigint(Permissions.MANAGE_GUILD) },
      { id: "r-kick", server_id: SRV, name: "Helper", is_everyone: false, position: 1, permissions: toPgBigint(Permissions.KICK_MEMBERS) },
    ],
    server_member_roles: [
      { server_id: SRV, user_id: ids.mod, role_id: "r-mod" },
      { server_id: SRV, user_id: ids.kick, role_id: "r-kick" },
    ],
    server_channels: [
      { id: CH_TEXT, server_id: SRV, name: "genel", type: "text", position: 0 },
      { id: CH_VOICE, server_id: SRV, name: "Sohbet", type: "voice", position: 1 },
    ],
    server_channel_overrides: [],
    server_bans: [],
    server_invites: [{ code: "KAHVE01", server_id: SRV, creator_id: ids.own, uses: 0 }],
    server_messages: [
      { id: MSG_OWN, server_id: SRV, channel_id: CH_TEXT, sender_id: ids.own, content: "Hoş geldiniz" },
    ],
    reactions: [],
    polls: [
      { id: POLL, scope: "server", server_id: SRV, channel_id: CH_TEXT, server_message_id: MSG_OWN, creator_id: ids.own, question: "Çay mı kahve mi?", allow_multiselect: false, anonymous: false, ends_at: new Date(Date.now() + 3600e3).toISOString(), closed_at: null, version: 0 },
    ],
    poll_options: [
      { id: "po-1", poll_id: POLL, position: 0, text: "Çay" },
      { id: "po-2", poll_id: POLL, position: 1, text: "Kahve" },
    ],
    poll_votes: [],
    server_audit_logs: [],
  },
  LEGACY
    ? { missingColumns: { servers: ["rules_screening", "rules", "rules_version", "rules_updated_at"], server_members: ["rules_pending", "rules_accepted_version"] } }
    : {}
);
fake.rpc = async (name, args) => {
  if (name === "poll_cast_vote") {
    const votes = fake._tables.poll_votes.rows;
    for (const o of args.p_option_ids) votes.push({ poll_id: args.p_poll_id, option_id: o, user_id: args.p_user_id, created_at: new Date().toISOString() });
    return { data: { version: 1, voters: votes.length }, error: null };
  }
  if (name === "poll_tally") return { data: {}, error: null };
  return { data: null, error: null };
};
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const express = require("express");
const { signToken } = require("../config/jwt");
const serversRouter = require("../routes/servers");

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
    failures.push(`${name}: ${String(err.message).split("\n")[0]} actual=${JSON.stringify(err.actual)} expected=${JSON.stringify(err.expected)}`);
  }
}

function makeSocket(userId, out) {
  const handlers = new Map();
  const rooms = new Set();
  const sock = {
    id: `sock-${userId}`,
    user: { id: userId, username: users.find((u) => u.id === userId).username },
    handshake: { auth: {} },
    data: {},
    rooms,
    on(ev, fn) { handlers.set(ev, fn); },
    onAny() {}, use() {},
    emit(ev, data) { out.push({ ev, data }); },
    join(r) { (Array.isArray(r) ? r : [r]).forEach((x) => rooms.add(x)); },
    leave(r) { rooms.delete(r); },
    to(room) { return { emit: (event, payload) => emitted.push({ room, event, payload, from: userId }) }; },
    broadcast: { emit() {}, to: (r) => ({ emit: (event, payload) => emitted.push({ room: r, event, payload, from: userId }) }) },
    disconnect() {},
  };
  return { sock, handlers, out };
}

const RULES = [
  { title: "Saygılı ol", detail: "Hakaret, aşağılama ve kişisel saldırı yok." },
  { title: "Spam ve reklam yok", detail: "" },
  { title: "Doğru kanalı kullan", detail: "Kod soruları #yardim kanalına." },
];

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
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${signToken({ id: ids[who], username: who, sid: `s-${who}` })}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };

  // Sockets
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
  const settle = (ms = 40) => new Promise((r) => setTimeout(r, ms));
  const sockets = {};
  const connect = async (who) => {
    const s = makeSocket(ids[who], []);
    sio.sockets.sockets.set(s.sock.id, s.sock);
    sio._conn(s.sock);
    s.sock.join(`server-channel:${CH_TEXT}`);
    sockets[who] = s;
    await settle();
    return s;
  };
  const send = async (who, text) => {
    const s = sockets[who];
    const tempId = `t-${crypto.randomUUID()}`;
    const before = rows("server_messages").length;
    s.out.length = 0;
    await s.handlers.get("server:channel:message")({ serverId: SRV, channelId: CH_TEXT, tempId, content: text });
    await settle();
    const err = s.out.find((e) => e.ev === "server:channel:message:error" && e.data?.tempId === tempId);
    return { stored: rows("server_messages").length > before, err: err?.data || null };
  };

  try {
    if (LEGACY) {
      await legacyChecks({ call, connect, send, settle });
    } else {
      await readyChecks({ call, connect, send, settle, sockets });
    }
  } finally {
    server.close();
  }

  const label = LEGACY ? "rulesScreening (before migration)" : "rulesScreening";
  if (failures.length) {
    console.error(`${label}: ${failures.length} failed, ${passed.length} passed`);
    for (const f of failures) console.error(`  FAIL ${f}`);
    process.exit(1);
  }
  console.log(`${label}: ${passed.length} checks passed`);
  if (!LEGACY) {
    const child = spawnSync(process.execPath, [__filename], { env: { ...process.env, RSC_LEGACY: "1" }, encoding: "utf8" });
    process.stdout.write(child.stdout || "");
    process.stderr.write(child.stderr || "");
    process.exit(child.status ?? 1);
  }
  process.exit(0);
}

async function readyChecks({ call, connect, send, settle, sockets }) {
  const audits = (action) => rows("server_audit_logs").filter((r) => r.server_id === SRV && r.action === action);
  const member = (who) => rows("server_members").find((m) => m.user_id === ids[who]);

  await check("PUT rules needs MANAGE_GUILD (plain member 403, KICK_MEMBERS 403)", async () => {
    assert.equal((await call("old", "PUT", `/servers/${SRV}/rules`, { rules: RULES, screening: true })).status, 403);
    assert.equal((await call("kick", "PUT", `/servers/${SRV}/rules`, { rules: RULES, screening: true })).status, 403);
  });
  await check("PUT rules validates (16 rules, empty title, screening without rules)", async () => {
    const many = Array.from({ length: 16 }, (_, i) => ({ title: `Kural ${i + 1}` }));
    let r = await call("own", "PUT", `/servers/${SRV}/rules`, { rules: many });
    assert.equal(r.status, 400);
    assert.equal(r.body.errorKey, "rsc.err.tooMany");
    r = await call("own", "PUT", `/servers/${SRV}/rules`, { rules: [{ title: " " }] });
    assert.equal(r.status, 400);
    r = await call("own", "PUT", `/servers/${SRV}/rules`, { screening: true });
    assert.equal(r.status, 400);
    assert.equal(r.body.errorKey, "rsc.err.empty");
  });
  await check("existing members before the switch: sending works", async () => {
    await connect("old");
    await connect("mod");
    await connect("kick");
    await connect("own");
    const r = await send("old", "ilk mesaj");
    assert.equal(r.err, null, JSON.stringify(r.err));
    assert.ok(r.stored);
  });
  await check("owner saves rules + switch on: rules_text filled, audits, live update", async () => {
    const mark = emitted.length;
    const r = await call("mod", "PUT", `/servers/${SRV}/rules`, { rules: RULES, screening: true });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.rules.length, 3);
    assert.equal(r.body.screening, true);
    const srv = rows("servers")[0];
    assert.equal(srv.rules_text.split("\n")[0], "1. Saygılı ol: Hakaret, aşağılama ve kişisel saldırı yok.");
    assert.equal(audits("RULES_UPDATE").length, 1);
    assert.equal(audits("RULES_SCREENING_ON").length, 1);
    const up = emitted.slice(mark).find((e) => e.room === `server:${SRV}` && e.event === "server:updated");
    assert.ok(up, "server:updated to the server room");
    assert.equal(up.payload.server.rulesScreening, true);
    assert.equal(up.payload.server.rules.length, 3);
    assert.ok(!("rulesPending" in up.payload.server), "no per-user fields in the room payload");
  });
  await check("existing members are never locked by turning the switch on", async () => {
    for (const who of ["old", "kick"]) {
      const r = await send(who, `merhaba ${who}`);
      assert.equal(r.err, null, `${who}: ${JSON.stringify(r.err)}`);
    }
    const r = await call("old", "GET", `/servers/${SRV}`);
    assert.equal(r.status, 200);
    assert.equal(r.body.server?.rulesPending ?? r.body.rulesPending, false);
  });
  await check("join while on: membership is pending, GET shows rules + pending", async () => {
    const r = await call("nina", "POST", "/servers/invites/KAHVE01/join");
    assert.ok([200, 201].includes(r.status), JSON.stringify(r.body));
    assert.equal(member("nina")?.rules_pending, true);
    const g = await call("nina", "GET", `/servers/${SRV}`);
    const s = g.body.server || g.body;
    assert.equal(s.rulesPending, true);
    assert.equal(s.rulesScreening, true);
    assert.equal(s.rules.length, 3);
    const list = await call("nina", "GET", "/servers/my");
    const mine = (list.body.servers || list.body).find?.((x) => x.id === SRV);
    assert.equal(mine?.rulesPending, true);
    const rr = await call("nina", "GET", `/servers/${SRV}/rules`);
    assert.equal(rr.status, 200);
    assert.equal(rr.body.version, 0);
    assert.ok(!("reacceptCount" in rr.body), "count only for managers");
  });
  await check("pending member: message refused with RULES_REQUIRED", async () => {
    await connect("nina");
    const r = await send("nina", "selam");
    assert.equal(r.stored, false);
    assert.equal(r.err?.code, "RULES_REQUIRED");
    assert.equal(r.err?.messageKey || r.err?.errorKey || "rsc.err.required", "rsc.err.required");
  });
  await check("pending member: edit refused", async () => {
    rows("server_messages").push({ id: MSG_NEW, server_id: SRV, channel_id: CH_TEXT, sender_id: ids.nina, content: "eski" });
    const s = sockets.nina;
    s.out.length = 0;
    await s.handlers.get("server:channel:message:edit")({ serverId: SRV, channelId: CH_TEXT, messageId: MSG_NEW, newText: "yeni" });
    await settle();
    assert.equal(rows("server_messages").find((m) => m.id === MSG_NEW).content, "eski");
    assert.ok(s.out.some((e) => e.ev === "server:channel:message:error" && e.data?.code === "RULES_REQUIRED"), JSON.stringify(s.out));
  });
  await check("pending member: reaction add and remove refused", async () => {
    const s = sockets.nina;
    const before = rows("reactions").length;
    let ack = null;
    await s.handlers.get("reaction:add")({ messageId: MSG_OWN, conversationType: "server", conversationId: CH_TEXT, emoji: "👍" }, (a) => { ack = a; });
    await settle();
    assert.equal(rows("reactions").length, before);
    if (ack) assert.equal(ack.code, "RULES_REQUIRED");
    rows("reactions").push({ id: "rx-n", message_id: MSG_OWN, conversation_type: "server", conversation_id: CH_TEXT, user_id: ids.nina, emoji: "🔥" });
    await s.handlers.get("reaction:remove")({ messageId: MSG_OWN, conversationType: "server", conversationId: CH_TEXT, emoji: "🔥" }, (a) => { ack = a; });
    await settle();
    assert.ok(rows("reactions").some((x) => x.id === "rx-n"), "the reaction stays");
    rows("reactions").splice(rows("reactions").findIndex((x) => x.id === "rx-n"), 1);
  });
  await check("pending member: typing is silently dropped, existing member's goes out", async () => {
    const mark = emitted.length;
    await sockets.nina.handlers.get("typing:start")({ context: "server", channelId: CH_TEXT });
    await settle(80);
    assert.equal(emitted.slice(mark).filter((e) => e.event === "typing:update" && e.from === ids.nina).length, 0);
    await sockets.old.handlers.get("typing:start")({ context: "server", channelId: CH_TEXT });
    await settle(80);
    assert.equal(emitted.slice(mark).filter((e) => e.event === "typing:update" && e.from === ids.old).length, 1);
  });
  await check("pending member: poll vote refused, existing member votes", async () => {
    const polls = require("../lib/polls");
    const r = await polls.castVote(io, { userId: ids.nina, pollId: POLL, optionIds: ["po-1"] });
    assert.equal(r?.ok, false);
    assert.equal(r?.code, "RULES_REQUIRED");
    const ok = await polls.castVote(io, { userId: ids.old, pollId: POLL, optionIds: ["po-2"] });
    assert.notEqual(ok?.code, "RULES_REQUIRED", JSON.stringify(ok));
  });
  await check("pending member: voice join refused with RULES_REQUIRED", async () => {
    const s = sockets.nina;
    s.out.length = 0;
    await s.handlers.get("server:voice:join")({ serverId: SRV, channelId: CH_VOICE });
    await settle();
    const err = s.out.find((e) => e.ev === "server:voice:error");
    assert.equal(err?.data?.code, "RULES_REQUIRED", JSON.stringify(s.out));
  });
  await check("pending member: scheduled send, quick reply / reaction and game rooms refused", async () => {
    const { createScheduledMessages, ScheduleError } = require("../lib/scheduledMessages");
    const sm = createScheduledMessages({ getDb: () => fake });
    // canSend is internal: create() calls it. Reach it through create with a channel conv.
    let code = null;
    try {
      await sm.create(ids.nina, { convType: "channel", convId: CH_TEXT, content: "sonra", sendAt: new Date(Date.now() + 3600e3).toISOString() });
    } catch (err) {
      code = err instanceof ScheduleError ? err.code : err.code;
    }
    assert.equal(code, "rules_required");
    const { resolveCasinoTarget } = require("../lib/casinoRoomAccess");
    const denied = await resolveCasinoTarget({ userId: ids.nina, channelId: CH_TEXT });
    assert.equal(denied.ok, false);
    const allowed = await resolveCasinoTarget({ userId: ids.old, channelId: CH_TEXT });
    assert.equal(allowed.ok, true);
    const { createNotifyActions } = require("../lib/notifyActions");
    const na = createNotifyActions({ getDb: () => fake });
    let reactCode = null;
    try {
      await na.react(io, ids.nina, { conv: `channel:${CH_TEXT}`, messageId: MSG_OWN, emoji: "👍" });
    } catch (err) {
      reactCode = err.code;
    }
    assert.equal(reactCode, "rules_required");
  });
  await check("reading stays open for a pending member (channel join + history)", async () => {
    const s = sockets.nina;
    s.out.length = 0;
    await s.handlers.get("server:channel:join")(CH_TEXT);
    await settle();
    assert.ok(!s.out.some((e) => e.ev === "server:channel:error"), JSON.stringify(s.out));
    const h = await call("nina", "GET", `/servers/${SRV}/channels/${CH_TEXT}/messages`);
    assert.equal(h.status, 200, JSON.stringify(h.body));
  });
  await check("owner and MANAGE_GUILD are exempt even when pending", async () => {
    member("mod").rules_pending = true;
    const r = await send("mod", "mod yazıyor");
    assert.equal(r.err, null, JSON.stringify(r.err));
    member("mod").rules_pending = false;
  });
  await check("acceptance list: plain member and pending member 403, KICK_MEMBERS and MANAGE_GUILD 200", async () => {
    assert.equal((await call("old", "GET", `/servers/${SRV}/rules/acceptance`)).status, 403);
    assert.equal((await call("nina", "GET", `/servers/${SRV}/rules/acceptance`)).status, 403);
    const k = await call("kick", "GET", `/servers/${SRV}/rules/acceptance?status=pending`);
    assert.equal(k.status, 200, JSON.stringify(k.body));
    assert.equal(k.body.counts.pending, 1);
    assert.equal(k.body.items[0].user.id, ids.nina);
    assert.equal(k.body.items[0].user.username, "nina");
    assert.ok(!("email" in k.body.items[0].user));
    const m = await call("mod", "GET", `/servers/${SRV}/rules/acceptance?status=accepted`);
    assert.equal(m.status, 200);
    assert.equal(m.body.counts.accepted, 0);
  });
  await check("accept with an old version → 409 RULES_CHANGED + current rules, still locked", async () => {
    const r = await call("nina", "POST", `/servers/${SRV}/accept-rules`, { version: 7 });
    assert.equal(r.status, 409, JSON.stringify(r.body));
    assert.equal(r.body.code, "RULES_CHANGED");
    assert.equal(r.body.errorKey, "rsc.err.changed");
    assert.equal(r.body.rules.length, 3);
    assert.equal(member("nina").rules_pending, true);
  });
  await check("accept: unlocks, audit, live events to own room + watchers only", async () => {
    const mark = emitted.length;
    const r = await call("nina", "POST", `/servers/${SRV}/accept-rules`, { version: 0 });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.rulesPending, false);
    assert.equal(member("nina").rules_pending, false);
    assert.equal(member("nina").rules_accepted_version, 0);
    assert.equal(audits("RULES_ACCEPT").length, 1);
    const ev = emitted.slice(mark);
    assert.ok(ev.some((e) => e.room === `user:${ids.nina}` && e.event === "server:rules:accepted"));
    const watchers = ev.filter((e) => e.event === "server:rules:member").map((e) => e.room);
    assert.ok(watchers.includes(`user:${ids.own}`) && watchers.includes(`user:${ids.mod}`) && watchers.includes(`user:${ids.kick}`), watchers.join(","));
    assert.ok(!watchers.includes(`user:${ids.old}`), "plain members do not get the acceptance event");
    assert.ok(!ev.some((e) => e.event === "server:rules:member" && e.room === `server:${SRV}`), "never server-room wide");
    const again = await call("nina", "POST", `/servers/${SRV}/accept-rules`, { version: 0 });
    assert.equal(again.status, 200);
    assert.equal(audits("RULES_ACCEPT").length, 1, "idempotent");
  });
  await check("after accept every path is open again", async () => {
    const r = await send("nina", "artık yazabiliyorum");
    assert.equal(r.err, null, JSON.stringify(r.err));
    assert.ok(r.stored);
    const k = await call("kick", "GET", `/servers/${SRV}/rules/acceptance?status=accepted`);
    assert.equal(k.body.counts.accepted, 1);
    assert.equal(k.body.counts.pending, 0);
  });
  await check("save 'only new members' (default): nobody is locked again", async () => {
    const r = await call("own", "PUT", `/servers/${SRV}/rules`, { rules: [...RULES, { title: "Dördüncü kural" }] });
    assert.equal(r.status, 200);
    assert.equal(r.body.version, 0);
    const s = await send("nina", "hala açık");
    assert.equal(s.err, null);
  });
  await check("reaccept count for managers, then 'everyone accepts again' locks members, not exempt ones", async () => {
    const g = await call("own", "GET", `/servers/${SRV}/rules`);
    assert.equal(g.body.reacceptCount, 3, JSON.stringify(g.body)); // old, kick, nina
    const r = await call("own", "PUT", `/servers/${SRV}/rules`, { reaccept: true });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.version, 1);
    assert.equal(r.body.affected, 3);
    assert.equal(audits("RULES_REACCEPT").length, 1);
    assert.equal(member("own").rules_pending, false);
    assert.equal(member("mod").rules_pending, false);
    assert.equal((await send("old", "kilitli mi?")).err?.code, "RULES_REQUIRED");
    assert.equal((await send("mod", "mod serbest")).err, null);
    assert.equal((await send("own", "sahip serbest")).err, null);
  });
  await check("switch off opens everyone at once", async () => {
    const r = await call("own", "PUT", `/servers/${SRV}/rules`, { screening: false });
    assert.equal(r.status, 200);
    assert.equal(audits("RULES_SCREENING_OFF").length, 1);
    assert.equal((await send("old", "açıldı")).err, null);
  });
  await check("acceptance list of another server's id is 404/403 (server scope)", async () => {
    const r = await call("kick", "GET", `/servers/${crypto.randomUUID()}/rules/acceptance`);
    assert.ok([403, 404].includes(r.status), String(r.status));
  });
}

async function legacyChecks({ call, connect, send }) {
  const member = (who) => rows("server_members").find((m) => m.user_id === ids[who]);
  await check("before migration: GET rules says ready:false with the parsed text", async () => {
    const r = await call("old", "GET", `/servers/${SRV}/rules`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.ready, false);
    assert.deepEqual(r.body.rules.map((x) => x.title), ["Be kind", "No spam"]);
  });
  await check("before migration: join still works, old gate locks until accept", async () => {
    const j = await call("zed", "POST", "/servers/invites/KAHVE01/join");
    assert.ok([200, 201].includes(j.status), JSON.stringify(j.body));
    await connect("zed");
    await connect("old");
    assert.equal((await send("old", "eski üye")).err, null);
    const r = await send("zed", "selam");
    assert.equal(r.err?.code, "RULES_REQUIRED", JSON.stringify(r.err));
    const a = await call("zed", "POST", `/servers/${SRV}/accept-rules`, { version: 3 });
    assert.equal(a.status, 200, JSON.stringify(a.body));
    assert.ok(member("zed").rules_accepted_at);
    assert.equal((await send("zed", "kabul ettim")).err, null);
  });
  await check("before migration: saving rules writes only rules_text", async () => {
    const r = await call("own", "PUT", `/servers/${SRV}/rules`, { rules: [{ title: "Nazik ol", detail: "Herkese." }], screening: true });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.ready, false);
    assert.equal(rows("servers")[0].rules_text, "1. Nazik ol: Herkese.");
    assert.ok(!("rules_screening" in rows("servers")[0]));
  });
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
