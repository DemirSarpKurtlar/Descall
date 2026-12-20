"use strict";

// node backend/lib/friendAnniversary/model.selftest.cjs
const assert = require("node:assert/strict");
const M = require("./model");

// Istanbul day: 21:30 UTC on 18 Dec is 00:30 on 19 Dec in Istanbul.
assert.equal(M.istDay("2026-12-18T21:30:00Z"), "2026-12-19");
assert.equal(M.istDay("2026-12-18T20:59:00Z"), "2026-12-18");
assert.equal(M.istDay("nope"), null);

// Years on the same day / month.
assert.deepEqual(M.milestoneOn("2025-12-19", "2026-12-19"), { kind: "year", n: 1, key: "y1" });
assert.deepEqual(M.milestoneOn("2024-12-19", "2026-12-19"), { kind: "year", n: 2, key: "y2" });
assert.equal(M.milestoneOn("2025-12-19", "2026-12-18"), null);
assert.equal(M.milestoneOn("2026-12-19", "2026-12-19"), null, "the first day is not a milestone");
// 1 month and 6 months, only in the first year.
assert.deepEqual(M.milestoneOn("2026-11-19", "2026-12-19"), { kind: "month", n: 1, key: "m1" });
assert.deepEqual(M.milestoneOn("2026-06-19", "2026-12-19"), { kind: "month", n: 6, key: "m6" });
assert.equal(M.milestoneOn("2026-09-19", "2026-12-19"), null, "3 months is not a milestone");
assert.equal(M.milestoneOn("2025-11-19", "2026-12-19"), null, "13 months is not a milestone");
// 29 February -> 28 February in other years, 29 February in leap years.
assert.deepEqual(M.milestoneOn("2024-02-29", "2025-02-28"), { kind: "year", n: 1, key: "y1" });
assert.equal(M.milestoneOn("2024-02-29", "2025-03-01"), null);
assert.deepEqual(M.milestoneOn("2024-02-29", "2028-02-29"), { kind: "year", n: 4, key: "y4" });
assert.equal(M.milestoneOn("2024-02-29", "2028-02-28"), null, "a leap year keeps the 29th");
// Month clamp: 31 January + 1 month = 28 / 29 February.
assert.deepEqual(M.milestoneOn("2026-01-31", "2026-02-28"), { kind: "month", n: 1, key: "m1" });
assert.deepEqual(M.milestoneOn("2026-01-31", "2026-07-31"), { kind: "month", n: 6, key: "m6" });

// Elapsed and next.
assert.deepEqual(M.elapsed("2025-11-15", "2026-12-19"), { years: 1, months: 1, total: 13 });
assert.deepEqual(M.elapsed("2025-11-20", "2026-12-19"), { years: 1, months: 0, total: 12 });
assert.deepEqual(M.elapsed("2026-12-10", "2026-12-19"), { years: 0, months: 0, total: 0 });
assert.deepEqual(M.nextMilestone("2025-11-15", "2026-12-19"), { kind: "year", n: 2, key: "y2" });
assert.deepEqual(M.nextMilestone("2026-12-10", "2026-12-19"), { kind: "month", n: 1, key: "m1" });
assert.deepEqual(M.nextMilestone("2026-10-10", "2026-12-19"), { kind: "month", n: 6, key: "m6" });
assert.deepEqual(M.nextMilestone("2026-05-10", "2026-12-19"), { kind: "year", n: 1, key: "y1" });

// "Hangi günler".
const y1 = M.parseKey("y1");
const m1 = M.parseKey("m1");
const m6 = M.parseKey("m6");
for (const w of M.WHICH) assert.equal(M.whichAllows(w, y1), true, `years always: ${w}`);
assert.equal(M.whichAllows("month", m1), true);
assert.equal(M.whichAllows("half", m1), false);
assert.equal(M.whichAllows("half", m6), true);
assert.equal(M.whichAllows("year", m6), false);
assert.equal(M.whichAllows("bogus", m1), true, "unknown = default (month)");
assert.equal(M.parseKey("m3"), null);
assert.equal(M.parseKey("y0"), null);
assert.equal(M.parseKey("y100"), null);

