"use strict";

/**
 * Story stickers polish (owner pick 18 Dec 2026: draft A look + draft C voice-invite behaviour)
 * over real HTTP with an in-memory database: join -> Vazgeç (DELETE) -> join again, the owner's
 * join notice (one per joiner, "X ve N kişi daha"), faces only of the viewer and their friends,
 * the reminder row at the start and the sweeper's "Şimdi canlı" notice (late ones skipped), an
 * ended invite refuses a join but still lets you leave, an invite without a time has no reminder,
 * an older story without startsAt uses the viewer's reading, the countdown Hatırlat on / off, and
 * everything before 20261218h_story_reminders.sql (joins work, features.remind false).
 */

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
process.env.NODE_ENV = "test";

const assert = require("node:assert/strict");
const http = require("http");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const pushPath = require.resolve("../lib/webPush");
require.cache[pushPath] = { id: pushPath, filename: pushPath, loaded: true, exports: new Proxy({}, { get: () => async () => ({ ok: true }) }) };

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ALI = U(1); // owner
const BORA = U(2); // friend of Ali and of Funda
const FUNDA = U(3); // friend of Ali and Bora
const GUL = U(4); // friend of Ali only (a stranger to Bora)

const user = (id, username, extra = {}) => ({ id, username, display_name: username[0].toUpperCase() + username.slice(1), avatar_url: null, active_sessions: [{ id: `s-${id}` }], blocked_users: [], language: "tr", ...extra });
const fr = (a, b) => ({ id: `f-${a}-${b}`, user_id: a, friend_id: b, status: "accepted" });
const seed = () => ({
  users: [user(ALI, "ali"), user(BORA, "bora", { language: "en" }), user(FUNDA, "funda"), user(GUL, "gul")],
  friendships: [fr(ALI, BORA), fr(ALI, FUNDA), fr(ALI, GUL), fr(BORA, FUNDA)],
  stories: [],
  story_views: [],
  story_mutes: [],
  story_settings: [{ user_id: ALI, hide_from: [], replies: "friends", notify_replies: true, notify_new: false, updated_at: "2026-12-01T00:00:00Z" }],
  story_sticker_responses: [],
  story_reminders: [],
  dm_messages: [],
  device_push_tokens: [],
  flagged_messages: [],
  profanity_rules: [],
  media_scans: [],
  user_presence: [],
});

const fake = createFakeSupabase(seed(), { uniqueKeys: { story_views: ["story_id", "viewer_id"], story_reminders: ["story_id", "sticker_id", "user_id"], story_sticker_responses: ["story_id", "sticker_id", "user_id"] } });
fake.rpc = async () => ({ data: null, error: null });
const noReminders = createFakeSupabase(seed(), { missingTables: ["story_reminders"] });
const supabasePath = require.resolve("../db/supabase");
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const express = require("express");
const { signToken } = require("../config/jwt");
const stories = require("../lib/stories");
const reminders = require("../lib/stories/reminders");
const voice = require("../lib/stories/voiceInvite");
const storyNotify = require("../lib/stories/notify");

let clock = Date.parse("2026-12-18T17:00:00Z");
const fakeIo = {
  to() {
    return { emit() {}, to() { return this; } };
  },
  in() {
    return this.to();
  },
  emit() {},
  sockets: { sockets: new Map(), adapter: { rooms: { get: () => new Set(["sock"]) } } },
  of() {
    return fakeIo;
  },
};
const inApp = [];
const pushes = [];
const quiet = { warn() {}, log() {} };
stories.configure({ now: () => clock, io: () => fakeIo, sweepWake: () => {}, log: quiet });
const notifyDeps = {
  io: () => fakeIo,
  now: () => clock,
  pushNotification: (_io, userId, n) => inApp.push({ userId, ...n }),
  push: async (ids, p) => pushes.push({ ids, p }),
  splitByPreview: async (ids) => ({ show: ids, hide: [] }),
  isDmMuted: async () => false,
  log: quiet,
};
storyNotify.configure(notifyDeps);
voice.configure(notifyDeps);

const tok = (id, name) => `Bearer ${signToken({ id, username: name, sid: `s-${id}` })}`;
const AS = { ali: [ALI, "ali"], bora: [BORA, "bora"], funda: [FUNDA, "funda"], gul: [GUL, "gul"] };
const tick = () => new Promise((res) => setTimeout(res, 30));

