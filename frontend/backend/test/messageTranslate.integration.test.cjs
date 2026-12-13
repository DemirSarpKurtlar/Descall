"use strict";

/**
 * Message translation (draft A "Yerinde çeviri"): POST /api/translate/message with the
 * history access rules, shared cache (one provider call per message + language + content),
 * placeholders kept, limits, kill switch, and memory-only mode before the migration.
 * Run: node frontend/backend/test/messageTranslate.integration.test.cjs
 */

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
process.env.NODE_ENV = "test";

const http = require("http");
const assert = require("node:assert/strict");
const { createFakeSupabase } = require("./fakeSupabase.cjs");
const { Permissions, EVERYONE_DEFAULT, toPgBigint } = require("../lib/serverPermissions");

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const A = id(1), B = id(2), C = id(3);
const G = id(10), S = id(20), CH = id(21), SECRET = id(22), S2 = id(25), CH2 = id(26);
const users = [
  { id: A, username: "alice", active_sessions: [{ id: "s-a" }] },
  { id: B, username: "bora", active_sessions: [{ id: "s-b" }] },
  { id: C, username: "ceren", active_sessions: [{ id: "s-c" }] },
];
const RU = "Привет, <@00000000-0000-4000-8000-000000000001>! Сегодня в 21:00 собираемся в <#chan>, заходи: descall.com/servers/join/k7Pq";
const fake = createFakeSupabase({
  users,
  friendships: [{ user_id: A, friend_id: B, status: "accepted" }],
  dm_messages: [
    { id: id(101), from_user_id: B, to_user_id: A, content: "Kann mir jemand helfen? Mein Mikrofon geht nicht.", created_at: "2026-12-01T10:00:00Z" },
    { id: id(102), from_user_id: A, to_user_id: B, content: "Kendi mesajım, çevrilmez.", created_at: "2026-12-01T10:01:00Z" },
    { id: id(103), from_user_id: B, to_user_id: A, content: "__voice__:7", media_type: "voice", created_at: "2026-12-01T10:02:00Z" },
    { id: id(104), from_user_id: C, to_user_id: B, content: "secret between ceren and bora", created_at: "2026-12-01T10:03:00Z" },
  ],
  groups: [{ id: G, name: "Ekip" }],
  group_members: [{ group_id: G, user_id: A }, { group_id: G, user_id: B }],
  group_removals: [],
  group_messages: [{ id: id(201), group_id: G, sender_id: B, content: RU, message_type: "text", created_at: "2026-12-01T11:00:00Z" }],
  servers: [{ id: S, name: "Sunucu", owner_id: C }, { id: S2, name: "Other", owner_id: B }],
  server_members: [{ server_id: S, user_id: A }, { server_id: S, user_id: B }, { server_id: S, user_id: C }, { server_id: S2, user_id: B }],
  server_roles: [
    { id: id(30), server_id: S, name: "@everyone", is_everyone: true, position: 0, permissions: toPgBigint(EVERYONE_DEFAULT) },
    { id: id(31), server_id: S2, name: "@everyone", is_everyone: true, position: 0, permissions: toPgBigint(EVERYONE_DEFAULT) },
  ],
  server_member_roles: [],
  server_channels: [
    { id: CH, server_id: S, name: "genel", type: "text", position: 0 },
    { id: SECRET, server_id: S, name: "yetkili", type: "text", position: 1 },
    { id: CH2, server_id: S2, name: "lobby", type: "text", position: 0 },
  ],
  server_channel_overrides: [
    { id: id(40), channel_id: SECRET, target_type: "role", target_id: id(30), allow_permissions: "0", deny_permissions: toPgBigint(Permissions.VIEW_CHANNEL) },
  ],
  server_messages: [
    { id: id(301), server_id: S, channel_id: CH, sender_id: C, content: "¿Alguien sabe a qué hora empieza el torneo del sábado?", message_type: "text", created_at: "2026-12-01T12:00:00Z" },
    { id: id(302), server_id: S, channel_id: SECRET, sender_id: C, content: "Hidden staff words in English here", message_type: "text", created_at: "2026-12-01T12:01:00Z" },
    { id: id(303), server_id: S2, channel_id: CH2, sender_id: B, content: "Other server text in English here", message_type: "text", created_at: "2026-12-01T12:02:00Z" },
  ],
});
const supabasePath = require.resolve("../db/supabase");
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const express = require("express");
const { signToken } = require("../config/jwt");
const provider = require("../lib/messageTranslate/provider");
const svc = require("../lib/messageTranslate");
const shared = require("../runtime/sharedState");

