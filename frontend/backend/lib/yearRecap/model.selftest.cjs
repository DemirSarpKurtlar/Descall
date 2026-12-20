"use strict";
// node backend/lib/yearRecap/model.selftest.cjs
const assert = require("node:assert/strict");
const M = require("./model");

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const D = "44444444-4444-4444-8444-444444444444";
const S1 = "55555555-5555-4555-8555-555555555555";
const ME = "99999999-9999-4999-8999-999999999999";

const hours = Array.from({ length: 24 }, (_, i) => (i === 23 ? 500 : 10));
const facts = {
  activeDays: 120,
  msg: {
    total: 24918,
    months: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120],
    hours,
    week: [1, 2, 3, 4, 9, 2, 1],
    busy: { day: "2026-05-18", n: 612 },
    first: { at: "2026-01-01T00:03", kind: "dm", peer: A, group: null },
  },
  voice: { seconds: 18432 * 60 + 30, months: Array(12).fill(600), hours: Array(24).fill(0), week: Array(7).fill(0), longest: 7200 },
  peers: [
    { id: B, dm: 50, dmCalls: 60 * 1000, longest: 600, group: 0 },
    { id: A, dm: 900, dmCalls: 60 * 4000, longest: 3600, group: 60 * 210 },
    { id: C, dm: 10, dmCalls: 0, longest: 0, group: 0 },
    { id: D, dm: 0, dmCalls: 0, longest: 0, group: 0 },
    { id: "not-a-uuid", dm: 999 },
  ],
  servers: { joined: 9, ids: [S1, "x"], top: { id: S1, seconds: 112 * 3600 + 5 } },
  reactions: [{ e: "<:pog:123>", n: 9999 }, { e: "😂", n: 1204 }, { e: ":ds-logo:", n: 50 }, { e: "❤️", n: 800 }, { e: "abc", n: 7 }, { e: "🔥", n: 100 }, { e: "👍", n: 90 }],
  badges: ["ekim29", "seri100", "BAD ID"],
  coins: 8640,
  streak: { best: 87, with: A, show: true, pair: { count: 87, best: 87, startedOn: "2026-03-03", lastDay: "2026-05-28" } },
  stories: { counted: 5, live: 2, bestViews: 31, bestAt: "2026-10-31T19:00:00Z" },
};

// period / availability
assert.equal(M.YEAR, 2026);
assert.equal(M.isAvailable(Date.parse("2026-12-14T20:59:00Z")), false);
assert.equal(M.isAvailable(Date.parse("2026-12-14T21:00:00Z")), true);
assert.equal(M.isAvailable(Date.parse("2027-01-31T20:59:00Z")), true);
assert.equal(M.isAvailable(Date.parse("2027-01-31T21:00:00Z")), false);

// emoji filter
assert.equal(M.isPlainEmoji("😂"), true);
assert.equal(M.isPlainEmoji("❤️"), true);
assert.equal(M.isPlainEmoji("<:pog:123>"), false);
assert.equal(M.isPlainEmoji(":ds-logo:"), false);
assert.equal(M.isPlainEmoji("abc"), false);

const r = M.buildRecap(facts);
assert.equal(r.voice.minutes, 18432);
assert.equal(r.msg.total, 24918);
assert.equal(r.msg.busyDay, "2026-05-18");
assert.equal(r.peakHour, 23);
assert.equal(r.peakDay, 4); // Friday
assert.ok(r.nightPct > 0);
assert.deepEqual(r.first, { at: "2026-01-01T00:03", kind: "dm", peer: A, group: null });
assert.deepEqual(r.friends.map((f) => f.id), [A, B, C]); // D had nothing, bad id dropped
assert.equal(r.friends[0].minutes, 4210);
assert.deepEqual(r.reactions.map((x) => x.e), ["😂", "❤️", "🔥"]);
assert.deepEqual(r.badges, ["ekim29", "seri100"]);
assert.deepEqual(r.servers, { joined: 9, ids: [S1], topId: S1, topHours: 112 });
assert.deepEqual(r.streak, { days: 87, with: A, from: "2026-03-03", to: "2026-05-28" });
assert.deepEqual(r.stories, { count: 5, bestViews: 31, bestDay: "2026-10-31" });
// nothing text-like survives
assert.ok(!JSON.stringify(r).includes("abc"));

// a broken streak whose length matches is dated from the broken chain
const r2 = M.buildRecap({ ...facts, streak: { best: 5, with: A, pair: { count: 1, brokenStartedOn: "2026-02-01", brokenLastDay: "2026-02-05" } } });
assert.deepEqual(r2.streak, { days: 5, with: A, from: "2026-02-01", to: "2026-02-05" });
// a streak below 3 days is not shown
assert.equal(M.buildRecap({ ...facts, streak: { best: 2, with: A } }).streak, null);

