"use strict";
// Modules this test loads build the Supabase client on require; a placeholder keeps them offline.
process.env.SUPABASE_URL = process.env.SUPABASE_URL || "http://127.0.0.1:9";
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "test";

// Doğum günü pure rules: node frontend/backend/lib/birthdays/model.selftest.cjs

const assert = require("node:assert/strict");
const M = require("./model");
const { COPY } = require("../../i18n/birthdays");
const { rt, LANGS } = require("./copy");

let n = 0;
const ok = (name) => console.log(`ok ${++n} - ${name}`);

// Istanbul day: 21:30 UTC on 18 Dec is 00:30 on 19 Dec in Istanbul.
assert.equal(M.dayKey(Date.parse("2026-12-18T21:30:00Z")), "2026-12-19");
assert.equal(M.dayKey(Date.parse("2026-12-18T20:59:00Z")), "2026-12-18");
assert.equal(M.istHour(Date.parse("2026-12-19T06:00:00Z")), 9);
ok("Istanbul day and hour");

assert.deepEqual(M.parseBirth("1999-03-14"), { y: 1999, m: 3, d: 14 });
assert.deepEqual(M.parseBirth("2000-02-29"), { y: 2000, m: 2, d: 29 });
assert.equal(M.parseBirth("2001-02-29"), null, "not a real date");
assert.equal(M.parseBirth("1999-13-01"), null);
assert.equal(M.parseBirth(""), null);
assert.equal(M.parseBirth(null), null);
assert.equal(M.parseBirth("hello"), null);
ok("parseBirth only accepts real dates");

const leap = M.parseBirth("2000-02-29");
assert.equal(M.dateIn(leap, 2027), "2027-02-28", "29 Feb is on 28 Feb outside leap years");
assert.equal(M.dateIn(leap, 2028), "2028-02-29");
assert.equal(M.isBirthday(leap, "2027-02-28"), true);
assert.equal(M.isBirthday(leap, "2027-03-01"), false);
assert.equal(M.isBirthday(leap, "2028-02-28"), false, "in a leap year it is the 29th");
assert.equal(M.isBirthday(leap, "2028-02-29"), true);
assert.deepEqual(M.monthDaysOn("2027-02-28"), [{ m: 2, d: 28 }, { m: 2, d: 29 }]);
assert.deepEqual(M.monthDaysOn("2028-02-28"), [{ m: 2, d: 28 }]);
ok("leap-day birthdays");

const b = M.parseBirth("1998-12-22");
assert.deepEqual(M.nextOccurrence(b, "2026-12-19"), { date: "2026-12-22", days: 3 });
assert.deepEqual(M.nextOccurrence(b, "2026-12-22"), { date: "2026-12-22", days: 0 });
assert.deepEqual(M.nextOccurrence(b, "2026-12-23"), { date: "2027-12-22", days: 364 });
assert.deepEqual(M.nextOccurrence(M.parseBirth("2001-01-03"), "2026-12-19"), { date: "2027-01-03", days: 15 });
ok("next occurrence and days until");

assert.deepEqual(M.normalizeSettings(null), { visibility: "none", showYear: false, asked: false, mutedIds: [] }, "default is Kimse until chosen");
assert.equal(M.normalizeSettings({ visibility: "public" }).visibility, "none");
assert.equal(M.visibleToFriends({ visibility: "friends" }), true);
assert.equal(M.visibleToFriends(null), false);
ok("settings default to Kimse");

assert.equal(M.friendView(b, null, "2026-12-19"), null, "no settings row = hidden");
assert.equal(M.friendView(b, { visibility: "none", show_year: true }, "2026-12-19"), null);
const fv = M.friendView(b, { visibility: "friends" }, "2026-12-19");
assert.deepEqual(fv, { month: 12, day: 22, date: "2026-12-22", daysUntil: 3, today: false });
assert.equal("year" in fv, false, "never the year unless allowed");
assert.equal("age" in fv, false, "never the age");
assert.equal(M.friendView(b, { visibility: "friends", show_year: true }, "2026-12-22").year, 1998);
assert.equal(M.friendView(b, { visibility: "friends", show_year: true }, "2026-12-22").today, true);
assert.equal(M.friendView(null, { visibility: "friends" }, "2026-12-22"), null, "no date of birth = nothing");
ok("friend view hides the year and the age");

assert.deepEqual(M.cleanSettingsPatch({ visibility: "friends", showYear: false }), { patch: { visibility: "friends", show_year: false } });
assert.equal(M.cleanSettingsPatch({ visibility: "everyone" }).error, "bad_visibility");
assert.equal(M.cleanSettingsPatch({ showYear: "yes" }).error, "bad_show_year");
assert.equal(M.cleanSettingsPatch({}).error, "empty");
ok("settings patch validation");

