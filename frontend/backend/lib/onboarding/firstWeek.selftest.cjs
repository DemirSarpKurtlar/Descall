"use strict";

// node backend/lib/onboarding/firstWeek.selftest.cjs
const assert = require("node:assert/strict");
const fw = require("./firstWeek");
const model = require("./model");

// ---- links
assert.equal(fw.handleOf("Deniz_Y!"), "deniz_y");
assert.equal(fw.slugFor("Deniz", "k7m2"), "deniz-k7m2");
assert.deepEqual(fw.parseSlug("deniz-k7m2"), { handle: "deniz", code: "k7m2" });
assert.deepEqual(fw.parseSlug("ali-veli-ab23"), { handle: "ali-veli", code: "ab23" });
assert.deepEqual(fw.parseSlug("k7m2"), { handle: "", code: "k7m2" });
assert.equal(fw.parseSlug("deniz-K7M!"), null);
assert.equal(fw.parseSlug("deniz-ab1"), null, "1 is not in the alphabet, 3 chars too short");
assert.equal(fw.parseSlug(""), null);
assert.equal(fw.cleanCode("AB23"), "ab23");
assert.equal(fw.cleanCode("ab"), null);
let seq = 0;
const code = fw.makeCode(() => (seq += 0.17) % 1);
assert.equal(code.length, 4);
assert.ok(/^[a-z2-9]+$/.test(code) && !/[01lio]/.test(code), "no look-alike characters");
assert.equal(fw.teamUrl("Deniz", "k7m2"), "https://descall.com/d/deniz-k7m2");

// ---- pair and team
const f = (id, daysAgo) => ({ id, since: new Date(Date.now() - daysAgo * model.DAY_MS).toISOString() });
assert.equal(fw.pickPair([]), null);
assert.equal(fw.pickPair([f("b", 1), f("a", 3)]), "a", "oldest friendship");
assert.equal(fw.pickPair([f("b", 1), f("a", 3)], { inviterId: "b" }), "b", "the inviter while a friend");
assert.equal(fw.pickPair([f("a", 3)], { inviterId: "x" }), "a", "inviter no longer a friend");
assert.deepEqual(fw.teamOf({ meId: "me", pairId: null }), ["me"]);
assert.deepEqual(
  fw.teamOf({ meId: "me", pairId: "p", myFriends: [f("p", 3), f("x", 1), f("y", 2), f("z", 1)], pairFriendIds: ["x", "y", "me"] }),
  ["me", "p", "y", "x"]
);
assert.equal(
  fw.teamOf({ meId: "me", pairId: "p", myFriends: [f("a", 1), f("b", 1), f("c", 1), f("d", 1)], pairFriendIds: ["a", "b", "c", "d"] }).length,
  fw.TEAM_MAX
);

// ---- anti-abuse
const sA = [{ deviceHash: "d1", ip: "88.1.1.1" }];
assert.equal(fw.sharesSignal(sA, [{ deviceHash: "d1", ip: "5.5.5.5" }]), true, "same device");
assert.equal(fw.sharesSignal(sA, [{ deviceHash: "d9", ip: "88.1.1.1" }]), true, "same network");
assert.equal(fw.sharesSignal(sA, [{ deviceHash: "d9", ip: "5.5.5.5" }]), false);
assert.equal(fw.sharesSignal([{ ip: "10.0.0.2" }], [{ ip: "10.0.0.2" }]), false, "private hops are not a signal");
const third = { first_message_at: "2026-12-01T10:00:00Z", active_sessions: [{ deviceHash: "d3", ip: "7.7.7.7" }] };
assert.equal(fw.teamRewardable(third, { me: { active_sessions: sA }, pair: { active_sessions: [] } }), true);
assert.equal(fw.teamRewardable({ ...third, first_message_at: null }), false, "no real message yet");
assert.equal(fw.teamRewardable({ ...third, suspicious_signup: true }), false);
assert.equal(fw.teamRewardable({ ...third, is_banned: true }), false);
assert.equal(fw.teamRewardable({ ...third, active_sessions: [{ deviceHash: "d1" }] }, { me: { active_sessions: sA } }), false, "same device as me");
assert.equal(
  fw.teamRewardable({ ...third, active_sessions: [{ ip: "9.9.9.9" }] }, { pair: { active_sessions: [{ ip: "9.9.9.9" }] } }),
  false,
  "same network as the pair"
);

// ---- reach
assert.equal(fw.isDesktopAppSession({ device: "Descall Desktop" }), true);
assert.equal(fw.isDesktopAppSession({ userAgent: "Mozilla/5.0 Descall-Electron/4.2.4 Electron/45.2.3" }), true);
assert.equal(fw.isDesktopAppSession({ userAgent: "Mozilla/5.0 Chrome/130" }), false);
assert.equal(fw.reachDone({ sessions: [{ device: "Chrome on Windows" }] }), false);
assert.equal(fw.reachDone({ sessions: [], hasPush: true }), true);
assert.equal(fw.reachDone({ sessions: [{ device: "Descall Desktop" }] }), true);

