"use strict";

// node backend/lib/shop2/rotation.selftest.cjs — Market 2.0 set rotation (pure rules).
const assert = require("assert");
const r = require("./rotation");
const time = require("./time");

const OLD16 = [
  "gece-limani", "bakir-kervan", "orkide-sisi", "kor-bahcesi", "buzul-sessizligi", "neon-carsi", "altin-hasat", "mor-sis",
  "gece-mercani", "kuzey-isigi", "zumrut-orman", "kum-saati", "firtina-cekirdegi", "lav-akisi", "inci-kiyisi", "yildiz-tozu",
];
const NEW8 = ["derin-isilti", "kapadokya-safagi", "kar-feneri", "kiraz-alacasi", "lale-cini", "neon-sahil", "piksel-kale", "saat-dislisi"];
const ALL24 = [...OLD16, ...NEW8];
const D = r.defaultConfig();
const H = time.HOUR_MS;

// --- anchor: Monday 7 Dec 2026, 00:00 Istanbul = 6 Dec 21:00 UTC; periods start on Mondays.
assert.strictEqual(r.ANCHOR_MS, Date.parse("2026-12-06T21:00:00Z"));
assert.strictEqual(new Date(r.ANCHOR_MS + 3 * H).getUTCDay(), 1, "anchor is a Monday in Istanbul");
assert.strictEqual(r.PERIOD_DAYS, 21);
assert.strictEqual(r.PER_PERIOD, 2);
for (let k = 0; k < 40; k += 1) {
  const { startMs, endMs } = r.periodBounds(k);
  const local = new Date(startMs + 3 * H);
  assert.strictEqual(local.getUTCDay(), 1, `period ${k} starts on a Monday`);
  assert.strictEqual(local.getUTCHours(), 0, `period ${k} starts at 00:00 Istanbul`);
  assert.strictEqual(endMs - startMs, 21 * time.DAY_MS);
}

// --- boundaries: before the anchor = period 0; the last ms of a period and the first of the next.
assert.strictEqual(r.periodIndex(Date.parse("2026-12-01T12:00:00Z")), 0, "before the anchor counts as the first period");
assert.strictEqual(r.periodIndex(r.ANCHOR_MS - 1), 0);
assert.strictEqual(r.periodIndex(r.ANCHOR_MS), 0);
assert.strictEqual(r.periodIndex(r.ANCHOR_MS + r.PERIOD_MS - 1), 0);
assert.strictEqual(r.periodIndex(r.ANCHOR_MS + r.PERIOD_MS), 1);
assert.strictEqual(r.periodIndex(Date.parse("2026-12-27T20:59:59.999Z")), 0, "Sun 27 Dec 23:59:59 Istanbul is still period 1");
assert.strictEqual(r.periodIndex(Date.parse("2026-12-27T21:00:00Z")), 1, "Mon 28 Dec 00:00 Istanbul starts period 2");
assert.strictEqual(r.periodIndex(null), 0);
assert.strictEqual(r.periodIndex("not a date"), 0);

// --- DST: Istanbul has none; European DST changes (29 Mar / 25 Oct 2027) move nothing.
for (const at of ["2027-03-28T00:30:00Z", "2027-03-28T02:30:00Z", "2027-10-31T00:30:00Z", "2027-10-31T02:30:00Z"]) {
  const k = r.periodIndex(Date.parse(at));
  const { startMs } = r.periodBounds(k);
  assert.strictEqual(new Date(startMs).toISOString().slice(11, 19), "21:00:00", `${at}: period starts 21:00 UTC (00:00 Istanbul)`);
}
// Every period start in 2027 / 2028 stays at 21:00 UTC Sunday.
for (let k = 0; k < 40; k += 1) assert.strictEqual(r.periodOf(r.plan(D, ALL24), k).startsAt.slice(11), "21:00:00.000Z");

