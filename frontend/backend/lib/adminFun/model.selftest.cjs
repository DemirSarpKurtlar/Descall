"use strict";

// node backend/lib/adminFun/model.selftest.cjs
const assert = require("assert");
const M = require("./model");
const { compose } = require("./compose");

// 18 Dec 2026 (Friday) 21:14 Istanbul = 18:14 UTC.
const NOW = Date.parse("2026-12-18T18:14:00Z");

// ---- time helpers
assert.equal(M.istDay(NOW), "2026-12-18");
assert.equal(M.istHour(NOW), 21);
assert.equal(M.istDay(Date.parse("2026-12-18T21:30:00Z")), "2026-12-19", "after 00:00 Istanbul is the next day");
assert.equal(M.weekdayOf("2026-12-14"), 0, "Monday");
assert.equal(M.weekdayOf("2026-12-20"), 6, "Sunday");
assert.equal(M.toMs("2026-12-18 10:00:00"), Date.parse("2026-12-18T10:00:00Z"), "a zoneless timestamp is UTC");
assert.equal(M.toMs("2026-12-18T10:00:00+03:00"), Date.parse("2026-12-18T07:00:00Z"));
assert.equal(M.clampGoal("abc"), 50);
assert.equal(M.clampGoal(0), 1);
assert.equal(M.clampGoal(5e9), 100000);

// ---- signup history: record day, pace
const at = (iso) => ({ created_at: iso });
const users = [
  ...Array.from({ length: 65 }, (_, i) => at(`2026-11-17T${String(6 + (i % 12)).padStart(2, "0")}:00:00`)),
  ...Array.from({ length: 30 }, (_, i) => at(`2026-12-10T${String(9 + (i % 10)).padStart(2, "0")}:10:00`)),
  { created_at: "2026-12-11 09:00:00", signup_at: "2026-12-11T20:59:00Z" }, // signup_at wins: 23:59 Istanbul on the 11th
];
const h = M.signupHistory(users, { now: NOW });
assert.deepEqual(h.record, { count: 65, day: "2026-11-17" });
assert.equal(h.total, 96);
assert.equal(h.perDay.get("2026-12-11"), 1);
assert.equal(h.cumShare.length, 24);
assert.ok(Math.abs(h.cumShare[23] - 1) < 1e-9, "cumulative share ends at 1");
assert.equal(M.countBefore(users, Date.parse("2026-12-01T00:00:00Z")), 65);

// ---- thermometer
const today = (hh, mm = 0) => ({ created_at: `2026-12-18T${String(hh - 3).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00Z`, signup_source_group: hh % 2 ? "search" : "invite", signup_country: "TR" });
const recent = [
  ...Array.from({ length: 31 }, (_, i) => today(8 + Math.floor(i / 3), (i * 7) % 60)),
  // yesterday: 22 before 21:14, 5 after
  ...Array.from({ length: 22 }, (_, i) => ({ created_at: `2026-12-17T${String(5 + (i % 12)).padStart(2, "0")}:00:00Z` })),
  ...Array.from({ length: 5 }, () => ({ created_at: "2026-12-17T19:30:00Z" })),
];
const th = M.thermometer({ recent, history: h, goal: 50, now: NOW });
assert.equal(th.today, 31);
assert.equal(th.yesterdaySameTime, 22);
assert.equal(th.yesterdayTotal, 27);
assert.equal(th.delta, 9);
assert.deepEqual(th.milestones.map((m) => m.n), [10, 25, 50]);
assert.ok(th.milestones[0].at && th.milestones[1].at, "10 and 25 reached");
assert.equal(th.milestones[2].at, null);
assert.equal(th.milestones[2].left, 19);
assert.equal(th.record.count, 65);
assert.equal(th.reached, false);
assert.ok(th.forecast >= 31, "forecast never below today");
assert.equal(th.topSources.length, 2);
// goal below a milestone drops it; reaching the goal flags it
const small = M.thermometer({ recent, history: h, goal: 20, now: NOW });
assert.deepEqual(small.milestones.map((m) => m.n), [10, 20]);
assert.equal(small.reached, true);
// today beats the record
const big = M.thermometer({ recent, history: { ...h, record: { count: 30, day: "2026-11-17" } }, goal: 50, now: NOW });
assert.deepEqual(big.record, { count: 31, day: "2026-12-18", today: true });
// no history yet: linear pace, no record
const lin = M.thermometer({ recent, history: null, goal: 50, now: NOW });
assert.equal(lin.record, null);
assert.equal(lin.forecast, Math.round(31 / ((NOW - M.istDayStart("2026-12-18")) / 86400000)));
// too early to forecast
const early = M.thermometer({ recent: [], history: null, goal: 50, now: Date.parse("2026-12-17T22:30:00Z") });
assert.equal(early.forecast, null);

