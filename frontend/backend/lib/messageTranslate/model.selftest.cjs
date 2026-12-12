"use strict";

/** Message translation rules. Run: node frontend/backend/lib/messageTranslate/model.selftest.cjs */

const assert = require("node:assert/strict");
const m = require("./model");
const { detectLang } = require("./langDetect");
const { withLang, isMissingLang } = require("./lang");

// ---- protect / restore: every token survives, ids and names never go out
{
  const src = "Selam <@00000000-0000-4000-8000-000000000001> ve <@&role-1>! <#chan-9> kanalına gel: https://descall.com/servers/join/k7Pq **hemen** `npm i` <:gg:123> <a:dance:456> :ds-wave: @everyone @ayse.k";
  const p = m.protect(src);
  assert.ok(p);
  for (const leak of ["00000000-0000-4000", "role-1", "chan-9", "descall.com", "npm i", ":gg:", ":ds-wave:", "@everyone", "ayse.k", "**"]) {
    assert.ok(!p.text.includes(leak), `protected text leaks ${leak}: ${p.text}`);
  }
  assert.ok(p.text.includes("Selam") && p.text.includes("hemen"), "words stay");
  const fake = p.text.replace("Selam", "Hi").replace("kanalına gel", "come to the channel");
  const back = m.restore(fake, p.tokens);
  assert.ok(back.ok);
  assert.ok(back.text.startsWith("Hi <@00000000-0000-4000-8000-000000000001>"));
  assert.ok(back.text.includes("https://descall.com/servers/join/k7Pq"));
  assert.ok(back.text.includes("`npm i`"));
}
// bare domains, fenced code, Turkish suffix outside the token
{
  const p = m.protect("Link: descall.com/servers/join/Bz41 ```\nconst a = 1;\n```");
  assert.equal(p.tokens.length, 2);
  assert.deepEqual(m.restore(`${m.OPEN}1${m.CLOSE}'e bak ${m.OPEN}0${m.CLOSE}`, p.tokens), { ok: true, text: "descall.com/servers/join/Bz41'e bak ```\nconst a = 1;\n```" });
}
// a missing, doubled or invented placeholder rejects the translation
{
  const p = m.protect("Hey <@u1> and <@u2>, look");
  assert.equal(p.tokens.length, 2);
  assert.equal(m.restore(`Hey ${m.OPEN}0${m.CLOSE}, bak`, p.tokens).ok, false, "missing");
  assert.equal(m.restore(`${m.OPEN}0${m.CLOSE} ${m.OPEN}0${m.CLOSE} ${m.OPEN}1${m.CLOSE}`, p.tokens).ok, false, "doubled");
  assert.equal(m.restore(`${m.OPEN}0${m.CLOSE} ${m.OPEN}1${m.CLOSE} ${m.OPEN}2${m.CLOSE}`, p.tokens).ok, false, "invented");
  assert.equal(m.restore(`${m.OPEN}1${m.CLOSE} ve ${m.OPEN}0${m.CLOSE} bak`, p.tokens).ok, true, "reordered is fine");
}
// writer's own brackets: refuse rather than guess
assert.equal(m.protect(`odd ${m.OPEN}0${m.CLOSE}`), null);

// ---- cut at 4000 on a word, never inside a placeholder; unused tokens renumbered
{
  const long = `${"kelime ".repeat(700)}<@u1> son`;
  const p = m.protect(long);
  const cut = m.cutProtected(p.text, 4000);
  assert.equal(cut.truncated, true);
  assert.ok(cut.text.length <= 4000);
  const used = m.keepUsed(cut.text, p.tokens);
  assert.equal(used.tokens.length, 0, "the mention after the cut is not sent");
  const p2 = m.protect(`<@u1> ${"a".repeat(10)} <@u2>`);
  const k = m.keepUsed(`${m.OPEN}1${m.CLOSE} x`, p2.tokens);
  assert.deepEqual(k.tokens, ["<@u2>"]);
  assert.equal(k.text, `${m.OPEN}0${m.CLOSE} x`);
  assert.equal(m.cutProtected("short", 4000).truncated, false);
}

