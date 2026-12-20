"use strict";

/**
 * Yakın arkadaşlar listesi (routes/closeFriends.js under /api/close-friends, and the "close"
 * audience of routes/stories.js) over real HTTP with an in-memory database: auth, not ready
 * before the migration (and stories still work without stories.audience), list writes and their
 * refusals (bad ids, strangers, blocked, too many), privacy (every answer is the caller's own
 * list), suggestions, who sees a close story (feed, user/:id, view, react, reply, thumb, viewers,
 * story:new / story:deleted targeting, notices), list changes showing / hiding stories at once,
 * unfriend / block cleanup and the rate limit.
 */

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
process.env.NODE_ENV = "test";

const assert = require("node:assert/strict");
const http = require("http");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const pushPath = require.resolve("../lib/webPush");
require.cache[pushPath] = {
  id: pushPath,
  filename: pushPath,
  loaded: true,
  exports: new Proxy({}, { get: () => async () => ({ ok: true }) }),
};

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ALI = U(1); // owner of the list
const BORA = U(2); // friend, on the list
const CEM = U(3); // friend, not on the list
const DENIZ = U(4); // friend who blocked Ali
const ECE = U(5); // stranger
const FUNDA = U(6); // friend, wrote a lot this week

const user = (id, username, extra = {}) => ({ id, username, display_name: username[0].toUpperCase() + username.slice(1), avatar_url: null, active_sessions: [{ id: `s-${id}` }], blocked_users: [], language: "tr", ...extra });
const fr = (a, b) => ({ id: `f-${a}-${b}`, user_id: a, friend_id: b, status: "accepted" });
const T0 = Date.parse("2026-12-15T10:00:00Z");
const dm = (from, to, minutesAgo) => ({ id: `m-${from}-${to}-${minutesAgo}`, from_user_id: from, to_user_id: to, content: "x", created_at: new Date(T0 - minutesAgo * 60000).toISOString() });
const seed = () => ({
  users: [user(ALI, "ali"), user(BORA, "bora"), user(CEM, "cem"), user(DENIZ, "deniz", { blocked_users: [ALI] }), user(ECE, "ece"), user(FUNDA, "funda")],
  friendships: [fr(ALI, BORA), fr(CEM, ALI), fr(ALI, DENIZ), fr(ALI, FUNDA)],
  close_friends: [],
  stories: [],
  story_views: [],
  story_mutes: [],
  story_settings: [],
  dm_messages: [dm(ALI, FUNDA, 10), dm(FUNDA, ALI, 9), dm(ALI, FUNDA, 8), dm(ALI, CEM, 30), dm(ALI, BORA, 5), dm(ALI, CEM, 60 * 24 * 9)],
  reactions: [],
  device_push_tokens: [],
  flagged_messages: [],
  profanity_rules: [],
  media_scans: [],
});

const fake = createFakeSupabase(seed(), { uniqueKeys: { story_views: ["story_id", "viewer_id"], close_friends: ["owner_id", "friend_id"] } });
fake.rpc = async () => ({ data: null, error: null });
const unmigrated = createFakeSupabase(seed(), { missingTables: ["close_friends"], missingColumns: { stories: ["audience"] } });
const supabasePath = require.resolve("../db/supabase");
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const express = require("express");
const { signToken } = require("../config/jwt");
const stories = require("../lib/stories");
const storyStore = require("../lib/stories/store");
const storyNotify = require("../lib/stories/notify");
const closeFriends = require("../lib/closeFriends");
const cfStore = require("../lib/closeFriends/store");

