"use strict";

/**
 * Story editor draft A (layers + interactive stickers) over real HTTP with an in-memory database:
 * layers are normalised and kept on every kind, older apps get a text / caption fallback, live
 * stickers are filled in by the server (Bahset only for friends who can see the story, Şu an /
 * Seri from the server), too complex bodies are refused (413), mentioned friends get a
 * story_mention notice instead of story_new, and the sticker answer routes (poll / slider /
 * question / voice): who may answer, one answer per person, totals for viewers, people for the
 * owner, and the stickers-only pause before 20261216a_story_stickers.sql.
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
const ALI = U(1); // owner
const BORA = U(2); // friend
const CEM = U(3); // friend, on Ali's hide_from list
const DENIZ = U(4); // friend who blocked Ali
const ECE = U(5); // stranger
const FUNDA = U(6); // friend

const user = (id, username, extra = {}) => ({ id, username, display_name: username[0].toUpperCase() + username.slice(1), avatar_url: null, active_sessions: [{ id: `s-${id}` }], blocked_users: [], language: "tr", ...extra });
const fr = (a, b) => ({ id: `f-${a}-${b}`, user_id: a, friend_id: b, status: "accepted" });
const seed = () => ({
  users: [user(ALI, "ali"), user(BORA, "bora", { language: "en" }), user(CEM, "cem"), user(DENIZ, "deniz", { blocked_users: [ALI] }), user(ECE, "ece"), user(FUNDA, "funda")],
  friendships: [fr(ALI, BORA), fr(CEM, ALI), fr(ALI, DENIZ), fr(ALI, FUNDA)],
  stories: [],
  story_views: [],
  story_mutes: [],
  story_settings: [{ user_id: ALI, hide_from: [CEM], replies: "friends", notify_replies: true, notify_new: false, updated_at: "2026-12-01T00:00:00Z" }, { user_id: FUNDA, hide_from: [], replies: "friends", notify_replies: true, notify_new: true, updated_at: "2026-12-01T00:00:00Z" }],
  story_sticker_responses: [],
  dm_messages: [],
  reactions: [],
  device_push_tokens: [],
  flagged_messages: [],
  profanity_rules: [],
  media_scans: [],
  shared_streaks: [],
  user_special_badges: [],
  special_badges: [],
  user_presence: [{ user_id: ALI, app_name: "Spotify", app_type: "music", display_name: "Gece - Sezen", started_at: "2026-12-15T09:00:00Z", is_manual: false }],
});

const fake = createFakeSupabase(seed(), { uniqueKeys: { story_views: ["story_id", "viewer_id"] } });
fake.rpc = async () => ({ data: null, error: null });
const noStickers = createFakeSupabase(seed(), { missingTables: ["story_sticker_responses"] });
const supabasePath = require.resolve("../db/supabase");
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const express = require("express");
const sharp = require("sharp");
const { signToken } = require("../config/jwt");
const stories = require("../lib/stories");
const storyStore = require("../lib/stories/store");
const storyNotify = require("../lib/stories/notify");
const LY = require("../lib/stories/layers");
const mediaSafety = require("../lib/mediaSafety");
const classifier = require("../lib/mediaSafety/classifier");

let clock = Date.parse("2026-12-15T10:00:00Z");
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
const inApp = [];
const notifyPushes = [];
stories.configure({ now: () => clock, io: () => fakeIo, sweepWake: () => {} });
storyNotify.configure({
  io: () => fakeIo,
  now: () => clock,
  pushNotification: (_io, userId, n) => inApp.push({ userId, ...n }),
  push: async (ids, p) => notifyPushes.push({ ids, p }),
  splitByPreview: async (ids) => ({ show: ids, hide: [] }),
  isDmMuted: async () => false,
  log: { warn() {} },
});
classifier.__setClassifierForTests(async () => ({ ok: true, categories: [{ category: "none", confidence: 0.98 }] }));
mediaSafety.__setForTests({ io: fakeIo, extractFrames: async (b) => [b], notify: () => {} });

const tok = (id, name) => `Bearer ${signToken({ id, username: name, sid: `s-${id}` })}`;
const AS = { ali: [ALI, "ali"], bora: [BORA, "bora"], cem: [CEM, "cem"], deniz: [DENIZ, "deniz"], ece: [ECE, "ece"], funda: [FUNDA, "funda"] };

async function photo(w = 900, h = 1600) {
  return sharp({ create: { width: w, height: h, channels: 3, background: { r: 40, g: 90, b: 200 } } }).png().toBuffer();
}
const tick = () => new Promise((res) => setTimeout(res, 30));

async function main() {
  const app = express();
  app.set("io", fakeIo);
  const storiesRouter = require("../routes/stories");
  app.use("/api/stories", storiesRouter);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}/api/stories`;

  const call = async (method, path, { body, as = AS.ali } = {}) => {
    storiesRouter.__resetLimitsForTests();
    const res = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json", ...(as ? { Authorization: tok(as[0], as[1]) } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : {} };
  };
  const create = async (meta, { file = null, mime = "image/png", name = "a.png", as = AS.ali } = {}) => {
    storiesRouter.__resetLimitsForTests();
    const form = new FormData();
    form.append("meta", JSON.stringify(meta));
    if (file) form.append("file", new Blob([file], { type: mime }), name);
    const res = await fetch(base + "/", { method: "POST", headers: { Authorization: tok(as[0], as[1]) }, body: form });
    return { status: res.status, body: await res.json() };
  };
  const eventsFor = (ev, room) => events.filter((e) => e.ev === ev && (!room || e.room === room));

  try {
    // ---- text story made of layers: fallback text / font for older apps, layers kept in order
    const layers = [
      { id: "t1", type: "text", text: "Oyun gecesi!", x: 0.5, y: 0.3, scale: 1.2, rotation: -8, font: "type", color: "#FFB443", bg: "solid", align: "left", size: 9 },
      { id: "p1", type: "sticker", kind: "poll", x: 0.5, y: 0.55, style: "white", question: "Geliyor musun?", options: ["Evet", "Hayır"] },
      { id: "s1", type: "sticker", kind: "slider", x: 0.5, y: 0.7, question: "Ne kadar hazırsın?", icon: "fire" },
      { id: "q1", type: "sticker", kind: "question", x: 0.5, y: 0.8, prompt: "Sor bana" },
      { id: "v1", type: "sticker", kind: "voice", x: 0.5, y: 0.9, title: "Oyun gecesi", at: "21:00" },
      { id: "c1", type: "sticker", kind: "countdown", title: "Geçmiş", endsAt: new Date(clock - 60_000).toISOString() },
      { id: "c2", type: "sticker", kind: "countdown", title: "Cuma", endsAt: new Date(clock + 2 * 86400_000).toISOString() },
      { id: "c3", type: "sticker", kind: "countdown", title: "Çok uzak", endsAt: new Date(clock + 60 * 86400_000).toISOString() },
      { id: "m1", type: "sticker", kind: "mention", userId: BORA, name: "Sahte Ad" },
      { id: "m2", type: "sticker", kind: "mention", userId: ECE, name: "Ece" },
      { id: "m3", type: "sticker", kind: "mention", userId: CEM, name: "Cem" },
      { id: "m4", type: "sticker", kind: "mention", userId: ALI, name: "Ben" },
      { id: "m5", type: "sticker", kind: "mention", userId: DENIZ, name: "Deniz" },
      { id: "m6", type: "sticker", kind: "mention", userId: BORA, name: "Bora again" },
      { id: "n1", type: "sticker", kind: "now", act: "music", title: "client title", subtitle: "" },
      { id: "d1", type: "draw", strokes: [{ brush: "neon", color: "#ff4fa3", size: 14, pts: [100, 100, 200, 260, 300, 400] }] },
      { id: "x1", type: "video", src: "https://evil.example/x.mp4" },
    ];
    inApp.length = 0;
    events.length = 0;
    let r = await create({ kind: "text", body: { text: "Oyun gecesi!", bg: "night", font: "mono", layers } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const st = r.body.story;
    assert.equal(st.body.text, "Oyun gecesi!");
    assert.equal(st.body.font, "mono");
    const ids = st.body.layers.map((l) => l.id);
    assert.deepEqual(ids, ["t1", "p1", "s1", "q1", "v1", "c2", "m1", "n1", "d1"], `kept in order, past / far countdowns, unknown types and mentions that do not qualify dropped: ${ids}`);
    const m1 = st.body.layers.find((l) => l.id === "m1");
    assert.equal(m1.name, "Bora", "mention name comes from the database");
    const n1 = st.body.layers.find((l) => l.id === "n1");
    assert.equal(n1.title, "Gece - Sezen", "now sticker title is the server's");
    assert.equal(st.body.layers.find((l) => l.id === "t1").font, "type");
    assert.equal(st.body.layers.find((l) => l.id === "d1").strokes[0].color, "#FF4FA3");
    await tick();
    const mentionNotices = inApp.filter((n) => n.type === "story_mention");
    assert.deepEqual(mentionNotices.map((n) => n.userId), [BORA], "only the mentioned friend in the audience");
    assert.equal(mentionNotices[0].title.includes("Ali"), true);
    assert.equal(mentionNotices[0].meta.storyId, st.id);
    assert.ok(notifyPushes.some((p) => p.ids.includes(BORA) && p.p.type === "story-mention"));
    assert.ok(!inApp.some((n) => n.type === "story_new" && n.userId === BORA), "a mentioned friend gets the mention, not the new-story notice");
    assert.ok(inApp.some((n) => n.type === "story_new" && n.userId === FUNDA), "others with notify_new still get the new-story notice");

    // ---- feed: Bora sees the layers; older text fields are there too
    r = await call("GET", "/feed", { as: AS.bora });
    const seen = r.body.people[0].stories.find((s) => s.id === st.id);
    assert.equal(seen.body.layers.length, 9);
    assert.equal(seen.body.text, "Oyun gecesi!");

    // ---- live stickers that are not true are refused like the card of that kind
    r = await create({ kind: "text", body: { text: "x", layers: [{ type: "sticker", kind: "streak", peerId: BORA }] } });
    assert.equal(r.status, 409);
    assert.equal(r.body.code, "streak_unavailable");
    r = await create({ kind: "text", body: { text: "x", layers: [{ type: "sticker", kind: "badge", badgeId: "seri100" }] } });
    assert.equal(r.body.code, "badge_unavailable");
    r = await create({ kind: "text", body: { layers: [{ type: "sticker", kind: "deco", icon: "star" }] } });
    assert.equal(r.status, 400);
    assert.equal(r.body.code, "bad_text", "a text story needs words somewhere");

    // ---- photo with layers + media edits: caption fallback from the first text layer
    r = await create(
      {
        kind: "photo",
        body: {
          layers: [{ id: "t1", type: "text", text: "Kadıköy", x: 0.4, y: 0.7, color: "#FFFFFF", bg: "solid", size: 7 }, { id: "k1", type: "sticker", kind: "clock", style: "dark" }],
          media: { filter: "warm", intensity: 60, adjust: { vignette: 30 }, crop: { zoom: 1.4, rot: 90, mirror: true }, fit: "fit", bg: "#141826" },
        },
      },
      { file: await photo() }
    );
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const ph = r.body.story;
    assert.equal(ph.body.layers.length, 2);
    assert.equal(ph.body.media.filter, "warm");
    assert.equal(ph.body.media.crop.rot, 90);
    assert.equal(ph.body.media.fit, "fit");
    assert.deepEqual(ph.body.caption, { text: "Kadıköy", x: 0.4, y: 0.7, scale: 1, rotation: 0, style: "label", color: "ink" }, "older apps see a caption");
    r = await create({ kind: "photo", body: { media: { filter: "normal" } } }, { file: await photo() });
    assert.equal(r.status, 201);
    assert.equal(r.body.story.body.media, undefined, "default edits are not stored");
    assert.equal(r.body.story.body.layers, undefined);

    // ---- too complex: refused before any media work
    const big = [];
    const pts = [];
    for (let i = 0; i < LY.MAX_POINTS / LY.MAX_STROKES; i += 1) pts.push(1000, 1000 - (i % 2));
    big.push({ type: "draw", strokes: Array.from({ length: LY.MAX_STROKES }, () => ({ brush: "marker", color: "#FFFFFF", size: 12, pts })) });
    for (let i = 0; i < 19; i += 1) big.push({ type: "text", text: "あ".repeat(LY.TEXT_MAX), color: "#FF4FA3", font: "neon", bg: "soft", align: "right" });
    assert.ok(LY.bytesOf({ layers: LY.normalizeLayers(big) }) > LY.BODY_MAX_BYTES, "the sample is over the limit");
    const before = fake._tables.stories.rows.length;
    r = await create({ kind: "text", body: { text: "çok", layers: big } });
    assert.equal(r.status, 413, `too complex: ${r.status} ${r.body.code}`);
    assert.equal(r.body.code, "too_complex");
    assert.equal(fake._tables.stories.rows.length, before, "no row");

    // ---- sticker answers
    events.length = 0;
    r = await call("GET", `/${st.id}/stickers`, { as: AS.bora });
    assert.equal(r.status, 200);
    assert.equal(r.body.ready, true);
    assert.equal(r.body.owner, false);
    // Stickers polish (18 Dec 2026): a countdown also reads its own reminder state.
    assert.deepEqual(Object.keys(r.body.results).sort(), ["c2", "p1", "q1", "s1", "v1"]);
    assert.deepEqual(r.body.results.c2, { kind: "countdown", mine: false });
    assert.deepEqual(r.body.features, { leave: true, remind: true });
    assert.equal(r.body.results.p1.counts, undefined, "poll totals only after your own vote");
    assert.equal(r.body.results.q1.total, undefined, "how many asked stays with the owner");

    r = await call("POST", `/${st.id}/stickers/p1`, { as: AS.bora, body: { choice: 1 } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.result, { kind: "poll", total: 1, counts: [0, 1], mine: 1 });
    assert.equal(eventsFor("story:sticker", `user:${ALI}`).length, 1, "owner told live");
    assert.ok(fake._tables.story_views.rows.some((v) => v.story_id === st.id && v.viewer_id === BORA), "answering counts as a view");
    r = await call("POST", `/${st.id}/stickers/p1`, { as: AS.bora, body: { choice: 0 } });
    assert.deepEqual(r.body.result.counts, [1, 0], "one answer per person: a new vote replaces the old");
    assert.equal(fake._tables.story_sticker_responses.rows.filter((x) => x.sticker_id === "p1").length, 1);
    r = await call("POST", `/${st.id}/stickers/p1`, { as: AS.funda, body: { choice: 1 } });
    assert.deepEqual(r.body.result, { kind: "poll", total: 2, counts: [1, 1], mine: 1 });
    r = await call("POST", `/${st.id}/stickers/p1`, { as: AS.funda, body: { choice: 2 } });
    assert.equal(r.status, 400);
    assert.equal(r.body.code, "bad_answer");

    r = await call("POST", `/${st.id}/stickers/s1`, { as: AS.bora, body: { value: 150 } });
    assert.equal(r.body.result.mine, 100, "slider clamped");
    r = await call("POST", `/${st.id}/stickers/s1`, { as: AS.funda, body: { value: 40 } });
    assert.equal(r.body.result.average, 70);
    r = await call("POST", `/${st.id}/stickers/s1`, { as: AS.funda, body: { value: "x" } });
    assert.equal(r.body.code, "bad_answer");

    r = await call("POST", `/${st.id}/stickers/q1`, { as: AS.bora, body: { text: "  En sevdiğin oyun?  " } });
    assert.equal(r.body.result.mine, "En sevdiğin oyun?");
    assert.equal(r.body.result.people, undefined, "viewers never see who else answered");
    r = await call("POST", `/${st.id}/stickers/q1`, { as: AS.funda, body: { text: "   " } });
    assert.equal(r.body.code, "bad_answer");

    r = await call("POST", `/${st.id}/stickers/v1`, { as: AS.bora, body: { join: true } });
    assert.equal(r.body.result.mine, true);
    r = await call("POST", `/${st.id}/stickers/v1`, { as: AS.funda, body: { join: "yes" } });
    assert.equal(r.body.code, "bad_answer");

    // who may answer
    r = await call("POST", `/${st.id}/stickers/p1`, { body: { choice: 0 } });
    assert.equal(r.status, 400);
    assert.equal(r.body.code, "own_story");
    for (const who of [AS.ece, AS.deniz, AS.cem]) {
      r = await call("POST", `/${st.id}/stickers/p1`, { as: who, body: { choice: 0 } });
      assert.equal(r.status, 404, `${who[1]} cannot answer`);
      r = await call("GET", `/${st.id}/stickers`, { as: who });
      assert.equal(r.status, 404, `${who[1]} cannot read results`);
    }
    r = await call("POST", `/${st.id}/stickers/m1`, { as: AS.bora, body: { choice: 0 } });
    assert.equal(r.status, 404, "a mention takes no answer");
    r = await call("POST", `/${st.id}/stickers/zz9`, { as: AS.bora, body: { choice: 0 } });
    assert.equal(r.status, 404);
    r = await call("POST", `/${st.id}/stickers/BAD!`, { as: AS.bora, body: { choice: 0 } });
    assert.equal(r.status, 404);
    r = await call("POST", `/${ph.id}/stickers/k1`, { as: AS.bora, body: {} });
    assert.equal(r.status, 404, "a clock takes no answer");

    // owner: totals and people
    r = await call("GET", `/${st.id}/stickers`);
    assert.equal(r.body.owner, true);
    const res = r.body.results;
    assert.deepEqual(res.p1.counts, [1, 1]);
    assert.equal(res.p1.people.length, 2);
    assert.deepEqual(new Set(res.p1.people.map((p) => p.user.username)), new Set(["bora", "funda"]));
    assert.ok(!JSON.stringify(res).includes("active_sessions"), "public user fields only");
    assert.equal(res.s1.average, 70);
    assert.deepEqual(res.q1.people.map((p) => [p.user.username, p.text]), [["bora", "En sevdiğin oyun?"]]);
    assert.equal(res.q1.total, 1);
    assert.deepEqual(res.v1.people.map((p) => p.user.username), ["bora"]);

    // a viewer who voted sees totals, not the people
    r = await call("GET", `/${st.id}/stickers`, { as: AS.bora });
    assert.deepEqual(r.body.results.p1, { kind: "poll", total: 2, counts: [1, 1], mine: 0 });
    assert.equal(r.body.results.q1.mine, "En sevdiğin oyun?");

    // ---- before 20261216a: stickers pause, stories keep working
    storyStore.__setDbForTests(noStickers);
    noStickers._tables.stories.rows.push(...fake._tables.stories.rows.map((x) => ({ ...x })));
    r = await call("POST", `/${st.id}/stickers/p1`, { as: AS.bora, body: { choice: 1 } });
    assert.equal(r.status, 503);
    assert.equal(r.body.code, "not_ready");
    r = await call("GET", `/${st.id}/stickers`, { as: AS.bora });
    assert.equal(r.status, 200);
    assert.deepEqual({ ...r.body, features: undefined }, { ready: false, owner: false, results: {}, features: undefined });
    r = await create({ kind: "text", body: { text: "hala calisiyor", layers: [{ type: "sticker", kind: "poll", question: "?", options: ["a", "b"] }] } });
    assert.equal(r.status, 201, "stories still post while the sticker table is missing");
    storyStore.__resetForTests();
    stories.configure({ now: () => clock, io: () => fakeIo, sweepWake: () => {} });

    // ---- expired story: no answers
    clock += 24 * 3600_000 + 1000;
    stories.configure({ now: () => clock, io: () => fakeIo, sweepWake: () => {} });
    r = await call("POST", `/${st.id}/stickers/p1`, { as: AS.bora, body: { choice: 1 } });
    assert.equal(r.status, 404);

    console.log("storyLayers.integration: all checks passed");
  } finally {
    server.close();
    classifier.__setClassifierForTests(null);
  }
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  }
);