// --- default order: first pair matches the approved mock; 24 sets = 12 periods.
const p0 = r.scheduleAt(D, ALL24, Date.parse("2026-12-10T10:00:00Z"));
assert.deepStrictEqual(p0.keys, ["derin-isilti", "kapadokya-safagi"]);
assert.strictEqual(p0.number, 1);
assert.strictEqual(p0.count, 12);
assert.strictEqual(p0.endsAt, "2026-12-27T21:00:00.000Z");
const p1 = r.scheduleAt(D, ALL24, Date.parse("2026-12-28T10:00:00Z"));
assert.deepStrictEqual(p1.keys, ["kar-feneri", "yildiz-tozu"]);
assert.strictEqual(p1.number, 2);
// One full cycle shows every set exactly once, then it starts again.
const seen = [];
for (let k = 0; k < 12; k += 1) seen.push(...r.periodOf(r.plan(D, ALL24), k).keys);
assert.deepStrictEqual([...seen].sort(), [...ALL24].sort(), "a cycle sells every set once");
assert.deepStrictEqual(r.periodOf(r.plan(D, ALL24), 12).keys, p0.keys, "period 13 = period 1 again");
assert.strictEqual(new Set(r.DEFAULT_ORDER).size, r.DEFAULT_ORDER.length, "default order has no duplicates");
assert.deepStrictEqual([...r.DEFAULT_ORDER].sort(), [...ALL24].sort(), "default order names every catalog set");

// --- filtering: keys the catalog lacks are left out (works before the 8 new sets merge).
const old0 = r.scheduleAt(D, OLD16, Date.parse("2026-12-10T10:00:00Z"));
assert.deepStrictEqual(old0.keys, ["yildiz-tozu", "gece-limani"], "without the new sets the first old pair is first");
assert.strictEqual(old0.count, 8);
assert.deepStrictEqual(r.effectiveOrder(D, OLD16).length, 16);
// A catalog set the order does not name joins at its end.
assert.deepStrictEqual(r.effectiveOrder(D, [...ALL24, "yeni-set"]).slice(-1), ["yeni-set"]);
// A stored order with unknown keys: dropped, missing present keys appended.
const stored = r.normalizeConfig({ order: ["yok-boyle", "mor-sis", "gece-limani"], base: { period: 0, pos: 0 } });
assert.deepStrictEqual(r.effectiveOrder(stored, OLD16).slice(0, 2), ["mor-sis", "gece-limani"]);
assert.strictEqual(r.effectiveOrder(stored, OLD16).length, 16);
// Bad input never throws.
assert.deepStrictEqual(r.normalizeConfig({ order: [1, "Bad Key", "ok-key", "ok-key"], skip: "x", pins: null }).order, ["ok-key"]);
assert.deepStrictEqual(r.scheduleAt(D, [], Date.now()).keys, []);
assert.deepStrictEqual(r.scheduleAt(D, ["gece-limani"], Date.now()).keys, ["gece-limani"], "one set: just that one");

// --- skip: a skipped set never comes.
const sk = r.normalizeConfig({ skip: ["kapadokya-safagi"] });
assert.deepStrictEqual(r.scheduleAt(sk, ALL24, r.ANCHOR_MS).keys, ["derin-isilti", "kar-feneri"]);
const allSk = [];
for (let k = 0; k < 30; k += 1) allSk.push(...r.periodOf(r.plan(sk, ALL24), k).keys);
assert.ok(!allSk.includes("kapadokya-safagi"));

