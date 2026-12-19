"use strict";

/**
 * Descall Yılın (routes/yearRecap.js under /api/year, routes/adminYearRecap.js) over real HTTP
 * with an in-memory database: not ready before the migration, outside the window, the owner
 * view (live friend filter: unfriended, blocked either way, banned, hidden), seen / dismiss /
 * shared once, the friend line (only friends on the live top 3 of a SHARED recap; strangers,
 * blocked, not on the list = 404), prefs, the story year flag, admin status + owner-only run,
 * and that no response carries anything but numbers, names and emoji.
 */

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
process.env.NODE_ENV = "test";

const assert = require("node:assert/strict");
const http = require("http");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const AYSE = U(1); // owner of the recap
const MERT = U(2); // friend #1
const ZEYNEP = U(3); // friend #2, chose hide_me
const CAN = U(4); // friend #3
const DENIZ = U(5); // was a friend, unfriended
const ECE = U(6); // stranger
const ADMIN = U(7); // owner admin account
const STAFF = U(8); // admin, not owner
const S1 = U(20);

const user = (id, username, extra = {}) => ({ id, username, display_name: username[0].toUpperCase() + username.slice(1), avatar_url: `https://cdn.example/${username}.png`, active_sessions: [{ id: `s-${id}` }], blocked_users: [], language: "tr", is_banned: false, deleted_at: null, ...extra });
const fr = (a, b) => ({ id: `f-${a}-${b}`, user_id: a, friend_id: b, status: "accepted" });

const recapData = {
  v: 1, year: 2026, activeDays: 210,
  voice: { minutes: 18432, months: Array(12).fill(1536), longestMin: 200 },
  msg: { total: 24918, months: Array(12).fill(2000), busyDay: "2026-05-18", busyCount: 612 },
  first: { at: "2026-01-01T00:03", kind: "dm", peer: MERT, group: null },
  hours: Array.from({ length: 24 }, (_, i) => (i === 23 ? 900 : 40)), week: [1, 2, 3, 4, 9, 2, 1], peakHour: 23, peakDay: 4, nightPct: 41,
  friends: [
    { id: DENIZ, minutes: 9000, dm: 10, longestMin: 50 },
    { id: MERT, minutes: 4210, dm: 900, longestMin: 120 },
    { id: ZEYNEP, minutes: 2980, dm: 300, longestMin: 60 },
    { id: CAN, minutes: 1745, dm: 100, longestMin: 40 },
    { id: ECE, minutes: 500, dm: 5, longestMin: 5 },
  ],
  streak: { days: 87, with: MERT, from: "2026-03-03", to: "2026-05-28" },
  reactions: [{ e: "😂", n: 1204 }],
  servers: { joined: 9, ids: [S1], topId: S1, topHours: 112 },
  badges: ["ekim29"], coins: 8640, stories: { count: 23, bestViews: 31, bestDay: "2026-10-31" },
};

const seed = () => ({
  users: [
    user(AYSE, "ayse"), user(MERT, "mert"), user(ZEYNEP, "zeynep"), user(CAN, "can"), user(DENIZ, "deniz"), user(ECE, "ece"),
    user(ADMIN, "admin", { is_admin: true }), user(STAFF, "staff", { is_admin: true }),
  ],
  friendships: [fr(AYSE, MERT), fr(ZEYNEP, AYSE), fr(AYSE, CAN)],
  user_year_recap: [{ user_id: AYSE, year: 2026, status: "ready", data: recapData, computed_at: "2026-12-15T01:00:00Z", notify_at: "2026-12-15T18:40:00Z", notified_at: null, seen_at: null, dismissed_at: null, shared_at: null }],
  year_recap_prefs: [{ user_id: ZEYNEP, hide_me: true, updated_at: "2026-12-15T00:00:00Z" }],
  year_recap_runs: [],
  story_year_counts: [],
  server_members: [{ server_id: S1, user_id: AYSE }],
  servers: [{ id: S1, name: "Gece Kulübü" }],
  group_members: [],
  groups: [],
});

const fake = createFakeSupabase(seed());
const rpcCalls = [];
fake.rpc = async (name, args) => {
  rpcCalls.push({ name, args });
  return { data: null, error: null };
};
const unmigrated = createFakeSupabase(seed(), { missingTables: ["user_year_recap", "year_recap_prefs", "year_recap_runs", "story_year_counts"] });
const supabasePath = require.resolve("../db/supabase");
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const express = require("express");
const { signToken } = require("../config/jwt");
const shared = require("../runtime/sharedState");
const year = require("../lib/yearRecap");
const store = require("../lib/yearRecap/store");
const batch = require("../lib/yearRecap/batch");