// ---- what may be translated
assert.equal(m.translatableText({ content: "__voice__:12" }), null);
assert.equal(m.translatableText({ content: '{"type":"call_summary"}' }), null);
assert.equal(m.translatableText({ content: "Hello there friend", media_type: "voice" }), null);
assert.equal(m.translatableText({ content: "Poll", message_type: "poll" }), null);
assert.equal(m.translatableText({ content: "<sticker:wave:1>" }), null);
assert.equal(m.translatableText({ content: ":ds-sticker-hi:" }), null);
assert.equal(m.translatableText({ content: "<@u1> https://x.com 12:30" }), null, "nothing but tokens and numbers");
assert.equal(m.translatableText({ content: "   " }), null);
assert.equal(m.translatableText({ content: "Kann mir jemand helfen?" }), "Kann mir jemand helfen?");
assert.equal(m.translatableText({ content: "{not json} but words" }), "{not json} but words");

// ---- hash, targets
assert.equal(m.contentHash("a").length, 64);
assert.notEqual(m.contentHash("a"), m.contentHash("b"));
assert.equal(m.normTarget("pt"), "pt-BR");
assert.equal(m.normTarget("TR"), "tr");
assert.equal(m.normTarget("tr-TR"), "tr");
assert.equal(m.normTarget("ja"), null);
assert.equal(m.sameLanguage("pt", "pt-BR"), true);
assert.equal(m.sameLanguage("de", "tr"), false);

// ---- limits: 30 a minute, retryAfter from the oldest use
{
  let t = 0;
  const lim = m.createWindowLimiter({ windowMs: 60_000, max: 30, now: () => t });
  for (let i = 0; i < 30; i += 1) {
    assert.equal(lim.check("u").ok, true);
    lim.add("u");
    t += 1000;
  }
  const no = lim.check("u");
  assert.equal(no.ok, false);
  assert.equal(no.retryAfterSec, 30);
  assert.equal(lim.check("other").ok, true, "per user");
  t = 61_000;
  assert.equal(lim.check("u").ok, true, "window slides");
}
{
  let t = 0;
  const b = m.createProviderBreaker({ threshold: 3, openMs: 60_000, now: () => t });
  b.fail();
  b.fail();
  assert.equal(b.isOpen(), false);
  b.fail();
  assert.equal(b.isOpen(), true);
  t = 60_001;
  assert.equal(b.isOpen(), false);
  b.fail();
  b.ok();
  b.fail();
  b.fail();
  assert.equal(b.isOpen(), false, "a success resets the run");
}

// ---- prompt and schema carry no ids
assert.ok(m.systemPrompt("tr").includes("Turkish"));
assert.deepEqual(m.OUTPUT_SCHEMA.required, ["source_language", "translation"]);

// ---- language detection
const CASES = [
  ["Akşam kim var? Ben 21:00 gibi girerim, siz de gelin.", "tr"],
  ["Kann mir jemand helfen? Seit dem letzten Update erkennt die App mein Mikrofon nicht mehr.", "de"],
  ["That boss fight was insane, we finally cleared it, thanks for carrying", "en"],
  ["¿Alguien sabe a qué hora empieza el torneo del sábado?", "es"],
  ["Привет! Сегодня в 21:00 собираемся в голосовом канале, заходи.", "ru"],
  ["Bonjour, est-ce que quelqu'un sait comment activer le micro dans les paramètres ?", "fr"],
  ["Oi, alguém sabe se o torneio de hoje ainda está de pé? Não consigo entrar.", "pt"],
];
for (const [text, want] of CASES) assert.equal(detectLang(text), want, text);
assert.equal(detectLang("ok"), null, "short");
assert.equal(detectLang("lol 😂😂 <@u1>"), null, "no words");
assert.equal(detectLang("https://descall.com/servers/join/abcdefghijklmnopqrstuvwxyz"), null, "links only");

// ---- lang on save
assert.equal(withLang("dm_messages", { content: "Kann mir jemand helfen? Seit dem Update geht nichts." }).lang, "de");
assert.equal(withLang("dm_messages", { content: "__voice__:4" }).lang, undefined);
assert.equal(isMissingLang({ code: "PGRST204", message: "Could not find the 'lang' column of 'dm_messages'" }), true);
assert.equal(isMissingLang({ code: "PGRST204", message: "Could not find the 'reply_to' column" }), false);

console.log("messageTranslate model.selftest: ok");
