"use strict";

// node backend/lib/autoBadges/rules.selftest.cjs
// Pure checks for the automatic badge rules: qualifies(), reasons, Istanbul time helpers,
// windows, the skipped list, and that every rule has a migration seed row, badge art and
// reason copy in every live locale.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const R = require("./rules");

const ist = (local) => Date.parse(`${local}:00+03:00`);

// ---- time helpers -------------------------------------------------------------------------------
assert.equal(R.toMs("2026-10-29 00:30:00"), Date.parse("2026-10-29T00:30:00Z"), "no offset = UTC");
assert.equal(R.toMs("2026-10-29T00:30:00+03:00"), Date.parse("2026-10-28T21:30:00Z"));
assert.equal(R.toMs(null), NaN);
assert.equal(R.istDay(Date.parse("2026-10-28T21:30:00Z")), "2026-10-29", "00:30 Istanbul is the 29th");
assert.equal(R.istDay(Date.parse("2026-10-28T20:59:00Z")), "2026-10-28");
assert.equal(R.istHour(ist("2026-11-02T03:15")), 3);
assert.equal(R.istHour(ist("2026-11-02T02:59")), 2);

// overlapsIstHour: [start, end] touches 03:00-03:59 Istanbul on any day
assert.equal(R.overlapsIstHour(ist("2026-11-02T02:30"), ist("2026-11-02T03:00"), 3), true, "touches 03:00");
assert.equal(R.overlapsIstHour(ist("2026-11-02T02:00"), ist("2026-11-02T02:59"), 3), false);
assert.equal(R.overlapsIstHour(ist("2026-11-02T04:00"), ist("2026-11-02T05:00"), 3), false);
assert.equal(R.overlapsIstHour(ist("2026-11-02T03:59"), ist("2026-11-02T03:59"), 3), true, "a single moment");
assert.equal(R.overlapsIstHour(ist("2026-11-01T23:00"), ist("2026-11-02T04:10"), 3), true, "across midnight");
assert.equal(R.overlapsIstHour(ist("2026-11-02T05:00"), ist("2026-11-03T02:00"), 3), false, "21 h without 03:xx");
assert.equal(R.overlapsIstHour(ist("2026-11-02T05:00"), ist("2026-11-03T05:00"), 3), true, "a full day");
assert.equal(R.overlapsIstHour("2026-11-02 00:20:00", null, 3), true, "UTC 00:20 = 03:20 Istanbul, no end");
assert.equal(R.overlapsIstHour(null, null, 3), false);

// ---- ekim29 -------------------------------------------------------------------------------------
const ekim = R.ruleById("ekim29");
assert.equal(R.ekim29Day("2026-10-29"), 2026);
assert.equal(R.ekim29Day("2025-10-29"), null, "before the first year");
assert.equal(R.ekim29Day("2026-10-28"), null);
assert.equal(R.ekim29Day("garbage"), null);
assert.deepEqual(R.ekim29Days(ist("2026-12-05T12:00")), ["2026-10-29"]);
assert.deepEqual(R.ekim29Days(ist("2028-01-01T00:00")), ["2026-10-29", "2027-10-29"]);
assert.deepEqual(ekim.qualifies({ activeDay: "2026-10-29" }), { ok: true, vars: { year: 2026 } });
assert.equal(ekim.qualifies({ activeDay: "2026-10-30" }).ok, false);
assert.equal(ekim.qualifies({}).ok, false);
assert.equal(ekim.windowOpen(ist("2026-10-29T00:00")), true);
assert.equal(ekim.windowOpen(ist("2026-10-29T23:59")), true);
assert.equal(ekim.windowOpen(ist("2026-10-30T00:00")), false);
assert.equal(ekim.qualifies(ekim.onlineFacts(ist("2026-10-29T12:00"))).ok, true);