// ---- evening plan (Istanbul is UTC+3)
const at1700 = Date.parse("2026-12-04T17:00:00+03:00");
const p21 = fw.planStart(21, at1700);
assert.equal(new Date(p21.at).toISOString(), "2026-12-04T18:00:00.000Z");
assert.equal(p21.tomorrow, false);
assert.equal(fw.planStart(19, at1700), null, "only 20 / 21 / 22");
const late = fw.planStart(20, Date.parse("2026-12-04T23:00:00+03:00"));
assert.equal(new Date(late.at).toISOString(), "2026-12-05T17:00:00.000Z", "past its grace: tomorrow");
assert.equal(late.tomorrow, true);
assert.equal(fw.remindAt(p21.at), p21.at - 15 * 60_000);
assert.equal(fw.pairKey("b", "a"), "a:b");
const plan = { user_a: "a", user_b: "b", starts_at: new Date(p21.at).toISOString(), remind_a: true, remind_b: true };
assert.deepEqual(fw.dueReminders(plan, p21.at - 20 * 60_000), [], "too early");
assert.deepEqual(fw.dueReminders(plan, p21.at - 14 * 60_000), [
  { userId: "a", otherId: "b" },
  { userId: "b", otherId: "a" },
]);
assert.deepEqual(fw.dueReminders({ ...plan, remind_b: false }, p21.at - 10 * 60_000), [{ userId: "a", otherId: "b" }]);
assert.deepEqual(fw.dueReminders({ ...plan, reminded_at: "x" }, p21.at - 10 * 60_000), [], "sent once");
assert.deepEqual(fw.dueReminders(plan, p21.at + 30 * 60_000), [], "too late to remind");
assert.equal(fw.planLive(plan, p21.at + 60 * 60_000), true);
assert.equal(fw.planLive(plan, p21.at + 2 * 60 * 60_000), false);
assert.equal(fw.planLive({ ...plan, cancelled_at: "x" }, p21.at), false);

// ---- live link line
const t = Date.now();
assert.deepEqual(fw.linkLive({ opens: 2, startedAt: new Date(t - 60_000).toISOString(), now: t }), { opens: 2, signingUp: true });
assert.equal(fw.linkLive({ opens: 2, startedAt: new Date(t - 20 * 60_000).toISOString(), now: t }).signingUp, false, "old start");
assert.equal(
  fw.linkLive({ opens: 2, startedAt: new Date(t - 60_000).toISOString(), lastJoinAt: new Date(t - 1000).toISOString(), now: t }).signingUp,
  false,
  "already joined"
);
assert.equal(fw.linkLive({ opens: -3 }).opens, 0);

// ---- tanıdıklar
const users = new Map([
  ["ece", { id: "ece" }],
  ["burak", { id: "burak" }],
  ["selin", { id: "selin" }],
  ["gizli", { id: "gizli", profile_visible_to: "friends" }],
  ["kapali", { id: "kapali", allow_friend_requests: false }],
  ["banli", { id: "banli", is_banned: true }],
  ["blok", { id: "blok" }],
  ["yakin", { id: "yakin" }],
]);
const ranked = fw.rankTanidiklar(
  [
    { id: "selin", viaPair: false, mutualServers: 1 },
    { id: "burak", viaPair: true, mutualServers: 0 },
    { id: "ece", viaPair: true, mutualServers: 2 },
    { id: "gizli", viaPair: true, mutualServers: 3 },
    { id: "kapali", viaPair: true, mutualServers: 3 },
    { id: "banli", viaPair: true, mutualServers: 3 },
    { id: "blok", viaPair: true, mutualServers: 3 },
    { id: "yakin", viaPair: true, mutualServers: 3 },
    { id: "ece", viaPair: true, mutualServers: 2 },
    { id: "yok", viaPair: true, mutualServers: 3 },
  ],
  { exclude: ["yakin"], blocked: ["blok"], users }
);
assert.deepEqual(ranked.map((r) => r.id), ["ece", "burak", "selin"]);
assert.equal(fw.rankTanidiklar([{ id: "ece", viaPair: false, mutualServers: 0 }], { users }).length, 0, "a stranger with nothing in common");

// ---- facts and pay rules
const facts = fw.planFacts({ friends: [f("p", 1)], firstHelloAt: null, team: ["me", "p"], voice: false, reach: true });
assert.deepEqual(facts, { friend: true, first_message: false, team: false, voice: false, reach: true });
assert.equal(fw.payable("friend", { facts, onlyAutoFriends: true }), false, "an invite's own friendship waits for a real message");
assert.equal(fw.payable("friend", { facts: { ...facts, first_message: true }, onlyAutoFriends: true }), true);
assert.equal(fw.payable("friend", { facts, onlyAutoFriends: false }), true);
assert.equal(fw.payable("team", { facts: { ...facts, team: true }, thirdRewardable: false }), false);
assert.equal(fw.payable("team", { facts: { ...facts, team: true }, thirdRewardable: true }), true);
assert.equal(fw.payable("reach", { facts }), true);
assert.equal(fw.payable("voice", { facts }), false);

console.log("onboarding firstWeek.selftest: ok");