const clock = T0;
const events = [];
const fakeIo = {
  to(room) {
    return { emit: (ev, payload) => events.push({ room, ev, payload }), to() { return this; } };
  },
  in(room) {
    return this.to(room);
  },
  emit() {},
  sockets: { sockets: new Map(), adapter: { rooms: { get: () => new Set(["sock"]) } } },
  of() {
    return fakeIo;
  },
};
const newNotices = [];
const configureAll = () => {
  stories.configure({ now: () => clock, io: () => fakeIo, sweepWake: () => {} });
  closeFriends.configure({ now: () => clock, io: () => fakeIo, log: { warn() {} } });
  storyNotify.configure({
    io: () => fakeIo,
    now: () => clock,
    pushNotification: (_io, userId, n) => newNotices.push({ userId, ...n }),
    push: async () => {},
    splitByPreview: async (ids) => ({ show: ids, hide: [] }),
    isDmMuted: async () => false,
    log: { warn() {} },
  });
};
configureAll();

const tok = (id, name) => `Bearer ${signToken({ id, username: name, sid: `s-${id}` })}`;
const AS = { ali: [ALI, "ali"], bora: [BORA, "bora"], cem: [CEM, "cem"], deniz: [DENIZ, "deniz"], ece: [ECE, "ece"], funda: [FUNDA, "funda"] };
const tick = () => new Promise((r) => setTimeout(r, 30));

