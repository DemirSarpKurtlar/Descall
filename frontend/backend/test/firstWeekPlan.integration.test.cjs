"use strict";

/**
 * "İlk gün planı ve ekibini kur" (first-week draft A) over real HTTP with an in-memory
 * database: the plan's five steps, the pair, the team link (landing, anonymous opens counted
 * once, "kayıt oluyor", attach = friends with the pair too, once), the team step paid only for
 * a real third person on another device, tanıdıklar (privacy, blocks, requests off), the
 * evening plan (hours, my reminder switch, the sweeper reminds once), "Grup kur", the reach
 * step (push subscription), the 160 cap, and everything before the migration (503 not_ready).
 *
 *   node backend/test/firstWeekPlan.integration.test.cjs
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
const DENIZ = U(1);
const MERT = U(2);
const ECE = U(3);
const BURAK = U(4);
const SELIN = U(5);
const GIZLI = U(6);
const KAPALI = U(7);
const BLOK = U(8);
const NEW = U(9);
const KAMPUS = U(100);
const OTHER = U(101);
const GROUP = U(300);

const user = (id, username, extra = {}) => ({
  id,
  username,
  display_name: null,
  avatar_url: null,
  active_sessions: [{ id: `s-${id}`, deviceHash: `dev-${id}`, ip: `88.0.0.${parseInt(id.slice(-3), 10)}`, device: "Chrome on Windows" }],
  descoin_balance: 0,
  created_at: iso(now - 90 * D),
  blocked_users: [],
  ...extra,
});
const fr = (a, b, ago = 5) => ({ id: `${a}-${b}`, user_id: a, friend_id: b, status: "accepted", created_at: iso(now - ago * D) });

const opts = { uniqueKeys: { onboarding_rewards: ["user_id", "step"], user_onboarding: ["user_id"], team_invites: ["code"], team_invite_opens: ["code", "visitor_hash", "day"], team_invite_joins: ["invitee_id"] } };
const fake = createFakeSupabase(
  {
    users: [
      user(DENIZ, "deniz", { display_name: "Deniz", created_at: iso(now - D / 2), referred_by: MERT, first_message_at: iso(now - D / 4) }),
      user(MERT, "mert", { display_name: "Mert" }),
      user(ECE, "ece", { display_name: "Ece" }),
      user(BURAK, "burak", { display_name: "Burak" }),
      user(SELIN, "selin", { display_name: "Selin" }),
      user(GIZLI, "gizli", { profile_visible_to: "friends" }),
      user(KAPALI, "kapali", { allow_friend_requests: false }),
      user(BLOK, "blok", { blocked_users: [DENIZ] }),
    ],
    friendships: [fr(MERT, DENIZ, 0.5), fr(MERT, ECE), fr(BURAK, MERT), fr(MERT, GIZLI), fr(MERT, KAPALI), fr(MERT, BLOK)],
    servers: [
      { id: KAMPUS, name: "Kampüs Ağı", owner_id: MERT, is_public: false },
      { id: OTHER, name: "Gece Kuşları", owner_id: ECE, is_public: false },
    ],
    server_members: [
      { server_id: KAMPUS, user_id: DENIZ },
      { server_id: KAMPUS, user_id: MERT },
      { server_id: KAMPUS, user_id: SELIN },
      { server_id: KAMPUS, user_id: ECE },
      { server_id: OTHER, user_id: DENIZ },
      { server_id: OTHER, user_id: ECE },
    ],
    onboarding_settings: [{ id: "default", enabled: true, community_server_id: null, auto_join: false, rehber_enabled: false, rewards_enabled: true }],
    user_onboarding: [{ user_id: DENIZ, interests: [], first_hello_at: iso(now - D / 4), opened_at: iso(now - D / 3), created_at: iso(now - D / 2), updated_at: iso(now - D / 3) }],
    onboarding_rewards: [{ user_id: DENIZ, step: "first_message", amount: 10 }],
    descoin_ledger: [],
    dm_messages: [{ id: U(700), from_user_id: MERT, to_user_id: DENIZ, content: "akşam girelim mi?", created_at: iso(now - 2 * 60000) }],
    groups: [{ id: GROUP, name: "Akşam ekibi", owner_id: DENIZ }],
    group_members: [{ group_id: GROUP, user_id: DENIZ }],
    referral_rewards: [],
    device_push_tokens: [],
    web_push_subscriptions: [],
    analytics_events: [],
  },
  opts
);
fake.rpc = async () => ({ data: 0, error: null });
const supabasePath = require.resolve("../db/supabase");
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const pushes = [];
const webPushPath = require.resolve("../lib/webPush");
require.cache[webPushPath] = { id: webPushPath, filename: webPushPath, loaded: true, exports: { sendGrowthPush: async (ids, p) => pushes.push({ ids, p }) } };
const handlersPath = require.resolve("../socket/handlers");
require.cache[handlersPath] = { id: handlersPath, filename: handlersPath, loaded: true, exports: { emitFriendState: async () => {}, pushNotification: () => {} } };

const express = require("express");
const { signToken } = require("../config/jwt");
const router = require("../routes/onboarding");
const fwBlock = require("../lib/onboarding/firstWeekBlock");
const notify = require("../lib/onboarding/firstWeekNotify");
const store = require("../lib/onboarding/store");

const emitted = [];
const io = { to: (room) => ({ emit: (event, payload) => emitted.push({ room, event, payload }) }) };

async function main() {
  const app = express();
  app.use(express.json());
  app.set("io", io);
  app.use("/api/onboarding", router);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}/api/onboarding`;
  const tok = (id, name) => signToken({ id, username: name, sid: `s-${id}` });
  const call = async (method, path, { body, as = [DENIZ, "deniz"], ua = "UA-1" } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json", "User-Agent": ua, ...(as ? { Authorization: `Bearer ${tok(as[0], as[1])}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = {};
    }
    return { status: res.status, body: json };
  };
  const T = fake._tables;
  const users = T.users.rows;
  const u = (id) => users.find((x) => x.id === id);
  const fresh = (...ids) => {
    for (const id of ids) fwBlock.forget(id);
    store.__resetCaches();
  };
  const state = async (as) => {
    const r = await call("GET", "/state", as ? { as } : undefined);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body;
  };

  try {
    // ---- the plan, the pair, tanıdıklar
    let s = await state();
    assert.equal(s.active, true);
    assert.deepEqual(s.checklist.items.map((i) => [i.id, i.reward]), [["friend", 50], ["first_message", 10], ["team", 50], ["voice", 30], ["reach", 20]]);
    assert.deepEqual(s.newlyPaid, [{ step: "friend", amount: 50 }], "inviter friendship pays once the first message is there");
    assert.equal(s.checklist.earned, 60);
    assert.equal(s.checklist.doneCount, 2);
    assert.equal(s.checklist.next, "team");
    assert.equal(s.plan.pair.id, MERT);
    assert.equal(s.plan.pair.displayName, "Mert");
    assert.ok(s.plan.pair.replyAt, "Mert wrote back");
    assert.deepEqual(s.plan.team.map((x) => x.id), [DENIZ, MERT]);
    assert.deepEqual(s.plan.tanidiklar.map((x) => x.id), [ECE, BURAK, SELIN], "friends of the pair first, then a shared server");
    assert.equal(s.plan.tanidiklar[0].mutualServers, 2);
    assert.equal(s.plan.tanidiklar[2].server, "Kampüs Ağı");
    assert.equal(s.plan.tanidiklar[0].server, null, "a friend of the pair is labelled by the pair, not a server");
    for (const hidden of [GIZLI, KAPALI, BLOK]) assert.ok(!s.plan.tanidiklar.some((x) => x.id === hidden), `never suggested: ${hidden}`);
    const t0 = s.plan.tanidiklar[0];
    assert.deepEqual(Object.keys(t0).sort(), ["avatarUrl", "displayName", "id", "mutualServers", "online", "server", "username", "viaPair"], "no private fields leave");
    assert.equal(s.plan.ready, true);
    assert.equal(s.plan.reachDone, false);
    const link = s.plan.teamLink;
    assert.ok(/^https:\/\/descall\.com\/d\/deniz-[a-z2-9]{4}$/.test(link.url), link.url);
    assert.equal(link.opens, 0);
    assert.equal(link.signingUp, false);

    // ---- landing + anonymous opens (once per visitor per day)
    let r = await call("GET", `/team/landing/${link.slug}`, { as: null });
    assert.equal(r.status, 200);
    assert.equal(r.body.inviter.id, DENIZ);
    assert.equal(r.body.pair.id, MERT);
    assert.deepEqual(Object.keys(r.body.inviter).sort(), ["avatarUrl", "displayName", "id", "username"]);
    r = await call("GET", `/team/landing/baska-${link.code}`, { as: null });
    assert.equal(r.status, 404, "the handle must match the code's owner");
    r = await call("GET", "/team/landing/nope", { as: null });
    assert.equal(r.status, 404);
    r = await call("POST", "/team/open", { as: null, body: { slug: link.slug, visitor: "v1" } });
    assert.equal(r.status, 200);
    r = await call("POST", "/team/open", { as: null, body: { slug: link.slug, visitor: "v1" } });
    r = await call("POST", "/team/open", { as: null, body: { slug: link.slug, visitor: "v2" }, ua: "UA-2" });
    assert.equal(T.team_invites.rows[0].opens, 2, "a repeat visit is not counted twice");
    assert.ok(emitted.some((e) => e.room === `user:${DENIZ}` && e.event === "onboarding:team" && e.payload.kind === "open"));
    r = await call("POST", "/team/started", { as: null, body: { slug: link.slug } });
    assert.equal(r.status, 204);
    assert.ok(emitted.some((e) => e.room === `user:${DENIZ}` && e.payload?.kind === "signing_up"));
    s = await state();
    assert.equal(s.plan.teamLink.opens, 2);
    assert.equal(s.plan.teamLink.signingUp, true, "Biri şu an kayıt oluyor");

    // ---- a sign-up through the link: friends with Deniz (the invite) and Mert (attach)
    users.push(user(NEW, "selim", { display_name: "Selim", created_at: iso(now - 60000), referred_by: DENIZ, active_sessions: [{ id: `s-${NEW}`, deviceHash: `dev-${DENIZ}`, ip: "5.5.5.5" }] }));
    T.friendships.rows.push(fr(NEW, DENIZ, 0));
    r = await call("POST", "/team/attach", { as: [DENIZ, "deniz"], body: { code: link.code } });
    assert.equal(r.status, 409, "not your own link");
    r = await call("POST", "/team/attach", { as: [NEW, "selim"], body: { code: link.code } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.pairLinked, "friend");
    assert.ok(T.friendships.rows.some((x) => x.user_id === NEW && x.friend_id === MERT && x.status === "accepted"), "now a friend of the pair too");
    assert.ok(emitted.some((e) => e.room === `user:${MERT}` && e.event === "onboarding:team" && e.payload.kind === "joined" && e.payload.who.id === NEW));
    assert.ok(emitted.some((e) => e.room === `user:${DENIZ}` && e.event === "onboarding:team" && e.payload.kind === "joined"));
    assert.ok(pushes.some((p) => p.p.type === "first-week-team" && p.ids.includes(DENIZ) && p.ids.includes(MERT)));
    assert.equal(pushes.find((p) => p.p.type === "first-week-team").p.texts("tr").title, "Selim ekibinize katıldı");
    r = await call("POST", "/team/attach", { as: [NEW, "selim"], body: { code: link.code } });
    assert.equal(r.body.already, true, "once per account");
    assert.equal(T.friendships.rows.filter((x) => (x.user_id === NEW && x.friend_id === MERT) || (x.user_id === MERT && x.friend_id === NEW)).length, 1);
    assert.equal(T.team_invites.rows[0].joined_count, 1);

    // ---- team step: a real third person on another device
    fresh(DENIZ);
    s = await state();
    assert.deepEqual(s.plan.team.map((x) => x.id), [DENIZ, MERT, NEW]);
    assert.equal(s.checklist.items.find((i) => i.id === "team").done, true);
    assert.equal(s.checklist.items.find((i) => i.id === "team").paid, false, "no real message from the third yet");
    assert.equal(s.plan.teamLink.signingUp, false, "joined after the start");
    u(NEW).first_message_at = iso(now);
    fresh(DENIZ);
    s = await state();
    assert.equal(s.checklist.items.find((i) => i.id === "team").paid, false, "same device as Deniz: never paid");
    u(NEW).active_sessions = [{ id: `s-${NEW}`, deviceHash: "dev-new", ip: "6.6.6.6" }];
    fresh(DENIZ);
    s = await state();
    assert.deepEqual(s.newlyPaid, [{ step: "team", amount: 50 }]);
    assert.equal(s.checklist.earned, 110);
    assert.equal(u(DENIZ).descoin_balance, 100, "friend 50 + team 50 (first message was paid before the test)");

    // ---- evening plan
    r = await call("PUT", "/plan", { body: { hour: 19 } });
    assert.equal(r.status, 400);
    r = await call("PUT", "/plan", { body: { hour: 21 } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.plan.hour, 21);
    assert.equal(r.body.plan.remind, true);
    assert.ok(emitted.some((e) => e.room === `user:${MERT}` && e.event === "onboarding:plan" && e.payload.plan.hour === 21));
    r = await call("PUT", "/plan", { body: { remind: false } });
    assert.equal(r.body.plan.remind, false);
    s = await state();
    assert.equal(s.plan.voicePlan.hour, 21);
    assert.equal(s.plan.voicePlan.remind, false);
    const plan = T.onboarding_voice_plans.rows[0];
    const startsAt = Date.parse(plan.starts_at);
    let sent = await notify.sweepReminders({ io, now: startsAt - 20 * 60000 });
    assert.equal(sent, 0, "not before 15 minutes");
    sent = await notify.sweepReminders({ io, now: startsAt - 14 * 60000 });
    assert.equal(sent, 1, "Mert only: Deniz switched hers off");
    assert.ok(emitted.some((e) => e.room === `user:${MERT}` && e.event === "onboarding:plan-reminder" && e.payload.with.id === DENIZ && e.payload.time === "21:00"));
    assert.ok(!emitted.some((e) => e.room === `user:${DENIZ}` && e.event === "onboarding:plan-reminder"));
    assert.ok(pushes.some((p) => p.p.type === "first-week-voice" && p.ids[0] === MERT && /21:00/.test(p.p.texts("en").title)));
    sent = await notify.sweepReminders({ io, now: startsAt - 13 * 60000 });
    assert.equal(sent, 0, "a plan reminds once");

    // ---- Grup kur
    r = await call("POST", "/team/group", { body: { groupId: U(301) } });
    assert.equal(r.status, 404, "only a group I am in");
    r = await call("POST", "/team/group", { body: { groupId: GROUP } });
    assert.equal(r.status, 200);
    s = await state();
    assert.equal(s.plan.groupId, GROUP);

    // ---- reach: a push subscription
    T.device_push_tokens.rows.push({ user_id: DENIZ, platform: "ios", token: "t" });
    fresh(DENIZ);
    s = await state();
    assert.deepEqual(s.newlyPaid, [{ step: "reach", amount: 20 }]);
    assert.equal(s.plan.reachDone, true);
    assert.equal(s.checklist.earned, 130);
    assert.ok(s.checklist.earned <= 160);

    // ---- QR
    r = await call("GET", "/team/qr");
    assert.equal(r.status, 200);
    assert.ok(r.body.svg.startsWith("<svg"));
    assert.equal(r.body.url, link.url);

    // ---- before the migration: 503 not_ready, the page still loads
    opts.missingTables = ["team_invites", "team_invite_opens", "team_invite_joins", "onboarding_voice_plans"];
    fresh(DENIZ);
    r = await call("PUT", "/plan", { body: { hour: 20 } });
    assert.equal(r.status, 503);
    assert.equal(r.body.code, "not_ready");
    r = await call("GET", `/team/landing/${link.slug}`, { as: null });
    assert.equal(r.status, 503);
    r = await call("POST", "/team/attach", { as: [NEW, "selim"], body: { code: link.code } });
    assert.equal(r.status, 503);
    s = await state();
    assert.equal(s.plan.ready, false);
    assert.equal(s.plan.teamLink, null);
    opts.missingTables = [];

    console.log("firstWeekPlan.integration.test: ok");
  } finally {
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
