"use strict";

/**
 * In-app stories (routes/stories.js under /api/stories) over real HTTP with an in-memory
 * database: not ready before the migration, every kind (photo through sharp, text, streak,
 * badge, now; video when the bundled ffmpeg is there), friends-only visibility (stranger,
 * block either way, hide_from, banned owner), views / reactions / replies (the reply is a real
 * DM through lib/notifyActions with reply_to.story), viewers only for the owner, mutes,
 * settings, limits, delete, expiry, media safety (blocked upload stores nothing, a later
 * take-down deletes the story) and the sweeper.
 */

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
process.env.NODE_ENV = "test";

const assert = require("node:assert/strict");
const http = require("http");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const pushes = [];
const pushPath = require.resolve("../lib/webPush");
require.cache[pushPath] = {
  id: pushPath,
  filename: pushPath,
  loaded: true,
  exports: new Proxy({}, { get: (_t, name) => async (...args) => { pushes.push({ name, args }); return { ok: true }; } }),
};

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ALI = U(1); // owner
const BORA = U(2); // friend
const CEM = U(3); // friend, on Ali's hide_from list
const DENIZ = U(4); // friend who blocked Ali
const ECE = U(5); // stranger
const FUNDA = U(6); // friend of Bora only (limits)
const BANNED = U(7); // banned friend of Bora

const user = (id, username, extra = {}) => ({ id, username, display_name: username[0].toUpperCase() + username.slice(1), avatar_url: null, active_sessions: [{ id: `s-${id}` }], blocked_users: [], language: "tr", ...extra });
const fr = (a, b) => ({ id: `f-${a}-${b}`, user_id: a, friend_id: b, status: "accepted" });
const seed = () => ({
  users: [
    user(ALI, "ali"),
    user(BORA, "bora", { language: "en" }),
    user(CEM, "cem"),
    user(DENIZ, "deniz", { blocked_users: [ALI] }),
    user(ECE, "ece"),
    user(FUNDA, "funda"),
    user(BANNED, "yasakli"),
  ],
  friendships: [fr(ALI, BORA), fr(CEM, ALI), fr(ALI, DENIZ), fr(BORA, FUNDA), fr(BORA, BANNED)],
  stories: [],
  story_views: [],
  story_mutes: [],
  story_settings: [],
  dm_messages: [],
  reactions: [],
  device_push_tokens: [],
  flagged_messages: [],
  profanity_rules: [],
  media_scans: [],
  shared_streaks: [],
  user_special_badges: [{ user_id: ALI, badge_id: "seri100", serial: 7, granted_at: "2026-12-01T10:00:00Z", revoked_at: null }],
  special_badges: [],
  user_presence: [{ user_id: ALI, app_name: "Spotify", app_type: "music", display_name: "Gece - Sezen", started_at: "2026-12-15T09:00:00Z", is_manual: false }],
});

const fake = createFakeSupabase(seed(), { uniqueKeys: { story_views: ["story_id", "viewer_id"] } });
fake.rpc = async () => ({ data: null, error: null });
const unmigrated = createFakeSupabase(seed(), { missingTables: ["stories", "story_views", "story_mutes", "story_settings"] });
const supabasePath = require.resolve("../db/supabase");
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const express = require("express");
const sharp = require("sharp");
const { signToken } = require("../config/jwt");
const shared = require("../runtime/sharedState");
const stories = require("../lib/stories");
const storyStore = require("../lib/stories/store");
const storyNotify = require("../lib/stories/notify");
const sweep = require("../lib/stories/sweep");
const mediaSafety = require("../lib/mediaSafety");
const classifier = require("../lib/mediaSafety/classifier");
const SM = require("../lib/dmStreaks/model");

// Clock 13:00 Istanbul, 15 Dec 2026.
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

let verdict = "none";
classifier.__setClassifierForTests(async () => ({ ok: true, categories: [{ category: verdict, confidence: verdict === "none" ? 0.98 : 0.95 }] }));
mediaSafety.__setForTests({ io: fakeIo, extractFrames: async (b) => [b], notify: () => {} });

const tok = (id, name) => `Bearer ${signToken({ id, username: name, sid: `s-${id}` })}`;
const AS = { ali: [ALI, "ali"], bora: [BORA, "bora"], cem: [CEM, "cem"], deniz: [DENIZ, "deniz"], ece: [ECE, "ece"], funda: [FUNDA, "funda"], banned: [BANNED, "yasakli"] };

