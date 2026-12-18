"use strict";

// Story stickers polish (18 Dec 2026): voice invite copy and pure helpers.
// Run: node backend/lib/stories/voiceInvite.selftest.cjs
const assert = require("node:assert/strict");
const { VOICE_COPY } = require("../../i18n/storyVoice");
const V = require("./voiceInvite");

let n = 0;
const ok = (name, fn) => {
  fn();
  n += 1;
  console.log(`ok ${n} ${name}`);
};

const vars = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

ok("every key in all 7 languages with the same placeholders, no emoji", () => {
  for (const [key, entry] of Object.entries(VOICE_COPY)) {
    assert.deepEqual(Object.keys(entry).sort(), [...V.LANGS].sort(), key);
    for (const lang of V.LANGS) {
      assert.ok(String(entry[lang]).trim(), `${key}.${lang}`);
      assert.equal(vars(entry[lang]), vars(entry.en), `${key}.${lang} placeholders`);
      assert.ok(!/\p{Extended_Pictographic}/u.test(entry[lang]), `${key}.${lang} emoji`);
    }
  }
});

ok("vt fills placeholders and falls back to the shared story copy", () => {
  assert.equal(V.vt("tr", "joinOne", { name: "Ayşe", title: "Oyun gecesi" }), "Ayşe davetine katılıyor: Oyun gecesi");
  assert.equal(V.vt("pt", "voiceDefault"), "Chat de voz");
  assert.equal(V.vt("xx", "startTitle", { title: "X" }), "Şimdi canlı: X", "unknown language = Turkish");
  assert.ok(V.vt("en", "hiddenTitle").length > 0, "shared key from i18n/stories.js");
});

ok("phases", () => {
  const t = Date.parse("2026-12-18T18:00:00Z");
  assert.equal(V.phaseOf(null, t), "open");
  assert.equal(V.phaseOf(t + 1, t), "upcoming");
  assert.equal(V.phaseOf(t, t), "live");
  assert.equal(V.phaseOf(t - V.LIVE_MS, t), "ended");
});

ok("remind plan: voice start or countdown end, only when ahead", () => {
  const now = Date.parse("2026-12-18T18:00:00Z");
  const story = { created_at: "2026-12-18T17:00:00Z" };
  const voice = { kind: "voice", at: "21:00", startsAt: "2026-12-18T18:00:00Z" };
  assert.equal(V.remindPlan(voice, story, { now: now - 3600_000 }), "2026-12-18T18:00:00.000Z");
  assert.equal(V.remindPlan(voice, story, { now }), null, "live = no reminder");
  assert.equal(V.remindPlan({ kind: "voice", at: "" }, story, { now }), null, "open invite");
  assert.equal(V.remindPlan({ kind: "voice", at: "21:00" }, story, { now, hint: "2026-12-18T19:00:00Z" }), "2026-12-18T19:00:00.000Z");
  assert.equal(V.remindPlan({ kind: "countdown", endsAt: "2026-12-20T10:00:00Z" }, story, { now }), "2026-12-20T10:00:00.000Z");
  assert.equal(V.remindPlan({ kind: "poll" }, story, { now }), null);
});

console.log(`${n} passed`);