// --- pin: one set stays in every period, the other slot moves one set at a time.
const pn = r.normalizeConfig({ pins: ["gece-limani", "mor-sis"] });
assert.deepStrictEqual(pn.pins, ["gece-limani"], "at most PER_PERIOD - 1 pins");
for (let k = 0; k < 5; k += 1) {
  const keys = r.periodOf(r.plan(pn, ALL24), k).keys;
  assert.strictEqual(keys.length, 2);
  assert.strictEqual(keys[0], "gece-limani");
}
assert.strictEqual(r.periodOf(r.plan(pn, ALL24), 0).keys[1], "derin-isilti");
assert.strictEqual(r.periodOf(r.plan(pn, ALL24), 1).keys[1], "kapadokya-safagi");
assert.strictEqual(r.periodOf(r.plan(pn, ALL24), 0).count, 23);
// Pin + skip of the same key: skip wins.
assert.deepStrictEqual(r.normalizeConfig({ pins: ["a1"], skip: ["a1"] }).pins, []);

// --- admin edit: saving the list as shown changes nothing (now and in later periods).
const now = Date.parse("2027-02-20T12:00:00Z");
const shown = r.rotatedOrder(D, ALL24, now);
assert.deepStrictEqual(shown.slice(0, 2), r.scheduleAt(D, ALL24, now).keys, "admin list starts with the current sets");
const same = r.fromAdmin({ order: shown }, ALL24, now, D);
for (let i = 0; i < 15; i += 1) {
  const t = now + i * r.PERIOD_MS;
  assert.deepStrictEqual(r.scheduleAt(same, ALL24, t).keys, r.scheduleAt(D, ALL24, t).keys, `period +${i} unchanged`);
  assert.strictEqual(r.scheduleAt(same, ALL24, t).number, r.scheduleAt(D, ALL24, t).number, "period number carries on");
}
assert.deepStrictEqual(r.rotatedOrder(same, ALL24, now), shown, "the list reads back the same");
// Reorder: put two other sets first -> they are on sale now, the rest follows in order.
const moved = ["lale-cini", "neon-sahil", ...shown.filter((k) => k !== "lale-cini" && k !== "neon-sahil")];
const mc = r.fromAdmin({ order: moved }, ALL24, now, D);
assert.deepStrictEqual(r.scheduleAt(mc, ALL24, now).keys, ["lale-cini", "neon-sahil"]);
assert.deepStrictEqual(r.scheduleAt(mc, ALL24, now + r.PERIOD_MS).keys, moved.slice(2, 4));
assert.strictEqual(r.scheduleAt(mc, ALL24, now).number, r.scheduleAt(D, ALL24, now).number);
// The re-base never moves an earlier period (it only says what is on sale from now on).
assert.strictEqual(mc.base.period, r.periodIndex(now));
// Pin through the admin path: pinned set first, queue continues one per period.
const pc = r.fromAdmin({ order: shown, pins: ["yildiz-tozu"] }, ALL24, now, D);
assert.ok(r.scheduleAt(pc, ALL24, now).keys.includes("yildiz-tozu"));
assert.ok(r.scheduleAt(pc, ALL24, now + 3 * r.PERIOD_MS).keys.includes("yildiz-tozu"));
assert.deepStrictEqual(r.rotatedOrder(pc, ALL24, now).slice(-1), ["yildiz-tozu"], "pinned / skipped sets are listed after the queue");
// Keys outside the catalog are dropped from an edit.
assert.ok(!r.fromAdmin({ order: ["uydurma", ...shown] }, ALL24, now).order.includes("uydurma"));

// --- validate
assert.strictEqual(r.validate(D, ALL24), null);
assert.strictEqual(r.validate(r.normalizeConfig({ skip: ALL24.slice(1) }), ALL24), "rotation_too_few");
assert.strictEqual(r.validate(r.normalizeConfig({ skip: ALL24.slice(2) }), ALL24), null, "two sets left is enough");
assert.strictEqual(r.validate({ ...D, pins: ["a1", "b2"] }, ALL24), "rotation_too_many_pins");

// --- the rotation every client sees is the same for one instant (pure, no hidden state).
assert.deepStrictEqual(r.scheduleAt(D, [...ALL24].reverse(), now).keys, r.scheduleAt(D, ALL24, now).keys, "present order does not matter");

console.log("rotation selftest ok");