// ---- yilbasi26 ----------------------------------------------------------------------------------
const yb = R.ruleById("yilbasi26");
assert.equal(yb.qualifies({ at: ist("2026-12-31T19:59") }).ok, false);
assert.deepEqual(yb.qualifies({ at: ist("2026-12-31T20:00") }), { ok: true, vars: { year: 2027 } });
assert.equal(yb.qualifies({ at: ist("2027-01-01T03:59") }).ok, true);
assert.equal(yb.qualifies({ at: ist("2027-01-01T04:00") }).ok, false);
assert.equal(yb.windowOpen(ist("2026-12-05T12:00")), false, "not open today");
assert.equal(yb.windowOpen(ist("2027-01-01T00:00")), true);
assert.equal(yb.everyMs, 0, "no stored night record: hooks and the online sweep only");

// ---- the counters and thresholds ----------------------------------------------------------------
const y1 = R.ruleById("yil1");
assert.equal(y1.qualifies({ createdAt: "2025-12-05T10:00:00Z", now: Date.parse("2026-12-05T10:00:00Z") }).ok, true);
assert.equal(y1.qualifies({ createdAt: "2025-12-05T10:00:01Z", now: Date.parse("2026-12-05T10:00:00Z") }).ok, false);
assert.equal(y1.qualifies({ createdAt: "2024-02-29T00:00:00Z", now: Date.parse("2025-03-01T00:00:00Z") }).ok, true, "leap day");
assert.equal(y1.qualifies({ createdAt: null, now: Date.now() }).ok, false);

const call = R.ruleById("ilkarama");
assert.equal(call.qualifies({ calls: 0 }).ok, false);
assert.deepEqual(call.qualifies({ calls: 1 }), { ok: true, vars: {} });

const hergun = R.ruleById("hergun");
assert.equal(hergun.qualifies({ dailyStreak: 99 }).ok, false);
assert.deepEqual(hergun.qualifies({ dailyStreak: 100 }), { ok: true, vars: { days: 100 } });

const dost = R.ruleById("dost");
assert.equal(dost.qualifies({ paidInvites: 9 }).ok, false);
assert.deepEqual(dost.qualifies({ paidInvites: 12 }), { ok: true, vars: { count: 10 } });

const ilk = R.ruleById("ilk100");
assert.equal(ilk.qualifies({ signupRank: 0 }).ok, false);
assert.deepEqual(ilk.qualifies({ signupRank: 1 }), { ok: true, vars: { rank: 1 } });
assert.equal(ilk.qualifies({ signupRank: 100 }).ok, true);
assert.equal(ilk.qualifies({ signupRank: 101 }).ok, false);

const saat = R.ruleById("saat1000");
assert.equal(saat.qualifies({ voiceSeconds: R.SAAT1000_SECONDS - 1 }).ok, false);
assert.deepEqual(saat.qualifies({ voiceSeconds: R.SAAT1000_SECONDS }), { ok: true, vars: { hours: 1000 } });

const gece = R.ruleById("gece");
assert.equal(gece.qualifies({ voiceAt: ist("2026-11-02T03:00") }).ok, true);
assert.equal(gece.qualifies({ voiceAt: ist("2026-11-02T04:00") }).ok, false);
assert.equal(gece.qualifies({ voiceFrom: ist("2026-11-02T02:40"), voiceTo: ist("2026-11-02T03:05") }).ok, true);
assert.equal(gece.qualifies({ voiceFrom: ist("2026-11-02T01:00"), voiceTo: ist("2026-11-02T02:30") }).ok, false);

// ---- reasons ------------------------------------------------------------------------------------
assert.deepEqual(R.reasonFor("ekim29", { activeDay: "2026-10-29" }), { key: "badges.auto.ekim29", vars: { year: 2026 } });
assert.equal(R.reasonFor("ekim29", { activeDay: "2026-10-28" }), null);
assert.equal(R.reasonFor("nope", {}), null);
assert.equal(R.ruleById(""), null);