// slides: all 12 for a full recap; empty numbers skip their slide
assert.equal(M.slidesFor(r).length, 12);
assert.equal(M.durationMs(M.slidesFor(r)), 69800);
const empty = M.buildRecap({ activeDays: 12 });
assert.deepEqual(M.slidesFor(empty), ["intro", "persona", "summary"]);
assert.deepEqual(M.slidesFor(r, { friendsShown: 0 }).includes("friends"), false);

// notice time: busiest 23:00 -> clamp 22 -> 21:40 Istanbul = 18:40Z, first day 15 Dec
assert.equal(new Date(M.notifyAtFor(r, Date.parse("2026-12-15T08:00:00Z"))).toISOString(), "2026-12-15T18:40:00.000Z");
// after that time on the same day -> next day
assert.equal(new Date(M.notifyAtFor(r, Date.parse("2026-12-16T19:00:00Z"))).toISOString(), "2026-12-17T18:40:00.000Z");
// morning person -> 10:00 clamp -> 09:40 Istanbul, but never before 15 Dec 20:00
const early = { ...r, peakHour: 6 };
assert.equal(new Date(M.notifyAtFor(early, Date.parse("2026-12-15T00:00:00Z"))).toISOString(), "2026-12-16T06:40:00.000Z");
assert.equal(M.notifyAtFor(r, Date.parse("2027-02-01T00:00:00Z")), null);

assert.deepEqual(M.nextMilestone(87), { at: 100, left: 13 });
assert.equal(M.nextMilestone(1000), null);

// owner view: live friend filter
const people = new Map([
  [A, { id: A, username: "mert", display_name: "Mert", avatar_url: "https://x/a.png" }],
  [B, { id: B, username: "zeynep", display_name: "Zeynep", avatar_url: "http://insecure" }],
  [C, { id: C, username: "can", display_name: "Can", is_banned: true }],
]);
const row = { data: r, seen_at: null };
const ctx = { me: { username: "ayse", display_name: "Ayşe" }, people, friendIds: new Set([A, B, C]), blocked: new Set(), hiddenIds: new Set(), servers: new Map([[S1, { id: S1, name: "Gece Kulübü" }]]), groups: new Map() };
const v = M.ownerView(row, ctx, Date.parse("2026-12-20T00:00:00Z"));
assert.equal(v.name, "Ayşe");
assert.deepEqual(v.friends.map((f) => f.name), ["Mert", "Zeynep"]); // banned Can dropped
assert.equal(v.friends[1].avatarUrl, null); // http avatar dropped
assert.equal(v.first.to.name, "Mert");
assert.equal(v.streak.with.name, "Mert");
assert.deepEqual(v.streak.next, { at: 100, left: 13 });
assert.equal(v.servers.top.name, "Gece Kulübü");
assert.equal(v.servers.top.hours, 112);
assert.equal(v.servers.tiles.length, 1);
assert.equal(v.persona.key.length > 0, true);
assert.equal(v.available, true);
assert.equal(v.slides.length, 12);

// unfriended / blocked people disappear; hidden ones stay anonymous
const v2 = M.ownerView(row, { ...ctx, friendIds: new Set([B]), blocked: new Set([B]) });
assert.deepEqual(v2.friends, []);
assert.equal(v2.first.to, null);
assert.equal(v2.streak.with, null);
assert.ok(!v2.slides.includes("friends"));
const v3 = M.ownerView(row, { ...ctx, hiddenIds: new Set([A]) });
assert.equal(v3.friends[0].hidden, true);
assert.equal(v3.friends[0].name, null);
assert.equal(v3.friends[0].minutes, 4210);
// a server the owner left is not named
const v4 = M.ownerView(row, { ...ctx, servers: new Map() });
assert.equal(v4.servers.top, null);
assert.deepEqual(v4.servers.tiles, []);

// about view: only the friend themselves, only while on the top 3
assert.deepEqual(M.aboutView(row, A, ctx), { rank: 1, minutes: 4210, dm: 900 });
assert.deepEqual(M.aboutView(row, B, ctx), { rank: 2, minutes: 1000, dm: 50 });
assert.equal(M.aboutView(row, C, ctx), null); // banned
assert.equal(M.aboutView(row, D, ctx), null); // not in the list
assert.equal(M.aboutView(row, ME, ctx), null);
assert.equal(M.aboutView(row, A, { ...ctx, friendIds: new Set([B]) }), null);

// limiter
const lim = M.createLimiter({ windowMs: 1000, max: 2 });
assert.equal(lim.take("a", 0), true);
assert.equal(lim.take("a", 1), true);
assert.equal(lim.take("a", 2), false);
assert.equal(lim.take("a", 1001), true);

assert.equal(M.firstLetter("  ışık"), "I");
assert.equal(M.firstLetter(""), "?");

console.log("yearRecap model selftest ok");