// ---- heatmap
const hours = [];
// 4 Saturdays (12, 5 Dec, 28 Nov, 21 Nov) at 23:00 with 10 people each; 4 Fridays 05:00 with 1.
for (const d of ["2026-12-12", "2026-12-05", "2026-11-28", "2026-11-21"]) for (let i = 0; i < 10; i += 1) hours.push({ day: d, hour: 23 });
for (const d of ["2026-12-11", "2026-12-04", "2026-11-27", "2026-11-20"]) hours.push({ day: d, hour: 5 });
hours.push({ day: "2026-11-01", hour: 23 }); // outside the 4 weeks
for (let i = 0; i < 3; i += 1) hours.push({ day: "2026-12-18", hour: 21 }); // today, now
for (const d of ["2026-12-11", "2026-12-04"]) for (let i = 0; i < 4; i += 1) hours.push({ day: d, hour: 21 });
const hm = M.heatmap(hours, { now: NOW });
assert.equal(hm.grid.length, 7);
assert.equal(hm.grid[5][23], 10, "Saturday 23:00 average");
assert.equal(hm.grid[4][5], 1);
assert.deepEqual(hm.peak, { dow: 5, hour: 23, avg: 10 });
assert.equal(hm.now.dow, 4, "Friday");
assert.equal(hm.now.hour, 21);
assert.equal(hm.now.count, 3);
assert.equal(hm.now.usual, 2, "(4 + 4) / 4 weeks");
// 14 of 60 minutes passed -> no % yet, only the count
assert.equal(hm.now.pct, null);
assert.equal(M.heatmap(hours, { now: NOW + 30 * 60000 }).now.pct, 150, "after half the hour: 3 / 2");
assert.equal(M.heatLevel(0, 10), 0);
assert.equal(M.heatLevel(1, 10), 1);
assert.equal(M.heatLevel(5, 10), 2);
assert.equal(M.heatLevel(7, 10), 3);
assert.equal(M.heatLevel(9, 10), 4);
assert.equal(M.heatmap([], { now: NOW }).peak, null);

// ---- streak league
const S = (a, b, count, last, extra = {}) => ({ user_a: a, user_b: b, count, best: count, last_day: last, ...extra });
const rows = [
  S("a", "b", 10, "2026-12-18", { best: 14 }),
  S("c", "d", 9, "2026-12-17"), // not done today -> risk
  S("e", "f", 8, "2026-12-18", { started_on: "2026-12-11" }),
  S("g", "h", 1, "2026-12-18", { started_on: "2026-12-18" }),
  S("i", "j", 0, "2026-12-16", { broken_count: 5 }), // broken yesterday (booked)
  S("k", "l", 4, "2026-12-16"), // broken yesterday (not booked yet)
];
const lg = M.streakLeague(rows, { now: NOW });
assert.equal(lg.active, 4);
assert.equal(lg.atRisk, 1);
assert.equal(lg.newToday, 1);
assert.equal(lg.brokenYesterday, 2);
assert.deepEqual(lg.leaders.map((l) => l.count), [10, 9, 8, 1]);
assert.equal(lg.leaders[0].atBest, false);
assert.equal(lg.leaders[0].best, 14);
assert.equal(lg.leaders[1].risk, true);
assert.equal(lg.leaders[1].endsInMs, Date.parse("2026-12-18T21:00:00Z") - NOW, "breaks at Istanbul midnight");
assert.equal(lg.leaders[0].endsInMs, null);

