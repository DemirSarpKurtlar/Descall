"use strict";

/**
 * "Deneyimini kişiselleştir" (routes/interestServers.js under /api/onboarding/personalize) over
 * real HTTP with an in-memory database: not ready before the migration, the flow opens by itself
 * only for a new account that never answered, suggestions with reasons, the age rule for the
 * Tanışma server (under 18 or no birth date = never listed, never joined), joins limited to the
 * person's own list through joinServerForUser, and "Sil" clearing the answers.
 */

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
process.env.NODE_ENV = "test";

const assert = require("node:assert/strict");
const http = require("http");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const D = 86400000;
const now = Date.now();
const iso = (ms) => new Date(ms).toISOString();
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ME = U(1); // new account, adult
const TEEN = U(2); // new account, 16
const NOBD = U(3); // new account, no birth date
const OLD = U(4); // old account, adult
const OLD2 = U(5); // old account: "Başla" on the invite card
const OLD3 = U(6); // old account, invite columns not migrated yet
const ADMIN = U(9);
const COMM = U(100);
const S = { help: U(101), meet: U(102), shooter: U(103), minecraft: U(104), music: U(105), code: U(106), anime: U(107), study: U(108), mobile: U(109) };
const birth = (years) => new Date(now - years * 365.25 * D).toISOString().slice(0, 10);

const user = (id, username, extra = {}) => ({ id, username, active_sessions: [{ id: `s-${id}` }], created_at: iso(now - 2 * 3600_000), ...extra });
const servers = [{ id: COMM, name: "Descall Topluluk", owner_id: ADMIN, description: "Herkesin sunucusu" }];
const catalogRows = [];
const channels = [];
let order = 10;
let ch = 500;
for (const [key, id] of Object.entries(S)) {
  servers.push({ id, name: `Descall ${key}`, owner_id: ADMIN, description: `${key} sunucusu` });
  catalogRows.push({ key, server_id: id, tags: [], sort_order: order, wave: 1, active: true, min_age: key === "meet" ? 18 : null });
  channels.push({ id: U(ch++), server_id: id, name: "genel", type: "text", position: 0 });
  channels.push({ id: U(ch++), server_id: id, name: "Sohbet", type: "voice", position: 1 });
  order += 10;
}
const seed = () => ({
  users: [
    user(ME, "ece", { birth_date: birth(22) }),
    user(TEEN, "genc", { birth_date: birth(16) }),
    user(NOBD, "bilinmez", { birth_date: null }),
    user(OLD, "eski", { birth_date: birth(30), created_at: iso(now - 40 * D) }),
    user(OLD2, "eski2", { birth_date: birth(30), created_at: iso(now - 60 * D) }),
    user(OLD3, "eski3", { birth_date: birth(30), created_at: iso(now - 90 * D) }),
    user(ADMIN, "admin", { created_at: iso(now - 400 * D) }),
  ],
  servers: servers.map((s) => ({ ...s })),
  server_channels: channels.map((c) => ({ ...c })),
  server_members: [{ server_id: COMM, user_id: ME, joined_at: iso(now) }],
  interest_servers: catalogRows.map((r) => ({ ...r })),
  user_interest_answers: [],
  onboarding_settings: [{ id: "default", enabled: true, community_server_id: COMM, auto_join: true }],
  analytics_events: [],
});

const fake = createFakeSupabase(seed(), { uniqueKeys: { user_interest_answers: ["user_id"] } });
const unmigrated = createFakeSupabase(seed(), { missingTables: ["interest_servers", "user_interest_answers"] });
fake.rpc = async () => ({ data: 0, error: null });
unmigrated.rpc = fake.rpc;
const supabasePath = require.resolve("../db/supabase");
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: unmigrated };
const useDb = (db) => {
  require.cache[supabasePath].exports = db;
};

const joins = [];
let rateBlocked = false;
const serversPath = require.resolve("../routes/servers");
require.cache[serversPath] = {
  id: serversPath,
  filename: serversPath,
  loaded: true,
  exports: {
    joinServerForUser: async (_req, serverId, userId, opts) => {
      joins.push({ serverId, userId, via: opts?.via });
      fake._tables.server_members.rows.push({ server_id: serverId, user_id: userId, joined_at: iso(Date.now()) });
      return { ok: true };
    },
    joinRateStamp: () => (rateBlocked ? { ok: false, retryAfterSec: 30 } : { ok: true }),
  },
};

