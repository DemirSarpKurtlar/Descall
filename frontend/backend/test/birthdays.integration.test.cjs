"use strict";

/**
 * Doğum günü (routes/birthdays.js under /api/birthdays) over real HTTP with an in-memory database:
 * not ready before the migration, the feed (friends only, Kimse by default, the year only when
 * allowed, blocks either way, strangers, banned owners), settings + mute validation, the in-DM card
 * (404 for strangers, blocked friends, hidden or not-today birthdays; gift suggestions leave out
 * what the birthday person owns), the Kutlama kartı (a real DM through lib/notifyActions with
 * media_type birthday_card + reply_to.birthday, once a day, 409 again), typed wishes and gifts
 * joining "Gelen kutlamalar" (GET /mine, only for the owner on the day), and the morning sweeper
 * (09:00-23:00 Istanbul, one notice per friend per day, mute / block / DM mute respected).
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
const ALI = U(1); // birthday today (19 Dec), Arkadaşlar
const BORA = U(2); // friend
const CEM = U(3); // friend Ali blocked
const DENIZ = U(4); // friend, birthday 22 Dec, shows the year
const ECE = U(5); // stranger
const FUNDA = U(6); // friend, birthday today but Kimse
const GUL = U(7); // friend, banned
const HAKAN = U(8); // friend of Ali, owns the banner

const user = (id, username, extra = {}) => ({ id, username, display_name: username[0].toUpperCase() + username.slice(1), avatar_url: null, active_sessions: [{ id: `s-${id}` }], blocked_users: [], language: "tr", birth_date: null, ...extra });
const fr = (a, b) => ({ id: `f-${a}-${b}`, user_id: a, friend_id: b, status: "accepted" });
const seed = () => ({
  users: [
    user(ALI, "ayse", { display_name: "Ayşe", birth_date: "1999-12-19", blocked_users: [CEM] }),
    user(BORA, "bora", { language: "en", birth_date: "2000-05-05" }),
    user(CEM, "cem", { birth_date: "1998-01-01" }),
    user(DENIZ, "deniz", { birth_date: "1998-12-22" }),
    user(ECE, "ece", { birth_date: "1990-06-06" }),
    user(FUNDA, "funda", { birth_date: "2001-12-19" }),
    user(GUL, "gul", { birth_date: "1997-12-19" }),
    user(HAKAN, "hakan"),
  ],
  friendships: [fr(ALI, BORA), fr(CEM, ALI), fr(ALI, DENIZ), fr(BORA, DENIZ), fr(BORA, FUNDA), fr(BORA, GUL), fr(ALI, HAKAN)],
  birthday_settings: [
    { user_id: ALI, visibility: "friends", show_year: false, asked_at: "2026-12-01T10:00:00Z", muted_ids: [], updated_at: "2026-12-01T10:00:00Z" },
    { user_id: DENIZ, visibility: "friends", show_year: true, asked_at: "2026-12-01T10:00:00Z", muted_ids: [], updated_at: "2026-12-01T10:00:00Z" },
    { user_id: FUNDA, visibility: "none", show_year: false, asked_at: "2026-12-01T10:00:00Z", muted_ids: [], updated_at: "2026-12-01T10:00:00Z" },
    { user_id: GUL, visibility: "friends", show_year: false, asked_at: "2026-12-01T10:00:00Z", muted_ids: [], updated_at: "2026-12-01T10:00:00Z" },
  ],
  birthday_wishes: [],
  birthday_notices: [],
  dm_messages: [],
  reactions: [],
  device_push_tokens: [],
  flagged_messages: [],
  profanity_rules: [],
  shared_streaks: [],
});

const fake = createFakeSupabase(seed(), { uniqueKeys: { birthday_notices: ["owner_id", "friend_id", "day"], birthday_settings: ["user_id"] } });
fake.rpc = async () => ({ data: null, error: null });
const unmigrated = createFakeSupabase(seed(), { missingTables: ["birthday_settings", "birthday_wishes", "birthday_notices"] });
const supabasePath = require.resolve("../db/supabase");
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const express = require("express");
const { signToken } = require("../config/jwt");
const shared = require("../runtime/sharedState");
const birthdays = require("../lib/birthdays");
const store = require("../lib/birthdays/store");
const notify = require("../lib/birthdays/notify");

// 10:00 Istanbul, 19 Dec 2026.
let clock = Date.parse("2026-12-19T07:00:00Z");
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
const emitted = [];
const OFFER = [
  { item: { id: "s2-banner-night", category: "banner", name: "Gece Konfetisi" }, price: 450, source: "today" },
  { item: { id: "s2-banner-dawn", category: "banner", name: "Şafak afişi" }, price: 300, source: "today" },
  { item: { id: "s2-fx-gold", category: "avatar_effect", name: "Altın Halka" }, price: 600, source: "set" },
  { item: { id: "s2-color-dawn", category: "profile_color", name: "Şafak" }, price: 300, source: "set" },
];
const configureSvc = () =>
  birthdays.configure({
    now: () => clock,
    io: () => fakeIo,
    emit: (userId, ev, payload) => emitted.push({ userId, ev, payload }),
    offerFor: async () => OFFER,
    ownedIds: async (id) => new Set(id === ALI ? ["s2-banner-night"] : []),
    itemsById: async (ids) => new Map(ids.map((id) => [String(id), { id: String(id), name: OFFER.find((o) => o.item.id === id)?.item.name || id }])),
    wakeNotify: () => {},
    log: { warn() {} },
  });
configureSvc();

const inApp = [];
const pushes = [];
notify.configure({
  now: () => clock,
  io: () => fakeIo,
  pushNotification: (_io, userId, n) => inApp.push({ userId, ...n }),
  push: async (ids, p) => pushes.push({ ids, p }),
  splitByPreview: async (ids) => ({ show: ids.filter((id) => id !== HAKAN), hide: ids.filter((id) => id === HAKAN) }),
  isDmMuted: async () => false,
  chatLevel: async () => true,
  log: { warn() {} },
});

const tok = (id, name) => `Bearer ${signToken({ id, username: name, sid: `s-${id}` })}`;
const AS = { ali: [ALI, "ayse"], bora: [BORA, "bora"], cem: [CEM, "cem"], deniz: [DENIZ, "deniz"], ece: [ECE, "ece"], funda: [FUNDA, "funda"], hakan: [HAKAN, "hakan"] };

async function main() {
  const app = express();
  app.use(express.json());
  app.set("io", fakeIo);
  const router = require("../routes/birthdays");
  app.use("/api/birthdays", router);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}/api/birthdays`;
  const call = async (method, path, { body, as = AS.bora } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json", ...(as ? { Authorization: tok(as[0], as[1]) } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : {} };
  };
  const fresh = () => {
    birthdays.__resetForTests();
    router.__resetLimitsForTests();
  };

  try {
    // ---- auth
    let r = await call("GET", "/", { as: null });
    assert.equal(r.status, 401);

    // ---- before the migration
    store.__setDbForTests(unmigrated);
    r = await call("GET", "/");
    assert.equal(r.status, 200);
    assert.equal(r.body.ready, false);
    r = await call("GET", "/settings");
    assert.equal(r.body.ready, false);
    r = await call("PUT", "/settings", { body: { visibility: "friends" } });
    assert.equal(r.status, 503);
    assert.equal(r.body.code, "not_ready");
    r = await call("POST", `/${ALI}/card`);
    assert.equal(r.status, 503);
    store.__resetForTests();
    fresh();

    // ---- feed: Bora sees Ayşe (today) and Deniz (22 Dec, year shown); not Funda (Kimse) or Gül (banned)
    shared.bannedUserIds.add(GUL);
    r = await call("GET", "/");
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.ready, true);
    assert.equal(r.body.day, "2026-12-19");
    assert.deepEqual(r.body.settings, { visibility: "none", showYear: false, asked: false }, "Kimse until Bora answers");
    assert.deepEqual(r.body.friends.map((f) => f.user.id), [ALI, DENIZ]);
    const ayse = r.body.friends[0];
    assert.equal(ayse.birthday.today, true);
    assert.equal("year" in ayse.birthday, false, "no year without show_year");
    assert.equal(ayse.celebrated, 0);
    assert.deepEqual(ayse.sent, { card: false, message: false, gift: false });
    assert.deepEqual(r.body.friends[1].birthday, { month: 12, day: 22, date: "2026-12-22", daysUntil: 3, today: false, year: 1998 });
    assert.ok(!JSON.stringify(r.body).includes("2001-12-19"), "Funda's hidden date is nowhere");
    // Cem: Ayşe blocked him, so he does not see her birthday.
    r = await call("GET", "/", { as: AS.cem });
    assert.ok(!r.body.friends.some((f) => f.user.id === ALI));
    // Ece is a stranger.
    r = await call("GET", "/", { as: AS.ece });
    assert.deepEqual(r.body.friends, []);

    // ---- settings
    r = await call("PUT", "/settings", { body: { visibility: "everyone" } });
    assert.equal(r.status, 400);
    assert.equal(r.body.code, "bad_visibility");
    r = await call("PUT", "/settings", { body: {} });
    assert.equal(r.status, 400);
    r = await call("PUT", "/settings", { body: { visibility: "friends", showYear: false } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.settings, { visibility: "friends", showYear: false, asked: true });
    assert.ok(emitted.some((e) => e.userId === BORA && e.ev === "birthday:settings"));
    r = await call("GET", "/settings");
    assert.deepEqual(r.body.settings, { visibility: "friends", showYear: false, asked: true });
    assert.equal(r.body.date.month, 5);
    assert.equal(r.body.date.year, 2000, "the owner sees their own year");

    // ---- mute: friends only
    r = await call("PUT", `/mute/${ECE}`, { body: { muted: true } });
    assert.equal(r.status, 404, "not a friend");
    r = await call("PUT", `/mute/${ALI}`, { body: { muted: "yes" } });
    assert.equal(r.status, 400);
    r = await call("PUT", "/mute/not-a-uuid", { body: { muted: true } });
    assert.equal(r.status, 404);
    r = await call("PUT", `/mute/${ALI}`, { body: { muted: true } });
    assert.equal(r.status, 200);
    fresh();
    r = await call("GET", "/");
    assert.equal(r.body.friends[0].muted, true);
    assert.equal(r.body.settings.asked, true);

    // ---- in-DM card: refusals
    r = await call("GET", `/${ALI}/today`, { as: AS.ece });
    assert.equal(r.status, 404, "stranger");
    r = await call("GET", `/${ALI}/today`, { as: AS.cem });
    assert.equal(r.status, 404, "blocked");
    r = await call("GET", `/${DENIZ}/today`);
    assert.equal(r.status, 404, "not today");
    r = await call("GET", `/${FUNDA}/today`);
    assert.equal(r.status, 404, "Kimse");
    r = await call("GET", `/${GUL}/today`);
    assert.equal(r.status, 404, "banned");
    r = await call("GET", `/${ALI}/today`, { as: AS.ali });
    assert.equal(r.status, 404, "not on yourself");
    r = await call("GET", "/xyz/today");
    assert.equal(r.status, 404);

    // ---- in-DM card: content
    r = await call("GET", `/${ALI}/today`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.user.displayName, "Ayşe");
    assert.equal(r.body.celebrated, 0);
    assert.deepEqual(r.body.gifts.map((g) => g.item.id), ["s2-banner-dawn", "s2-fx-gold", "s2-color-dawn"], "3 categories, owned banner left out");
    assert.equal("year" in r.body.birthday, false);

    // ---- Kutlama kartı: a real DM, once a day
    shared.rateLimitDm?.clear?.();
    r = await call("POST", `/${ALI}/card`, { as: AS.ece });
    assert.equal(r.status, 404);
    r = await call("POST", `/${ALI}/card`);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const dm = fake._tables.dm_messages.rows.at(-1);
    assert.equal(dm.from_user_id, BORA);
    assert.equal(dm.to_user_id, ALI);
    assert.equal(dm.media_type, "birthday_card");
    assert.equal(dm.content, "Happy birthday Ayşe", "text in the sender's language");
    assert.deepEqual(dm.reply_to, { birthday: { ownerId: ALI, day: "2026-12-19", name: "Ayşe" } });
    assert.ok(events.some((e) => e.ev === "dm:message" && e.payload?.mediaType === "birthday_card"));
    assert.ok(emitted.some((e) => e.userId === ALI && e.ev === "birthday:wish" && e.payload.kind === "card"));
    shared.rateLimitDm?.clear?.();
    r = await call("POST", `/${ALI}/card`);
    assert.equal(r.status, 409);
    assert.equal(r.body.code, "already_sent");
    r = await call("GET", `/${ALI}/today`);
    assert.equal(r.body.celebrated, 1);
    assert.equal(r.body.sent.card, true);
    assert.deepEqual(r.body.named, ["Bora"], "the viewer is named");

    // Deniz sees the count but not Hakan's name (not Deniz's friend).
    clock += 60_000;
    birthdays.noteDm(HAKAN, ALI, "İyi ki doğdun Ayşe, nice yıllara", "m-hakan");
    birthdays.noteDm(HAKAN, ALI, "selam", "m-hakan-2");
    birthdays.noteDm(ECE, ALI, "iyi ki doğdun", "m-ece"); // stranger: ignored
    await new Promise((res) => setTimeout(res, 50));
    fresh();
    r = await call("GET", `/${ALI}/today`, { as: AS.deniz });
    assert.equal(r.body.celebrated, 2);
    assert.deepEqual(r.body.named, ["Bora"], "Hakan is not Deniz's friend: counted, not named");

    // A gift on the day.
    clock += 60_000;
    birthdays.noteGift({ id: "g-1", from_user: DENIZ, to_user: ALI, item_ids: ["s2-fx-gold"], status: "delivered", anonymous: false });
    birthdays.noteGift({ id: "g-2", from_user: BORA, to_user: ALI, item_ids: ["s2-color-dawn"], status: "delivered", anonymous: true }); // anonymous: not listed
    birthdays.noteGift({ id: "g-3", from_user: BORA, to_user: DENIZ, item_ids: ["s2-color-dawn"], status: "delivered", anonymous: false }); // not Deniz's day
    await new Promise((res) => setTimeout(res, 50));

    // ---- Gelen kutlamalar: the owner only, on the day
    fresh();
    r = await call("GET", "/mine", { as: AS.ali });
    assert.equal(r.status, 200);
    assert.equal(r.body.today, true);
    assert.deepEqual(r.body.items.map((i) => [i.kind, i.from.id]), [["gift", DENIZ], ["message", HAKAN], ["card", BORA]]);
    assert.equal(r.body.items[0].item.id, "s2-fx-gold");
    assert.equal(r.body.items[1].note, "İyi ki doğdun Ayşe, nice yıllara");
    assert.equal(r.body.celebrated, 3);
    assert.equal(r.body.gifts, 1);
    r = await call("GET", "/mine", { as: AS.deniz });
    assert.equal(r.body.today, false);
    assert.deepEqual(r.body.items, []);
    r = await call("GET", "/", { as: AS.ali });
    assert.equal(r.body.me.today, true);
    assert.equal(r.body.me.celebrated, 3);
    assert.equal(r.body.me.gifts, 1);

    // ---- morning sweeper
    clock = Date.parse("2026-12-19T05:00:00Z"); // 08:00 Istanbul
    let out = await notify.passOnce({ now: clock });
    assert.equal(out.outside, true);
    assert.equal(inApp.length, 0);
    clock = Date.parse("2026-12-19T07:00:00Z");
    out = await notify.passOnce({ now: clock });
    // Ayşe's friends: Bora (muted her) no, Cem (she blocked him) no, Deniz yes, Hakan yes. Gül is banned (not an owner).
    assert.deepEqual(inApp.map((n) => n.userId).sort(), [DENIZ, HAKAN].sort(), JSON.stringify(inApp.map((n) => n.userId)));
    assert.equal(inApp[0].type, "birthday_today");
    assert.equal(inApp.find((n) => n.userId === DENIZ).title, "Bugün Ayşe'nin doğum günü");
    assert.equal(pushes.find((p) => p.ids.includes(DENIZ)).p.texts("tr").title, "Bugün Ayşe'nin doğum günü");
    assert.equal(pushes.find((p) => p.ids.includes(HAKAN)).p.texts("tr").title, "Bugün bir arkadaşının doğum günü", "preview off = no name");
    assert.equal(pushes.find((p) => p.ids.includes(HAKAN)).p.avatar, null);
    out = await notify.passOnce({ now: clock + 60_000 });
    assert.equal(out.sent, 0, "once per friend per day");
    assert.equal(fake._tables.birthday_notices.rows.length, 2);
    assert.ok(notify.sleepFor(clock) > 0 && notify.sleepFor(clock) <= notify.MAX_SLEEP_MS);

    // ---- the next day nothing is "today" any more
    clock = Date.parse("2026-12-20T07:00:00Z");
    fresh();
    r = await call("GET", `/${ALI}/today`);
    assert.equal(r.status, 404);
    r = await call("POST", `/${ALI}/card`);
    assert.equal(r.status, 404);

    // ---- leap day: 29 Feb birthdays are on 28 Feb in 2027
    const row = fake._tables.users.rows.find((u) => u.id === DENIZ);
    row.birth_date = "2000-02-29";
    clock = Date.parse("2027-02-28T07:00:00Z");
    fresh();
    r = await call("GET", `/${DENIZ}/today`);
    assert.equal(r.status, 200, "28 Feb 2027 is Deniz's day");
    r = await call("GET", "/");
    assert.equal(r.body.friends.find((f) => f.user.id === DENIZ).birthday.today, true);

    shared.bannedUserIds.delete(GUL);
    console.log("birthdays.integration: all checks passed");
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