// pair person: names only when allowed
const full = M.pairPerson({ username: "ece", display_name: "ece y", avatar_url: "x" }, "a", { names: true });
assert.equal(full.name, "ece y");
assert.equal(full.initial, "E");
const masked = M.pairPerson({ username: "ilker", display_name: "ilker" }, "a", { names: false });
assert.deepEqual(Object.keys(masked).sort(), ["hue", "id", "initial"]);
assert.equal(masked.id, null);
assert.equal(masked.initial, "İ", "Turkish upper case");

// ---- small cards
assert.deepEqual(M.coinFlow([{ amount: 10, reason: "daily_claim" }, { amount: 30, reason: "message_activity" }, { amount: -15, reason: "shop_purchase" }]), { in: 40, out: 15, net: 25, rows: 3, topReason: "message_activity" });
const w = M.welcomeRadar(
  [{ id: "n1", created_at: "2026-12-18T17:50:00Z" }, { id: "n2", created_at: "2026-12-18T10:00:00Z" }, { id: "old", created_at: "2026-12-16T10:00:00Z" }],
  new Set(["n2"]),
  { now: NOW }
);
assert.deepEqual([w.day, w.lastHour, w.lonely], [2, 1, 1]);
const map = M.signupCountries(recent.concat([{ created_at: "2026-12-18T12:00:00Z", signup_country: "de" }, { created_at: "2026-12-18T12:00:00Z", signup_country: "??" }]), { now: NOW });
assert.deepEqual(map, { countries: 2, top: [{ cc: "TR", n: 31 }, { cc: "DE", n: 1 }] });

// ---- compose: privacy + owner gates
const fast = { at: NOW, recent, league: lg, people: { a: { username: "ece", display_name: "Ece" }, b: { username: "mert" } }, friends: new Set(), stories: { day: 4, views: 20 }, market: { week: 3, today: 0, last: null }, race: { pcHours: 159, render: 20, pc: 11 } };
const slow = { at: NOW, history: h, heat: hm, records: { peakOnline: { n: 57, day: "2026-11-24" }, longestCallSec: 53922 }, coins: M.coinFlow([]), badges: { week: 32 }, timeMachine: { now: 1462, ago30: 900 } };
const pub = compose({ fast, slow, goal: 50, canNames: false, isOwner: false, now: NOW });
assert.equal(pub.cards.race, null, "race is the owner's");
assert.equal(pub.goal.canEdit, false);
assert.equal(pub.streaks.names, false);
assert.equal(pub.streaks.leaders[0].people[0].name, undefined);
assert.ok(!JSON.stringify(pub).includes("ece"), "no names without the people section");
assert.ok(!/email/i.test(JSON.stringify(pub)));
const own = compose({ fast, slow, goal: 50, canNames: true, isOwner: true, now: NOW });
assert.equal(own.cards.race.pcHours, 159);
assert.equal(own.streaks.leaders[0].people[0].name, "Ece");
assert.equal(own.cards.records.signupDay.count, 65);
assert.deepEqual(own.soon, ["guess", "voiceRooms", "serverLeague"]);
// slow part missing: everything still answers
const partial = compose({ fast, slow: null, goal: 50, canNames: false, isOwner: false, now: NOW });
assert.equal(partial.heat, null);
assert.equal(partial.thermo.record, null);
assert.equal(partial.cards.records, null);
const empty = compose({ fast: null, slow: null, goal: undefined, canNames: false, isOwner: false, now: NOW });
assert.equal(empty.thermo, null);
assert.equal(empty.goal.value, 50);

console.log("adminFun model selftest: ok");
