// node src/lib/friendAnniversary.selftest.mjs
// Client rules of the friend anniversary (draft A) + parity with backend/lib/friendAnniversary/model.js.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import * as fa from "./friendAnniversary.js";

const require = createRequire(import.meta.url);
const server = require("../../backend/lib/friendAnniversary/model.js");

// Parity: milestone and elapsed for a spread of start days and todays.
const starts = ["2025-12-19", "2024-02-29", "2025-01-31", "2020-06-15", "2025-11-19", "2025-06-19"];
const todays = ["2026-12-19", "2025-02-28", "2026-02-28", "2025-02-28", "2025-03-01", "2026-01-19", "2025-12-19", "2025-12-31", "2026-06-19"];
for (const s of starts) {
  for (const t of todays) {
    assert.deepEqual(fa.milestoneOn(s, t), server.milestoneOn(s, t), `milestone ${s} ${t}`);
    const a = fa.elapsed(s, t);
    const b = server.elapsed(s, t);
    assert.deepEqual({ y: a.years, m: a.months }, { y: b.years, m: b.months }, `elapsed ${s} ${t}`);
  }
}
for (const w of ["month", "half", "year", "x"]) {
  for (const k of ["y1", "y3", "m1", "m6"]) {
    assert.equal(fa.whichAllows(w, fa.parseKey(k)), server.whichAllows(w, server.parseKey(k)), `which ${w} ${k}`);
  }
}
for (const k of ["y1", "y12", "m1", "m6", "m3", "y0", "y100", "bad"]) {
  assert.equal(fa.celebrateToken(k), server.celebrateToken(k), `token ${k}`);
}
assert.deepEqual(fa.DEFAULT_SETTINGS, server.DEFAULT_SETTINGS);
assert.deepEqual([...fa.WHICH], [...server.WHICH]);

// 29 Feb -> 28 Feb, one year.
assert.deepEqual(fa.milestoneOn("2024-02-29", "2025-02-28"), { kind: "year", n: 1, key: "y1" });
assert.equal(fa.milestoneOn("2024-02-29", "2025-03-01"), null);
// month dönümü only in the first year.
assert.deepEqual(fa.milestoneOn("2025-11-19", "2025-12-19"), { kind: "month", n: 1, key: "m1" });
assert.equal(fa.milestoneOn("2024-11-19", "2025-12-19"), null);

// Token.
assert.deepEqual(fa.parseAnnivToken(" :ds-anniv-y1: "), { kind: "year", n: 1, key: "y1" });
assert.deepEqual(fa.parseAnnivToken(":ds-anniv-m6:"), { kind: "month", n: 6, key: "m6" });
assert.equal(fa.parseAnnivToken(":ds-anniv-m3:"), null);
assert.equal(fa.parseAnnivToken("hi :ds-anniv-y1:"), null);
assert.equal(fa.parseAnnivToken(null), null);

// Labels.
assert.deepEqual(fa.milestoneLabel({ kind: "year", n: 1 }), { key: "fan.years", vars: { n: 1 } });
assert.deepEqual(fa.elapsedLabel({ years: 1, months: 1 }), { key: "fan.elapsedYm", vars: { y: 1, m: 1 } });
assert.deepEqual(fa.elapsedLabel({ years: 0, months: 0 }), { key: "fan.elapsedNew", vars: {} });
assert.deepEqual(fa.voiceValue(63 * 3600), { key: "fan.hours", vars: { n: 63 } });
assert.deepEqual(fa.voiceValue(63 * 3600, { short: true }), { key: "fan.hoursShort", vars: { n: 63 } });
assert.deepEqual(fa.voiceValue(600), { key: "fan.minutes", vars: { n: 10 } });

// Turkish ablative after a year.
const abl = {
  "19 Aralık 2025": "19 Aralık 2025'ten",
  "15 Kasım 2025": "15 Kasım 2025'ten",
  "1 Ocak 2020": "1 Ocak 2020'den",
  "1 Ocak 2026": "1 Ocak 2026'dan",
  "1 Ocak 2030": "1 Ocak 2030'dan",
  "1 Ocak 2000": "1 Ocak 2000'den",
  "1 Ocak 2024": "1 Ocak 2024'ten",
  "1 Ocak 2029": "1 Ocak 2029'dan",
  "1 Ocak 2040": "1 Ocak 2040'tan",
};
for (const [k, v] of Object.entries(abl)) assert.equal(fa.trAblativeDate(k), v, k);

// sinceVars uses the formatter and the Istanbul day as is.
const fmt = (d, loc, opts) => new Intl.DateTimeFormat(loc === "tr" ? "tr-TR" : "en-US", opts).format(d);
assert.deepEqual(fa.sinceVars("2025-12-19", "tr", fmt), { date: "19 Aralık 2025", dateAbl: "19 Aralık 2025'ten" });
assert.equal(fa.sinceVars("2025-12-19", "en", fmt).dateAbl, "December 19, 2025");
assert.equal(fa.hiddenKey("p1", "2026-12-19"), "descall:fan-hidden:p1:2026-12-19");
assert.equal(fa.istDay(Date.parse("2026-12-18T21:30:00Z")), "2026-12-19");

// List previews read the token as words, never the raw ":ds-anniv-...:".
const { stickerPreviewText } = await import("./descallStickers.js");
assert.equal(stickerPreviewText(":ds-anniv-y1:", (k) => k), "fan.previewYear");
assert.equal(stickerPreviewText(":ds-anniv-m6:", (k) => k), "fan.previewMonth");
assert.equal(stickerPreviewText("selam", (k) => k), "selam");

console.log("friendAnniversary client selftest: ok");