// 08:00 Istanbul -> today 09:00; 10:00 -> tomorrow 09:00.
assert.equal(M.nextMorningMs(Date.parse("2026-12-19T05:00:00Z")), Date.parse("2026-12-19T06:00:00Z"));
assert.equal(M.nextMorningMs(Date.parse("2026-12-19T07:00:00Z")), Date.parse("2026-12-20T06:00:00Z"));
assert.equal(M.inNoticeWindow(Date.parse("2026-12-19T05:59:00Z")), false);
assert.equal(M.inNoticeWindow(Date.parse("2026-12-19T06:00:00Z")), true);
assert.equal(M.inNoticeWindow(Date.parse("2026-12-19T19:59:00Z")), true);
assert.equal(M.inNoticeWindow(Date.parse("2026-12-19T20:00:00Z")), false);
ok("morning window 09:00-23:00 Istanbul");

for (const t of ["İyi ki doğdun Ayşe", "iyi ki dogdun", "Doğum günün kutlu olsun", "Nice mutlu yıllara", "happy birthday!", "HBD", "Alles Gute zum Geburtstag", "Feliz cumpleaños", "Joyeux anniversaire", "Parabéns!", "С днём рождения"]) {
  assert.equal(M.isWish(t), true, t);
}
for (const t of ["selam", "nasılsın", "yarın görüşürüz", "", "ok"]) assert.equal(M.isWish(t), false, t);
ok("typed wish detection");

const offer = [
  { item: { id: "a1", category: "avatar_frame" }, price: 200 },
  { item: { id: "b1", category: "banner" }, price: 450 },
  { item: { id: "b2", category: "banner" }, price: 300 },
  { item: { id: "e1", category: "avatar_effect" }, price: 600 },
  { item: { id: "c1", category: "profile_color" }, price: 300 },
  { item: { id: "c1", category: "profile_color" }, price: 300 },
];
assert.deepEqual(M.pickGifts(offer, new Set()).map((o) => o.item.id), ["b1", "e1", "c1"], "draft categories first, one per category");
assert.deepEqual(M.pickGifts(offer, new Set(["b1", "e1"])).map((o) => o.item.id), ["b2", "c1", "a1"], "owned items are left out");
assert.deepEqual(M.pickGifts([{ item: { id: "x", category: "banner" }, price: 1 }, { item: { id: "y", category: "banner" }, price: 2 }], []).map((o) => o.item.id), ["x", "y"], "repeats only when categories run out");
assert.deepEqual(M.pickGifts([], []), []);
ok("gift suggestions");

const s = M.summarize([
  { from_user_id: "u2", kind: "card", created_at: "2026-12-19T08:00:00Z" },
  { from_user_id: "u1", kind: "gift", created_at: "2026-12-19T07:00:00Z" },
  { from_user_id: "u2", kind: "gift", created_at: "2026-12-19T09:00:00Z" },
]);
assert.deepEqual(s, { count: 2, people: ["u1", "u2"], gifts: 2, cards: 1 });
ok("celebration summary");

// Server copy: every key in all 7 languages, no emoji; the Turkish genitive comes from trSuffix.
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
for (const [key, entry] of Object.entries(COPY)) {
  for (const l of LANGS) {
    assert.equal(typeof entry[l], "string", `${key}.${l}`);
    assert.ok(!EMOJI.test(entry[l]), `${key}.${l} has an emoji`);
    const vars = [...entry[l].matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    for (const v of vars) assert.ok(["name", "nameGen"].includes(v), `${key}.${l} {${v}}`);
  }
}
assert.equal(rt("tr", "todayTitle", { name: "Ayşe" }), "Bugün Ayşe'nin doğum günü");
assert.equal(rt("en", "cardText", { name: "Ayşe" }), "Happy birthday Ayşe");
assert.equal(rt("pt", "cardText", { name: "Ana" }), "Feliz aniversário, Ana");
assert.equal(rt("xx", "cardText", { name: "Ali" }), "İyi ki doğdun Ali", "unknown language = Turkish");
ok("server copy complete");

// Public profile payloads never carry the date of birth.
const { toPublicUser } = require("../userProfile");
const pub = toPublicUser({ id: "00000000-0000-4000-8000-000000000001", username: "ali", birth_date: "1999-03-14", birthDate: "1999-03-14" });
const json = JSON.stringify(pub || {});
assert.ok(!/1999-03-14|birth/i.test(json), `toPublicUser leaks a birth field: ${json}`);
ok("toPublicUser has no birth fields");

console.log(`\n${n} passed`);