const express = require("express");
const { signToken } = require("../config/jwt");
const router = require("../routes/onboarding");

async function main() {
  const app = express();
  app.use(express.json());
  app.set("io", { to: () => ({ emit() {} }), sockets: { adapter: { rooms: new Map() } } });
  app.use("/api/onboarding", router);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}/api/onboarding/personalize`;
  const call = async (method, path, { body, as = [ME, "ece"] } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json", ...(as ? { Authorization: `Bearer ${signToken({ id: as[0], username: as[1], sid: `s-${as[0]}` })}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : {} };
  };
  const keysOn = (s) => s.items.filter((i) => i.on).map((i) => i.key);
  const keysAll = (s) => s.items.map((i) => i.key);
  const answers = { purposes: ["games", "people"], games: ["cs2", "apex"], topics: ["music"], help: true };

  try {
    let r = await call("GET", "/", { as: null });
    assert.equal(r.status, 401);

    // ---- before the migration: closed, writes 503
    r = await call("GET", "/");
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { ready: false, status: "off", auto: false });
    r = await call("PUT", "/", { body: { answers } });
    assert.equal(r.status, 503);
    assert.equal(r.body.code, "not_ready");
    r = await call("POST", "/join", { body: { serverIds: [S.shooter] } });
    assert.equal(r.status, 503);

    useDb(fake);

    // ---- new account: pending, opens by itself, questions without suggestions
    r = await call("GET", "/?suggestions=0");
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.ready, true);
    assert.equal(r.body.status, "pending");
    assert.equal(r.body.auto, true);
    assert.equal(r.body.suggestions, null);
    assert.ok(Array.isArray(r.body.questions.games) && r.body.questions.games.length > 10);
    assert.ok(!/val[o]rant|league of leg[e]nds|riot/i.test(JSON.stringify(r.body.questions)));
    assert.ok(r.body.servers.some((x) => x.key === "help" && x.text.includes("genel")));
    assert.ok(r.body.servers.some((x) => x.key === "meet"), "adult sees Tanışma");
    assert.equal(r.body.community.name, "Descall Topluluk");

    assert.equal(r.body.autoKind, "new");

    // old account that never saw it (owner ask 17 Dec 2026): opens once, as "legacy"
    process.env.PERSONALIZE_LEGACY = "off";
    r = await call("GET", "/?suggestions=0", { as: [OLD, "eski"] });
    assert.equal(r.body.status, "pending");
    assert.equal(r.body.auto, false, "PERSONALIZE_LEGACY=off keeps old accounts out");
    r = await call("POST", "/claim", { as: [OLD, "eski"] });
    assert.equal(r.body.claimed, false, "nothing to claim while switched off");
    delete process.env.PERSONALIZE_LEGACY;
    r = await call("GET", "/?suggestions=0", { as: [OLD, "eski"] });
    assert.equal(r.body.status, "pending");
    assert.equal(r.body.auto, true);
    assert.equal(r.body.autoKind, "legacy");
    // first device claims it, a second device (or tab) does not
    r = await call("POST", "/claim", { as: [OLD, "eski"] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual([r.body.claimed, r.body.autoKind], [true, "legacy"]);
    r = await call("POST", "/claim", { as: [OLD, "eski"] });
    assert.equal(r.body.claimed, false);
    r = await call("GET", "/?suggestions=0", { as: [OLD, "eski"] });
    assert.deepEqual([r.body.status, r.body.auto], ["skipped", false], "claimed = never opens by itself again");
    assert.equal(fake._tables.analytics_events.rows.filter((e) => e.user_id === OLD && e.event === "personalize_shown").length, 1);

    // ---- the invite card (owner pick draft D, 18 Dec 2026): older accounts see it first;
    //      "Şimdi değil" brings it back once after 7 days, then never
    const oldRow = () => fake._tables.user_interest_answers.rows.find((x) => x.user_id === OLD);
    assert.equal(oldRow().invite_count, 1, "first showing counted");
    const in7 = Date.parse(oldRow().invite_next_at) - Date.now();
    assert.ok(in7 > 6.9 * D && in7 <= 7 * D, `comes back in 7 days (${in7})`);
    assert.ok(r.body.inviteNextAt, "GET tells the app when to ask again");
    r = await call("POST", "/invite", { body: { action: "later" }, as: [OLD, "eski"] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(Date.parse(r.body.nextAt) > Date.now() + 6.9 * D, "Şimdi değil: once more in 7 days");
    r = await call("POST", "/invite", { body: { action: "nope" }, as: [OLD, "eski"] });
    assert.equal(r.status, 400);
    r = await call("POST", "/claim", { as: [OLD, "eski"] });
    assert.equal(r.body.claimed, false, "not before the 7 days");
    // 7 days later
    oldRow().invite_next_at = iso(Date.now() - 60_000);
    r = await call("GET", "/?suggestions=0", { as: [OLD, "eski"] });
    assert.deepEqual([r.body.auto, r.body.autoKind, r.body.invite, r.body.status], [true, "legacy", true, "skipped"], JSON.stringify(r.body));
    r = await call("POST", "/claim", { as: [OLD, "eski"] });
    assert.deepEqual([r.body.claimed, r.body.invite, r.body.nextAt], [true, true, null], `second and last showing: ${JSON.stringify(r)}`);
    r = await call("POST", "/claim", { as: [OLD, "eski"] });
    assert.equal(r.body.claimed, false, "a second device does not show it again");
    assert.equal(oldRow().invite_count, 2);
    r = await call("POST", "/invite", { body: { action: "later" }, as: [OLD, "eski"] });
    assert.equal(r.body.nextAt, null, "after the second showing: never again");
    r = await call("GET", "/?suggestions=0", { as: [OLD, "eski"] });
    assert.deepEqual([r.body.auto, r.body.inviteNextAt], [false, null]);
    assert.equal(fake._tables.analytics_events.rows.filter((e) => e.user_id === OLD && e.event === "personalize_shown").length, 2, "shown twice in all");
    assert.equal(fake._tables.analytics_events.rows.filter((e) => e.user_id === OLD && e.event === "personalize_invite").length, 2);
    // "Başla": never by itself again (the flow saves done / skipped as usual)
    r = await call("POST", "/claim", { as: [OLD2, "eski2"] });
    assert.deepEqual([r.body.claimed, r.body.invite], [true, true]);
    r = await call("POST", "/invite", { body: { action: "start" }, as: [OLD2, "eski2"] });
    assert.equal(r.body.nextAt, null);
    const old2 = fake._tables.user_interest_answers.rows.find((x) => x.user_id === OLD2);
    assert.equal(old2.invite_next_at, null, "Başla clears the second showing");
    r = await call("GET", "/?suggestions=0", { as: [OLD2, "eski2"] });
    assert.deepEqual([r.body.auto, r.body.inviteNextAt], [false, null]);
    // Before migration 20261218p (no invite columns): still once, "Şimdi değil" = never again
    {
      const noCols = createFakeSupabase(seed(), { uniqueKeys: { user_interest_answers: ["user_id"] }, missingColumns: { user_interest_answers: ["invite_count", "invite_next_at"] } });
      noCols.rpc = fake.rpc;
      useDb(noCols);
      r = await call("GET", "/?suggestions=0", { as: [OLD3, "eski3"] });
      assert.deepEqual([r.status, r.body.ready, r.body.auto, r.body.autoKind], [200, true, true, "legacy"], JSON.stringify(r.body));
      r = await call("POST", "/claim", { as: [OLD3, "eski3"] });
      assert.deepEqual([r.status, r.body.claimed, r.body.nextAt], [200, true, null], JSON.stringify(r.body));
      r = await call("POST", "/claim", { as: [OLD3, "eski3"] });
      assert.equal(r.body.claimed, false);
      r = await call("POST", "/invite", { body: { action: "later" }, as: [OLD3, "eski3"] });
      assert.deepEqual([r.status, r.body.nextAt], [200, null]);
      r = await call("GET", "/?suggestions=0", { as: [OLD3, "eski3"] });
      assert.deepEqual([r.body.status, r.body.auto, r.body.inviteNextAt], ["skipped", false, null]);
      useDb(fake);
    }
    // answering after the claim still saves as done
    r = await call("PUT", "/", { body: { answers: { purposes: ["friends"], help: false }, step: "help" }, as: [OLD, "eski"] });
    assert.equal(r.body.status, "done");

    // ---- answers -> suggestions with reasons
    r = await call("PUT", "/", { body: { answers, step: "help" } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.status, "done");
    const sug = r.body.suggestions;
    assert.equal(sug.items[0].key, "community");
    assert.equal(sug.items[0].locked, true);
    assert.equal(sug.items[0].joined, true);
    const on = keysOn(sug);
    for (const k of ["shooter", "meet", "music", "help"]) assert.ok(on.includes(k), `${k} on: ${on}`);
    const shooter = sug.items.find((i) => i.key === "shooter");
    assert.equal(shooter.reason.kind, "games");
    assert.deepEqual(shooter.reason.games, ["cs2", "apex"]);
    assert.equal(shooter.official, true);
    assert.ok(shooter.text.some((c) => c.name === "genel"));
    assert.ok(!JSON.stringify(sug).includes("owner"), "no owner ids in cards");
    const row = fake._tables.user_interest_answers.rows.find((x) => x.user_id === ME);
    assert.deepEqual(row.answers.games, ["cs2", "apex"]);
    assert.equal(row.status, "done");

    // GET after answering: done, not auto any more
    r = await call("GET", "/");
    assert.equal(r.body.status, "done");
    assert.equal(r.body.auto, false);
    assert.deepEqual(keysOn(r.body.suggestions), on);

    // ---- join: only ids of the own list; community and unknown ids are dropped
    r = await call("POST", "/join", { body: { serverIds: [S.shooter, S.music, COMM, U(999), S.study] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.joined.sort(), [S.shooter, S.music, S.study].filter((id) => keysAll(sug).includes(Object.keys(S).find((k) => S[k] === id))).sort());
    assert.ok(joins.every((j) => j.via === "interest_servers" && j.userId === ME));
    assert.ok(!joins.some((j) => j.serverId === COMM || j.serverId === U(999)));
    assert.ok(fake._tables.user_interest_answers.rows.find((x) => x.user_id === ME).joined_at);
    // already joined ones are marked joined on the next read
    r = await call("GET", "/");
    assert.equal(r.body.suggestions.items.find((i) => i.key === "shooter").joined, true);

    // ---- age rule: 16 and unknown birth date never see or join Tanışma
    for (const who of [[TEEN, "genc"], [NOBD, "bilinmez"]]) {
      r = await call("GET", "/?suggestions=0", { as: who });
      assert.ok(!r.body.servers.some((x) => x.key === "meet"), `${who[1]}: no meet in names`);
      r = await call("PUT", "/", { body: { answers: { purposes: ["people"], topics: ["chat"] } }, as: who });
      assert.equal(r.status, 200);
      assert.ok(!keysAll(r.body.suggestions).includes("meet"), `${who[1]}: no meet`);
      joins.length = 0;
      r = await call("POST", "/join", { body: { serverIds: [S.meet] }, as: who });
      assert.equal(r.status, 200);
      assert.deepEqual(r.body.joined, []);
      assert.equal(joins.length, 0);
    }

    // ---- skip: stored as skipped, never auto again
    r = await call("PUT", "/", { body: { answers: {}, skip: true, step: "purposes" }, as: [NOBD, "bilinmez"] });
    assert.equal(r.body.status, "skipped");
    r = await call("GET", "/?suggestions=0", { as: [NOBD, "bilinmez"] });
    assert.equal(r.body.status, "skipped");
    assert.equal(r.body.auto, false);

    // ---- join rate budget of routes/servers.js
    rateBlocked = true;
    r = await call("PUT", "/", { body: { answers: { purposes: ["games"], games: ["minecraft"] } }, as: [OLD, "eski"] });
    r = await call("POST", "/join", { body: { serverIds: [S.minecraft] }, as: [OLD, "eski"] });
    assert.equal(r.status, 429);
    assert.deepEqual(r.body.joined, []);
    rateBlocked = false;

    // ---- delete: cleared, empty answers
    r = await call("DELETE", "/");
    assert.equal(r.status, 200);
    assert.equal(r.body.status, "cleared");
    const cleared = fake._tables.user_interest_answers.rows.find((x) => x.user_id === ME);
    assert.equal(cleared.status, "cleared");
    assert.deepEqual(cleared.answers, {});
    r = await call("GET", "/");
    assert.equal(r.body.status, "cleared");
    assert.equal(r.body.auto, false);

    console.log("interestServers integration: ok");
  } finally {
    server.close();
  }
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  }
);
