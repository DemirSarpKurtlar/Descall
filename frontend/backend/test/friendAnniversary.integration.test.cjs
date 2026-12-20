"use strict";

/**
 * Arkadaşlık yıl dönümü (routes/friendAnniversary.js under /api/friend-anniversary) over real HTTP
 * with an in-memory database: auth, before the migration (defaults, PUT 503), today's list
 * (1 year, 1 month, "Hangi günler", cards off), the card for the two friends only (stranger,
 * self, bad id, blocked = 404), counted stats (both ways, re-friended pair from zero, call cap,
 * streak, shared servers without temporary seats), the first message (deleted = never shown,
 * the next one instead), both-sides switches (stats, first message, profile line), Kutla state,
 * and the morning sweep (one notice per pair per year, settings / mute / block respected).
 */

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
process.env.NODE_ENV = "test";

const assert = require("node:assert/strict");
const http = require("http");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ALI = U(1);
const BORA = U(2); // friends since 19 Dec 2025 (1 year today)
const CEM = U(3); // friends since 19 Nov 2026 (1 month today)
const ECE = U(4); // stranger
const DENIZ = U(5); // friend, 13 Nov 2026 (no milestone)

const user = (id, username, extra = {}) => ({ id, username, display_name: username[0].toUpperCase() + username.slice(1), avatar_url: null, active_sessions: [{ id: `s-${id}` }], blocked_users: [], language: "tr", ...extra });
const msg = (id, from, to, at, content, extra = {}) => ({ id, from_user_id: from, to_user_id: to, created_at: at, content, media_type: null, media_url: null, ...extra });

const seed = () => ({
  users: [user(ALI, "ali"), user(BORA, "bora", { language: "en" }), user(CEM, "cem"), user(ECE, "ece"), user(DENIZ, "deniz")],
  friendships: [
    // 18 Dec 2025 21:30 UTC = 19 Dec 2025 00:30 Istanbul.
    { id: "f1", user_id: ALI, friend_id: BORA, status: "accepted", created_at: "2025-12-18T21:30:00.000Z" },
    { id: "f2", user_id: CEM, friend_id: ALI, status: "accepted", created_at: "2026-11-19T09:00:00.000Z" },
    { id: "f3", user_id: ALI, friend_id: DENIZ, status: "accepted", created_at: "2026-11-13T09:00:00.000Z" },
    { id: "f4", user_id: ECE, friend_id: ALI, status: "pending", created_at: "2025-12-19T09:00:00.000Z" },
  ],
  dm_messages: [
    // From before this friendship (an earlier one): never counted, never "first".
    msg("m0", ALI, BORA, "2025-06-01T10:00:00.000Z", "eski arkadaslik"),
    msg("m1", BORA, ALI, "2025-12-19T18:14:00.000Z", "Selam, sunucudaki gun batimi fotografi senin miydi?"),
    msg("m2", ALI, BORA, "2025-12-19T18:20:00.000Z", "Evet benim"),
    msg("m3", ALI, BORA, "2026-05-02T10:00:00.000Z", "", { media_type: "image", media_url: "https://x/y.png" }),
    msg("m4", BORA, ALI, "2026-12-18T20:12:00.000Z", "Iyi geceler"),
    msg("m9", CEM, ALI, "2026-11-20T10:00:00.000Z", "merhaba cem"),
  ],
  dm_calls: [
    { id: "c1", caller_id: ALI, callee_id: BORA, duration_seconds: 7200, created_at: "2026-01-10T20:00:00.000Z" },
    { id: "c2", caller_id: BORA, callee_id: ALI, duration_seconds: 99 * 3600, created_at: "2026-02-10T20:00:00.000Z" },
    { id: "c3", caller_id: BORA, callee_id: ALI, duration_seconds: 3600, created_at: "2025-01-10T20:00:00.000Z" },
    { id: "c4", caller_id: ALI, callee_id: CEM, duration_seconds: 600, created_at: "2026-12-01T20:00:00.000Z" },
  ],
  shared_streaks: [{ user_a: ALI, user_b: BORA, count: 4, best: 31 }],
  server_members: [
    { server_id: "s1", user_id: ALI, temporary: false },
    { server_id: "s1", user_id: BORA, temporary: false },
    { server_id: "s2", user_id: ALI, temporary: false },
    { server_id: "s2", user_id: BORA, temporary: true },
    { server_id: "s3", user_id: ALI, temporary: false },
    { server_id: "s3", user_id: BORA, temporary: false },
  ],
  friend_anniversary_settings: [],
  friend_anniversary_notices: [],
});

const fake = createFakeSupabase(seed(), { uniqueKeys: { friend_anniversary_notices: ["user_a", "user_b", "key"], friend_anniversary_settings: ["user_id"] } });
const unmigrated = createFakeSupabase(seed(), { missingTables: ["friend_anniversary_settings", "friend_anniversary_notices"] });
let current = unmigrated;
const supabasePath = require.resolve("../db/supabase");
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const express = require("express");
const { signToken } = require("../config/jwt");
const anniv = require("../lib/friendAnniversary");
const notify = require("../lib/friendAnniversary/notify");
const M = require("../lib/friendAnniversary/model");