// ---- rule shape, skipped list -------------------------------------------------------------------
const ids = R.RULES.map((r) => r.id);
assert.equal(new Set(ids).size, ids.length, "unique ids");
for (const r of R.RULES) {
  assert.match(r.id, /^[a-z0-9]{2,32}$/, `${r.id}: id fits the reason key pattern`);
  assert.equal(typeof r.qualifies, "function");
  assert.equal(typeof r.backfill, "function");
  assert.ok(Number.isFinite(r.everyMs) && r.everyMs >= 0);
  assert.equal(r.qualifies({}).ok, false, `${r.id}: empty facts never qualify`);
  if (r.online) assert.equal(typeof r.windowOpen, "function", `${r.id}: online rules have a window`);
  assert.ok(!(r.id in R.SKIPPED), `${r.id} is both a rule and skipped`);
}
assert.deepEqual(Object.keys(R.SKIPPED).sort(), ["beta", "ilkselam", "og", "seri100", "seri1000", "seri500", "sessiz", "sezon1"]);

// ---- migration seed, art, copy ------------------------------------------------------------------
const root = path.resolve(__dirname, "../../../..");
const sql = fs.readFileSync(path.join(root, "supabase/migrations/20261205_auto_badges.sql"), "utf8");
for (const id of ids) assert.ok(sql.includes(`'${id}'`), `${id}: seeded (disabled) in the migration`);
assert.match(sql, /enabled\s+boolean\s+not\s+null\s+default\s+false/i, "rules default off");
assert.match(sql, /enable row level security/i);
assert.match(sql, /'promo'\s*,\s*'admin'\s*,\s*'auto'/, "source check widened, not replaced");

const art = fs.readFileSync(path.join(root, "frontend/src/components/badges/specialBadgeArt.jsx"), "utf8");
for (const id of [...ids, ...Object.keys(R.SKIPPED)]) assert.ok(art.includes(`id: "${id}"`), `${id}: badge art exists`);

const reg = JSON.parse(fs.readFileSync(path.join(root, "frontend/src/i18n/locales.json"), "utf8"));
const live = (Array.isArray(reg) ? reg : reg.locales || []).filter((l) => l.status === "live").map((l) => l.id);
assert.ok(live.length >= 7, "seven live locales");
const words = (s) => s.match(/\{(\w+)\}/g) || [];
const reasonsIn = (file, block) => {
  const src = fs.readFileSync(file, "utf8");
  const out = {};
  for (const id of ids) {
    const re = new RegExp(`${block ? "\"" : ""}${id}${block ? "\"" : ""}\\s*:\\s*"([^"]+)"`);
    const m = src.match(re);
    if (m) out[id] = m[1];
  }
  return out;
};
const loc = path.join(root, "frontend/src/i18n/locales");
const en = reasonsIn(path.join(loc, "badges.en.js"), false);
for (const id of ids) {
  const want = Object.keys(R.reasonFor(id, sample(id)).vars).map((k) => `{${k}}`).sort();
  assert.ok(en[id], `${id}: English reason`);
  for (const w of words(en[id])) assert.ok(want.includes(w), `${id}: English ${w} is one of the vars`);
}
for (const id of live) {
  if (id === "en") continue;
  const file = id === "tr" ? path.join(loc, "badges.tr.js") : path.join(loc, `${id}.js`);
  const got = reasonsIn(file, id !== "tr");
  for (const rid of ids) {
    assert.ok(got[rid], `${id}: reason for ${rid}`);
    assert.deepEqual(words(got[rid]).sort(), words(en[rid]).sort(), `${id}: ${rid} placeholders`);
  }
}

function sample(id) {
  return {
    ekim29: { activeDay: "2026-10-29" },
    yilbasi26: { at: ist("2027-01-01T00:00") },
    yil1: { createdAt: "2025-01-01T00:00:00Z", now: Date.parse("2026-12-05T00:00:00Z") },
    ilkarama: { calls: 1 },
    hergun: { dailyStreak: 100 },
    dost: { paidInvites: 10 },
    ilk100: { signupRank: 7 },
    saat1000: { voiceSeconds: R.SAAT1000_SECONDS },
    gece: { voiceAt: ist("2026-11-02T03:10") },
  }[id];
}

console.log(`autoBadges rules selftest ok (${ids.length} rules, ${Object.keys(R.SKIPPED).length} skipped, ${live.length} locales)`);