// Stub provider: Turkish words around the placeholders it received; records what it saw.
const seen = [];
let mode = "ok";
let delayMs = 0;
provider.__setClientForTests({
  messages: {
    create: async (req) => {
      const payload = JSON.parse(req.messages[0].content);
      seen.push({ req, payload });
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      if (mode === "throw") throw Object.assign(new Error("boom"), { status: 500 });
      const tokens = payload.message.match(/⟦\d+⟧/g) || [];
      let translation = `ÇEVİRİ ${tokens.join(" ")}`.trim();
      if (mode === "drop") translation = "ÇEVİRİ";
      return { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ source_language: "ru", translation }) }] };
    },
  },
});

(async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/translate", require("../routes/translate"));
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const as = (uid, name, sid) => ({ "Content-Type": "application/json", Authorization: `Bearer ${signToken({ id: uid, username: name, sid })}` });
  const post = async (who, body) => {
    const [uid, name, sid] = who;
    const res = await fetch(`${base}/api/translate/message`, { method: "POST", headers: as(uid, name, sid), body: JSON.stringify({ target: "tr", ...body }) });
    return { status: res.status, body: await res.json() };
  };
  const alice = [A, "alice", "s-a"], bora = [B, "bora", "s-b"], ceren = [C, "ceren", "s-c"];
  try {
    // status: enabled with a provider
    const st = await (await fetch(`${base}/api/translate/status`, { headers: as(A, "alice", "s-a") })).json();
    assert.equal(st.enabled, true);

    // DM from an accepted friend: translated, placeholders back, only text + language went out.
    seen.length = 0;
    const dm = await post(alice, { kind: "dm", peerId: B, messageId: id(101) });
    assert.equal(dm.status, 200, JSON.stringify(dm.body));
    assert.equal(dm.body.text, "ÇEVİRİ");
    assert.equal(dm.body.target, "tr");
    assert.equal(seen.length, 1);
    const sent = JSON.stringify(seen[0].req);
    for (const leak of [A, B, id(101), "alice", "bora"]) assert.ok(!sent.includes(leak), `request carries ${leak}`);
    assert.equal(seen[0].req.model, "claude-haiku-5-5");
    assert.equal(seen[0].req.output_config?.effort, undefined, "no effort setting");

    // Group message with mentions / channel / link: tokens restored exactly.
    seen.length = 0;
    const g = await post(alice, { kind: "group", groupId: G, messageId: id(201) });
    assert.equal(g.status, 200, JSON.stringify(g.body));
    assert.ok(g.body.text.includes("<@00000000-0000-4000-8000-000000000001>"));
    assert.ok(g.body.text.includes("<#chan>"));
    assert.ok(g.body.text.includes("descall.com/servers/join/k7Pq"));
    assert.equal(g.body.source, "ru");
    assert.ok(!seen[0].payload.message.includes("00000000-0000-4000-8000-000000000001"), "mention id never sent");

    // Shared cache: another reader of the same message = no provider call (memory only, no table yet).
    seen.length = 0;
    const again = await post(bora, { kind: "group", groupId: G, messageId: id(201) });
    assert.equal(again.status, 422, "bora wrote it: own messages are never translated");
    const g2 = await post(alice, { kind: "group", groupId: G, messageId: id(201) });
    assert.equal(g2.status, 200);
    assert.equal(seen.length, 0, "cache hit is free");

    // Single flight: concurrent readers of an uncached message = one provider call.
    seen.length = 0;
    delayMs = 50;
    const [r1, r2, r3] = await Promise.all([
      post(alice, { kind: "server", serverId: S, channelId: CH, messageId: id(301) }),
      post(bora, { kind: "server", serverId: S, channelId: CH, messageId: id(301) }),
      post(bora, { kind: "server", serverId: S, channelId: CH, messageId: id(301) }),
    ]);
    delayMs = 0;
    assert.deepEqual([r1.status, r2.status, r3.status], [200, 200, 200]);
    assert.equal(seen.length, 1, "one provider call for three readers");

    // Access: not a friend, own message, voice note, hidden channel, another server's message.
    assert.equal((await post(alice, { kind: "dm", peerId: C, messageId: id(104) })).status, 404, "not a friend");
    assert.equal((await post(ceren, { kind: "dm", peerId: B, messageId: id(104) })).status, 404, "ceren-bora not friends");
    assert.equal((await post(alice, { kind: "dm", peerId: B, messageId: id(102) })).status, 422, "own message");
    assert.equal((await post(alice, { kind: "dm", peerId: B, messageId: id(103) })).status, 422, "voice note");
    assert.equal((await post(alice, { kind: "server", serverId: S, channelId: SECRET, messageId: id(302) })).status, 404, "hidden channel");
    assert.equal((await post(alice, { kind: "server", serverId: S, channelId: CH, messageId: id(303) })).status, 404, "message of another server through own channel");
    assert.equal((await post(alice, { kind: "server", serverId: S2, channelId: CH2, messageId: id(303) })).status, 404, "not a member of that server");
    assert.equal((await post(ceren, { kind: "group", groupId: G, messageId: id(201) })).status, 403, "not in the group");
    assert.equal((await post(alice, { kind: "nope", messageId: id(201) })).status, 400);

    // Edit: new content hash = a fresh translation, the old one is never served.
    seen.length = 0;
    fake._tables.dm_messages.rows.find((r) => r.id === id(101)).content = "Kann mir jemand helfen? Jetzt geht es wieder.";
    const edited = await post(alice, { kind: "dm", peerId: B, messageId: id(101) });
    assert.equal(edited.status, 200);
    assert.equal(seen.length, 1, "edited message translated again");

    // A translation that loses a token is rejected (never a wrong mention).
    mode = "drop";
    fake._tables.group_messages.rows[0].content = `${RU} ещё раз`;
    const dropped = await post(alice, { kind: "group", groupId: G, messageId: id(201) });
    assert.equal(dropped.status, 502);
    assert.equal(dropped.body.code, "TRANSLATE_FAILED");
    mode = "ok";

    // With the table: a row is written and a fresh process reads it instead of the provider.
    fake._tables.message_translations = { rows: [] };
    svc.__resetForTests();
    seen.length = 0;
    const t1 = await post(alice, { kind: "server", serverId: S, channelId: CH, messageId: id(301) });
    assert.equal(t1.status, 200);
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(fake._tables.message_translations.rows.length, 1);
    const row = fake._tables.message_translations.rows[0];
    assert.equal(row.kind, "server");
    assert.equal(row.target_lang, "tr");
    assert.equal(row.content_hash.length, 64);
    svc.__loader.clear();
    const t2 = await post(bora, { kind: "server", serverId: S, channelId: CH, messageId: id(301) });
    assert.equal(t2.status, 200);
    assert.equal(seen.length, 1, "second read came from the table");

    // Limits: 30 provider calls a minute per user, then 429 with retryAfter.
    svc.__resetForTests();
    fake._tables.message_translations = { rows: [] };
    const extra = [];
    for (let i = 0; i < 31; i += 1) {
      const mid = id(500 + i);
      fake._tables.dm_messages.rows.push({ id: mid, from_user_id: B, to_user_id: A, content: `Nachricht Nummer ${i} bitte übersetzen`, created_at: "2026-12-02T10:00:00Z" });
      extra.push(mid);
    }
    let last = null;
    for (const mid of extra) last = await post(alice, { kind: "dm", peerId: B, messageId: mid });
    assert.equal(last.status, 429);
    assert.equal(last.body.code, "TRANSLATE_RATE_LIMITED");
    assert.ok(last.body.retryAfter > 0);
    const hit = await post(alice, { kind: "dm", peerId: B, messageId: extra[0] });
    assert.equal(hit.status, 200, "cache hits do not count against the limit");

    // Provider breaker: three failures in a row = instant refusals for a while.
    svc.__resetForTests();
    mode = "throw";
    for (let i = 0; i < 3; i += 1) {
      fake._tables.dm_messages.rows.find((r) => r.id === extra[i]).content += " x";
      assert.equal((await post(alice, { kind: "dm", peerId: B, messageId: extra[i] })).status, 502);
    }
    seen.length = 0;
    fake._tables.dm_messages.rows.find((r) => r.id === extra[3]).content += " y";
    const open = await post(alice, { kind: "dm", peerId: B, messageId: extra[3] });
    assert.equal(open.status, 503);
    assert.equal(seen.length, 0, "breaker open: provider not called");
    mode = "ok";

    // Kill switch: off = 503 TRANSLATE_OFF and status says disabled.
    svc.__resetForTests();
    shared.systemConfig.translateEnabled = false;
    const off = await post(alice, { kind: "dm", peerId: B, messageId: extra[5] });
    assert.equal(off.status, 503);
    assert.equal(off.body.code, "TRANSLATE_OFF");
    assert.equal((await (await fetch(`${base}/api/translate/status`, { headers: as(A, "alice", "s-a") })).json()).enabled, false);
    shared.systemConfig.translateEnabled = true;

    // No provider key: disabled.
    provider.__setClientForTests(null);
    assert.equal((await post(alice, { kind: "dm", peerId: B, messageId: extra[6] })).body.code, "TRANSLATE_OFF");

    console.log("messageTranslate.integration: ok");
  } finally {
    server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