// Settings.
assert.deepEqual(M.normalizeSettings(null), { ...M.DEFAULT_SETTINGS });
assert.deepEqual(M.normalizeSettings({ cards: false, which: "year", notify: false, show_stats: false, show_first: false, profile_line: false }), {
  cards: false,
  which: "year",
  notify: false,
  stats: false,
  firstMessage: false,
  profileLine: false,
});
assert.deepEqual(M.settingsPatch({ which: "half", notify: false }), { ok: true, patch: { which: "half", notify: false } });
assert.equal(M.settingsPatch({ which: "week" }).ok, false);
assert.equal(M.settingsPatch({ cards: "yes" }).ok, false);
assert.equal(M.settingsPatch({ admin: true }).ok, false);
assert.equal(M.settingsPatch({}).ok, false);
assert.equal(M.settingsPatch([]).ok, false);
const row = M.settingsRow("u", M.normalizeSettings({ stats: false }));
assert.equal(row.show_stats, false);
assert.equal(row.show_first, true);

// Kutla token.
assert.equal(M.celebrateToken("y3"), ":ds-anniv-y3:");
assert.equal(M.celebrateToken("m6"), ":ds-anniv-m6:");
assert.equal(M.celebrateToken("x"), null);
assert.deepEqual(M.parseToken(" :ds-anniv-y1: "), { kind: "year", n: 1, key: "y1" });
assert.deepEqual(M.parseToken(":ds-anniv-m1:"), { kind: "month", n: 1, key: "m1" });
assert.equal(M.parseToken("hey :ds-anniv-y1:"), null, "only the whole message");
assert.equal(M.parseToken(":ds-anniv-m2:"), null);

// Notice timing: 09:00 Istanbul = 06:00 UTC.
const at = (iso) => Date.parse(iso);
assert.equal(M.nextNoticeAt(at("2026-12-19T03:00:00Z")), at("2026-12-19T06:00:00Z"));
assert.equal(M.nextNoticeAt(at("2026-12-19T08:00:00Z")), at("2026-12-19T08:00:00Z"), "inside the window: now");
assert.equal(M.nextNoticeAt(at("2026-12-19T08:00:00Z"), { doneDay: "2026-12-19" }), at("2026-12-20T06:00:00Z"));
assert.equal(M.nextNoticeAt(at("2026-12-19T19:30:00Z")), at("2026-12-20T06:00:00Z"), "22:30 Istanbul: tomorrow");
assert.equal(M.inNoticeWindow(at("2026-12-19T06:00:00Z")), true);
assert.equal(M.inNoticeWindow(at("2026-12-19T05:59:00Z")), false);
assert.equal(M.inNoticeWindow(at("2026-12-19T19:00:00Z")), false);

// Stats + first message.
assert.equal(M.sumCallSeconds([{ duration_seconds: 3600 }, { duration_seconds: -5 }, { duration_seconds: 99 * 3600 }, {}]), 3600 + 12 * 3600);
assert.deepEqual(M.shapeStats({ messages: "4812", voiceSeconds: 226800.7, longestStreak: 31, sharedServers: 3 }), {
  messages: 4812,
  voiceSeconds: 226800,
  longestStreak: 31,
  sharedServers: 3,
});
assert.equal(M.shapeStats(null), null);
const first = M.shapeFirst({ id: "m", from_user_id: "a", created_at: "2025-12-19T18:14:00Z", content: "Selam,\n sunucudaki   gün batımı" });
assert.equal(first.text, "Selam, sunucudaki gün batımı");
assert.equal(first.kind, "text");
assert.equal(M.shapeFirst({ content: "", media_type: "image" }).kind, "photo");
assert.equal(M.shapeFirst({ content: "__voice__:3" }).kind, "voice");
assert.equal(M.shapeFirst({ content: "x".repeat(400) }).text.length, 280);
assert.equal(M.shapeFirst(null), null);
assert.deepEqual(M.pairOf("b", "a"), ["a", "b"]);

console.log("friendAnniversary model selftest: ok");
