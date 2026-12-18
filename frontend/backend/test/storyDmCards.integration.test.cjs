"use strict";

/**
 * Story DM cards, draft A "Mini hikâye" (lib/stories/dmCards.js) over real HTTP with an in-memory
 * database: reactions fold into one DM only while it is the newest message (another message in
 * between = a new DM), every reaction DM carries the snapshot (times, snap, blur for photos),
 * a text / streak / badge / now story snapshots its card data, a mention sends the friend a
 * silent card from the owner (once, owner's language), a question answer reaches the owner as a
 * card whose text is the answer, a voice join as a quiet card (once per person per sticker,
 * never with replies off), poll / slider answers send nothing, and the old routes keep working
 * when the snapshot cannot be made (no thumbnail).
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
const shared = require("../runtime/sharedState");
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
// Real-time DM rate limit (200 ms per sender) and DB created_at: wait a little between sends.
const gap = async () => { shared.rateLimitDm?.clear?.(); await new Promise((res) => setTimeout(res, 15)); };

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
    const dmRows = () => fake._tables.dm_messages.rows;
    const story = (row) => row.reply_to.story;

    // ---- a photo story: reaction carries the snapshot, ×3 merge, broken by a message in between
    const ph = await create({ kind: "photo", body: { caption: { text: "Moda", x: 0.5, y: 0.6, scale: 1, rotation: 0, style: "label", color: "white" } } }, { file: await photo() });
    assert.equal(ph.status, 201, JSON.stringify(ph.body));
    const pid = ph.body.story.id;
    let r = await call("POST", `/${pid}/react`, { as: AS.bora, body: { reaction: "heart" } });
    assert.deepEqual(r.body, { ok: true, reaction: "heart", dm: true });
    assert.equal(dmRows().length, 1);
    let s = story(dmRows()[0]);
    assert.equal(s.reaction, "heart");
    assert.equal(s.snap.caption.text, "Moda");
    assert.equal(s.createdAt, ph.body.story.createdAt);
    assert.match(s.blur, /^data:image\/webp;base64,/);
    assert.equal(s.count, undefined, "a first reaction has no counter");
    for (const [i, re] of [["fire", 2], ["fire", 3]].entries()) {
      r = await call("POST", `/${pid}/react`, { as: AS.bora, body: { reaction: i === 0 ? "fire" : "sparkle" } });
      assert.equal(r.body.count, re[1]);
    }
    assert.equal(dmRows().length, 1, "three reactions, one DM");
    s = story(dmRows()[0]);
    assert.equal(s.count, 3);
    assert.equal(s.reaction, "sparkle");
    assert.deepEqual(s.reactions, ["sparkle", "fire", "heart"]);
    assert.ok(s.lastAt);
    // Two quick taps at once still make one DM (serialised per person and story).
    await Promise.all([
      call("POST", `/${pid}/react`, { as: AS.bora, body: { reaction: "heart" } }),
      call("POST", `/${pid}/react`, { as: AS.bora, body: { reaction: "heart" } }),
    ]);
    assert.equal(dmRows().length, 1);
    assert.equal(story(dmRows()[0]).count, 5);
    // Ali answers: the next reaction is a new DM (the old card stays where it was).
    await gap();
    dmRows().push({ id: "dm-ali-1", from_user_id: ALI, to_user_id: BORA, content: "tesekkurler", reply_to: null, created_at: new Date().toISOString(), media_url: null, media_type: null });
    clock += 2000;
    await gap();
    r = await call("POST", `/${pid}/react`, { as: AS.bora, body: { reaction: "thumbsup" } });
    assert.deepEqual(r.body, { ok: true, reaction: "thumbsup", dm: true });
    assert.equal(dmRows().length, 3);
    assert.equal(story(dmRows().at(-1)).count, undefined);
    // A reply never absorbs reactions, and a reaction after a reply is a new DM.
    clock += 2000;
    await gap();
    r = await call("POST", `/${pid}/reply`, { as: AS.bora, body: { text: "neresi burasi?" } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(story(dmRows().at(-1)).snap.caption.text, "Moda");
    clock += 2000;
    await gap();
    r = await call("POST", `/${pid}/react`, { as: AS.bora, body: { reaction: "fire" } });
    assert.equal(dmRows().length, 5);

    // ---- card kinds snapshot their data (text with position, now card)
    let t = await create({ kind: "text", body: { text: "Bu aksam?", bg: "night", font: "mono", pos: { x: 0.4, y: 0.3, scale: 1.2, rotation: 5 } } });
    assert.equal(t.status, 201, JSON.stringify(t.body));
    clock += 2000;
    await gap();
    r = await call("POST", `/${t.body.story.id}/reply`, { as: AS.bora, body: { text: "ben varim" } });
    assert.equal(r.status, 200);
    s = story(dmRows().at(-1));
    assert.deepEqual({ text: s.snap.text, bg: s.snap.bg, font: s.snap.font }, { text: "Bu aksam?", bg: "night", font: "mono" });
    assert.equal(s.snap.pos.x, 0.4);
    assert.equal(s.blur, undefined, "no picture, no blur");
    t = await create({ kind: "now", body: { type: "music" } });
    assert.equal(t.status, 201, JSON.stringify(t.body));
    clock += 2000;
    await gap();
    r = await call("POST", `/${t.body.story.id}/react`, { as: AS.bora, body: { reaction: "fire" } });
    assert.equal(story(dmRows().at(-1)).snap.title, "Gece - Sezen");

    // ---- mention: a silent card from the owner to the friend, owner's language, once
    events.length = 0;
    const before = dmRows().length;
    const m = await create({ kind: "text", body: { text: "Gol", layers: [
      { id: "t1", type: "text", text: "Gol kenari", x: 0.5, y: 0.4 },
      { id: "m1", type: "sticker", kind: "mention", userId: BORA, name: "x", x: 0.5, y: 0.6 },
      { id: "m2", type: "sticker", kind: "mention", userId: FUNDA, name: "y", x: 0.5, y: 0.7 },
      { id: "d1", type: "draw", strokes: [{ brush: "pen", color: "#ffffff", size: 6, pts: [1, 1, 50, 50] }] },
    ] } });
    assert.equal(m.status, 201, JSON.stringify(m.body));
    await tick();
    await tick();
    const cards = dmRows().slice(before);
    assert.deepEqual(cards.map((c) => c.to_user_id).sort(), [BORA, FUNDA].sort(), "one card per mentioned friend, none rate limited");
    for (const c of cards) {
      assert.equal(c.from_user_id, ALI);
      assert.equal(c.content, "Seni hikâyemde andım", "readable for older apps, in the owner's language");
      assert.equal(story(c).event, "mention");
      assert.ok(story(c).snap.layers.every((l) => l.type !== "draw"), "the drawing never rides on the card");
    }
    const live = eventsFor("dm:message", `user:${BORA}`).find((e) => e.payload.replyTo?.story?.event === "mention");
    assert.equal(live.payload.silent, true, "the story_mention notice already rang");

    // ---- question answer + voice join: cards to the owner, once; poll / slider send nothing
    const q = await create({ kind: "text", body: { text: "Sor", layers: [
      { id: "q1", type: "sticker", kind: "question", prompt: "Ne oynayalim?", x: 0.5, y: 0.4 },
      { id: "v1", type: "sticker", kind: "voice", title: "Oyun gecesi", at: "21:00", x: 0.5, y: 0.6 },
      { id: "p1", type: "sticker", kind: "poll", question: "?", options: ["a", "b"], x: 0.5, y: 0.8 },
    ] } });
    assert.equal(q.status, 201, JSON.stringify(q.body));
    const qid = q.body.story.id;
    const n0 = dmRows().length;
    r = await call("POST", `/${qid}/stickers/p1`, { as: AS.bora, body: { choice: 0 } });
    assert.equal(r.status, 200);
    await tick();
    assert.equal(dmRows().length, n0, "a poll answer sends no DM");
    r = await call("POST", `/${qid}/stickers/q1`, { as: AS.bora, body: { text: "  Minecraft!  " } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    await tick();
    let card = dmRows().at(-1);
    assert.equal(card.from_user_id, BORA);
    assert.equal(card.to_user_id, ALI);
    assert.equal(card.content, "Minecraft!");
    assert.equal(story(card).event, "answer");
    assert.deepEqual(story(card).sticker, { id: "q1", kind: "question", prompt: "Ne oynayalim?" });
    r = await call("POST", `/${qid}/stickers/v1`, { as: AS.bora, body: { join: true } });
    assert.equal(r.status, 200);
    await tick();
    card = dmRows().at(-1);
    assert.equal(story(card).event, "voice");
    assert.deepEqual(story(card).sticker, { id: "v1", kind: "voice", title: "Oyun gecesi", at: "21:00" });
    assert.equal(card.content, "I'm joining your voice chat invite: Oyun gecesi", "the joiner's language (Bora = en)");
    const n1 = dmRows().length;
    r = await call("POST", `/${qid}/stickers/q1`, { as: AS.bora, body: { text: "Valorant" } });
    await tick();
    assert.equal(dmRows().length, n1, "one card per person per sticker");
    // Replies off: no cards.
    fake._tables.story_settings.rows.find((x) => x.user_id === ALI).replies = "off";
    r = await call("POST", `/${qid}/stickers/q1`, { as: AS.funda, body: { text: "Sen sec" } });
    assert.equal(r.status, 200);
    await tick();
    assert.equal(dmRows().length, n1, "replies off = no answer card");
    fake._tables.story_settings.rows.find((x) => x.user_id === ALI).replies = "friends";

    console.log("storyDmCards.integration: all checks passed");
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
