"use strict";

// node backend/lib/onboarding/firstWeekNotify.selftest.cjs
const assert = require("node:assert/strict");
const { COPY } = require("../../i18n/firstWeek");
const n = require("./firstWeekNotify");

const EMOJI = /\p{Extended_Pictographic}/u;
for (const [key, entry] of Object.entries(COPY)) {
  const ref = (entry.tr.match(/\{\w+\}/g) || []).sort().join(",");
  for (const lang of n.LANGS) {
    assert.ok(entry[lang], `${key} missing ${lang}`);
    assert.equal((entry[lang].match(/\{\w+\}/g) || []).sort().join(","), ref, `${key}.${lang} placeholders`);
    assert.ok(!EMOJI.test(entry[lang]), `${key}.${lang} has an emoji`);
  }
}
assert.equal(n.langOf("pt"), "pt-BR");
assert.equal(n.langOf("de-AT"), "de");
assert.equal(n.langOf("xx"), "tr");
assert.equal(n.rt("en", "remindTitle", { time: "21:00" }), "Voice at 21:00 starts in 15 minutes");
assert.equal(n.hhmm("2026-12-04T18:00:00.000Z"), "21:00");
console.log("onboarding firstWeekNotify.selftest: ok");