async function main() {
  // ---- pure helpers
  const story0 = { created_at: new Date(clock).toISOString() };
  assert.equal(voice.phaseOf(null, clock), "open");
  assert.equal(voice.phaseOf(clock + 1000, clock), "upcoming");
  assert.equal(voice.phaseOf(clock - 1000, clock), "live");
  assert.equal(voice.phaseOf(clock - voice.LIVE_MS - 1, clock), "ended");
  assert.equal(voice.startMs({ kind: "voice", at: "" }, story0, new Date(clock).toISOString()), null, "no time = open invite");
  assert.equal(voice.startMs({ kind: "voice", at: "21:00", startsAt: "2026-12-18T18:00:00.000Z" }, story0, "2026-12-18T19:00:00.000Z"), Date.parse("2026-12-18T18:00:00Z"), "the sticker's own start wins over a hint");
  assert.equal(voice.startMs({ kind: "voice", at: "21:00" }, story0, "2026-12-25T18:00:00Z"), null, "a hint far from the story's day is ignored");
  assert.equal(voice.remindPlan({ kind: "countdown", endsAt: new Date(clock + 10_000).toISOString() }, story0, { now: clock }), null, "too close to remind");

  const app = express();
  app.set("io", fakeIo);
  const router = require("../routes/stories");
  app.use("/api/stories", router);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}/api/stories`;
  const call = async (method, path, { body, as = AS.ali } = {}) => {
    router.__resetLimitsForTests();
    const res = await fetch(base + path, { method, headers: { "Content-Type": "application/json", Authorization: tok(as[0], as[1]) }, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : {} };
  };
  const create = async (meta) => {
    router.__resetLimitsForTests();
    const form = new FormData();
    form.append("meta", JSON.stringify(meta));
    const res = await fetch(base + "/", { method: "POST", headers: { Authorization: tok(ALI, "ali") }, body: form });
    return { status: res.status, body: await res.json() };
  };
  const reminderRows = () => fake._tables.story_reminders.rows;

  try {
    const start = clock + 2 * 3600_000;
    const layers = [
      { id: "v1", type: "sticker", kind: "voice", title: "Oyun gecesi", at: "21:00", startsAt: new Date(start).toISOString() },
      { id: "v2", type: "sticker", kind: "voice", title: "Hemen", at: "" },
      { id: "v3", type: "sticker", kind: "voice", title: "Eski", at: "20:00" },
      { id: "c1", type: "sticker", kind: "countdown", title: "Cuma", endsAt: new Date(clock + 3 * 86400_000).toISOString() },
      { id: "v9", type: "sticker", kind: "voice", title: "Uzak", at: "21:00", startsAt: new Date(clock + 3 * 86400_000).toISOString() },
    ];
    let r = await create({ kind: "text", body: { text: "Davet", layers } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const st = r.body.story;
    const v1 = st.body.layers.find((l) => l.id === "v1");
    assert.equal(v1.startsAt, new Date(start).toISOString(), "startsAt kept");
    assert.equal(st.body.layers.find((l) => l.id === "v2").startsAt, undefined, "no time, no start");
    assert.equal(st.body.layers.find((l) => l.id === "v9").startsAt, undefined, "a start beyond 25 h is dropped");

    // ---- Bora joins: reminder at the start, owner notice, own face
    inApp.length = 0;
    pushes.length = 0;
    r = await call("POST", `/${st.id}/stickers/v1`, { as: AS.bora, body: { join: true } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.result.mine, true);
    assert.equal(r.body.result.total, 1);
    assert.equal(r.body.result.remind, true);
    assert.deepEqual(r.body.result.faces.map((u) => u.id), [BORA]);
    assert.deepEqual(r.body.features, { leave: true, remind: true });
    assert.equal(reminderRows().length, 1);
    assert.equal(reminderRows()[0].remind_at, new Date(start).toISOString());
    assert.equal(reminderRows()[0].kind, "voice");
    await tick();
    const joinNotes = inApp.filter((n) => n.type === "story_voice" && n.userId === ALI);
    assert.equal(joinNotes.length, 1);
    assert.equal(joinNotes[0].title, "Bora davetine katılıyor: Oyun gecesi");
    assert.equal(joinNotes[0].meta.event, "join");
    assert.ok(pushes.some((p) => p.ids.includes(ALI) && p.p.type === "story-voice" && p.p.tag === `story-voice-${st.id}-v1`));

    // ---- Funda and Gül join: "X ve N kişi daha"; Bora sees only friends' faces
    r = await call("POST", `/${st.id}/stickers/v1`, { as: AS.funda, body: { join: true } });
    assert.equal(r.status, 200);
    r = await call("POST", `/${st.id}/stickers/v1`, { as: AS.gul, body: { join: true } });
    assert.equal(r.status, 200);
    await tick();
    const last = inApp.filter((n) => n.type === "story_voice" && n.userId === ALI).pop();
    assert.equal(last.title, "Gul ve 2 kişi daha katılıyor: Oyun gecesi");
    r = await call("GET", `/${st.id}/stickers`, { as: AS.bora });
    assert.equal(r.body.results.v1.total, 3);
    assert.deepEqual(r.body.results.v1.faces.map((u) => u.id), [BORA, FUNDA], "never a stranger's face");
    assert.deepEqual(r.body.results.c1, { kind: "countdown", mine: false });

    // ---- Vazgeç, then join again (no second owner notice inside 6 h)
    r = await call("DELETE", `/${st.id}/stickers/v1`, { as: AS.bora });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.result.mine, undefined, "left");
    assert.equal(r.body.result.total, 2);
    assert.equal(reminderRows().filter((x) => x.user_id === BORA).length, 0, "reminder gone with the join");
    r = await call("DELETE", `/${st.id}/stickers/v1`, { as: AS.bora });
    assert.equal(r.status, 200, "idempotent");
    const before = inApp.length;
    r = await call("POST", `/${st.id}/stickers/v1`, { as: AS.bora, body: { join: true } });
    assert.equal(r.body.result.mine, true, "joined again");
    await tick();
    assert.equal(inApp.length, before, "no second join notice for the same person");
    r = await call("DELETE", `/${st.id}/stickers/v1`, { as: AS.ali });
    assert.equal(r.status, 400, "the owner has nothing to take back");

    // ---- open invite: no reminder; older story without startsAt: the viewer's reading
    r = await call("POST", `/${st.id}/stickers/v2`, { as: AS.bora, body: { join: true } });
    assert.equal(r.body.result.mine, true);
    assert.equal(r.body.result.remind, false);
    r = await call("POST", `/${st.id}/stickers/v3`, { as: AS.bora, body: { join: true, startsAt: new Date(clock + 3600_000).toISOString() } });
    assert.equal(r.body.result.remind, true, "hint used for an invite without startsAt");

    // ---- countdown Hatırlat on / off
    r = await call("POST", `/${st.id}/stickers/c1`, { as: AS.bora, body: { remind: true } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.result, { kind: "countdown", mine: true });
    assert.equal(reminderRows().find((x) => x.sticker_id === "c1").kind, "countdown");
    r = await call("DELETE", `/${st.id}/stickers/c1`, { as: AS.bora });
    assert.deepEqual(r.body.result, { kind: "countdown", mine: false });
    r = await call("POST", `/${st.id}/stickers/c1`, { as: AS.bora, body: { choice: 1 } });
    assert.equal(r.status, 400);

    // ---- the sweeper: v3 (1 h) first, then v1 at its start ("Şimdi canlı")
    inApp.length = 0;
    pushes.length = 0;
    clock += 3600_000 + 1000;
    let out = await reminders.sweepOnce({ now: clock });
    assert.equal(out.sent, 1);
    clock = start + 5000;
    out = await reminders.sweepOnce({ now: clock });
    assert.equal(out.sent, 3, "Bora, Funda and Gül");
    const starts = inApp.filter((n) => n.type === "story_voice" && n.meta.event === "start");
    assert.ok(starts.some((n) => n.userId === BORA && n.title === "Live now: Oyun gecesi" && n.body === "Ali is waiting for you in voice. Tap to join."), JSON.stringify(starts));
    assert.ok(pushes.some((p) => p.ids.includes(FUNDA) && p.p.deepLink === `/?story=${encodeURIComponent(st.id)}`));
    out = await reminders.sweepOnce({ now: clock });
    assert.equal(out.sent, 0, "sent once");

    // ---- live: joining still works; after 2 h it is over (join 409, leave still fine)
    r = await call("POST", `/${st.id}/stickers/v1`, { as: AS.bora, body: { join: true } });
    assert.equal(r.status, 200);
    assert.equal(r.body.result.remind, false, "no reminder once it is live");
    clock = start + voice.LIVE_MS + 1000;
    r = await call("POST", `/${st.id}/stickers/v1`, { as: AS.funda, body: { join: true } });
    assert.equal(r.status, 409);
    assert.equal(r.body.code, "ended");
    r = await call("DELETE", `/${st.id}/stickers/v1`, { as: AS.funda });
    assert.equal(r.status, 200);

    // ---- a reminder more than 30 minutes late is dropped quietly
    fake._tables.story_reminders.rows.push({ story_id: st.id, sticker_id: "c1", user_id: GUL, owner_id: ALI, kind: "countdown", title: "Cuma", remind_at: new Date(clock - reminders.STALE_MS - 60_000).toISOString(), sent_at: null });
    inApp.length = 0;
    out = await reminders.sweepOnce({ now: clock });
    assert.equal(out.sent, 0);
    assert.equal(out.skipped, 1);
    assert.equal(inApp.length, 0);

    // ---- before 20261218h: joins work, no reminders, features.remind false
    reminders.__setForTests({ db: noReminders });
    r = await call("POST", `/${st.id}/stickers/v2`, { as: AS.gul, body: { join: true } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    r = await call("GET", `/${st.id}/stickers`, { as: AS.gul });
    assert.equal(r.status, 200);
    assert.equal(r.body.features.remind, false, "the table is missing");
    assert.equal(r.body.results.v2.mine, true);
    r = await call("POST", `/${st.id}/stickers/c1`, { as: AS.gul, body: { remind: true } });
    assert.equal(r.status, 503);
    assert.equal(r.body.code, "not_ready");
    reminders.__resetForTests();

    console.log("storyVoiceInvite.integration: all checks passed");
  } finally {
    server.close();
  }
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  }
);
