// node src/lib/inviteLadder.selftest.mjs
import assert from "node:assert/strict";
import {
  buildLadder,
  celebrationOf,
  composeShareText,
  cleanShareBody,
  conditionKey,
  friendList,
  friendRow,
  readShareBody,
  ruleLines,
  setNameOf,
  stepChips,
  stepLine,
  trackFill,
  writeShareBody,
  SHARE_MAX,
} from "./inviteLadder.js";

const item = (key, category, tr) => ({ id: `id-${key}`, key, category, name: { tr, en: tr } });
const DATA = {
  rules: { version: 2, inviterReward: 100, inviteeReward: 50, requireFirstMessage: true, returnAfterHours: 24, returnWindowHours: 72, monthlyCap: 20, minInviterAgeDays: 7, sameDeviceReview: true },
  milestones: {
    count: 2,
    next: 3,
    list: [
      { at: 3, amount: 250, kind: "badge", reached: false, items: [item("badge", "profile_badge", "Bağlantı")] },
      { at: 5, amount: 400, kind: "badge", reached: false, items: [], isNew: true },
      { at: 10, amount: 750, kind: "frame", reached: false, items: [item("frame", "avatar_frame", "Köprü")] },
      { at: 25, amount: 2000, kind: "banner", reached: false, items: [item("banner", "banner", "Halka"), item("glow", "name_effect", "Halka Parıltısı")] },
    ],
  },
  badgeSteps: [{ id: "dost", at: 10 }],
  inviterAge: { minDays: 7, ok: false, from: "2026-12-19T00:00:00Z" },
};

// ---- the draft's ladder: 1 - 3 - 5 - 10 - 25, 2 friends active
const L = buildLadder(DATA);
assert.deepEqual(L.steps.map((s) => s.at), [1, 3, 5, 10, 25]);
assert.deepEqual(L.steps.map((s) => s.state), ["done", "now", "next", "next", "next"]);
assert.equal(L.steps[0].perFriend, true);
assert.equal(L.steps[0].amount, 100, "step 1 = rules.inviterReward, never hard-coded");
assert.equal(L.nextAt, 3);
assert.equal(L.nextLeft, 1);
assert.equal(L.steps[2].isNew, true);
assert.deepEqual(L.progress, { count: 2, target: 3, pct: 2 / 3 });
// Track: left 10 %, width 80 %, fill 27 % (as drawn).
assert.ok(Math.abs(L.track.left - 0.1) < 1e-9);
assert.ok(Math.abs(L.track.width - 0.8) < 1e-9);
assert.ok(Math.abs(L.track.fill - 0.27) < 1e-9, `fill ${L.track.fill}`);
// Dost joins the 10 step.
assert.deepEqual(L.steps[3].rewards.map((r) => r.type), ["item", "badge"]);

// ---- without the 5th step (rules v1) and with dost switched off
const v1 = { ...DATA, milestones: { ...DATA.milestones, list: DATA.milestones.list.filter((m) => m.at !== 5) }, badgeSteps: [] };
const L1 = buildLadder(v1);
assert.deepEqual(L1.steps.map((s) => s.at), [1, 3, 10, 25]);
assert.deepEqual(L1.steps[2].rewards.map((r) => r.key), ["frame"]);
// A badge step at a count without a milestone is its own step.
const L2 = buildLadder({ ...v1, badgeSteps: [{ id: "dost", at: 7 }] });
assert.deepEqual(L2.steps.map((s) => s.at), [1, 3, 7, 10, 25]);
assert.equal(L2.steps[2].amount, 0);
// No per-friend reward -> no synthetic first step.
assert.deepEqual(buildLadder({ ...v1, rules: { ...v1.rules, inviterReward: 0 } }).steps.map((s) => s.at), [3, 10, 25]);
// Empty data never throws.
assert.deepEqual(buildLadder(null).steps, []);
assert.equal(buildLadder({}).allDone, false);

// All done.
const done = buildLadder({ ...DATA, milestones: { ...DATA.milestones, count: 30 } });
assert.equal(done.allDone, true);
assert.equal(done.next, null);
assert.ok(Math.abs(done.track.fill - done.track.width) < 1e-9);
assert.equal(done.progress.target, null);
// Zero friends: nothing filled, step 1 is "now".
const zero = buildLadder({ ...DATA, milestones: { ...DATA.milestones, count: 0 } });
assert.equal(zero.steps[0].state, "now");
assert.equal(zero.track.fill, 0);
assert.equal(trackFill([], 0).fill, 0);

// ---- chips: items / badges first, coin last, at most two
assert.deepEqual(stepChips(L.steps[0]).map((c) => c.icon), ["coin"]);
assert.deepEqual(stepChips(L.steps[1]).map((c) => c.icon), ["badge", "coin"]);
assert.deepEqual(stepChips(L.steps[2]).map((c) => c.icon), ["coin"]);
assert.deepEqual(stepChips(L.steps[3]).map((c) => c.icon), ["frame", "badge"]);
const halka = stepChips(L.steps[4]);
assert.deepEqual(halka.map((c) => c.icon), ["banner", "glow"]);
assert.equal(halka[0].short, null);
assert.equal(halka[1].short, "glow", "the second item of a set shows its kind (Parıltı)");

