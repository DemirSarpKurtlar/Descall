"use strict";

/**
 * Server event reminder copy and push shape (lib/serverEvents/notify.js, i18n/serverEvents.js,
 * lib/iosAlertPush.js "server-event"): every key in the 7 live languages with the same
 * placeholders, no emoji, preview off = generic text, iOS gets its own language and the
 * SERVER_EVENT button category.
 * Run: node frontend/backend/lib/serverEvents/notify.selftest.cjs
 */

process.env.SUPABASE_URL = process.env.SUPABASE_URL || "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "placeholder-key";
process.env.NODE_ENV = "test";

const assert = require("node:assert/strict");
const { COPY } = require("../../i18n/serverEvents");
const notify = require("./notify");
const { buildAlertRequest } = require("../iosAlertPush");

const LANGS = ["tr", "en", "de", "es", "fr", "pt-BR", "ru"];
const EMOJI = /\p{Extended_Pictographic}/u;
const holes = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

let groups = 0;

// 1. Copy: all languages, same placeholders, no emoji.
for (const [key, entry] of Object.entries(COPY)) {
  for (const l of LANGS) {
    assert.ok(typeof entry[l] === "string" && entry[l].trim(), `${key} ${l} missing`);
    assert.equal(holes(entry[l]), holes(entry.tr), `${key} ${l} placeholders`);
    assert.ok(!EMOJI.test(entry[l]), `${key} ${l} has an emoji`);
  }
}
for (const k of ["pre15Title", "pre15Body", "startTitle", "startBody", "startBodyExternal", "changedTitle", "changedBody", "cancelledTitle", "cancelledBody", "genericTitle", "genericBody", "actGo", "actOpen", "actMute"]) {
  assert.ok(COPY[k], `missing ${k}`);
}
groups += 1;

// 2. Push texts per language, preview off = generic.
{
  const start = Date.parse("2026-12-12T18:00:00Z"); // 21:00 in Istanbul
  const ctx = { title: "Oyun gecesi", serverName: "Kedi Kulubu", place: "Sohbet", occurrenceStart: start, tz: "Europe/Istanbul", locationKind: "voice" };
  const tr = notify.pushTexts("pre15", ctx, "tr");
  assert.ok(tr.title.includes("Oyun gecesi") || tr.body.includes("Oyun gecesi"), JSON.stringify(tr));
  assert.ok(`${tr.title} ${tr.body}`.includes("21:00"), JSON.stringify(tr));
  for (const l of LANGS) {
    for (const kind of ["pre15", "start", "changed", "cancelled"]) {
      const t = notify.pushTexts(kind, ctx, l);
      assert.ok(t.title && t.body, `${kind} ${l}`);
      assert.ok(!/\{\w+\}/.test(t.title + t.body), `${kind} ${l} left a placeholder: ${t.title} / ${t.body}`);
    }
  }
  const generic = notify.pushTexts("pre15", ctx, "tr", { preview: false });
  assert.equal(generic.title, "Etkinlik hatırlatması");
  assert.ok(!`${generic.title} ${generic.body}`.includes("Oyun gecesi"), "no event title when previews are off");
  assert.equal(notify.langOf("pt"), "pt-BR");
  assert.equal(notify.langOf("xx"), "tr");
}
groups += 1;

// 3. iOS: language picked from texts, SERVER_EVENT category, ids in the data.
{
  const event = {
    type: "server-event",
    texts: { tr: { title: "15 dakika sonra", body: "Oyun gecesi" }, en: { title: "In 15 minutes", body: "Game night" } },
    serverId: "s1",
    channelId: "c1",
    eventId: "e1",
    sevKind: "pre15",
    collapse: "sev-e1",
    deepLink: "/servers/s1/c1?event=e1",
  };
  const tr = buildAlertRequest(event, "tr");
  assert.equal(tr.body.aps.alert.title, "15 dakika sonra");
  assert.equal(tr.body.aps.category, "SERVER_EVENT");
  assert.equal(tr.body.aps["mutable-content"], undefined);
  assert.equal(tr.body.eventId, "e1");
  assert.equal(tr.collapseId, "sev-e1");
  const en = buildAlertRequest(event, "en");
  assert.equal(en.body.aps.alert.title, "In 15 minutes");
  const de = buildAlertRequest(event, "de");
  assert.equal(de.body.aps.alert.title, "In 15 minutes", "falls back to English");
}
groups += 1;

console.log(`serverEvents notify selftest: ${groups} groups ok`);