let clock = Date.parse("2026-12-16T10:00:00Z");
const friendsOf = async (id) => {
  const out = [];
  for (const r of fake._tables.friendships.rows) if (r.status === "accepted" && (r.user_id === id || r.friend_id === id)) out.push(r.user_id === id ? r.friend_id : r.user_id);
  return out;
};
const blocks = new Map(); // id -> Set
year.configure({ now: () => clock, friendsOf, blockedSet: async (id) => blocks.get(id) || new Set() });
batch.configure({ now: () => clock });

const tok = (id, name) => `Bearer ${signToken({ id, username: name, sid: `s-${id}` })}`;
const AS = { ayse: [AYSE, "ayse"], mert: [MERT, "mert"], zeynep: [ZEYNEP, "zeynep"], can: [CAN, "can"], deniz: [DENIZ, "deniz"], ece: [ECE, "ece"], admin: [ADMIN, "admin"], staff: [STAFF, "staff"] };

async function main() {
  const app = express();
  app.use("/api/year", require("../routes/yearRecap"));
  // The admin router is mounted bare here: requireAuth + requireAdmin + step-up + section are
  // covered by their own tests; this one checks the owner gate and the audit entry.
  const adminRouter = express.Router();
  adminRouter.use(require("../middleware/auth").requireAuth);
  adminRouter.use(require("../routes/adminYearRecap"));
  app.use("/api/admin", adminRouter);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const call = async (method, path, { body, as = AS.ayse } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json", ...(as ? { Authorization: tok(as[0], as[1]) } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : {} };
  };

  try {
    let r = await call("GET", "/year", { as: null });
    assert.equal(r.status, 401);

    // ---- before the migration
    store.setDbForTests(unmigrated);
    r = await call("GET", "/year");
    assert.equal(r.status, 200);
    assert.equal(r.body.ready, false);
    assert.equal(r.body.recap, null);
    r = await call("POST", "/year/seen");
    assert.equal(r.status, 503);
    assert.equal(r.body.code, "not_ready");
    r = await call("GET", "/year/prefs");
    assert.deepEqual(r.body, { ready: false, hideMe: false });
    r = await call("GET", "/admin/year-recap", { as: AS.admin });
    assert.equal(r.body.ready, false);
    store.setDbForTests(fake);

    // ---- outside the window
    clock = Date.parse("2026-12-10T10:00:00Z");
    r = await call("GET", "/year");
    assert.deepEqual(r.body, { ready: true, available: false, recap: null });
    clock = Date.parse("2027-02-02T10:00:00Z");
    r = await call("GET", "/year");
    assert.equal(r.body.available, false);
    r = await call("POST", "/year/seen");
    assert.equal(r.status, 404);
    clock = Date.parse("2026-12-16T10:00:00Z");

    // ---- someone without a summary
    r = await call("GET", "/year", { as: AS.ece });
    assert.deepEqual(r.body, { ready: true, available: true, recap: null });

    // ---- owner view
    r = await call("GET", "/year");
    assert.equal(r.status, 200);
    const v = r.body;
    assert.equal(v.name, "Ayse");
    assert.equal(v.year, 2026);
    assert.equal(v.slides.length, 12);
    // Deniz is no longer a friend, Ece never was: Mert, Zeynep (hidden), Can
    assert.deepEqual(v.friends.map((f) => f.id), [MERT, null, CAN]);
    assert.equal(v.friends[1].hidden, true);
    assert.equal(v.friends[1].minutes, 2980);
    assert.equal(v.first.to.name, "Mert");
    assert.equal(v.streak.with.name, "Mert");
    assert.equal(v.servers.top.name, "Gece Kulübü");
    assert.equal(v.persona.key.length > 0, true);
    const raw = JSON.stringify(v);
    for (const id of [DENIZ, ECE, ZEYNEP]) assert.ok(!raw.includes(id), `no ${id}`);
    assert.ok(!raw.includes("Zeynep"));

    // blocked either way drops the friend at once
    blocks.set(CAN, new Set([AYSE]));
    year.invalidate(AYSE);
    r = await call("GET", "/year");
    assert.deepEqual(r.body.friends.map((f) => f.id), [MERT, null]);
    blocks.delete(CAN);
    // banned friends drop too
    shared.bannedUserIds.add(MERT);
    r = await call("GET", "/year");
    assert.deepEqual(r.body.friends.map((f) => f.id), [null, CAN]);
    assert.equal(r.body.first.to, null);
    assert.equal(r.body.streak.with, null);
    shared.bannedUserIds.delete(MERT);

    // ---- seen / dismiss / shared: once
    r = await call("POST", "/year/seen");
    assert.deepEqual(r.body, { ok: true, changed: true });
    r = await call("POST", "/year/seen");
    assert.deepEqual(r.body, { ok: true, changed: false });
    r = await call("POST", "/year/dismiss");
    assert.equal(r.body.changed, true);
    r = await call("GET", "/year");
    assert.equal(r.body.seen, true);
    assert.equal(r.body.dismissed, true);
    assert.equal(r.body.shared, false);
    r = await call("POST", "/year/seen", { as: AS.ece });
    assert.deepEqual(r.body, { ok: true, changed: false }); // nothing to mark

    // ---- friend line: not before the owner shared
    r = await call("GET", `/year/about/${AYSE}`, { as: AS.mert });
    assert.equal(r.status, 404);
    r = await call("POST", "/year/shared");
    assert.equal(r.body.changed, true);
    r = await call("GET", `/year/about/${AYSE}`, { as: AS.mert });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { ok: true, owner: { name: "Ayse", username: "ayse" }, rank: 1, minutes: 4210, dm: 900 });
    r = await call("GET", `/year/about/${AYSE}`, { as: AS.can });
    assert.equal(r.body.rank, 3);
    // stranger, ex-friend, self, bad id, blocked
    for (const as of [AS.ece, AS.deniz, AS.ayse]) {
      r = await call("GET", `/year/about/${AYSE}`, { as });
      assert.equal(r.status, 404, as[1]);
    }
    r = await call("GET", "/year/about/not-an-id", { as: AS.mert });
    assert.equal(r.status, 404);
    blocks.set(AYSE, new Set([MERT]));
    r = await call("GET", `/year/about/${AYSE}`, { as: AS.mert });
    assert.equal(r.status, 404);
    blocks.delete(AYSE);
    // a friend who is not on the list
    r = await call("GET", `/year/about/${MERT}`, { as: AS.ayse });
    assert.equal(r.status, 404);

    // ---- prefs
    r = await call("GET", "/year/prefs", { as: AS.mert });
    assert.deepEqual(r.body, { ready: true, hideMe: false });
    r = await call("PUT", "/year/prefs", { as: AS.mert, body: { hideMe: "yes" } });
    assert.equal(r.status, 400);
    r = await call("PUT", "/year/prefs", { as: AS.mert, body: { hideMe: true } });
    assert.deepEqual(r.body, { ok: true, hideMe: true });
    year.invalidate(AYSE);
    r = await call("GET", "/year");
    assert.deepEqual(r.body.friends.map((f) => f.id), [null, null, CAN]);

    // ---- story year flag: only the owner of a ready recap
    assert.equal(await year.hasReady(AYSE), true);
    assert.equal(await year.hasReady(ECE), false);
    const SM = require("../lib/stories/model");
    assert.deepEqual(SM.normalizeBody("photo", { year: true }).body, { year: true });
    assert.deepEqual(SM.normalizeBody("photo", { year: "1" }).body, {});
    // story counter: inside the period only
    rpcCalls.length = 0;
    year.noteStory(AYSE, Date.parse("2026-06-01T10:00:00Z"));
    year.noteStory(AYSE, Date.parse("2026-12-15T10:00:00Z"));
    await new Promise((res) => setTimeout(res, 20));
    assert.deepEqual(rpcCalls.map((c) => c.name), ["year_recap_note_story"]);
    await year.noteStoryViews(AYSE, 12, Date.parse("2026-10-31T10:00:00Z"));
    assert.equal(rpcCalls[1].args.p_views, 12);

    // ---- admin: status for ops admins, run for the owner only
    r = await call("GET", "/admin/year-recap", { as: AS.admin });
    assert.equal(r.status, 200);
    assert.equal(r.body.ready, true);
    assert.equal(r.body.counts.ready, 1);
    r = await call("POST", "/admin/year-recap/run", { as: AS.staff, body: { reset: true } });
    assert.equal(r.status, 403);
    assert.equal(r.body.code, "owner_only");
    const before = shared.state?.audit?.length ?? null;
    r = await call("POST", "/admin/year-recap/run", { as: AS.admin, body: { reset: true } });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { ok: true, reset: true });
    if (before != null) assert.equal(shared.state.audit.length, before + 1);
    r = await call("GET", "/admin/year-recap", { as: AS.admin });
    assert.equal(r.body.run.usersDone, 0);
    assert.equal(r.body.run.finishedAt, null);
    clock = Date.parse("2026-12-10T10:00:00Z");
    r = await call("POST", "/admin/year-recap/run", { as: AS.admin, body: {} });
    assert.equal(r.status, 409);

    console.log("yearRecap integration ok");
  } finally {
    server.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