// ---- lines
assert.equal(setNameOf(L.steps[4].rewards), "Halka");
assert.equal(setNameOf(L.steps[3].rewards), null);
assert.deepEqual(stepLine(L.steps[0]), { key: "ivl.step.perFriend", vars: { amount: 100 } });
const l3 = stepLine(L.steps[1]);
assert.equal(l3.long, true);
assert.deepEqual(l3.parts.map((p) => p.kind), ["item"]);
const l10 = stepLine(L.steps[3]);
assert.equal(l10.long, false);
assert.deepEqual(l10.parts.map((p) => p.kind), ["item", "badge"]);
assert.deepEqual(stepLine(L.steps[4]).parts, [{ kind: "set", name: "Halka" }]);
assert.deepEqual(stepLine(L.steps[2]).parts, []);

// ---- friend rows
assert.deepEqual(friendRow({ id: 1, status: "paid", reward: 100 }).funnel, ["g", "g", "g", "g"]);
assert.deepEqual(friendRow({ id: 1, status: "paid", reward: 100 }).action, { kind: "coin", amount: 100 });
const z = friendRow({ id: 2, status: "waiting_return", countdownMs: 14 * 3600e3 }, { elapsedMs: 60e3 });
assert.deepEqual(z.funnel, ["g", "g", "a", ""]);
assert.equal(z.left, 14 * 3600e3 - 60e3);
const m = friendRow({ id: 3, status: "waiting_message", canNudge: true, countdownMs: 50 * 3600e3 });
assert.deepEqual(m.funnel, ["g", "g", "", ""]);
assert.deepEqual(m.action, { kind: "nudge" });
assert.deepEqual(friendRow({ id: 3, status: "waiting_message", canNudge: false, nudgedAt: "x" }).action, { kind: "nudged" });
assert.equal(friendRow({ id: 4, status: "expired" }).dim, true);
assert.equal(friendRow({ id: 5, status: "waiting_message", countdownMs: 1000 }, { elapsedMs: 5000 }).left, 0);
const fl = friendList([{ status: "paid" }, { status: "waiting_message" }, { status: "expired" }, { status: "waiting_return" }], 3);
assert.deepEqual(fl.shown.map((f) => f.status), ["paid", "waiting_return", "waiting_message"]);
assert.equal(fl.more, 1);

// ---- rules lines
const rl = ruleLines(DATA);
assert.deepEqual(rl.map((r) => r.key), ["ivl.rules.unlock.msgReturn", "ivl.rules.capAgeWait", "ivl.rules.device"]);
assert.equal(rl[0].vars.days, 3);
assert.equal(rl[0].vars.nextDay, "yes");
assert.deepEqual(rl[1].vars, { cap: 20, days: 7 });
const rlOk = ruleLines({ ...DATA, inviterAge: { minDays: 7, ok: true }, rules: { ...DATA.rules, sameDeviceReview: false } });
assert.deepEqual(rlOk.map((r) => r.key), ["ivl.rules.unlock.msgReturn", "ivl.rules.capAge"]);
const rlCap = ruleLines({ rules: { requireFirstMessage: false, returnAfterHours: 0, monthlyCap: 5, minInviterAgeDays: 0 } });
assert.deepEqual(rlCap.map((r) => r.key), ["ivl.rules.unlock.signup", "ivl.rules.cap"]);
assert.equal(conditionKey(DATA.rules), "ivl.cond.msgReturn");
assert.equal(conditionKey({ requireFirstMessage: true, returnAfterHours: 0 }, { short: true }), "ivl.cond.short.msg");

// ---- share message
const shown = "descall.com/r/kaan";
const url = "https://descall.com/r/kaan?k=wa";
assert.equal(composeShareText(`Gel: ${shown}`, shown, url), `Gel: ${url}`);
assert.equal(composeShareText("Akşam sesteyiz, gel", shown, url), `Akşam sesteyiz, gel ${url}`, "an edit never loses the link");
assert.equal(composeShareText("", shown, url), url);
assert.equal(cleanShareBody("a\u0000b\r\nc  "), "ab\nc");
assert.equal(cleanShareBody("x".repeat(400)).length, SHARE_MAX);
const mem = new Map();
const store = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
assert.equal(writeShareBody("u1", "  Akşam sesteyiz  ", store), "Akşam sesteyiz");
assert.equal(readShareBody("u1", store), "Akşam sesteyiz");
assert.equal(readShareBody("u2", store), "", "per account");
writeShareBody("u1", "   ", store);
assert.equal(readShareBody("u1", store), "", "an empty edit goes back to the default");

// ---- celebration
const cel = celebrationOf({ at: 3, amount: 250, items: [{ id: "id-badge", key: "badge", category: "profile_badge", name: { tr: "Bağlantı", en: "Link" } }] }, { locale: "en" });
assert.deepEqual(cel, { at: 3, amount: 250, items: [{ id: "id-badge", key: "badge", category: "profile_badge", name: "Link" }], wearable: true });
assert.equal(celebrationOf({ at: 5, amount: 400 }).wearable, false);
assert.equal(celebrationOf({}), null);

console.log("inviteLadder selftest ok");