async function main() {
  const app = express();
  app.set("io", fakeIo);
  const storiesRouter = require("../routes/stories");
  const cfRouter = require("../routes/closeFriends");
  app.use("/api/stories", storiesRouter);
  app.use("/api/close-friends", cfRouter);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const root = `http://127.0.0.1:${server.address().port}/api`;

  const call = async (method, path, { body, as = AS.ali } = {}) => {
    const res = await fetch(root + path, {
      method,
      headers: { "Content-Type": "application/json", ...(as ? { Authorization: tok(as[0], as[1]) } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : {}, headers: res.headers };
  };
  const create = async (meta, { as = AS.ali } = {}) => {
    storiesRouter.__resetLimitsForTests();
    const form = new FormData();
    form.append("meta", JSON.stringify(meta));
    const res = await fetch(`${root}/stories/`, { method: "POST", headers: { Authorization: tok(as[0], as[1]) }, body: form });
    return { status: res.status, body: await res.json() };
  };
  const rooms = (ev) => new Set(events.filter((e) => e.ev === ev).map((e) => e.room));
  const feedIds = async (as) => {
    const r = await call("GET", "/stories/feed", { as });
    const p = r.body.people.find((x) => x.user.id === ALI);
    return p ? p.stories.map((s) => s.id) : [];
  };

  try {
    // ---- auth
    let r = await call("GET", "/close-friends", { as: null });
    assert.equal(r.status, 401);
    r = await call("PUT", `/close-friends/${BORA}`, { as: null });
    assert.equal(r.status, 401);

    // ---- before the migration: ready:false, writes 503, "all" stories still work
    cfStore.__setDbForTests(unmigrated);
    storyStore.__setDbForTests(unmigrated);
    r = await call("GET", "/close-friends");
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { ready: false, max: 50, ids: [], count: 0, friendIds: [] });
    r = await call("GET", "/close-friends/manage");
    assert.equal(r.body.ready, false);
    r = await call("PUT", "/close-friends", { body: { ids: [BORA] } });
    assert.equal(r.status, 503);
    assert.equal(r.body.code, "not_ready");
    r = await call("PUT", `/close-friends/${BORA}`);
    assert.equal(r.status, 503);
    r = await create({ kind: "text", body: { text: "yakin" }, audience: "close" });
    assert.equal(r.status, 503, "a close story needs the migration");
    assert.equal(r.body.code, "not_ready");
    r = await create({ kind: "text", body: { text: "herkese" } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.story.audience, "all");
    assert.ok(!("audience" in unmigrated._tables.stories.rows[0]), "stored without the missing column");
    r = await call("GET", "/stories/feed", { as: AS.bora });
    assert.equal(r.body.people.length, 1, "stories read without stories.audience");
    cfStore.__resetForTests();
    storyStore.__resetForTests();
    configureAll();
    stories.invalidate();

    // ---- list writes and refusals
    r = await call("PUT", "/close-friends", { body: { ids: "x" } });
    assert.equal(r.status, 400);
    assert.equal(r.body.code, "bad_ids");
    r = await call("PUT", "/close-friends", { body: { ids: [BORA, ECE] } });
    assert.equal(r.status, 400);
    assert.equal(r.body.code, "not_friends", "a stranger cannot be added");
    r = await call("PUT", "/close-friends", { body: { ids: [DENIZ] } });
    assert.equal(r.body.code, "not_friends", "blocked either way cannot be added");
    r = await call("PUT", "/close-friends", { body: { ids: Array.from({ length: 51 }, (_, i) => U(100 + i)) } });
    assert.equal(r.status, 409);
    assert.equal(r.body.code, "too_many");
    assert.equal(r.body.limit, 50);
    r = await call("PUT", "/close-friends/not-a-uuid");
    assert.equal(r.body.code, "bad_id");
    r = await call("PUT", `/close-friends/${ALI}`);
    assert.equal(r.body.code, "bad_id", "not yourself");
    r = await call("PUT", `/close-friends/${ECE}`);
    assert.equal(r.body.code, "not_friends");
    assert.equal(fake._tables.close_friends.rows.length, 0, "nothing stored by a refusal");

    events.length = 0;
    r = await call("PUT", "/close-friends", { body: { ids: [BORA, BORA.toUpperCase(), ALI] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.ids, [BORA]);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.deepEqual([...rooms("close-friends:updated")], [`user:${ALI}`], "only the owner's devices sync");
    assert.ok(!events.some((e) => e.room === `user:${BORA}`), "Bora is never told he was added");

    // ---- privacy: every answer is about the caller's own list
    r = await call("GET", "/close-friends", { as: AS.bora });
    assert.deepEqual(r.body.ids, [], "Bora cannot read Ali's list");
    r = await call("GET", "/close-friends");
    assert.deepEqual(r.body.ids, [BORA]);
    assert.deepEqual(new Set(r.body.friendIds), new Set([BORA, CEM, DENIZ, FUNDA]));
    r = await call("GET", "/close-friends/manage");
    assert.equal(r.body.ready, true);
    assert.deepEqual(r.body.list.map((p) => p.username), ["bora"]);
    assert.deepEqual(r.body.friends.map((p) => [p.username, p.onList]), [["bora", true], ["cem", false], ["funda", false]], "blocked friends are left out");
    assert.deepEqual(r.body.suggestions.map((p) => [p.username, p.messages]), [["funda", 3], ["cem", 1]], "most messages this week, not on the list, older ones not counted");
    assert.ok(!JSON.stringify(r.body).includes("active_sessions"));

    // ---- a close story: only the owner and the list
    events.length = 0;
    newNotices.length = 0;
    r = await create({ kind: "text", body: { text: "yakin" }, audience: "nope" });
    assert.equal(r.status, 400);
    assert.equal(r.body.code, "bad_audience");
    r = await create({ kind: "text", body: { text: "sadece yakinlar" }, audience: "close" });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const close = r.body.story;
    assert.equal(close.audience, "close");
    assert.equal(fake._tables.stories.rows.find((x) => x.id === close.id).audience, "close");
    assert.deepEqual(rooms("story:new"), new Set([`user:${ALI}`, `user:${BORA}`]), "story:new to the owner and the list only");
    r = await create({ kind: "text", body: { text: "herkese acik" } });
    const open = r.body.story;
    assert.equal(open.audience, "all");
    await tick();
    assert.ok(!newNotices.some((n) => n.userId === CEM && JSON.stringify(n).includes(close.id)), "no notice about the close story to Cem");

    assert.deepEqual(new Set(await feedIds(AS.bora)), new Set([close.id, open.id]));
    const boraFeed = (await call("GET", "/stories/feed", { as: AS.bora })).body.people[0];
    assert.equal(boraFeed.stories.find((s) => s.id === close.id).audience, "close", "Bora sees the green ring");
    assert.deepEqual(await feedIds(AS.cem), [open.id], "Cem sees only the open story");
    assert.deepEqual(await feedIds(AS.ece), []);
    r = await call("GET", `/stories/user/${ALI}`, { as: AS.cem });
    assert.deepEqual(r.body.stories.map((s) => s.id), [open.id]);
    for (const who of [AS.cem, AS.ece, AS.deniz]) {
      r = await call("POST", `/stories/${close.id}/view`, { as: who });
      assert.equal(r.status, 404, `${who[1]} cannot view the close story`);
      r = await call("POST", `/stories/${close.id}/react`, { as: who, body: { reaction: "heart" } });
      assert.equal(r.status, 404);
      r = await call("POST", `/stories/${close.id}/reply`, { as: who, body: { text: "selam" } });
      assert.equal(r.status, 404);
      r = await call("GET", `/stories/${close.id}/thumb`, { as: who });
      assert.equal(r.status, 404);
      r = await call("GET", `/stories/${close.id}/viewers`, { as: who });
      assert.equal(r.status, 404);
    }
    r = await call("POST", `/stories/${close.id}/view`, { as: AS.bora });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    r = await call("POST", `/stories/${close.id}/react`, { as: AS.bora, body: { reaction: "fire" } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    r = await call("POST", `/stories/${open.id}/view`, { as: AS.cem });
    assert.equal(r.status, 200);

    // A user with only a close story is invisible to everyone else: 404 like no story at all.
    fake._tables.stories.rows = fake._tables.stories.rows.filter((x) => x.id !== open.id);
    stories.invalidate();
    r = await call("GET", `/stories/user/${ALI}`, { as: AS.cem });
    assert.equal(r.status, 404);
    assert.deepEqual(await feedIds(AS.cem), []);

    // ---- removing Bora hides the close story from him at once
    events.length = 0;
    r = await call("DELETE", `/close-friends/${BORA}`);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.ids, []);
    assert.equal(r.body.onList, false);
    const del = events.filter((e) => e.ev === "story:deleted");
    assert.deepEqual(del.map((e) => [e.room, e.payload.storyId]), [[`user:${BORA}`, close.id]]);
    assert.deepEqual(await feedIds(AS.bora), []);
    r = await call("POST", `/stories/${close.id}/view`, { as: AS.bora });
    assert.equal(r.status, 404);
    r = await call("DELETE", `/close-friends/${BORA}`);
    assert.equal(r.status, 200, "remove is idempotent");

    // ---- adding Cem shows it to him at once
    events.length = 0;
    r = await call("PUT", `/close-friends/${CEM}`);
    assert.equal(r.status, 200);
    assert.equal(r.body.onList, true);
    assert.deepEqual(rooms("story:new"), new Set([`user:${CEM}`]));
    assert.deepEqual(await feedIds(AS.cem), [close.id]);
    r = await call("PUT", `/close-friends/${CEM}`);
    assert.deepEqual(r.body.ids, [CEM], "add is idempotent");

    // ---- unfriend / block: the pair leaves both lists
    fake._tables.close_friends.rows.push({ owner_id: CEM, friend_id: ALI, created_at: new Date(clock).toISOString() });
    events.length = 0;
    const out = await closeFriends.onFriendshipEnded(ALI, CEM);
    assert.deepEqual(out, { aHadB: true, bHadA: true });
    assert.equal(fake._tables.close_friends.rows.length, 0);
    assert.deepEqual(rooms("close-friends:updated"), new Set([`user:${ALI}`, `user:${CEM}`]));
    stories.invalidate();
    assert.deepEqual(await feedIds(AS.cem), [], "the close story is gone for Cem");

    // ---- rate limit
    cfRouter.__resetLimitsForTests();
    let last = null;
    for (let i = 0; i < 61; i += 1) last = await call("DELETE", `/close-friends/${FUNDA}`);
    assert.equal(last.status, 429);
    cfRouter.__resetLimitsForTests();

    console.log("closeFriends.integration: all checks passed");
  } finally {
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