async function photo(w = 1200, h = 1600) {
  return sharp({ create: { width: w, height: h, channels: 3, background: { r: 40, g: 90, b: 200 } } }).png().toBuffer();
}

async function main() {
  const app = express();
  app.set("io", fakeIo);
  const storiesRouter = require("../routes/stories");
  app.use("/api/stories", storiesRouter);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}/api/stories`;

  const call = async (method, path, { body, as = AS.ali } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json", ...(as ? { Authorization: tok(as[0], as[1]) } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : {} };
  };
  const create = async (meta, { file = null, mime = "image/png", name = "a.png", as = AS.ali, keepLimits = false } = {}) => {
    if (!keepLimits) storiesRouter.__resetLimitsForTests();
    const form = new FormData();
    form.append("meta", JSON.stringify(meta));
    if (file) form.append("file", new Blob([file], { type: mime }), name);
    const res = await fetch(base + "/", { method: "POST", headers: { Authorization: tok(as[0], as[1]) }, body: form });
    return { status: res.status, body: await res.json() };
  };
  const eventsFor = (ev, room) => events.filter((e) => e.ev === ev && (!room || e.room === room));
  const bucket = () => [...(fake.storage._buckets["media-private"]?.keys() || [])];

  try {
    // ---- auth
    let r = await call("GET", "/feed", { as: null });
    assert.equal(r.status, 401);

    // ---- before the migration: reads ready:false, writes 503 not_ready
    storyStore.__setDbForTests(unmigrated);
    r = await call("GET", "/feed");
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { ready: false, me: { stories: [] }, people: [] });
    r = await create({ kind: "text", body: { text: "selam" } });
    assert.equal(r.status, 503);
    assert.equal(r.body.code, "not_ready");
    r = await call("GET", "/settings");
    assert.equal(r.body.ready, false);
    r = await call("PUT", "/settings", { body: { replies: "off" } });
    assert.equal(r.status, 503);
    storyStore.__resetForTests();
    stories.configure({ now: () => clock, io: () => fakeIo, sweepWake: () => {} });

    // ---- create: text (bad first)
    r = await create({ kind: "text", body: { text: "   " } });
    assert.equal(r.status, 400);
    assert.equal(r.body.code, "bad_text");
    r = await create({ kind: "poll", body: {} });
    assert.equal(r.body.code, "bad_kind");
    r = await create({ kind: "text", body: { text: "x" } }, { file: await photo(10, 10) });
    assert.equal(r.body.code, "unexpected_file");
    r = await create({ kind: "photo", body: {} });
    assert.equal(r.body.code, "file_required");
    r = await create({ kind: "photo", body: {} }, { file: Buffer.from("hello"), mime: "text/plain", name: "a.txt" });
    assert.equal(r.status, 415);

    // The text was dragged in the composer: its place is kept (clamped), older clients send none.
    r = await create({ kind: "text", body: { text: "Moda'da gun batimi", bg: "sunset", font: "plain", pos: { x: 0.3, y: 0.74, scale: 1.25, rotation: 8, extra: 1 } } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const textStory = r.body.story;
    assert.equal(textStory.kind, "text");
    assert.deepEqual(textStory.body, { text: "Moda'da gun batimi", bg: "sunset", font: "plain", align: "center", pos: { x: 0.3, y: 0.74, scale: 1.25, rotation: 8 } });
    assert.equal(textStory.viewCount, 0);
    assert.equal(textStory.expiresAt, new Date(clock + 86400000).toISOString());
    const newEv = eventsFor("story:new");
    assert.deepEqual(new Set(newEv.map((e) => e.room)), new Set([`user:${ALI}`, `user:${BORA}`, `user:${CEM}`]), "story:new to the owner and the visible friends only (not Deniz who blocked Ali, not Ece the stranger)");
    assert.deepEqual(newEv[0].payload, { userId: ALI });

    // ---- photo: resized to webp with a thumbnail in media-private
    clock += 60_000;
    r = await create({ kind: "photo", body: { caption: { text: "Kadikoy", x: 0.4, y: 0.7, style: "accent", color: "pink" } } }, { file: await photo(2400, 3200) });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const photoStory = r.body.story;
    assert.equal(photoStory.mediaType, "image/webp");
    assert.equal(photoStory.height, 1920);
    assert.equal(photoStory.width, 1440);
    assert.match(photoStory.mediaUrl, new RegExp(`/api/media/f/stories/${ALI}/${photoStory.id}\\.webp\\?e=\\d+&s=`));
    assert.match(photoStory.thumbUrl, /-t\.webp\?e=/);
    assert.deepEqual(photoStory.body.caption, { text: "Kadikoy", x: 0.4, y: 0.7, scale: 1, rotation: 0, style: "accent", color: "pink" });
    assert.ok(bucket().includes(`stories/${ALI}/${photoStory.id}.webp`));
    assert.ok(bucket().includes(`stories/${ALI}/${photoStory.id}-t.webp`));
    const stored = fake.storage._buckets["media-private"].get(`stories/${ALI}/${photoStory.id}.webp`);
    assert.equal((await sharp(stored.body).metadata()).format, "webp");

    // ---- media safety: a blocked photo is refused and nothing is stored
    verdict = "sexual_explicit";
    const before = bucket().length;
    const rowsBefore = fake._tables.stories.rows.length;
    r = await create({ kind: "photo", body: {} }, { file: await photo(300, 300) });
    assert.equal(r.status, 422);
    assert.equal(r.body.code, "MEDIA_BLOCKED");
    assert.equal(bucket().length, before, "no object stored");
    assert.equal(fake._tables.stories.rows.length, rowsBefore, "no story row");
    verdict = "none";

    // ---- streak / badge / now snapshots come from the server
    r = await create({ kind: "streak", body: { peerId: BORA } });
    assert.equal(r.status, 409);
    assert.equal(r.body.code, "streak_unavailable", "no streak row yet");
    const k = SM.pairKey(ALI, BORA);
    const today = "2026-12-15";
    fake._tables.shared_streaks.rows.push({ ...k, count: 30, best: 30, last_day: today, a_day: today, b_day: today, started_on: "2026-11-16", broken_count: 0, restore_until: null });
    r = await create({ kind: "streak", body: { peerId: BORA, count: 9999 } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.story.body.count, 30, "count is the server's, never the client's");
    assert.equal(r.body.story.body.peer.username, "bora");
    r = await create({ kind: "streak", body: { peerId: ECE } });
    assert.equal(r.body.code, "streak_unavailable", "not a friend");
    r = await create({ kind: "badge", body: { badgeId: "seri500" } });
    assert.equal(r.body.code, "badge_unavailable");
    r = await create({ kind: "badge", body: { badgeId: "seri100" } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.story.body.serial, 7);
    r = await create({ kind: "now", body: { type: "game" } });
    assert.equal(r.body.code, "nothing_playing");
    r = await create({ kind: "now", body: { type: "music", title: "fake title" } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.story.body.title, "Gece - Sezen");
    const nowStory = r.body.story;

    // ---- video (bundled ffmpeg)
    let videoStory = null;
    let ffmpeg = null;
    try {
      ffmpeg = require("ffmpeg-static");
    } catch {
      ffmpeg = null;
    }
    if (ffmpeg && require("fs").existsSync(ffmpeg)) {
      const { execFileSync } = require("child_process");
      const os = require("os");
      const path = require("path");
      const out = path.join(os.tmpdir(), `story-test-${process.pid}.mp4`);
      execFileSync(ffmpeg, ["-y", "-f", "lavfi", "-i", "testsrc=size=720x1280:rate=24", "-t", "2", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "ultrafast", out], { stdio: "ignore" });
      const clip = require("fs").readFileSync(out);
      require("fs").unlinkSync(out);
      r = await create({ kind: "video", body: {} }, { file: clip, mime: "video/mp4", name: "a.mp4" });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      videoStory = r.body.story;
      assert.equal(videoStory.mediaType, "video/mp4");
      assert.ok(videoStory.durationMs >= 1500 && videoStory.durationMs <= 2500, `duration ${videoStory.durationMs}`);
      assert.ok(videoStory.thumbUrl, "poster thumbnail");
      r = await create({ kind: "photo", body: {} }, { file: clip, mime: "video/mp4", name: "a.mp4" });
      assert.equal(r.status, 415, "kind must match the file");
    } else {
      console.log("  (ffmpeg missing: video case skipped)");
    }

    // ---- feed: owner sees own stories with view counts, oldest first
    r = await call("GET", "/feed");
    assert.equal(r.body.ready, true);
    const mine = r.body.me.stories;
    assert.equal(mine[0].id, textStory.id);
    assert.ok(mine.every((s) => s.seen === true && s.viewCount === 0));
    assert.equal(r.body.people.length, 0);

    // ---- visibility
    r = await call("GET", "/feed", { as: AS.bora });
    assert.equal(r.body.people.length, 1);
    assert.equal(r.body.people[0].user.username, "ali");
    assert.equal(r.body.people[0].allSeen, false);
    assert.equal(r.body.people[0].stories.length, mine.length);
    assert.ok(!("viewCount" in r.body.people[0].stories[0]), "no view count for others");
    assert.ok(!JSON.stringify(r.body).includes("active_sessions"), "public user fields only");
    for (const who of [AS.ece, AS.deniz]) {
      r = await call("GET", "/feed", { as: who });
      assert.equal(r.body.people.length, 0, `${who[1]} sees nothing`);
      r = await call("GET", `/user/${ALI}`, { as: who });
      assert.equal(r.status, 404);
      r = await call("POST", `/${textStory.id}/view`, { as: who });
      assert.equal(r.status, 404, "a stranger cannot learn that a story exists");
      r = await call("POST", `/${textStory.id}/reply`, { as: who, body: { text: "selam" } });
      assert.equal(r.status, 404);
    }
    r = await call("GET", "/feed", { as: AS.cem });
    assert.equal(r.body.people.length, 1, "Cem sees Ali until hidden");

    // hide_from: Cem stops seeing the stories at once (story:deleted per story)
    events.length = 0;
    r = await call("PUT", "/settings", { body: { hideFrom: [CEM, ALI], notifyNew: true } });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.hideFrom, [CEM]);
    assert.equal(r.body.notifyNew, true);
    assert.equal(eventsFor("story:deleted", `user:${CEM}`).length, mine.length);
    r = await call("GET", "/feed", { as: AS.cem });
    assert.equal(r.body.people.length, 0);
    r = await call("POST", `/${textStory.id}/view`, { as: AS.cem });
    assert.equal(r.status, 404);
    r = await call("PUT", "/settings", { body: { hideFrom: "x" } });
    assert.equal(r.body.code, "bad_settings");

    // banned owner
    fake._tables.stories.rows.push({ id: U(900), user_id: BANNED, kind: "text", body: { text: "ben" }, created_at: new Date(clock).toISOString(), expires_at: new Date(clock + 3600_000).toISOString(), deleted_at: null, media_path: null, thumb_path: null });
    stories.invalidate(BORA); // seeded directly, not through the API
    r = await call("GET", "/feed", { as: AS.bora });
    assert.ok(r.body.people.some((p) => p.user.id === BANNED), "seen before the ban");
    shared.bannedUserIds.add(BANNED);
    stories.configure({ now: () => clock, io: () => fakeIo, sweepWake: () => {} });
    r = await call("GET", "/feed", { as: AS.bora });
    assert.ok(!r.body.people.some((p) => p.user.id === BANNED), "banned owner hidden");
    shared.bannedUserIds.delete(BANNED);

    // ---- views
    events.length = 0;
    r = await call("POST", `/${textStory.id}/view`, { as: AS.bora });
    assert.deepEqual(r.body, { ok: true, created: true });
    r = await call("POST", `/${textStory.id}/view`, { as: AS.bora });
    assert.deepEqual(r.body, { ok: true, created: false }, "idempotent");
    assert.equal(eventsFor("story:viewed", `user:${ALI}`).length, 1);
    assert.equal(eventsFor("story:viewed")[0].payload.viewer.username, "bora");
    r = await call("POST", `/${textStory.id}/view`);
    assert.deepEqual(r.body, { ok: true, own: true }, "own views are not recorded");
    r = await call("POST", "/not-a-uuid/view", { as: AS.bora });
    assert.equal(r.status, 404);
    r = await call("GET", "/feed", { as: AS.bora });
    const boraSees = r.body.people[0].stories;
    assert.equal(boraSees.find((s) => s.id === textStory.id).seen, true, "cache cleared after a view");

    // ---- react: DM with an empty text + reply_to.story.reaction, owner notified
    shared.rateLimitDm?.clear?.();
    r = await call("POST", `/${photoStory.id}/react`, { as: AS.bora, body: { reaction: "love" } });
    assert.equal(r.body.code, "bad_reaction");
    r = await call("POST", `/${photoStory.id}/react`, { as: AS.bora, body: { reaction: "fire" } });
    assert.deepEqual(r.body, { ok: true, reaction: "fire", dm: true });
    let dm = fake._tables.dm_messages.rows.at(-1);
    assert.equal(dm.from_user_id, BORA);
    assert.equal(dm.to_user_id, ALI);
    assert.equal(dm.content, "");
    const core = (st) => ({ id: st.id, ownerId: st.ownerId, kind: st.kind, label: st.label, ...(st.reaction ? { reaction: st.reaction } : {}) });
    assert.deepEqual(core(dm.reply_to.story), { id: photoStory.id, ownerId: ALI, kind: "photo", label: "Kadikoy", reaction: "fire" });
    // Draft A "Mini hikâye" snapshot: story times, the caption for the mini copy, a tiny blurred preview.
    assert.equal(dm.reply_to.story.createdAt, photoStory.createdAt);
    assert.equal(dm.reply_to.story.expiresAt, photoStory.expiresAt);
    assert.equal(dm.reply_to.story.snap.caption.text, "Kadikoy");
    assert.match(dm.reply_to.story.blur, /^data:image\/webp;base64,/);
    assert.ok(dm.reply_to.story.blur.length < 1400, "the blur stays a few hundred bytes");
    // ---- react again right away: the same DM grows (×2), no second message
    const dmRowsBefore = fake._tables.dm_messages.rows.length;
    shared.rateLimitDm?.clear?.();
    r = await call("POST", `/${photoStory.id}/react`, { as: AS.bora, body: { reaction: "heart" } });
    assert.deepEqual(r.body, { ok: true, reaction: "heart", dm: true, count: 2 });
    assert.equal(fake._tables.dm_messages.rows.length, dmRowsBefore, "merged, not inserted");
    dm = fake._tables.dm_messages.rows.at(-1);
    assert.equal(dm.reply_to.story.reaction, "heart");
    assert.equal(dm.reply_to.story.count, 2);
    assert.deepEqual(dm.reply_to.story.reactions, ["heart", "fire"]);
    const upd = eventsFor("dm:message:update", `user:${ALI}`).at(-1);
    assert.equal(upd.payload.msgId, dm.id);
    assert.equal(upd.payload.convWith, BORA);
    assert.equal(upd.payload.replyTo.story.count, 2);
    assert.ok(eventsFor("dm:message:update", `user:${BORA}`).some((e) => e.payload.msgId === dm.id && e.payload.convWith === ALI));
    r = await call("POST", `/${photoStory.id}/react`, { as: AS.bora, body: { reaction: "fire" } });
    assert.equal(r.body.count, 3);
    assert.deepEqual(fake._tables.dm_messages.rows.at(-1).reply_to.story.reactions, ["fire", "heart"]);
    await new Promise((res) => setTimeout(res, 20));
    const reactNotice = inApp.find((n) => n.type === "story_reaction");
    assert.equal(reactNotice.userId, ALI);
    assert.equal(reactNotice.title, "Bora hikâyene tepki verdi", "owner's language (tr)");
    assert.equal(reactNotice.meta.reaction, "fire");
    assert.ok(notifyPushes.some((p) => p.ids.includes(ALI) && p.p.type === "story-reaction"));
    r = await call("POST", `/${photoStory.id}/react`, { body: { reaction: "fire" } });
    assert.equal(r.body.code, "own_story");

    // ---- reply: a real DM through the DM path
    shared.rateLimitDm?.clear?.();
    r = await call("POST", `/${photoStory.id}/reply`, { as: AS.bora, body: { text: "  cok guzel  " } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.ok, true);
    dm = fake._tables.dm_messages.rows.at(-1);
    assert.equal(dm.content, "cok guzel");
    assert.deepEqual(core(dm.reply_to.story), { id: photoStory.id, ownerId: ALI, kind: "photo", label: "Kadikoy" });
    assert.equal(dm.reply_to.story.snap.caption.text, "Kadikoy");
    assert.equal(r.body.messageId, dm.id);
    const live = eventsFor("dm:message", `user:${ALI}`).at(-1);
    assert.ok(live, "DM delivered over the socket");
    assert.deepEqual(live.payload.replyTo, dm.reply_to, "the live message carries the story card");
    r = await call("POST", `/${photoStory.id}/reply`, { as: AS.bora, body: { text: "   " } });
    assert.equal(r.body.code, "bad_text");
    await new Promise((res) => setTimeout(res, 20));
    assert.ok(inApp.some((n) => n.type === "story_reply" && n.userId === ALI));

    // ---- viewers: owner only
    r = await call("GET", `/${photoStory.id}/viewers`);
    assert.equal(r.status, 200);
    assert.equal(r.body.count, 1);
    assert.equal(r.body.reactions, 1);
    assert.equal(r.body.replies, 1);
    assert.deepEqual({ ...r.body.viewers[0], viewedAt: undefined }, { user: { id: BORA, username: "bora", displayName: "Bora", avatarUrl: null }, viewedAt: undefined, reaction: "fire", replied: true });
    r = await call("GET", `/${photoStory.id}/viewers`, { as: AS.bora });
    assert.equal(r.status, 404);
    r = await call("GET", "/feed");
    assert.equal(r.body.me.stories.find((s) => s.id === photoStory.id).viewCount, 1);

    // ---- thumb: owner and the viewer who reacted / replied
    r = await call("GET", `/${photoStory.id}/thumb`, { as: AS.bora });
    assert.equal(r.status, 200);
    assert.match(r.body.url, /-t\.webp\?e=/);
    assert.equal(r.body.kind, "photo");
    r = await call("GET", `/${textStory.id}/thumb`, { as: AS.bora });
    assert.equal(r.status, 404, "only viewed, no reply / reaction");
    r = await call("GET", `/${textStory.id}/thumb`);
    assert.deepEqual(r.body, { url: null, kind: "text", expiresAt: textStory.expiresAt });

    // ---- replies off
    r = await call("PUT", "/settings", { body: { replies: "off" } });
    assert.equal(r.body.replies, "off");
    r = await call("POST", `/${textStory.id}/reply`, { as: AS.bora, body: { text: "selam" } });
    assert.equal(r.status, 403);
    assert.equal(r.body.code, "replies_off");
    const dmCount = fake._tables.dm_messages.rows.length;
    r = await call("POST", `/${textStory.id}/react`, { as: AS.bora, body: { reaction: "heart" } });
    assert.deepEqual(r.body, { ok: true, reaction: "heart", dm: false });
    assert.equal(fake._tables.dm_messages.rows.length, dmCount, "no DM while replies are off");
    await call("PUT", "/settings", { body: { replies: "friends" } });

    // ---- mutes: muted owners go last and get no "new story" notice
    r = await call("PUT", `/mutes/${ALI}`, { as: AS.bora });
    assert.deepEqual(r.body, { ok: true, userId: ALI, muted: true });
    r = await call("PUT", `/mutes/${BORA}`, { as: AS.bora });
    assert.equal(r.body.code, "bad_id");
    r = await call("GET", "/feed", { as: AS.bora });
    assert.equal(r.body.people.find((p) => p.user.id === ALI).muted, true);
    r = await call("GET", `/user/${ALI}`, { as: AS.bora });
    assert.equal(r.body.muted, true);
    r = await call("DELETE", `/mutes/${ALI}`, { as: AS.bora });
    assert.equal(r.body.muted, false);

    // ---- "new story" notice: friends with notify_new on, at most once per 6 h
    await call("PUT", "/settings", { as: AS.bora, body: { notifyNew: true } });
    inApp.length = 0;
    r = await create({ kind: "text", body: { text: "bir" } });
    await new Promise((res) => setTimeout(res, 30));
    r = await create({ kind: "text", body: { text: "iki" } });
    await new Promise((res) => setTimeout(res, 30));
    const newNotices = inApp.filter((n) => n.type === "story_new");
    assert.equal(newNotices.length, 1, "once per 6 hours");
    assert.equal(newNotices[0].userId, BORA);
    assert.equal(newNotices[0].title, "Ali shared a story", "viewer's language (en)");

    // ---- request rate: 10 creates a minute
    storiesRouter.__resetLimitsForTests();
    let last = null;
    for (let i = 0; i < 11; i += 1) last = await create({ kind: "poll", body: {} }, { as: AS.ece, keepLimits: true });
    assert.equal(last.status, 429);
    assert.equal(last.body.code, "rate_limited");

    // ---- limits: 20 active, 40 a day
    const seedRows = (owner, n, createdMs, expiresMs) => {
      for (let i = 0; i < n; i += 1) {
        fake._tables.stories.rows.push({ id: require("crypto").randomUUID(), user_id: owner, kind: "text", body: { text: "x" }, created_at: new Date(createdMs).toISOString(), expires_at: new Date(expiresMs).toISOString(), deleted_at: null, media_path: null, thumb_path: null });
      }
    };
    seedRows(FUNDA, 20, clock - 3600_000, clock + 3600_000);
    r = await create({ kind: "text", body: { text: "fazla" } }, { as: AS.funda });
    assert.equal(r.status, 409);
    assert.deepEqual(r.body, { ok: false, error: "too_many", code: "too_many", limit: 20 });
    fake._tables.stories.rows = fake._tables.stories.rows.filter((x) => x.user_id !== FUNDA);
    seedRows(FUNDA, 40, clock - 3600_000, clock - 60_000); // expired or deleted still count for the day
    r = await create({ kind: "text", body: { text: "fazla" } }, { as: AS.funda });
    assert.equal(r.status, 429);
    assert.equal(r.body.code, "daily_limit");

    // ---- delete: own only, media removed at once, story:deleted to the audience
    r = await call("DELETE", `/${photoStory.id}`, { as: AS.bora });
    assert.equal(r.status, 404);
    events.length = 0;
    r = await call("DELETE", `/${photoStory.id}`);
    assert.deepEqual(r.body, { ok: true });
    assert.ok(!bucket().some((p) => p.includes(photoStory.id)), "media gone");
    assert.deepEqual(eventsFor("story:deleted", `user:${BORA}`).map((e) => e.payload), [{ userId: ALI, storyId: photoStory.id }]);
    r = await call("GET", "/feed", { as: AS.bora });
    assert.ok(!r.body.people[0].stories.some((s) => s.id === photoStory.id));
    r = await call("DELETE", `/${photoStory.id}`);
    assert.deepEqual(r.body, { ok: true }, "deleting twice is fine");

    // ---- media safety take-down (a later verdict) deletes the story
    if (videoStory) {
      const vpath = `stories/${ALI}/${videoStory.id}.mp4`;
      assert.ok(bucket().includes(vpath));
      const n = await stories.takeDownMedia(vpath);
      assert.equal(n, 1);
      assert.ok(bucket().includes(vpath), "the flagged object itself is left to media safety (quarantine copy, then removal)");
      fake.storage._buckets["media-private"].delete(vpath);
      assert.ok(!bucket().some((p) => p.includes(`${videoStory.id}-t`)), "thumbnail removed too");
      r = await call("GET", `/user/${ALI}`, { as: AS.bora });
      assert.ok(!r.body.stories.some((s) => s.id === videoStory.id));
    }

    // ---- expiry: after 24 h the story is gone from every read, the sweeper removes rows + media
    clock += 24 * 3600_000 + 1000;
    stories.configure({ now: () => clock, io: () => fakeIo, sweepWake: () => {} });
    r = await call("GET", "/feed", { as: AS.bora });
    assert.ok(!r.body.people.some((p) => p.user.id === ALI && p.stories.some((s) => s.id === textStory.id)));
    r = await call("POST", `/${nowStory.id}/view`, { as: AS.bora });
    assert.equal(r.status, 404);
    const res = await sweep.sweepOnce({ now: clock });
    assert.ok(res.removed >= 5, JSON.stringify(res));
    assert.ok(!fake._tables.stories.rows.some((x) => x.user_id === ALI), "expired rows deleted");
    assert.equal(bucket().filter((p) => p.startsWith(`stories/${ALI}/`)).length, 0, "no media left");

    console.log("stories.integration: all checks passed");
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