// 10:00 Istanbul, 19 Dec 2026.
let clock = Date.parse("2026-12-19T07:00:00Z");
const blocked = new Set();
const configure = () =>
  anniv.configure({ db: () => current, now: () => clock, isBlocked: async (a, b) => blocked.has(`${a}|${b}`) || blocked.has(`${b}|${a}`), log: { warn() {}, error() {} } });

const emitted = [];
const pushes = [];
const muted = new Set();
notify.configure({
  db: () => current,
  now: () => clock,
  emit: (to, ev, payload) => emitted.push({ to, ev, payload }),
  push: async (ids, p) => pushes.push({ ids, p }),
  isMuted: async (a, b) => muted.has(`${a}|${b}`),
  level: async () => "all",
  isBlocked: async (a, b) => blocked.has(`${a}|${b}`) || blocked.has(`${b}|${a}`),
  log: { warn() {} },
});

const tok = (id, name) => `Bearer ${signToken({ id, username: name, sid: `s-${id}` })}`;
const AS = { ali: [ALI, "ali"], bora: [BORA, "bora"], cem: [CEM, "cem"], ece: [ECE, "ece"] };

async function main() {
  configure();
  const app = express();
  app.use(express.json());
  app.use("/api/friend-anniversary", require("../routes/friendAnniversary"));
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}/api/friend-anniversary`;
  const call = async (method, path, { body, as = AS.ali } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json", ...(as ? { Authorization: tok(as[0], as[1]) } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : {} };
  };

  try {
    let r = await call("GET", "/today", { as: null });
    assert.equal(r.status, 401);

    // ---- before the migration: defaults, writes 503, the card still works
    r = await call("GET", "/settings");
    assert.equal(r.status, 200);
    assert.equal(r.body.ready, false);
    assert.equal(r.body.which, "month");
    r = await call("PUT", "/settings", { body: { notify: false } });
    assert.equal(r.status, 503);
    assert.equal(r.body.code, "not_ready");
    r = await call("GET", "/today");
    assert.equal(r.status, 200);
    assert.equal(r.body.day, "2026-12-19");
    assert.deepEqual(r.body.items.map((x) => [x.peerId, x.key]).sort(), [[BORA, "y1"], [CEM, "m1"]].sort());
    let sw = await notify.sweep({ now: clock });
    assert.equal(sw.ready, false, "no notice can be claimed before the migration");
    assert.equal(emitted.length, 0);

    // ---- migrated
    current = fake;
    configure();

    r = await call("GET", "/today");
    assert.deepEqual(r.body.items.map((x) => x.key).sort(), ["m1", "y1"]);
    assert.equal(r.body.ready, true);
    r = await call("GET", "/today", { as: AS.ece });
    assert.deepEqual(r.body.items, [], "a pending request is no friendship");

    // ---- the card, Ali -> Bora
    r = await call("GET", `/${BORA}`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.since, "2025-12-19");
    assert.deepEqual(r.body.elapsed, { years: 1, months: 0, total: 12 });
    assert.deepEqual(r.body.next, { kind: "year", n: 2, key: "y2" });
    assert.equal(r.body.profileLine, true);
    const card = r.body.today;
    assert.equal(card.key, "y1");
    assert.deepEqual(card.stats, { messages: 4, voiceSeconds: 7200 + 12 * 3600, longestStreak: 31, sharedServers: 2 });
    assert.equal(card.first.id, "m1");
    assert.equal(card.first.fromId, BORA);
    assert.equal(card.first.text, "Selam, sunucudaki gun batimi fotografi senin miydi?");
    assert.equal(card.celebrated, false);
    // Same numbers from the other side.
    r = await call("GET", `/${ALI}`, { as: AS.bora });
    assert.deepEqual(r.body.today.stats, card.stats);

    // ---- only the two friends
    assert.equal((await call("GET", `/${BORA}`, { as: AS.ece })).status, 404);
    assert.equal((await call("GET", `/${ECE}`)).status, 404);
    assert.equal((await call("GET", `/${ALI}`)).status, 404, "self");
    assert.equal((await call("GET", "/not-a-uuid")).status, 404);
    blocked.add(`${BORA}|${ALI}`);
    assert.equal((await call("GET", `/${BORA}?fresh=1`)).status, 404, "a block either way hides it");
    blocked.clear();

    // ---- a friend without a milestone today: the line, no card
    r = await call("GET", `/${DENIZ}`);
    assert.equal(r.body.today, null);
    assert.equal(r.body.since, "2026-11-13");
    assert.deepEqual(r.body.next, { kind: "month", n: 6, key: "m6" });

    // ---- the first message was deleted (hard delete): the next one, fresh
    fake._tables.dm_messages.rows.splice(fake._tables.dm_messages.rows.findIndex((m) => m.id === "m1"), 1);
    r = await call("GET", `/${BORA}?fresh=1`);
    assert.equal(r.body.today.first.id, "m2");

    // ---- Kutla
    fake._tables.dm_messages.rows.push(msg("k1", ALI, BORA, "2026-12-19T07:05:00.000Z", ":ds-anniv-y1:"));
    r = await call("GET", `/${BORA}?fresh=1`);
    assert.equal(r.body.today.celebrated, true);
    r = await call("GET", `/${ALI}?fresh=1`, { as: AS.bora });
    assert.equal(r.body.today.celebrated, false, "only the one who sent it");

    // ---- settings + both-sides switches
    r = await call("PUT", "/settings", { body: { which: "week" } });
    assert.equal(r.status, 400);
    r = await call("PUT", "/settings", { body: { stats: false, profileLine: false }, as: AS.bora });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.stats, false);
    r = await call("GET", `/${BORA}`);
    assert.equal(r.body.today.stats, null);
    assert.equal(r.body.today.statsHidden, true);
    assert.ok(r.body.today.first, "the first message switch is separate");
    assert.equal(r.body.profileLine, false);
    r = await call("PUT", "/settings", { body: { firstMessage: false } });
    r = await call("GET", `/${BORA}`);
    assert.equal(r.body.today.first, null);
    assert.equal(r.body.today.firstHidden, true);

    r = await call("PUT", "/settings", { body: { which: "year" } });
    r = await call("GET", "/today");
    assert.deepEqual(r.body.items.map((x) => x.key), ["y1"], "1 ay is off with Her yıl");
    r = await call("PUT", "/settings", { body: { cards: false } });
    r = await call("GET", "/today");
    assert.deepEqual(r.body.items, []);
    r = await call("GET", `/${BORA}`);
    assert.equal(r.body.today, null, "cards off: no card in my chats");
    r = await call("PUT", "/settings", { body: { cards: true, which: "month" } });

    // ---- the morning sweep: only year milestones, once per pair
    emitted.length = 0;
    pushes.length = 0;
    sw = await notify.sweep({ now: clock });
    assert.equal(sw.claimed, 1);
    assert.deepEqual(emitted.map((e) => e.to).sort(), [ALI, BORA].sort());
    assert.ok(emitted.every((e) => e.ev === "friend:anniversary" && e.payload.key === "y1"));
    assert.equal(pushes.length, 2);
    const aliPush = pushes.find((p) => p.ids[0] === ALI).p;
    assert.equal(aliPush.deepLink, `/?dm=${BORA}`);
    assert.deepEqual(aliPush.texts("tr"), { title: "Bora ile 1 yıl", body: "Arkadaşlığınız bugün 1 yaşında. Kutlamak ister misin?" });
    assert.equal(pushes.find((p) => p.ids[0] === BORA).p.texts("en").title, "1 year with Ali");
    assert.ok(!JSON.stringify(pushes.map((p) => p.p.texts("tr"))).includes("Selam"), "never message text in a push");
    sw = await notify.sweep({ now: clock + 3600000 });
    assert.equal(sw.claimed, 0, "already sent today");

    // Settings / mute / block are respected (fresh claim table).
    fake._tables.friend_anniversary_notices.rows.length = 0;
    emitted.length = 0;
    await call("PUT", "/settings", { body: { notify: false }, as: AS.bora });
    sw = await notify.sweep({ now: clock });
    assert.deepEqual(emitted.map((e) => e.to), [ALI]);
    fake._tables.friend_anniversary_notices.rows.length = 0;
    emitted.length = 0;
    muted.add(`${ALI}|${BORA}`);
    await notify.sweep({ now: clock });
    assert.deepEqual(emitted, []);
    muted.clear();
    fake._tables.friend_anniversary_notices.rows.length = 0;
    blocked.add(`${ALI}|${BORA}`);
    await notify.sweep({ now: clock });
    assert.deepEqual(emitted, []);
    blocked.clear();

    // ---- the ticker sleeps until 09:00 and skips the database outside the window
    notify.__reset();
    clock = Date.parse("2026-12-19T03:00:00Z"); // 06:00 Istanbul
    await notify.tick(null);
    assert.equal(notify.__state().nextCheckAt, Date.parse("2026-12-19T06:00:00Z"));

    // ---- a re-friended pair starts from zero
    fake._tables.friendships.rows.find((f) => f.id === "f1").created_at = "2026-12-01T09:00:00.000Z";
    clock = Date.parse("2026-12-19T07:00:00Z");
    anniv.reset();
    r = await call("GET", `/${BORA}`);
    assert.equal(r.body.today, null);
    assert.deepEqual(r.body.elapsed, { years: 0, months: 0, total: 0 });
    assert.ok(M.parseToken(":ds-anniv-y1:"));

    console.log("friendAnniversary integration: ok");
  } finally {
    server.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
